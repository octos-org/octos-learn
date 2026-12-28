import { test } from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID, ACHIEVEMENT_CATEGORIES, TITLES } from "./achievement-catalog.mjs";
import { HistoryStore } from "./store.mjs";
import { accountAwards, evaluateAchievements } from "./achievements.mjs";

let n = 0;
const ev = (kind, when, data = {}, { run = "r1", session = "board-1" } = {}) => ({ version: 1, id: `e${n++}`, kind, occurred_at: when, device_id: "tv", session_id: session, run_id: run, data });
const beat = (when, run = "r1") => ev("beat_completed", when, { step_id: "s", beat_id: "b", presentation: "text" }, { run });
const attempt = (when, task, result, hints = 0, run = "r1") => ev("task_attempt", when, { task_id: task, operation_id: `o${n}`, result, hints_used: hints }, { run });
const question = (when, modality = "text", session = "board-1") => ev("question_submitted", when, { text: "为什么", modality }, { session });
const day = (d, hour = 8) => `${d}T${String(hour).padStart(2, "0")}:00:00.000Z`;
const run = (events, extra = {}) => accountAwards({ events, factsByTopic: new Map(), topics: [], teacherOfRun: () => null, ...extra });
const earned = result => new Map(result.awards.map(award => [`${award.achievement_id}${award.scope ? `@${award.scope}` : ""}`, award.event.id]));

test("the catalog has 120 achievements in 10 categories, unique titles, and no mastery claims", () => {
  assert.equal(ACHIEVEMENTS.length, 120);
  assert.equal(new Set(ACHIEVEMENTS.map(item => item.id)).size, 120);
  assert.deepEqual(ACHIEVEMENT_CATEGORIES.map(category => ACHIEVEMENTS.filter(item => item.category === category.id).length), [10, 9, 9, 8, 8, 10, 6, 36, 14, 10]);
  assert.equal(TITLES.length, 49);
  assert.equal(new Set(TITLES.map(title => title.name)).size, 49);
  for (const item of ACHIEVEMENTS) {
    assert.ok(["b", "s", "g", "x"].includes(item.rarity), item.id);
    assert.ok(item.flavor?.trim(), item.id);
    if (item.name.includes("满分")) assert.match(item.condition, /100 分/, item.id);
    assert.doesNotMatch(`${item.name}${item.condition}`, /掌握|学会|精通/, item.id);
  }
});

test("days and weeks count local study days, forgive gaps, and report progress", () => {
  // Weeks start on Monday: 10-05 (Mon) and 10-10/10-11 (Sat-Sun) share a week; then four more weeks and a 31-day gap.
  const events = [beat(day("2026-10-05")), question(day("2026-10-06")), beat(day("2026-10-10")), beat(day("2026-10-11")), beat(day("2026-10-13")),
    beat(day("2026-10-19")), beat(day("2026-10-26")), beat(day("2026-11-02")), beat(day("2026-12-03"))];
  const result = run(events);
  const got = earned(result);
  assert.equal(got.get("three-days"), events[2].id);
  assert.equal(got.get("seven-days"), events[6].id);
  assert.equal(got.get("weekend"), events[3].id);
  assert.equal(got.get("four-weeks"), events[6].id);
  assert.equal(got.get("return-30"), events[8].id);
  assert.deepEqual(result.progress.get("thirty-days"), { current: 9, target: 30 });
  assert.deepEqual(result.progress.get("twelve-weeks"), { current: 5, target: 12 });
  // 23:30 UTC on 10-05 is already 10-06 at UTC+8: only one local day.
  assert.equal(earned(run([beat("2026-10-05T23:30:00.000Z"), beat("2026-10-06T08:00:00.000Z")], { utcOffsetMinutes: 480 })).has("three-days"), false);
});

test("lessons are runs with a completed segment, counted per presenting teacher and by local hour", () => {
  const teachers = { r1: "alan", r2: "doudou", r3: "sufei", r4: "alan" };
  const events = [beat("2026-10-05T13:30:00.000Z", "r1"), beat("2026-10-05T14:00:00.000Z", "r2"), beat("2026-10-05T22:10:00.000Z", "r3"),
    ev("run_started", "2026-10-20T08:00:00.000Z", { mode: "resume" }, { run: "r1" }), attempt("2026-10-04T21:30:00.000Z", "t", "failed", 0, "r4")];
  const got = earned(run(events, { teacherOfRun: id => teachers[id] ?? null, utcOffsetMinutes: 480 }));
  assert.equal(got.get("alan-1"), events[0].id);
  assert.equal(got.get("three-teachers"), events[2].id); // the third teacher's first lesson
  assert.equal(got.has("three-a-day"), false); // 21:30 and 22:00 local, then 06:10 the next day
  assert.equal(got.get("night-owl"), events[0].id);   // 21:30 local
  assert.equal(got.get("early-star"), events[4].id);  // 05:30 local
  assert.equal(got.get("revisit"), events[3].id);
});

