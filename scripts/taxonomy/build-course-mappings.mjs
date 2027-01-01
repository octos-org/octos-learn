// Pins every curated lesson to the knowledge topic it teaches, so a signed-in learner's history reaches the star map.
// usage: node scripts/taxonomy/build-course-mappings.mjs <hosting folder with catalog.json and the released archives> [--check]
// The reviewed topic links decide the topic; the released archives decide the beats, exercises and digests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(import.meta.url), "../../.."), target = join(root, "services/learning-history/curated-course-mappings.json");
const [hosting, flag] = process.argv.slice(2);
assert(hosting, "Give the folder that holds catalog.json and the released archives");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const links = JSON.parse(readFileSync(join(root, "src/learning/map/topic-course-packs.json"))).packs;
const topicOf = new Map(Object.entries(links).map(([topic, pack]) => [pack, topic]));
assert.equal(topicOf.size, Object.keys(links).length, "Two topics name the same lesson; a shared lesson belongs in `reviews`");

const released = new Map(JSON.parse(readFileSync(join(hosting, "catalog.json"))).packs.map(pack => [pack.packId, pack]));
const courses = [...topicOf].sort(([a], [b]) => a.localeCompare(b)).map(([id, topic_id]) => {
  const pack = released.get(id);
  assert(pack, `${id} has a topic but no released archive`);
  const file = join(hosting, id, pack.version, "archive.ocpack"), sha256 = sha(readFileSync(file));
  assert.equal(sha256, pack.archiveSha256, `${id}: the archive is not the one in the catalog`);
  const read = name => execFileSync("unzip", ["-p", file, name], { maxBuffer: 1 << 28 });
  const manifest = JSON.parse(read("manifest.json")), entry = read(manifest.entry);
  assert.equal(manifest.packId, id); assert.equal(manifest.version, pack.version);
  const events = entry.toString().split("\n").filter(Boolean).map(line => JSON.parse(line));
  const beat_ids = events.flatMap(event => event.step?.beats?.map(beat => beat.id) ?? []);
  const task_ids = events.flatMap(event => event.lesson?.tasks?.map(task => task.as) ?? []);
  assert(beat_ids.length && new Set(beat_ids).size === beat_ids.length, `${id}: beats are missing or repeated`);
  for (const { beatId } of manifest.narration.segments) assert(beat_ids.includes(beatId), `${id}: narration names an unknown beat ${beatId}`);
  return { id, version: pack.version, sha256, entry_sha256: sha(entry), topic_id, title: pack.title, beat_ids, task_ids };
});
const text = `${JSON.stringify({ schema_version: 1, courses }, null, 1)}\n`;
if (flag === "--check") assert.equal(readFileSync(target, "utf8"), text, "The mappings do not match the released archives");
else writeFileSync(target, text);
console.log(`${flag === "--check" ? "Checked" : "Wrote"} ${courses.length} lessons, ${courses.reduce((n, c) => n + c.beat_ids.length, 0)} beats, ${courses.reduce((n, c) => n + c.task_ids.length, 0)} exercises`);
