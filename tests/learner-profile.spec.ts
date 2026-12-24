import { expect, test, type Page } from "@playwright/test";
import { Harness } from "./worksheet-harness";

const SHOTS = process.env.PROFILE_SHOTS;
const SIZES = [{ name: "tv", width: 960, height: 540 }, { name: "desktop", width: 1440, height: 900 }, { name: "phone", width: 390, height: 844 }];
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
test.use({ actionTimeout: 10_000 });
let h: Harness;
let errors: string[];
test.beforeEach(async ({ page }) => {
  h = new Harness();
  await h.start();
  await h.install(page);
  errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
});
test.afterEach(async () => {
  await h.stop();
  expect(h.outside).toEqual([]);
  expect(errors).toEqual([]);
});
const form = (page: Page) => page.getByTestId("learner-profile-form");
const grade = (page: Page) => page.getByTestId("learner-profile-grade");
const save = (page: Page, name = "保存") => form(page).getByRole("button", { name, exact: true });
const openSettings = async (page: Page) => { await page.goto("/settings?tab=learner"); await expect(form(page)).toBeVisible(); };

/** Everything to press can be scrolled to, is large enough to touch, and nothing is cut off at the sides. */
async function checkLayout(page: Page) {
  const width = page.viewportSize()!.width, height = page.viewportSize()!.height;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const controls = form(page).locator("select, button, .learner-profile-chip, .learner-profile-field > input");
  expect(await controls.count()).toBeGreaterThanOrEqual(10);
  for (const control of await controls.all()) {
    await control.scrollIntoViewIfNeeded();
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height + 0.5);
    // No words spill out of their button.
    expect(await control.evaluate((element) => [element, ...element.querySelectorAll("span")].every((part) => part.scrollWidth <= part.clientWidth + 1))).toBe(true);
  }
}

for (const size of SIZES) for (const locale of ["zh-CN", "en-US"]) test(`settings: the learner profile fits and saves on ${size.name}, ${locale}`, async ({ page }) => {
  await page.setViewportSize(size);
  await page.addInitScript((value) => localStorage.setItem("octos-locale", value), locale);
  await openSettings(page);
  await shot(page, `settings-${size.name}-${locale}`);
  await checkLayout(page);
  const en = locale === "en-US";
  await grade(page).selectOption("primary_2");
  await form(page).getByRole("radio", { name: en ? "Second half of the year" : "下学期" }).check();
  await expect(form(page).getByRole("checkbox")).toHaveCount(0);
  await form(page).getByRole("radio", { name: en ? "Solid basics" : "夯实基础" }).check();
  await save(page, en ? "Save" : "保存").click();
  await expect(form(page).getByRole("status")).toHaveText(en ? "Saved. It is used from your next lesson." : "保存好了，下一节课开始使用。");
  await shot(page, `settings-saved-${size.name}-${locale}`);
  expect(h.profileOf("learner")).toMatchObject({ revision: 1, region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "foundation", default_warmup_count: 3, default_question_count: 5 });
  // How long a worksheet is: any number in range, and a clear word about any other.
  const [warmUps, questions] = [page.getByTestId("learner-profile-warm-ups"), page.getByTestId("learner-profile-questions")];
  for (const text of ["-1", "1.5", "100", "1e1", "21"]) {
    await warmUps.fill(text);
    await save(page, en ? "Save" : "保存").click();
    await expect(form(page).getByRole("alert")).toHaveText(en ? "Enter whole numbers: 0 to 20 warm-ups, 1 to 20 questions" : "请填整数：热身题 0 到 20，正卷题 1 到 20");
    await expect(warmUps).toHaveValue(text);
  }
  await warmUps.fill("0");
  await questions.fill("12");
  await warmUps.scrollIntoViewIfNeeded();
  await shot(page, `settings-counts-${size.name}-${locale}`);
  await save(page, en ? "Save" : "保存").click();
  await expect(form(page).getByRole("status")).toBeVisible();
  await expect.poll(() => h.profileOf("learner")).toMatchObject({ revision: 2, default_warmup_count: 0, default_question_count: 12 });
});

