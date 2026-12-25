import { HistoryValidationError, validateHistoryEvent } from "./event-contract.mjs";
import { topicCatalog } from "./topic-catalog.mjs";
import { WORKSHEET_TOPICS } from "./worksheet-request.mjs";
import { QUESTIONS } from "./worksheet-bank/index.mjs";
import { WARM_UPS } from "./worksheet-bank/warm-ups.mjs";

const families = new Map([...QUESTIONS, ...WARM_UPS].map(family => [family.family_id, family]));

function answerKey(row) {
  try { return JSON.parse(row.key_json); } catch { return null; }
}

function taxonomyTopic(row) {
  const key = answerKey(row);
  return key?.taxonomy_topic_id ?? families.get(key?.family_id)?.taxonomy_topic_id;
}

/** Only a marked answer is practice. Blank boxes still count in the paper's score denominator. */
export function worksheetCounts(results) {
  const topic_results = {};
  let attempted = 0;
  for (const row of results) {
    const { status } = row;
    if (status !== "correct" && status !== "incorrect") continue;
    attempted++;
    const id = taxonomyTopic(row);
    if (!topicCatalog().has(id)) continue;
    const counts = topic_results[id] ??= { attempted: 0, correct: 0 };
    counts.attempted++;
    if (status === "correct") counts.correct++;
  }
  return { attempted, topic_results };
}

// Before snapshots were embedded, a misread was the only change possible after
// settlement (incorrect -> correct). Undo later corrections in reverse order,
// using the immutable score even when two updates share a millisecond.
function historicalCounts(rows, { data, occurred_at }) {
  // A later update cannot turn a blank into an answer. Revert a later
  // success even if other rows are missing or predate corrected_misread.
  const results = rows.map(row => ({ ...row,
    status: row.status === "correct" && row.updated_at > occurred_at ? "incorrect" : row.status }));

  // The old topic_correct keys are worksheet categories, not taxonomy
  // IDs. Missing categories in a recorded breakdown had zero correct.
  const groups = new Map();
  for (const row of results) {
    if (row.status !== "correct") continue;
    const key = answerKey(row);
    const topic = key?.topic ?? families.get(key?.family_id)?.topic;
    const group = data.topic_correct && WORKSHEET_TOPICS.includes(topic) ? topic : null;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(row);
  }
  let remaining = data.correct;
  for (const [topic, group] of groups) {
    if (topic === null) continue;
    remaining -= restrictCorrect(group, data.topic_correct[topic] ?? 0);
  }
  // Sheets with no breakdown, warm-ups and missing keys share the balance.
  remaining -= restrictCorrect(groups.get(null) ?? [], remaining);
  const incorrect = results.filter(row => row.status === "incorrect").length;
  const attempted = Math.max(data.attempted ?? 0, data.correct + incorrect);
  if (remaining < 0 || attempted > data.questions) return { attempted: Math.min(attempted, data.questions), topic_results: {} };
  return { attempted, topic_results: worksheetCounts(results).topic_results };
}

// Later corrections were already undone by timestamp. Among simultaneous
// corrections within one category, an exact item is immaterial if all refer
// to the same star. Otherwise keep the score but do not guess a star.
function restrictCorrect(rows, limit) {
  const excess = rows.length - limit;
  if (excess <= 0) return rows.length;
  const corrections = rows.filter(row => row.corrected_misread);
  const boundary = corrections[excess - 1]?.updated_at;
  if (boundary && boundary === corrections[excess]?.updated_at) {
    const tied = corrections.filter(row => row.updated_at === boundary);
    if (new Set(tied.map(taxonomyTopic)).size > 1) {
      for (const row of tied) row.key_json = null;
    }
  }
  const undo = corrections.slice(0, excess);
  for (const row of undo) row.status = "incorrect";
  return rows.length - undo.length;
}

/** Read once per owner/snapshot. Keep sequence order for selecting a revision,
 * and retain the original event id and timestamp for report evidence. */
export function worksheetHistory(store, owner, through) {
  const legacy = store.db.prepare(`SELECT r.status,r.updated_at,r.corrected_misread,k.key_json FROM worksheet_results r
    JOIN worksheets w USING(owner,worksheet_id) LEFT JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
    WHERE r.owner=? AND r.worksheet_id=? ORDER BY r.updated_at DESC`);
  const events = store.db.prepare("SELECT seq,body FROM events WHERE owner=? AND seq<=? AND kind='worksheet_settled' ORDER BY seq").all(owner, through);
  const rows = new Map(), history = [];
  for (const { seq, body } of events) {
    let event;
    try { event = validateHistoryEvent(JSON.parse(body)); }
    catch (error) {
      if (error instanceof SyntaxError || error instanceof HistoryValidationError) continue;
      throw error;
    }
    if (event.kind !== "worksheet_settled") continue;
    const { data } = event;
    if (!data.topic_results) {
      if (!rows.has(data.worksheet_id)) rows.set(data.worksheet_id, legacy.all(owner, data.worksheet_id));
      Object.assign(data, historicalCounts(rows.get(data.worksheet_id), event));
    }
    data.attempted ??= data.questions;
    history.push({ seq, ...event });
  }
  return history;
}

/** Select a whole revision before grouping questions by topic. */
export function latestWorksheets(events, until) {
  const byId = new Map();
  for (const event of events) {
    if (!until || event.occurred_at < until) byId.set(event.data.worksheet_id, event);
  }
  return byId;
}
