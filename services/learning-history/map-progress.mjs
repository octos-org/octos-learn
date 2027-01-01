import { historyCourseKey } from "./event-contract.mjs";
import { queryTopic } from "./topic-query.mjs";
import { analysisCursor, automaticTopicIds } from "./automatic-topic-query.mjs";
import { topicCatalog, TOPIC_TAXONOMY } from "./topic-catalog.mjs";
import { latestWorksheets, worksheetHistory, worksheetTopicTotals } from "./worksheet-facts.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";

// Map states come only from recorded facts already associated with a topic:
// a course mapping, an active analysis result or a settled worksheet. Playback
// reaches "explored" and an attempt reaches "practising". An unassisted
// task or correct worksheet answer reaches "did-it". Nothing here is mastery.
export const MAP_RULES_VERSION = "map-states-v1";
export const MAP_STATE_RANK = { explored: 1, practising: 2, "did-it": 3 };
const ALL = 1_000_000;

function candidateTopics(store, owner, through, mappings, worksheets, analysisThrough) {
  // Most lessons in the catalog are ones this learner has not opened, and those have nothing to look up.
  const opened = new Set(store.db.prepare("SELECT DISTINCT course_key,course_digest FROM events WHERE owner=? AND seq<=? AND course_key IS NOT NULL")
    .all(owner, through).map(row => `${row.course_key} ${row.course_digest}`));
  const mapped = mappings.filter(map => map.status === "approved" && opened.has(`${historyCourseKey(map.course)} ${map.course.sha256}`)).flatMap(map => map.objectives.map(objective => objective.topic_id));
  const catalog = topicCatalog();
  const automatic = automaticTopicIds(store, owner, through, analysisThrough);
  const courses = new Set([...mapped.map(catalog.resolveId), ...automatic].filter(catalog.isEnabled));
  const ids = [...new Set([...courses, ...worksheets.keys()])].sort();
  return { ids, courses };
}

