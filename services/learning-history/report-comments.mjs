import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { canonicalHistoryJson, HistoryValidationError } from "./event-contract.mjs";
import { analysisHash } from "./topic-analysis.mjs";
import { localDay } from "./map-progress.mjs";
import { weeklyReportWithSources, REPORT_RULES_VERSION, weekStartOf } from "./weekly-report.mjs";
import { TOPIC_MAPPINGS } from "./topic-mappings.mjs";
import { ACHIEVEMENT_BY_ID } from "./achievement-catalog.mjs";
export { REPORT_COMMENT_INSTRUCTIONS, buildReportCommentPrompt } from "./report-comment-instructions.mjs";

// A teacher comment on a finished week, written by the model through a
// single-use Octos peer, like topic analysis. The facts come only from the
// weekly report; the comment is checked by program before it is shown, and a
// failed or rejected comment leaves the teacher's fixed lines. One comment per
// account, week, teacher and report content; a started model request is never
// repeated automatically.
export const REPORT_COMMENT_VERSION = "report-comment-v2";
export const REPORT_COMMENT_DAILY_LIMIT = 3;
const TEACHER_NAMES = { alan: "阿澜", doudou: "窦鸢", sufei: "苏绯" };
const STATE_NAMES = { explored: "已探索", practising: "正在练习", "did-it": "做出来过" };
// Draft Chinese topic names shared with the learning map (pending review).
const TOPIC_NAMES = JSON.parse(readFileSync(new URL("../../src/learning/map/topic-names-zh.json", import.meta.url), "utf8")).names;
const ENGLISH_NAMES = JSON.parse(readFileSync(new URL("../../src/learning/map/topic-names-en.json", import.meta.url), "utf8")).names;
const ENGLISH_MESSAGES = JSON.parse(readFileSync(new URL("../../src/i18n/messages/en.json", import.meta.url), "utf8"));
const FORBIDDEN_ENGLISH = /\b(?:master(?:ed|y)?|improv(?:ed|ement)|forget(?:ting)?|lazy|stupid|rankings?|scores?|scored|accuracy|grades?|exams?|tests?)\b/i;
const FORBIDDEN = /掌握|学会|会了|精通|进步|提高|提升|退步|变好|更好|更强|忘|落后|偷懒|笨|排名|分数|正确率|得分|考试|测验|应该多|太少/;

// Even when both numbers occur in the input, "1 out of 2" is not a report fact.
const SCORE_CLAIMS = [
  /满分|(?:全(?:部)?(?:都)?|都|每题)(?:答|做)?对(?!应)|全部正确|都正确|零错误|没有错题|百分之/,
  /(?:答|做)对了?\s*(?:\d+|[零一二三四五六七八九十百两]+)\s*(?:道|个)?\s*题/,
  /(?:答|做)对了?(?:所有|全部)(?:的)?题|一题(?:也|都)?没(?:有)?错/,
  /(?:\d|[一二三四五六七八九零两]?百[零一二三四五六七八九十]*|[一二三四五六七八九]十[一二三四五六七八九]?)\s*分(?!钟)|\d\s*(?:%|[/⁄]\s*\d)/,
  /\b(?:full[ -]+marks?|perfect(?:ly)?|flawless(?:ly)?|no (?:errors?|mistakes?)|(?:\d+|hundred)\s*(?:per\s*cent|points?|marks?))\b/i,
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|hundred|x)\s+out\s+of\s+\w+/i,
  /\b\d+\s+of\s+\d+\s+(?:(?:questions?|answers?|items?|problems?)\s+)?(?:right|correct(?:ly)?)\b/i,
  /\b(?:all|every|everything)\s+(?:(?:the|one|single|of them|answers?|questions?|items?|problems?|were|are|was)\s+)*(?:right|correct(?:ly)?)\b/i,
];

