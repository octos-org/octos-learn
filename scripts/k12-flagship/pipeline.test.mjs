// @vitest-environment node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { chromium } from "playwright";
import { normalizeAuthoringLesson } from "octos-lesson-language";
import { loadCoursePackArchive } from "octos-course-library/browser";
import { inspectLesson, readJson, save, saveJson, sha256 } from "./lesson.mjs";
import { posterSvg } from "./poster-svg.mjs";
import { buildArchive, verifyArchive, writeLock } from "./pack-ocpack.mjs";
import { TEACHER_VOICES, durationMs, narrate, silentClip, synthesize } from "./tts-doubao.mjs";
import { generate } from "./generate.mjs";
import { drag, launchReviewBrowser, reviewWidgets } from "./qa-pack.mjs";

// Keep node --test and the project's Vitest run on the same suite, including Vite's TS aliases.
if (process.env.NODE_TEST_CONTEXT && !process.env.VITEST) {
  const cli = fileURLToPath(import.meta.resolve("vitest/vitest.mjs"));
  const run = spawnSync(process.execPath, [cli, "run", "--config", "vitest.pipeline.config.ts", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  process.exit(run.status ?? 1);
}
const { afterEach, beforeEach, expect, it, vi } = await import("vitest");
const { TEACHERS } = await import("../../src/learning/teachers/teachers");

const syllabus = readJson("scripts/k12-flagship/syllabus.json");
const course = syllabus.find(c => c.packId === "g4-inclusion-exclusion-venn");
let root;
beforeEach(() => {
  mkdirSync("scratch", { recursive: true });
  root = mkdtempSync(resolve("scratch", "pipeline-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("locks all approved titles, grades, IDs, stages and voices in order", () => {
  expect(TEACHER_VOICES).toEqual(Object.fromEntries(TEACHERS.map(t => [t.id, t.voices["seed-tts-2.0"].id])));
  expect(syllabus).toHaveLength(66);
  expect(new Set(syllabus.map(row => row.packId)).size).toBe(syllabus.length);
  expect(syllabus.filter(c => c.featured).map(c => [c.packId, c.order])).toEqual([
    ["g4-chicken-rabbit", 43],
    ["g5-sliding-curtain", 48],
    ["g8-general-horse-shortest-path", 53],
    ["g9-quadratic-triangle-area", 60],
    ["g11-conic-eccentricity", 63],
    ["g11-derivative-secant-tangent", 64],
  ]);
  // A pack ID survives a grade change. Pin both together to preserve old URLs.
  const links = syllabus.map(c => [c.order, c.packId, c.grade, c.title]);
  expect(sha256(JSON.stringify(links))).toBe("6fdac763262bafe67a537b48791e66c8055b20cf4f5ab686ba1928def2216a4a");
  // Published archives and voice tracks are immutable within a pack version.
  const versions = syllabus.map(c => [c.packId, c.version]);
  expect(sha256(JSON.stringify(versions))).toBe("2308b969ad1188099a2697a63a0a5778544cddb61f8959ee3b23c9522bf521dd");
  const labels = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "七年级", "八年级", "九年级", "高一", "高二", "高三"];
  for (const [i, row] of syllabus.entries()) {
    const n = labels.indexOf(row.gradeLabel) + 1;
    const stage = n <= 6 ? "primary" : n <= 9 ? "middle" : "high";
    expect(n).toBeGreaterThanOrEqual(1);
    expect(row).toMatchObject({ version: expect.stringMatching(/^1\.0\.[0-2]$/u), locale: "zh-CN", subject: "math", order: i + 1,
      gradeStage: stage, grade: "grade-" + n, featured: expect.any(Boolean) });
    expect(row).not.toHaveProperty("teacherVoice");
    expect(row.packId).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u);
    expect(row.description.length).toBeGreaterThan(10);
    expect(row.topicCategory).toBeTruthy();
    expect(row.learnerRequest.trim().length).toBeGreaterThan(20);
    expect(row.topics.length).toBeGreaterThan(0);
  }
});

it("detects SVG point movement when the inscribed angle stays constant and outerHTML is disabled", async () => {
  const browser = await launchReviewBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent(`<input type="range" value="20">∠APB=50°
      <svg><g><circle cx="240" cy="80" r="4"/></g></svg>`);
    await page.evaluate(() => {
      Object.defineProperty(document.querySelector("svg"), "outerHTML", { value: undefined });
      document.querySelector("input").addEventListener("input", () =>
        document.querySelector("circle").setAttribute("cx", "212.1"), { once: true });
    });
    await expect(drag(page, page)).resolves.toMatchObject({ from: "20" });
    // The second drag changes only the input, leaving P at the same position.
    await expect(drag(page, page)).rejects.toThrow("Direct slider drag did not update widget");
  } finally {
    await browser.close();
  }
});

function counterHtml(animated) {
  return `<input id="slider" type="range" min="0" max="10"><span id="value"></span>
<svg width="80" height="20"><circle id="point" cx="10" cy="10" r="4"/></svg>
<button id="play" type="button">播放</button>
<script>
const slider = document.getElementById("slider");
const value = document.getElementById("value");
document.getElementById("play").addEventListener("click", () => {
  parent.postMessage({type:"oll:play",v:1,duration:"brief"},"*");
});
slider.addEventListener("input", () => { value.textContent = slider.value; });
addEventListener("message", e => {
  if (e.data.type === "oll:state") {
    slider.value = e.data.state === "one" ? "1" : "2";
    value.textContent = slider.value;
    ${animated ? 'document.getElementById("point").setAttribute("cx", e.data.state === "one" && e.data.progress === 0.5 ? "50" : "10");' : ""}
  }
});
parent.postMessage({type:"oll:ready",v:1},"*");
</script>`;
}
const html = counterHtml(true);
const authoring = {
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title: "集合", goals: ["观察"] },
  steps: [{ key: "count", purpose: "计数", beats: [{ key: "show", say: "试试拖动。", actions: [{
    do: "write", as: "counter", kind: "sandbox_widget", role: "main_visual",
    content: { title: "计数", html, state: "one", states: [{ name: "one", shows: "一个" }, { name: "two", shows: "两个" }] },
    place: { relation: "new_region" },
  }] }] }],
  close: { summary: "数一数。", focus: ["counter"] },
};
const source = normalizeAuthoringLesson(authoring, { lessonId: "count", boardId: "board", baseRevision: 0 }).map(event => JSON.stringify(event)).join("\r\n");

