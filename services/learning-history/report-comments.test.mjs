import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryStore } from "./store.mjs";
import { ReportCommentStore, REPORT_COMMENT_DAILY_LIMIT, buildCommentInput, validateReportComment } from "./report-comments.mjs";
import { evaluateAchievements } from "./achievements.mjs";
import { queryMonthlyReport, queryWeeklyReport } from "./weekly-report.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

const candidate = TOPIC_MAPPINGS[0];
const base = (id, run, when) => ({ version: 1, id, occurred_at: when, device_id: "tv", session_id: `board-${run}`, run_id: run, log_id: `log-${run}`, course: candidate.course });
const beat = (id, run, when) => ({ ...base(id, run, when), kind: "beat_completed",
  data: { step_id: candidate.required_beats[2].split(":beat:")[0], beat_id: candidate.required_beats[2], presentation: "text" } });
const execution = turn => ({ session_id: "learn-report-0123456789abcdef0123456789abcdef#peer-report-1", turn_id: turn });
const TURN = "11111111-2222-3333-4444-555555555555";
let clock = "2026-10-21T02:00:00.000Z";
const open = () => new HistoryStore(":memory:", { now: () => clock });

test("a comment may only restate the report, in the right teacher's voice", () => {
  const store = open();
  try {
    store.append("alice", [beat("b1", "r1", "2026-10-13T02:00:00.000Z"), beat("b2", "r2", "2026-10-15T02:00:00.000Z")]);
    const input = buildCommentInput(queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480 }), "doudou");
    assert.deepEqual([input.teacher, input.activity.学习天数, input.activity.课数], ["窦鸢", 2, 2]);
    const check = comment => validateReportComment(input, { schema: 1, input_sha256: input.input_sha256, comment });
    assert.equal(check(" 这周你来了 2 天，讲解一段段听下来，节奏不错！ "), "这周你来了 2 天，讲解一段段听下来，节奏不错！");
    for (const bad of ["这周你已经掌握了斜率！", "你比上周进步了！", "你来了 5 天，真棒！", "阿澜也说你很棒！", "苏绯说这一步做得准确。", "好", "第一句。\n第二句。"]) {
      assert.throws(() => check(bad), /Report comment/, bad);
    }
    assert.throws(() => validateReportComment(input, { schema: 1, input_sha256: "x", comment: "这周来了 2 天。" }), /shape/);
    assert.equal(buildCommentInput(queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480 }), "sufei").teacher, "苏绯");
  } finally { store.close(); }
});

test("a topic's own name may be quoted even when it contains 分数 or an age", () => {
  const store = open();
  try {
    store.append("alice", [beat("b1", "r1", "2026-10-13T02:00:00.000Z"), beat("b2", "r2", "2026-10-15T02:00:00.000Z")]);
    const input = buildCommentInput(queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480 }), "doudou");
    input.topics = [{ name: "分数乘整数应用题", before: "暂无记录", after: "已探索" }, { name: "6、7、9、25、1000 个一数", before: "暂无记录", after: "已探索" }];
    const check = comment => validateReportComment(input, { schema: 1, input_sha256: input.input_sha256, comment });
    assert.equal(check("这周你探索了分数乘整数应用题，还有6、7、9、25、1000 个一数！"), "这周你探索了分数乘整数应用题，还有6、7、9、25、1000 个一数！");
    // Outside a topic's name the same words and numbers are still refused.
    assert.throws(() => check("这周你的分数提高了！"), /Report comment/);
    assert.throws(() => check("你在分数乘整数应用题上做对了 9 题！"), /claims more/);
    assert.throws(() => check("你在分数乘整数应用题上练习了 9 题！"), /number not in the report/);
  } finally { store.close(); }
});

test("every achievement in the week is named from the shared catalog, so a claim never carries an empty value", () => {
  const input = buildCommentInput({ week_start: "2026-10-12", report_sha256: "x".repeat(64),
    activity: { days: ["2026-10-13"], runs: 1, played_beats: 1, task_attempts: 0, unassisted_successes: 0, questions: 1 }, topics: [],
    achievements: [{ achievement_id: "first-footprint" }, { achievement_id: "first-question" }, { achievement_id: "regular-guest" }, { achievement_id: "retired-one" }] }, "sufei");
  assert.deepEqual(input.achievements, ["第一个脚印", "第一个问题", "常客", "retired-one"]);
});

