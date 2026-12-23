import { createHash, randomUUID } from "node:crypto";
import { canonicalHistoryJson, HistoryValidationError } from "./event-contract.mjs";
import { checkNumericAnswer } from "./numeric-answer.mjs";
import { answerKeys, publicWorksheet, worksheetPack } from "./worksheet-packs.mjs";

/** The request does not fit what is already stored: a second submission, or one identifier used for two contents. */
export class WorksheetConflict extends Error {}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const LANGUAGES = ["zh-CN", "en-US"];
const REGIONS = ["answer", "scratch"];
const CONFIDENCES = ["high", "medium", "low"];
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
  `);
}

/** Called inside the caller's transaction when a board is deleted. */
export function deleteSessionWorksheets(db, owner, sessionId) {
  for (const { worksheet_id } of db.prepare("SELECT worksheet_id FROM worksheets WHERE owner=? AND session_id=?").all(owner, sessionId)) {
    for (const table of ["worksheet_results", "worksheet_submissions", "worksheet_answer_keys", "worksheets"]) {
      db.prepare(`DELETE FROM ${table} WHERE owner=? AND worksheet_id=?`).run(owner, worksheet_id);
    }
  }
}

/** The learner's ink as it was at submission: strokes of known boxes only, as plain path data (no markup is stored). */
function checkInk(ink, items) {
  fields(ink, ["format", "version", "strokes"], "Invalid worksheet ink");
  if (ink.format !== "octos.worksheet-ink" || ink.version !== 1 || !Array.isArray(ink.strokes) || ink.strokes.length > MAX_STROKES) invalid("Invalid worksheet ink");
  const written = new Map(items.filter(item => item.kind !== "choice").map(item => [item.item_id, item]));
  const seen = new Set();
  for (const stroke of ink.strokes) {
    fields(stroke, ["stroke_id", "item_id", "region", "paths"], "Invalid worksheet stroke");
    if (seen.has(id(stroke.stroke_id, "Invalid worksheet stroke"))) invalid("Duplicate worksheet stroke");
    seen.add(stroke.stroke_id);
    if (!written.has(stroke.item_id) || !REGIONS.includes(stroke.region)) invalid("A worksheet stroke must belong to one box");
    if (!Array.isArray(stroke.paths) || !stroke.paths.length || stroke.paths.length > 64) invalid("Invalid worksheet stroke");
    for (const path of stroke.paths) {
      fields(path, ["d", "fill", "stroke", "stroke_width"], "Invalid worksheet stroke path");
      if (typeof path.d !== "string" || !PATH_DATA.test(path.d) || ![path.fill, path.stroke].every(color => typeof color === "string" && COLOR.test(color))
        || typeof path.stroke_width !== "number" || !(path.stroke_width >= 0 && path.stroke_width <= 200)) invalid("Invalid worksheet stroke path");
    }
  }
  return ink;
}

export class WorksheetStore {
  constructor(store) { this.store = store; this.db = store.db; }

  transaction(work) {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = work(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  /** The board's worksheet, created once: asking again returns the same one. */
  create(owner, body) {
    fields(body, ["session_id", "pack_id", "language"], "Invalid worksheet request");
    const sessionId = id(body.session_id, "Invalid worksheet board");
    const pack = worksheetPack(body.pack_id) ?? invalid("Unknown worksheet");
    if (!LANGUAGES.includes(body.language)) invalid("Invalid worksheet language");
    return this.transaction(() => {
      if (this.db.prepare("SELECT 1 FROM deleted_sessions WHERE owner=? AND session_id=?").get(owner, sessionId)) throw new WorksheetConflict("This board was deleted");
      const existing = this.forSession(owner, sessionId);
      if (existing.worksheet) return existing;
      const worksheetId = randomUUID(), createdAt = this.store.now();
      const worksheet = publicWorksheet(pack, { worksheetId, sessionId, language: body.language, createdAt });
      this.db.prepare("INSERT INTO worksheets(owner,worksheet_id,session_id,pack_id,pack_version,public_json,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(owner, worksheetId, sessionId, pack.pack_id, pack.pack_version, JSON.stringify(worksheet), createdAt);
      for (const { item_id, key } of answerKeys(pack)) {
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
    return { worksheet: JSON.parse(row.public_json), submission: this.submission(owner, worksheetId) };
  }

  submission(owner, worksheetId) {
    const row = this.db.prepare("SELECT submission_id,choices_json,ink_json,submitted_at FROM worksheet_submissions WHERE owner=? AND worksheet_id=?").get(owner, worksheetId);
    if (!row) return null;
    const results = this.db.prepare("SELECT item_id,status,source,recognized_text,confidence,lesson_turn_id FROM worksheet_results WHERE owner=? AND worksheet_id=? ORDER BY item_id").all(owner, worksheetId)
      .map(result => Object.fromEntries(Object.entries(result).filter(([, value]) => value !== null)));
    return {
      submission_id: row.submission_id, submitted_at: row.submitted_at,
      choices: JSON.parse(row.choices_json), ink: JSON.parse(row.ink_json), results,
      grading: results.some(result => ["pending", "unclear", "service_error"].includes(result.status)) ? "open" : "complete",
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

  result(owner, worksheetId, itemId, { status, source = null, text = null, confidence = null }) {
    this.db.prepare(`INSERT INTO worksheet_results(owner,worksheet_id,item_id,status,source,recognized_text,confidence,updated_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(owner,worksheet_id,item_id) DO UPDATE SET status=excluded.status,source=excluded.source,recognized_text=excluded.recognized_text,confidence=excluded.confidence,updated_at=excluded.updated_at`)
      .run(owner, worksheetId, itemId, status, source, text, confidence, this.store.now());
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
          this.result(owner, worksheetId, item.item_id, chosen === undefined ? { status: "unanswered" }
            : { status: chosen === this.key(owner, worksheetId, item.item_id).choice_id ? "correct" : "incorrect", source: "choice" });
        } else {
          // Only the answer box counts as an answer: work left in the scratch box is never taken for one.
          const answered = ink.strokes.some(stroke => stroke.item_id === item.item_id && stroke.region === "answer");
          this.result(owner, worksheetId, item.item_id, { status: answered ? "pending" : "unanswered" });
        }
      }
      return this.read(owner, worksheetId);
    });
  }

  openSubmission(owner, worksheetId, submissionId) {
    this.worksheet(owner, worksheetId);
    const submission = this.submission(owner, worksheetId);
    if (!submission || submission.submission_id !== submissionId) throw new WorksheetConflict("This submission is not the worksheet's");
    return submission;
  }

  /** Checks a number the way lessons do. Null when the text is not one readable number. */
  numeric(owner, worksheetId, itemId, text) {
    const check = checkNumericAnswer(this.key(owner, worksheetId, itemId).completion, text);
    return check.readable ? (check.succeeded ? "correct" : "incorrect") : null;
  }

  /**
   * Records what was read from the answer boxes. The reader never saw an answer; grading happens here. Only a number
   * read with high confidence is graded; anything else waits for the learner to confirm it. An item already settled
   * keeps its result, so the same reading may be sent again.
   */
  transcribe(owner, worksheetId, submissionId, body) {
    fields(body, ["format", "version", "worksheet_id", "submission_id", "items"], "Invalid worksheet reading");
    if (body.format !== "octos.worksheet-transcription" || body.version !== 1 || !Array.isArray(body.items)) invalid("Invalid worksheet reading");
    if (body.worksheet_id !== worksheetId || body.submission_id !== submissionId) throw new WorksheetConflict("This reading belongs to another submission");
    return this.transaction(() => {
      const submission = this.openSubmission(owner, worksheetId, submissionId);
      const seen = new Set();
      for (const item of body.items) {
        fields(item, ["item_id", "status", "text", "confidence"], "Invalid worksheet reading");
        const current = submission.results.find(result => result.item_id === item.item_id) ?? invalid("Unknown worksheet item");
        if (seen.has(item.item_id)) invalid("Duplicate worksheet reading");
        seen.add(item.item_id);
        if (!["read", "unclear", "service_error"].includes(item.status)) invalid("Invalid worksheet reading");
        const text = item.text === undefined ? null : typeof item.text === "string" && item.text.length <= 64 ? item.text.trim() || null : invalid("Invalid worksheet reading");
        const confidence = item.confidence === undefined ? null : CONFIDENCES.includes(item.confidence) ? item.confidence : invalid("Invalid worksheet reading");
        if (item.status === "read" && (text === null || confidence === null)) invalid("A worksheet reading needs its text and confidence");
        if (!["pending", "service_error"].includes(current.status)) continue;
        if (item.status === "service_error") { this.result(owner, worksheetId, item.item_id, { status: "service_error" }); continue; }
        const graded = item.status === "read" && confidence === "high" ? this.numeric(owner, worksheetId, item.item_id, text) : null;
        this.result(owner, worksheetId, item.item_id, { status: graded ?? "unclear", source: "recognition", text, confidence });
      }
      return this.read(owner, worksheetId);
    });
  }

  /** The learner says what they wrote, when it could not be read for certain. `unreadable`: not one number, nothing changes. */
  confirm(owner, worksheetId, submissionId, body) {
    fields(body, ["item_id", "text"], "Invalid worksheet confirmation");
    if (typeof body.text !== "string" || body.text.length > 64) invalid("Invalid worksheet confirmation");
    return this.transaction(() => {
      const submission = this.openSubmission(owner, worksheetId, submissionId);
      const current = submission.results.find(result => result.item_id === body.item_id) ?? invalid("Unknown worksheet item");
      const text = body.text.trim();
      if (["unclear", "service_error"].includes(current.status)) {
        const graded = this.numeric(owner, worksheetId, body.item_id, text);
        if (!graded) return { ...this.read(owner, worksheetId), unreadable: true };
        this.result(owner, worksheetId, body.item_id, { status: graded, source: "learner", text });
      } else if (current.source !== "learner" || current.recognized_text !== text) throw new WorksheetConflict("This item is already graded");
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