const fraction = { kind: "component", content: { component: "math/fraction_parts@1", args: { numerator: 3, denominator: 4 } } };
const line = { kind: "number_line", content: {
  range: { min: 0, max: 4 }, ticks: { step: 1 }, points: [{ as: "three", value: 3 }],
} };

function lessonWith(...cards) {
  const doc = structuredClone(authoring);
  const [widget] = doc.steps[0].beats[0].actions;
  doc.steps[0].beats = cards.map((card, i) => ({
    key: "show" + i, say: "看第" + (i + 1) + "幅图。",
    actions: [{ ...widget, ...card, as: i ? "card" + i : "counter" }],
  }));
  return normalizeAuthoringLesson(doc, { lessonId: "count", boardId: "board", baseRevision: 0 });
}

const jsonl = events => Buffer.from(events.map(event => JSON.stringify(event)).join("\n"));

it("reviews native components and plugin cards at both sizes and round-trips a widget-free archive", async () => {
  const bytes = jsonl(lessonWith(fraction, line));
  const lesson = inspectLesson(bytes);
  expect(lesson.widgets).toEqual([]);
  await reviewWidgets(lesson, root, "native");
  const report = readJson(join(root, "native.json"));
  expect(report).toMatchObject({ errors: [], widgets: [], nativeComponents: [
    { id: "count:node:counter", kind: "component", component: "math/fraction_parts@1" },
    { id: "count:node:card1", kind: "number_line" },
  ] });
  for (const { renders } of report.nativeComponents) {
    expect(renders.map(({ width, height }) => [width, height])).toEqual([[960, 600], [480, 362]]);
    for (const render of renders) expect(render.visible).toBeGreaterThan(0);
  }
  const png = readFileSync(join(root, "native.png"));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([960, 600]);
  save(join(root, "lesson.jsonl"), bytes);
  await narrate(lesson, course, root, "silent-fixture");
  const pin = await buildArchive(course, root);
  const pack = await verifyArchive(readFileSync(join(root, "archive.ocpack")));
  expect(pack.archiveSha256).toBe(pin.archiveSha256);
  expect(pack.manifest.requiredCapabilities).toEqual(lesson.requirements.requiredCapabilities);
  expect(pack.manifest.requiredCapabilities).toContain("plugin:math/fraction-parts@1");
  expect(pack.manifest.requiredCapabilities).not.toContain("node:sandbox_widget");
  expect(Buffer.from(pack.files.get(pack.manifest.entry))).toEqual(bytes);
});

it("checks both renderers in mixed lessons and keeps the widget screenshot", async () => {
  await reviewWidgets(inspectLesson(jsonl(lessonWith({}, fraction))), root, "mixed");
  const report = readJson(join(root, "mixed.json"));
  expect(report.errors).toEqual([]);
  expect(report.widgets.map(entry => entry.progressAnimatedStates)).toEqual([["one"], ["one"]]);
  expect(report.nativeComponents).toMatchObject([{ component: "math/fraction_parts@1" }]);
  expect(report.nativeComponents[0].renders.map(r => r.width)).toEqual([960, 480]);
  expect(readFileSync(join(root, "mixed.png")).readUInt32BE(20)).toBe(313 * 2);
});

