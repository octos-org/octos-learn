import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryStore } from "./store.mjs";
import { localDay, queryLearningMap, topicState } from "./map-progress.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

const candidate = TOPIC_MAPPINGS[0];
const approved = [{ ...candidate, status: "approved" }];
const pending = [{ ...candidate, status: "pending-review" }];
const at = (day, hour = 8) => `2026-10-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`;
const beat = (id, index, { run = "run-1", day = 21 } = {}) => ({ version: 1, id, kind: "beat_completed", occurred_at: at(day), device_id: "tv",
  session_id: `board-${run}`, run_id: run, log_id: `log-${run}`, course: candidate.course,
  data: { step_id: candidate.required_beats[index].split(":beat:")[0], beat_id: candidate.required_beats[index], presentation: "text" } });
// section-02-task-01 belongs to the gradient objective (mt_WBdHkc2HTf).
const attempt = (id, { result = "failed", hints = 0, day = 21, run = "run-1" } = {}) => ({ ...beat(id, 2, { run, day }), kind: "task_attempt",
  data: { task_id: "section-02-task-01", operation_id: id, result, hints_used: hints, value: 1 } });

test("states rise from explored to practising to did-it, and a hinted success stays practising", () => {
  assert.equal(topicState([]), null);
  assert.equal(topicState([beat("b", 2)]), "explored");
  assert.equal(topicState([beat("b", 2), attempt("a")]), "practising");
  assert.equal(topicState([attempt("a", { result: "succeeded", hints: 1 })]), "practising");
  assert.equal(topicState([attempt("a", { result: "succeeded", hints: 1 }), attempt("b", { result: "succeeded" })]), "did-it");
});

test("the map shows only topics with associated facts, from an approved mapping, with evidence the teacher can quote", () => {
  const store = new HistoryStore(":memory:");
  try {
    store.append("alice", [beat("b1", 2), beat("b2", 2, { run: "run-2", day: 23 }), attempt("a1", { result: "succeeded", hints: 1, day: 23, run: "run-2" })]);
    store.append("bob", [attempt("bob-a", { result: "succeeded" })]);
    // A pending mapping counts nothing: the map stays empty instead of guessing.
    assert.deepEqual(queryLearningMap(store, "alice", {}, pending).topics, []);
    const map = queryLearningMap(store, "alice", {}, approved);
    assert.equal(map.rules_version, "map-states-v1");
    assert.equal(map.taxonomy.commit, "c7ed549758d9fb430c4af54886c658e78162a0b1");
    const slope = map.topics.find(topic => topic.topic_id === "mt_WBdHkc2HTf");
    assert.equal(slope.state, "practising");
    assert.equal(slope.subject, "Mathematics");
    assert.deepEqual(slope.evidence, { played_beats: 2, runs: 2, task_attempts: 1, unassisted_successes: 0, assisted_successes: 1,
      worksheets: 0, worksheet_attempts: 0, worksheet_correct: 0,
      days: ["2026-10-21", "2026-10-23"], first_at: at(21), last_at: at(23) });
    // mt_-3udyo6VyB has mapped beats in section 4 only; none were played.
    assert.equal(map.topics.some(topic => topic.topic_id === "mt_-3udyo6VyB"), false);
    store.append("alice", [attempt("a2", { result: "succeeded", day: 24, run: "run-3" })]);
    assert.equal(queryLearningMap(store, "alice", {}, approved).topics.find(topic => topic.topic_id === "mt_WBdHkc2HTf").state, "did-it");
    assert.equal(queryLearningMap(store, "bob", {}, approved).topics[0].evidence.unassisted_successes, 1);
  } finally { store.close(); }
});

test("days follow the learner's local calendar", () => {
  assert.equal(localDay("2026-10-21T17:30:00.000Z", 480), "2026-10-22");
  assert.equal(localDay("2026-10-21T17:30:00.000Z", 0), "2026-10-21");
});

test("a saved taught lesson marks its star map topic as taught, without changing its state", () => {
  const store = new HistoryStore(":memory:");
  const taught = (lesson, version, topic = "mt_WBdHkc2HTf") => ({ version: 1, id: `taught:${lesson}:${version}`, kind: "lesson_taught", occurred_at: at(22), device_id: "learner-lessons",
    session_id: "learner-lessons", run_id: `taught:${lesson}`, data: { lesson_id: lesson, topic_id: topic, cards: 2, practice_tasks: 0, content_sha256: version.repeat(64) } });
  store.append("alice", [taught("rec-a", "a"), taught("rec-a", "b"), taught("rec-b", "c"), taught("rec-c", "d", "mt_not_in_catalog")]);
  const map = queryLearningMap(store, "alice", {}, approved);
  assert.deepEqual(map.taught.map(({ topic_id, lessons }) => ({ topic_id, lessons })), [{ topic_id: "mt_WBdHkc2HTf", lessons: 2 }]);
  assert.deepEqual(map.topics, []);
  store.deleteRun("alice", "taught:rec-a");
  assert.equal(queryLearningMap(store, "alice", {}, approved).taught[0].lessons, 1);
  store.close();
});

test("worksheet stars are catalog-bound, owner-scoped and monotone across courses, sheets and corrections", () => {
  const store = new HistoryStore(":memory:");
  const topic = "mt_WBdHkc2HTf";
  const sheet = (id, day, correct) => ({ version: 1, id: `worksheet:${id}:${correct * 50}`, kind: "worksheet_settled",
    occurred_at: at(day, 21), device_id: "worksheets", session_id: id, run_id: `worksheet:${id}`,
    data: { worksheet_id: id, mode: "regular", questions: 2, correct, percent: correct * 50,
      topic_results: { [topic]: { attempted: 1, correct }, mt_not_in_catalog: { attempted: 1, correct: 0 } } } });
  const map = through => queryLearningMap(store, "alice", { through, utcOffsetMinutes: 480 }, approved);
  try {
    store.append("bob", [sheet("one", 20, 1)]);
    const { through } = store.append("alice", [sheet("one", 21, 0)]);
    const initial = map(through);
    assert.deepEqual(initial.topics.map(item => [item.topic_id, item.state]), [[topic, "practising"]]);
    assert.deepEqual(initial.topics[0].evidence.days, ["2026-10-22"]);
    assert.equal(initial.topics[0].evidence.runs, 0);
    store.append("alice", [sheet("one", 22, 1), beat("later", 2, { day: 23 }), attempt("hint", { day: 24, hints: 1, result: "succeeded" }), sheet("two", 25, 0)]);
    assert.deepEqual(map(through), initial);
    const [star] = map().topics;
    assert.equal(star.state, "did-it");
    assert.deepEqual(star.evidence, { worksheets: 2, worksheet_attempts: 2, worksheet_correct: 1,
      days: ["2026-10-23", "2026-10-24", "2026-10-26"], first_at: at(22, 21), last_at: at(25, 21),
      runs: 1, played_beats: 1, task_attempts: 1, assisted_successes: 1, unassisted_successes: 0 });
    store.deleteRun("alice", "worksheet:one");
    assert.equal(map().topics[0].state, "practising");
    store.append("alice", [attempt("earlier", { result: "succeeded", day: 20 })]);
    assert.equal(map().topics[0].state, "did-it");
    assert.equal(map().topics[0].evidence.first_at, at(20));
  } finally { store.close(); }
});