/** The report facts a comment may use, with the learner-facing Chinese names. */
export function buildCommentInput(report, teacherId, language = "zh-CN") {
  const english = language === "en-US";
  const label = text => english ? ENGLISH_MESSAGES[text] ?? text : text;
  const facts = {
    ...(english ? { language: "en-US" } : {}),
    teacher: label(TEACHER_NAMES[teacherId]), week: english ? `Week beginning ${report.week_start}` : `${report.week_start}起的一周`,
    activity: { 学习天数: report.activity.days.length, 课数: report.activity.runs, 播放讲解段数: report.activity.played_beats,
      练习次数: report.activity.task_attempts, 完成练习卷份数: report.activity.worksheets ?? 0, 不用提示达到练习要求次数: report.activity.unassisted_successes, 提问数: report.activity.questions },
    topics: report.topics.map(topic => ({ name: (english ? ENGLISH_NAMES : TOPIC_NAMES)[topic.topic_id] ?? topic.name, before: topic.state_before ? label(STATE_NAMES[topic.state_before]) : english ? "No records" : "暂无记录",
      ...(topic.worksheet_attempts ? { [english ? "worksheet_practice" : "练习卷作答"]: true } : {}), after: label(STATE_NAMES[topic.state_after]) })),
    // Every catalog achievement by its current name; an id the catalog no
    // longer knows is passed as itself, never as a missing value.
    achievements: report.achievements.map(item => label(ACHIEVEMENT_BY_ID.get(item.achievement_id)?.name ?? item.achievement_id)),
  };
  if (english) {
    const a = facts.activity;
    facts.activity = { days_studied: a.学习天数, lessons: a.课数, explanations_played: a.播放讲解段数, practice_attempts: a.练习次数, worksheets_completed: a.完成练习卷份数, unassisted_successes: a.不用提示达到练习要求次数, questions: a.提问数 };
  }
  return { input_sha256: analysisHash({ version: REPORT_COMMENT_VERSION, report_sha256: report.report_sha256, teacher_id: teacherId, facts }), ...facts };
}

export function validateReportComment(input, candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || Object.keys(candidate).sort().join() !== "comment,input_sha256,schema"
    || candidate.schema !== 1 || candidate.input_sha256 !== input.input_sha256 || typeof candidate.comment !== "string") throw new HistoryValidationError("Invalid report comment shape");
  const comment = candidate.comment.trim();
  if ([...comment].length < 6 || [...comment].length > (input.language === "en-US" ? 480 : 120) || /[\r\n]/.test(comment)) throw new HistoryValidationError("Report comment length");
  // Topic and achievement names come from the report itself, and many carry
  // words or digits the checks below refuse on their own (分数 in "分数乘整数",
  // an age such as "（9 岁+）"); they are set aside before those checks.
  const bare = [...input.topics.map(topic => topic.name), ...input.achievements].sort((a, b) => b.length - a.length)
    .reduce((text, name) => name ? text.split(name).join("「」") : text, comment).normalize("NFKC");
  if (FORBIDDEN.test(bare) || FORBIDDEN_ENGLISH.test(bare) || SCORE_CLAIMS.some(pattern => pattern.test(bare))) throw new HistoryValidationError("Report comment claims more than the facts");
  if (Object.entries(TEACHER_NAMES).some(([, name]) => name !== input.teacher && (comment.includes(name) || (ENGLISH_MESSAGES[name] !== input.teacher && comment.includes(ENGLISH_MESSAGES[name] ?? name))))) throw new HistoryValidationError("Report comment speaks for another teacher");
  const allowed = new Set([...Object.values(input.activity), input.topics.length, input.achievements.length].map(String));
  if ((bare.match(/\d+/g) ?? []).some(number => !allowed.has(String(Number(number))))) throw new HistoryValidationError("Report comment uses a number not in the report");
  return comment;
}