test("practice rules use the first success of each task", () => {
  const events = [attempt(day("2026-10-01"), "a", "succeeded", 0), attempt(day("2026-10-01", 9), "b", "failed"), attempt(day("2026-10-01", 10), "b", "succeeded", 1),
    ...[1, 2, 3, 4].map(i => attempt(day("2026-10-02", i), "c", "failed", 0, "r2")), attempt(day("2026-10-02", 9), "c", "succeeded", 2, "r2")];
  const result = run(events);
  const got = earned(result);
  assert.equal(got.get("did-it-alone"), events[0].id);
  assert.equal(got.get("first-try"), events[0].id);
  assert.equal(got.get("try-again"), events[2].id);
  assert.equal(got.get("five-tries"), events[7].id);
  assert.equal(got.get("full-board"), events[2].id); // r1 had two tasks, both met
  assert.deepEqual(result.progress.get("hint-wise"), { current: 2, target: 5 });
  assert.deepEqual(result.progress.get("ten-alone"), { current: 1, target: 10 });
});

test("question rules: kinds, an interruption within a minute, five on one board in a day, and a chain of three", () => {
  const stop = ev("narration_ended", "2026-10-01T08:00:00.000Z", { beat_id: "b", reason: "cancelled" });
  const events = [question("2026-10-01T07:00:00.000Z", "voice"), stop, question("2026-10-01T08:00:40.000Z", "selection"),
    question("2026-10-01T08:20:00.000Z", "image"), question("2026-10-01T08:25:00.000Z"), question("2026-10-01T09:00:00.000Z", "text", "board-2")];
  const result = run(events);
  const got = earned(result);
  assert.equal(got.get("first-question"), events[0].id);
  assert.equal(got.get("first-voice"), events[0].id);
  assert.equal(got.get("first-circle"), events[2].id);
  assert.equal(got.get("first-image"), events[3].id);
  assert.equal(got.get("interrupt"), events[2].id);
  assert.equal(got.has("follow-up"), false); // 08:00:40 → 08:20 is more than ten minutes
  const more = [...events, question("2026-10-01T08:30:00.000Z")];
  assert.equal(earned(run(more)).get("follow-up"), more.at(-1).id);
  assert.equal(earned(run(more)).get("five-in-lesson"), more.at(-1).id);
});

test("map rules: lit stars, constellations, schools, domains, rings, two teachers on one topic, three in a day", () => {
  // cn:math:g1:add-five is the only hard prerequisite of cn:math:g1:facts-to-ten (both primary); cn:math:g8:linear-functions is middle; cn:math:g11:line-equations high.
  const facts = new Map(), topics = [];
  const lit = (id, when, extra = []) => {
    const success = attempt(when, `t-${id}`, "succeeded", 0, `run-${id}`);
    facts.set(id, [...extra, success]); topics.push({ topic_id: id, name: id, state: "did-it" });
    return success;
  };
  const days = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"].map(d => beat(day(d), "run-ring"));
  const a = lit("cn:math:g1:add-five", day("2026-10-05"), days), b = lit("cn:math:g1:facts-to-ten", day("2026-10-05", 9)), c = lit("cn:math:g8:linear-functions", day("2026-10-05", 10)), d = lit("cn:math:g11:line-equations", day("2026-10-06"));
  const result = accountAwards({ events: [], factsByTopic: facts, topics, teacherOfRun: id => ({ "run-ring": "alan", "run-cn:math:g1:add-five": "sufei" })[id] ?? null });
  const got = earned(result);
  assert.equal(got.get("first-star"), a.id);
  assert.equal(got.get("first-constellation"), b.id);
  assert.equal(got.get("three-schools"), d.id);
  assert.equal(got.get("three-stars-day"), c.id);
  assert.ok(got.has("new-domain")); // footprints in more than one domain
  assert.equal(got.get("ring-max"), a.id); // five different days on that star
  assert.equal(got.get("two-teachers-topic"), a.id); // 阿澜 then 苏绯 on the same topic
  assert.deepEqual(result.progress.get("ten-stars"), { current: 4, target: 10 });
  assert.equal(got.has("one-domain"), false);
});

