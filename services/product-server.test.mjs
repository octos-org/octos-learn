import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { createProductServer } from "./product-server.mjs";

test("normal product listener serves both prefixes with the same Octos identity gate", async () => {
  const root = await mkdtemp(join(tmpdir(), "learn-product-"));
  await mkdir(join(root, "profiles"));
  await writeFile(join(root, "profiles/alice.json"), JSON.stringify({ id: "alice", config: { env_vars: {} } }), { mode: 0o600 });
  const server = createProductServer({ registryRoot: root, historyDatabasePath: join(root, "history.sqlite"),
    fetchImpl: async () => Response.json({ profile: { id: "alice", config: { env_vars: {} } } }),
  });
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const path of ["/api/learn/byok", "/api/learn/history/runs"]) {
      const response = await fetch(base + path, { headers: { authorization: "Bearer synthetic" } });
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
    assert.equal((await fetch(base + "/unknown")).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); }
});

const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

test("public course packs are optional and need no profile lookup", async t => {
  const root = await mkdtemp(join(tmpdir(), "learn-packs-"));
  const server = createProductServer({ coursePacksDir: root, historyDatabasePath: join(root, "history.sqlite") });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${await listen(server)}/api/learn/course-packs`;
  assert.equal((await fetch(url)).status, 404);
  const catalog = { schemaVersion: 1, generatedAt: "local", packs: [] };
  await writeFile(join(root, "catalog.json"), JSON.stringify(catalog));
  assert.deepEqual(await (await fetch(url)).json(), catalog);
  assert.equal((await fetch(url, { method: "POST" })).status, 404);
});

test("the files the runbook installs are enough to start the service, with worksheets off and on", async () => {
  const repository = fileURLToPath(new URL("../", import.meta.url));
  const runbook = await readFile(join(repository, "docs/PUBLIC_DEPLOYMENT_RUNBOOK.md"), "utf8");
  const [, command] = /```bash\n(\s*RELEASE=(?:(?!```)[\s\S])*services\/product-server\.mjs(?:(?!```)[\s\S])*)```/u.exec(runbook) ?? [];
  assert.ok(command, "the runbook has the install command");
  const root = await mkdtemp(join(tmpdir(), "learn-release-")), release = join(root, "release");
  await mkdir(release);
  await mkdir(join(root, "registry/profiles"), { recursive: true });
  await writeFile(join(root, "registry/profiles/alice.json"), JSON.stringify({ id: "alice", config: { env_vars: {} } }), { mode: 0o600 });
  const octos = createServer((_request, response) => { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ profile: { id: "alice", config: { env_vars: {} } } })); });
  const octosPort = await listen(octos);
  try {
    execFileSync("sh", ["-ec", command.replace(/RELEASE=.*/u, 'RELEASE="$1"'), "sh", release], { cwd: repository });
    assert.match(runbook, /OCTOS_TRIAL_DB=\/var\/lib\/octos-learn\/learning\/trials.sqlite/u);
    const trialDb = join(root, "learning", "trials.sqlite");
    const cli = (...args) => execFileSync(process.execPath, ["scripts/trial-codes.mjs", ...args, "--db", trialDb],
      { cwd: release, encoding: "utf8", env: { HOME: root, NODE_NO_WARNINGS: "1" } }).trim();
    const code = cli("create", "--credits", "1", "--campaign", "staging");
    assert.match(cli("list"), /staging/u);
    assert.match(cli("stats"), /staging/u);
    assert.equal(cli("revoke", "--code", code), "Revoked");
    assert.ok((await readFile(trialDb)).length > 0);
    for (const worksheets of [false, true]) {
      const spare = createServer(), port = await listen(spare);
      await new Promise(resolve => spare.close(resolve));
      // As the unit starts it: from services/byok, with nothing but its own settings.
      const service = spawn(process.execPath, ["start.mjs"], { cwd: join(release, "services/byok"), stdio: ["ignore", "pipe", "pipe"], env: {
        PATH: process.env.PATH, HOME: root, NODE_NO_WARNINGS: "1", PORT: String(port), HOST: "127.0.0.1", OCTOS_BASE_URL: `http://127.0.0.1:${octosPort}`,
        OCTOS_REGISTRY_ROOT: join(root, "registry"), OCTOS_LEARN_HISTORY_DB: join(root, "history.sqlite"), ...(worksheets ? { OCTOS_LEARN_WORKSHEET_PROTOTYPE: "true" } : {}) } });
      let errors = "";
      service.stderr.on("data", chunk => { errors += chunk; });
      const ended = new Promise(resolve => service.once("exit", resolve));
      try {
        await new Promise((resolve, reject) => {
          service.stdout.on("data", chunk => { if (String(chunk).includes("ready")) resolve(); });
          service.once("exit", code => reject(new Error(`the service ended with ${code}: ${errors}`)));
        });
        const ask = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: body ? "POST" : "GET", headers: { authorization: "Bearer synthetic", "x-learning-owner": "alice", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
        for (const path of ["/api/learn/byok", "/api/learn/history/runs", "/api/learn/lessons"]) assert.equal((await ask(path)).status, 200, path);
        const quiz = await ask("/api/learn/history/worksheets", { session_id: "learn-smoke", pack_id: "cn-g2-spring-math", language: "zh-CN", question_count: 5, style: "thinking", topic: "mixed", warmup_count: 3 });
        assert.equal(quiz.status, worksheets ? 200 : 404);
      } finally { service.kill(); await ended; }
    }
  } finally { await new Promise(resolve => octos.close(resolve)); await rm(root, { recursive: true, force: true }); }
});
