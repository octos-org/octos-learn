import { expect, test, type Locator, type Page } from "@playwright/test";
import { atRest, Harness, lesson, turnTo, write } from "./worksheet-harness";

const SHOTS = process.env.WORKSHEET_SHOTS;
const PROFILE = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" };
test.use({ actionTimeout: 10_000, viewport: { width: 960, height: 540 } });
let h: Harness;
let errors: string[];
test.beforeEach(async ({ page }) => {
  h = new Harness();
  h.academy = true;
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

type Box = { x: number; y: number; width: number; height: number };
const sheet = (page: Page) => page.getByTestId("learning-worksheet");
const ceremony = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("#award-ceremony-name") });
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
const boxes = async (locator: Locator) => Promise.all((await locator.all()).map(async (one) => (await one.boundingBox())!));
/** Side by side in one row, whole, and within the place they have. */
async function expectRow(buttons: Locator, place: Box) {
  const all = await boxes(buttons);
  all.forEach((box, at) => { expect(inside(box, place), JSON.stringify([box, place])).toBe(true); all.slice(at + 1).forEach((other) => expect(apart(box, other), JSON.stringify([box, other])).toBe(true)); });
  expect(Math.max(...all.map(({ y }) => y)) - Math.min(...all.map(({ y }) => y))).toBeLessThan(6);
  for (const button of await buttons.all()) expect(await button.evaluate((element) => element.clientHeight < 50 && getComputedStyle(element).whiteSpace === "nowrap")).toBe(true);
}
async function ready(page: Page) {
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "书写笔迹" })).toHaveAttribute("aria-pressed", "true");
  await atRest(page, sheet(page));
}
async function begin(page: Page, warmUps: number, questions: number, style?: string) {
  h.saveProfile(PROFILE);
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  if (style) await page.getByTestId("worksheet-start-panel").getByRole("radio", { name: style, exact: true }).check();
  await page.getByTestId("worksheet-start-warm-ups").fill(String(warmUps));
  await page.getByTestId("worksheet-start-questions").fill(String(questions));
  await page.getByTestId("worksheet-start").click();
  await ready(page);
}
/** Answers everything and hands it in; right, but for the questions named. */
async function finish(page: Page, wrong: string[] = [], saved = "已保存") {
  h.readings = {};
  for (const [id, key] of Object.entries(h.answers())) {
    await turnTo(page, id);
    if (key.kind === "choice") {
      const right = key.choice_id!.charCodeAt(0) - 97;
      await page.getByTestId(`worksheet-item-${id}`).getByRole("radio").nth(wrong.includes(id) ? (right + 1) % 2 : right).click();
      continue;
    }
    const texts = key.accepted![0]!.map((text) => wrong.includes(id) ? "199" : text), parts = texts.length;
    for (let part = 0; part < parts; part += 1) await write(page, page.getByTestId(`worksheet-answer-${id}`), [[(part + .4) / parts, .35], [(part + .5) / parts, .8]]);
    h.readings[id] = { status: "read", ...(key.blanks ? { texts } : { text: texts[0]! }), confidence: "high" };
  }
  await expect(page.locator(".learning-ink-status")).toContainText(saved);
  const next = page.getByTestId("worksheet-next-page");
  while (await next.count()) { await next.click(); await page.waitForTimeout(60); await atRest(page, sheet(page)); }
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
}
/** A press that leads to a new board with a sheet of its own. */
async function leadsOn(page: Page, button: Locator, title: string) {
  const before = h.boards().length;
  await button.click();
  await expect.poll(() => h.boards().length).toBe(before + 1);
  await expect(page.locator(".learning-worksheet-page h2").first()).toHaveText(title);
  await ready(page);
  await expect(page).not.toHaveURL(/worksheet=|source=|item=|floor=/u);
}
const families = () => Object.values(h.answers()).map((key) => key.family_id);
async function closeCeremony(page: Page) {
  await expect(ceremony(page)).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(ceremony(page)).toHaveCount(0);
}