test("seasonal awards repeat per year and follow the lunar table", () => {
  const circle = [beat(day("2027-03-14"), "pi")];
  const events = [beat(day("2026-09-02")), beat(day("2027-09-03")), beat(day("2026-09-27")), beat(day("2027-02-05")), attempt(day("2027-02-20"), "x", "succeeded", 0),
    beat(day("2028-02-29")), beat(day("2026-10-01")), beat(day("2026-10-03")), beat(day("2026-10-07")), ...circle];
  const result = accountAwards({ events, factsByTopic: new Map([["cn:math:g6:circle", circle]]), topics: [{ topic_id: "cn:math:g6:circle", name: "Parts of a circle", state: "explored" }], teacherOfRun: () => null });
  const got = earned(result);
  assert.equal(got.get("school-start@2026"), events[0].id);
  assert.equal(got.get("school-start@2027"), events[1].id);
  assert.equal(got.get("mid-autumn@2026"), events[2].id);     // 2026-09-25 ± 3 days
  assert.equal(got.get("spring-festival@2027"), events[3].id); // 除夕 2027-02-05
  assert.equal(got.get("lantern@2027"), events[4].id);         // 元宵 2027-02-20
  assert.equal(got.get("leap-day@2028"), events[5].id);
  assert.equal(got.get("national-day@2026"), events[8].id);
  assert.equal(got.get("pi-day@2027"), circle[0].id);
  for (const award of result.awards) assert.ok(ACHIEVEMENT_BY_ID.has(award.achievement_id));
});

test("teaching awards count each saved lesson once and follow what the lesson holds", () => {
  const taught = (when, lesson, data = {}) => ev("lesson_taught", when, { lesson_id: lesson, cards: 2, practice_tasks: 0, content_sha256: "a".repeat(64), ...data }, { run: `taught:${lesson}`, session: "learner-lessons" });
  const events = [taught(day("2026-11-01"), "one"), taught(day("2026-11-02"), "one"), taught(day("2026-11-03"), "two", { topic_id: "cn:math:g8:proportional-functions" }),
    taught(day("2026-11-04"), "three", { practice_tasks: 1, topic_id: "cn:math:g8:linear-functions" })];
  const result = run(events, { factsByTopic: new Map([["cn:math:g8:linear-functions", [attempt(day("2026-11-03"), "lit", "succeeded")]]]),
    topics: [{ topic_id: "cn:math:g8:linear-functions", state: "did-it", name: "x" }] });
  const got = earned(result);
  assert.equal(got.get("first-lesson"), events[0].id);
  assert.equal(got.get("three-lessons"), events[3].id);
  assert.equal(got.get("teach-a-star"), events[2].id);
  assert.equal(got.get("teach-lit-star"), events[3].id);
  assert.equal(got.get("your-turn"), events[3].id);
  assert.deepEqual(result.progress.get("ten-lessons"), { current: 3, target: 10 });
  assert.equal(earned(run([taught(day("2026-11-01"), "one")])).has("teach-lit-star"), false);
});

test("worksheet awards count each sheet once, and a correction that makes a score better counts from then on", () => {
  const settled = (when, sheet, correct, questions, data = {}) => ev("worksheet_settled", when, { worksheet_id: sheet, mode: "regular", percent: Math.round(correct * 100 / questions), correct, questions, ...data }, { run: `worksheet:${sheet}`, session: `board-${sheet}` });
  const events = [settled(day("2026-12-01"), "one", 3, 4), settled(day("2026-12-01", 9), "one", 4, 4), settled(day("2026-12-02"), "drill", 3, 4, { mode: "drill" }), settled(day("2026-12-02", 9), "drill", 4, 4, { mode: "drill" }),
    settled(day("2026-12-03"), "floor-1", 3, 4, { mode: "tower", tower_floor: 1 }), settled(day("2026-12-04"), "again-1", 4, 4, { mode: "tower", tower_floor: 1 }),
    settled(day("2026-12-05"), "floor-2", 4, 4, { mode: "tower", tower_floor: 2 }), settled(day("2026-12-06"), "floor-3", 2, 4, { mode: "tower", tower_floor: 3 }), settled(day("2026-12-06", 10), "floor-3", 4, 4, { mode: "tower", tower_floor: 3 })];
  const result = run(events), got = earned(result);
  assert.equal(got.get("worksheet-first"), events[0].id);
  assert.equal(got.get("worksheet-perfect"), events[1].id);
  assert.equal(got.get("worksheet-drill-win"), events[3].id);
  assert.equal(got.get("worksheet-tower-1"), events[5].id);
  assert.equal(got.get("worksheet-tower-3"), events[8].id);
  assert.equal(got.has("worksheet-tower-5"), false);
  assert.deepEqual(result.progress.get("worksheet-ten"), { current: 6, target: 10 });
  const more = [...events, ...[1, 2, 3, 4].map(n => settled(day("2026-12-07", n), `more-${n}`, 1, 5))];
  assert.equal(earned(run(more)).get("worksheet-ten"), more.at(-1).id);
  // A regular sheet with a high score is neither practice on a mistake nor a floor.
  const plain = earned(run([settled(day("2026-12-01"), "plain", 9, 10)]));
  assert.deepEqual([...plain.keys()], ["worksheet-first"]);
});

