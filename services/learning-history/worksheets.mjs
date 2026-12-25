import { createHash, randomUUID } from "node:crypto";
import { canonicalHistoryJson, HistoryValidationError, validateHistoryEvent } from "./event-contract.mjs";
import { recentCutoff } from "./worksheet-bank/questions.mjs";
import { reviewFamily } from "./worksheet-bank/review.mjs";
import { worksheetCounts } from "./worksheet-facts.mjs";
import { checkNumericAnswer } from "./numeric-answer.mjs";
import { answerKeys, composeSheet, publicWorksheet } from "./worksheet-packs.mjs";
import { WORKSHEET_HIGH_SCORE, WORKSHEET_STYLES, WORKSHEET_TOPICS, isFloor, isMode, scoreOf } from "./worksheet-request.mjs";

/** The request does not fit what is already stored: a second submission, or one identifier used for two contents. */
export class WorksheetConflict extends Error {}
export class EmptyReview extends WorksheetConflict {
  constructor() { super("No open mistakes to review"); }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const LANGUAGES = ["zh-CN", "en-US"];
const REGIONS = ["answer", "scratch"];
const CONFIDENCES = ["high", "medium", "low"];
/** Use the first accepted solution, keeping the blanks of that solution together. */
function expectedAnswer(key, item) {
  if (key.kind === "choice") return item?.choices?.find(choice => choice.choice_id === key.choice_id)?.text;
  const values = key.accepted?.[0];
  if (!values?.length) return undefined;
  if (values.length === 1) return String(values[0]);
  const labels = key.blanks ?? item?.blanks;
  return labels?.length === values.length
    ? values.map((value, index) => `${labels[index]}：${value}`).join("，")
    : values.join("、");
}

/** An answer still to be settled; any other status is final but for a misreading put right. */
const OPEN = ["pending", "unclear", "service_error"];
const MAX_STROKES = 4000;
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]{1,200000}$/;
const COLOR = /^(none|#[0-9a-fA-F]{3,8}|rgba?\([0-9., %]{1,60}\))$/;

const invalid = message => { throw new HistoryValidationError(message); };
const plain = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);
function fields(value, allowed, message) {
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid(message);
  return value;
}
const id = (value, message) => typeof value === "string" && ID.test(value) ? value : invalid(message);
const digest = value => createHash("sha256").update(canonicalHistoryJson(value)).digest("hex");

