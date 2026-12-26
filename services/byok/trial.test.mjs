import test from "node:test";
import { Worker } from "node:worker_threads";
import { connect, createServer } from "node:http2";
import { createTrialHandler } from "./trial.mjs";
import { checkNumericAnswer } from "../learning-history/numeric-answer.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createProductServer } from "../product-server.mjs";
import { TrialStore } from "./trial-store.mjs";

const lesson = { question: "Explain fractions", locale: "en" };
const steps = { title: "Fractions", steps: ["Divide a whole into two equal pieces.", "Each is one half."] };
async function fixture(t, limit = 50, enabled = true) {
  const dir = mkdtempSync(join(tmpdir(), "trial-"));
  const trialDatabasePath = join(dir, "trial.sqlite");
  const store = new TrialStore(trialDatabasePath);
  const secret = randomBytes(32).toString("hex");
  const calls = [];
  const trialEnv = enabled ? {
    OCTOS_TRIAL_LLM_API_KEY: secret, OCTOS_TRIAL_LLM_BASE_URL: "https://provider.invalid/v1",
    OCTOS_TRIAL_LLM_MODEL: "test", OCTOS_TRIAL_DAILY_LIMIT: String(limit),
  } : {};
  const servers = [];
  for (let i = 0; i < 2; i++) {
    const server = createProductServer({
      trialEnv, trialDatabasePath, fetchImpl: async () => new Response(null, { status: 401 }),
      supplierFetch: async (url, init) => {
        calls.push({ url, init });
        const { question, answer } = JSON.parse(JSON.parse(init.body).messages[1].content);
        if (question === "throw") throw new Error(secret);
        if (question === "fail") return new Response(secret, { status: 500 });
        const value = answer ? { feedback: "One half", expected: "1/2" }
          : question === "echo" ? { ...steps, title: secret } : steps;
        return Response.json({ secret, choices: [{ message: { content: JSON.stringify(value) } }] });
      },
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    servers.push(server);
  }
  t.after(async () => {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let n = 0;
  const request = async (action, data, cookie = "", headers = {}) => {
    const port = servers[n++ % 2].address().port;
    const path = action.startsWith("/") ? action : "/api/trial/" + action;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: data ? "POST" : "GET", body: JSON.stringify(data),
      headers: { "content-type": "application/json", cookie, ...headers },
    });
    const raw = await response.text();
    assert.ok(!raw.includes(secret) && !JSON.stringify([...response.headers]).includes(secret));
    return { status: response.status, body: JSON.parse(raw), cookie: response.headers.get("set-cookie") };
  };
  const redeem = async code => (await request("redeem", { code })).cookie.split(";")[0];
  return { request, redeem, store, calls, secret };
}

test("hashed codes and scoped sessions authorize only metered operations", async t => {
  const { store, request, calls, secret } = await fixture(t);
  const code = store.create(3, "demo", 2);
  const result = await request("redeem", { code: code.toLowerCase().replaceAll("-", " ") });
  assert.match(result.cookie, /Path=\/api\/trial; HttpOnly; SameSite=Lax/u);
  const token = result.cookie.split(";")[0];
  assert.equal(result.body.campaign, "demo");
  assert.equal(result.body.active, true);
  assert.equal(result.body.maxCredits, 3);
  assert.ok(!JSON.stringify(store.db.prepare("SELECT * FROM trial_codes").get()).includes(code));
  assert.ok(!JSON.stringify(store.db.prepare("SELECT * FROM trial_sessions").get()).includes(token.split("=")[1]));
  assert.equal((await request("lesson", lesson)).status, 403);
  assert.equal((await request("/api/learn/byok", undefined, token)).status, 401);
  assert.equal((await request("lesson", lesson, token, { origin: "https://elsewhere.invalid" })).status, 403);
  assert.equal((await request("lesson", { ...lesson, url: "https://elsewhere.invalid" }, token)).status, 400);
  assert.deepEqual((await request("lesson", lesson, token)).body, steps);
  assert.deepEqual((await request("grade", { ...lesson, answer: "0.5" }, token)).body, { feedback: "One half" });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://provider.invalid/v1/chat/completions");
  assert.ok(calls[0].init.headers.authorization === "Bearer " + secret);
  assert.equal(calls[0].init.redirect, "error");
  assert.equal((await request("status", undefined, token)).body.remainingCredits, 1);
  assert.match((await request("clear", {}, token)).cookie, /Max-Age=0/u);
  assert.equal((await request("lesson", lesson, token)).status, 403);
});

test("concurrent sessions on separate SQLite connections cannot overspend a code", async t => {
  const { store, redeem, calls, request } = await fixture(t);
  const code = store.create(3, "shared");
  const tokens = [await redeem(code), await redeem(code)];
  const results = await Promise.all(Array.from({ length: 16 }, (_, i) => request("lesson", lesson, tokens[i % 2])));
  assert.equal(results.filter(r => r.status === 200).length, 3);
  assert.equal(calls.length, 3);
  assert.equal((await request("redeem", { code })).body.error, "exhausted");
  assert.equal(store.db.prepare("SELECT used FROM trial_daily_usage").get().used, 3);
});

test("global cap rolls back the code reservation and resets at UTC midnight", async t => {
  const { store, redeem, calls, request } = await fixture(t, 2);
  const tokens = [await redeem(store.create(5, "a")), await redeem(store.create(5, "b"))];
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => request("lesson", lesson, tokens[i % 2])));
  assert.equal(results.filter(r => r.body.error === "daily_cap").length, 8);
  assert.equal(calls.length, 2);
  assert.equal(store.db.prepare("SELECT sum(used_credits) n FROM trial_codes").get().n, 2);
  assert.equal((await request("status", undefined, tokens[0])).body.dailyCapReached, true);
  assert.equal((await request("redeem", { code: store.create(1, "c") })).body.error, "daily_cap");
  store.db.exec("UPDATE trial_daily_usage SET day='2000-01-01'");
  assert.equal((await request("lesson", lesson, tokens[0])).status, 200);
});

