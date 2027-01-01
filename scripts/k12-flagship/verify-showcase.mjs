// Run after --web preparation. Catalog, thumbnails, app, board and archive are served as built.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";
import { readJson, saveJson, sha256, visualScenarios } from "./lesson.mjs";
import { verifyArchive } from "./pack-ocpack.mjs";
import { drag, launchReviewBrowser, monitor } from "./qa-pack.mjs";

function observeAudio() {
  // Tie the source that actually starts to the MP3 passed to the decoder.
  // A network request alone cannot distinguish playback from a fallback.
  window.clips = [];
  const digests = new WeakMap();
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
    const hash = crypto.subtle.digest("SHA-256", bytes).then(data =>
      Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, "0")).join(""));
    const result = decode.call(this, bytes, ...args);
    result.then(buffer => digests.set(buffer, hash), () => {});
    return result;
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args);
    if (this.buffer?.duration > 0.1 && this.context.state === "running") {
      window.playedSeconds = this.buffer.duration;
      window.playedClip = this;
      window.playedHash = digests.get(this.buffer);
      window.clips.push({ hash: window.playedHash, seconds: this.buffer.duration, rate: this.playbackRate });
    }
    return result;
  };
}

async function replay(button) {
  // Opening a pack can already start the first clip. Measure only this replay.
  await button.evaluate(el => el.addEventListener("click", () => {
    window.clips = [];
    window.playedSeconds = 0;
  }, { capture: true, once: true }));
  await button.click();
  await button.page().waitForFunction(() => window.playedSeconds > 0.1);
}