test("a wrong question leads to a sheet of four more like it, from a card of three to a row as well", async ({ page }) => {
  await begin(page, 6, 2);
  const [q1] = families().slice(-2);
  await finish(page, ["w1", "w2", "w3", "w4", "w5", "w6", "q1", "q2"]);
  await closeCeremony(page);
  for (const id of ["w1", "w2", "w3", "w4", "w5", "w6", "q1", "q2"]) {
    await turnTo(page, id);
    const line = page.getByTestId(`worksheet-result-${id}`);
    await expect(line.getByRole("button", { name: "更多此类练习" })).toBeVisible();
    await expect(line.getByRole("button", { name: "讲解这道题" })).toBeVisible();
    await expectRow(line.getByRole("button"), (await line.boundingBox())!);
    if (id === "w1") await shot(page, "drill-buttons-warm-up");
  }
  await turnTo(page, "q1");
  await shot(page, "drill-buttons");
  await leadsOn(page, page.getByTestId("worksheet-drill-q1"), await titleOf("q1"));
  expect(families()).toHaveLength(4);
  expect(families()[0]).toBe(q1);
  expect(new Set(families()).size).toBe(4);
  // What is said beside the longest names of a topic stays on one line.
  const said = await page.getByTestId("worksheet-score").evaluate((element) => { const range = document.createRange(); range.selectNodeContents(element); return { lines: new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size, text: element.textContent }; });
  expect(said).toEqual({ lines: 1, text: "实线框写答案，虚线框写草稿。" });
  await shot(page, "drill-sheet");
  await page.getByTestId("worksheet-page-1").locator("h2").evaluate((element) => { element.textContent = "同类练习 · 间隔与植树"; });
  expect(await page.getByTestId("worksheet-score").evaluate((element) => { const range = document.createRange(); range.selectNodeContents(element); return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size; })).toBe(1);
  // The board keeps its sheet, and practice on a mistake has a way back to ordinary ones only.
  const made = h.boards().length;
  await page.reload();
  await ready(page);
  expect(h.boards()).toHaveLength(made);
  await finish(page);
  await expect(page.getByTestId("worksheet-again")).toBeVisible();
  await expect(page.getByTestId("worksheet-climb")).toHaveCount(0);
  await closeCeremony(page);

  async function titleOf(id: string) { return `同类练习 · ${{ equalizing: "移多补少", intervals: "间隔与植树", queues: "排队与重叠", patterns: "找规律", substitution: "等量代换", reasoning: "逻辑推理" }[(h.answers()[id] as unknown as { topic: string }).topic]}`; }
});

test("a wrong warm-up leads to four sums of its kind", async ({ page }) => {
  await begin(page, 3, 1);
  const kind = h.answers().w2!.family_id;
  await finish(page, ["w2"]);
  await closeCeremony(page);
  await turnTo(page, "w2");
  await leadsOn(page, page.getByTestId("worksheet-drill-w2"), "同类练习 · 口算");
  expect(families()).toEqual(Array(4).fill(kind));
  await shot(page, "drill-warm-up-sheet");
});

test("up the tower: a high mark opens it, a floor cleared leads on, and one that is not is asked again", async ({ page }) => {
  await begin(page, 1, 4, "奥赛挑战");
  await finish(page);
  const climb = page.getByTestId("worksheet-climb"), bar = page.getByTestId("worksheet-pager");
  await expect(climb).toHaveText("挑战更难一层");
  await expect(page.getByTestId("worksheet-climb-overview")).toHaveText("挑战更难一层");
  await expectRow(bar.getByRole("button"), { x: 0, y: 484, width: 960, height: 56 });
  await expectRow(page.getByTestId("worksheet-overview").locator(".learning-worksheet-actions button"), (await page.getByTestId("worksheet-overview").boundingBox())!);
  // Nothing of the app lies over the bar.
  for (const box of await boxes(bar.getByRole("button"))) expect(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("[data-testid='worksheet-pager']")), { x: box.x + 6, y: box.y + box.height / 2 })).toBe(true);
  await closeCeremony(page);
  await shot(page, "tower-offer");
  await leadsOn(page, climb, "爬塔 · 第 1 层");
  expect(families()).toHaveLength(4);
  await expect(page.getByTestId("worksheet-score")).toContainText("答对 4 题就闯过这一层");
  await finish(page);
  await expect(climb).toHaveText("继续挑战第 2 层");
  await closeCeremony(page);
  await leadsOn(page, climb, "爬塔 · 第 2 层");
  await shot(page, "tower-floor-2");
  const asked = JSON.stringify(h.answers()), missed = Object.keys(h.answers())[0]!;
  await finish(page, [missed]);
  await expect(climb).toHaveText("再闯第 2 层");
  await closeCeremony(page);
  await expect(page.getByTestId("worksheet-again")).toBeVisible();
  await turnTo(page, missed);
  await expect(page.getByTestId(`worksheet-drill-${missed}`)).toBeVisible();
  await shot(page, "tower-again");
  await leadsOn(page, climb, "爬塔 · 第 2 层");
  expect(JSON.stringify(h.answers())).not.toBe(asked);
});

