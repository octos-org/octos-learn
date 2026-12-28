import { ACHIEVEMENT_BY_ID, DEFAULT_TITLE, MID_AUTUMN, SPRING_FESTIVAL, TITLES, WORKSHEET_ACHIEVEMENT_IDS } from "./achievement-catalog.mjs";
import { learningSnapshot, lightsStar, localDay, mapTopics } from "./map-progress.mjs";
import { topicCatalog, topicStructure } from "./topic-catalog.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";
import { pendingMistakes } from "./worksheet-facts.mjs";
import { WORKSHEET_HIGH_SCORE, WORKSHEET_TOPICS } from "./worksheet-request.mjs";

// Achievements are decided by these rules over recorded facts, never by a
// model, and none of them means mastery. Each is awarded once per account
// (per topic where it is topic-scoped, per year where it is seasonal); the
// teacher who presents it is the teacher of the lesson whose fact met the
// rule. An award whose evidence was deleted is withdrawn and the rule is
// evaluated again on what remains. Awards stay when only the counting basis
// changes later (for example a withdrawn course mapping).
export const ACHIEVEMENT_RULES_VERSION = "achievements-v5";
export const REGULAR_GUEST_DAYS = 3;
export const REUNION_GAP_DAYS = 14;
const PI_DAY_TOPICS = new Set([
  "cn:math:g6:circle", "cn:math:g6:circle-area", "cn:math:g9:circle-basics", "cn:math:g9:inscribed-angle",
  "cn:math:g9:line-and-circle", "cn:math:g9:arc-sector-and-regular-polygon", "cn:math:g10:radian-and-trig-functions",
  "cn:math:g11:circle-equations",
  // Corresponding IDs in the pinned cn-k12-v1 catalog.
  "cn:math:g9:circle-chords", "cn:math:g9:circle-tangents", "cn:math:g9:arcs-and-sectors", "cn:math:g10:trigonometric-functions",
]);
const DAY_MS = 86_400_000;

export function createAchievementSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS achievements(
    owner TEXT NOT NULL, achievement_id TEXT NOT NULL, scope TEXT NOT NULL,
    rules_version TEXT NOT NULL, evidence_event_id TEXT NOT NULL, earned_at TEXT NOT NULL,
    teacher_id TEXT, awarded_at TEXT NOT NULL, partner_event_id TEXT, map_evidence TEXT,
    PRIMARY KEY(owner, achievement_id, scope)
  )`);
  const columns = db.prepare("PRAGMA table_info(achievements)").all();
  for (const name of ["partner_event_id", "map_evidence"]) {
    if (!columns.some(row => row.name === name)) db.exec(`ALTER TABLE achievements ADD COLUMN ${name} TEXT`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS learner_titles(
    owner TEXT PRIMARY KEY, title_id TEXT NOT NULL, chosen_at TEXT NOT NULL
  )`);
}

export class TitleError extends Error {}

/** The title shown beside the learner's name: the chosen one while its
 * achievement is still earned, otherwise the default. */
export function currentTitle(store, owner) {
  createAchievementSchema(store.db);
  const row = store.db.prepare("SELECT title_id FROM learner_titles WHERE owner=?").get(owner);
  if (!row || row.title_id === DEFAULT_TITLE.id) return DEFAULT_TITLE;
  const owned = store.db.prepare("SELECT 1 FROM achievements WHERE owner=? AND achievement_id=? LIMIT 1").get(owner, row.title_id);
  return owned ? TITLES.find(title => title.id === row.title_id) ?? DEFAULT_TITLE : DEFAULT_TITLE;
}

/** Choose a title the learner holds; the default is always available. */
export function chooseTitle(store, owner, titleId, { now = () => new Date().toISOString() } = {}) {
  createAchievementSchema(store.db);
  const title = TITLES.find(item => item.id === titleId);
  if (!title) throw new TitleError("Unknown title");
  if (title.id !== DEFAULT_TITLE.id && !store.db.prepare("SELECT 1 FROM achievements WHERE owner=? AND achievement_id=? LIMIT 1").get(owner, title.id)) {
    throw new TitleError("Title not earned");
  }
  store.db.prepare(`INSERT INTO learner_titles(owner,title_id,chosen_at) VALUES(?,?,?)
    ON CONFLICT(owner) DO UPDATE SET title_id=excluded.title_id, chosen_at=excluded.chosen_at`).run(owner, title.id, now());
  return { title };
}

export const byTime = (a, b) => a.occurred_at.localeCompare(b.occurred_at) || (a.seq ?? 0) - (b.seq ?? 0)
  // Unsequenced rule inputs can still contain simultaneous revisions.
  || (a.kind === "worksheet_settled" && b.kind === a.kind && a.run_id === b.run_id ? a.data.percent - b.data.percent : 0)
  || a.id.localeCompare(b.id);
const learning = event => event.kind === "beat_completed" || event.kind === "task_attempt";
const studying = event => learning(event) || event.kind === "question_submitted";
const dayNumber = day => Date.parse(`${day}T00:00:00.000Z`) / DAY_MS;
const dayString = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
const localHour = (event, offset) => new Date(Date.parse(event.occurred_at) + offset * 60_000).getUTCHours();
const weekday = day => new Date(`${day}T00:00:00.000Z`).getUTCDay();
const mondayOf = day => dayString(dayNumber(day) - ((weekday(day) + 6) % 7));

