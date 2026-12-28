import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryStore } from "./store.mjs";
import { evaluateAchievements, projectAchievements } from "./achievements.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

const candidate = TOPIC_MAPPINGS[0];
const approved = [{ ...candidate, status: "approved" }]; // Test content only; no production activation.
const slope = "cn:math:g8:linear-functions";
const at = (month, day) => `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T08:00:00.000Z`;
const base = (id, run, when) => ({ version: 1, id, occurred_at: when, device_id: "tv", session_id: `board-${run}`, run_id: run, log_id: `log-${run}`, course: candidate.course });
const beat = (id, run, when) => ({ ...base(id, run, when), kind: "beat_completed",
  data: { step_id: candidate.required_beats[2].split(":beat:")[0], beat_id: candidate.required_beats[2], presentation: "text" } });
const attempt = (id, run, when, hints) => ({ ...base(id, run, when), kind: "task_attempt",
  data: { task_id: "section-02-task-01", operation_id: id, result: "succeeded", hints_used: hints, value: 1 } });
const routed = (run, when, teacher) => ({ ...base(`route-${run}`, run, when), kind: "question_routed", question_id: `q-${run}`,
  data: { conversation_route: "direct-action", ...(teacher ? { teacher_id: teacher, teacher_name: teacher === "alan" ? "阿澜" : "豆豆" } : {}) } });
// The original four rules; the account-wide rules have their own tests.
const V1 = new Set(["first-footprint", "did-it-alone", "regular-guest", "reunion"]);
const ids = result => result.achievements.filter(item => V1.has(item.achievement_id)).map(item => `${item.achievement_id}:${item.scope}:${item.teacher_id}:${item.new}`);

test("achievements follow the rules once each, name the presenting teacher, and never repeat", () => {
  const store = new HistoryStore(":memory:");
  try {
    let n = 0;
    const clock = () => `2026-12-01T00:00:${String(n++).padStart(2, "0")}.000Z`;
    store.append("alice", [routed("r1", at(10, 1), "doudou"), beat("b1", "r1", at(10, 1)), attempt("a1", "r1", at(10, 1), 1)]);
    assert.deepEqual(ids(evaluateAchievements(store, "alice", { now: clock }, approved)), [`first-footprint::doudou:true`]);
    // A hinted success is not "did it alone"; the plain one is, in 阿澜's lesson.
    store.append("alice", [routed("r2", at(10, 3), "alan"), attempt("a2", "r2", at(10, 3), 0)]);
    store.append("alice", [routed("r3", at(10, 5), "doudou"), beat("b3", "r3", at(10, 5))]);
    const second = evaluateAchievements(store, "alice", { now: clock }, approved);
    assert.deepEqual(ids(second), [`first-footprint::doudou:false`, `did-it-alone::alan:true`, `regular-guest:${slope}:doudou:true`]);
    const guest = second.achievements.find(item => item.achievement_id === "regular-guest");
    assert.equal(guest.topic_name, "一次函数的图像与性质");
    assert.equal(guest.evidence_event_id, "b3");
    // Back after more than 14 days, in a course-pack run without a teacher.
    store.append("alice", [beat("b4", "r4", at(10, 25))]);
    const third = evaluateAchievements(store, "alice", { now: clock }, approved);
    assert.deepEqual(ids(third).at(-1), `reunion:${slope}:null:true`);
    assert.equal(evaluateAchievements(store, "alice", { now: clock }, approved).achievements.every(item => !item.new), true);
    assert.deepEqual(evaluateAchievements(store, "bob", { now: clock }, approved).achievements, []);
  } finally { store.close(); }
});

test("an award whose evidence was deleted is withdrawn and re-earned only from what remains", () => {
  const store = new HistoryStore(":memory:");
  try {
    store.append("alice", [routed("r1", at(10, 1), "alan"), attempt("a1", "r1", at(10, 1), 0)]);
    store.append("alice", [routed("r2", at(10, 2), "doudou"), attempt("a2", "r2", at(10, 2), 0)]);
    assert.equal(evaluateAchievements(store, "alice", {}, approved).achievements.find(item => item.achievement_id === "did-it-alone").teacher_id, "alan");
    store.deleteRun("alice", "r1");
    const after = evaluateAchievements(store, "alice", {}, approved).achievements.find(item => item.achievement_id === "did-it-alone");
    assert.deepEqual([after.evidence_event_id, after.teacher_id, after.new], ["a2", "doudou", true]);
  } finally { store.close(); }
});