// Exercise one whole lesson with a missing second MP3. Inspect what actually
// reached Web Audio, including the recovery to the chosen teacher on beat 3.
async function checkCompletion(page, pack, voice, visual) {
  const { segments } = voice;
  const timeout = 30_000 + segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  const opacities = [];
  if (pack.manifest.packId === "g10-sine-transform") {
    const marks = pack.events.flatMap(event => event.step?.beats ?? [])
      .flatMap(beat => Object.values(beat.stage).flat()).filter(action => action.op === "math.mark");
    assert.ok(marks.length);
    for (const { mark } of marks) {
      await page.locator(`[data-nodes="${mark.target.node_id}"] .math-mark`).first().waitFor({ timeout });
      // Include spotlight transitions on the parent card.
      const opacity = await visual.evaluate(frame => {
        let opacity = 1;
        for (let el = frame; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
        return opacity;
      });
      assert.equal(opacity, 1, mark.target.node_id);
      opacities.push(opacity);
    }
  }
  await page.getByRole("button", { name: "下一 OLL Beat", disabled: true }).waitFor({ timeout });
  const clips = await page.evaluate(() => Promise.all(window.clips.map(async clip => ({
    hash: await clip.hash, durationMs: Math.round(clip.seconds * 1000), rate: clip.rate.value,
  }))));
  assert.equal(clips.length, segments.length);
  for (const [index, clip] of clips.entries()) {
    const fallback = index === 1;
    const segment = fallback ? pack.manifest.narration.segments[index] : segments[index];
    assert.equal(clip.hash, fallback ? sha256(pack.files.get(segment.file)) : segment.sha256, segment.beatId);
    assert.ok(Math.abs(clip.durationMs - segment.durationMs) < 2, segment.beatId);
    assert.equal(clip.rate, 2, segment.beatId);
  }
  return { clips, opacities };
}

// These two lessons also invite students to manipulate the figure itself.
// Drag through the base extension or to the completed dissection.
async function dragFigure(page, frame, packId) {
  const curtain = packId === "g5-sliding-curtain";
  if (!curtain && packId !== "g8-pythagorean-dissection") return;
  const range = frame.locator('input[type="range"]:visible').first();
  const figure = frame.locator("svg:visible").first();
  const box = await figure.boundingBox();
  const from = await range.inputValue();
  const before = await figure.innerHTML();
  const y = box.y + box.height * (curtain ? 0.33 : 0.5);
  await page.mouse.move(box.x + box.width * 0.32, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (curtain ? 0.84 : 0.58), y, { steps: 14 });
  await page.mouse.up();
  const to = await range.inputValue();
  assert.notEqual(from, to);
  assert.notEqual(await figure.innerHTML(), before);
  return { from, to };
}

const review = process.argv[2] || "scratch";
const embedded = "public/course-packs/embedded";
const { packs } = readJson(join(embedded, "catalog.json"));
const selected = process.argv[3] ? packs.filter(pack => pack.packId === process.argv[3]) : packs;
assert.ok(selected.length, "No matching prepared course");
const fullCourse = selected.find(pack => pack.packId === "g10-sine-transform") ?? selected[0];
const stages = { primary: "小学", middle: "初中", high: "高中" };
const server = await createServer({
  logLevel: "error",
  server: { host: "127.0.0.1", port: 30000 + Math.floor(Math.random() * 20000), strictPort: true, hmr: false },
});
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await launchReviewBrowser();
  const results = [];
  const teachers = [["doudou", "窦鸢"], ["sufei", "苏绯"], ["alan", "阿澜"]];
  let viewport = 0;
  for (const [width, height, deviceScaleFactor] of [[390, 844, 1], [844, 390, 1], [960, 540, 4], [1280, 860, 2]]) {
    const page = await browser.newPage({ locale: "zh-CN", viewport: { width, height }, deviceScaleFactor, serviceWorkers: "block" });
    const errors = monitor(page);
    const requests = [];
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      if (path.includes("/voices/")) requests.push([path, response.status()]);
    });
    page.setDefaultTimeout(15000);
    const api = {
      "/api/auth/status": { bootstrap_mode: false, email_login_enabled: true },
      "/api/trial/status": { enabled: false, active: false },
      "/api/learn/course-packs": { schemaVersion: 1, generatedAt: "local", packs },
    };
    const missingClip = fullCourse.voiceTracks.doudou.manifestUrl.replace(/manifest\.json$/u, "segments/2.mp3");
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin + "/" === origin) {
        if (width === 1280 && url.pathname === missingClip) return route.fulfill({ status: 204 });
        if (!url.pathname.startsWith("/api/")) return route.continue();
        if (api[url.pathname]) return route.fulfill({ json: api[url.pathname] });
      }
      errors.push("Unexpected request: " + url.pathname);
      return route.abort();
    });
    await page.addInitScript(observeAudio);
    const cards = page.locator(".showcase-grid a");
    const filter = (group, name) => page.getByRole("group", { name: group, exact: true })
      .getByRole("button", { name, exact: true }).click();
    try {
      await page.goto(origin);
      await cards.first().waitFor();
      assert.equal(await cards.count(), packs.length);
      await filter("学科", "数学");
      assert.equal(await cards.count(), packs.length);
      assert.ok(await page.evaluate(() => [...document.querySelectorAll("html,body,.course-launcher,.showcase,.showcase-grid")]
        .every(el => el.scrollWidth <= el.clientWidth + 1)));
      const picker = page.getByRole("group", { name: "选择陪学老师" });
      for (const [id, name] of teachers) {
        const button = picker.getByRole("button", { name });
        assert.ok((await button.locator("img").getAttribute("src")).endsWith("/" + id + "/portrait.webp"));
      }
      assert.equal(await cards.locator("p").count(), packs.length);
      assert.equal(await cards.getByText("开始互动").count(), packs.length);
      assert.equal(await cards.getByText("热门").count(), packs.filter(p => p.featured).length);
      if (width === 390 || width === 1280) {
        await page.locator(".showcase").evaluate(el => el.scrollIntoView({ block: el.clientHeight > innerHeight ? "start" : "center" }));
        await page.locator(".showcase img").evaluateAll(images => Promise.all(images.map(img => {
          img.loading = "eager";
          return img.decode();
        })));
        await page.screenshot({ animations: "disabled", path: join(review, width === 1280 ? "showcase.png" : "showcase-phone.png") });
      }
      const cases = selected.flatMap((course, i) =>
        (width === 1280 ? teachers : [teachers[(i + viewport) % teachers.length]])
          .map(([teacherId, name]) => ({ course, teacherId, name })));
      for (const { course, teacherId, name } of cases) {
        await picker.getByRole("button", { name }).click();
        assert.equal(await page.evaluate(() => localStorage.getItem("octos-learn-teacher")), teacherId);
        requests.length = 0;
        const { packId, gradeStage, gradeLabel, version } = course;
        await filter("学段", stages[gradeStage]);
        assert.equal(await cards.count(), packs.filter(p => p.gradeStage === gradeStage).length);
        await filter("年级", gradeLabel);
        assert.equal(await cards.count(), packs.filter(p => p.grade === course.grade).length);
        const card = page.locator('.showcase-grid a[href*="/course/' + packId + '?"]');
        assert.ok((await card.innerText()).includes(gradeLabel));
        const pack = await verifyArchive(readFileSync(join(embedded, packId, version, "archive.ocpack")));
        assert.equal(pack.archiveSha256, course.archiveSha256);
        const image = card.locator("img");
        await image.scrollIntoViewIfNeeded();
        assert.ok(await image.evaluate(async img => {
          await img.decode();
          return img.src.endsWith("/files/thumbnail.svg") && img.naturalWidth === 1200 && img.naturalHeight === 675;
        }));
        assert.deepEqual(readFileSync(join(embedded, packId, version, "files/thumbnail.svg")),
          Buffer.from(pack.files.get(pack.manifest.thumbnail)));
        assert.equal(await card.locator("p").textContent(), course.description);
        const voice = teacherId === "alan" ? pack.manifest.narration
          : readJson(join(embedded, packId, version, "voices", teacherId, "manifest.json"));
        await card.click();
        await page.waitForURL(url => url.pathname === "/board" && url.searchParams.get("course-pack") === packId);
        if (width === 390) await page.getByText(/横屏观看.*互动控件/u).click();
        const controls = page.getByTestId("oll-controls");
        await replay(controls.getByRole("button", { name: "重新播放 OLL 课程" }));
        // This check observes the opening clip. A mixed lesson may introduce
        // its first widget much later, after the clip and its caption are gone.
        const { firstVisual } = visualScenarios(pack.events);
        const widget = firstVisual.kind === "sandbox_widget";
        const cardArt = page.locator(`.board-node[data-id="${firstVisual.id}"]`);
        const visual = cardArt.locator(widget ? "iframe.sandbox-widget-frame:visible" : "svg:visible").first();
        await visual.waitFor();
        const caption = page.locator(".octos-teacher-caption");
        await caption.waitFor();
        let movement, figureDrag;
        if (widget) {
          const frame = visual.contentFrame();
          // Choice buttons can be hidden until a later beat. At the opening clip
          // inspect their whole panel. Per-state clicks are covered by reviewWidgets.
          await frame.locator('input[type="range"], button, input[type="button"]').first().waitFor({ state: "attached" });
          const hasRange = await frame.locator('input[type="range"]').count();
          const target = hasRange ? frame.locator('input[type="range"]:visible').first() : frame.locator("body");
          await target.waitFor();
          const bounds = await target.boundingBox();
          const panel = await caption.boundingBox();
          assert.ok(bounds.y + bounds.height <= panel.y || bounds.x + bounds.width <= panel.x,
            "Narration covers widget " + (hasRange ? "slider" : "panel") + ": " + JSON.stringify({ bounds, panel }));
          if (hasRange) {
            movement = await drag(page, frame);
            figureDrag = await dragFigure(page, frame, packId);
          }
        } else {
          assert.ok(await visual.locator("path,rect,line,circle,polygon,polyline,ellipse,use,text").count(), "Empty native picture");
        }
        assert.equal(await page.getByText(/API Key|未配置|配置语音|登录账号/u).count(), 0);
        assert.equal(await page.locator(".learning-error,.learning-runtime-warning").count(), 0);
        const seconds = await page.evaluate(() => window.playedSeconds);
        const clipHash = await page.evaluate(() => window.playedHash);
        assert.equal(clipHash, teacherId === "alan"
          ? sha256(pack.files.get(voice.segments[0].file)) : voice.segments[0].sha256);
        const durationMs = voice.segments[0].durationMs;
        assert.ok(Math.abs(seconds * 1000 - durationMs) < 2, JSON.stringify({ teacherId, seconds, durationMs, requests }));
        const portrait = page.locator(".octos-teacher-avatar .teacher-portrait");
        assert.equal(await portrait.getAttribute("data-teacher"), teacherId);
        assert.ok(await portrait.locator("img[data-active]").evaluate(img => img.naturalWidth > 0));
        const base = "/course-packs/embedded/" + packId + "/" + version + "/voices/" + teacherId + "/";
        if (teacherId === "alan") assert.deepEqual(requests, []);
        else {
          for (const file of ["manifest.json", "segments/1.mp3"]) {
            assert.ok(requests.some(([url, status]) => url === base + file && status === 200), JSON.stringify(requests));
          }
          assert.ok(requests.every(([url]) => url.startsWith(base)));
        }
        if (width === 1280) {
          await page.mouse.move(5, 5);
          await page.screenshot({ animations: "disabled", path: join(review, packId + "-" + teacherId + ".png") });
        }
        await page.getByLabel("播放速度").selectOption("2");
        await page.waitForFunction(() => window.playedClip.playbackRate.value === 2);
        const fullPlayback = width === 1280 && course === fullCourse && teacherId === "doudou"
          ? await checkCompletion(page, pack, voice, visual) : undefined;
        if (fullPlayback && voice.segments.length > 1) {
          assert.ok(requests.some(([path, status]) => path === missingClip && status === 204));
        }
        const result = { packId, teacherId, durationMs, clipHash, fullPlayback, requests: [...requests], width, height,
          deviceScaleFactor, seconds, movement, figureDrag, segments: pack.manifest.narration.segments.length };
        results.push(result);
        console.log(result);
        await page.goto(origin);
        await cards.first().waitFor();
        await filter("学科", "数学");
      }
      await page.evaluate(() => localStorage.setItem("octos-locale", "en-US"));
      await page.reload();
      await page.getByRole("group", { name: "Choose your teacher" }).waitFor();
      assert.equal(await cards.getByText("Start interacting").count(), packs.length);
      assert.ok(await cards.evaluateAll(links => links.every(link =>
        link.scrollWidth <= link.clientWidth + 1 && !/[一-鿿]/u.test(link.innerText))));
      assert.ok(await page.locator(".course-teachers button").evaluateAll(buttons =>
        buttons.every(button => button.scrollWidth <= button.clientWidth + 1)));
      if (width === 1280 && packs.length > 1) {
        // A nonempty published catalog can withdraw an embedded course.
        api["/api/learn/course-packs"].packs = packs.slice(1);
        await page.reload();
        await page.waitForFunction(count => document.querySelectorAll(".showcase-grid a").length === count, packs.length - 1);
        assert.equal(await page.locator(`.showcase-grid a[href*="/course/${packs[0].packId}?"]`).count(), 0);
      }
      viewport++;
      assert.deepEqual(errors, []);
      console.log(width, height, deviceScaleFactor, "OK");
    } catch (error) {
      console.error(errors, page.url());
      await page.screenshot({ animations: "disabled", path: join(review, "failure.png") });
      throw error;
    } finally {
      await page.close();
    }
  }
  await checkSignedIn(browser, origin, teachers);
  saveJson(join(review, "showcase-review.json"), results);
} finally {
  await browser?.close();
  await server.close();
}

