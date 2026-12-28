import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryStore } from "./store.mjs";
import { evaluateAchievements } from "./achievements.mjs";
import { isMonth, isWeekStart, queryMonthlyReport, queryWeeklyReport, weekStartOf } from "./weekly-report.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

const candidate = TOPIC_MAPPINGS[0];
const approved = [{ ...candidate, status: "approved" }]; // Test content only; no production activation.
const slope = "cn:math:g8:linear-functions";
const base = (id, run, when) => ({ version: 1, id, occurred_at: when, device_id: "tv", session_id: `board-${run}`, run_id: run, log_id: `log-${run}`, course: candidate.course });
const beat = (id, run, when) => ({ ...base(id, run, when), kind: "beat_completed",
  data: { step_id: candidate.required_beats[2].split(":beat:")[0], beat_id: candidate.required_beats[2], presentation: "text" } });
const attempt = (id, run, when, hints, result = "succeeded") => ({ ...base(id, run, when), kind: "task_attempt",
  data: { task_id: "section-02-task-01", operation_id: id, result, hints_used: hints, value: 1 } });
const question = (id, run, when) => ({ ...base(id, run, when), kind: "question_submitted", question_id: `q-${id}`, data: { text: "斜率是什么？", modality: "text" } });
const report = (store, weekStart, utcOffsetMinutes = 480) => queryWeeklyReport(store, "alice", { weekStart, utcOffsetMinutes }, approved);

test("weeks start on the local Monday", () => {
  assert.equal(weekStartOf("2026-10-18"), "2026-10-12");
  assert.equal(weekStartOf("2026-10-12"), "2026-10-12");
  assert.deepEqual(["2026-10-12", "2026-10-13", "2026-02-30", "x"].map(isWeekStart), [true, false, false, false]);
});

test("a week reports what happened and which states changed, with the fact behind each change", () => {
  const store = new HistoryStore(":memory:");
  try {
    // Previous week: explored. This week: a hinted success, then one without hints.
    store.append("alice", [beat("b1", "r1", "2026-10-08T02:00:00.000Z")]);
    store.append("alice", [question("q1", "r2", "2026-10-13T02:00:00.000Z"), attempt("a1", "r2", "2026-10-13T02:05:00.000Z", 1),
      attempt("a2", "r3", "2026-10-15T02:00:00.000Z", 0), beat("b2", "r3", "2026-10-15T02:10:00.000Z")]);
    evaluateAchievements(store, "alice", { utcOffsetMinutes: 480 }, approved);
    const week = report(store, "2026-10-12");
    assert.deepEqual(week.activity, { days: ["2026-10-13", "2026-10-15"], runs: 2, played_beats: 1, task_attempts: 2, unassisted_successes: 1, questions: 1, worksheets: 0, worksheet_items: 0, worksheet_correct: 0 });
    assert.deepEqual(week.topics.map(topic => [topic.topic_id, topic.state_before, topic.state_after, topic.change?.evidence_event_id]),
      [[slope, "explored", "did-it", "a2"]]);
    // Third local learning day on the topic (10-08, 10-13, 10-15).
    assert.deepEqual(week.achievements.map(item => item.achievement_id).filter(id => ["first-footprint", "did-it-alone", "regular-guest", "reunion"].includes(id)), ["did-it-alone", "regular-guest"]);
    assert.equal(week.first_week, "2026-10-05");
    // The earlier week shows the first footprint only.
    const earlier = report(store, "2026-10-05");
    assert.deepEqual(earlier.topics.map(topic => [topic.state_before, topic.state_after]), [[null, "explored"]]);
    assert.deepEqual(earlier.achievements.map(item => item.achievement_id).filter(id => ["first-footprint", "did-it-alone", "regular-guest", "reunion"].includes(id)), ["first-footprint"]);
    // An empty week has no topics and no changes, not a negative statement.
    const empty = report(store, "2026-10-19");
    assert.deepEqual([empty.activity.runs, empty.topics, empty.achievements], [0, [], []]);
    assert.notEqual(empty.report_sha256, week.report_sha256);
    assert.equal(queryWeeklyReport(store, "bob", { weekStart: "2026-10-12" }, approved).activity.runs, 0);
  } finally { store.close(); }
});