const contributingRuns = evidence => [...new Set(evidence.map(event => event.run_id))];

function mapAward(achievement_id, evidence, scope = "") {
  return { achievement_id, scope, event: evidence.at(-1), run_ids: contributingRuns(evidence), mapEvidence: {
    ids: [...new Set(evidence.map(item => item.id))],
    analysis_through: Math.max(...evidence.map(item => item.analysis_seq ?? 0)),
  } };
}

// Replay the map's one-revision-per-paper rule. A correction can move a
// day, but cannot supply two days or move an already earned ring forward.
function ringEvidence(facts, lit, day) {
  const days = new Map(), papers = new Map();
  for (const event of facts) {
    const date = day(event);
    if (event.kind === "worksheet_settled") {
      const id = event.data.worksheet_id, previous = papers.get(id);
      if (previous) {
        const bucket = days.get(day(previous));
        bucket.delete(previous);
        if (!bucket.size) days.delete(day(previous));
      }
      papers.set(id, event);
    }
    if (!days.has(date)) days.set(date, new Set());
    days.get(date).add(event);
    if (days.size >= 5 && byTime(event, lit) >= 0) {
      return [lit, ...[...days.values()].slice(0, 5).map(bucket => bucket.values().next().value)];
    }
  }
}

/** Topic-scoped awards from the map facts, earliest qualifying fact first. */
export function qualifyingAwards(factsByTopic, utcOffsetMinutes = 0) {
  const awards = [];
  for (const [topicId, facts] of factsByTopic) {
    const visits = [];
    for (const event of facts.filter(learning).sort(byTime)) {
      const day = localDay(event.occurred_at, utcOffsetMinutes);
      const previous = visits.at(-1);
      if (previous?.day === day) continue;
      visits.push({ day, event });
      if (visits.length === REGULAR_GUEST_DAYS) awards.push(mapAward("regular-guest", visits.map(visit => visit.event), topicId));
      if (previous && dayNumber(day) - dayNumber(previous.day) > REUNION_GAP_DAYS
        && !awards.some(award => award.achievement_id === "reunion" && award.scope === topicId)) {
        awards.push(mapAward("reunion", [previous.event, event], topicId));
      }
    }
  }
  return awards;
}

// Replay corrections in time order at each sheet's original position. The
// event that first completes a pair or streak earns it, even on a late read.
function worksheetAwards(all, { award, reach, progress, day }) {
  const positions = new Map(), completed = [], latest = [];
  const high = event => event.data.percent >= WORKSHEET_HIGH_SCORE;
  const perfect = event => event.data.percent === 100;
  let comeback, streak;
  const settlements = all.filter(event => event.kind === "worksheet_settled");
  for (const event of settlements) {
    const id = event.data.worksheet_id;
    if (!positions.has(id)) {
      positions.set(id, completed.length);
      completed.push(event);
    }
    const index = positions.get(id);
    latest[index] = event;
    if (!comeback && index > 0 && !high(latest[index - 1]) && event.data.percent >= 90) {
      comeback = event;
      award("worksheet-comeback", event, { partner: latest[index - 1] });
    }
    // Only triples containing the changed sheet can newly qualify.
    if (!streak && high(event)) {
      for (let start = Math.max(0, index - 2); start <= index && start + 2 < latest.length; start++) {
        if (high(latest[start]) && high(latest[start + 1]) && high(latest[start + 2])) {
          streak = latest.slice(start, start + 3);
          award("worksheet-streak-3", event, { evidence: streak });
          break;
        }
      }
    }
  }
  if (!streak) {
    let current = 0;
    for (let i = latest.length - 1; i >= 0 && high(latest[i]); i--) current++;
    progress.set("worksheet-streak-3", { current, target: 3 });
  }
  award("worksheet-first", completed[0]);
  for (const name of ["three", "five", "ten", "thirty", "fifty"]) {
    const id = `worksheet-${name}`;
    reach(id, completed, ACHIEVEMENT_BY_ID.get(id).target);
  }
  const pair = completed.findIndex((event, i) => i > 0 && day(completed[i - 1]) === day(event));
  if (pair > 0) award("worksheet-double-day", completed[pair], { partner: completed[pair - 1] });

  // Count only the gain from each correction so the original crossing keeps its date and teacher.
  const accumulate = (id, count, target = ACHIEVEMENT_BY_ID.get(id).target) => {
    const previous = new Map();
    let current = 0;
    for (const event of settlements) {
      const { worksheet_id } = event.data, value = count(event.data);
      const prior = previous.get(worksheet_id);
      current += value - (prior ? count(prior.data) : 0);
      if (value) previous.set(worksheet_id, event);
      else previous.delete(worksheet_id);
      if (current >= target) return award(id, event, { evidence: [...previous.values()] });
    }
    if (!ACHIEVEMENT_BY_ID.get(id).hidden) progress.set(id, { current, target });
  };
  for (const target of [20, 50, 150, 500]) accumulate(`worksheet-right-${target}`, data => data.correct);
  accumulate("worksheet-eagle-eye", data => data.learner_corrections ?? 0, 3);
  const firstCorrect = [];
  for (const topic of WORKSHEET_TOPICS) {
    const count = data => data.topic_correct?.[topic] ?? 0;
    accumulate(`topic-${topic}-10`, count);
    const first = settlements.find(event => count(event.data) > 0);
    if (first) firstCorrect.push(first);
  }
  // Keep the original six-topic achievement attainable as more topics join the bank.
  reach("worksheet-all-topics", firstCorrect.sort(byTime), ACHIEVEMENT_BY_ID.get("worksheet-all-topics").target);

  const perfects = settlements.filter(perfect);
  award("worksheet-perfect", perfects[0]);
  accumulate("worksheet-perfect-3", data => data.percent === 100 ? 1 : 0);
  accumulate("worksheet-warmup-3", data => data.warm_up_perfect ? 1 : 0);
  const challenges = settlements.filter(event => event.data.style === "challenge");
  award("worksheet-challenge-first", challenges.find(high));
  award("worksheet-challenge-perfect", challenges.find(perfect));
  const drills = settlements.filter(event => event.data.mode === "drill" && high(event));
  award("worksheet-drill-win", drills[0]);
  award("worksheet-drill-perfect", drills.find(perfect));
  accumulate("worksheet-drill-five", data => data.mode === "drill" && data.percent >= WORKSHEET_HIGH_SCORE ? 1 : 0);
  award("worksheet-learn-and-win", drills.find(event => perfect(event) && event.data.source_explained === true));
  // A floor is only open once the one below it is cleared.
  const floors = settlements.filter(event => event.data.mode === "tower" && high(event));
  for (const floor of [1, 2, 3, 5, 8, 10]) award(`worksheet-tower-${floor}`, floors.find(event => event.data.tower_floor >= floor));
  return completed;
}