/** The learner's local calendar day of a fact; the client supplies its offset. */
export function localDay(occurredAt, utcOffsetMinutes) {
  return new Date(Date.parse(occurredAt) + utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** Facts for one topic, deduplicated by event id across both association paths. */
export function topicFacts(store, owner, topicId, through, mappings = TOPIC_MAPPINGS, analysisThrough) {
  const result = queryTopic(store, owner, topicId, { through, limit: ALL, analysis_through: analysisThrough }, mappings);
  const events = new Map();
  for (const { seq, event } of result.events) events.set(event.id, { ...event, seq });
  for (const { seq, event, associations } of result.automatic.events) {
    if (!events.has(event.id)) events.set(event.id, { ...event, seq, analysis_seq: Math.min(...associations.map(a => a.result_seq)) });
  }
  return [...events.values()].sort((a, b) => a.seq - b.seq);
}

export function lightsStar(event) {
  return (event.kind === "worksheet_settled" && event.data.correct > 0)
    || (event.kind === "task_attempt" && event.data.result === "succeeded" && event.data.hints_used === 0);
}

export function topicState(facts) {
  let state = null;
  for (const event of facts) {
    if (lightsStar(event)) return "did-it";
    if (event.kind === "beat_completed") state ??= "explored";
    if (event.kind === "task_attempt" || (event.kind === "worksheet_settled" && event.data.attempted)) state = "practising";
  }
  return state;
}

export function summarizeFacts(facts, utcOffsetMinutes = 0) {
  const learning = facts.filter(event => event.kind === "beat_completed" || event.kind === "task_attempt");
  const worksheets = facts.filter(event => event.kind === "worksheet_settled");
  const times = [...learning, ...worksheets].map(event => event.occurred_at).sort();
  const attempts = facts.filter(event => event.kind === "task_attempt");
  const successes = attempts.filter(event => event.data.result === "succeeded");
  return {
    played_beats: facts.filter(event => event.kind === "beat_completed").length,
    runs: new Set(learning.map(event => event.run_id)).size,
    task_attempts: attempts.length,
    unassisted_successes: successes.filter(event => event.data.hints_used === 0).length,
    assisted_successes: successes.filter(event => event.data.hints_used > 0).length,
    worksheets: worksheets.length,
    worksheet_attempts: worksheets.reduce((sum, event) => sum + event.data.attempted, 0),
    worksheet_correct: worksheets.reduce((sum, event) => sum + event.data.correct, 0),
    days: [...new Set(times.map(time => localDay(time, utcOffsetMinutes)))],
    first_at: times[0] ?? null,
    last_at: times.at(-1) ?? null,
  };
}

/** Star map topics the learner taught a saved lesson on; the map draws these with an outer ring. */
export function taughtTopics(store, owner, through) {
  const rows = store.db.prepare(`SELECT json_extract(body,'$.data.topic_id') AS topic_id, json_extract(body,'$.data.lesson_id') AS lesson_id, occurred_at
    FROM events WHERE owner=? AND seq<=? AND kind='lesson_taught' AND json_extract(body,'$.data.topic_id') IS NOT NULL ORDER BY occurred_at, seq`).all(owner, through);
  const catalog = topicCatalog(), byTopic = new Map();
  for (const row of rows) {
    const id = catalog.resolveId(row.topic_id);
    if (!catalog.isEnabled(id)) continue;
    const entry = byTopic.get(id) ?? { topic_id: id, lessons: new Set(), first_at: row.occurred_at, last_at: row.occurred_at };
    entry.lessons.add(row.lesson_id); entry.last_at = row.occurred_at;
    byTopic.set(id, entry);
  }
  return [...byTopic.values()].sort((a, b) => a.topic_id.localeCompare(b.topic_id)).map(entry => {
    const [topic] = catalog.read([entry.topic_id]);
    return { topic_id: entry.topic_id, name: topic.name, lessons: entry.lessons.size, first_at: entry.first_at, last_at: entry.last_at };
  });
}

/** The reports need each revision at its own time. Project each paper onto
 * its individual topics here so a correct answer never lights another star. */
export function learningSnapshot(store, owner, through, mappings = TOPIC_MAPPINGS, analysisThrough) {
  const upper = store.upperBound(owner);
  through = Math.min(through ?? upper, upper);
  store.checkSnapshot(owner, through);
  // Analysis has its own sequence, independent of the history cursor.
  analysisThrough = analysisCursor(store, owner, analysisThrough);
  const worksheets = worksheetHistory(store, owner, through), byTopic = new Map();
  const catalog = topicCatalog();
  for (const event of worksheets) {
    for (const [id, counts] of worksheetTopicTotals(event.data.topic_results)) {
      if (!byTopic.has(id)) byTopic.set(id, []);
      byTopic.get(id).push({ ...event, data: { worksheet_id: event.data.worksheet_id, teacher_id: event.data.teacher_id, ...counts } });
    }
  }
  const topics = [];
  const { ids, courses } = candidateTopics(store, owner, through, mappings, byTopic, analysisThrough);
  for (const topic_id of ids) {
    const [{ subject, domain, name }] = catalog.read([topic_id]);
    const course = courses.has(topic_id) ? topicFacts(store, owner, topic_id, through, mappings, analysisThrough)
      .filter(event => event.kind === "beat_completed" || event.kind === "task_attempt") : [];
    topics.push({ topic_id, subject, domain, name, course, papers: byTopic.get(topic_id) ?? [] });
  }
  return { through, analysis_through: analysisThrough, worksheets, topics };
}

/** Share one projection with suggestions and awards. Only the current revision
 * contributes to visible counts. Awards can replay the original crossings. */
export function* mapTopics(snapshot, utcOffsetMinutes = 0) {
  const latest = latestWorksheets(snapshot.worksheets);
  for (const { course, papers, ...topic } of snapshot.topics) {
    const facts = [...course, ...papers.filter(event => latest.get(event.data.worksheet_id).id === event.id)];
    const state = topicState(facts);
    if (state) yield { topic: { ...topic, state, evidence: summarizeFacts(facts, utcOffsetMinutes) }, course, papers };
  }
}

export function queryLearningMap(store, owner, { through, analysis_through, utcOffsetMinutes = 0 } = {}, mappings = TOPIC_MAPPINGS) {
  const snapshot = learningSnapshot(store, owner, through, mappings, analysis_through);
  const topics = Array.from(mapTopics(snapshot, utcOffsetMinutes), entry => entry.topic);
  return { rules_version: MAP_RULES_VERSION, taxonomy: { commit: TOPIC_TAXONOMY.commit, catalog_sha256: TOPIC_TAXONOMY.catalog_sha256 },
    through: snapshot.through, analysis_through: snapshot.analysis_through, utc_offset_minutes: utcOffsetMinutes,
    meaning: "explored = played associated teaching; practising = attempted a task or a question on a settled worksheet; did-it = met a task's program check without hints or answered a worksheet question correctly. taught = the learner saved a lesson they taught on the topic. None of these is mastery.",
    topics, taught: taughtTopics(store, owner, snapshot.through) };
}