test("a topic practised again without a higher state has no change", () => {
  const store = new HistoryStore(":memory:");
  try {
    store.append("alice", [attempt("a1", "r1", "2026-10-06T02:00:00.000Z", 0), attempt("a2", "r2", "2026-10-14T02:00:00.000Z", 0)]);
    const [topic] = report(store, "2026-10-12").topics;
    assert.deepEqual([topic.state_before, topic.state_after, topic.change, topic.task_attempts], ["did-it", "did-it", null, 1]);
  } finally { store.close(); }
});

test("the week boundary follows the learner's offset, and deleted facts leave the report", () => {
  const store = new HistoryStore(":memory:");
  try {
    // Sunday 23:30 at UTC+8 is still the earlier week there, but Monday at UTC+9.
    store.append("alice", [beat("b1", "r1", "2026-10-18T15:30:00.000Z")]);
    assert.equal(report(store, "2026-10-12", 480).activity.played_beats, 1);
    assert.equal(report(store, "2026-10-19", 540).activity.played_beats, 1);
    store.deleteRun("alice", "r1");
    assert.deepEqual([report(store, "2026-10-12").activity.played_beats, report(store, "2026-10-12").first_week], [0, null]);
  } finally { store.close(); }
});

test("a month reports the same facts over the local calendar month, with days per week", () => {
  const store = new HistoryStore(":memory:");
  try {
    // 09-30 23:30 local (UTC+8) is still September; 10-31 16:30 UTC is 11-01 local.
    store.append("alice", [beat("b0", "r0", "2026-09-30T15:30:00.000Z"), beat("b1", "r1", "2026-10-08T02:00:00.000Z"),
      question("q1", "r2", "2026-10-13T02:00:00.000Z"), attempt("a1", "r2", "2026-10-13T02:05:00.000Z", 1),
      attempt("a2", "r3", "2026-10-15T02:00:00.000Z", 0), beat("b9", "r9", "2026-10-31T16:30:00.000Z")]);
    evaluateAchievements(store, "alice", { utcOffsetMinutes: 480 }, approved);
    const month = queryMonthlyReport(store, "alice", { month: "2026-10", utcOffsetMinutes: 480 }, approved);
    assert.equal(month.rules_version, "report-month-v1");
    assert.deepEqual(month.activity, { days: ["2026-10-08", "2026-10-13", "2026-10-15"], runs: 3, played_beats: 1, task_attempts: 2, unassisted_successes: 1, questions: 1, worksheets: 0, worksheet_items: 0, worksheet_correct: 0 });
    assert.deepEqual(month.weeks, [{ week_start: "2026-10-05", days: 1 }, { week_start: "2026-10-12", days: 2 }]);
    assert.deepEqual(month.topics.map(topic => [topic.state_before, topic.state_after, topic.change?.evidence_event_id]), [["explored", "did-it", "a2"]]);
    assert.equal(month.first_month, "2026-09");
    assert.deepEqual(queryMonthlyReport(store, "alice", { month: "2026-11", utcOffsetMinutes: 480 }, approved).activity.days, ["2026-11-01"]);
    assert.deepEqual(["2026-10", "2026-13", "2026-1", "x"].map(isMonth), [true, false, false, false]);
    assert.throws(() => queryMonthlyReport(store, "alice", { month: "2026-13" }, approved), /YYYY-MM/);
  } finally { store.close(); }
});


const paper = (id, when, correct) => ({
  version: 1, id: `worksheet:${id}:${correct * 25}`, kind: "worksheet_settled", occurred_at: when,
  device_id: "worksheets", session_id: id, run_id: `worksheet:${id}`,
  data: { worksheet_id: id, mode: "regular", questions: 4, attempted: 3, correct, percent: correct * 25,
    topic_results: { [slope]: { attempted: 2, correct }, "cn:math:g1:queue": { attempted: 1, correct: 0 } } },
});

