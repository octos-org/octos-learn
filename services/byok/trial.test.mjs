import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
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
  assert.equal((await request("grade", { ...lesson, answer: "0.5" }, token)).body.correct, true);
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