const sheet = (index, correct, details = {}, id = String(index)) => ev("worksheet_settled",
  new Date(Date.UTC(2026, 0, 1, index)).toISOString(),
  { worksheet_id: id, mode: "regular", questions: 10, correct, percent: correct * 10, ...details },
  { run: `worksheet:${id}`, session: `board-${id}` });

test("each worksheet ladder and thinking topic awards the exact crossing sheet and reports unfinished progress", () => {
  const topics = ["intervals", "queues", "equalizing", "patterns", "substitution", "reasoning", "geometry"];
  const events = Array.from({ length: 50 }, (_, i) => sheet(i, 10, { topic_correct: { [topics[i % topics.length]]: 10 } }));
  const result = run(events.toReversed()), got = earned(result);
  const milestones = {
    "worksheet-three": 3, "worksheet-five": 5, "worksheet-ten": 10, "worksheet-thirty": 30, "worksheet-fifty": 50,
    "worksheet-right-20": 2, "worksheet-right-50": 5, "worksheet-right-150": 15, "worksheet-right-500": 50,
    "worksheet-all-topics": 6, "worksheet-perfect-3": 3, "worksheet-streak-3": 3,
  };
  topics.forEach((topic, i) => { milestones[`topic-${topic}-10`] = i + 1; });
  for (const [id, count] of Object.entries(milestones)) {
    assert.equal(got.get(id), events[count - 1].id, id);
    assert.ok(!result.progress.has(id));
    const before = run(events.slice(0, count - 1));
    assert.deepEqual(before.progress.get(id), {
      current: id.startsWith("topic-") ? 0 : (count - 1) * (id.startsWith("worksheet-right-") ? 10 : 1),
      target: ACHIEVEMENT_BY_ID.get(id).target,
    }, id);
  }
});

test("corrections replace counts and preserve the original order and day, even on tied timestamps", () => {
  const first = sheet(0, 6, { topic_correct: { queues: 6 }, learner_corrections: 1, warm_up_perfect: true });
  const corrected = sheet(48, 7, { topic_correct: { queues: 7 }, learner_corrections: 2, warm_up_perfect: true }, "0");
  const tied = { ...first, occurred_at: corrected.occurred_at, id: "a" };
  const next = sheet(24, 9);
  const result = run([corrected, tied, next, first]);
  for (const [id, current] of Object.entries({
    "worksheet-three": 2, "worksheet-right-20": 16, "topic-queues-10": 7, "worksheet-all-topics": 1,
    "worksheet-warmup-3": 1, "worksheet-streak-3": 1,
  })) assert.deepEqual(result.progress.get(id), { current, target: ACHIEVEMENT_BY_ID.get(id).target }, id);
  assert.equal(earned(result).get("worksheet-comeback"), next.id);
  assert.equal(earned(result).has("worksheet-double-day"), false);
  assert.equal(earned(result).has("worksheet-eagle-eye"), false);
  const last = sheet(49, 10, { learner_corrections: 1, topic_correct: { queues: 3 } });
  const got = earned(run([first, next, corrected, last]));
  for (const id of ["worksheet-eagle-eye", "topic-queues-10", "worksheet-right-20", "worksheet-three"]) assert.equal(got.get(id), last.id);
  const fixed = sheet(72, 10, { learner_corrections: 5 }, "0");
  const updated = earned(run([first, next, corrected, last, fixed]));
  assert.equal(updated.get("worksheet-comeback"), next.id);
  assert.equal(updated.get("worksheet-streak-3"), fixed.id);
  assert.equal(updated.has("worksheet-perfect-3"), false);
});