test("regular guest counts the learner's local days, not UTC days", () => {
  const store = new HistoryStore(":memory:");
  try {
    // 15:30 and 16:30 UTC fall on the same UTC day but different days at UTC+8.
    store.append("alice", [beat("b1", "r1", "2026-10-01T15:30:00.000Z"), beat("b2", "r2", "2026-10-01T16:30:00.000Z"), beat("b3", "r3", "2026-10-03T08:00:00.000Z")]);
    assert.equal(evaluateAchievements(store, "alice", { utcOffsetMinutes: 0 }, approved).achievements.some(item => item.achievement_id === "regular-guest"), false);
    const store2 = new HistoryStore(":memory:");
    try {
      store2.append("alice", [beat("b1", "r1", "2026-10-01T15:30:00.000Z"), beat("b2", "r2", "2026-10-01T16:30:00.000Z"), beat("b3", "r3", "2026-10-03T08:00:00.000Z")]);
      assert.equal(evaluateAchievements(store2, "alice", { utcOffsetMinutes: 480 }, approved).achievements.some(item => item.achievement_id === "regular-guest"), true);
    } finally { store2.close(); }
  } finally { store.close(); }
});

test("awards stay when the counting basis changes later; only deleted evidence withdraws them", () => {
  const store = new HistoryStore(":memory:");
  try {
    store.append("alice", [routed("r1", at(10, 1), "alan"), attempt("a1", "r1", at(10, 1), 0)]);
    assert.equal(evaluateAchievements(store, "alice", {}, approved).achievements.some(item => item.achievement_id === "did-it-alone"), true);
    // The course mapping is withdrawn (or a catalog upgrade supersedes analysis): the map
    // no longer counts the fact, but the earned award and its evidence remain.
    const later = evaluateAchievements(store, "alice", {}, []);
    assert.deepEqual(later.achievements.filter(item => V1.has(item.achievement_id)).map(item => [item.achievement_id, item.evidence_event_id]), [["did-it-alone", "a1"]]);
  } finally { store.close(); }
});

test("titles: the default is always held, others only while their achievement is earned", async () => {
  const { chooseTitle, currentTitle } = await import("./achievements.mjs");
  const store = new HistoryStore(":memory:");
  try {
    assert.equal(currentTitle(store, "alice").name, "启明学徒");
    assert.throws(() => chooseTitle(store, "alice", "night-owl"), /not earned/);
    assert.throws(() => chooseTitle(store, "alice", "first-question"), /Unknown title/);
    // A segment completed at 22:00 local earns 星夜学者.
    store.append("alice", [routed("r1", at(10, 1), "alan"), beat("b1", "r1", "2026-10-01T14:00:00.000Z")]);
    const result = evaluateAchievements(store, "alice", { utcOffsetMinutes: 480 }, approved);
    assert.equal(result.achievements.some(item => item.achievement_id === "night-owl"), true);
    assert.equal(chooseTitle(store, "alice", "night-owl").title.name, "星夜学者");
    assert.equal(evaluateAchievements(store, "alice", { utcOffsetMinutes: 480 }, approved).title.name, "星夜学者");
    assert.equal(currentTitle(store, "bob").name, "启明学徒");
    // Deleting the evidence withdraws the achievement, and the title falls back.
    store.deleteRun("alice", "r1");
    evaluateAchievements(store, "alice", { utcOffsetMinutes: 480 }, approved);
    assert.equal(currentTitle(store, "alice").name, "启明学徒");
    assert.equal(chooseTitle(store, "alice", "default").title.id, "default");
  } finally { store.close(); }
});

const sheet = (id, when, topic, correct = 1) => ({
  version: 1, id: `worksheet:${id}:${correct * 50}`, kind: "worksheet_settled", occurred_at: when,
  device_id: "worksheets", session_id: id, run_id: `worksheet:${id}`,
  data: { worksheet_id: id, teacher_id: "alan", mode: "regular", questions: 2, correct, percent: correct * 50,
    topic_results: { [topic]: { attempted: 2, correct } } },
});

test("aggregate awards include exactly the contributing runs at their first crossing", () => {
  const store = new HistoryStore(":memory:");
  try {
    const papers = [2, 0, 2, 1, 2].map((correct, i) => sheet(String(i), at(5, i + 1), slope, correct));
    const correction = sheet("3", at(5, 6), slope, 2);
    store.append("alice", [...papers, correction, sheet("later", at(5, 7), slope, 2)]);
    store.db.exec("PRAGMA query_only=ON");
    const { awards } = projectAchievements(store, "alice");
    const sources = id => awards.find(a => a.achievement_id === id).run_ids;
    assert.deepEqual(sources("worksheet-three"), papers.slice(0, 3).map(p => p.run_id));
    assert.deepEqual(sources("worksheet-perfect-3"), [papers[0].run_id, papers[2].run_id, papers[4].run_id]);
    assert.deepEqual(sources("worksheet-streak-3"), papers.slice(2).map(p => p.run_id));
    assert.equal(awards.find(a => a.achievement_id === "worksheet-streak-3").event.id, correction.id);
  } finally { store.close(); }
});