test("one comment for the last finished week; a started request is reconciled, never repeated", () => {
  const store = open();
  try {
    const comments = new ReportCommentStore(store);
    assert.deepEqual(comments.claim("alice", 480).tasks, []); // nothing learned last week
    store.append("alice", [beat("b1", "r1", "2026-10-13T02:00:00.000Z")]);
    store.chooseTeacher("alice", "doudou");
    const [task] = comments.claim("alice", 480).tasks;
    assert.deepEqual([task.teacher_id, task.execution, task.input.week], ["doudou", null, "2026-10-12起的一周"]);
    assert.deepEqual(comments.claim("alice", 480), { tasks: [], reason: "active-task" });
    assert.deepEqual(comments.execution("alice", task.id, task.lease_id, execution(TURN)), { recorded: true });
    // The lease lapses without a result: the same execution comes back for reconciliation.
    clock = "2026-10-21T02:10:00.000Z";
    const [again] = comments.claim("alice", 480).tasks;
    assert.deepEqual([again.id, again.execution], [task.id, execution(TURN)]);
    assert.deepEqual(comments.execution("alice", again.id, again.lease_id, execution("99999999-2222-3333-4444-555555555555")), { recorded: false });
    assert.throws(() => comments.complete("alice", again.id, again.lease_id, { schema: 1, input_sha256: again.input.input_sha256, comment: "这周你已经掌握了一次函数！" }), /claims more/);
    assert.deepEqual(comments.complete("alice", again.id, again.lease_id, { schema: 1, input_sha256: again.input.input_sha256, comment: "这周有 1 段讲解陪你走过，地图亮起来啦！" }), { recorded: true });
    assert.deepEqual(comments.claim("alice", 480).tasks, []);
    const report = queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480 });
    assert.equal(comments.commentFor("alice", report, "doudou"), "这周有 1 段讲解陪你走过，地图亮起来啦！");
    assert.equal(comments.commentFor("alice", report, "alan"), null); // another teacher keeps fixed lines
    comments.configure("alice", { enabled: false });
    assert.equal(comments.commentFor("alice", report, "doudou"), null);
    assert.deepEqual(comments.claim("alice", 480), { tasks: [], reason: "disabled" });
    comments.configure("alice", { enabled: true });
    // Deleting the lesson removes the comment written from it.
    store.deleteRun("alice", "r1");
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM report_comment_jobs").get().n, 0);
  } finally { store.close(); clock = "2026-10-21T02:00:00.000Z"; }
});

test("comment requests stop at the daily limit", () => {
  const store = open();
  try {
    const comments = new ReportCommentStore(store);
    for (let i = 0; i < REPORT_COMMENT_DAILY_LIMIT + 1; i++) {
      store.append("alice", [beat(`b${i}`, `r${i}`, `2026-10-1${3 + (i % 3)}T0${i}:00:00.000Z`)]);
      const [task] = comments.claim("alice", 480).tasks;
      if (i < REPORT_COMMENT_DAILY_LIMIT) {
        assert.deepEqual(comments.execution("alice", task.id, task.lease_id, execution(`${i}1111111-2222-3333-4444-555555555555`)), { recorded: true });
        comments.reject("alice", task.id, task.lease_id);
      } else assert.equal(task, undefined);
    }
    assert.equal(comments.claim("alice", 480).reason, "daily-task-limit");
  } finally { store.close(); }
});

test("English comments follow the selected language and switching languages never creates another paid request", () => {
  const store = open();
  try {
    store.append("alice", [beat("b-en", "r-en", "2026-10-13T02:00:00.000Z")]);
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 480, "en-US").tasks;
    assert.equal(task.input.language, "en-US");
    assert.equal(task.input.teacher, "Alan");
    assert.equal(task.input.activity.days_studied, 1);
    assert.doesNotMatch(JSON.stringify(task.input), /[\p{Script=Han}]/u);
    comments.execution("alice", task.id, task.lease_id, execution(TURN));
    const result = comment => ({ schema: 1, input_sha256: task.input.input_sha256, comment });
    assert.throws(() => comments.complete("alice", task.id, task.lease_id, result("You have mastered this topic.")), /claims more/);
    assert.throws(() => comments.complete("alice", task.id, task.lease_id, result("You visited on 99 days.")), /number/);
    comments.complete("alice", task.id, task.lease_id, result("Your map has a new footprint this week."));
    const report = queryWeeklyReport(store, "alice", { weekStart: "2026-10-12", utcOffsetMinutes: 480 });
    assert.equal(comments.commentFor("alice", report, "alan", "en-US"), "Your map has a new footprint this week.");
    assert.equal(comments.commentFor("alice", report, "alan", "zh-CN"), null);
    assert.deepEqual(comments.claim("alice", 480, "zh-CN").tasks, []);
    assert.deepEqual(comments.claim("alice", 480, "en-US").tasks, []);
    assert.equal(comments.quotaUsed("alice"), 1);
  } finally { store.close(); }
});