test("worksheet-only weeks and months use local days, actual answers, and the first event to raise each topic", () => {
  const store = new HistoryStore(":memory:");
  const week = through => queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480, through }, approved);
  const month = through => queryMonthlyReport(store, "alice", { month: "2026-10", utcOffsetMinutes: 480, through }, approved);
  try {
    const original = paper("p", "2026-10-11T16:00:00.000Z", 0), corrected = paper("p", "2026-10-13T08:00:00.000Z", 1);
    const { through } = store.append("alice", [original]);
    const priorWeek = week(), priorMonth = month();
    assert.equal(priorWeek.first_week, "2026-10-12");
    assert.equal(priorMonth.first_month, "2026-10");
    assert.equal(priorWeek.topics.find(t => t.topic_id === slope).state_after, "practising");
    assert.equal(week(0).first_week, null);
    assert.equal(month(0).first_month, null);
    store.append("alice", [corrected, paper("p", "2026-10-14T12:00:00.000Z", 2),
      paper("other", "2026-10-15T01:00:00.000Z", 0), paper("next", "2026-10-18T16:00:00.000Z", 1)]);
    assert.deepEqual(week(through), priorWeek);
    assert.deepEqual(month(through), priorMonth);
    const current = week();
    assert.notEqual(current.report_sha256, priorWeek.report_sha256);
    assert.equal(week().report_sha256, current.report_sha256);
    assert.deepEqual(current.activity, { days: ["2026-10-12", "2026-10-15"], runs: 0, played_beats: 0, task_attempts: 0,
      questions: 0, unassisted_successes: 0, worksheets: 2, worksheet_items: 6, worksheet_correct: 2 });
    assert.deepEqual(current.topics.map(t => [t.topic_id, t.state_before, t.state_after, t.worksheet_attempts, t.worksheet_correct, t.change]),
      [["cn:math:g1:queue", null, "practising", 2, 0, { evidence_event_id: original.id, occurred_at: original.occurred_at, kind: "worksheet_settled" }],
        [slope, null, "did-it", 4, 2, { evidence_event_id: corrected.id, occurred_at: corrected.occurred_at, kind: "worksheet_settled" }]]);
    const october = month();
    assert.deepEqual(october.weeks, [{ week_start: "2026-10-12", days: 2 }, { week_start: "2026-10-19", days: 1 }]);
    assert.deepEqual([october.activity.worksheets, october.activity.worksheet_items, october.activity.worksheet_correct], [3, 9, 3]);
    assert.equal(october.topics.find(t => t.topic_id === slope).change.evidence_event_id, corrected.id);
  } finally { store.close(); }
});

test("a correction across both boundaries raises the prior state without repeating work or changing closed reports", () => {
  const store = new HistoryStore(":memory:");
  const week = (weekStart, through) => queryWeeklyReport(store, "alice", { weekStart, through }, approved);
  const month = (month, through) => queryMonthlyReport(store, "alice", { month, through }, approved);
  try {
    store.append("alice", [beat("beat", "course", "2026-05-22T00:00:00.000Z"), paper("w", "2026-05-31T23:59:59.999Z", 0)]);
    const may = month("2026-05"), sunday = week("2026-05-25"), through = may.through;
    assert.equal(sunday.topics.find(t => t.topic_id === slope).state_before, "explored");
    assert.equal(sunday.topics.find(t => t.topic_id === slope).change.kind, "worksheet_settled");
    const correction = paper("w", "2026-06-01T00:00:00.000Z", 1);
    store.append("alice", [correction]);
    assert.equal(week("2026-05-25").report_sha256, sunday.report_sha256);
    assert.equal(month("2026-05").report_sha256, may.report_sha256);
    assert.deepEqual(month("2026-06", through).topics, []);
    assert.deepEqual(week("2026-06-01", through).topics, []);
    for (const later of [month("2026-06"), week("2026-06-01")]) {
      const { activity: a, topics } = later;
      assert.deepEqual([a.days, a.worksheets, a.worksheet_items, a.worksheet_correct], [[], 0, 0, 0]);
      assert.deepEqual(topics.map(t => [t.topic_id, t.state_before, t.state_after, t.change.evidence_event_id, t.worksheet_attempts, t.worksheet_correct]),
        [[slope, "practising", "did-it", correction.id, 0, 0]]);
    }
    store.append("alice", [attempt("failed", "again", "2026-06-08T10:00:00.000Z", 0, "failed")]);
    const [topic] = week("2026-06-08").topics;
    assert.deepEqual([topic.state_before, topic.state_after, topic.change], ["did-it", "did-it", null]);
  } finally { store.close(); }
});