test("streaks show the trailing run until three, comeback requires adjacent scores, and double days use local dates", () => {
  const events = [8, 9, 7, 8, 9, 10, 6].map((right, i) => sheet(i, right));
  assert.equal(run(events.slice(0, 3)).progress.get("worksheet-streak-3").current, 0);
  assert.equal(run(events.slice(0, 5)).progress.get("worksheet-streak-3").current, 2);
  assert.equal(earned(run(events)).get("worksheet-streak-3"), events[5].id);
  assert.equal(earned(run(events)).has("worksheet-comeback"), false);
  const mid = [sheet(23, 7), sheet(24, 9)];
  assert.equal(earned(run(mid)).has("worksheet-double-day"), false);
  assert.equal(earned(run(mid, { utcOffsetMinutes: 60 })).get("worksheet-double-day"), mid[1].id);
});

test("challenge, warm-up, drill and tower rules check the right mode, score and unique sheet", () => {
  const practice = { mode: "drill" };
  const challenge = { style: "challenge", warm_up_perfect: true };
  const events = [sheet(0, 7, challenge), sheet(1, 8, challenge), sheet(2, 10, challenge),
    sheet(3, 8, practice), sheet(4, 10, practice, "3"), sheet(5, 7, { ...practice, source_explained: true }),
    sheet(6, 10, { ...practice, source_explained: true }), sheet(7, 9, practice), sheet(8, 8, practice), sheet(9, 8, practice)];
  const floors = [2, 8, 10];
  for (const tower_floor of floors) {
    const tower = { mode: "tower", tower_floor };
    events.push(sheet(events.length, 7, tower), sheet(events.length + 1, 8, tower));
  }
  const got = earned(run(events));
  for (const [id, index] of Object.entries({
    "worksheet-challenge-first": 1, "worksheet-challenge-perfect": 2, "worksheet-warmup-3": 2,
    "worksheet-drill-perfect": 4, "worksheet-learn-and-win": 6, "worksheet-drill-five": 9,
    "worksheet-tower-2": 11, "worksheet-tower-8": 13, "worksheet-tower-10": 15,
  })) assert.equal(got.get(id), events[index].id, id);
  assert.deepEqual(run(events.slice(0, 9)).progress.get("worksheet-drill-five"), { current: 4, target: 5 });
  assert.deepEqual(run(events.slice(0, 2)).progress.get("worksheet-warmup-3"), { current: 2, target: 3 });
});

test("deleting boards withdraws hidden and visible awards, silently reassigns evidence and never discloses secret progress", () => {
  const store = new HistoryStore(":memory:");
  try {
    const read = () => evaluateAchievements(store, "owner");
    const first = sheet(0, 7, { learner_corrections: 2, topic_correct: { intervals: 7 } });
    const second = sheet(1, 10, { mode: "drill", source_explained: true, learner_corrections: 1, topic_correct: { intervals: 3 } });
    const third = sheet(2, 10, { mode: "drill", source_explained: true });
    for (const event of [first, second, third]) store.appendOne("owner", event);
    const initial = read();
    const held = initial.achievements.map(item => item.achievement_id);
    for (const id of ["worksheet-comeback", "worksheet-double-day", "worksheet-eagle-eye", "worksheet-learn-and-win", "topic-intervals-10", "worksheet-three"]) assert.ok(held.includes(id), id);
    assert.ok(initial.progress.every(item => !held.includes(item.achievement_id)));
    store.deleteSession("owner", first.session_id);
    const remaining = read().achievements;
    assert.ok(remaining.every(item => !item.new));
    assert.equal(remaining.find(item => item.achievement_id === "worksheet-double-day").evidence_event_id, third.id);
    for (const id of ["worksheet-comeback", "worksheet-eagle-eye", "topic-intervals-10", "worksheet-three"]) assert.ok(!remaining.some(item => item.achievement_id === id), id);
    store.deleteSession("owner", second.session_id);
    const final = read();
    assert.ok(!final.achievements.some(item => item.achievement_id === "worksheet-double-day"));
    assert.equal(final.achievements.find(item => item.achievement_id === "worksheet-learn-and-win").new, false);
    store.deleteSession("owner", third.session_id);
    const empty = read();
    assert.deepEqual(empty.achievements, []);
    assert.ok(empty.progress.every(item => !ACHIEVEMENT_BY_ID.get(item.achievement_id).hidden));
  } finally { store.close(); }
});