export function createReportCommentSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_comment_settings(owner TEXT PRIMARY KEY,enabled INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS report_comment_jobs(
      owner TEXT NOT NULL,id TEXT NOT NULL,week_start TEXT NOT NULL,teacher_id TEXT NOT NULL,report_sha256 TEXT NOT NULL,run_ids TEXT NOT NULL,
      input_json TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',lease_id TEXT,lease_until INTEGER,
      octos_session_id TEXT,octos_turn_id TEXT,started_at TEXT,comment TEXT,error TEXT,
      utc_offset_minutes INTEGER, PRIMARY KEY(owner,id));`);
  if (!db.prepare("PRAGMA table_info(report_comment_jobs)").all().some(column => column.name === "utc_offset_minutes")) {
    db.exec("ALTER TABLE report_comment_jobs ADD COLUMN utc_offset_minutes INTEGER");
  }
}

// Old rows have no offset. A matching claim can supply it. Without one,
// only accept a reconstruction whose digest proves it used the right week.
function reconcileJob(history, job, mappings, { claimOffset } = {}) {
  const { report, runIds } = weeklyReportWithSources(history, job.owner, {
    weekStart: job.week_start, utcOffsetMinutes: job.utc_offset_minutes ?? claimOffset ?? 0,
  }, mappings);
  const input = JSON.parse(job.input_json);
  const sources = JSON.stringify([...runIds].sort());
  // Only a matching claim can repair an incomplete list. At deletion or
  // completion, a different set can mean a replacement produced the same award.
  if ((claimOffset === undefined && job.run_ids !== sources)
    || report.report_sha256 !== job.report_sha256
    || buildCommentInput(report, job.teacher_id, input.language).input_sha256 !== input.input_sha256) {
    history.db.prepare("DELETE FROM report_comment_jobs WHERE owner=? AND id=?").run(job.owner, job.id);
    return false;
  }
  if (job.run_ids !== sources || job.utc_offset_minutes == null) {
    history.db.prepare("UPDATE report_comment_jobs SET run_ids=?,utc_offset_minutes=? WHERE owner=? AND id=?")
      .run(sources, report.utc_offset_minutes, job.owner, job.id);
  }
  return true;
}

/** Called inside the deletion transaction, after removing all affected events.
 * A legacy job can omit an earlier run that contributed to a later award. */
export function deleteReportComments(history, owner, runs, mappings) {
  const remove = history.db.prepare("DELETE FROM report_comment_jobs WHERE owner=? AND EXISTS(SELECT 1 FROM json_each(run_ids) WHERE value=?)");
  for (const { run_id } of runs) remove.run(owner, run_id);
  const earliest = runs.map(run => run.first_at).filter(Boolean).sort()[0];
  if (!earliest) return;
  // Even at UTC-12, an event after the local week cannot be a source.
  const firstWeek = weekStartOf(localDay(earliest, -720));
  const jobs = history.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND week_start>=?").all(owner, firstWeek);
  for (const job of jobs) reconcileJob(history, job, mappings);
}

export class ReportCommentStore {
  // Mappings are a parameter only so trials and tests can use reviewed test content.
  constructor(history, mappings = TOPIC_MAPPINGS) { this.history = history; this.db = history.db; this.mappings = mappings; createReportCommentSchema(this.db); }
  // Comments are on by default (user decision, 2026-10-23); a learner can turn them off.
  settings(owner) { const row = this.db.prepare("SELECT enabled FROM report_comment_settings WHERE owner=?").get(owner); return { enabled: row ? Boolean(row.enabled) : true }; }
  configure(owner, value) {
    if (!value || Object.keys(value).some(key => key !== "enabled") || typeof value.enabled !== "boolean") throw new HistoryValidationError("Choose whether teachers comment on weekly reports");
    this.db.prepare("INSERT INTO report_comment_settings VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled").run(owner, Number(value.enabled));
    return this.settings(owner);
  }
  quotaUsed(owner) {
    const from = `${this.history.now().slice(0, 10)}T00:00:00.000Z`, until = new Date(Date.parse(from) + 86400000).toISOString();
    return this.db.prepare("SELECT COUNT(*) AS n FROM report_comment_jobs WHERE owner=? AND started_at>=? AND started_at<?").get(owner, from, until).n;
  }
  /** The shown comment for this report, only when it was written for the same facts and teacher. */
  commentFor(owner, report, teacherId, language = "zh-CN") {
    if (!teacherId || !this.settings(owner).enabled) return null;
    const row = this.db.prepare("SELECT comment,input_json FROM report_comment_jobs WHERE owner=? AND week_start=? AND teacher_id=? AND report_sha256=? AND state='complete'")
      .get(owner, report.week_start, teacherId, report.report_sha256);
    return row && (JSON.parse(row.input_json).language ?? "zh-CN") === language ? row.comment : null;
  }
  /** Lease the comment for the last finished week, or recover a started one. */
  claim(owner, utcOffsetMinutes = 0, language = "zh-CN") {
    if (!this.settings(owner).enabled) return { tasks: [], reason: "disabled" };
    const now = Date.parse(this.history.now());
    this.db.exec("BEGIN IMMEDIATE");
    try {
      // A started execution is only reconciled, never replaced.
      const active = this.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND state='leased' AND lease_until>?").get(owner, now);
      let job = active ?? this.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND octos_session_id IS NOT NULL AND state IN ('leased','uncertain') AND lease_until<=? ORDER BY lease_until LIMIT 1").get(owner, now);
      if (job) {
        const current = reconcileJob(this.history, job, this.mappings, { claimOffset: utcOffsetMinutes });
        if (!current || active) {
          this.db.exec("COMMIT"); return current ? { tasks: [], reason: "active-task" } : { tasks: [] };
        }
      } else {
        // Same default as the app when the account never chose a teacher.
        const teacherId = this.history.teacherChoice(owner)?.teacher_id ?? "alan";
        const lastWeek = new Date(Date.parse(`${weekStartOf(localDay(new Date(now).toISOString(), utcOffsetMinutes))}T00:00:00.000Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
        const { report, runIds } = weeklyReportWithSources(this.history, owner, { weekStart: lastWeek, utcOffsetMinutes }, this.mappings);
        if (!TEACHER_NAMES[teacherId] || (!report.activity.runs && !report.activity.worksheets) || this.quotaUsed(owner) >= REPORT_COMMENT_DAILY_LIMIT) {
          this.db.exec("COMMIT"); return { tasks: [], ...(this.quotaUsed(owner) >= REPORT_COMMENT_DAILY_LIMIT ? { reason: "daily-task-limit" } : {}) };
        }
        const input = buildCommentInput(report, teacherId, language);
        const id = analysisHash([owner, REPORT_RULES_VERSION, REPORT_COMMENT_VERSION, report.week_start, teacherId, report.report_sha256]);
        this.db.prepare(`INSERT INTO report_comment_jobs(owner,id,week_start,teacher_id,report_sha256,run_ids,input_json,utc_offset_minutes)
          VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET run_ids=excluded.run_ids,utc_offset_minutes=excluded.utc_offset_minutes
          WHERE json_extract(input_json,'$.input_sha256')=json_extract(excluded.input_json,'$.input_sha256')`)
          .run(owner, id, report.week_start, teacherId, report.report_sha256, JSON.stringify([...runIds].sort()), canonicalHistoryJson(input), utcOffsetMinutes);
        job = this.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND id=? AND (state='pending' OR (state IN ('leased','uncertain') AND lease_until<=?))").get(owner, id, now);
        if (!job) { this.db.exec("COMMIT"); return { tasks: [] }; }
      }
      const lease = randomUUID();
      this.db.prepare("UPDATE report_comment_jobs SET state='leased',lease_id=?,lease_until=? WHERE owner=? AND id=?").run(lease, now + 180000, owner, job.id);
      this.db.exec("COMMIT");
      return { tasks: [{ id: job.id, lease_id: lease, teacher_id: job.teacher_id, input: JSON.parse(job.input_json),
        execution: job.octos_session_id ? { session_id: job.octos_session_id, turn_id: job.octos_turn_id } : null }] };
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  execution(owner, id, lease, value) {
    if (!value || Object.keys(value).some(key => !["session_id", "turn_id"].includes(key))
      || typeof value.session_id !== "string" || !/^learn-report-[a-f0-9]{32}#peer-[a-z0-9-]+$/.test(value.session_id)
      || typeof value.turn_id !== "string" || !/^[a-f0-9-]{36}$/.test(value.turn_id)) throw new HistoryValidationError("Invalid Octos report comment execution");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const job = this.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND id=? AND state='leased' AND lease_id=?").get(owner, id, lease);
      if (!job) { this.db.exec("COMMIT"); return { recorded: false }; }
      if (job.octos_session_id) { this.db.exec("COMMIT"); return { recorded: job.octos_session_id === value.session_id && job.octos_turn_id === value.turn_id }; }
      if (!this.settings(owner).enabled || this.quotaUsed(owner) >= REPORT_COMMENT_DAILY_LIMIT) { this.db.exec("COMMIT"); return { recorded: false, reason: "daily-task-limit" }; }
      this.db.prepare("UPDATE report_comment_jobs SET octos_session_id=?,octos_turn_id=?,started_at=? WHERE owner=? AND id=?")
        .run(value.session_id, value.turn_id, this.history.now(), owner, id);
      this.db.exec("COMMIT"); return { recorded: true };
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  complete(owner, id, lease, candidate) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const job = this.db.prepare("SELECT * FROM report_comment_jobs WHERE owner=? AND id=? AND lease_id=? AND octos_session_id IS NOT NULL AND state IN ('leased','complete')").get(owner, id, lease);
      if (!job || !reconcileJob(this.history, job, this.mappings)) {
        this.db.exec("COMMIT"); return { recorded: false };
      }
      const comment = validateReportComment(JSON.parse(job.input_json), candidate);
      if (job.state === "complete" && job.comment !== comment) throw new HistoryValidationError("Conflicting report comment; original retained");
      this.db.prepare("UPDATE report_comment_jobs SET state='complete',comment=?,error=NULL WHERE owner=? AND id=?").run(comment, owner, id);
      this.db.exec("COMMIT"); return { recorded: true };
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  pause(owner, id, lease) {
    return { recorded: Number(this.db.prepare("UPDATE report_comment_jobs SET state=CASE WHEN octos_session_id IS NULL THEN 'pending' ELSE 'uncertain' END,lease_until=? WHERE owner=? AND id=? AND state='leased' AND lease_id=?")
      .run(Date.parse(this.history.now()) + 180000, owner, id, lease).changes) > 0 };
  }
  reject(owner, id, lease) {
    return { recorded: Number(this.db.prepare("UPDATE report_comment_jobs SET state='blocked',error='invalid-report-comment' WHERE owner=? AND id=? AND state='leased' AND lease_id=?")
      .run(owner, id, lease).changes) > 0 };
  }
  job(owner, id) { return this.db.prepare("SELECT id,state FROM report_comment_jobs WHERE owner=? AND id=?").get(owner, id) ?? null; }
}