it("rejects text alone during inspection and browser review", async () => {
  const events = lessonWith({ kind: "text", role: "explanation", content: { text: "只有文字。" } });
  expect(() => inspectLesson(jsonl(events))).toThrow("Missing visual teaching node");
  await expect(reviewWidgets({ events }, root, "text")).rejects.toThrow("Missing visual teaching node");
});

it("rejects artifacts in a later native card even when another card rendered", async () => {
  const bad = { ...fraction, content: { ...fraction.content, args: { ...fraction.content.args, label: "undefined" } } };
  await expect(reviewWidgets(inspectLesson(jsonl(lessonWith(line, bad))), root, "bad"))
    .rejects.toThrow(/card1 contains undefined/u);
});

it("rejects a native board.revise artifact even if the next beat fixes it", async () => {
  const doc = structuredClone(authoring);
  const [show] = doc.steps[0].beats;
  Object.assign(show.actions[0], line);
  for (const caption of ["undefined", "三"]) {
    doc.steps[0].beats.push({
      key: "update" + doc.steps[0].beats.length, say: "看数轴上的标注。",
      actions: [{ do: "revise", target: "counter", reason: "更新标注", content: { ...line.content, caption } }],
    });
  }
  const events = normalizeAuthoringLesson(doc, { lessonId: "count", boardId: "board", baseRevision: 0 });
  const lesson = inspectLesson(jsonl(events));
  await expect(reviewWidgets(lesson, root, "revised")).rejects.toThrow("Native card count:node:counter contains undefined");
  expect(readJson(join(root, "revised.json")).nativeComponents[0].renders).toHaveLength(2);
});

it("only passes browser runtime variables to Chromium", async () => {
  const launch = vi.spyOn(chromium, "launch").mockResolvedValue({});
  try {
    vi.stubEnv("GEMINI_API_KEY", "mock");
    vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
    vi.stubEnv("OTHER_TOKEN", "mock");
    await launchReviewBrowser();
    const { env } = launch.mock.calls[0][0];
    expect(env.PATH).toBe(process.env.PATH);
    for (const key of ["GEMINI_API_KEY", "OCTOS_LEARN_TTS_API_KEY", "OTHER_TOKEN"]) expect(env).not.toHaveProperty(key);
  } finally {
    launch.mockRestore();
  }
});

it.each([
  ["dead-ready", html.replace('parent.postMessage({type:"oll:ready"', 'if (false) $&'), "Timed out waiting for oll:ready"],
  ["initial-error", html.replace("slider.value = e.data.state",
    'if (e.data.seq === 1) parent.postMessage({type:"oll:error",v:1,message:"Initial state failed"},"*"); slider.value = e.data.state'),
    "Widget failed on initial oll:state"],
  ["ignored-initial", html.replace('e.data.type === "oll:state"', '$& && e.data.seq > 1'), "Inconsistent initial oll:state"],
  ["wide", html.replace('width="80"', 'width="600"'), "Widget layout"],
  ["svg-overflow", html.replace('width="80"', 'width="5"'), "Widget layout"],
])("rejects %s before probing animation", async (id, markup, message) => {
  const lesson = inspectLesson(Buffer.from(source));
  lesson.widgets[0].html = markup;
  await expect(reviewWidgets(lesson, root, id)).rejects.toThrow(message);
  expect(readJson(join(root, id + ".json")).widgets[0]?.progressAnimatedStates).toBeUndefined();
});

it("passes host progress when only the midpoint moves an SVG point and the replay button posts oll:play", async () => {
  await reviewWidgets(inspectLesson(Buffer.from(source)), root, "animated");
  const report = readJson(join(root, "animated.json"));
  expect(report.errors).toEqual([]);
  expect(report.widgets.map(entry => entry.progressAnimatedStates)).toEqual([["one"], ["one"]]);
});

const onlyTwo = html.replace('state === "one" &&', 'state === "two" &&');

it.each([0, 0.5, 1])("rejects vertical SVG clipping only at progress %s", async progress => {
  const lesson = inspectLesson(Buffer.from(source));
  lesson.widgets[0].html = html.replace('setAttribute("cx"', 'setAttribute("cy"')
    .replace("progress === 0.5", "progress === " + progress);
  await expect(reviewWidgets(lesson, root, "vertical")).rejects.toThrow("Widget layout");
});

it("also checks a later state targeted by lesson.parameter.set", async () => {
  const lesson = structuredClone(authoring);
  lesson.steps[0].beats[0].actions[0].content.html = onlyTwo;
  lesson.steps[0].beats.push({ key: "next", say: "两个。", actions: [{ do: "set", target: "counter.state", value: "two" }] });
  const events = normalizeAuthoringLesson(lesson, { lessonId: "count", boardId: "board", baseRevision: 0 });
  await reviewWidgets(inspectLesson(Buffer.from(events.map(event => JSON.stringify(event)).join("\n"))), root, "later");
  expect(readJson(join(root, "later.json")).widgets[0].progressAnimatedStates).toEqual(["two"]);
});