test("a worksheet-only week can receive a comment without exposing scores or answer data, and deletion clears the job", () => {
  const store = open();
  try {
    store.append("alice", [{ version: 1, id: "worksheet:w:50", run_id: "worksheet:w", session_id: "board",
      device_id: "worksheets", occurred_at: "2026-10-12T01:00:00.000Z", kind: "worksheet_settled",
      data: { worksheet_id: "w", mode: "regular", correct: 1, questions: 2, percent: 50,
        topic_results: { "cn:math:g8:linear-functions": { attempted: 2, correct: 1 } } } }]);
    const comments = new ReportCommentStore(store);
    const [{ input }] = comments.claim("alice", 0).tasks;
    assert.deepEqual([input.activity.课数, input.activity.完成练习卷份数, input.topics[0].练习卷作答], [0, 1, true]);
    const english = buildCommentInput(queryWeeklyReport(store, "alice", { weekStart: "2026-10-12" }), "alan", "en-US");
    assert.equal(english.activity.worksheets_completed, 1);
    assert.equal(english.topics[0].worksheet_practice, true);
    assert.doesNotMatch(JSON.stringify([input, english]), /worksheet_correct|percent|topic_results|分数|正确率|worksheet:w/);
    for (const comment of ["练习卷的分数提高了！", "练习卷上得了 1 分。", "这次练习卷拿了满分！"]) {
      assert.throws(() => validateReportComment(input, { input_sha256: input.input_sha256, schema: 1, comment }), /claims more/);
    }
    store.deleteRun("alice", "worksheet:w");
    assert.equal(store.db.prepare("SELECT count(*) n FROM report_comment_jobs").get().n, 0);
  } finally { store.close(); }
});

const paper = (id, when, topic, correct) => ({
  version: 1, id: `worksheet:${id}:${correct * 50}`, run_id: `worksheet:${id}`, session_id: id,
  device_id: "worksheets", occurred_at: when, kind: "worksheet_settled",
  data: { worksheet_id: id, teacher_id: "sufei", mode: "regular", correct, questions: 2, percent: correct * 50,
    topic_results: { [topic]: { attempted: 2, correct } } },
});

test("reading reports before the ceremony keeps both digests and the completed comment stable", () => {
  const store = open();
  try {
    const { through } = store.append("alice", [paper("first", "2026-10-13T01:00:00.000Z", "cn:math:g8:linear-functions", 1)]);
    const cursor = { through, analysis_through: 0 };
    const week = () => queryWeeklyReport(store, "alice", { ...cursor, weekStart: "2026-10-12" });
    const month = () => queryMonthlyReport(store, "alice", { ...cursor, month: "2026-10" });
    const before = [week(), month()];
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 0).tasks;
    const candidate = { schema: 1, input_sha256: task.input.input_sha256, comment: "这周你完成了一份练习卷。" };
    assert.ok(comments.execution("alice", task.id, task.lease_id, execution(TURN)).recorded);
    assert.ok(comments.complete("alice", task.id, task.lease_id, candidate).recorded);
    const ceremony = evaluateAchievements(store, "alice");
    assert.ok(ceremony.achievements.some(a => a.achievement_id === "worksheet-first" && a.new));
    assert.deepEqual([week(), month()], before);
    for (const report of before) {
      assert.equal(report.achievements.find(a => a.achievement_id === "first-star").teacher_id, "sufei");
    }
    assert.equal(comments.commentFor("alice", week(), task.teacher_id), candidate.comment);
    assert.deepEqual(comments.claim("alice", 0).tasks, []);
    assert.equal(store.db.prepare("SELECT count(*) n FROM report_comment_jobs").get().n, 1);
  } finally { store.close(); }
});

function omitMiddlePaper(store, task) {
  // Earlier jobs tracked the prior star and the triggering paper only.
  store.db.prepare("UPDATE report_comment_jobs SET run_ids=? WHERE owner=? AND id=?")
    .run(JSON.stringify(["worksheet:0", "worksheet:2"]), "alice", task.id);
}

