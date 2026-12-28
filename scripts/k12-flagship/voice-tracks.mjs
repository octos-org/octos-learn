import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const TEACHER_VOICES = Object.freeze({
  alan: "zh_male_taocheng_uranus_bigtts",
  doudou: "zh_female_xiaohe_uranus_bigtts",
  sufei: "zh_female_zhixingnv_uranus_bigtts",
});
export const alternateTeachers = Object.keys(TEACHER_VOICES).filter(id => id !== "alan");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Only copy verified, expected files. A manifest never chooses a filesystem path.
export function verifyVoiceTrack(source, teacherId, narration, pin, destination) {
  if (!alternateTeachers.includes(teacherId)) throw new Error("Unexpected teacher");
  const folder = join("voices", teacherId);
  const manifest = readFileSync(join(source, folder, "manifest.json"));
  const manifestSha256 = digest(manifest);
  if (pin !== undefined && (pin?.manifestSha256 !== manifestSha256 || pin.bytes !== manifest.length)) {
    throw new Error("Pinned voice manifest changed: " + teacherId);
  }
  const track = JSON.parse(manifest);
  if (track.schemaVersion !== 1 || track.teacherId !== teacherId || track.voiceId !== TEACHER_VOICES[teacherId]
    || !Array.isArray(track.segments) || track.segments.length !== narration.segments.length) {
    throw new Error("Invalid voice manifest: " + teacherId);
  }
  function copy(file, bytes) {
    if (!destination || destination === source) return;
    const target = join(destination, folder, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  for (const [index, beat] of narration.segments.entries()) {
    const segment = track.segments[index];
    const file = "segments/" + (index + 1) + ".mp3";
    if (segment.file !== file || segment.beatId !== beat.beatId || segment.textSha256 !== beat.textSha256
      || !Number.isSafeInteger(segment.durationMs) || segment.durationMs <= 0) {
      throw new Error("Invalid voice segment: " + teacherId + "/" + file);
    }
    const data = readFileSync(join(source, folder, file));
    if (!data.length || data.length !== segment.bytes || typeof segment.sha256 !== "string" || digest(data) !== segment.sha256) {
      throw new Error("Voice recording changed: " + teacherId + "/" + file);
    }
    copy(file, data);
  }
  copy("manifest.json", manifest);
  return { manifestSha256, bytes: manifest.length };
}
