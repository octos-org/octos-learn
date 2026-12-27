import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";

const digest = value => createHash("sha256").update(value).digest("hex");
const codeHash = code => digest(code.toUpperCase().replace(/[-\s]/gu, ""));
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const lifetime = 7 * 86400_000;

export function trialPath(history = process.env.OCTOS_LEARN_HISTORY_DB || join(homedir(), ".octos-learn/learning/history.sqlite")) {
  return process.env.OCTOS_TRIAL_DB || join(dirname(history), "trials.sqlite");
}

function unavailable(row, now) {
  if (!row || row.revoked_at) return "invalid";
  if (row.expires_at && row.expires_at <= now) return "expired";
  if (row.used_credits >= row.max_credits) return "exhausted";
}

export class TrialStore {
  constructor(path, limit = 50, now = Date.now) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new Error("Invalid trial limit");
    this.limit = limit;
    this.now = now;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const db = this.db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS trial_codes(
        id INTEGER PRIMARY KEY, code_hash TEXT UNIQUE NOT NULL, campaign TEXT NOT NULL,
        max_credits INTEGER NOT NULL CHECK(max_credits > 0), used_credits INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER, revoked_at INTEGER, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trial_sessions(
        token_hash TEXT PRIMARY KEY, trial_code_id INTEGER NOT NULL REFERENCES trial_codes(id),
        created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trial_daily_usage(day TEXT PRIMARY KEY, used INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS trial_attempts(ip_hash TEXT PRIMARY KEY, until_ms INTEGER NOT NULL, attempts INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS trial_cleanup ON trial_attempts(until_ms);
    `);
  }
  close() { this.db.close(); }

  create(credits, campaign, days) {
    if (!Number.isSafeInteger(credits) || credits < 1 || !campaign?.trim() || campaign.length > 100 ||
        (days !== undefined && (!Number.isSafeInteger(days) || days < 1 || days > 36500))) throw new Error("Invalid trial options");
    const now = this.now();
    const suffix = Array.from(randomBytes(20), byte => alphabet[byte & 31]).join("");
    const code = "OCTOS-" + suffix.match(/.{4}/gu).join("-");
    this.db.prepare("INSERT INTO trial_codes(code_hash,campaign,max_credits,expires_at,created_at) VALUES(?,?,?,?,?)")
      .run(codeHash(code), campaign.trim(), credits, days ? now + days * 86400_000 : null, now);
    return code;
  }
  revoke(code) {
    return this.db.prepare("UPDATE trial_codes SET revoked_at=? WHERE code_hash=? AND revoked_at IS NULL")
      .run(this.now(), codeHash(code)).changes;
  }
  allowAttempt(ip) {
    const now = this.now();
    this.db.prepare("DELETE FROM trial_attempts WHERE until_ms<=?").run(now);
    return this.db.prepare(`INSERT INTO trial_attempts VALUES(?,?,1)
      ON CONFLICT(ip_hash) DO UPDATE SET attempts=attempts+1 WHERE attempts<5`)
      .run(digest(ip), now + 60_000).changes === 1;
  }
  redeem(code) {
    const now = this.now();
    const row = this.db.prepare("SELECT * FROM trial_codes WHERE code_hash=?").get(codeHash(code));
    const error = unavailable(row, now);
    if (error) return { error };
    if (this.capped(now)) return { error: "daily_cap" };
    const token = randomBytes(32).toString("base64url");
    this.db.prepare("DELETE FROM trial_sessions WHERE created_at<=?").run(now - lifetime);
    this.db.prepare("INSERT INTO trial_sessions VALUES(?,?,?,?)").run(digest(token), row.id, now, now);
    return { token };
  }
  clear(token) {
    this.db.prepare("DELETE FROM trial_sessions WHERE token_hash=?").run(digest(token));
  }
  session(token, now) {
    return this.db.prepare(`SELECT c.* FROM trial_sessions s JOIN trial_codes c ON c.id=s.trial_code_id
      WHERE token_hash=? AND s.created_at>?`).get(digest(token), now - lifetime);
  }
  capped(now) {
    const day = new Date(now).toISOString().slice(0, 10);
    return (this.db.prepare("SELECT used FROM trial_daily_usage WHERE day=?").get(day)?.used ?? 0) >= this.limit;
  }
  status(token) {
    const now = this.now();
    const row = this.session(token, now);
    const error = unavailable(row, now);
    return {
      enabled: true, active: !error, dailyCapReached: this.capped(now),
      remainingCredits: error ? 0 : row.max_credits - row.used_credits, maxCredits: row?.max_credits ?? 0,
      ...(row && { campaign: row.campaign, expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null, error }),
    };
  }

  // Reserve before dispatch. No asynchronous work is done under the write lock.
  spend(token) {
    const db = this.db;
    let committed = false;
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = this.now();
      const row = this.session(token, now);
      const error = unavailable(row, now);
      if (error) return error;
      if (!db.prepare(`UPDATE trial_codes SET used_credits=used_credits+1
        WHERE id=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?) AND used_credits<max_credits`)
        .run(row.id, now).changes) return "exhausted";
      const day = new Date(now).toISOString().slice(0, 10);
      db.prepare("INSERT OR IGNORE INTO trial_daily_usage(day,used) VALUES(?,0)").run(day);
      if (!db.prepare("UPDATE trial_daily_usage SET used=used+1 WHERE day=? AND used<?").run(day, this.limit).changes) return "daily_cap";
      db.prepare("UPDATE trial_sessions SET last_used_at=? WHERE token_hash=?").run(now, digest(token));
      db.exec("COMMIT");
      committed = true;
    } finally {
      if (!committed) db.exec("ROLLBACK");
    }
  }
}