// Sequence chooses the revision. Creation order chooses where that paper
// acts on the book. Event-only histories retain first-settlement order.
function mistakePapers(events, pending) {
  const settlements = events.filter(event => event.kind === "worksheet_settled")
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const revisions = new Map();
  for (const event of settlements) {
    const id = event.data.worksheet_id;
    if (!revisions.has(id)) revisions.set(id, []);
    revisions.get(id).push(event);
  }
  for (const source of pending) {
    const id = source.data.worksheet_id;
    if (!revisions.has(id)) revisions.set(id, [source]);
  }
  // A missing local paper keeps its first settlement slot. Sort only the
  // stored papers into the remaining slots, even in a mixed history.
  const ordered = [...revisions.values()];
  const stored = ordered.filter(([first]) => first.created_at)
    .sort(([a], [b]) => a.created_at.localeCompare(b.created_at) || a.paper_row - b.paper_row);
  let next = 0;
  return ordered.map(history => history[0].created_at ? stored[next++] : history);
}

function mistakeAwards(events, pending, award, progress) {
  const open = new Map(), balance = new Set(), clears = [];
  for (const history of mistakePapers(events, pending)) {
    // Test each revision against the same incoming book. Only the final
    // revision advances it, so a paper can never clear its own miss.
    for (const event of history) {
      const outcomes = Object.entries(event.data.family_outcomes ?? {});
      const gains = outcomes.filter(([family, counts]) => counts.correct && !counts.incorrect && open.has(family))
        .map(([family]) => [family, [...open.get(family)]]);
      // Pending grades affect the balance, but only a settlement can earn a medal.
      if (gains.length && event.kind === "worksheet_settled") {
        const zero = event.data.mode === "review" && gains.length === open.size && !outcomes.some(([, counts]) => counts.incorrect);
        clears.push({ event, gains, zeroBalance: zero ? [...balance] : null });
      }
      if (event !== history.at(-1)) continue;
      for (const [family] of gains) open.delete(family);
      for (const [family, counts] of outcomes) {
        if (!counts.incorrect) continue;
        if (!open.has(family)) open.set(family, []);
        open.get(family).push(event);
      }
      // A new balance starts after the book is empty. Earlier independent
      // clears are not prerequisites for bringing this balance to zero.
      if (!open.size) balance.clear();
      else if (gains.length) {
        for (const [, sources] of gains) for (const source of sources) balance.add(source);
        balance.add(event);
      }
    }
  }

  // Paper order determines eligibility, but a late correction to an older
  // paper must not displace an earlier clear on a newer paper.
  clears.sort((a, b) => byTime(a.event, b.event));
  const sourcesOf = clear => clear.gains.flatMap(([, sources]) => sources);
  const first = clears.find(clear => clear.event.data.mode === "review");
  if (first) award("mistake-first-clear", first.event, { evidence: [...sourcesOf(first), first.event] });
  const zero = clears.find(clear => clear.zeroBalance);
  if (zero) award("mistake-zero", zero.event, { evidence: [...zero.zeroBalance, ...sourcesOf(zero), zero.event] });

  const five = "mistake-five-cleared", target = ACHIEVEMENT_BY_ID.get(five).target;
  const cleared = new Set(), evidence = new Set();
  for (const { event, gains } of clears) {
    for (const [family, sources] of gains) {
      if (cleared.has(family)) continue;
      cleared.add(family);
      for (const source of sources) evidence.add(source);
      evidence.add(event);
      if (cleared.size === target) return award(five, event, { evidence: [...evidence] });
    }
  }
  progress.set(five, { current: cleared.size, target });
}

