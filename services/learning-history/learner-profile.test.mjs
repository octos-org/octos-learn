import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHistoryHandler } from "./server.mjs";
import { HistoryStore } from "./store.mjs";
import { CURRICULA, GRADE_TERMS, SKILLS, validateLearnerProfile } from "./learner-profile-contract.mjs";

let root, store, handler, server, base;
const call = async (method, body, who = "alice", headers = { "x-learning-owner": who }) => {
  const response = await fetch(`${base}/api/learn/history/learner-profile`, { method, headers: { authorization: `Bearer ${who}`, "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
};
const profile = (change = {}) => ({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", age: 8, excluded_skills: ["division", "parentheses"], challenge_style: "thinking", notes: "喜欢火车", ...change });
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "learner-profile-"));
  store = new HistoryStore(join(root, "history.sqlite"));
  handler = createHistoryHandler({ store, fetchImpl: async (_url, options) => Response.json({ profile: { id: options.headers.authorization.replace("Bearer ", "") } }) });
  server = createServer((request, response) => void handler(request, response));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => { await new Promise(resolve => server.close(resolve)); store.close(); await rm(root, { recursive: true, force: true }); });

test("a profile is empty until saved, belongs to its account, and is replaced as a whole", async () => {
  assert.deepEqual((await call("GET")).body, { profile_id: "alice", learner_profile: null });
  const first = await call("PUT", { base_revision: 0, ...profile() });
  assert.equal(first.status, 200);
  const { updated_at, ...saved } = first.body.learner_profile;
  assert.ok(updated_at);
  assert.deepEqual([first.body.status, saved], ["saved", { owner: "alice", revision: 1, ...profile() }]);
  assert.equal((await call("GET", undefined, "bob")).body.learner_profile, null);
  const { age: _age, notes: _notes, ...bare } = profile({ challenge_style: "foundation" });
  const second = (await call("PUT", { base_revision: 1, ...bare })).body.learner_profile;
  assert.deepEqual([second.revision, second.challenge_style, "age" in second, "notes" in second], [2, "foundation", false, false]);
  assert.deepEqual((await call("GET")).body.learner_profile, second);
});

test("a write made from an older revision is refused with what is stored, and a repeated one is not", async () => {
  await call("PUT", { base_revision: 0, ...profile() });
  const again = await call("PUT", { base_revision: 0, ...profile() });
  assert.deepEqual([again.status, again.body.learner_profile.revision], [200, 1]);
  await call("PUT", { base_revision: 1, ...profile({ challenge_style: "olympiad" }) });
  for (const base_revision of [0, 1, 7]) {
    const stale = await call("PUT", { base_revision, ...profile({ challenge_style: "foundation" }) });
    assert.deepEqual([stale.status, stale.body.status, stale.body.profile_id, stale.body.learner_profile.challenge_style, stale.body.learner_profile.revision], [409, "conflict", "alice", "olympiad", 2]);
  }
});

test("a request must name the signed-in account, and only GET and PUT are served", async () => {
  for (const method of ["GET", "PUT"]) {
    const body = method === "PUT" ? { base_revision: 0, ...profile() } : undefined;
    assert.equal((await call(method, body, "alice", {})).status, 400);
    const other = await call(method, body, "alice", { "x-learning-owner": "bob" });
    assert.deepEqual([other.status, other.body.status], [409, undefined]);
  }
  assert.equal((await call("POST", { base_revision: 0, ...profile() })).status, 404);
  assert.equal(store.learnerProfile("alice"), null);
});

test("only known values are stored", async () => {
  const refused = [
    { region_curriculum: "mars" }, { region_curriculum: undefined }, { grade_term: "primary_7_spring" }, { grade_term: "primary_2" }, { grade_term: undefined },
    { age: 2 }, { age: 8.5 }, { age: "8" }, { age: null }, { excluded_skills: "division" }, { excluded_skills: ["没学除法"] }, { excluded_skills: ["division", "division"] },
    { excluded_skills: undefined }, { challenge_style: "hard" }, { notes: "" }, { notes: " 火车" }, { notes: "a\nb" }, { notes: "x".repeat(121) }, { notes: `${"x".repeat(119)}\ud83d` }, { owner: "bob" }, { revision: 3 },
  ];
  for (const change of refused) assert.equal((await call("PUT", { base_revision: 0, ...profile(change) })).status, 400, JSON.stringify(change));
  for (const base_revision of [undefined, -1, 1.5, "0"]) assert.equal((await call("PUT", { ...profile(), base_revision })).status, 400);
  assert.equal(store.learnerProfile("alice"), null);
  assert.equal((await call("PUT", { base_revision: 0, ...profile({ notes: `${"x".repeat(118)}😀`, excluded_skills: ["equations", "division"] }) })).status, 200);
  assert.deepEqual(store.learnerProfile("alice").excluded_skills, ["division", "equations"]);
});

test("the lists that other parts filter by are fixed: identifiers may be added, never changed", () => {
  for (const skill of ["multiplication", "division", "remainders", "parentheses", "fractions", "decimals", "negative_numbers", "equations"]) assert.ok(SKILLS.includes(skill), skill);
  assert.deepEqual(CURRICULA, ["cn_mainland", "sg_moe", "us_ccss", "uk_national", "ib_international"]);
  assert.ok(GRADE_TERMS.includes("primary_2_spring"));
  assert.throws(() => SKILLS.push("x"));
  assert.throws(() => validateLearnerProfile(null));
});