const threePapers = ["2026-05-20", "2026-05-27", "2026-06-02"].map((day, i) =>
  paper(String(i), `${day}T12:00:00.000Z`, "cn:math:g8:linear-functions", 1));

test("claim refreshes pre-upgrade sources without replacing the job or its execution", () => {
  let now = "2026-06-08T12:00:00.000Z";
  const store = new HistoryStore(":memory:", { now: () => now });
  try {
    store.append("alice", threePapers);
    const comments = new ReportCommentStore(store);
    const claim = () => comments.claim("alice", 480, "en-US").tasks;
    const [task] = claim();
    const sources = () => JSON.parse(store.db.prepare("SELECT run_ids FROM report_comment_jobs WHERE owner=? AND id=?").get("alice", task.id).run_ids);
    const expected = threePapers.map(event => event.run_id);
    assert.ok(comments.execution("alice", task.id, task.lease_id, execution(TURN)).recorded);
    omitMiddlePaper(store, task);
    assert.deepEqual(claim(), []);
    assert.deepEqual(sources(), expected);
    omitMiddlePaper(store, task);
    now = "2026-06-08T12:05:00.000Z";
    const [again] = claim();
    assert.deepEqual([again.id, again.execution, sources()], [task.id, execution(TURN), expected]);
    const result = { schema: 1, input_sha256: task.input.input_sha256, comment: "You completed another worksheet this week." };
    assert.ok(comments.complete("alice", task.id, again.lease_id, result).recorded);
    omitMiddlePaper(store, task);
    assert.deepEqual(claim(), []);
    assert.deepEqual(sources(), expected);
    assert.equal(comments.quotaUsed("alice"), 1);
  } finally { store.close(); }
});

for (const state of ["leased", "complete"]) {
  for (const legacy of [false, true]) {
    test(`deleting the middle May paper removes a ${legacy ? "pre-upgrade " : ""}${state} June comment for worksheet-three`, () => {
      const store = new HistoryStore(":memory:", { now: () => "2026-06-08T12:00:00.000Z" });
      try {
        store.append("alice", threePapers);
        evaluateAchievements(store, "alice");
        const report = queryWeeklyReport(store, "alice", { weekStart: "2026-06-01" });
        assert.deepEqual(report.achievements.map(a => a.achievement_id), ["worksheet-three"]);
        const comments = new ReportCommentStore(store);
        const [task] = comments.claim("alice", 0).tasks;
        const candidate = { schema: 1, input_sha256: task.input.input_sha256, comment: "这周又完成了一份练习卷。" };
        const complete = () => comments.complete("alice", task.id, task.lease_id, candidate).recorded;
        assert.ok(comments.execution("alice", task.id, task.lease_id, execution(TURN)).recorded);
        if (state === "complete") {
          assert.ok(complete());
          assert.equal(comments.commentFor("alice", report, task.teacher_id), candidate.comment);
        }
        if (legacy) {
          omitMiddlePaper(store, task);
          store.db.exec("ALTER TABLE report_comment_jobs DROP COLUMN utc_offset_minutes");
          new ReportCommentStore(store); // migrate the previous table without reclaiming the job
        }
        store.deleteRun("alice", threePapers[1].run_id);
        assert.equal(comments.job("alice", task.id), null);
        assert.equal(complete(), false);
        assert.equal(comments.commentFor("alice", report, task.teacher_id), null);
        assert.deepEqual(queryWeeklyReport(store, "alice", { weekStart: "2026-06-01" }).achievements, []);
      } finally { store.close(); }
    });
  }
}

test("a replacement paper cannot hide a deleted dependency behind an unchanged digest", () => {
  const store = new HistoryStore(":memory:", { now: () => "2026-06-08T12:00:00.000Z" });
  try {
    store.append("alice", threePapers);
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 0).tasks;
    const digest = () => queryWeeklyReport(store, "alice", { weekStart: "2026-06-01" }).report_sha256;
    const before = digest();
    omitMiddlePaper(store, task);
    store.append("alice", [paper("replacement", "2026-05-28T12:00:00.000Z", "cn:math:g8:linear-functions", 1)]);
    store.deleteRun("alice", threePapers[1].run_id);
    assert.equal(digest(), before);
    assert.equal(comments.job("alice", task.id), null);
  } finally { store.close(); }
});