export function createWorksheetSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS worksheets(
      owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, session_id TEXT NOT NULL,
      pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
      public_json TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(owner,worksheet_id), UNIQUE(owner,session_id)
    );
    CREATE TABLE IF NOT EXISTS worksheet_answer_keys(
      owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, item_id TEXT NOT NULL,
      key_json TEXT NOT NULL, PRIMARY KEY(owner,worksheet_id,item_id)
    );
    CREATE TABLE IF NOT EXISTS worksheet_submissions(
      owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, submission_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, choices_json TEXT NOT NULL, ink_json TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      PRIMARY KEY(owner,worksheet_id), UNIQUE(owner,submission_id)
    );
    CREATE TABLE IF NOT EXISTS worksheet_results(
      owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, item_id TEXT NOT NULL,
      status TEXT NOT NULL, source TEXT, recognized_text TEXT, confidence TEXT,
      lesson_turn_id TEXT, updated_at TEXT NOT NULL,
      PRIMARY KEY(owner,worksheet_id,item_id)
    );
    CREATE INDEX IF NOT EXISTS worksheet_paper_order ON worksheets(owner,created_at);
    CREATE INDEX IF NOT EXISTS worksheet_pending ON worksheet_results(owner,worksheet_id)
      WHERE status IN ('pending','unclear','service_error');
    CREATE TABLE IF NOT EXISTS worksheet_pending_misses(
      owner TEXT NOT NULL, seq INTEGER NOT NULL REFERENCES events(seq) ON DELETE CASCADE,
      worksheet_id TEXT NOT NULL, family_id TEXT NOT NULL,
      PRIMARY KEY(owner,seq,worksheet_id,family_id),
      FOREIGN KEY(owner,worksheet_id) REFERENCES worksheets(owner,worksheet_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS pending_misses_event ON worksheet_pending_misses(seq);
    CREATE INDEX IF NOT EXISTS pending_misses_source ON worksheet_pending_misses(owner,worksheet_id);
  `);
  // Added after the first version of these tables.
  const add = (table, column, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(({ name }) => name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };
  // Existing snapshots recorded misses only. A family with any miss still
  // counts as incorrect even when another item on that paper was correct.
  add("worksheet_pending_misses", "status", "TEXT NOT NULL DEFAULT 'incorrect'");
  add("worksheets", "request_json", "TEXT");
  add("worksheet_results", "first_graded_at", "TEXT");
  add("worksheet_results", "revision", "INTEGER NOT NULL DEFAULT 0");
  add("worksheet_results", "recognized_texts", "TEXT");
  add("worksheet_results", "corrected_misread", "INTEGER NOT NULL DEFAULT 0");
  // A key first named its one answer in `completion`; a question can have several, and several parts, since.
  db.exec(`UPDATE worksheet_answer_keys SET key_json=json_remove(json_set(key_json,'$.accepted',json_array(json_array(json_extract(key_json,'$.completion.answer')))),'$.completion')
    WHERE CASE WHEN json_valid(key_json) THEN json_type(key_json,'$.completion.answer')='text' AND json_type(key_json,'$.accepted') IS NULL END`);
}

/** Called inside the caller's transaction when a board is deleted. */
export function deleteSessionWorksheets(db, owner, sessionId) {
  const sheets = db.prepare("SELECT worksheet_id,created_at FROM worksheets WHERE owner=? AND session_id=?").all(owner, sessionId);
  for (const { worksheet_id } of sheets) {
    for (const table of ["worksheet_results", "worksheet_submissions", "worksheet_answer_keys", "worksheets"]) {
      db.prepare(`DELETE FROM ${table} WHERE owner=? AND worksheet_id=?`).run(owner, worksheet_id);
    }
  }
  return sheets.map(sheet => ({ run_id: runOf(sheet.worksheet_id), first_at: sheet.created_at }));
}

/** The learning record's run of a worksheet: one for each. */
const runOf = worksheetId => `worksheet:${worksheetId}`;
const SETTLED = ["correct", "incorrect", "unanswered"];

/** History and the tower must score the same complete paper. Each result can cover only one public question. */
function settledScore(items, results) {
  if (!Array.isArray(items) || !items.length || items.length !== results.length) return null;
  const remaining = new Map(results.map(result => [result.item_id, result]));
  let correct = 0;
  for (const item of items) {
    const id = item?.item_id;
    if (typeof id !== "string" || !id.trim()) return null;
    const answer = remaining.get(id);
    if (!SETTLED.includes(answer?.status)) return null;
    remaining.delete(id);
    if (answer.status === "correct") correct++;
  }
  return { correct, questions: items.length, percent: scoreOf(correct, items.length) };
}

// A legacy request or key may be missing. A known score still counts.
function optionalObject(json) {
  try { const value = JSON.parse(json); return plain(value) ? value : {}; }
  catch { return {}; }
}

// Grade each family once per paper. A corrected reading replaces its own
// result without changing the paper's position, even for simultaneous papers.
function mistakeLedger(db, owner) {
  const rows = db.prepare(`SELECT w.worksheet_id,w.session_id,r.item_id,r.status,r.updated_at,k.key_json
    FROM worksheets w JOIN worksheet_submissions s USING(owner,worksheet_id)
    JOIN worksheet_results r USING(owner,worksheet_id) JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
    WHERE w.owner=? AND r.status IN ('incorrect','correct')
      AND NOT EXISTS(SELECT 1 FROM deleted_runs d WHERE d.owner=w.owner AND d.run_id='worksheet:' || w.worksheet_id)
    ORDER BY w.created_at,w.rowid,r.item_id`).iterate(owner);
  const families = new Map(), paper = new Map();
  const apply = () => {
    for (const [family_id, { family, misses, sample }] of paper) {
      const prior = families.get(family_id);
      if (!misses) {
        if (prior) prior.cleared = true;
        continue;
      }
      const { key, row } = sample;
      // Keep the book newest first by paper, independent of correction time.
      families.delete(family_id);
      families.set(family_id, {
        family_id, topic: family.topic, taxonomy_topic_id: key.taxonomy_topic_id ?? family.taxonomy_topic_id,
        level: key.level ?? family.level, section_id: key.section_id ?? "main", missed_count: (prior?.missed_count ?? 0) + misses,
        last_missed_at: row.updated_at, last_missed_worksheet_id: row.worksheet_id, last_missed_item_id: row.item_id,
        last_missed_instance_id: key.instance_id, session_id: row.session_id,
      });
    }
    paper.clear();
  };
  let current;
  for (const row of rows) {
    if (current !== row.worksheet_id) { apply(); current = row.worksheet_id; }
    const key = optionalObject(row.key_json), family = reviewFamily(key.family_id);
    if (!family) continue;
    const outcome = paper.get(family.family_id) ?? { family, misses: 0 };
    if (row.status === "incorrect") {
      outcome.misses++;
      outcome.sample = { key, row };
    }
    paper.set(family.family_id, outcome);
  }
  apply();
  const open = [...families.values()].filter(entry => !entry.cleared).reverse();
  return { open, cleared_count: families.size - open.length };
}

function settlementFacts(db, owner, { worksheet_id, request_json, created_at }) {
  const results = db.prepare(`SELECT r.item_id,r.status,r.corrected_misread,r.updated_at,k.key_json FROM worksheet_results r
    LEFT JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
    WHERE r.owner=? AND r.worksheet_id=?`).all(owner, worksheet_id);
  const request = optionalObject(request_json);
  // Freeze the linked turn at drill creation, but allow playback to sync until grading.
  const { source_worksheet_id, source_lesson_turn_id } = request;
  const explained = typeof source_worksheet_id === "string" && typeof source_lesson_turn_id === "string"
    && Boolean(db.prepare(`SELECT 1 FROM worksheets w JOIN events turn USING(owner,session_id)
      JOIN events e USING(owner,session_id,run_id)
      WHERE w.owner=? AND w.worksheet_id=? AND turn.question_id=?
      AND (e.question_id IS NULL OR e.question_id=turn.question_id)
      AND (e.kind='beat_completed' OR (e.kind='narration_ended' AND json_extract(e.body,'$.data.reason')='ended'))
      AND json_extract(e.body,'$.occurred_at') < ? LIMIT 1`).get(owner, source_worksheet_id, source_lesson_turn_id, created_at));
  return { results, request, explained };
}

function settledEvent({ worksheet_id, session_id, public_json }, { results, request, explained }, teacher) {
  const { mode = "regular", tower_floor, items } = JSON.parse(public_json);
  const score = settledScore(items, results);
  if (!score) return null;
  const details = { learner_corrections: 0, ...worksheetCounts(results) };
  const occurred_at = results.map(answer => answer.updated_at).sort().at(-1);
  if (WORKSHEET_STYLES.includes(request.style)) details.style = request.style;
  if (mode === "drill") details.source_explained = explained;
  const topics = {}, warmUps = [];
  let knownTopics = false, knownSections = true;
  for (const { status, corrected_misread, key_json } of results) {
    const { topic, section_id } = optionalObject(key_json);
    if (corrected_misread === 1) details.learner_corrections++;
    if (WORKSHEET_TOPICS.includes(topic)) {
      knownTopics = true;
      if (status === "correct") topics[topic] = (topics[topic] ?? 0) + 1;
    }
    if (section_id === "warm_up") warmUps.push(status);
    else if (section_id !== "main") knownSections = false;
  }
  if (knownTopics) details.topic_correct = topics;
  if (knownSections) details.warm_up_perfect = warmUps.length > 0 && warmUps.every(status => status === "correct");
  return validateHistoryEvent({
    version: 1, id: `${runOf(worksheet_id)}:${score.percent}`, kind: "worksheet_settled", occurred_at, device_id: "worksheets", session_id, run_id: runOf(worksheet_id),
    data: { worksheet_id, mode, ...score, ...details, ...(tower_floor === undefined ? {} : { tower_floor }), ...(teacher ? { teacher_id: teacher } : {}) },
  });
}

// A submitted paper can already open or clear families before its last reading is
// resolved. Freeze those sources alongside the settlement, without creating
// a completion for an unfinished paper or leaking a later grade into a cursor.
function appendSettlement(store, owner, event) {
  const { status, seq } = store.appendOne(owner, event);
  if (status !== "accepted") return;
  const pending = store.db.prepare(`WITH unfinished AS (
      SELECT DISTINCT owner,worksheet_id FROM worksheet_results WHERE owner=? AND status IN ('pending','unclear','service_error')
    )
    SELECT r.worksheet_id,r.status,k.key_json FROM unfinished JOIN worksheet_results r USING(owner,worksheet_id)
    JOIN worksheet_answer_keys k USING(owner,worksheet_id,item_id)
    WHERE r.status IN ('incorrect','correct')
      AND NOT EXISTS(SELECT 1 FROM deleted_runs d WHERE d.owner=r.owner AND d.run_id='worksheet:' || r.worksheet_id)`);
  const insert = store.db.prepare(`INSERT INTO worksheet_pending_misses(owner,seq,worksheet_id,family_id,status) VALUES(?,?,?,?,?)
    ON CONFLICT(owner,seq,worksheet_id,family_id) DO UPDATE SET status='incorrect' WHERE excluded.status='incorrect'`);
  for (const row of pending.all(owner)) {
    const family = reviewFamily(optionalObject(row.key_json).family_id);
    if (family) insert.run(owner, seq, row.worksheet_id, family.family_id, row.status);
  }
}

/**
 * Records that every question of a worksheet is settled. Called inside the caller's transaction after any change; the
 * same score is recorded once, and a better one after a correction beside it.
 */
function recordSettled(store, owner, worksheetId) {
  const sheet = store.db.prepare("SELECT worksheet_id,session_id,public_json,request_json,created_at FROM worksheets WHERE owner=? AND worksheet_id=?").get(owner, worksheetId);
  const event = settledEvent(sheet, settlementFacts(store.db, owner, sheet), store.teacherChoice(owner)?.teacher_id);
  if (!event || store.db.prepare("SELECT 1 FROM receipts WHERE owner=? AND event_id=?").get(owner, event.id)) return;
  appendSettlement(store, owner, event);
}
/**
 * Worksheets marked before they were recorded count as well. Called once when the store opens. A damaged one is left
 * out, whatever is wrong with it: it must not keep the others, or the service, from starting. Trouble with the database
 * itself is no such thing and does. Who marked these was not kept, so no teacher is named.
 */
export function recordEarlierWorksheets(store) {
  const rows = store.db.prepare(`SELECT s.owner, w.worksheet_id, w.session_id, w.public_json, w.request_json, w.created_at FROM worksheet_submissions s JOIN worksheets w ON w.owner=s.owner AND w.worksheet_id=s.worksheet_id
    WHERE NOT EXISTS(SELECT 1 FROM receipts r WHERE r.owner=s.owner AND r.run_id='worksheet:' || s.worksheet_id) ORDER BY w.created_at,w.rowid`).all();
  if (!rows.length) return;
  store.db.exec("BEGIN IMMEDIATE");
  try {
    for (const { owner, ...sheet } of rows) {
      const facts = settlementFacts(store.db, owner, sheet);
      let event = null;
      try { event = settledEvent(sheet, facts); } catch { /* Damaged: left out. */ }
      if (event) appendSettlement(store, owner, event);
    }
    store.db.exec("COMMIT");
  }
  catch (error) { store.db.exec("ROLLBACK"); throw error; }
}

/** The learner's ink as it was at submission: strokes of known boxes only, as plain path data (no markup is stored). */
function checkInk(ink, items) {
  fields(ink, ["format", "version", "strokes"], "Invalid worksheet ink");
  if (ink.format !== "octos.worksheet-ink" || ink.version !== 1 || !Array.isArray(ink.strokes) || ink.strokes.length > MAX_STROKES) invalid("Invalid worksheet ink");
  /** Whether the question has this box: one with choices has no box for an answer, and on older sheets none at all. */
  const boxes = new Set(items.flatMap(item => REGIONS.filter(region => item[`${region}_bbox`]).map(region => `${item.item_id} ${region}`)));
  const seen = new Set();
  for (const stroke of ink.strokes) {
    fields(stroke, ["stroke_id", "item_id", "region", "paths"], "Invalid worksheet stroke");
    if (seen.has(id(stroke.stroke_id, "Invalid worksheet stroke"))) invalid("Duplicate worksheet stroke");
    seen.add(stroke.stroke_id);
    if (typeof stroke.item_id !== "string" || !REGIONS.includes(stroke.region) || !boxes.has(`${stroke.item_id} ${stroke.region}`)) invalid("A worksheet stroke must belong to one box");
    if (!Array.isArray(stroke.paths) || !stroke.paths.length || stroke.paths.length > 64) invalid("Invalid worksheet stroke");
    for (const path of stroke.paths) {
      fields(path, ["d", "fill", "stroke", "stroke_width"], "Invalid worksheet stroke path");
      if (typeof path.d !== "string" || !PATH_DATA.test(path.d) || ![path.fill, path.stroke].every(color => typeof color === "string" && COLOR.test(color))
        || typeof path.stroke_width !== "number" || !(path.stroke_width >= 0 && path.stroke_width <= 200)) invalid("Invalid worksheet stroke path");
    }
  }
  return ink;
}

/** An answer as it is judged: without the unit its question asks in ("14 米", "第 3 天"). */
function bare(text, unit) {
  if (!unit) return text;
  const units = Array.isArray(unit) ? unit : unit === "分钟" ? ["分钟", "分"] : [unit];
  const ending = units.find(candidate => text.endsWith(candidate));
  return (ending ? text.slice(0, -ending.length) : text).replace(/^第/u, "").trim();
}
/** The number, or the numbers of a row, checked the way lessons do. Null when one of them is not a readable number. */
function judge(key, texts) {
  const checks = key.accepted.map(answers => answers.map((answer, index) => checkNumericAnswer({ kind: "numeric_answer", answer }, bare(texts[index] ?? "", key.units?.[index] ?? key.unit))));
  if (checks.some(row => row.some(check => !check.readable))) return null;
  return checks.some(row => row.every(check => check.succeeded)) ? "correct" : "incorrect";
}

export class WorksheetStore {
  constructor(store, { random = Math.random } = {}) { this.store = store; this.db = store.db; this.random = random; }

  transaction(work) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = work(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  /** This learner's questions so far, newest first: what was asked, and how it went. */
  history(owner, since = null) {
    return this.db.prepare(`SELECT json_extract(k.key_json,'$.family_id') AS family_id, json_extract(k.key_json,'$.instance_id') AS instance_id, w.created_at, r.status
      FROM worksheet_answer_keys k JOIN worksheets w ON w.owner=k.owner AND w.worksheet_id=k.worksheet_id
      LEFT JOIN worksheet_results r ON r.owner=k.owner AND r.worksheet_id=k.worksheet_id AND r.item_id=k.item_id
      WHERE k.owner=? AND (? IS NULL OR w.created_at>?)
        AND NOT EXISTS(SELECT 1 FROM deleted_runs d WHERE d.owner=w.owner AND d.run_id='worksheet:' || w.worksheet_id)
        AND CASE WHEN json_valid(k.key_json) THEN json_extract(k.key_json,'$.family_id') IS NOT NULL END
      ORDER BY w.created_at DESC, w.rowid DESC LIMIT ?`).all(owner, since, since, since ? -1 : 5000);
  }

  mistakes(owner) {
    const { open, cleared_count } = mistakeLedger(this.db, owner);
    const lookup = this.db.prepare("SELECT public_json FROM worksheets WHERE owner=? AND worksheet_id=?");
    const sheets = new Map();
    return { open_count: open.length, cleared_count, open: open.map(({ last_missed_instance_id: _private, ...entry }) => {
      const id = entry.last_missed_worksheet_id;
      if (!sheets.has(id)) sheets.set(id, optionalObject(lookup.get(owner, id)?.public_json).items);
      const items = sheets.get(id);
      const sample = Array.isArray(items) && items.find(item => item?.item_id === entry.last_missed_item_id);
      return { ...entry, sample_prompt: sample?.prompt ?? "" };
    }) };
  }

  /** The highest floor of the tower this learner has cleared, 0 before the first. */
  towerCleared(owner) {
    const papers = this.db.prepare(`SELECT json_extract(w.request_json,'$.tower_floor') AS floor, w.public_json,
        json_group_array(json_object('item_id',r.item_id,'status',r.status)) AS results
      FROM worksheets w JOIN worksheet_results r ON r.owner=w.owner AND r.worksheet_id=w.worksheet_id
      WHERE w.owner=? AND CASE WHEN json_valid(w.request_json) THEN json_extract(w.request_json,'$.mode')='tower' END
        AND json_valid(w.public_json) GROUP BY w.worksheet_id ORDER BY floor DESC`).iterate(owner);
    for (const { floor, public_json, results } of papers) {
      const score = settledScore(JSON.parse(public_json)?.items, JSON.parse(results));
      if (isFloor(floor) && score && score.percent >= WORKSHEET_HIGH_SCORE) return floor;
    }
    return 0;
  }

  /** What is stored of the question practice is asked for: one of this account's, and marked. `wrong`: practice may be started on it. */
  focus(owner, { source_worksheet_id, source_item_id }) {
    const row = this.db.prepare(`SELECT k.key_json, r.status, r.lesson_turn_id FROM worksheet_answer_keys k JOIN worksheet_results r ON r.owner=k.owner AND r.worksheet_id=k.worksheet_id AND r.item_id=k.item_id
      WHERE k.owner=? AND k.worksheet_id=? AND k.item_id=?`).get(owner, id(source_worksheet_id, "Invalid worksheet"), id(source_item_id, "Unknown worksheet item"));
    if (!row || OPEN.includes(row.status)) invalid("There is no marked question to practise");
    return { ...JSON.parse(row.key_json), lesson_turn_id: row.lesson_turn_id, wrong: row.status === "incorrect" || row.status === "unanswered" };
  }

  /** The board's worksheet, created once: asking again returns the same one. */
  create(owner, body) {
    fields(body, ["session_id", "pack_id", "language", "question_count", "style", "topic", "diagrams", "warmup_count", "mode", "source_worksheet_id", "source_item_id", "tower_floor"], "Invalid worksheet request");
    const { session_id: _session, ...request } = body;
    const sessionId = id(body.session_id, "Invalid worksheet board");
    if (!LANGUAGES.includes(body.language)) invalid("Invalid worksheet language");
    if (body.mode !== undefined && !isMode(body.mode)) invalid("Unknown kind of worksheet");
    return this.transaction(() => {
      if (this.db.prepare("SELECT 1 FROM deleted_sessions WHERE owner=? AND session_id=?").get(owner, sessionId)) throw new WorksheetConflict("This board was deleted");
      const worksheetId = randomUUID(), createdAt = this.store.now(), focus = body.mode === "drill" ? this.focus(owner, body) : undefined;
      const open = body.mode === "review" ? mistakeLedger(this.db, owner).open : undefined;
      const now = Date.parse(createdAt);
      // A review needs every instance from this week, even for a long history.
      const history = this.history(owner, open ? new Date(recentCutoff(now)).toISOString() : null);
      const sheet = composeSheet(request, { open, profile: this.store.learnerProfile(owner), history, now, random: this.random, focus }) ?? invalid("Unknown worksheet");
      const existing = this.forSession(owner, sessionId);
      // Also practice on a question that was put right since.
      if (existing.worksheet) {
        if (existing.worksheet.mode === "review" && body.diagrams !== true && existing.worksheet.items.some(item => item.diagram)) throw new EmptyReview();
        return existing;
      }
      if (body.mode === "review" && !sheet.questions.length) throw new EmptyReview();
      if (focus && !focus.wrong) invalid("There is nothing to practise on a question that was right");
      if (body.mode === "tower" && body.tower_floor > this.towerCleared(owner) + 1) invalid("This floor is not open yet");
      const worksheet = publicWorksheet(sheet, { worksheetId, sessionId, createdAt });
      this.db.prepare("INSERT INTO worksheets(owner,worksheet_id,session_id,pack_id,pack_version,public_json,created_at,request_json) VALUES(?,?,?,?,?,?,?,?)")
        .run(owner, worksheetId, sessionId, sheet.pack_id, sheet.pack_version, JSON.stringify(worksheet), createdAt, JSON.stringify({ ...request, source_lesson_turn_id: focus?.lesson_turn_id, profile_revision: this.store.learnerProfileRevision(owner) }));
      for (const { item_id, key } of answerKeys(sheet)) {
        this.db.prepare("INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES(?,?,?,?)").run(owner, worksheetId, item_id, JSON.stringify(key));
      }
      return { worksheet, submission: null };
    });
  }

  forSession(owner, sessionId) {
    const row = this.db.prepare("SELECT worksheet_id FROM worksheets WHERE owner=? AND session_id=?").get(owner, id(sessionId, "Invalid worksheet board"));
    return row ? this.read(owner, row.worksheet_id) : { worksheet: null, submission: null };
  }

  /** The boards that hold a worksheet, newest first, for a device that has not seen them. */
  boards(owner) {
    return { boards: this.db.prepare("SELECT session_id,public_json,created_at FROM worksheets WHERE owner=? ORDER BY created_at DESC, rowid DESC LIMIT 200").all(owner)
      .map(row => ({ session_id: row.session_id, title: JSON.parse(row.public_json).title, created_at: row.created_at })) };
  }

  read(owner, worksheetId) {
    const row = this.db.prepare("SELECT public_json FROM worksheets WHERE owner=? AND worksheet_id=?").get(owner, worksheetId);
    if (!row) return { worksheet: null, submission: null };
    const worksheet = JSON.parse(row.public_json);
    return { worksheet, submission: this.submission(owner, worksheetId, worksheet.items) };
  }

  submission(owner, worksheetId, items) {
    const row = this.db.prepare("SELECT submission_id,choices_json,ink_json,submitted_at FROM worksheet_submissions WHERE owner=? AND worksheet_id=?").get(owner, worksheetId);
    if (!row) return null;
    const results = this.db.prepare("SELECT item_id,status,source,recognized_text,recognized_texts,confidence,lesson_turn_id,revision FROM worksheet_results WHERE owner=? AND worksheet_id=? ORDER BY item_id").all(owner, worksheetId)
      .map(({ recognized_texts: texts, ...result }) => {
        const visible = Object.fromEntries(Object.entries(result).filter(([, value]) => value !== null));
        if (texts) visible.recognized_texts = JSON.parse(texts);
        if (OPEN.includes(result.status)) return visible;
        const key = this.key(owner, worksheetId, result.item_id);
        visible.explanation = key.explanation;
        if (result.status === "incorrect" || result.status === "unanswered") {
          const answer = expectedAnswer(key, items.find(item => item.item_id === result.item_id));
          if (answer) visible.expected_answer = answer;
        }
        return visible;
      });
    return {
      submission_id: row.submission_id, submitted_at: row.submitted_at,
      choices: JSON.parse(row.choices_json), ink: JSON.parse(row.ink_json), results,
      grading: results.some(result => OPEN.includes(result.status)) ? "open" : "complete",
      // How far the account is, and of which moment that is: it goes back when a board is deleted.
      tower_cleared: this.towerCleared(owner), tower_revision: this.store.upperBound(owner),
    };
  }

  worksheet(owner, worksheetId) {
    return this.read(owner, id(worksheetId, "Invalid worksheet")).worksheet ?? invalid("Unknown worksheet");
  }

  key(owner, worksheetId, itemId) {
    const row = this.db.prepare("SELECT key_json FROM worksheet_answer_keys WHERE owner=? AND worksheet_id=? AND item_id=?").get(owner, worksheetId, itemId);
    if (!row) throw new Error("Worksheet item has no answer key");
    return JSON.parse(row.key_json);
  }

  /** Every change of a result counts its revision up, so that a page can tell which of two answers is the later one. */
  result(owner, worksheetId, item, { status, source = null, texts = null, confidence = null }) {
    const row = item.answer_format === "row";
    const now = this.store.now();
    const gradedAt = status === "correct" || status === "incorrect" ? now : null;
    this.db.prepare(`INSERT INTO worksheet_results(owner,worksheet_id,item_id,status,source,recognized_text,recognized_texts,confidence,updated_at,first_graded_at,revision) VALUES(?,?,?,?,?,?,?,?,?,?,1)
      ON CONFLICT(owner,worksheet_id,item_id) DO UPDATE SET status=excluded.status,source=excluded.source,recognized_text=excluded.recognized_text,recognized_texts=excluded.recognized_texts,
        first_graded_at=COALESCE(worksheet_results.first_graded_at,
          CASE WHEN worksheet_results.status='incorrect' THEN worksheet_results.updated_at ELSE excluded.first_graded_at END),
        confidence=excluded.confidence,updated_at=excluded.updated_at,revision=worksheet_results.revision+1`)
      .run(owner, worksheetId, item.item_id, status, source, texts && !row ? texts[0] : null, texts && row ? JSON.stringify(texts) : null, confidence, now, gradedAt);
  }

  /** What was written for an item, as it is sent: `text`, or for a row `texts`, one for each blank. Null when there is none. */
  written(item, { text, texts }, message) {
    const row = item.answer_format === "row", given = row ? texts : text === undefined ? undefined : [text];
    if ((row ? text : texts) !== undefined) invalid(message);
    if (given === undefined) return null;
    if (!Array.isArray(given) || given.length !== (item.blanks?.length ?? 1) || given.some(one => typeof one !== "string" || one.length > 64)) invalid(message);
    const trimmed = given.map(one => one.trim());
    return trimmed.every(one => !one) ? null : trimmed;
  }

  /**
   * Freezes the worksheet: choices and ink are stored once and never change. Sending the same submission again returns
   * it; the same identifier with other contents, or a second submission, is refused.
   */
  submit(owner, worksheetId, body) {
    fields(body, ["submission_id", "choices", "ink"], "Invalid worksheet submission");
    const submissionId = id(body.submission_id, "Invalid worksheet submission");
    return this.transaction(() => {
      const worksheet = this.worksheet(owner, worksheetId);
      const choices = plain(body.choices) ? body.choices : invalid("Invalid worksheet choices");
      for (const [itemId, choiceId] of Object.entries(choices)) {
        const item = worksheet.items.find(candidate => candidate.item_id === itemId && candidate.kind === "choice");
        if (!item?.choices.some(choice => choice.choice_id === choiceId)) invalid("Invalid worksheet choices");
      }
      const ink = checkInk(body.ink, worksheet.items);
      const fingerprint = digest({ choices, ink });
      const prior = this.db.prepare("SELECT submission_id,fingerprint FROM worksheet_submissions WHERE owner=? AND worksheet_id=?").get(owner, worksheetId);
      if (prior) {
        if (prior.submission_id !== submissionId || prior.fingerprint !== fingerprint) throw new WorksheetConflict("This worksheet was already submitted");
        return this.read(owner, worksheetId);
      }
      if (this.db.prepare("SELECT 1 FROM worksheet_submissions WHERE owner=? AND submission_id=?").get(owner, submissionId)) throw new WorksheetConflict("This submission belongs to another worksheet");
      this.db.prepare("INSERT INTO worksheet_submissions(owner,worksheet_id,submission_id,fingerprint,choices_json,ink_json,submitted_at) VALUES(?,?,?,?,?,?,?)")
        .run(owner, worksheetId, submissionId, fingerprint, JSON.stringify(choices), JSON.stringify(ink), this.store.now());
      for (const item of worksheet.items) {
        if (item.kind === "choice") {
          const chosen = choices[item.item_id];
          this.result(owner, worksheetId, item, chosen === undefined ? { status: "unanswered" }
            : { status: chosen === this.key(owner, worksheetId, item.item_id).choice_id ? "correct" : "incorrect", source: "choice" });
        } else {
          // Only the answer box counts as an answer: work left in the scratch box is never taken for one.
          const answered = ink.strokes.some(stroke => stroke.item_id === item.item_id && stroke.region === "answer");
          this.result(owner, worksheetId, item, { status: answered ? "pending" : "unanswered" });
        }
      }
      recordSettled(this.store, owner, worksheetId);
      return this.read(owner, worksheetId);
    });
  }

  openSubmission(owner, worksheetId, submissionId) {
    const { worksheet, submission } = this.read(owner, id(worksheetId, "Invalid worksheet"));
    if (!worksheet) invalid("Unknown worksheet");
    if (!submission || submission.submission_id !== submissionId) throw new WorksheetConflict("This submission is not the worksheet's");
    return submission;
  }

  /**
   * Records what was read from the answer boxes. The reader never saw an answer; grading happens here. Only what was
   * read with high confidence is graded; anything else waits for the learner to confirm it. An item already read or
   * settled keeps its result, so the same reading may be sent again.
   */
  transcribe(owner, worksheetId, submissionId, body) {
    fields(body, ["format", "version", "worksheet_id", "submission_id", "items"], "Invalid worksheet reading");
    if (body.format !== "octos.worksheet-transcription" || body.version !== 1 || !Array.isArray(body.items)) invalid("Invalid worksheet reading");
    if (body.worksheet_id !== worksheetId || body.submission_id !== submissionId) throw new WorksheetConflict("This reading belongs to another submission");
    return this.transaction(() => {
      const submission = this.openSubmission(owner, worksheetId, submissionId), { items } = this.worksheet(owner, worksheetId);
      const seen = new Set();
      for (const reading of body.items) {
        fields(reading, ["item_id", "status", "text", "texts", "confidence"], "Invalid worksheet reading");
        const item = items.find(candidate => candidate.item_id === reading.item_id && candidate.kind !== "choice") ?? invalid("Unknown worksheet item");
        const current = submission.results.find(result => result.item_id === item.item_id);
        if (seen.has(item.item_id)) invalid("Duplicate worksheet reading");
        seen.add(item.item_id);
        if (!["read", "unclear", "service_error"].includes(reading.status)) invalid("Invalid worksheet reading");
        const texts = this.written(item, reading, "Invalid worksheet reading");
        const confidence = reading.confidence === undefined ? null : CONFIDENCES.includes(reading.confidence) ? reading.confidence : invalid("Invalid worksheet reading");
        if (reading.status === "read" && (texts === null || confidence === null)) invalid("A worksheet reading needs its text and confidence");
        if (!["pending", "service_error"].includes(current.status)) continue;
        if (reading.status === "service_error") {
          if (current.status !== "service_error") this.result(owner, worksheetId, item, { status: "service_error" });
          continue;
        }
        const graded = reading.status === "read" && confidence === "high" ? judge(this.key(owner, worksheetId, item.item_id), texts) : null;
        this.result(owner, worksheetId, item, { status: graded ?? "unclear", source: "recognition", texts, confidence });
      }
      recordSettled(this.store, owner, worksheetId);
      return this.read(owner, worksheetId);
    });
  }

  /**
   * The learner says what they wrote: when it could not be read for certain, when nothing could read it, or when it
   * was read as something else and marked wrong. `revision` is the result the learner was looking at; if it has
   * changed since, nothing is recorded (409). `unreadable`: not a number, nothing changes.
   */
  confirm(owner, worksheetId, submissionId, body) {
    fields(body, ["item_id", "text", "texts", "revision"], "Invalid worksheet confirmation");
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) invalid("Invalid worksheet confirmation");
    return this.transaction(() => {
      const submission = this.openSubmission(owner, worksheetId, submissionId);
      const item = this.worksheet(owner, worksheetId).items.find(candidate => candidate.item_id === body.item_id && candidate.kind !== "choice") ?? invalid("Unknown worksheet item");
      const current = submission.results.find(result => result.item_id === item.item_id);
      const texts = this.written(item, body, "Invalid worksheet confirmation");
      const recognized = current.recognized_texts ?? [current.recognized_text];
      // The same confirmation again: its answer was lost on the way.
      if (current.source === "learner" && current.revision === body.revision + 1 && texts && JSON.stringify(texts) === JSON.stringify(recognized)) return this.read(owner, worksheetId);
      if (current.revision !== body.revision) throw new WorksheetConflict("This item has changed");
      if (!OPEN.includes(current.status) && !(current.status === "incorrect" && current.source === "recognition")) throw new WorksheetConflict("This item is already graded");
      const graded = texts && judge(this.key(owner, worksheetId, item.item_id), texts);
      if (!graded) return { ...this.read(owner, worksheetId), unreadable: true };
      this.result(owner, worksheetId, item, { status: graded, source: "learner", texts });
      if (current.status === "incorrect" && current.source === "recognition" && graded === "correct"
        && texts.some((text, index) => text !== recognized[index])) {
        this.db.prepare("UPDATE worksheet_results SET corrected_misread=1 WHERE owner=? AND worksheet_id=? AND item_id=?")
          .run(owner, worksheetId, item.item_id);
      }
      recordSettled(this.store, owner, worksheetId);
      return this.read(owner, worksheetId);
    });
  }

  /** Links the lesson that explains an item (by the turn that asked for it). A later one replaces it. */
  linkLesson(owner, worksheetId, submissionId, body) {
    fields(body, ["item_id", "turn_id"], "Invalid worksheet lesson");
    const turnId = id(body.turn_id, "Invalid worksheet lesson");
    return this.transaction(() => {
      const submission = this.openSubmission(owner, worksheetId, submissionId);
      const current = submission.results.find(result => result.item_id === body.item_id) ?? invalid("Unknown worksheet item");
      if (!["correct", "incorrect", "unanswered"].includes(current.status)) throw new WorksheetConflict("This item is not graded yet");
      this.db.prepare("UPDATE worksheet_results SET lesson_turn_id=? WHERE owner=? AND worksheet_id=? AND item_id=?").run(turnId, owner, worksheetId, body.item_id);
      return this.read(owner, worksheetId);
    });
  }

  /** One worksheet request: `path` is what follows /worksheets. Returns undefined for an address it does not serve. */
  serve(owner, method, path, search, body) {
    const query = [...search.keys()];
    if (method === "GET" && path.length === 1 && path[0] === "mistakes" && !query.length) return this.mistakes(owner);
    if (method === "GET" && path.length === 0 && query.length === 1 && query[0] === "session_id") return this.forSession(owner, search.get("session_id"));
    if (method === "GET" && path.length === 0 && !query.length) return this.boards(owner);
    if (method !== "POST" || query.length) return undefined;
    if (path.length === 0) return this.create(owner, body);
    if (path.length === 2 && path[1] === "submissions") return this.submit(owner, path[0], body);
    if (path.length !== 4 || path[1] !== "submissions") return undefined;
    if (path[3] === "transcription") return this.transcribe(owner, path[0], path[2], body);
    if (path[3] === "confirmations") return this.confirm(owner, path[0], path[2], body);
    if (path[3] === "lessons") return this.linkLesson(owner, path[0], path[2], body);
    return undefined;
  }
}
