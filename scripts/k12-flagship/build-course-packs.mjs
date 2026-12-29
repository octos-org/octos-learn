import { findPackageJSON } from "node:module";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, parse, resolve } from "node:path";
import { inspectLesson, readJson, saveJson, sha256 } from "./lesson.mjs";
import { generate, requireCoach } from "./generate.mjs";
import { reviewWidgets } from "./qa-pack.mjs";
import { alternateTeachers, verifyVoiceTrack } from "./voice-tracks.mjs";
import { narrate, TEACHER_VOICES } from "./tts-doubao.mjs";
import { posterSvg } from "./poster-svg.mjs";
import { buildArchive, writeLock } from "./pack-ocpack.mjs";

const stages = ["generate", "qa", "tts", "pack"];
const syllabus = readJson(new URL("./syllabus.json", import.meta.url));
const { values: options } = parseArgs({
  options: {
    only: { type: "string" }, all: { type: "boolean" },
    stage: { type: "string", default: "all" }, resume: { type: "boolean" },
    reroll: { type: "string" }, "max-attempts": { type: "string", default: "2" },
    "coach-bin": { type: "string" }, "out-dir": { type: "string", default: ".local-course-packs/k12-math-v1" },
    "tts-provider": { type: "string" }, "offline-fixture-map": { type: "string" },
  },
});
const limit = Number(options["max-attempts"]);
const mapFile = options["offline-fixture-map"];
const provider = options["tts-provider"] ?? (mapFile ? "silent-fixture" : "doubao");
if (!Number.isSafeInteger(limit) || limit < 1 || ![...stages, "all"].includes(options.stage)
  || !["silent-fixture", "doubao"].includes(provider)
  || (mapFile !== undefined && (!mapFile || provider !== "silent-fixture"))) {
  throw new Error("Invalid stage, max-attempts or provider. Fixture maps require silent-fixture.");
}
if (provider === "silent-fixture" && !mapFile && ["generate", "all"].includes(options.stage)) {
  throw new Error("Offline generation requires --offline-fixture-map");
}
if ([options.only, options.all, options.reroll].filter(Boolean).length !== 1) {
  throw new Error("Select exactly one of --only <ids>, --all or --reroll <id>");
}
const ids = options.all ? syllabus.map(c => c.packId) : (options.only ?? options.reroll).split(",");
const selected = syllabus.filter(c => ids.includes(c.packId));
if (selected.length !== ids.length || (options.reroll && ids.length !== 1)) throw new Error("Unknown or duplicate course");
const fixtures = new Map();
if (mapFile) {
  const map = readJson(mapFile);
  for (const id of ids) {
    if (!map[id]?.jsonl) throw new Error("Missing fixture for " + id);
    const { jsonl, audioDir } = map[id];
    if (audioDir !== undefined && !audioDir) throw new Error("Invalid fixture audio directory");
    fixtures.set(id, { jsonl: resolve(dirname(mapFile), jsonl),
      audioDir: audioDir === undefined ? undefined : resolve(dirname(mapFile), audioDir) });
  }
}

const root = resolve(options["out-dir"]);
const statusFile = join(root, "pipeline-status.json");
const ledger = existsSync(statusFile) ? readJson(statusFile) : { packs: {} };
const review = join(root, "review");
const digest = path => sha256(readFileSync(path));
// Only the digest is persisted. Neither paths nor credentials belong in the ledger.
function generatorConfig() {
  const config = { adapter: digest(new URL("./generate.mjs", import.meta.url)) };
  if (mapFile) return config;
  const bin = options["coach-bin"];
  const manifest = bin && findPackageJSON(pathToFileURL(bin));
  return {
    ...config,
    model: process.env.OLL_MODEL,
    coachVersion: manifest && readJson(manifest).version,
    coachEntry: bin && digest(bin),
  };
}
const generator = generatorConfig();
// A new pin or locally rebuilt runtime must revalidate the existing lesson
// without spending another generation attempt or synthesizing audio again.
const ollManifest = findPackageJSON("octos-lesson-language", import.meta.url);
const ollEntry = import.meta.resolve("octos-lesson-language");
const validation = sha256(JSON.stringify([
  readJson(new URL("../../package.json", import.meta.url)).dependencies["octos-lesson-language"],
  digest(ollManifest), digest(new URL(ollEntry)), digest(new URL("./sandbox-widget.js", ollEntry)),
  digest(new URL(import.meta.resolve("octos-lesson-language/core/sandbox-widget-check"))),
  digest(new URL(import.meta.resolve("octos-lesson-language/player"))),
  digest(new URL(import.meta.resolve("octos-lesson-language/web-runtime"))),
  digest(new URL(import.meta.resolve("octos-lesson-language/web-runtime/styles.css"))),
  digest(new URL("./native-review.mjs", import.meta.url)),
  digest(new URL("./lesson.mjs", import.meta.url)), digest(new URL("./qa-pack.mjs", import.meta.url)),
]));