test("expiry and revocation invalidate existing sessions and redemption", async t => {
  const { store, redeem, request, calls } = await fixture(t);
  const code = store.create(3, "demo");
  const token = await redeem(code);
  store.revoke(code);
  assert.equal((await request("lesson", lesson, token)).status, 403);
  assert.equal((await request("redeem", { code })).body.error, "invalid");
  const expiring = store.create(1, "demo", 1);
  const other = await redeem(expiring);
  store.db.exec("UPDATE trial_codes SET expires_at=1");
  assert.equal((await request("lesson", lesson, other)).body.error, "expired");
  assert.equal((await request("redeem", { code: expiring })).body.error, "expired");
  assert.equal(calls.length, 0);
});

test("rate limit is shared and ignores untrusted forwarding headers", async t => {
  const { request } = await fixture(t);
  for (let i = 0; i < 6; i++) {
    const result = await request("redeem", { code: "invalid" }, "", { "x-real-ip": "192.0.2." + i });
    assert.equal(result.status, i === 5 ? 429 : 400);
  }
});

test("no configuration disables trials without dispatching", async t => {
  const { request, calls } = await fixture(t, 50, false);
  assert.equal((await request("status")).body.enabled, false);
  assert.equal((await request("redeem", { code: "none" })).status, 503);
  assert.equal((await request("lesson", lesson)).status, 503);
  assert.equal(calls.length, 0);
});

test("attempted calls are charged and supplier errors and echoes never escape", async t => {
  const { store, redeem, request } = await fixture(t);
  const token = await redeem(store.create(3, "demo"));
  for (const question of ["throw", "fail", "echo"]) {
    assert.deepEqual((await request("lesson", { ...lesson, question }, token)).body, { error: "unavailable" });
  }
  assert.equal((await request("status", undefined, token)).body.remainingCredits, 0);
});

test("CI runs the BYOK and trial suite", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(workflow, /^ +- run: pnpm test:byok$/mu);
});