test("zero worksheet fields preserve the previous report digest and its existing comment", () => {
  const store = new HistoryStore(":memory:");
  try {
    // Keep the original digest fixture free of in-period awards.
    store.append("alice", [beat("earlier", "prior", "2026-10-06T02:00:00.000Z")]);
    store.append("alice", [beat("b", "r", "2026-10-13T02:00:00.000Z")]);
    const week = queryWeeklyReport(store, "alice", { weekStart: "2026-10-12" }, []);
    assert.equal(week.report_sha256, "1f45174fddf5f6aaad0f74fdea4bb3f98453f29cbcc382cc4ca31a2a6c316942");
  } finally { store.close(); }
});

test("simultaneous papers follow event sequence for map changes, awards and teacher attribution", () => {
  const store = new HistoryStore(":memory:");
  try {
    const when = "2026-06-01T12:00:00.000Z";
    const papers = ["z", "m", "a"].map((id, i) => {
      const event = paper(id, when, 1);
      event.data.teacher_id = ["alan", "doudou", "sufei"][i];
      return event;
    });
    const { through } = store.append("alice", papers.slice(0, 2));
    const week = through => queryWeeklyReport(store, "alice", { weekStart: "2026-06-01", through, analysis_through: 0 });
    const earlier = week(through);
    store.append("alice", [papers[2]]);
    evaluateAchievements(store, "alice");
    assert.deepEqual(week(through), earlier);
    assert.ok(!earlier.achievements.some(a => a.achievement_id === "worksheet-three"));
    const current = week();
    assert.equal(current.topics.find(t => t.topic_id === slope).change.evidence_event_id, papers[0].id);
    for (const [id, teacher] of [["first-star", "alan"], ["worksheet-first", "alan"], ["worksheet-three", "sufei"]]) {
      assert.equal(current.achievements.find(a => a.achievement_id === id).teacher_id, teacher);
    }
  } finally { store.close(); }
});

test("a teacher route uploaded later cannot change an older report snapshot", () => {
  const store = new HistoryStore(":memory:");
  try {
    const when = "2026-06-01T12:00:00.000Z";
    const { through } = store.append("alice", [beat("b", "r", when)]);
    const month = through => queryMonthlyReport(store, "alice", { month: "2026-06", through, analysis_through: 0 });
    const earlier = month(through);
    store.append("alice", [{ ...base("route", "r", when), kind: "question_routed", question_id: "q",
      data: { conversation_route: "direct-action", teacher_id: "alan", teacher_name: "阿澜" } }]);
    evaluateAchievements(store, "alice");
    assert.deepEqual(month(through), earlier);
    assert.equal(earlier.achievements.find(a => a.achievement_id === "first-footprint").teacher_id, null);
    assert.equal(month().achievements.find(a => a.achievement_id === "first-footprint").teacher_id, "alan");
  } finally { store.close(); }
});

const taught = when => ({ version: 1, id: "taught:lesson", kind: "lesson_taught", occurred_at: when,
  device_id: "tv", session_id: "teacher", run_id: "taught:lesson",
  data: { lesson_id: "lesson", topic_id: slope, cards: 1, practice_tasks: 0, content_sha256: "a".repeat(64) } });

test("a June correction completes teach-lit-star without rewriting May or leaking through an earlier cursor", () => {
  const store = new HistoryStore(":memory:");
  try {
    const { through } = store.append("alice", [taught("2026-05-27T10:00:00.000Z"), paper("w", "2026-05-31T10:00:00.000Z", 0)]);
    evaluateAchievements(store, "alice");
    const may = queryMonthlyReport(store, "alice", { month: "2026-05" });
    const week = queryWeeklyReport(store, "alice", { weekStart: "2026-05-25" });
    const correction = paper("w", "2026-06-01T01:00:00.000Z", 1);
    store.append("alice", [correction, paper("w", correction.occurred_at, 2)]);
    const result = evaluateAchievements(store, "alice");
    for (const id of ["first-star", "teach-lit-star"]) {
      const award = result.achievements.find(a => a.achievement_id === id);
      assert.deepEqual([award.evidence_event_id, award.earned_at], [correction.id, correction.occurred_at]);
      assert.ok(queryMonthlyReport(store, "alice", { month: "2026-06" }).achievements.some(a => a.achievement_id === id));
    }
    assert.deepEqual(queryMonthlyReport(store, "alice", { month: "2026-05", through }), may);
    assert.equal(queryMonthlyReport(store, "alice", { month: "2026-05" }).report_sha256, may.report_sha256);
    assert.equal(queryWeeklyReport(store, "alice", { weekStart: "2026-05-25" }).report_sha256, week.report_sha256);
    assert.deepEqual(queryWeeklyReport(store, "alice", { weekStart: "2026-06-01", through }).achievements, []);
  } finally { store.close(); }
});

