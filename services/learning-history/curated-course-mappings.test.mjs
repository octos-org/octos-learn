import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { queryLearningMap } from "./map-progress.mjs";
import { HistoryStore } from "./store.mjs";
import { topicCatalog } from "./topic-catalog.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";
import { queryRunCoverage } from "./topic-query.mjs";

const links = JSON.parse(readFileSync(new URL("../../src/learning/map/topic-course-packs.json", import.meta.url)));
const curated = TOPIC_MAPPINGS.slice(3);
let n = 0;
const event = (map, kind, data, run = "run") => ({ version: 1, id: `event-${++n}`, kind, occurred_at: "2026-12-30T08:00:00.000Z",
  device_id: "device", session_id: `session-${run}`, run_id: run, log_id: `log-${run}`, course: map.course, data });
const beat = (map, id, run) => event(map, "beat_completed", { step_id: id.split(":beat:")[0], beat_id: id, presentation: "audio" }, run);
const attempt = (map, task_id, result, hints_used, run) => event(map, "task_attempt",
  { task_id, operation_id: `operation-${n}`, result, hints_used }, run);
const using = work => { const store = new HistoryStore(":memory:"); try { return work(store); } finally { store.close(); } };
const send = (store, owner, events) => { for (let i = 0; i < events.length; i += 50) for (const r of store.append(owner, events.slice(i, i + 50)).results) assert.equal(r.status, "accepted", JSON.stringify(r)); };
const state = (store, owner = "synthetic-a") => new Map(queryLearningMap(store, owner).topics.map(t => [t.topic_id, t]));

test("each of the 66 curated lessons is pinned to the topic the star map links it to", () => {
  assert.equal(curated.length, 66);
  assert.deepEqual(Object.fromEntries(curated.map(map => [map.objectives[0].topic_id, map.course.id])), links.packs);
  for (const map of curated) {
    assert.equal(map.objectives.length, 1);
    assert.deepEqual(map.objectives[0].beat_ids, map.required_beats);
    assert.ok(topicCatalog().isEnabled(map.objectives[0].topic_id));
  }
  assert.equal(new Set(TOPIC_MAPPINGS.map(map => map.id)).size, TOPIC_MAPPINGS.length);
});

test("playing any beat of any lesson reaches its own topic only, and playing them all never grants more than explored", () => using(store => {
  for (const map of curated) send(store, "synthetic-a", map.required_beats.map(id => beat(map, id, map.course.id)));
  const topics = state(store);
  assert.deepEqual([...topics.keys()].sort(), Object.keys(links.packs).sort());
  for (const map of curated) {
    const topic = topics.get(map.objectives[0].topic_id);
    assert.equal(topic.state, "explored");
    assert.equal(topic.evidence.played_beats, map.required_beats.length);
    assert.equal(queryRunCoverage(store, "synthetic-a", map.course.id).course_playback.complete, true);
  }
  assert.deepEqual(queryLearningMap(store, "synthetic-b").topics, []);
}));

test("a lesson recommended for review does not light the topic that recommends it", () => using(store => {
  for (const [review, taught] of Object.entries(links.reviews)) {
    const map = curated.find(item => item.objectives[0].topic_id === taught);
    send(store, "synthetic-a", [beat(map, map.required_beats[0], taught)]);
    const topics = state(store);
    assert.equal(topics.get(taught).state, "explored");
    assert.equal(topics.has(review), false);
  }
}));

test("an exercise is what moves a star past explored, and only without hints lights it", () => using(store => {
  const withTasks = curated.filter(map => map.objectives[0].task_ids.length);
  assert.ok(withTasks.length);
  for (const map of withTasks) {
    const { topic_id, task_ids } = map.objectives[0], [task] = task_ids;
    const now = () => state(store).get(topic_id).state;
    send(store, "synthetic-a", [attempt(map, task, "failed", 0, "x")]); assert.equal(now(), "practising");
    send(store, "synthetic-a", [attempt(map, task, "succeeded", 1, "x")]); assert.equal(now(), "practising");
    send(store, "synthetic-a", [attempt(map, task, "succeeded", 0, "x")]); assert.equal(now(), "did-it");
  }
}));

test("another release of a lesson, or an unknown beat, does not count", () => using(store => {
  const map = curated[0];
  send(store, "synthetic-a", [beat({ course: { ...map.course, sha256: "f".repeat(64) } }, map.required_beats[0], "other"), beat(map, `${map.course.id}:step:section-99:beat:moment-01`, "unknown")]);
  assert.equal(state(store).size, 0);
}));

test("sending the same playback again changes nothing", () => using(store => {
  const map = curated[0], once = map.required_beats.map(id => beat(map, id, "again"));
  send(store, "synthetic-a", once);
  const before = state(store).get(map.objectives[0].topic_id);
  store.append("synthetic-a", once);
  assert.deepEqual(state(store).get(map.objectives[0].topic_id), before);
}));
