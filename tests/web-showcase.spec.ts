import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProductServer } from "../services/product-server.mjs";
import { TrialStore } from "../services/byok/trial-store.mjs";
import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, locale: "zh-CN" });

test.beforeEach(async ({ page }) => {
  await page.route(url => url.pathname.startsWith("/api/"), route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/auth/status", route => route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true } }));
  await page.route("**/api/learn/course-packs", route => route.fulfill({
    json: { schemaVersion: 1, generatedAt: new Date().toISOString(), packs: [] },
  }));
  await page.route("**/api/trial/status", route => route.fulfill({ json: { enabled: false, active: false } }));
});

async function fits(page: Page) {
  expect(await page.evaluate(() => [...document.querySelectorAll("html, body, .course-launcher, .learning-workspace")]
    .every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
}

for (const [width, height] of [[390, 844], [844, 390], [1280, 860]]) {
  test(`guest catalog and playback at ${width} × ${height}`, async ({ page }) => {
    const unexpected: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/") && !["/api/auth/status", "/api/learn/course-packs", "/api/trial/status"].includes(path)) unexpected.push(path);
    });
    await page.setViewportSize({ width, height });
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
    await page.getByText("立即免费试听").tap();
    await expect(page).toHaveURL(/board\?course-pack=trig-unit-circle-to-sine/);
    const controls = page.getByTestId("oll-controls");
    await expect(controls).toBeVisible();
    await fits(page);
    if (width === 390) await page.getByText(/横屏观看/).tap();
    else await expect(page.getByText(/横屏观看/)).toBeHidden();
    await controls.getByRole("button", { name: "重新播放 OLL 课程" }).tap();
    await expect(page.locator(".board-node").first()).toBeInViewport();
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
}

test("sandboxed widget receives board state and responds to touch without CSP violations", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (/Content Security Policy|Content-Security-Policy/iu.test(message.text())) errors.push(message.text()); });
  await page.goto("/tests/fixtures/widget.html");
  await expect(page.locator("iframe.sandbox-widget-frame")).toHaveAttribute("sandbox", "allow-scripts");
  await page.locator(".sandbox-widget-try").tap();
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
    supplierFetch: async () => Response.json({ choices: [{ message: {
      content: JSON.stringify({ title: "分数", steps: ["把圆分成两份", "每份是二分之一"] }),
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
    await page.getByText("退出体验").tap();
    await expect(page.getByPlaceholder("输入体验码")).toBeVisible();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
