import { showcaseCatalog, showcaseEntry } from "../src/test/showcase-catalog";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProductServer } from "../services/product-server.mjs";
import { TrialStore } from "../services/byok/trial-store.mjs";
import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, locale: "zh-CN" });

// Default runs exercise the real reader, parity check and board with a tracked
// pack. Release validation can opt into all nine externally supplied archives.
const useRelease = process.env.OCTOS_TEST_RELEASE_SHOWCASE === "1";
const archive = readFileSync("src/learning/course-pack/fixtures/physics-smoke-0.0.1.ocpack");
const thumbnail = Buffer.from(unzipSync(archive)["thumbnail.svg"]);
const catalog = showcaseCatalog();
catalog.packs[5] = {
  ...showcaseEntry("physics-smoke", "0.0.1"), gradeStage: "high", subject: "physics", featured: true,
  archiveBytes: archive.length, archiveSha256: createHash("sha256").update(archive).digest("hex"),
};

test.beforeEach(async ({ page }) => {
  if (!useRelease) {
    await page.route("**/course-packs/embedded/catalog.json", route => route.fulfill({ json: catalog }));
    await page.route("**/course-packs/embedded/**/files/thumbnail.svg", route => route.fulfill({ body: thumbnail, contentType: "image/svg+xml" }));
    await page.route("**/course-packs/embedded/physics-smoke/0.0.1/archive.ocpack", route => route.fulfill({ body: archive }));
  }
  await page.route(url => url.pathname.startsWith("/api/"), route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/auth/status", route => route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true } }));
  await page.route("**/api/learn/course-packs", route => route.fulfill({
    json: { schemaVersion: 1, generatedAt: "2026-09-30T00:00:00Z", packs: [] },
  }));
  await page.route("**/api/trial/status", route => route.fulfill({ json: { enabled: false, active: false } }));
});

async function fits(page: Page) {
  expect(await page.evaluate(() => [...document.querySelectorAll("html, body, .course-launcher, .learning-workspace")]
    .every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
}

for (const [width, height, dpr] of [[390, 844, 1], [844, 390, 1], [960, 540, 4], [1280, 860, 1]]) {
  test.describe(`${width} × ${height} DPR ${dpr}`, () => {
    test.use({ viewport: { width, height }, deviceScaleFactor: dpr });
    test("guest catalog and playback", async ({ page }) => {
      const unexpected: string[] = [];
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/api/") && !["/api/auth/status", "/api/learn/course-packs", "/api/trial/status"].includes(path)) unexpected.push(path);
      });
      expect(await page.evaluate(() => window.devicePixelRatio)).toBe(dpr);
      await page.goto("/");
      const cards = page.locator(".showcase-grid a");
      await expect(cards).toHaveCount(9);
      await fits(page);
      if (width === 390) expect(await cards.first().evaluate(el => el.clientWidth)).toBeGreaterThan(320);
      const stages = page.getByRole("group", { name: "学段" });
      await stages.getByText("小学").tap();
      await expect(cards).toHaveCount(0);
      await expect(page.getByText(/敬请期待/)).toBeVisible();
      await stages.getByText("初中").tap();
      await expect(cards).toHaveCount(3);
      await page.getByRole("group", { name: "学科" }).getByText("数学").tap();
      await expect(cards.first()).toHaveAttribute("href", /^\/course\/linear-.+\?version=/u);
      await page.locator(".academy-resume-link").tap();
      await expect(page).toHaveURL(useRelease ? /board\?course-pack=trig-unit-circle-to-sine/ : /board\?course-pack=physics-smoke/);
      const controls = page.getByTestId("oll-controls");
      await expect(controls).toBeVisible();
      await fits(page);
      if (width === 390) {
        await expect(page.locator(".guest-orientation")).not.toContainText("手写");
        await page.getByText(/横屏观看.*互动控件/).tap();
      }
      else await expect(page.getByText(/横屏观看/)).toBeHidden();
      await controls.getByRole("button", { name: "重新播放 OLL 课程" }).tap();
      await expect(page.locator(".board-node").first()).toBeInViewport();
      if (width === 390) {
        // Some courses show the board before narration starts. Wait for the caption before pausing.
        const caption = page.locator(".octos-teacher-caption");
        const outline = page.locator(".oll-course-outline-trigger");
        await expect(caption).toBeInViewport();
        await expect(outline).toBeInViewport();
        const box = await caption.boundingBox();
        const button = await outline.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(width * 0.68);
        expect(box!.x + box!.width).toBeLessThanOrEqual(button!.x);
      }
      await controls.getByRole("button", { name: "暂停 OLL 课程" }).tap();
      const slider = page.locator(".learning-variable-control input:visible").first();
      await expect(slider).toBeInViewport();
      const before = await slider.inputValue();
      await slider.tap();
      await expect(slider).not.toHaveValue(before);
      await page.getByLabel("播放速度").selectOption("1.5");
      await controls.getByRole("button", { name: "播放 OLL 课程", exact: true }).tap();
      await page.getByLabel("打开本课目录").tap();
      await expect(page.getByRole("dialog", { name: "本课目录" })).toBeInViewport();
      await expect(page.locator(".learning-runtime-warning, .learning-error")).toHaveCount(0);
      await expect(page.getByText(/API Key|未配置|配置语音/u)).toHaveCount(0);
      expect(unexpected).toEqual([]);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "问老师" }).tap();
      await expect(page.getByRole("link", { name: "登录账号" })).toBeVisible();
    });
  });
}