test("a floor is not gone to that is no longer open, as a board further down was deleted meanwhile", async ({ page }) => {
  await begin(page, 0, 1);
  await finish(page);
  const climb = page.getByTestId("worksheet-climb");
  await leadsOn(page, climb, "爬塔 · 第 1 层");
  await finish(page);
  // One for each of the two sheets.
  await expect(ceremony(page)).toContainText("全是红勾", { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(ceremony(page)).toContainText("初登高塔");
  await closeCeremony(page);
  await leadsOn(page, climb, "爬塔 · 第 2 层");
  await finish(page, [Object.keys(h.answers())[0]!]);
  await expect(climb).toHaveText("再闯第 2 层");
  await closeCeremony(page);
  h.deleteBoard(h.boards()[1]!.session_id);
  const made = h.boards().length;
  await climb.click();
  await expect(climb).toHaveText("挑战第 1 层");
  expect(h.boards()).toHaveLength(made);
  await leadsOn(page, climb, "爬塔 · 第 1 层");
});

test("in English everything beside a wrong question fits as well, the answer that was read first of all", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("octos-locale", "en-US"));
  h.saveProfile(PROFILE);
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  await page.getByTestId("worksheet-start-warm-ups").fill("6");
  await page.getByTestId("worksheet-start-questions").fill("2");
  await page.getByTestId("worksheet-start").click();
  await expect(sheet(page)).toBeVisible();
  await atRest(page, sheet(page));
  await finish(page, ["w1", "w2", "w3", "w4", "w5", "w6", "q1", "q2"], "Saved");
  await closeCeremony(page);
  for (const id of ["w1", "w2", "w3", "w4", "w5", "w6", "q1", "q2"]) {
    await turnTo(page, id);
    const line = page.getByTestId(`worksheet-result-${id}`);
    await expect(line.getByRole("button", { name: "Explain" })).toBeVisible();
    await expect(line.getByRole("button", { name: "More like this" })).toBeVisible();
    await expectRow(line.getByRole("button"), (await line.boundingBox())!);
    if (id.startsWith("w")) {
      const read = line.locator("b"), whole = await read.evaluate((element) => ({ cut: element.scrollWidth > element.clientWidth, width: element.clientWidth }));
      await expect(read).toHaveText("199");
      expect(whole).toEqual({ cut: false, width: expect.any(Number) });
      expect(whole.width).toBeGreaterThanOrEqual(60);
      expect(await line.locator("small").evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(false);
    }
    if (id === "w1") await shot(page, "drill-buttons-warm-up-en");
  }
});

test("a full mark: the marks, then the confetti, and only then the medals, once", async ({ page }) => {
  // The order things come up in, as the page itself sees it.
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    new MutationObserver(() => {
      const cheer = Boolean(document.querySelector("[data-testid='worksheet-cheer']")), medals = Boolean(document.querySelector(".award-ceremony")), now = cheer && medals ? "both" : cheer ? "cheer" : medals ? "medals" : null;
      if (now && seen.at(-1) !== now) seen.push(now);
    }).observe(document, { childList: true, subtree: true });
  });
  await begin(page, 1, 2);
  await finish(page);
  await expect(page.getByTestId("worksheet-percent")).toHaveText("100分");
  await expect(ceremony(page)).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["cheer", "medals"]);
  await expect(ceremony(page)).toContainText("全是红勾");
  await expect(ceremony(page)).toContainText("满分小达人");
  await expect(ceremony(page)).toContainText("初次交卷");
  if (SHOTS) await page.waitForTimeout(3500);
  await shot(page, "medal-ceremony");
  const toast = page.locator(".award-progress-toast");
  await expect(toast).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(ceremony(page)).toHaveCount(0);
  await expect(toast.locator(".award-progress-row")).toHaveCount(3);
  await expect(toast).toHaveCSS("pointer-events", "none");
  await expect(toast).toHaveCSS("top", "64px");
  await expect(toast).toHaveCSS("right", "16px");
  await expect(toast).toContainText("三卷入门");
  await expect(toast).toHaveCount(0, { timeout: 6000 });
  await page.reload();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await page.waitForTimeout(3000);
  await expect(ceremony(page)).toHaveCount(0);

  await page.goto("/achievements");
  await expect(page.getByRole("img", { name: "已点亮 2 / 119 枚" })).toBeVisible();
  const part = page.getByRole("region", { name: "练习卷" });
  await part.scrollIntoViewIfNeeded();
  await expect(part.getByRole("button", { name: "初次交卷，已获得" })).toBeVisible();
  await expect(part.getByRole("button", { name: "全是红勾，已获得" })).toBeVisible();
  await expect(part.getByRole("button", { name: "十卷在手，未获得" }).getByLabel("进度 1 / 10")).toBeVisible();
  for (const name of ["各个击破", "初登高塔", "更上层楼", "塔顶摘星"]) await expect(part.getByRole("button", { name: `${name}，未获得` })).toBeVisible();
  await shot(page, "achievements");
  await page.getByRole("button", { name: /称号衣橱/u }).click();
  for (const title of ["满分小达人", "百炼题手", "破局小能手", "登塔勇士", "星塔之巅"]) await expect(page.locator(".academy-title-card").filter({ hasText: title })).toHaveCount(1);
  await page.locator(".academy-title-card").filter({ hasText: "满分小达人" }).getByRole("button").click();
  await expect(page.locator(".academy-fame-title strong")).toHaveText("满分小达人");
});

