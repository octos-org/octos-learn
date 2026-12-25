import { HistoryValidationError, validateHistoryEvent } from "./event-contract.mjs";
import { topicCatalog } from "./topic-catalog.mjs";
import { QUESTIONS } from "./worksheet-bank/index.mjs";
import { WARM_UPS } from "./worksheet-bank/warm-ups.mjs";

const familyTopics = new Map([...QUESTIONS, ...WARM_UPS].map(family => [family.family_id, family.taxonomy_topic_id]));

/** Only a marked answer is practice. Blank boxes still count in the paper's score denominator. */
export function worksheetCounts(results) {
  const topic_results = {};
  let attempted = 0;
  for (const { status, key_json } of results) {
    if (status !== "correct" && status !== "incorrect") continue;
    attempted++;
    let key;
    try { key = JSON.parse(key_json); } catch { continue; }
    const id = key?.taxonomy_topic_id ?? familyTopics.get(key?.family_id);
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

  let excess = results.filter(row => row.status === "correct").length - data.correct;
  for (const row of results) {
    if (excess <= 0) break;
    if (row.corrected_misread && row.status === "correct") {
      row.status = "incorrect";
      excess--;
    }
  }
  const counts = worksheetCounts(results);
  // Missing keys or rows must never manufacture a topic or lose a known score.
  if (excess > 0 || counts.attempted > data.questions) return { attempted: data.correct, topic_results: {} };
  counts.attempted = Math.max(counts.attempted, data.correct);
  return counts;
}

/** Read once per owner/snapshot. Keep sequence order for selecting a revision,
 * and retain the original event id and timestamp for report evidence. */
export function worksheetHistory(store, owner, through) {
  const legacy = store.db.prepare(`SELECT r.status,r.updated_at,r.corrected_misread,k.key_json FROM worksheet_results r
    JOIN worksheets w USING(owner,worksheet_id) LEFT JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
    WHERE r.owner=? AND r.worksheet_id=? ORDER BY r.updated_at DESC,r.item_id DESC`);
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