test("a recording decode failure leaves readable captions without an alert", async ({ page }) => {
  await page.addInitScript(() => {
    // Pitch-preserving recorded narration now decodes through an audio element.
    const play = HTMLMediaElement.prototype.play;
    HTMLAudioElement.prototype.play = async function () {
      if (!this.src.startsWith("blob:")) return play.call(this);
      document.documentElement.dataset.decodeFailed = String(performance.now());
      throw new DOMException("Invalid recording", "NotSupportedError");
    };
  });
  await page.goto("/");
  await page.locator(".academy-resume-link").tap();
  await page.getByRole("button", { name: "重新播放 OLL 课程" }).tap();
  const caption = page.locator(".octos-teacher-caption-content");
  await expect(page.locator("html")).toHaveAttribute("data-decode-failed", /.+/);
  await expect(caption).toBeVisible();
  const text = await caption.innerText();
  await page.waitForFunction(() => performance.now() - Number(document.documentElement.dataset.decodeFailed) >= 1500);
  await expect(caption).toHaveText(text);
  await expect(page.locator(".learning-error")).toHaveCount(0);
});

test("a public-only collection entry keeps its exact version and mode through login", async ({ page }) => {
  const packId = "slope-and-intercept";
  for (const [url, version] of [
    ["**/course-packs/embedded/catalog.json", "0.1.1"],
    ["**/api/learn/course-packs", "0.1.2"],
  ]) {
    await page.route(url, route => route.fulfill({
      json: { schemaVersion: 1, generatedAt: "fixture", packs: [showcaseEntry(packId, version)] },
    }));
  }
  await page.goto("/?collection=linear-functions");
  await page.getByRole("button", { name: "开始互动" }).tap();
  await expect(page).toHaveURL(/login\?redirect=/);
  const redirect = new URL(page.url()).searchParams.get("redirect");
  expect(redirect).toBe(`/course/${packId}?version=0.1.2&title=${packId}&mode=learn&collection=linear-functions`);
});

test("unavailable shared versions stay public while blank boards require sign-in", async ({ page }) => {
  await page.goto("/course/physics-smoke?version=9.9.9");
  await expect(page.getByRole("button", { name: "重试" })).toBeVisible();
  await expect(page).toHaveURL(/course\/physics-smoke\?version=9\.9\.9/);
  await page.getByRole("button", { name: "返回首页" }).tap();
  await expect(page.locator(".showcase-grid a")).toHaveCount(9);
  await page.goto("/board");
  await expect(page).toHaveURL(/login\?redirect=%2Fboard/);
});