test("a medal still to come when the learner goes on waits until the next sheet is marked, and everything of it is in sight", async ({ page }) => {
  // Whether it was ever up, also for a moment while the next board was opened.
  await page.addInitScript(() => new MutationObserver(() => { if (document.querySelector(".award-ceremony")) (window as unknown as { medals: boolean }).medals = true; }).observe(document, { childList: true, subtree: true }));
  const shown = () => page.evaluate(() => Boolean((window as unknown as { medals?: boolean }).medals));
  await begin(page, 0, 1);
  await finish(page);
  await expect(page.getByTestId("worksheet-climb")).toBeVisible();
  // Between the two boards there is a while without either.
  h.boardListTakes = 2500;
  await leadsOn(page, page.getByTestId("worksheet-climb"), "爬塔 · 第 1 层");
  await page.waitForTimeout(1500);
  expect(await shown()).toBe(false);
  await finish(page);
  await expect(ceremony(page)).toBeVisible({ timeout: 20_000 });
  await expect(ceremony(page)).toContainText("全是红勾");
  await expect(ceremony(page).locator(".award-more button")).toHaveText(["初次交卷"]);
  if (SHOTS) await page.waitForTimeout(3500);
  await shot(page, "medal-ceremony-several");
  // Laid out, whatever is still moving: nothing over anything else, and nothing outside the screen.
  await page.addStyleTag({ content: ".award-ceremony, .award-ceremony * { animation: none !important; }" });
  const parts = await boxes(ceremony(page).locator(".award-medal, .award-name, .award-condition, .award-banner, .award-more button, .award-bubble, .award-arch"));
  parts.forEach((box, at) => { expect(inside(box, { x: 0, y: 0, width: 960, height: 540 }), JSON.stringify(box)).toBe(true); parts.slice(at + 1).forEach((other) => expect(apart(box, other), JSON.stringify([box, other])).toBe(true)); });
  // Then what the second sheet brought.
  await page.keyboard.press("Escape");
  await expect(ceremony(page)).toContainText("初登高塔");
});

test("a reading put right makes it a full mark: the medal for that comes then, and none a second time", async ({ page }) => {
  await begin(page, 3, 1);
  await finish(page, ["w1"]);
  await expect(ceremony(page)).toContainText("初次交卷", { timeout: 15_000 });
  await expect(ceremony(page)).not.toContainText("全是红勾");
  await closeCeremony(page);
  await turnTo(page, "w1");
  await page.getByTestId("worksheet-misread-w1").click();
  await page.getByTestId("worksheet-confirm-w1").getByRole("textbox").fill(h.answers().w1!.accepted![0]![0]!);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("worksheet-climb")).toHaveText("挑战更难一层");
  await expect(ceremony(page)).toContainText("全是红勾", { timeout: 20_000 });
  await expect(ceremony(page)).not.toContainText("初次交卷");
});

