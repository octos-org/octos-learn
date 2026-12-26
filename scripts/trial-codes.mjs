#!/usr/bin/env node
import { parseArgs } from "node:util";
import { TrialStore, trialPath } from "../services/byok/trial-store.mjs";

const { positionals: [action], values } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(["db", "count", "credits", "campaign", "expires-days", "code"].map(key => [key, { type: "string" }])),
});
const store = new TrialStore(values.db || trialPath());
try {
  switch (action) {
    case "create": {
      const count = Number(values.count ?? 1);
      if (!Number.isSafeInteger(count) || count < 1 || count > 10000) throw new Error("Invalid count");
      for (let i = 0; i < count; i++) {
        console.log(store.create(Number(values.credits), values.campaign,
          values["expires-days"] === undefined ? undefined : Number(values["expires-days"])));
      }
      break;
    }
    case "list":
      console.table(store.db.prepare(`SELECT id,campaign,max_credits,used_credits,
        datetime(created_at/1000,'unixepoch') created,datetime(expires_at/1000,'unixepoch') expires,
        datetime(revoked_at/1000,'unixepoch') revoked FROM trial_codes ORDER BY id DESC`).all());
      break;
    case "revoke":
      if (!values.code || !store.revoke(values.code)) throw new Error("Unknown or revoked code");
      console.log("Revoked");
      break;
    case "stats":
      console.table(store.db.prepare(`SELECT campaign,count(*) codes,sum(max_credits) issued,
        sum(used_credits) used FROM trial_codes GROUP BY campaign`).all());
      console.table(store.db.prepare("SELECT * FROM trial_daily_usage ORDER BY day DESC").all());
      break;
    default: throw new Error("Expected create, list, revoke or stats");
  }
} finally { store.close(); }