it.each([
  ["static", counterHtml(false)],
  ["non-visual circle x", html.replace('setAttribute("cx"', 'setAttribute("x"')],
  ["format-only", html.replace('? "50" : "10"', '? "10.00" : "10"')],
  ["unreachable", onlyTwo],
  ["text-only", counterHtml(false).replace("value.textContent = slider.value;\n    ", "value.textContent = String(e.data.progress);\n    ")],
  ["endpoint-only", html.replace("progress === 0.5", "progress === 1")],
])("rejects %s changes without reachable SVG motion at the midpoint", async (id, markup) => {
  const lesson = inspectLesson(Buffer.from(source));
  lesson.widgets[0].html = markup;
  await expect(reviewWidgets(lesson, root, id)).rejects.toThrow("no reachable SVG animation at the midpoint");
  expect(readJson(join(root, id + ".json")).widgets[0].progressAnimatedStates).toEqual([]);
});

it.each([
  ["missing", html.replace('<button id="play" type="button">播放</button>', '<span id="play">播放</span>')],
  ["hidden", html.replace("<button", '<button style="display:none"')],
  ["escaped, hidden", html.replace("oll:play", "oll\\x3aplay").replace("<button", '<button style="display:none"')],
  ["inert", html.replace('addEventListener("click"', 'addEventListener("change"')],
])("rejects the %s replay button", async (id, markup) => {
  const lesson = inspectLesson(Buffer.from(source));
  lesson.widgets[0].html = markup;
  await expect(reviewWidgets(lesson, root, id)).rejects.toThrow("No visible widget button posted a valid oll:play");
});

it("fails review when a replay button posts oll:error alongside a valid oll:play", async () => {
  const lesson = inspectLesson(Buffer.from(source));
  lesson.widgets[0].html = html.replace('parent.postMessage({type:"oll:play"',
    'parent.postMessage({type:"oll:error",v:1,message:"Replay failed"},"*"); $&');
  await expect(reviewWidgets(lesson, root, "broken")).rejects.toThrow("Browser errors during widget review");
  expect(readJson(join(root, "broken.json")).errors).toContain("Widget reported an error");
});

async function fixture() {
  const directory = join(root, course.packId, course.version);
  const { beats } = inspectLesson(Buffer.from(source));
  save(join(directory, "lesson.jsonl"), source);
  await narrate({ beats }, course, directory, "silent-fixture");
  const pin = await buildArchive(course, directory);
  return { pin, archive: Uint8Array.from(readFileSync(join(directory, "archive.ocpack"))) };
}

it("round-trips a canonical widget, validates execution requirements and rejects damaged audio", async () => {
  const { pin, archive } = await fixture();
  const pack = await loadCoursePackArchive(archive);
  expect(pack.archiveSha256).toBe(pin.archiveSha256);
  expect(pack.manifest.requiredCapabilities).toContain("node:sandbox_widget");
  expect(pack.manifest.thumbnail).toBe("thumbnail.svg");
  expect(Buffer.from(pack.files.get("thumbnail.svg")).toString()).toBe(posterSvg(course));
  expect(pack.manifest.grade).toBe("grade-4");
  expect(pack.manifest).not.toHaveProperty("gradeLabel");
  expect(Buffer.from(pack.files.get(pack.manifest.entry)).toString()).toBe(source);
  expect(inspectLesson(pack.files.get(pack.manifest.entry)).widgets[0].html).toBe(html);
  const files = unzipSync(archive);
  const manifest = pack.manifest;
  const [segment] = manifest.narration.segments;
  segment.textSha256 = "0".repeat(64);
  await expect(verifyArchive(zipSync({ ...files, "manifest.json": Buffer.from(JSON.stringify(manifest)) })))
    .rejects.toThrow(/Invalid recording/);
  files[segment.file][0] ^= 1;
  await expect(verifyArchive(zipSync(files))).rejects.toThrow(/DIGEST_MISMATCH/);
});

