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
  return topicCatalog().resolveId(key?.taxonomy_topic_id ?? families.get(key?.family_id)?.taxonomy_topic_id);
}

/** Combine aliases once per revision, without changing the stored evidence. */
export function worksheetTopicTotals(results) {
  const catalog = topicCatalog();
  const totals = new Map();
  for (const [rawId, counts] of Object.entries(results)) {
    const id = catalog.resolveId(rawId);
    if (!catalog.isEnabled(id)) continue;
    const total = totals.get(id) ?? { attempted: 0, correct: 0 };
    total.attempted += counts.attempted;
    total.correct += counts.correct;
    totals.set(id, total);
  }
  return totals;
}

/** Only a marked answer is practice. Blank boxes still count in the paper's score denominator. */
export function worksheetCounts(results) {
  const topic_results = {}, family_outcomes = {};
  let attempted = 0;
  for (const row of results) {
    const { status } = row;
    if (status !== "correct" && status !== "incorrect") continue;
    attempted++;
    const family = answerKey(row)?.family_id;
    if (families.has(family) && !row.ambiguousFamily) {
      const outcome = family_outcomes[family] ??= { correct: 0, incorrect: 0 };
      outcome[status]++;
    }
    const id = taxonomyTopic(row);
    if (!topicCatalog().hasEnabled(id)) continue;
    const counts = topic_results[id] ??= { attempted: 0, correct: 0 };
    counts.attempted++;
    if (status === "correct") counts.correct++;
  }
  return { attempted, topic_results, family_outcomes };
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
  if (remaining < 0 || attempted > data.questions) return { attempted: Math.min(attempted, data.questions), topic_results: {}, family_outcomes: {} };
  return { ...worksheetCounts(results), attempted };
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
    if (new Set(tied.map(row => answerKey(row)?.family_id)).size > 1) {
      for (const row of tied) row.ambiguousFamily = true;
    }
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
  const events = store.db.prepare(`SELECT e.seq,e.body,w.created_at,w.rowid AS paper_row
    FROM events e LEFT JOIN worksheets w ON w.owner=e.owner AND w.worksheet_id=substr(e.run_id,length('worksheet:')+1)
    WHERE e.owner=? AND e.seq<=? AND e.kind='worksheet_settled' ORDER BY e.seq`).all(owner, through);
  const rows = new Map(), history = [];
  for (const { seq, body, created_at, paper_row } of events) {
    let event;
    try { event = validateHistoryEvent(JSON.parse(body)); }
    catch (error) {
      if (error instanceof SyntaxError || error instanceof HistoryValidationError) continue;
      throw error;
    }
    if (event.kind !== "worksheet_settled") continue;
    const { data } = event;
    const legacyFamilies = !data.family_outcomes;
    if (!data.topic_results || legacyFamilies) {
      if (!rows.has(data.worksheet_id)) rows.set(data.worksheet_id, legacy.all(owner, data.worksheet_id));
      const facts = historicalCounts(rows.get(data.worksheet_id), event);
      if (!data.topic_results) {
        data.topic_results = facts.topic_results;
        data.attempted = facts.attempted;
      }
      data.family_outcomes ??= facts.family_outcomes;
    }
    data.attempted ??= data.questions;
    history.push({ seq, created_at, paper_row, legacyFamilies, ...event });
  }
  return history;
}

/** At the last settlement in this snapshot, some sources may still have
 * ungraded siblings. Their grades affect the book without a completion. */
export function pendingMistakes(store, owner, last) {
  if (!last) return [];
  // Legacy papers have no frozen pending grades. A wrong-to-wrong edit
  // changes updated_at but neither the miss nor its position in the book.
  // Use the first grade to exclude newly answered siblings. For an already
  // edited legacy answer the paper date is the only stable fallback.
  const rows = last.legacyFamilies
    ? store.db.prepare(`SELECT w.worksheet_id,w.created_at,w.rowid AS paper_row,k.key_json,
          CASE WHEN r.corrected_misread=1 AND r.updated_at>? THEN 'incorrect' ELSE r.status END AS status
        FROM worksheets w JOIN worksheet_results r USING(owner,worksheet_id)
        JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
        WHERE w.owner=? AND w.created_at<=? AND r.status IN ('incorrect','correct')
          AND COALESCE(r.first_graded_at,CASE WHEN r.source='learner' THEN w.created_at ELSE r.updated_at END)<=?
          AND NOT EXISTS(SELECT 1 FROM events e WHERE e.owner=w.owner AND e.run_id='worksheet:' || w.worksheet_id
            AND e.kind='worksheet_settled' AND e.seq<=?)
          AND NOT EXISTS(SELECT 1 FROM deleted_runs d WHERE d.owner=w.owner AND d.run_id='worksheet:' || w.worksheet_id)
        ORDER BY w.created_at,w.rowid,r.item_id`)
      .all(last.occurred_at, owner, last.occurred_at, last.occurred_at, last.seq)
    : store.db.prepare(`SELECT w.worksheet_id,w.created_at,w.rowid AS paper_row,p.family_id,p.status
        FROM worksheet_pending_misses p JOIN worksheets w USING(owner,worksheet_id)
        WHERE p.owner=? AND p.seq=? ORDER BY w.created_at,w.rowid`).all(owner, last.seq);
  const sources = new Map();
  for (const row of rows) {
    const family = row.family_id ?? answerKey(row)?.family_id;
    if (!families.has(family)) continue;
    const { worksheet_id, created_at, paper_row } = row;
    if (!sources.has(worksheet_id)) sources.set(worksheet_id, {
      created_at, paper_row, run_id: `worksheet:${worksheet_id}`, data: { worksheet_id, family_outcomes: {} },
    });
    const outcome = sources.get(worksheet_id).data.family_outcomes[family] ??= { correct: 0, incorrect: 0 };
    outcome[row.status]++;
  }
  return [...sources.values()];
}

/** Select a whole revision before grouping questions by topic. */
export function latestWorksheets(events, until) {
  const byId = new Map();
  for (const event of events) {
    if (!until || event.occurred_at < until) byId.set(event.data.worksheet_id, event);
  }
  return byId;
}