test("a late upload of the earlier prerequisite cannot earn teach-lit-star at an old snapshot", () => {
  const store = new HistoryStore(":memory:");
  try {
    const lesson = taught("2026-06-04T01:00:00.000Z");
    const { through } = store.append("alice", [lesson]);
    store.append("alice", [paper("w", "2026-06-03T01:00:00.000Z", 1)]);
    const award = evaluateAchievements(store, "alice").achievements.find(a => a.achievement_id === "teach-lit-star");
    assert.equal(award.evidence_event_id, lesson.id);
    const earned = through => queryMonthlyReport(store, "alice", { month: "2026-06", through }).achievements.some(a => a.achievement_id === "teach-lit-star");
    assert.equal(earned(through), false);
    assert.equal(earned(), true);
  } finally { store.close(); }
});

test("equal-time prerequisites use upload order and repair a legacy teaching award without a second ceremony", () => {
  const store = new HistoryStore(":memory:");
  try {
    const when = "2026-06-03T01:00:00.000Z";
    const lesson = taught(when), correct = paper("w", when, 1);
    const { through } = store.append("alice", [lesson]);
    store.append("alice", [correct]);
    const award = () => evaluateAchievements(store, "alice").achievements.find(a => a.achievement_id === "teach-lit-star");
    assert.equal(award().evidence_event_id, correct.id);
    store.db.exec("ALTER TABLE achievements DROP COLUMN map_evidence");
    store.db.prepare("UPDATE achievements SET evidence_event_id=? WHERE achievement_id='teach-lit-star'").run(lesson.id);
    const beforeUpgrade = queryWeeklyReport(store, "alice", { weekStart: "2026-06-01", through });
    assert.ok(!beforeUpgrade.achievements.some(a => a.achievement_id === "teach-lit-star"));
    const restored = award();
    assert.deepEqual([restored.evidence_event_id, restored.new], [correct.id, false]);
    const earlier = queryWeeklyReport(store, "alice", { weekStart: "2026-06-01", through });
    assert.ok(!earlier.achievements.some(a => a.achievement_id === "teach-lit-star"));
    store.deleteRun("alice", lesson.run_id);
    assert.equal(award(), undefined);
    // The lesson sorts before the paper by ID, but was recorded second.
    store.append("bob", [correct, lesson]);
    const reverse = evaluateAchievements(store, "bob").achievements.find(a => a.achievement_id === "teach-lit-star");
    assert.equal(reverse.evidence_event_id, lesson.id);
  } finally { store.close(); }
});

test("a review correction earns mistake medals in its own week without revising a closed report", () => {
  const store = new HistoryStore(":memory:");
  try {
    const review = (when, correct) => {
      const event = paper("review", when, correct);
      Object.assign(event.data, { mode: "review", family_outcomes: { "queue-total": { correct, incorrect: 1 - correct } } });
      return event;
    };
    const miss = paper("miss", "2026-06-02T08:00:00.000Z", 0);
    miss.data.family_outcomes = { "queue-total": { correct: 0, incorrect: 1 } };
    const { through } = store.append("alice", [miss, review("2026-06-03T08:00:00.000Z", 0)]);
    const before = report(store, "2026-06-01");
    store.append("alice", [review("2026-06-09T08:00:00.000Z", 1)]);
    assert.equal(report(store, "2026-06-01").report_sha256, before.report_sha256);
    const week = report(store, "2026-06-08");
    assert.equal(week.activity.worksheets, 0);
    assert.deepEqual(week.achievements.map(a => a.achievement_id).filter(id => id.startsWith("mistake-")), ["mistake-first-clear", "mistake-zero"]);
    assert.deepEqual(queryWeeklyReport(store, "alice", { weekStart: "2026-06-08", through }).achievements, []);
  } finally { store.close(); }
});