it("prepares local-only and HTTPS locks with metadata, enforcing bytes and digest without downloads", async () => {
  const { pin } = await fixture();
  const script = join(root, "scripts/prepare-embedded-course-assets.mjs");
  mkdirSync(join(root, "scripts/k12-flagship"), { recursive: true });
  copyFileSync("scripts/k12-flagship/voice-tracks.mjs", join(root, "scripts/k12-flagship/voice-tracks.mjs"));
  copyFileSync("scripts/prepare-embedded-course-assets.mjs", script);
  const path = join(root, "embedded-course-packs.json");
  writeLock(root, [pin]);
  const lock = readJson(path);
  function run(origin, local = true, entry = pin) {
    saveJson(path, { ...lock, sourceOrigin: origin, packs: [entry] });
    return spawnSync(process.execPath, [script, "--web"], { encoding: "utf8", env: {
      OCTOS_WEB_COURSE_PACK_DIR: local ? root : "", OCTOS_EMBEDDED_PACKS_JSON: path,
    } });
  }
  for (const origin of ["local", undefined, "https://example.invalid"]) {
    const result = run(origin);
    expect(result.status, result.stderr).toBe(0);
    const { packs } = readJson(join(root, "public/course-packs/embedded/catalog.json"));
    expect(readJson(join(root, "public/course-packs/embedded", pin.packId, pin.version, "manifest.json")))
      .toMatchObject({ packId: pin.packId, version: pin.version });
    const { voices, ...metadata } = pin;
    expect(packs[0]).toMatchObject(metadata);
    for (const id of ["doudou", "sufei"]) {
      const track = packs[0].voiceTracks[id];
      expect(track.manifestSha256).toBe(voices[id].manifestSha256);
      const folder = join(root, "public", track.manifestUrl, "..");
      expect(sha256(readFileSync(join(folder, "manifest.json")))).toBe(track.manifestSha256);
      const [beat] = readJson(join(folder, "manifest.json")).segments;
      expect(sha256(readFileSync(join(folder, beat.file)))).toBe(beat.sha256);
    }
  }
  const voiceRoot = join(root, course.packId, course.version, "voices");
  const legacy = { ...pin, voices: undefined, defaultTeacher: undefined };
  expect(run("local", true, legacy).status).toBe(0);
  const embedded = join(root, "public/course-packs/embedded");
  expect(readJson(join(embedded, "catalog.json")).packs[0]).not.toHaveProperty("voiceTracks");
  expect(readdirSync(join(embedded, course.packId, course.version))).not.toContain("voices");
  const partial = { ...pin, voices: { doudou: pin.voices.doudou } };
  expect(run("local", true, partial).status).toBe(0);
  expect(readdirSync(join(embedded, course.packId, course.version, "voices"))).toEqual(["doudou"]);
  const unpinned = { ...pin, voices: { doudou: { bytes: pin.voices.doudou.bytes } } };
  expect(run("local", true, unpinned).stderr).toContain("Invalid pinned voice track");
  expect(run("https://example.invalid", false, unpinned).stderr).toContain("Invalid pinned voice track");
  const remote = run("https://example.invalid", false);
  expect(remote.status).toBe(1);
  expect(remote.stderr).toContain("require --web and OCTOS_WEB_COURSE_PACK_DIR");
  const manifestPath = join(voiceRoot, "doudou/manifest.json");
  const original = readFileSync(manifestPath);
  const track = JSON.parse(original);
  delete track.segments[0].sha256;
  const unverified = Buffer.from(JSON.stringify(track));
  save(manifestPath, unverified);
  expect(run("local", true, { ...pin, voices: { doudou: {
    bytes: unverified.length, manifestSha256: sha256(unverified),
  } } }).stderr).toContain("Voice recording changed");
  save(manifestPath, original);
  const clip = join(voiceRoot, "doudou/segments/1.mp3");
  const bytes = readFileSync(clip);
  bytes[0] ^= 1;
  save(clip, bytes);
  expect(run("local").stderr).toContain("Voice recording changed");
  save(clip, bytes.subarray(1));
  expect(run("local").stderr).toContain("Voice recording changed");
  save(join(voiceRoot, "doudou/manifest.json"), "{}");
  expect(run("local").stderr).toContain("Pinned voice manifest changed");
  rmSync(voiceRoot, { recursive: true });
  expect(run("local").status).toBe(1);
  expect(run("local", false).stderr).toContain("require --web");
  expect(run("http://example.invalid").stderr).toContain("HTTPS");
  expect(run("local", true, { ...pin, archiveBytes: 1 }).stderr).toContain("Pinned archive changed");
  expect(run("local", true, { ...pin, archiveSha256: "a".repeat(64) }).stderr).toContain("Pinned archive changed");
});

it("uses the v3 Seed 2.0 request, joins streamed chunks and caches by text and speaker", async () => {
  vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
  const clip = silentClip();
  const response = [clip.subarray(0, 30), clip.subarray(30)].map((bytes, i) =>
    JSON.stringify({ code: i ? 20000000 : 0, data: bytes.toString("base64") })).join("\r\n");
  const request = vi.fn(async () => new Response(response));
  const call = (speaker, text = "请拖动。") => synthesize(text, speaker, root, request);
  expect(await call(TEACHER_VOICES.alan)).toEqual(clip);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://openspeech.bytedance.com/api/v3/tts/unidirectional");
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({ "content-type": "application/json", "X-Api-Key": "mock",
    "X-Api-Request-Id": expect.stringMatching(/^[a-f0-9-]{36}$/u), "X-Api-Resource-Id": "seed-tts-2.0" });
  expect(JSON.parse(init.body)).toEqual({ user: { uid: "byok-client" }, req_params: {
    text: "请拖动。", speaker: TEACHER_VOICES.alan, audio_params: { format: "mp3", sample_rate: 24000 },
    additions: JSON.stringify({ explicit_language: "zh-cn" }),
  } });
  await call(TEACHER_VOICES.alan);
  expect(request).toHaveBeenCalledTimes(1);
  await call(TEACHER_VOICES.doudou);
  await call(TEACHER_VOICES.alan, "再试一次。");
  expect(request).toHaveBeenCalledTimes(3);
});