/** Every account-wide rule over all recorded events and the lit map.
 * Returns the awards (with the event that met each rule) and progress
 * toward counted ones. Pure: the caller supplies events, map and teachers. */
export function accountAwards({ events, pending = [], factsByTopic, topics, teacherOfRun, utcOffsetMinutes = 0 }) {
  const awards = [], progress = new Map();
  const award = (id, event, { scope = "", partner, evidence = partner ? [partner, event] : [event] } = {}) => {
    if (event) awards.push({ achievement_id: id, scope, event, run_ids: contributingRuns(evidence), partner: partner?.id });
  };
  // The nth item of a time-ordered list meets a "reach n" rule; progress counts the rest.
  const reach = (id, ordered, target, scope = "") => {
    if (ordered.length >= target) award(id, ordered[target - 1], { scope, evidence: ordered.slice(0, target) });
    else if (!scope) progress.set(id, { current: ordered.length, target });
  };
  const day = event => localDay(event.occurred_at, utcOffsetMinutes);
  const all = [...events].sort(byTime);

  // Days and weeks of study.
  const firstOfDay = new Map();
  for (const event of all.filter(studying)) if (!firstOfDay.has(day(event))) firstOfDay.set(day(event), event);
  const days = [...firstOfDay.keys()];
  const visits = [...firstOfDay.values()];
  reach("three-days", visits, 3);
  reach("seven-days", visits, 7);
  reach("thirty-days", visits, 30);
  reach("hundred-days", visits, 100);
  for (let i = 1; i < days.length; i++) {
    const gap = dayNumber(days[i]) - dayNumber(days[i - 1]);
    if (gap >= 30) { award("return-30", visits[i], { evidence: [visits[i - 1], visits[i]] }); break; }
  }
  for (const d of days) {
    if (weekday(d) !== 0) continue;
    const saturday = firstOfDay.get(dayString(dayNumber(d) - 1));
    if (saturday) { award("weekend", firstOfDay.get(d), { evidence: [saturday, firstOfDay.get(d)] }); break; }
  }
  let streak = [], best = 0, lastWeek = null;
  for (const d of days) {
    const week = mondayOf(d);
    if (week === lastWeek) continue;
    if (lastWeek && dayNumber(week) - dayNumber(lastWeek) !== 7) streak = [];
    streak.push(firstOfDay.get(d));
    if (best < 4 && streak.length === 4) reach("four-weeks", streak, 4);
    if (best < 12 && streak.length === 12) reach("twelve-weeks", streak, 12);
    lastWeek = week; best = Math.max(best, streak.length);
  }
  if (best < 4) progress.set("four-weeks", { current: best, target: 4 });
  if (best < 12) progress.set("twelve-weeks", { current: best, target: 12 });

  // Lessons: a run in which at least one explanation segment was completed.
  const lessons = new Map();
  for (const event of all) if (event.kind === "beat_completed" && !lessons.has(event.run_id)) lessons.set(event.run_id, event);
  const beats = all.filter(event => event.kind === "beat_completed");
  award("first-footprint", beats[0]);
  award("night-owl", beats.find(event => localHour(event, utcOffsetMinutes) >= 21));
  award("early-star", all.filter(learning).find(event => { const hour = localHour(event, utcOffsetMinutes); return hour >= 4 && hour < 7; }));
  const lessonsByDay = new Map();
  for (const first of lessons.values()) {
    const list = lessonsByDay.get(day(first)) ?? [];
    list.push(first); lessonsByDay.set(day(first), list);
    if (list.length === 3) { reach("three-a-day", list, 3); break; }
  }
  const lessonsByTeacher = new Map();
  for (const [run, first] of lessons) {
    const teacher = teacherOfRun(run);
    if (teacher) lessonsByTeacher.set(teacher, [...(lessonsByTeacher.get(teacher) ?? []), first]);
  }
  for (const teacher of ["alan", "doudou", "sufei"]) {
    const list = lessonsByTeacher.get(teacher) ?? [];
    reach(`${teacher}-1`, list, 1); reach(`${teacher}-10`, list, 10); reach(`${teacher}-30`, list, 30);
  }
  const firstWithEach = ["alan", "doudou", "sufei"].map(teacher => lessonsByTeacher.get(teacher)?.[0]).filter(Boolean).sort(byTime);
  reach("three-teachers", firstWithEach, 3);
  const oldest = [...lessonsByTeacher.values()].filter(list => list.length >= 100).sort((a, b) => byTime(a[99], b[99]))[0];
  if (oldest) reach("old-friend", oldest, 100);
  // Returning to a lesson after a week or more.
  const lastByRun = new Map();
  for (const event of all) {
    const previous = lastByRun.get(event.run_id);
    if (event.kind === "run_started" && event.data.mode !== "start" && previous && Date.parse(event.occurred_at) - Date.parse(previous.occurred_at) >= 7 * DAY_MS) {
      award("revisit", event); break;
    }
    lastByRun.set(event.run_id, event);
  }

  // Teaching: lessons the learner taught and saved, each counted once however often it is saved again.
  const catalog = topicCatalog();
  const taughtEvents = all.filter(event => event.kind === "lesson_taught");
  const firstSave = new Map();
  for (const event of taughtEvents) if (!firstSave.has(event.data.lesson_id)) firstSave.set(event.data.lesson_id, event);
  const taughtLessons = [...firstSave.values()];
  award("first-lesson", taughtLessons[0]);
  reach("three-lessons", taughtLessons, 3); reach("ten-lessons", taughtLessons, 10);
  const taughtStars = taughtEvents.filter(event => event.data.topic_id && catalog.isEnabled(event.data.topic_id));
  award("teach-a-star", taughtStars[0]);
  award("your-turn", taughtEvents.find(event => event.data.practice_tasks > 0));

  const worksheetCompletions = worksheetAwards(all, { award, reach, progress, day });
  mistakeAwards(events, pending, award, progress);

  // Practice, one task per run and task id.
  const tasks = new Map();
  for (const event of all.filter(event => event.kind === "task_attempt")) {
    const key = `${event.run_id}\u0000${event.data.task_id}`;
    tasks.set(key, [...(tasks.get(key) ?? []), event]);
  }
  const successes = [], alone = [], hinted = [];
  let firstTry, tryAgain, fiveTries;
  for (const attempts of tasks.values()) {
    const index = attempts.findIndex(event => event.data.result === "succeeded");
    if (index < 0) continue;
    const success = attempts[index];
    successes.push(success);
    (success.data.hints_used === 0 ? alone : hinted).push(success);
    if (index === 0 && (!firstTry || byTime(success, firstTry) < 0)) firstTry = success;
    if (index >= 1 && (!tryAgain || byTime(success, tryAgain) < 0)) tryAgain = success;
    if (index >= 4 && (!fiveTries || byTime(success, fiveTries) < 0)) fiveTries = success;
  }
  for (const list of [successes, alone, hinted]) list.sort(byTime);
  award("did-it-alone", alone[0]);
  award("first-try", firstTry); award("try-again", tryAgain); award("five-tries", fiveTries);
  reach("hint-wise", hinted, 5);
  reach("ten-alone", alone, 10); reach("fifty-alone", alone, 50);
  reach("two-hundred", successes, 200);
  if (successes.length >= 100 && successes[99].data.hints_used === 0) reach("hundredth", successes, 100);
  const byRun = new Map();
  for (const [key, attempts] of tasks) {
    const run = key.split("\u0000")[0];
    byRun.set(run, [...(byRun.get(run) ?? []), attempts]);
  }
  const fullBoards = [...byRun.values()].filter(list => list.length >= 2 && list.every(attempts => attempts.some(event => event.data.result === "succeeded")))
    .map(list => list.map(attempts => attempts.find(event => event.data.result === "succeeded")).sort(byTime).at(-1)).sort(byTime);
  award("full-board", fullBoards[0]);

  // Questions.
  const questions = all.filter(event => event.kind === "question_submitted");
  award("first-question", questions[0]);
  award("first-circle", questions.find(event => event.data.modality === "selection"));
  award("first-image", questions.find(event => event.data.modality === "image"));
  award("first-voice", questions.find(event => event.data.modality === "voice"));
  reach("ten-questions", questions, 10); reach("fifty-questions", questions, 50);
  const cancelled = new Map();
  for (const event of all) {
    if (event.kind === "narration_ended" && event.data.reason === "cancelled") cancelled.set(event.session_id, event);
    if (event.kind !== "question_submitted") continue;
    const stop = cancelled.get(event.session_id);
    if (stop && Date.parse(event.occurred_at) - Date.parse(stop.occurred_at) <= 60_000) {
      award("interrupt", event, { evidence: [stop, event] });
      break;
    }
  }
  const perBoardDay = new Map(), chains = new Map();
  let fiveInLesson, followUp;
  for (const question of questions) {
    const key = `${question.session_id}\u0000${day(question)}`;
    const list = perBoardDay.get(key) ?? [];
    list.push(question);
    perBoardDay.set(key, list);
    if (list.length === 5) fiveInLesson ??= list;
    const chain = chains.get(question.session_id) ?? [];
    if (chain.length && Date.parse(question.occurred_at) - Date.parse(chain.at(-1).occurred_at) > 10 * 60_000) chain.length = 0;
    chain.push(question);
    chains.set(question.session_id, chain);
    if (chain.length === 3) followUp ??= chain.slice();
    if (fiveInLesson && followUp) break;
  }
  if (fiveInLesson) reach("five-in-lesson", fiveInLesson, 5);
  if (followUp) reach("follow-up", followUp, 3);

  // The map: footprints, lit stars, domains, schools, constellations, rings.
  const structure = topicStructure();
  const info = new Map(catalog.read(topics.map(topic => topic.topic_id)).map(topic => [topic.id, topic]));
  // Each group is one qualifying star, ring, constellation or pair. Keep
  // every prerequisite for snapshot replay, including late uploads whose
  // timestamps precede the triggering fact.
  const mapReach = (id, groups, target = 1) => {
    if (groups.length < target) {
      if (target > 1) progress.set(id, { current: groups.length, target });
      return;
    }
    const ordered = groups.map(group => [...group].sort(byTime)).sort((a, b) => byTime(a.at(-1), b.at(-1)));
    awards.push(mapAward(id, ordered.slice(0, target).flat()));
  };
  const footprint = new Map(), litAt = new Map(), rings = [];
  for (const topic of topics) {
    const facts = (factsByTopic.get(topic.topic_id) ?? []).slice().sort(byTime);
    if (facts[0]) footprint.set(topic.topic_id, facts[0]);
    const lit = facts.find(lightsStar);
    if (topic.state !== "did-it" || !lit) continue;
    litAt.set(topic.topic_id, lit);
    const ring = ringEvidence(facts, lit, day);
    if (ring) rings.push(ring);
  }
  const pairs = taughtStars.filter(event => litAt.has(catalog.resolveId(event.data.topic_id)))
    .map(event => [event, litAt.get(catalog.resolveId(event.data.topic_id))]);
  mapReach("teach-lit-star", pairs);
  const litList = [...litAt.entries()].sort((a, b) => byTime(a[1], b[1]));
  const litEvents = litList.map(([, event]) => event);
  const stars = litEvents.map(event => [event]);
  mapReach("first-star", stars);
  for (const id of ["ten-stars", "fifty-stars", "hundred-stars", "many-stars"]) mapReach(id, stars, ACHIEVEMENT_BY_ID.get(id).target);
  const domainFirst = new Map();
  for (const [id, event] of [...footprint.entries()].sort((a, b) => byTime(a[1], b[1]))) {
    const topic = info.get(id);
    const key = topic ? `${topic.subject}/${topic.domain}` : id;
    if (!domainFirst.has(key)) domainFirst.set(key, event);
  }
  const domainEvents = [...domainFirst.values()].map(event => [event]);
  mapReach("new-domain", domainEvents, 2); mapReach("three-domains", domainEvents, 3); mapReach("five-domains", domainEvents, 5);
  const band = topic => topic.stage ? (topic.stage === "primary" ? 0 : topic.stage === "middle" ? 1 : 2)
    : Number(topic.ageRangeStart) <= 11 ? 0 : Number(topic.ageRangeStart) <= 14 ? 1 : 2;
  const schoolFirst = new Map();
  for (const [id, event] of litList) { const topic = info.get(id); if (topic && !schoolFirst.has(band(topic))) schoolFirst.set(band(topic), event); }
  mapReach("three-schools", [...schoolFirst.values()].map(event => [event]), 3);
  const constellations = [];
  for (const [id, event] of litList) {
    const prerequisites = structure.prerequisitesOf(id).filter(edge => edge.strength === "hard").map(edge => edge.prerequisiteId);
    if (prerequisites.length && prerequisites.every(prerequisite => litAt.has(prerequisite))) {
      constellations.push([event, ...prerequisites.map(prerequisite => litAt.get(prerequisite))]);
    }
  }
  mapReach("first-constellation", constellations); mapReach("five-constellations", constellations, 5);
  mapReach("ring-max", rings); mapReach("ten-ring-max", rings, 10);
  const everyTopic = catalog.list({ includeDisabled: false });
  const fullyLit = topicsIn => topicsIn.length && topicsIn.every(topic => litAt.has(topic.id))
    ? topicsIn.map(topic => litAt.get(topic.id)) : undefined;
  const domainsLit = [...new Set(litList.map(([id]) => info.get(id)).filter(Boolean).map(topic => `${topic.subject}/${topic.domain}`))]
    .map(key => fullyLit(everyTopic.filter(topic => `${topic.subject}/${topic.domain}` === key))).filter(Boolean);
  mapReach("one-domain", domainsLit);
  const math = everyTopic.filter(topic => topic.subject === "Mathematics");
  ["qiming-full", "xinghui-full", "xingqiong-full"].forEach((id, ring) => mapReach(id, [fullyLit(math.filter(topic => band(topic) === ring))].filter(Boolean)));
  const litByDay = new Map();
  for (const event of litEvents) {
    const list = [...(litByDay.get(day(event)) ?? []), event];
    litByDay.set(day(event), list);
    if (list.length === 3) { mapReach("three-stars-day", [list]); break; }
  }
  const secondTeacher = topics.map(topic => {
    const seen = new Map();
    for (const event of (factsByTopic.get(topic.topic_id) ?? []).slice().sort(byTime)) {
      const teacher = teacherOfRun(event.run_id);
      if (teacher && !seen.has(teacher)) seen.set(teacher, event);
    }
    return [...seen.values()].slice(0, 2);
  }).filter(pair => pair.length === 2);
  mapReach("two-teachers-topic", secondTeacher);

  // Seasons: once per calendar year, from the learner's local dates.
  const inWindow = (event, from, to) => { const d = day(event); return d >= from && d <= to; };
  const shift = (date, days) => dayString(dayNumber(date) + days);
  const years = [...new Set(days.map(d => d.slice(0, 4)))];
  const daysIn = (from, to) => days.filter(d => d >= from && d <= to).map(d => firstOfDay.get(d));
  for (const year of years) {
    const seasonal = (id, event) => award(id, event, { scope: year });
    seasonal("school-start", beats.find(event => inWindow(event, `${year}-09-01`, `${year}-09-14`)));
    seasonal("new-year", beats.find(event => inWindow(event, `${year}-01-01`, `${year}-01-03`)));
    seasonal("leap-day", beats.find(event => day(event) === `${year}-02-29`));
    reach("national-day", daysIn(`${year}-10-01`, `${year}-10-07`), 3, year);
    reach("winter", daysIn(`${year}-01-15`, `${year}-02-20`), 7, year);
    reach("summer", daysIn(`${year}-07-01`, `${year}-08-31`), 10, year);
    if (MID_AUTUMN[year]) { const center = `${year}-${MID_AUTUMN[year]}`; seasonal("mid-autumn", beats.find(event => inWindow(event, shift(center, -3), shift(center, 3)))); }
    if (SPRING_FESTIVAL[year]) {
      const newYear = `${year}-${SPRING_FESTIVAL[year]}`;
      seasonal("spring-festival", beats.find(event => inWindow(event, shift(newYear, -1), shift(newYear, 6))));
      seasonal("lantern", successes.find(event => inWindow(event, shift(newYear, 13), shift(newYear, 15))));
    }
    const circles = topics.filter(topic => {
      if (PI_DAY_TOPICS.has(topic.topic_id)) return true;
      if (info.has(topic.topic_id)) return false;
      return /(?:^|[^椭])圆(?!锥|柱)|圆周|弧度|circle|\bpi\b|π/i.test([topic.name, topic.nameEn].join(" "));
    });
    const piDay = circles.flatMap(topic => factsByTopic.get(topic.topic_id) ?? []).filter(learning).sort(byTime).find(event => day(event) === `${year}-03-14`);
    if (piDay) awards.push(mapAward("pi-day", [piDay], year));
  }

  return { awards: awards.filter(item => ACHIEVEMENT_BY_ID.has(item.achievement_id)), progress, worksheetCompletions };
}

