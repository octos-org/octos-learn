import { readFileSync } from "node:fs";
import { join } from "node:path";
import { alternateTeachers, TEACHER_VOICES, verifyVoiceTrack } from "./voice-tracks.mjs";
import { posterSvg } from "./poster-svg.mjs";
import { zipSync } from "fflate";
import { loadCoursePackArchive } from "octos-course-library/browser";
import { inspectLesson, readJson, save, saveJson, sha256 } from "./lesson.mjs";

export async function verifyArchive(bytes) {
  // The browser loader hashes the entire backing ArrayBuffer of a slice.
  const pack = await loadCoursePackArchive(Uint8Array.from(bytes));
  const { manifest, files } = pack;
  const lesson = inspectLesson(files.get(manifest.entry));
  const { segments } = manifest.narration;
  if (!manifest.capabilities.offlinePlayback || !manifest.capabilities.offlineNarration
    || !files.get(manifest.thumbnail)?.length || lesson.beats.length !== segments.length) {
    throw new Error("Incomplete offline pack");
  }
  for (const [i, beat] of lesson.beats.entries()) {
    const segment = segments[i];
    if (segment.beatId !== beat.beatId || segment.textSha256 !== beat.textSha256
      || !files.get(segment.file)?.byteLength || segment.durationMs <= 0) {
      throw new Error("Invalid recording for beat " + (i + 1));
    }
  }
  return pack;
}

export async function buildArchive(course, directory, output = directory) {
  const { packId, version, title, description, locale, subject, grade } = course;
  const entry = "lesson.jsonl";
  const board = "board.json";
  const thumbnail = "thumbnail.svg";
  const source = readFileSync(join(directory, entry));
  const { events, requirements } = inspectLesson(source);
  const narration = readJson(join(directory, "narration.json"));
  const payload = {};
  const files = [];
  function add(path, role, mediaType, bytes) {
    files.push({ path, role, mediaType, bytes: bytes.length, sha256: sha256(bytes) });
    payload[path] = [bytes, { level: role === "narration" ? 0 : 6 }];
  }
  add(entry, "lesson", "application/x-ndjson", source);
  add(board, "board", "application/json", Buffer.from(JSON.stringify({
    schemaVersion: 1, boardId: events[0].board.board_id,
    initialViewport: { x: 0, y: 0, zoom: 1 }, studentInk: null, items: [],
  })));
  add(thumbnail, "thumbnail", "image/svg+xml", Buffer.from(posterSvg(course)));
  for (const [i, segment] of narration.segments.entries()) {
    if (segment.file !== "narration/segments/" + (i + 1) + ".mp3") throw new Error("Invalid audio path");
    add(segment.file, "narration", "audio/mpeg", readFileSync(join(directory, segment.file)));
  }
  const durationSeconds = Math.ceil(narration.segments.reduce((sum, s) => sum + s.durationMs, 0) / 1000);
  // CoursePack v1 declares plugin features through requiredCapabilities.
  // OLL derives and checks installed plugin versions from the canonical events.
  const { minimumPlayerVersion, requiredCapabilities } = requirements;
  const manifest = {
    schemaVersion: 1, packId, version, title, description, locale, subject, grade,
    durationSeconds, minimumPlayerVersion, requiredCapabilities, entry, board, thumbnail,
    capabilities: { offlinePlayback: true, offlineNarration: true, interactiveWhiteboard: true, liveAi: "none" },
    narration, files,
    licenses: [{ name: "Local review only", attribution: "Octos Learn. Distribution rights pending review.",
      appliesTo: files.map(file => file.path) }],
  };
  const bytes = zipSync({ "manifest.json": Buffer.from(JSON.stringify(manifest)), ...payload },
    { mtime: new Date(2000, 0, 1) });
  const loaded = await verifyArchive(bytes);
  if (!source.equals(loaded.files.get(entry))) throw new Error("Lesson bytes changed");
  const voices = {};
  if (narration.voiceId !== TEACHER_VOICES.alan) throw new Error("Expected the default teacher recording");
  for (const teacherId of alternateTeachers) {
    voices[teacherId] = verifyVoiceTrack(directory, teacherId, narration, undefined, output);
  }
  save(join(output, "archive.ocpack"), bytes);
  const { gradeLabel, gradeStage, topicCategory, featured, topics } = course;
  return { packId, version, defaultTeacher: "alan", voices, archiveSha256: loaded.archiveSha256, archiveBytes: bytes.length,
    grade, gradeLabel, gradeStage, topicCategory, featured, topics };
}

export function writeLock(root, packs) {
  saveJson(join(root, "embedded-course-packs.json"), {
    schemaVersion: 1, snapshotId: "k12-math-" + sha256(JSON.stringify(packs)).slice(0, 16),
    generatedAt: new Date().toISOString(), sourceOrigin: "local", packs,
  });
}