it("rejects supplier errors without caching partial data or exposing response details", async () => {
  vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
  for (const response of [new Response("", { status: 401 }), new Response('{"code":0,"data":"YQ=="}\n{"code":1}'),
    new Response("private error"), new Response('{"code":0}')]) {
    await expect(synthesize("测试", TEACHER_VOICES.alan, root, async () => response))
      .rejects.toThrow(/^Seed TTS request failed or returned no audio$/u);
  }
});

it("runs the Coach stdin protocol with an isolated environment and keeps the exact artifact", () => {
  vi.stubEnv("GEMINI_API_KEY", "mock");
  vi.stubEnv("OLL_MODEL", "test-model");
  vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
  const bin = join(root, "main.mjs");
  save(bin, `import fs from "node:fs";
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const env = process.env;
    if (process.argv[2] !== "oll_generate_lesson" || !input.sandbox_widgets_enabled || input.language !== "zh-CN"
      || !input.learner_request || env.OLL_PROVIDER !== "gemini" || env.OLL_MODEL !== "test-model"
      || env.OLL_THINKING_LEVEL !== "MEDIUM" || env.OCTOS_LEARN_TTS_API_KEY) process.exit(1);
    fs.writeFileSync("result.jsonl", ${JSON.stringify(source)});
    console.log(JSON.stringify({success:true, files_to_send:["result.jsonl"]}));`);
  generate(course, root, bin);
  expect(readFileSync(join(root, "lesson.jsonl"), "utf8")).toBe(source);
});

it("normalizes final Coach authoring JSON without changing widget HTML or retaining diagnostics", () => {
  vi.stubEnv("GEMINI_API_KEY", "mock");
  vi.stubEnv("OLL_MODEL", "test-model");
  const bin = join(root, "main.mjs");
  save(bin, `import fs from "node:fs";
    fs.writeFileSync("result.octos-lesson.json", JSON.stringify(${JSON.stringify(authoring)}));
    for (const attempt of [1, 2]) console.error("learning-coach: " + JSON.stringify({
      stage: "model-call", status: "started", lesson_plan_attempt: attempt, model: process.env.OLL_MODEL,
      thinking_level: process.env.OLL_THINKING_LEVEL, diagnostic: "private"
    }));
    console.log(JSON.stringify({success:true, files_to_send:["result.part-001.octos-lesson.json","result.octos-lesson.json"]}));`);
  generate(course, root, bin);
  const lesson = inspectLesson(readFileSync(join(root, "lesson.jsonl")));
  expect(lesson.widgets[0].html).toBe(html);
  expect(readJson(join(root, "generation.json"))).toEqual({
    calls: 2, repairs: 1, medium: true, sections: 1, widgetHashes: [sha256(html)],
  });
});

it("invalidates generation on model, Coach version or entry changes without recording secrets", () => {
  const bin = join(root, "main.mjs");
  const coach = `import fs from "node:fs";
    fs.writeFileSync("result.jsonl", ${JSON.stringify(source)});
    console.log(JSON.stringify({success:true, files_to_send:["result.jsonl"]}));`;
  save(bin, coach);
  saveJson(join(root, "package.json"), { version: "1.0.0" });
  const invoke = (model, key) => {
    const run = spawnSync(process.execPath, [
      "scripts/k12-flagship/build-course-packs.mjs", "--stage", "generate", "--only", course.packId,
      "--coach-bin", bin, "--resume", "--max-attempts", "4", "--out-dir", root,
    ], { encoding: "utf8", env: { PATH: process.env.PATH, OLL_MODEL: model, GEMINI_API_KEY: key } });
    expect(run.status, run.stderr).toBe(0);
    const ledger = readFileSync(join(root, "pipeline-status.json"), "utf8");
    for (const value of [key, model, root]) expect(ledger).not.toContain(value);
    return run.stdout;
  };
  expect(invoke("model-a", "fake-first")).toContain("generate OK");
  expect(invoke("model-a", "fake-second")).toBe("");
  expect(invoke("model-b", "fake-second")).toContain("generate OK");
  saveJson(join(root, "package.json"), { version: "1.1.0" });
  expect(invoke("model-b", "fake-second")).toContain("generate OK");
  save(bin, coach + "\n");
  expect(invoke("model-b", "fake-second")).toContain("generate OK");
});