// An offset change can split a previously earned local day. Legacy rows
// lack a partner ID, but still need a different sheet completed within 24h.
function hasDoubleDayPair(held, completed) {
  const evidence = completed.find(event => event.id === held.evidence_event_id);
  return evidence && completed.some(event => event !== evidence
    && (!held.partner_event_id || event.id === held.partner_event_id)
    && Math.abs(Date.parse(event.occurred_at) - Date.parse(evidence.occurred_at)) < DAY_MS);
}

/** Read the map and account rules at the same two cursors. Only the ceremony
 * reconciles these candidates with previously announced achievements. */
export function projectAchievements(store, owner, { through, analysis_through, utcOffsetMinutes = 0 } = {}, mappings = TOPIC_MAPPINGS) {
  const snapshot = learningSnapshot(store, owner, through, mappings, analysis_through);
  const topics = [], factsByTopic = new Map();
  for (const { topic, course, papers } of mapTopics(snapshot, utcOffsetMinutes)) {
    topics.push(topic);
    factsByTopic.set(topic.topic_id, [...course, ...papers]);
  }
  const names = new Map(topics.map(topic => [topic.topic_id, topic.name]));
  const events = store.db.prepare("SELECT seq,body FROM events WHERE owner=? AND seq<=? AND kind!='worksheet_settled' ORDER BY seq").all(owner, snapshot.through)
    .map(row => ({ ...JSON.parse(row.body), seq: row.seq }));
  const teachers = new Map();
  for (const { kind, run_id, data } of events) {
    if (kind === "question_routed" && data.teacher_id && !teachers.has(run_id)) teachers.set(run_id, data.teacher_id);
  }
  const teacherOfRun = run => teachers.get(run) ?? null;
  for (const paper of snapshot.worksheets) events.push(paper);
  const pending = pendingMistakes(store, owner, snapshot.worksheets.at(-1));
  const { awards, progress, worksheetCompletions } = accountAwards({ events, pending, factsByTopic, topics, teacherOfRun, utcOffsetMinutes });
  awards.push(...qualifyingAwards(factsByTopic, utcOffsetMinutes));
  // A worksheet names the teacher who marked it; everything else belongs to the teacher of its lesson.
  for (const award of awards) {
    const { event } = award;
    award.teacher_id = event.kind === "worksheet_settled" ? event.data.teacher_id ?? null : teacherOfRun(event.run_id);
    award.earned_at = event.occurred_at;
  }
  return { snapshot, events, names, awards, progress, worksheetCompletions };
}