test("model-only feedback carries no verdict, even for equivalent fractions", async t => {
  const { request, store, redeem, calls } = await fixture(t);
  const token = await redeem(store.create(3, "feedback"));
  for (const answer of ["2/4", "1/2", "3/4"]) {
    const result = await request("grade", { ...lesson, answer }, token);
    assert.deepEqual(result.body, { feedback: "One half" });
  }
  assert.doesNotMatch(JSON.parse(calls[0].init.body).messages[0].content, /expected/u);
  const spec = { kind: "numeric_answer", answer: "1/2", form: "simplest_fraction", tolerance: 0 };
  assert.equal(checkNumericAnswer(spec, "2/4").reason, "form");
  assert.equal(checkNumericAnswer(spec, "1/2").succeeded, true);
  assert.equal(checkNumericAnswer({ ...spec, tolerance: .005 }, "49/100").succeeded, false);
  assert.equal(checkNumericAnswer({ ...spec, tolerance: .02 }, "49/100").succeeded, true);
});

test("HTTP/2 POST accepts same-origin :authority without Host and checks scheme and port", async t => {
  const handler = createTrialHandler({ trialEnv: { OCTOS_TRIAL_TRUST_PROXY: "true" } });
  const server = createServer((req, res) => {
    assert.equal(req.headers.host, undefined);
    void handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const authority = "127.0.0.1:" + server.address().port;
  const client = connect("http://" + authority);
  t.after(() => { client.destroy(); server.close(); handler.close(); });
  for (const [origin, status] of [["https://" + authority, 200], ["http://" + authority, 403], ["https://127.0.0.1", 403]]) {
    const req = client.request({ ":method": "POST", ":path": "/api/trial/clear", ":authority": authority,
      origin, "x-forwarded-proto": "https" });
    req.end();
    const [headers] = await once(req, "response");
    assert.equal(headers[":status"], status);
    req.resume();
  }
});

test("independent WAL workers serialize the last credit, daily cap and CLI revocation", async t => {
  const dir = mkdtempSync(join(tmpdir(), "trial-race-"));
  const path = join(dir, "trials.sqlite");
  const store = new TrialStore(path);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(store.db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  const used = () => store.db.prepare("SELECT sum(used) n FROM trial_daily_usage").get().n;
  const charged = () => store.db.prepare("SELECT sum(used_credits) n FROM trial_codes").get().n;
  async function race(jobs, limit = 50) {
    const start = new Int32Array(new SharedArrayBuffer(4));
    const workers = jobs.map(job => new Worker(new URL("../../tests/fixtures/trial-reservation.mjs", import.meta.url), {
      workerData: { path, start, limit, ...job },
    }));
    try {
      await Promise.all(workers.map(async worker => assert.deepEqual(await once(worker, "message"), ["ready"])));
      const results = workers.map(async worker => (await once(worker, "message"))[0]);
      Atomics.store(start, 0, 1);
      Atomics.notify(start, 0);
      return await Promise.all(results);
    } finally {
      await Promise.all(workers.map(worker => worker.terminate()));
    }
  }

  const last = store.create(1, "last");
  const sessions = code => Array.from({ length: 4 }, () => ({ token: store.redeem(code).token }));
  assert.deepEqual((await race(sessions(last))).sort(), ["exhausted", "exhausted", "exhausted", "spent"]);
  assert.equal(used(), 1);
  assert.equal(charged(), 1);

  const separate = Array.from({ length: 4 }, () => ({ token: store.redeem(store.create(3, "daily")).token }));
  assert.deepEqual((await race(separate, 2)).sort(), ["daily_cap", "daily_cap", "daily_cap", "spent"]);
  assert.equal(used(), 2);
  assert.equal(charged(), 2);

  const code = store.create(5, "revoke");
  const contenders = sessions(code);
  const outcomes = await race([{ code }, ...contenders]);
  assert.equal(outcomes.shift(), "revoked");
  const spent = outcomes.filter(result => result === "spent").length;
  assert.ok(outcomes.every(result => ["spent", "invalid"].includes(result)));
  assert.equal(store.redeem(code).error, "invalid");
  assert.deepEqual(await race(contenders), Array(4).fill("invalid"));
  assert.equal(used(), 2 + spent);
  assert.equal(charged(), 2 + spent);
});