it("resumes verified outputs, rerolls one lesson, and fails closed for missing fixtures", () => {
  const map = join(root, "map.json");
  const fixture = join(root, "fixture.jsonl");
  save(fixture, source);
  saveJson(map, { [course.packId]: { jsonl: "fixture.jsonl" } });
  const invoke = (...args) => spawnSync(process.execPath, [
    "scripts/k12-flagship/build-course-packs.mjs", "--stage", "generate",
    "--offline-fixture-map", map, "--out-dir", root, ...args,
  ], { encoding: "utf8", env: { PATH: process.env.PATH } });
  const select = ["--only", course.packId];
  expect(invoke(...select).status).toBe(0);
  expect(invoke(...select, "--resume").stdout).toBe("");
  expect(invoke("--reroll", course.packId).stdout).toContain("generate OK");
  expect(invoke("--all").stderr).toContain("Missing fixture");
  expect(invoke(...select, "--tts-provider", "doubao").status).toBe(1);
  const ledger = readJson(join(root, "pipeline-status.json"));
  expect(ledger.packs[course.packId]).toMatchObject({ attempts: 1, stage: "generate", status: "complete" });
});

it("caches all three speakers independently and packages only the default in the archive", async () => {
  vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
  const input = join(root, "input");
  const output = join(root, course.packId, course.version);
  save(join(input, "lesson.jsonl"), source);
  const request = vi.fn(async (_url, init) => {
    const speaker = JSON.parse(init.body).req_params.speaker;
    const data = silentClip(1 + Object.values(TEACHER_VOICES).indexOf(speaker)).toString("base64");
    return Response.json({ code: 0, data });
  });
  const lesson = inspectLesson(Buffer.from(source));
  for (let i = 0; i < 2; i++) await narrate(lesson, course, input, "doubao", root, undefined, request);
  expect(request.mock.calls.map(([, init]) => JSON.parse(init.body).req_params.speaker)).toEqual(Object.values(TEACHER_VOICES));
  const pin = await buildArchive(course, input, output);
  expect(pin.defaultTeacher).toBe("alan");
  const pack = await verifyArchive(readFileSync(join(output, "archive.ocpack")));
  expect(pack.manifest.narration.voiceId).toBe(TEACHER_VOICES.alan);
  expect([...pack.files.keys()].some(path => path.startsWith("voices/"))).toBe(false);
  const timings = new Set([pack.manifest.narration.segments[0].durationMs]);
  for (const teacherId of ["doudou", "sufei"]) {
    const folder = join(output, "voices", teacherId);
    const manifest = readFileSync(join(folder, "manifest.json"));
    expect(pin.voices[teacherId]).toEqual({ manifestSha256: sha256(manifest), bytes: manifest.length });
    const track = JSON.parse(manifest);
    expect(track).toMatchObject({ schemaVersion: 1, teacherId, voiceId: TEACHER_VOICES[teacherId] });
    const [segment] = track.segments;
    const path = join(folder, "segments/1.mp3");
    const data = readFileSync(path);
    expect(segment).toEqual({ beatId: lesson.beats[0].beatId, textSha256: lesson.beats[0].textSha256,
      file: "segments/1.mp3", bytes: data.length, sha256: sha256(data), durationMs: durationMs(path) });
    timings.add(segment.durationMs);
  }
  expect(timings.size).toBe(3);
  save(join(input, "voices/sufei/segments/1.mp3"), "damaged");
  await expect(buildArchive(course, input, output)).rejects.toThrow(/Voice recording changed/);
});

it("publishes only decodable TTS responses and retries after corrupt audio", async () => {
  vi.stubEnv("OCTOS_LEARN_TTS_API_KEY", "mock");
  const clip = silentClip();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 0, data: "YQ==" }))
    .mockResolvedValueOnce(Response.json({ code: 0, data: clip.toString("base64") }));
  const call = () => synthesize("测试", TEACHER_VOICES.alan, root, request);
  await expect(call()).rejects.toThrow();
  expect(readdirSync(root)).toEqual([]);
  expect(await call()).toEqual(clip);
  expect(await call()).toEqual(clip);
  expect(request).toHaveBeenCalledTimes(2);
});

function resumeFixture(script = "scripts/k12-flagship/build-course-packs.mjs") {
  const map = join(root, "map.json");
  save(join(root, "fixture.jsonl"), source);
  saveJson(map, { [course.packId]: { jsonl: "fixture.jsonl" } });
  return (stage = "all") => spawnSync(process.execPath, [
    script, "--stage", stage, "--resume", "--only", course.packId,
    "--offline-fixture-map", map, "--out-dir", root,
  ], { encoding: "utf8", env: {
    PATH: process.env.PATH, TMPDIR: root, HOME: process.env.HOME,
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
  } });
}