test("worksheet stars drive map ladders, hard prerequisites and rings, but never unassisted task awards", async () => {
  const { topicCatalog } = await import("./topic-catalog.mjs");
  const store = new HistoryStore(":memory:");
  const read = () => evaluateAchievements(store, "alice", {}, []);
  try {
    const ids = [...new Set(["cn:math:g1:add-five", "cn:math:g1:facts-to-ten", ...topicCatalog().list({ includeDisabled: false }).map(t => t.id)])].slice(0, 10);
    const papers = ids.map((topic, i) => sheet(`p${i}`, at(5, i + 1), topic));
    store.append("alice", papers.slice(0, 5));
    const halfway = read();
    assert.equal(halfway.progress.find(a => a.achievement_id === "ten-stars").current, 5);
    store.append("alice", papers.slice(5));
    const visits = [11, 12, 13, 14].map(n => sheet(`visit${n}`, at(5, n), ids[0], 0));
    store.append("alice", visits);
    // A later revision must not move the original first star or fifth day.
    store.append("alice", [sheet("p0", at(6, 1), ids[0], 2)]);
    const awards = new Map(read().achievements.map(item => [item.achievement_id, item]));
    const projected = projectAchievements(store, "alice", {}, []).awards;
    assert.deepEqual(projected.find(a => a.achievement_id === "ten-stars").run_ids, papers.map(p => p.run_id));
    for (const [id, event] of [["first-star", papers[0]], ["ten-stars", papers[9]], ["first-constellation", papers[1]], ["ring-max", visits[3]]]) {
      const award = awards.get(id);
      assert.deepEqual([award.evidence_event_id, award.earned_at, award.teacher_id], [event.id, event.occurred_at, "alan"], id);
    }
    assert.ok(!awards.has("did-it-alone"));
    store.deleteRun("alice", papers[1].run_id);
    assert.ok(!read().achievements.some(a => a.achievement_id === "ten-stars"));
  } finally { store.close(); }
});

test("a ring requires both five distinct days and a lit star, with one revision per worksheet", () => {
  const store = new HistoryStore(":memory:");
  const ring = () => evaluateAchievements(store, "alice", {}, []).achievements.find(a => a.achievement_id === "ring-max");
  try {
    store.append("alice", [1, 2, 3, 4].map(n => sheet(String(n), at(5, n), slope, 0)));
    store.append("alice", [sheet("4", at(5, 5), slope)]);
    assert.equal(ring(), undefined);
    store.append("alice", [sheet("5", at(5, 6), slope, 0)]);
    assert.equal(ring().earned_at, at(5, 6));
    const other = "cn:math:g1:add-five";
    store.append("bob", [1, 2, 3, 4, 5].map(n => sheet(String(n), at(5, n), other, 0)));
    const later = sheet("5", at(6, 1), other);
    store.append("bob", [later]);
    const award = evaluateAchievements(store, "bob").achievements.find(a => a.achievement_id === "ring-max");
    assert.deepEqual([award.earned_at, award.evidence_event_id], [later.occurred_at, later.id]);
  } finally { store.close(); }
});

test("mistake medals use only the grading at the requested cursor and retain both boards as evidence", () => {
  const store = new HistoryStore(":memory:");
  try {
    const original = sheet("miss", at(5, 1), slope, 0), review = sheet("review", at(5, 2), slope, 1);
    original.data.family_outcomes = { "queue-total": { correct: 0, incorrect: 1 } };
    Object.assign(review.data, { mode: "review", teacher_id: "alan", family_outcomes: { "queue-total": { correct: 1, incorrect: 0 } } });
    const { through } = store.append("alice", [original]);
    store.append("alice", [review]);
    const project = through => projectAchievements(store, "alice", { through }).awards.filter(a => a.achievement_id.startsWith("mistake-"));
    assert.deepEqual(project(through), []);
    assert.deepEqual(project().map(a => a.achievement_id), ["mistake-first-clear", "mistake-zero"]);
    for (const award of project()) {
      assert.equal(award.teacher_id, "alan");
      assert.deepEqual(award.run_ids, [original.run_id, review.run_id]);
    }
    evaluateAchievements(store, "alice");
    store.deleteSession("alice", original.session_id);
    assert.ok(!evaluateAchievements(store, "alice").achievements.some(a => a.achievement_id.startsWith("mistake-")));
  } finally { store.close(); }
});

test("event-only papers use first settlement sequence even if a clock moves backwards", () => {
  const store = new HistoryStore(":memory:");
  try {
    const source = sheet("z", at(5, 3), slope, 0);
    const review = sheet("a", at(5, 1), slope, 1);
    const revised = sheet("z", at(5, 4), slope, 1);
    for (const event of [source, revised]) event.data.family_outcomes = { "queue-total": { correct: event.data.correct, incorrect: 1 } };
    Object.assign(review.data, { mode: "review", family_outcomes: { "queue-total": { correct: 1, incorrect: 0 } } });
    store.append("alice", [source, review, revised]);
    const zero = projectAchievements(store, "alice").awards.find(a => a.achievement_id === "mistake-zero");
    assert.equal(zero.event.id, review.id);
    assert.deepEqual(zero.run_ids, [source.run_id, review.run_id]);
  } finally { store.close(); }
});
