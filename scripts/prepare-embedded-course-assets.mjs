// Prepares locked CoursePack archives for offline local-first playback in app and showcase builds.

import { alternateTeachers, TEACHER_VOICES, verifyVoiceTrack } from "./k12-flagship/voice-tracks.mjs";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCoursePackArchive } from "octos-course-library/browser";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lockPath = process.env.OCTOS_EMBEDDED_PACKS_JSON?.trim()
  || join(root, "android", "embedded-course-packs.json");
const outputRoot = join(root, "public", "course-packs", "embedded");

if (!existsSync(lockPath)) {
  if (process.argv.includes("--web") && (process.env.OCTOS_EMBEDDED_PACKS_JSON || process.env.OCTOS_WEB_COURSE_PACK_DIR)) {
    throw new Error("Missing showcase CoursePack lock");
  }
  console.log(`[prepare-embedded] no lock file at ${lockPath}, skipping embedded course assets`);
  rmSync(outputRoot, { recursive: true, force: true });
  process.exit(0);
}

const lock = JSON.parse(readFileSync(lockPath, "utf8"));
const identity = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const version = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
const digest = /^[a-f0-9]{64}$/u;

if (lock.schemaVersion !== 1 || typeof lock.snapshotId !== "string"
  || typeof lock.generatedAt !== "string" || !Array.isArray(lock.packs)) {
  throw new Error("Invalid embedded CoursePack lock file");
}
const web = process.argv.includes("--web");
const archiveDirectory = web && process.env.OCTOS_WEB_COURSE_PACK_DIR?.trim();
const localOnly = lock.sourceOrigin === "local" || lock.sourceOrigin === undefined;
if (localOnly && !archiveDirectory) {
  throw new Error("Local locks require --web and OCTOS_WEB_COURSE_PACK_DIR");
}
const sourceOrigin = localOnly ? null : new URL(lock.sourceOrigin);
if (sourceOrigin && (sourceOrigin.protocol !== "https:" || sourceOrigin.pathname !== "/")) {
  throw new Error("Embedded CoursePack source must be an HTTPS origin");
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function encodedPath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

for (const pinned of lock.packs) {
  if (!identity.test(pinned.packId) || !version.test(pinned.version)
    || !digest.test(pinned.archiveSha256)
    || !Number.isSafeInteger(pinned.archiveBytes) || pinned.archiveBytes <= 0) {
    throw new Error(`Invalid pinned CoursePack identity: ${JSON.stringify(pinned)}`);
  }
  if (pinned.voices !== undefined) {
    if (!pinned.voices || typeof pinned.voices !== "object"
      || Array.isArray(pinned.voices) || pinned.defaultTeacher !== "alan") {
      throw new Error("Invalid pinned voices");
    }
    for (const [id, pin] of Object.entries(pinned.voices)) {
      if (!alternateTeachers.includes(id) || typeof pin?.manifestSha256 !== "string"
        || !digest.test(pin.manifestSha256) || !Number.isSafeInteger(pin.bytes) || pin.bytes <= 0) {
        throw new Error("Invalid pinned voice track: " + id);
      }
    }
    if (!archiveDirectory && Object.keys(pinned.voices).length) {
      throw new Error(`Locked voice tracks for ${pinned.packId} require --web and OCTOS_WEB_COURSE_PACK_DIR pointing to the archive and voices directory`);
    }
  }
}

// Clean target directory before writing
rmSync(outputRoot, { recursive: true, force: true });

const cacheDir = join(root, "node_modules", ".cache", "course-packs");
const cacheName = pack => `${pack.packId}-${pack.version}-${pack.archiveSha256}.ocpack`;
// A source checkout does not include the separately distributed course library.
// Explicit release inputs are mandatory once selected. Never publish a partial set.
if (web && !archiveDirectory && !process.env.OCTOS_EMBEDDED_PACKS_JSON
  && !lock.packs.some(pack => existsSync(join(cacheDir, cacheName(pack))))) {
  console.warn("[prepare-embedded] No reviewed archives. Showing local sample lessons only. Set OCTOS_WEB_COURSE_PACK_DIR to include the locked showcase.");
  process.exit(0);
}
const entries = [];
for (const pinned of lock.packs) {
  const base = `/api/learn/course-packs/${pinned.packId}/${pinned.version}`;
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = join(cacheDir, cacheName(pinned));
  let archive;
  if (archiveDirectory) {
    archive = new Uint8Array(readFileSync(join(archiveDirectory, pinned.packId, pinned.version, "archive.ocpack")));
    if (archive.byteLength !== pinned.archiveBytes || sha256(archive) !== pinned.archiveSha256) {
      throw new Error(`Pinned archive changed: ${pinned.packId}@${pinned.version}`);
    }
  } else if (existsSync(cacheFile)) {
    const cachedBytes = readFileSync(cacheFile);
    if (cachedBytes.byteLength === pinned.archiveBytes && sha256(cachedBytes) === pinned.archiveSha256) {
      archive = new Uint8Array(cachedBytes);
    }
  }
  if (!archive) {
    if (!sourceOrigin) throw new Error("Missing local archive");
    const response = await fetch(new URL(`${base}/archive.ocpack`, sourceOrigin), {
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Unable to download ${pinned.packId}@${pinned.version}: HTTP ${response.status}`);
    }
    archive = new Uint8Array(await response.arrayBuffer());
    if (archive.byteLength !== pinned.archiveBytes
      || sha256(archive) !== pinned.archiveSha256) {
      throw new Error(`Pinned archive changed: ${pinned.packId}@${pinned.version}`);
    }
    writeFileSync(cacheFile, archive);
  }
  const pack = await loadCoursePackArchive(archive);
  if (pack.manifest.packId !== pinned.packId
    || pack.manifest.version !== pinned.version
    || pack.archiveSha256 !== pinned.archiveSha256) {
    throw new Error(`Archive identity mismatch: ${pinned.packId}@${pinned.version}`);
  }
  if (!pack.manifest.capabilities.offlinePlayback
    || !pack.manifest.capabilities.offlineNarration
    || pack.manifest.narration.segments.length === 0) {
    throw new Error(`Embedded pack is not fully offline: ${pinned.packId}@${pinned.version}`);
  }
  for (const segment of pack.manifest.narration.segments) {
    if (!pack.files.get(segment.file)?.byteLength) {
      throw new Error(`Missing embedded narration: ${segment.beatId}`);
    }
  }

  if (localOnly) {
    const expected = new Map();
    for (const event of pack.events) {
      for (const beat of event.step?.beats ?? []) {
        const text = beat.narration?.text?.trim();
        if (text) expected.set(beat.id, sha256(text));
      }
    }
    for (const segment of pack.manifest.narration.segments) {
      if (expected.get(segment.beatId) !== segment.textSha256 || !expected.delete(segment.beatId)) {
        throw new Error("Unexpected or mismatched local narration");
      }
    }
    if (expected.size) throw new Error("Missing local narration");
  }

  const releaseDirectory = join(outputRoot, pinned.packId, pinned.version);
  mkdirSync(join(releaseDirectory, "files", dirname(pack.manifest.thumbnail)), {
    recursive: true,
  });
  writeFileSync(join(releaseDirectory, "archive.ocpack"), archive);
  if (web) writeFileSync(join(releaseDirectory, "manifest.json"), pack.files.get("manifest.json"));
  writeFileSync(
    join(releaseDirectory, "files", pack.manifest.thumbnail),
    pack.files.get(pack.manifest.thumbnail),
  );
  const voiceTracks = {};
  if (archiveDirectory && pinned.voices !== undefined) {
    const source = join(archiveDirectory, pinned.packId, pinned.version);
    for (const [id, pin] of Object.entries(pinned.voices)) {
      if (pack.manifest.narration.voiceId !== TEACHER_VOICES.alan) throw new Error("Unexpected default voice");
      const { manifestSha256 } = verifyVoiceTrack(source, id, pack.manifest.narration, pin, releaseDirectory);
      voiceTracks[id] = { manifestUrl: `/course-packs/embedded/${pinned.packId}/${pinned.version}/voices/${id}/manifest.json`, manifestSha256 };
    }
  }
  entries.push({
    ...(Object.keys(voiceTracks).length && { defaultTeacher: "alan", voiceTracks }),
    packId: pack.manifest.packId,
    version: pack.manifest.version,
    title: pack.manifest.title,
    description: pack.manifest.description,
    locale: pack.manifest.locale,
    subject: pack.manifest.subject,
    grade: web ? pinned.grade ?? pack.manifest.grade : pack.manifest.grade,
    ...(web && {
      gradeLabel: pinned.gradeLabel,
      topicCategory: pinned.topicCategory,
      gradeStage: pinned.gradeStage ?? ({ "secondary-age-12-14": "middle", "highschool-mathematics": "high",
        "primary-age-8-9": "primary", "college-calculus": "general" })[pack.manifest.grade],
      topics: pinned.topics ?? [pack.manifest.title],
      featured: pinned.featured ?? pinned.packId === "trig-unit-circle-to-sine",
      hasInteractiveWidget: pack.manifest.capabilities.interactiveWhiteboard,
      durationMinutes: Math.ceil(pack.manifest.durationSeconds / 60),
    }),
    durationSeconds: pack.manifest.durationSeconds,
    minimumPlayerVersion: pack.manifest.minimumPlayerVersion,
    capabilities: pack.manifest.capabilities,
    archiveSha256: pinned.archiveSha256,
    archiveBytes: pinned.archiveBytes,
    recommended: true,
    archiveUrl: `${base}/archive.ocpack`,
    manifestUrl: `${base}/manifest.json`,
    thumbnailUrl: `${base}/files/${encodedPath(pack.manifest.thumbnail)}`,
  });
  console.log(`[prepare-embedded] embedded ${pinned.packId}@${pinned.version}`);
}

mkdirSync(outputRoot, { recursive: true });
writeFileSync(join(outputRoot, "catalog.json"), `${JSON.stringify({
  schemaVersion: 1,
  generatedAt: lock.generatedAt,
  packs: entries,
}, null, 2)}\n`);
writeFileSync(join(outputRoot, "snapshot.json"), `${JSON.stringify(lock, null, 2)}\n`);