test("a worksheet from before there were pages has the same ways on", async ({ page }) => {
  await begin(page, 2, 1);
  h.asStrip();
  await page.reload();
  await ready(page);
  await page.getByTestId("worksheet-submit").scrollIntoViewIfNeeded().catch(() => undefined);
  await page.getByTestId("worksheet-submit").dispatchEvent("click");
  await page.getByTestId("worksheet-submit").dispatchEvent("click");
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await closeCeremony(page);
  for (const id of ["w1", "w2", "q1"]) {
    const result = page.getByTestId(`worksheet-item-${id}`).locator(".learning-worksheet-result"), explain = (await page.getByTestId(`worksheet-explain-${id}`).boundingBox())!, more = (await page.getByTestId(`worksheet-drill-${id}`).boundingBox())!;
    expect(apart(explain, more)).toBe(true);
    const place = (await result.boundingBox())!;
    expect([inside(explain, place), inside(more, place)]).toEqual([true, true]);
  }
  await shot(page, "strip-buttons");
  await page.getByTestId("worksheet-drill-w1").dispatchEvent("click");
  await expect(page.locator(".learning-worksheet-page h2").first()).toHaveText("同类练习 · 口算");
});

test("the hardest style of the profile is the one the panel starts from", async ({ page }) => {
  h.saveProfile({ ...PROFILE, challenge_style: "olympiad" });
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  await expect(page.getByTestId("worksheet-start-panel").getByRole("radio", { name: "奥赛挑战", exact: true })).toBeChecked();
  await shot(page, "start-panel");
});

for (const locale of ["zh-CN", "en-US"]) test(`Mistake Book and one-click review fit the TV viewport in ${locale}`, async ({ page }) => {
  test.setTimeout(120_000);
  await begin(page, 1, 1);
  await finish(page, ["w1", "q1"]);
  await closeCeremony(page);
  await page.addInitScript(language => localStorage.setItem("octos-locale", language), locale);
  const fits = async (locator: Locator) => {
    await expect(locator).toBeVisible();
    expect(await locator.evaluate(element => element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= 960)).toBe(true);
    expect(inside((await locator.boundingBox())!, { x: 0, y: 0, width: 960, height: 540 })).toBe(true);
  };
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  await fits(page.locator(".worksheet-review-start"));
  await fits(page.locator(".worksheet-start > section"));
  await shot(page, "review-start-" + locale);
  await page.keyboard.press("Escape");
  await page.goto("/records?tab=mistakes");
  await expect(page.locator(".mistake-book li")).toHaveCount(2);
  await fits(page.locator(".mistake-book-head button"));
  await fits(page.locator(".mistake-book li").first());
  await shot(page, "mistakes-" + locale);
  if (locale === "zh-CN") {
    await page.locator(".mistake-book li button").first().click();
    await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
    expect(h.boards()).toHaveLength(1);
    await page.goto("/records?tab=mistakes");
    await page.locator(".mistake-book-head button").click();
  } else {
    await page.goto("/board?new-board=1");
    await page.getByTestId("worksheet-start-button").click();
    await page.locator(".worksheet-review-start").click();
  }
  await expect(page.locator(".learning-worksheet-page h2").first()).toHaveText("错题回炉卷");
  expect(h.boards()).toHaveLength(2);
  expect(families()).toHaveLength(4);
  expect(new Set(families()).size).toBe(2);
  await atRest(page, sheet(page));
  await finish(page, [], locale === "zh-CN" ? "已保存" : "Saved");
  await expect(ceremony(page)).toContainText(locale === "zh-CN" ? "错题清零" : "All Clear");
  await page.keyboard.press("Escape");
  await page.goto("/records?tab=mistakes");
  await fits(page.locator(".mistake-book-empty"));
  await expect(page.locator(".mistake-book-head button")).toHaveCount(0);
});

test("Mistake Book opens the missed page directly beside a saved explanation", async ({ page }) => {
  test.setTimeout(120_000);
  await begin(page, 1, 1);
  await finish(page, ["q1"]);
  await closeCeremony(page);
  await turnTo(page, "w1");
  await page.getByTestId("worksheet-explain-w1").click();
  await expect.poll(() => h.invokes.length).toBe(1);
  h.finishLatest(lesson("热身", "36+27", 1));
  await expect(page.getByTestId("worksheet-explain-w1")).toContainText("看讲解", { timeout: 60_000 });
  await expect(page.getByTestId("back-to-worksheet")).toBeVisible();
  await page.goto("/records?tab=mistakes");
  await page.locator(".mistake-book li button").click();
  await expect(page.getByTestId("worksheet-explain-w1")).toContainText("看讲解");
  await expect(page.getByTestId("worksheet-pager")).toBeVisible();
  await atRest(page, sheet(page));
  const missed = page.getByTestId("worksheet-item-q1");
  await expect(missed).toHaveAttribute("data-active", "");
  await expect(missed).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByTestId("back-to-worksheet")).toHaveCount(0);
  expect(h.boards()).toHaveLength(1);
});