function publishLock() {
  writeLock(root, syllabus.flatMap(c => {
    const state = ledger.packs[c.packId];
    return state?.status === "complete" && state.pin ? [state.pin] : [];
  }));
}

function persist() {
  saveJson(statusFile, ledger);
  publishLock();
}

async function processCourse(course) {
  const id = course.packId;
  const directory = join(root, id, course.version);
  mkdirSync(directory, { recursive: true });
  const fixture = fixtures.get(id);
  const source = join(directory, "lesson.jsonl");
  const lesson = () => inspectLesson(readFileSync(source));
  const state = ledger.packs[id] ??= { done: {}, attempts: 0 };
  const input = fixture ? digest(fixture.jsonl) : "coach";
  const { order: _order, ...generationCourse } = course;
  const generationDigest = (lessonHash, spec = generationCourse, config = generator) =>
    sha256(sha256(JSON.stringify([spec, config, input])) + lessonHash);
  function upgradeGenerationDigest() {
    const saved = state.done.generate;
    if (!saved || !existsSync(source)) return;
    const lessonHash = digest(source);
    const currentDigest = generationDigest(lessonHash);
    if (saved === currentDigest) return;

    // Both legacy formats included display order. Try the original 26 slots
    // and the current position without rereading the lesson for each digest.
    const legacyConfig = { ollVersion: readJson(ollManifest).version, ...generator };
    const orders = [course.order, ...Array.from({ length: 26 }, (_, i) => i + 1)];
    for (const order of orders) {
      const spec = { ...course, order };
      if (saved !== generationDigest(lessonHash, spec) && saved !== generationDigest(lessonHash, spec, legacyConfig)) continue;
      state.done.generate = currentDigest;
      saveJson(statusFile, ledger); // A fully cached resume skips every stage.
      return;
    }
  }
  upgradeGenerationDigest();

  const jobs = {
    generate: () => generate(course, directory, options["coach-bin"], fixture),
    qa: () => reviewWidgets(lesson(), review, id),
    tts: () => narrate(lesson(), course, directory, provider, join(root, "speech-cache"), fixture),
    pack: async () => { state.pin = await buildArchive(course, directory); },
  };
  function output(stage) {
    switch (stage) {
      case "generate": return generationDigest(digest(source));
      case "qa": return sha256(validation
        + digest(join(review, id + ".png")) + digest(join(review, id + ".json")));
      case "tts": {
        const path = join(directory, "narration.json");
        const audio = readJson(path).segments.map((_, i) => digest(join(directory, "narration/segments", (i + 1) + ".mp3")));
        const inputs = fixture?.audioDir && audio.map((_, i) =>
          digest(join(fixture.audioDir, parse(fixture.jsonl).name + "-" + (i + 1) + ".mp3")));
        const narration = readJson(path);
        const voices = alternateTeachers.map(id => verifyVoiceTrack(directory, id, narration));
        return sha256(JSON.stringify([provider, TEACHER_VOICES, digest(path), audio, inputs, voices]));
      }
      case "pack": return sha256(validation + posterSvg(course) + digest(join(directory, "archive.ocpack")));
    }
  }
  function current(stage) {
    try { return state.done[stage] && state.done[stage] === output(stage); }
    catch { return false; }
  }
  for (const [i, stage] of stages.entries()) {
    const requested = options.stage === "all" || options.stage === stage;
    if (options.stage !== "all" && i > stages.indexOf(options.stage)) break;
    if ((!requested || (options.resume && !options.reroll)) && current(stage)) continue;
    if (!requested) throw new Error("Missing or changed prerequisite: " + stage);
    if (stage === "generate" && !fixture) requireCoach(options["coach-bin"]);
    // QA and TTS independently consume the generated lesson. Both feed pack.
    for (const later of stages.slice(i)) {
      if (stage !== "qa" || later !== "tts") delete state.done[later];
    }
    delete state.pin;
    if (stage === "generate" && (!options.resume || options.reroll)) state.attempts = 0;
    state.stage = stage;
    state.status = "running";
    persist();
    while (true) {
      if (stage === "generate") {
        if (state.attempts >= limit) throw new Error("Generation attempt limit reached");
        state.attempts++;
        persist();
      }
      try {
        await jobs[stage]();
        break;
      } catch (error) {
        if (stage !== "generate" || fixture || state.attempts >= limit) throw error;
      }
    }
    state.done[stage] = output(stage);
    state.status = "complete";
    persist();
    console.log(id, stage, "OK");
  }
}

for (const course of selected) {
  try {
    await processCourse(course);
  } catch (error) {
    const state = ledger.packs[course.packId];
    if (state) {
      // A prerequisite may fail before the stage starts. Force a fresh pin on resume.
      delete state.pin;
      delete state.done.pack;
      state.status = "failed";
      persist();
    }
    console.error(course.packId, error.message);
    process.exitCode = 1;
  }
}

if (options.resume && !existsSync(join(root, "embedded-course-packs.json"))) publishLock();