it("resumes a pure component pack using the native screenshot and review digest", () => {
  const invoke = resumeFixture();
  save(join(root, "fixture.jsonl"), jsonl(lessonWith(fraction)));
  const build = invoke();
  expect(build.status, build.stderr).toBe(0);
  expect(build.stdout).toContain("pack OK");
  const resume = invoke();
  expect(resume.status, resume.stderr).toBe(0);
  expect(resume.stdout).toBe("");
});

function copyPipeline() {
  copyFileSync("package.json", join(root, "package.json"));
  const scripts = "scripts/k12-flagship";
  const copy = join(root, scripts);
  mkdirSync(copy, { recursive: true });
  for (const file of readdirSync(scripts)) {
    if (file === "syllabus.json" || (file.endsWith(".mjs") && !file.endsWith(".test.mjs"))) {
      copyFileSync(join(scripts, file), join(copy, file));
    }
  }
  return copy;
}

it("resumes across syllabus reordering and upgrades both order-hashed ledgers without generating", () => {
  const copy = copyPipeline();
  const invoke = resumeFixture(join(copy, "build-course-packs.mjs"));
  const path = join(root, "pipeline-status.json");
  const run = () => {
    const result = invoke("generate");
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  };
  expect(run()).toContain("generate OK");
  const ledger = readJson(path);
  const state = ledger.packs[course.packId];
  const current = state.done.generate;
  saveJson(join(copy, "syllabus.json"), [{ ...course, order: 47 }]);
  expect(run()).toBe("");
  const adapter = sha256(readFileSync(join(copy, "generate.mjs")));
  const ollVersion = readJson("node_modules/octos-lesson-language/package.json").version;
  const input = sha256(source);
  for (const [order, config] of [[1, { adapter }], [26, { ollVersion, adapter }]]) {
    state.done.generate = sha256(sha256(JSON.stringify([{ ...course, order }, config, input])) + input);
    expect(state.done.generate).not.toBe(current);
    saveJson(path, ledger);
    expect(run()).toBe("");
    expect(readJson(path).packs[course.packId]).toMatchObject({ attempts: 1, done: { generate: current } });
  }
  saveJson(join(copy, "syllabus.json"), [{ ...course, learnerRequest: "changed" }]);
  expect(run()).toContain("generate OK");
});

it("reruns only offline QA and packing when the OLL pin or validation code changes", () => {
  const copy = copyPipeline();
  const invoke = resumeFixture(join(copy, "build-course-packs.mjs"));
  const pin = sha => saveJson(join(root, "package.json"), {
    dependencies: { "octos-lesson-language": "github:example/oll#" + sha },
  });
  const run = () => {
    const result = invoke();
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim().split("\n").filter(Boolean).map(line => line.split(" ")[1]);
  };
  pin("a".repeat(40));
  expect(run()).toEqual(["generate", "qa", "tts", "pack"]);
  expect(run()).toEqual([]);
  pin("b".repeat(40));
  expect(run()).toEqual(["qa", "pack"]);
  for (const file of ["lesson.mjs", "qa-pack.mjs", "native-review.mjs"]) {
    const path = join(copy, file);
    save(path, readFileSync(path, "utf8") + "\n");
    expect(run()).toEqual(["qa", "pack"]);
  }
  expect(run()).toEqual([]);
});

it("recreates a missing lock from completed pins on an entirely cached resume", () => {
  const invoke = resumeFixture();
  const build = invoke();
  expect(build.status, build.stderr).toBe(0);
  const path = join(root, "embedded-course-packs.json");
  const { snapshotId, packs } = readJson(path);
  expect(packs).toHaveLength(1);
  rmSync(path);
  const resumed = invoke();
  expect(resumed.status, resumed.stderr).toBe(0);
  expect(resumed.stdout).toBe("");
  expect(readJson(path)).toMatchObject({ snapshotId, packs, sourceOrigin: "local" });
});

it("removes a stale pin when a prerequisite fails and restores it on a successful resume", () => {
  const invoke = resumeFixture();
  const pins = () => readJson(join(root, "embedded-course-packs.json")).packs;
  const build = invoke("all");
  expect(build.status, build.stderr).toBe(0);
  expect(pins()).toHaveLength(1);
  const lesson = join(root, course.packId, course.version, "lesson.jsonl");
  save(lesson, "changed");
  expect(invoke("pack").stderr).toContain("Missing or changed prerequisite: generate");
  expect(pins()).toEqual([]);
  expect(readJson(join(root, "pipeline-status.json")).packs[course.packId]).not.toHaveProperty("pin");
  save(lesson, source);
  expect(invoke("pack").status).toBe(0);
  expect(pins()).toHaveLength(1);
});