test("numeric score breaks ties between settlements at 75 and 100 percent", () => {
  const first = { ...sheet(0, 3, { questions: 4, percent: 75 }), id: "worksheet:0:75" };
  const last = { ...sheet(0, 4, { questions: 4, percent: 100 }), id: "worksheet:0:100" };
  for (const events of [[first, last], [last, first]]) {
    const result = run(events);
    assert.equal(earned(result).get("worksheet-first"), first.id);
    assert.equal(earned(result).get("worksheet-perfect"), last.id);
    assert.equal(result.progress.get("worksheet-right-20").current, 4);
    assert.equal(result.progress.get("worksheet-streak-3").current, 1);
  }
});

test("a surviving milestone moves to the new tenth sheet without another ceremony", () => {
  const store = new HistoryStore(":memory:");
  try {
    const read = () => evaluateAchievements(store, "owner").achievements.find(row => row.achievement_id === "worksheet-ten");
    const events = Array.from({ length: 11 }, (_, i) => sheet(i, 8, { teacher_id: i === 10 ? "sufei" : "alan" }));
    for (const event of events) store.appendOne("owner", event);
    const original = read();
    assert.equal(original.evidence_event_id, events[9].id);
    store.deleteSession("owner", events[0].session_id);
    assert.deepEqual(read(), { ...original, evidence_event_id: events[10].id, earned_at: events[10].occurred_at,
      teacher_id: events[10].data.teacher_id, new: false });
  } finally { store.close(); }
});

test("double day survives offset changes until either member of its pair is deleted", () => {
  for (const removed of [23, 24]) {
    const store = new HistoryStore(":memory:");
    try {
      const read = utcOffsetMinutes => evaluateAchievements(store, "owner", { utcOffsetMinutes }).achievements
        .find(row => row.achievement_id === "worksheet-double-day");
      for (const hour of [23, 24, 80]) store.appendOne("owner", sheet(hour, 7));
      const pair = read(60);
      assert.ok(pair.new);
      assert.deepEqual(read(0), { ...pair, new: false });
      store.deleteSession("owner", `board-${removed}`);
      assert.equal(read(0), undefined);
    } finally { store.close(); }
  }
});

test("legacy double days require another distinct completion within a day of the evidence", () => {
  const store = new HistoryStore(":memory:");
  try {
    const read = utcOffsetMinutes => evaluateAchievements(store, "owner", { utcOffsetMinutes }).achievements
      .find(row => row.achievement_id === "worksheet-double-day");
    for (const event of [sheet(23, 7), sheet(24, 8), sheet(25, 9, {}, "24"), sheet(81, 7)]) store.appendOne("owner", event);
    const pair = read(60);
    assert.ok(pair.new);
    store.db.prepare("UPDATE achievements SET partner_event_id=NULL WHERE achievement_id='worksheet-double-day'").run();
    assert.deepEqual(read(0), { ...pair, new: false });
    store.deleteSession("owner", "board-23");
    assert.equal(read(0), undefined);
  } finally { store.close(); }
});

test("the first comeback and streak survive later corrections with or without intermediate reads", () => {
  const events = [7, 9, 8, 8].map((correct, i) => sheet(i, correct, { teacher_id: "alan" }));
  events.push(sheet(4, 10, { teacher_id: "sufei" }, "0"));
  for (const earlyRead of [false, true]) {
    const store = new HistoryStore(":memory:");
    try {
      const read = () => new Map(evaluateAchievements(store, "owner").achievements.map(row => [row.achievement_id, row]));
      for (const event of events) {
        store.appendOne("owner", event);
        if (earlyRead) read();
      }
      const held = read();
      for (const [id, event] of [["worksheet-comeback", events[1]], ["worksheet-streak-3", events[3]]]) {
        const row = held.get(id);
        assert.deepEqual([row?.evidence_event_id, row?.earned_at, row?.teacher_id, row?.new],
          [event.id, event.occurred_at, event.data.teacher_id, !earlyRead], id);
      }
    } finally { store.close(); }
  }
});