export function evaluateAchievements(store, owner, { utcOffsetMinutes = 0, now = () => new Date().toISOString() } = {}, mappings = TOPIC_MAPPINGS) {
  createAchievementSchema(store.db);
  const { snapshot, events, names, awards, progress, worksheetCompletions } = projectAchievements(store, owner, { utcOffsetMinutes }, mappings);
  const catalog = topicCatalog(), fresh = new Set();
  const awardKey = row => row.achievement_id + "\u0000" + catalog.resolveId(row.scope);
  store.db.exec("BEGIN IMMEDIATE");
  try {
    // A worksheet award follows the sheets there still are. One that is no longer met goes, also when the sheet named as
    // its evidence is not the one deleted (ten sheets were counted); one that others still meet stays, without a new ceremony.
    const met = new Map(awards.map(award => [awardKey(award), award]));
    const heldScopes = new Map();
    const remaining = new Set(events.map(event => event.id));
    const intact = row => remaining.has(row.evidence_event_id)
      && (!row.map_evidence || JSON.parse(row.map_evidence).ids.every(id => remaining.has(id)));
    const remove = store.db.prepare("DELETE FROM achievements WHERE owner=? AND achievement_id=? AND scope=?");
    const stored = store.db.prepare(`SELECT achievement_id,scope,evidence_event_id,partner_event_id,map_evidence
      FROM achievements WHERE owner=? ORDER BY earned_at,scope`).all(owner);
    for (const [key, group] of Map.groupBy(stored, awardKey)) {
      // Preserve independent proofs for collapsed aliases. Never copy a
      // surviving proof onto another row whose run has been deleted.
      if (group.length > 1) {
        const surviving = group.find(intact);
        if (surviving) {
          for (const row of group) if (!intact(row)) remove.run(owner, row.achievement_id, row.scope);
          heldScopes.set(key, surviving.scope);
          continue;
        }
        // All proofs expired. Re-evaluate the canonical award only once.
        for (const row of group.slice(1)) remove.run(owner, row.achievement_id, row.scope);
      }
      const [held] = group;
      heldScopes.set(key, held.scope);
      const candidate = met.get(key);
      if (!WORKSHEET_ACHIEVEMENT_IDS.has(held.achievement_id) && held.achievement_id !== "teach-a-star") {
        // Backfill older map awards without a second announcement. Once
        // pinned, keep them through mapping changes unless evidence is deleted.
        if (held.map_evidence) {
          if (intact(held)) continue;
        } else if (!candidate?.mapEvidence) continue;
      } else if (candidate?.event.id === held.evidence_event_id && (candidate.partner ?? null) === held.partner_event_id) continue;
      if (!candidate && held.achievement_id === "worksheet-double-day" && hasDoubleDayPair(held, worksheetCompletions)) continue;
      if (!candidate) remove.run(owner, held.achievement_id, held.scope);
      else store.db.prepare("UPDATE achievements SET evidence_event_id=?,partner_event_id=?,earned_at=?,teacher_id=?,map_evidence=? WHERE owner=? AND achievement_id=? AND scope=?")
        .run(candidate.event.id, candidate.partner ?? null, candidate.earned_at, candidate.teacher_id, candidate.mapEvidence ? JSON.stringify(candidate.mapEvidence) : null, owner, held.achievement_id, held.scope);
    }
    // Withdraw awards whose evidence no longer exists (deleted run or session).
    store.db.prepare(`DELETE FROM achievements WHERE owner=? AND NOT EXISTS(
      SELECT 1 FROM events e WHERE e.owner=achievements.owner AND e.event_id=achievements.evidence_event_id)`).run(owner);
    const insert = store.db.prepare(`INSERT OR IGNORE INTO achievements(owner,achievement_id,scope,rules_version,evidence_event_id,partner_event_id,earned_at,teacher_id,awarded_at,map_evidence)
      VALUES(?,?,?,?,?,?,?,?,?,?)`);
    for (const [key, award] of met) {
      const scope = heldScopes.get(key) ?? award.scope;
      const inserted = insert.run(owner, award.achievement_id, scope, ACHIEVEMENT_RULES_VERSION, award.event.id, award.partner ?? null, award.earned_at,
        award.teacher_id, now(), award.mapEvidence ? JSON.stringify(award.mapEvidence) : null);
      if (inserted.changes) fresh.add(key);
    }
    store.db.exec("COMMIT");
  } catch (error) { store.db.exec("ROLLBACK"); throw error; }
  const rows = store.db.prepare(`SELECT achievement_id,scope,rules_version,evidence_event_id,earned_at,teacher_id,awarded_at
    FROM achievements WHERE owner=? ORDER BY earned_at,achievement_id,scope`).all(owner);
  const achievements = [];
  for (const [key, [row]] of Map.groupBy(rows, awardKey)) {
    const scope = catalog.resolveId(row.scope);
    const topic = catalog.hasEnabled(scope) ? catalog.read([scope])[0] : null;
    achievements.push({ ...row, scope, topic_name: topic?.name ?? names.get(scope) ?? null, new: fresh.has(key) });
  }
  const earned = new Set(achievements.map(row => row.achievement_id));
  return { rules_version: ACHIEVEMENT_RULES_VERSION, through: snapshot.through, achievements,
    progress: [...progress].filter(([id]) => !earned.has(id) && !ACHIEVEMENT_BY_ID.get(id)?.hidden).map(([achievement_id, value]) => ({ achievement_id, ...value })),
    title: currentTitle(store, owner) };
}