test("completion rejects a legacy lease when the source was already deleted before upgrade", () => {
  const store = new HistoryStore(":memory:", { now: () => "2026-06-08T12:00:00.000Z" });
  try {
    store.append("alice", threePapers);
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 0).tasks;
    assert.ok(comments.execution("alice", task.id, task.lease_id, execution(TURN)).recorded);
    omitMiddlePaper(store, task);
    // Simulate the old deletion path leaving the lease behind.
    store.db.prepare("DELETE FROM events WHERE owner=? AND run_id=?").run("alice", threePapers[1].run_id);
    assert.equal(comments.complete("alice", task.id, task.lease_id, {
      schema: 1, input_sha256: task.input.input_sha256, comment: "这周又完成了一份练习卷。",
    }).recorded, false);
    assert.equal(comments.job("alice", task.id), null);
  } finally { store.close(); }
});

test("session deletion invalidates a pre-upgrade lease before a late completion", () => {
  const store = new HistoryStore(":memory:", { now: () => "2026-06-08T12:00:00.000Z" });
  try {
    store.append("alice", threePapers);
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", -420).tasks;
    assert.ok(comments.execution("alice", task.id, task.lease_id, execution(TURN)).recorded);
    omitMiddlePaper(store, task);
    store.deleteSession("alice", threePapers[1].session_id);
    assert.equal(comments.job("alice", task.id), null);
    assert.equal(comments.complete("alice", task.id, task.lease_id, {
      schema: 1, input_sha256: task.input.input_sha256, comment: "这周又完成了一份练习卷。",
    }).recorded, false);
  } finally { store.close(); }
});

test("deletion follows the worksheet behind state_before and skips an unrelated correction in the week", () => {
  const store = open();
  try {
    // Leave five earlier papers even after deletion, with perfect and comeback already earned.
    store.append("alice", [paper("prior", "2026-10-07T10:00:00.000Z", "cn:math:g8:linear-functions", 0),
      paper("perfect", "2026-10-08T10:00:00.000Z", "cn:math:g1:queue", 2),
      ...[1, 2, 3].map(i => paper(`extra-${i}`, `2026-10-08T1${i}:00:00.000Z`, "cn:math:g1:queue", 1)),
      paper("other", "2026-10-09T10:00:00.000Z", "cn:math:g1:queue", 1),
      paper("current", "2026-10-12T10:00:00.000Z", "cn:math:g8:linear-functions", 1),
      paper("other", "2026-10-13T10:00:00.000Z", "cn:math:g1:queue", 2)]);
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 0).tasks;
    assert.deepEqual(task.input.topics.map(t => [t.before, t.after]), [["正在练习", "做出来过"]]);
    assert.deepEqual(JSON.parse(store.db.prepare("SELECT run_ids FROM report_comment_jobs").get().run_ids), ["worksheet:current", "worksheet:prior"]);
    const digest = () => queryWeeklyReport(store, "alice", { weekStart: "2026-10-12" }).report_sha256;
    const before = digest();
    store.deleteRun("alice", "worksheet:other");
    assert.ok(comments.job("alice", task.id));
    assert.equal(digest(), before);
    store.deleteRun("alice", "worksheet:prior");
    assert.equal(comments.job("alice", task.id), null);
  } finally { store.close(); }
});

test("a number matching an activity count does not authorize bilingual worksheet scores or perfection claims", () => {
  const input = { teacher: "Alan", input_sha256: "x", activity: { days: 1, runs: 2, attempts: 100 },
    achievements: [], topics: [{ name: "分数乘整数" }] };
  for (const language of ["zh-CN", "en-US"]) {
    const check = comment => validateReportComment({ ...input, language }, { input_sha256: "x", schema: 1, comment });
    for (const claim of ["这份练习卷全对了！", "这次你得了满分。", "这次拿了一百分！", "你全部答对了！", "正确的有百分之百。",
      "你答对了所有题目！", "这次练习卷一题没错！", "You got 2 of 2 right.", "You got every single question right.",
      "这次你答对了2道题。", "You got 2 of 2 questions right.",
      "You earned full marks!", "You got 1 out of 2.", "You got two out of two!", "You got 1/2.", "You got 100%.",
      "You got １００％!", "It was perfect!", "All answers were correct.", "You got them all right!"]) {
      assert.throws(() => check(claim), /claims more/, claim);
    }
    assert.equal(check("这周回顾了分数乘整数。"), "这周回顾了分数乘整数。");
    assert.equal(check("这两份练习卷都对应同一颗星。"), "这两份练习卷都对应同一颗星。");
    assert.equal(check("You worked on 2 lessons this week."), "You worked on 2 lessons this week.");
  }
});