// Exercise the signed-in library and reopen the same installed archive. No
// account, history, voice or other service request leaves the test browser.
async function checkSignedIn(browser, origin, teachers) {
  const page = await browser.newPage({ locale: "zh-CN", serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const course = selected[0];
  const root = join(embedded, course.packId, course.version);
  const pack = await verifyArchive(readFileSync(join(root, "archive.ocpack")));
  const unexpected = [];
  let downloads = 0;
  const profile = { id: "fixture", name: "Learner" };
  const api = {
    "/api/auth/status": { bootstrap_mode: false, email_login_enabled: true },
    "/api/auth/me": { user: { ...profile, email: "learner@example.test" },
      portal: { accessible_profiles: [profile], home_profile_id: profile.id, can_access_admin_portal: false } },
    "/api/my/profile": { ...profile, config: { llm: { primary: { family_id: "", model_id: "" } } } },
    "/api/learn/course-packs": { schemaVersion: 1, generatedAt: "fixture", packs },
  };
  await page.addInitScript(observeAudio);
  await page.addInitScript(() => {
    localStorage.setItem("octos_session_token", "offline-fixture");
    localStorage.setItem("selected_profile", "fixture");
    localStorage.setItem("octos-learn:setup-skipped:fixture", "yes");
  });
  await page.routeWebSocket("**/*", socket => socket.close());
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (url.origin + "/" !== origin) {
      unexpected.push(path);
      return route.abort();
    }
    if (path.endsWith("archive.ocpack")) downloads++;
    if (!path.startsWith("/api/")) return route.continue();
    if (path !== "/api/voice/readiness" && /tts|speech|voice|rpc/iu.test(path)) unexpected.push(path);
    return route.fulfill({ status: api[path] ? 200 : 503, json: api[path] ?? {} });
  });
  try {
    for (const [id, name] of teachers) {
      await page.goto(origin + "?collection=other");
      await page.getByRole("group", { name: "选择陪学老师" }).getByRole("button", { name }).click();
      const card = page.locator(".course-launcher-card").filter({ hasText: course.title });
      if (id === "doudou") await card.getByRole("button", { name: "开始互动", exact: true }).click();
      else await card.getByRole("link", { name: "预览", exact: true }).click();
      await page.waitForURL(url => url.pathname === "/board");
      await replay(page.getByRole("button", { name: "重新播放 OLL 课程" }));
      const voice = id === "alan" ? pack.manifest.narration : readJson(join(root, "voices", id, "manifest.json"));
      const durationMs = voice.segments[0].durationMs;
      assert.equal(await page.locator(".octos-teacher-avatar .teacher-portrait").getAttribute("data-teacher"), id);
      assert.ok(Math.abs(await page.evaluate(() => window.playedSeconds) * 1000 - durationMs) < 2);
      await page.getByLabel("播放速度").selectOption("2");
      await page.waitForFunction(() => window.playedClip.playbackRate.value === 2);
      console.log("Signed-in playback OK", id, durationMs);
    }
    assert.deepEqual(unexpected, []);
    assert.equal(downloads, 1);
  } catch (error) {
    console.error(page.url(), unexpected);
    await page.screenshot({ path: join(review, "signed-in-failure.png") });
    throw error;
  } finally {
    await page.close();
  }
}