for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [901, 540], [900, 540], [390, 844]]) {
  test(`guest widget narration stays clear of controls at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      localStorage.setItem("octos-teacher-skin-portrait-introduced", "true");
      localStorage.setItem("octos-teacher-skin", "ocean");
    });
    await page.goto("/tests/fixtures/widget.html?guest");
    const widget = page.locator(".sandbox-widget-frame");
    await expect(widget).toBeVisible();
    const caption = (await page.locator(".octos-teacher-caption").boundingBox())!;
    const trigger = (await page.locator(".oll-course-outline-trigger").boundingBox())!;
    const avatar = await page.locator(".octos-teacher-avatar").boundingBox();
    const frame = (await widget.boundingBox())!;
    expect(caption.x).toBeGreaterThan(0);
    expect(caption.x + caption.width).toBeLessThan(trigger.x);
    expect(frame.y + frame.height).toBeLessThan(caption.y);
    if (width > 900) {
      expect(avatar!.x - caption.x - caption.width).toBeCloseTo(12);
      expect(avatar!.y + avatar!.height).toBe(height - 18);
      expect(trigger.y + trigger.height).toBeLessThan(avatar!.y);
      expect(caption.width).toBe(Math.min(680, width - 230));
      expect(caption.height).toBeLessThanOrEqual(96);
      const bottom = { x: frame.x + frame.width / 2, y: frame.y + frame.height - 4 };
      expect(await page.evaluate(({ x, y }) =>
        document.elementFromPoint(x, y)?.matches(".sandbox-widget-frame"), bottom,
      )).toBe(true);
    } else {
      expect(avatar).toBeNull();
    }
    await page.locator(".oll-course-outline-trigger").click();
    const panel = (await page.locator(".oll-course-outline-panel").boundingBox())!;
    expect(panel.y + panel.height < trigger.y || panel.x + panel.width < trigger.x).toBe(true);
    expect(panel.y + panel.height).toBeLessThanOrEqual(caption.y);
  });
}

for (const [width, height, android] of [[1280, 800, false], [960, 540, true]] as const) {
  test(`signed-in four-line caption clears the widget and controls at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/tests/fixtures/widget.html?signedIn${android ? "&android" : ""}`);
    // The Android host presents the widget's text card instead of running an iframe.
    const widget = page.locator(android ? '[data-widget-status="text"]' : ".sandbox-widget-frame");
    await expect(widget).toBeVisible();
    // Measure after the camera has applied the host insets to the mounted card.
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const caption = page.locator(".octos-teacher-caption");
    const box = (await caption.boundingBox())!;
    const frame = (await widget.boundingBox())!;
    const trigger = (await page.locator(".oll-course-outline-trigger").boundingBox())!;
    await expect(caption.locator("br")).toHaveCount(3);
    expect(box.height).toBeLessThanOrEqual(android ? 44 : 96);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(frame.y + frame.height).toBeLessThan(box.y);
    expect(box.x + box.width).toBeLessThan(trigger.x);
    await expect(caption).toHaveCSS("overflow-y", "auto");
    expect(await caption.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(page.locator(".octos-teacher-halo")).toHaveCSS("pointer-events", "none");
  });
}

test("sandboxed widget receives board state and responds to touch without CSP violations", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (/Content Security Policy|Content-Security-Policy/iu.test(message.text())) errors.push(message.text()); });
  await page.goto("/tests/fixtures/widget.html");
  await expect(page.locator("iframe.sandbox-widget-frame")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(page.locator("iframe.sandbox-widget-frame")).toHaveAttribute("tabindex", "0");
  const widget = page.frameLocator("iframe.sandbox-widget-frame");
  await expect(widget.locator("#value")).toHaveText("1");
  await widget.getByRole("button", { name: "Double" }).tap();
  await expect(widget.locator("#value")).toHaveText("2");
  expect(errors).toEqual([]);
});

test("redeem, refresh status, generate a lesson and clear the trial", async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), "showcase-"));
  const trialDatabasePath = join(dir, "trials.sqlite");
  const store = new TrialStore(trialDatabasePath);
  const code = store.create(3, "showcase");
  store.close();
  const server = createProductServer({
    trialDatabasePath,
    trialEnv: {
      OCTOS_TRIAL_LLM_API_KEY: randomBytes(32).toString("hex"),
      OCTOS_TRIAL_LLM_BASE_URL: "https://supplier.invalid/v1", OCTOS_TRIAL_LLM_MODEL: "fixture",
    },
    supplierFetch: async (_url: string, init: RequestInit) => Response.json({ choices: [{ message: {
      content: JSON.stringify(JSON.parse(JSON.parse(String(init.body)).messages[1].content).answer
        ? { feedback: "先把分子和分母同时除以二。", expected: "1/2", correct: true }
        : { title: "分数", steps: ["把圆分成两份", "每份是二分之一"] }),
    } }] }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test listener");
    const origin = `http://127.0.0.1:${address.port}`;
    await page.route("**/api/trial/*", async route => {
      const request = route.request();
      const response = await fetch(origin + new URL(request.url()).pathname, {
        method: request.method(), body: request.postData(),
        headers: { origin, "content-type": "application/json", cookie: await request.headerValue("cookie") ?? "" },
      });
      const cookie = response.headers.get("set-cookie");
      await route.fulfill({ status: response.status, json: await response.json(), headers: cookie ? { "set-cookie": cookie } : {} });
    });
    await page.goto("/");
    await page.getByRole("button", { name: "输入体验码" }).tap();
    await page.getByPlaceholder("输入体验码").fill(code);
    await page.getByText("立即兑换").tap();
    await page.getByPlaceholder("写下你的问题").fill("什么是分数？");
    await page.getByText("生成小课").tap();
    await page.getByText("下一步").tap();
    await expect(page.getByText("每份是二分之一")).toBeVisible();
    await page.getByRole("button", { name: "播放这节课" }).tap();
    await expect(page.locator(".trial-board .board-node").first()).toBeVisible();
    expect((await page.context().cookies()).find(cookie => cookie.name === "octos_trial")).toMatchObject({
      httpOnly: true, sameSite: "Lax", path: "/api/trial",
    });
    await page.reload();
    await page.getByRole("button", { name: "剩余 2 次" }).tap();
    await page.getByText("分析解题思路").tap();
    await page.getByPlaceholder("写下你的问题").fill("把二分之一写成最简分数。");
    await page.getByPlaceholder("你的答案").fill("2/4");
    await page.getByText("获取参考反馈").tap();
    await expect(page.getByRole("heading", { name: "AI 参考反馈" })).toBeVisible();
    await expect(page.getByText("先把分子和分母同时除以二。")).toBeVisible();
    await expect(page.getByText(/回答正确|再试一次/)).toHaveCount(0);
    await page.getByText("退出体验").tap();
    await expect(page.getByPlaceholder("输入体验码")).toBeVisible();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