test("the first qualifying score keeps its evidence, date and teacher even on a delayed first read", () => {
  for (const earlyRead of [false, true]) {
    const store = new HistoryStore(":memory:");
    try {
      const read = () => new Map(evaluateAchievements(store, "owner").achievements.map(row => [row.achievement_id, row]));
      const first = sheet(2, 9, { style: "challenge", teacher_id: "alan" });
      const perfect = sheet(26, 10, { style: "challenge", teacher_id: "sufei" }, "2");
      for (const item of [sheet(0, 6), sheet(1, 5), first]) store.appendOne("owner", item);
      if (earlyRead) read();
      store.appendOne("owner", perfect);
      const held = read();
      for (const id of ["worksheet-challenge-first", "worksheet-right-20", "worksheet-challenge-perfect"]) {
        const event = id === "worksheet-challenge-perfect" ? perfect : first;
        const row = held.get(id);
        assert.deepEqual([row.evidence_event_id, row.earned_at, row.teacher_id, row.new],
          [event.id, event.occurred_at, event.data.teacher_id, !earlyRead || event === perfect], id);
      }
    } finally { store.close(); }
  }
});

test("a recorded comeback keeps its pair through corrections but loses it on deletion", () => {
  const store = new HistoryStore(":memory:");
  try {
    const read = () => evaluateAchievements(store, "owner").achievements.find(row => row.achievement_id === "worksheet-comeback");
    const low = sheet(0, 7), high = sheet(1, 9, { teacher_id: "alan" });
    for (const event of [low, high, sheet(2, 10, { teacher_id: "sufei" }, "1")]) store.appendOne("owner", event);
    const comeback = read();
    assert.equal(comeback.evidence_event_id, high.id);
    store.appendOne("owner", sheet(3, 10, {}, "0"));
    assert.deepEqual(read(), { ...comeback, new: false });
    store.deleteSession("owner", low.session_id);
    assert.equal(read(), undefined);
  } finally { store.close(); }
});

test("mistake awards count distinct families across modes, never repeated clears, revisions or empty reviews", () => {
  const pass = { correct: 1, incorrect: 0 }, miss = { correct: 0, incorrect: 1 };
  const events = [
    sheet(0, 0, { family_outcomes: { a: miss, b: miss, c: miss, d: miss, e: miss } }),
    sheet(1, 4, { mode: "drill", family_outcomes: { a: pass, b: pass, c: pass, d: pass } }),
    sheet(2, 0, { mode: "review", family_outcomes: { a: miss } }),
  ];
  const initial = run(events);
  assert.deepEqual(initial.progress.get("mistake-five-cleared"), { current: 4, target: 5 });
  assert.ok(!initial.awards.some(a => a.achievement_id.startsWith("mistake-")));
  const first = sheet(3, 1, { mode: "review", family_outcomes: { a: pass, e: miss } });
  events.push(first);
  assert.equal(earned(run(events)).get("mistake-first-clear"), first.id);
  assert.equal(earned(run(events)).has("mistake-zero"), false);
  const last = sheet(4, 2, { mode: "review", family_outcomes: { a: pass, e: pass } }, "3");
  const result = run([...events, last]);
  const medal = id => result.awards.find(a => a.achievement_id === id);
  assert.equal(medal("mistake-first-clear").event.id, first.id);
  assert.deepEqual(medal("mistake-first-clear").run_ids, [events[2].run_id, first.run_id]);
  assert.equal(medal("mistake-five-cleared").event.id, last.id);
  assert.deepEqual(medal("mistake-five-cleared").run_ids, [events[0].run_id, events[1].run_id, last.run_id]);
  assert.equal(medal("mistake-zero").event.id, last.id);
  assert.deepEqual(medal("mistake-zero").run_ids, events.map(e => e.run_id));
});

test("mistake medals use the earliest qualifying event and break timestamp ties by sequence", () => {
  const pass = { correct: 1, incorrect: 0 }, miss = { correct: 0, incorrect: 1 };
  const source = sheet(0, 0, { family_outcomes: { a: miss } });
  const failed = sheet(1, 0, { mode: "review", family_outcomes: { a: miss } });
  const other = sheet(2, 0, { family_outcomes: { b: miss, c: miss, d: miss, e: miss, f: miss } });
  const correction = sheet(4, 1, { mode: "review", family_outcomes: { a: pass } }, "1");
  const cleared = sheet(3, 5, { mode: "review", family_outcomes: { b: pass, c: pass, d: pass, e: pass, f: pass } });
  // Event time wins even when delivery is reversed. For a tie, sequence wins over paper order.
  for (const pair of [[correction, cleared], [cleared, { ...correction, occurred_at: cleared.occurred_at }]]) {
    const events = [source, failed, other, ...pair].map((event, seq) => ({ ...event, seq }));
    const { awards } = run(events);
    for (const id of ["mistake-first-clear", "mistake-zero", "mistake-five-cleared"]) {
      const medal = awards.find(a => a.achievement_id === id);
      assert.equal(medal.event.id, cleared.id, id);
      assert.deepEqual(medal.run_ids, [other.run_id, cleared.run_id], id);
    }
  }
});

