import { createHash } from "node:crypto";
import { canonicalHistoryJson } from "./event-contract.mjs";
import { createAchievementSchema } from "./achievements.mjs";
import { latestWorksheets } from "./worksheet-facts.mjs";
import { MAP_RULES_VERSION, MAP_STATE_RANK, localDay, learningSnapshot, topicState } from "./map-progress.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

// A weekly report is computed on request from the same facts as the learning
// map, for one local Monday-to-Sunday week. It describes what happened and
// which map states changed, with the fact behind each change. It never says
// "mastered" or "improved": a state change is not evidence of either.
export const REPORT_RULES_VERSION = "report-v1";
const DAY_MS = 86_400_000;

/** The Monday (local calendar day) of the week containing a local day. */
export function weekStartOf(day) {
  const date = new Date(`${day}T00:00:00.000Z`);
  return new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
}

export const isWeekStart = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00.000Z`))
  && new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) === day && weekStartOf(day) === day;

const learning = event => event.kind === "beat_completed" || event.kind === "task_attempt";
// A stable sort leaves simultaneous corrections of one sheet in sequence order.
const ordered = events => [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)
  || (a.kind === "worksheet_settled" ? a.run_id : a.id).localeCompare(b.kind === "worksheet_settled" ? b.run_id : b.id));

function reportHash(rules_version, facts) {
  // Preserve existing comment jobs when adding zero-valued fields to a
  // report with no worksheets. A new hash would request another comment.
  if (!facts.activity.worksheets) {
    const { worksheets, worksheet_items, worksheet_correct, ...activity } = facts.activity;
    const topics = facts.topics.map(({ worksheet_attempts, worksheet_correct, ...topic }) => topic);
    facts = { ...facts, activity, topics };
  }
  return createHash("sha256").update(canonicalHistoryJson({ rules_version, ...facts })).digest("hex");
}

/** Count a paper and its answers once, on its first settlement day, at the
 * score known by period end. A later correction may raise a star in its own
 * period but adds no paper, answers or study day and never rewrites a closed
 * report. Sequence selects the revision, local time selects the period. */
function periodFacts(store, owner, { from, until, utcOffsetMinutes, through }, mappings) {
  const inPeriod = event => event.occurred_at >= from && event.occurred_at < until;
  const snapshot = learningSnapshot(store, owner, through, mappings);
  const first = new Map();
  for (const event of snapshot.worksheets) {
    const id = event.data.worksheet_id;
    if (!first.has(id)) first.set(id, event);
  }
  const before = latestWorksheets(snapshot.worksheets, from);
  const end = latestWorksheets(snapshot.worksheets, until);
  const completed = [...end.values()]
    .filter(event => inPeriod(first.get(event.data.worksheet_id)));
  const counted = new Set(completed.map(event => event.id));

  const events = store.db.prepare(`SELECT body FROM events WHERE owner=? AND seq<=?
    AND kind IN ('beat_completed','task_attempt','question_submitted')`).all(owner, snapshot.through).map(row => JSON.parse(row.body));
  const period = events.filter(inPeriod);
  const learned = period.filter(learning), attempts = period.filter(event => event.kind === "task_attempt");
  const allLearning = ordered([...events.filter(learning), ...first.values()]);
  const firstLearning = allLearning[0];
  const activity = {
    days: [...new Set(allLearning.filter(inPeriod).map(event => localDay(event.occurred_at, utcOffsetMinutes)))],
    runs: new Set(learned.map(event => event.run_id)).size,
    played_beats: period.filter(event => event.kind === "beat_completed").length,
    task_attempts: attempts.length,
    unassisted_successes: attempts.filter(event => event.data.result === "succeeded" && event.data.hints_used === 0).length,
    questions: period.filter(event => event.kind === "question_submitted").length,
    worksheets: completed.length,
    worksheet_items: completed.reduce((sum, event) => sum + event.data.attempted, 0),
    worksheet_correct: completed.reduce((sum, event) => sum + event.data.correct, 0),
  };

  const topics = [];
  for (const { course, papers, ...topic } of snapshot.topics) {
    const within = course.filter(inPeriod), revisions = papers.filter(inPeriod);
    if (!within.length && !revisions.length) continue;
    const stateAt = (bound, selected) => topicState([...course.filter(event => event.occurred_at < bound),
      ...papers.filter(event => selected.get(event.data.worksheet_id)?.id === event.id)]);
    const state_before = stateAt(from, before), state_after = stateAt(until, end);
    // Credit the first fact that actually reached the final state, even if
    // another question on that same paper was corrected later.
    const raised = MAP_STATE_RANK[state_after] > (MAP_STATE_RANK[state_before] ?? 0)
      && ordered([...within, ...revisions]).find(event => topicState([event]) === state_after);
    const sheets = revisions.filter(event => counted.has(event.id));
    if (!raised && !within.length && !sheets.length) continue;
    topics.push({ ...topic, state_before, state_after,
      change: raised ? { evidence_event_id: raised.id, occurred_at: raised.occurred_at, kind: raised.kind } : null,
      played_beats: within.filter(event => event.kind === "beat_completed").length,
      task_attempts: within.filter(event => event.kind === "task_attempt").length,
      worksheet_attempts: sheets.reduce((sum, event) => sum + event.data.attempted, 0),
      worksheet_correct: sheets.reduce((sum, event) => sum + event.data.correct, 0) });
  }

  // Awards are evaluated after each upload; the report only reads them, so it
  // never consumes the "new" announcement shown in the classroom.
  createAchievementSchema(store.db);
  const achievements = store.db.prepare(`SELECT achievement_id,scope,earned_at,teacher_id FROM achievements
    WHERE owner=? AND earned_at>=? AND earned_at<?
    AND EXISTS(SELECT 1 FROM events e WHERE e.owner=achievements.owner AND e.event_id=achievements.evidence_event_id AND e.seq<=?)
    AND (partner_event_id IS NULL OR EXISTS(SELECT 1 FROM events e WHERE e.owner=achievements.owner AND e.event_id=achievements.partner_event_id AND e.seq<=?))
    ORDER BY earned_at,achievement_id,scope`).all(owner, from, until, snapshot.through, snapshot.through)
    .map(row => ({ ...row, topic_name: row.scope ? snapshot.topics.find(topic => topic.topic_id === row.scope)?.name ?? null : null }));
  return { through: snapshot.through, firstLearning, activity, topics, achievements };
}

export function queryWeeklyReport(store, owner, { weekStart, through, utcOffsetMinutes = 0 } = {}, mappings = TOPIC_MAPPINGS) {
  if (!isWeekStart(weekStart)) throw new TypeError("Week must start on a Monday");
  const startMs = Date.parse(`${weekStart}T00:00:00.000Z`) - utcOffsetMinutes * 60_000;
  const from = new Date(startMs).toISOString(), until = new Date(startMs + 7 * DAY_MS).toISOString();
  const { through: upper, firstLearning, activity, topics, achievements } = periodFacts(store, owner, { from, until, utcOffsetMinutes, through }, mappings);
  const facts = { week_start: weekStart, utc_offset_minutes: utcOffsetMinutes, activity, topics, achievements };
  return { rules_version: REPORT_RULES_VERSION, map_rules_version: MAP_RULES_VERSION, through: upper,
    first_week: firstLearning ? weekStartOf(localDay(firstLearning.occurred_at, utcOffsetMinutes)) : null,
    report_sha256: reportHash(REPORT_RULES_VERSION, facts),
    meaning: "Describes recorded learning in this week and map state changes with their evidence. Neither is mastery or improvement.",
    ...facts };
}

// The monthly report is the same description over one local calendar month,
// plus how many days fell in each of its weeks. No model comment.
export const MONTHLY_REPORT_RULES_VERSION = "report-month-v1";
export const isMonth = month => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
const nextMonth = month => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };

export function queryMonthlyReport(store, owner, { month, through, utcOffsetMinutes = 0 } = {}, mappings = TOPIC_MAPPINGS) {
  if (!isMonth(month)) throw new TypeError("Month must be YYYY-MM");
  const local = day => new Date(Date.parse(`${day}T00:00:00.000Z`) - utcOffsetMinutes * 60_000).toISOString();
  const from = local(`${month}-01`), until = local(`${nextMonth(month)}-01`);
  const { through: upper, firstLearning, activity, topics, achievements } = periodFacts(store, owner, { from, until, utcOffsetMinutes, through }, mappings);
  const weeks = [];
  for (const day of activity.days) {
    const week = weekStartOf(day), last = weeks.at(-1);
    if (last?.week_start === week) last.days++; else weeks.push({ week_start: week, days: 1 });
  }
  const facts = { month, utc_offset_minutes: utcOffsetMinutes, activity, weeks, topics, achievements };
  return { rules_version: MONTHLY_REPORT_RULES_VERSION, map_rules_version: MAP_RULES_VERSION, through: upper,
    first_month: firstLearning ? localDay(firstLearning.occurred_at, utcOffsetMinutes).slice(0, 7) : null,
    report_sha256: reportHash(MONTHLY_REPORT_RULES_VERSION, facts),
    meaning: "Describes recorded learning in this month and map state changes with their evidence. Neither is mastery or improvement.",
    ...facts };
}