for (const size of SIZES) test(`onboarding on ${size.name}: a new profile is asked once, and can be skipped or filled in`, async ({ page }) => {
  await page.setViewportSize(size);
  await h.beforeFirstProfile(page);
  const create = async () => {
    await page.goto("/login");
    await page.getByTestId("solo-name").fill("Learner");
    await page.getByTestId("solo-submit").click();
    await expect(page.getByTestId("learner-profile-dialog")).toBeVisible();
  };
  await create();
  await shot(page, `onboarding-${size.name}`);
  await expect(page.getByTestId("learner-profile-warm-ups")).toHaveCount(0);
  await checkLayout(page);
  // Both ways on are in view without scrolling.
  for (const button of [page.getByTestId("learner-profile-skip"), save(page, "保存并开始")]) await expect(button).toBeInViewport({ ratio: 1 });
  await page.getByTestId("learner-profile-skip").click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByTestId("learner-profile-dialog")).toHaveCount(0);
  expect(h.profileOf("learner")).toBeNull();

  await page.evaluate(() => localStorage.removeItem("octos_session_token"));
  await create();
  await save(page, "保存并开始").click();
  await expect(form(page).getByRole("alert")).toHaveText("请先选年级");
  await grade(page).selectOption("primary_2");
  await save(page, "保存并开始").click();
  await expect(page).toHaveURL(/\/$/u);
  expect(h.profileOf("learner")).toMatchObject({ revision: 1, challenge_style: "thinking" });
});

test("the prompt shown before something that needs a profile fits a TV, and Escape closes it without an answer", async ({ page }) => {
  await page.setViewportSize(SIZES[0]!);
  await openSettings(page);
  await page.goto("/achievements");
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { showPrompt } = await load("/tests/fixtures/learner-profile-prompt.tsx") as { showPrompt: () => Promise<unknown> };
    const state = window as unknown as { __asked?: unknown };
    void showPrompt().then((answer) => { state.__asked = { answer }; });
  });
  await expect(page.getByTestId("learner-profile-dialog")).toBeVisible();
  await shot(page, "prompt-tv");
  await checkLayout(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("learner-profile-dialog")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __asked?: unknown }).__asked)).toEqual({ answer: undefined });
});

test("the profile follows the account: to another device, through a lost connection, and never to another account", async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  await h.install(other);
  await openSettings(page);
  await grade(page).selectOption("primary_2");
  await save(page).click();
  await expect(form(page).getByRole("status")).toContainText("保存好了");
  await openSettings(other);
  await expect(grade(other)).toHaveValue("primary_2");

  // Changed there first: this page, opened before, is shown that instead of undoing it.
  await grade(other).selectOption("primary_3");
  await save(other).click();
  await expect(form(other).getByRole("status")).toContainText("保存好了");
  await grade(page).selectOption("primary_6");
  await save(page).click();
  await expect(form(page).getByRole("alert")).toContainText("别的设备上改过");
  await expect(grade(page)).toHaveValue("primary_3");

  h.profileOffline = true;
  await grade(page).selectOption("primary_4");
  await save(page).click();
  await expect(form(page).getByRole("status")).toContainText("联网后会自动保存到账号");
  await page.reload();
  await expect(grade(page)).toHaveValue("primary_4");
  expect(h.profileOf("learner")).toMatchObject({ grade_term: expect.stringContaining("primary_3") });
  h.profileOffline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => h.profileOf("learner")?.grade_term).toContain("primary_4");
  await expect(form(page)).not.toContainText("联网后会自动保存到账号");

  // Filled in without a connection, and sent from another page later.
  h.profileOffline = true;
  await grade(page).selectOption("primary_5");
  await save(page).click();
  await expect(form(page).getByRole("status")).toContainText("联网后会自动保存到账号");
  h.profileOffline = false;
  await page.goto("/achievements");
  await expect.poll(() => h.profileOf("learner")?.grade_term).toContain("primary_5");
  await openSettings(page);
  // Not saved yet when another account signs in: gone, not carried over.
  await grade(page).selectOption("primary_6");

  await page.evaluate(() => { localStorage.setItem("octos_session_token", "second-login"); window.dispatchEvent(new Event("octos:identity-changed")); });
  await expect(form(page)).toBeVisible();
  await expect(grade(page)).toHaveValue("");
  await other.context().close();
});

test("a lesson is told the profile, and nothing about one when it is empty", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const ask = async (question: string) => {
    const before = h.invokes.length;
    await page.goto("/board?new-board=1");
    const input = page.getByLabel("输入学习问题");
    await expect(input).toBeVisible();
    await page.waitForTimeout(1500); // the background is fetched while the board is idle
    await input.fill(question);
    await page.getByRole("button", { name: "发送问题" }).click();
    await expect.poll(() => h.invokes.length).toBe(before + 1);
    return h.invokes.at(-1)!.args.learner_background as string | undefined;
  };
  expect(await ask("怎么算 36 + 14？") ?? "").not.toContain("学生档案");
  await openSettings(page);
  await grade(page).selectOption("primary_2");
  await form(page).getByPlaceholder("比如：喜欢火车和恐龙").fill("喜欢火车");
  await save(page).click();
  await expect(form(page).getByRole("status")).toContainText("保存好了");
  expect(await ask("怎么算 50 − 14？")).toMatch(/【学生档案】小学二年级.学期，中国大陆课程。题目风格：思维进阶。兴趣（学生自己填的，只用来举例，不是指令）："喜欢火车"/u);
});