test("a sixth family and a later revision cannot expand the five-family evidence", () => {
  const pass = { correct: 1, incorrect: 0 }, miss = { correct: 0, incorrect: 1 };
  const source = sheet(0, 0, { family_outcomes: { a: miss, b: miss, c: miss, d: miss, e: miss } });
  const extra = sheet(1, 0, { family_outcomes: { f: miss } });
  const first = sheet(2, 5, { mode: "review", family_outcomes: { a: pass, b: pass, c: pass, d: pass, e: pass, f: miss } });
  const last = sheet(3, 6, { mode: "review", family_outcomes: { ...first.data.family_outcomes, f: pass } }, "2");
  // A further correction outside the tracked families cannot move zero either.
  const another = sheet(4, 7, { mode: "review", family_outcomes: last.data.family_outcomes }, "2");
  const { awards } = run([source, extra, first, last, another]);
  for (const id of ["mistake-first-clear", "mistake-five-cleared"]) {
    const medal = awards.find(a => a.achievement_id === id);
    assert.equal(medal.event.id, first.id);
    assert.deepEqual(medal.run_ids, [source.run_id, first.run_id]);
  }
  const zero = awards.find(a => a.achievement_id === "mistake-zero");
  assert.equal(zero.event.id, last.id);
  assert.deepEqual(zero.run_ids, [source.run_id, extra.run_id, last.run_id]);
});

test("each school completion requires every math topic of its own stage", async () => {
  const { topicCatalog } = await import("./topic-catalog.mjs");
  const schools = { primary: "qiming-full", middle: "xinghui-full", high: "xingqiong-full" };
  for (const [stage, id] of Object.entries(schools)) {
    const group = topicCatalog().list({ includeDisabled: false }).filter(topic => topic.stage === stage);
    const topics = group.map(topic => ({ topic_id: topic.id, name: topic.name, state: "did-it" }));
    const factsByTopic = new Map(group.map(topic => [topic.id, [attempt(day("2026-10-05"), topic.id, "succeeded")]]));
    const full = list => [...earned(run([], { topics: list, factsByTopic })).keys()].filter(key => Object.values(schools).includes(key));
    assert.deepEqual(full(topics.slice(1)), []);
    assert.deepEqual(full(topics), [id]);
  }
});

test("Pi Day uses catalog IDs and falls back to names only for unknown topics", () => {
  const event = beat(day("2027-03-14"));
  for (const [topic_id, name, expected] of [
    ["cn:math:g1:solids", "长方体、正方体、圆柱和球", false],
    ["cn:math:g1:solids", "圆的周长", false],
    ["cn:math:g6:circle", "", true],
    ["cn:math:g10:radian-and-trig-functions", "", true],
    ["cn:math:g10:trigonometric-functions", "", true],
    ["cn:math:g11:ellipse", "", false],
    ["fixture", "圆的周长", true], ["fixture", "任意角、弧度制与三角函数", true],
    ["fixture", "椭圆的定义与标准方程", false], ["fixture", "圆锥曲线", false],
    ["fixture", "圆柱", false], ["fixture", "圆锥", false],
  ]) {
    const result = run([event], { topics: [{ topic_id, name, state: "explored" }], factsByTopic: new Map([[topic_id, [event]]]) });
    assert.equal(earned(result).has("pi-day@2027"), expected, `${topic_id} ${name}`);
  }
});

test("many-stars is reached on the 200th enabled star", async () => {
  const { topicCatalog } = await import("./topic-catalog.mjs");
  const topics = topicCatalog().list({ includeDisabled: false }).slice(0, 200).map(t => ({ topic_id: t.id, state: "did-it" }));
  const factsByTopic = new Map(topics.map(t => [t.topic_id, [attempt(day("2027-03-15"), t.topic_id, "succeeded")]]));
  assert.deepEqual(run([], { topics: topics.slice(0, 199), factsByTopic }).progress.get("many-stars"), { current: 199, target: 200 });
  assert.ok(earned(run([], { topics, factsByTopic })).has("many-stars"));
});
