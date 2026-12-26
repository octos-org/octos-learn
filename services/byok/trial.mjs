import { isIP } from "node:net";
import { limitedText } from "./server.mjs";
import { TrialStore, trialPath } from "./trial-store.mjs";
import { checkNumericAnswer, parseNumericAnswer } from "../learning-history/numeric-answer.mjs";

const disabled = { enabled: false, active: false, remainingCredits: 0, maxCredits: 0, dailyCapReached: false };
const routes = new Set(["redeem", "lesson", "grade", "clear"]);
const text = (value, limit) => typeof value === "string" && value.trim() && value.length <= limit;

function provider(env) {
  const key = env.OCTOS_TRIAL_LLM_API_KEY?.trim();
  const model = env.OCTOS_TRIAL_LLM_MODEL?.trim();
  if (!key || !/^[!-~]+$/u.test(key) || !model || !env.OCTOS_TRIAL_LLM_BASE_URL) return;
  if ((env.OCTOS_TRIAL_LLM_FAMILY || "openai") !== "openai") return;
  const url = new URL(env.OCTOS_TRIAL_LLM_BASE_URL);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return;
  url.pathname = url.pathname.replace(/\/$/u, "") + "/chat/completions";
  const limit = Number(env.OCTOS_TRIAL_DAILY_LIMIT ?? 50);
  if (!Number.isSafeInteger(limit) || limit < 0) return;
  return { key, model, url, limit };
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) return;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return; }
}

// Only plain instructional text crosses the provider boundary. Never accept a URL,
// model, headers, arbitrary messages, tools or executable lesson content from a client.
function task(action, body) {
  if (!text(body?.question, 600) || !["zh-CN", "en"].includes(body.locale)) return;
  const grading = action === "grade";
  const fields = grading ? ["question", "answer", "locale"] : ["question", "locale"];
  if (Object.keys(body).some(key => !fields.includes(key)) || (grading && !text(body.answer, 300))) return;
  const instructions = grading
    ? 'Check the worksheet answer. Explain the solution briefly. Return JSON {"feedback":"...","expected":"numeric result as a string or empty if nonnumeric"}.'
    : 'Teach a short lesson with a worked example. Return JSON {"title":"...","steps":["...","...","..."]} with 2 to 5 short steps.';
  return [
    { role: "system", content: `You are a K–12 tutor. Respond in ${body.locale}. Use plain text. ${instructions}` },
    { role: "user", content: JSON.stringify({ question: body.question, answer: body.answer }) },
  ];
}

async function dispatch(config, messages, answer, supplierFetch) {
  const signal = AbortSignal.timeout(30000);
  const result = await supplierFetch(config.url.href, {
    method: "POST", redirect: "error", signal,
    headers: { authorization: `Bearer ${config.key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: config.model, messages, max_tokens: 1200, response_format: { type: "json_object" } }),
  });
  if (!result.ok) { await result.body?.cancel(); return; }
  const payload = JSON.parse(await limitedText(result, 128 * 1024, signal));
  const content = JSON.parse(payload.choices[0].message.content);
  if (answer !== undefined) {
    if (!text(content.feedback, 2000)) return;
    const check = parseNumericAnswer(content.expected) && checkNumericAnswer({ kind: "numeric_answer", answer: content.expected }, answer);
    return { feedback: content.feedback, correct: check?.readable ? check.succeeded : undefined };
  }
  if (text(content.title, 120) && Array.isArray(content.steps) && content.steps.length >= 2 &&
      content.steps.length <= 5 && content.steps.every(step => text(step, 700))) {
    return { title: content.title, steps: content.steps };
  }
}

export function createTrialHandler({ trialEnv = process.env, trialDatabasePath, historyDatabasePath, supplierFetch = fetch } = {}) {
  let config, store;
  try { config = provider(trialEnv); } catch { /* Invalid configuration fails closed. */ }
  const handle = async (req, res) => {
    const path = new URL(req.url, "http://local").pathname;
    if (!path.startsWith("/api/trial/")) return false;
    const action = path.slice("/api/trial/".length);
    const send = (status, data) => {
      let json = JSON.stringify(data);
      if (config && json.includes(JSON.stringify(config.key).slice(1, -1))) {
        status = 502;
        json = '{"error":"unavailable"}';
      }
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", vary: "Cookie" });
      res.end(json);
      return true;
    };
    try {
      const peer = req.socket.remoteAddress;
      const proxy = trialEnv.OCTOS_TRIAL_TRUST_PROXY === "true" && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer);
      const secure = req.socket.encrypted || (proxy && req.headers["x-forwarded-proto"] === "https");
      const host = req.headers.host;
      const origin = req.headers.origin;
      if ((origin && origin !== `${secure ? "https" : "http"}://${host}`) ||
          (req.headers["sec-fetch-site"] && !["same-origin", "none"].includes(req.headers["sec-fetch-site"]))) {
        return send(403, { error: "origin" });
      }
      const status = action === "status" && req.method === "GET";
      if (!status && (!routes.has(action) || req.method !== "POST")) return send(405, { error: "method" });
      if (!status && action !== "clear" && req.headers["content-type"]?.split(";")[0] !== "application/json") return send(415, { error: "invalid" });
      const token = /(?:^|;\s*)octos_trial=([\w-]{43})(?:;|$)/u.exec(req.headers.cookie ?? "")?.[1] ?? "";
      const cookie = value => res.setHeader("Set-Cookie",
        `octos_trial=${value}; Path=/api/trial; HttpOnly; SameSite=Lax; Max-Age=${value ? 604800 : 0}${secure ? "; Secure" : ""}`);
      if (!config && action !== "clear") return status ? send(200, disabled) : send(503, { error: "disabled" });
      if (action === "clear") cookie("");
      if (!config && !token) return send(200, disabled);
      store ??= new TrialStore(trialDatabasePath ?? trialPath(historyDatabasePath), config?.limit);
      if (status) return send(200, store.status(token));
      if (action === "clear") {
        store.clear(token);
        return send(200, config ? store.status("") : disabled);
      }
      if (action === "redeem") {
        const ip = proxy ? req.headers["x-real-ip"] : peer;
        if (!isIP(ip) || !store.allowAttempt(ip)) return send(429, { error: "rate_limit" });
        const body = await readBody(req);
        if (!text(body?.code, 80)) return send(400, { error: "invalid" });
        const result = store.redeem(body.code);
        if (result.error) return send(400, { error: result.error });
        if (token) store.clear(token);
        cookie(result.token);
        return send(200, store.status(result.token));
      }
      const body = await readBody(req);
      const messages = task(action, body);
      if (!messages) return send(400, { error: "request" });
      const error = store.spend(token);
      if (error) return send(error === "daily_cap" ? 429 : 403, { error });
      const data = await dispatch(config, messages, body.answer, supplierFetch);
      return data ? send(200, data) : send(502, { error: "unavailable" });
    } catch {
      // Never forward supplier errors, headers, diagnostics or stack traces.
      return send(502, { error: "unavailable" });
    }
  };
  handle.close = () => store?.close();
  return handle;
}
