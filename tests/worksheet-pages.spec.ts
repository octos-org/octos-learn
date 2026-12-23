import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { atRest, Harness, lesson, panTo, turnTo, write } from "./worksheet-harness";

const SHOTS = process.env.WORKSHEET_SHOTS;
const PROFILE = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" };
test.use({ actionTimeout: 10_000, hasTouch: true, viewport: { width: 960, height: 540 } });
let h: Harness;
let errors: string[];
test.beforeEach(async ({ page }) => {
  h = new Harness();
  await h.start();
  await h.install(page);
  h.saveProfile(PROFILE);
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
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const settled = async (page: Page) => { await page.waitForTimeout(100); await atRest(page, sheet(page)); };
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
const inkCount = async (page: Page) => Number(/(\d+)/u.exec(await page.locator(".learning-ink-status").innerText())?.[1]);
const penReady = (page: Page) => expect(page.getByRole("button", { name: "书写笔迹" })).toHaveAttribute("aria-pressed", "true");
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;
async function begin(page: Page, warmUps: number, questions: number) {
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  await page.getByTestId("worksheet-start-warm-ups").fill(String(warmUps));
  await page.getByTestId("worksheet-start-questions").fill(String(questions));
  await page.getByTestId("worksheet-start").click();
  await expect(sheet(page)).toBeVisible();
  await penReady(page);
  await atRest(page, sheet(page));
}
/** The page is exactly the screen, or as much of it as its shape allows, in the middle. */
async function filled(page: Page, number: number) {
  const { width, height } = page.viewportSize()!, scale = Math.min(width / 960, height / 540), box = await boxOf(page, `worksheet-page-${number}`);
  const off = [box.x - (width - 960 * scale) / 2, box.y - (height - 540 * scale) / 2, box.width - 960 * scale, box.height - 540 * scale];
  expect(Math.max(...off.map(Math.abs)), `page ${number}: ${off.map((value) => value.toFixed(2)).join()}`).toBeLessThan(.6);
}
const touch = (session: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) =>
  session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

test("turning the page lands exactly on the next one, from wherever the learner left the board", async ({ page }) => {
  await begin(page, 5, 3);
  await filled(page, 1);
  const drag = async (dx: number, dy: number) => { await page.mouse.move(480, 110); await page.mouse.down(); await page.mouse.move(480 + dx, 110 + dy, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(120); };
  // Carried off and made another size.
  await page.mouse.move(480, 110);
  await page.mouse.wheel(0, 240);
  await page.waitForTimeout(200);
  expect(Math.abs((await boxOf(page, "worksheet-page-1")).width - 960)).toBeGreaterThan(5);
  await page.getByTestId("worksheet-next-page").click();
  await settled(page);
  const now = Number(/\d+/u.exec(await page.getByTestId("worksheet-page").innerText())![0]);
  await filled(page, now);
  // Two presses in a row, the second while the board still moves.
  await turnTo(page, "w1");
  await page.getByTestId("worksheet-next-page").click();
  await page.waitForTimeout(120);
  await page.getByTestId("worksheet-next-page").click();
  await settled(page);
  await filled(page, 3);
  // Moved by hand to another page: the bar says so, and goes on from there.
  await page.getByRole("button", { name: "浏览白板" }).click();
  await drag(0, 330);
  await expect(page.getByTestId("worksheet-page")).toHaveText("第 2 / 3 页");
  await page.getByTestId("worksheet-previous-page").click();
  await settled(page);
  await filled(page, 1);
  // Another size of the window is another size of the page.
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(async () => filled(page, 1)).toPass({ timeout: 5000 });
});

test("a finger outside the boxes moves the paper and two size it, without a trace of ink; in a box a palm costs no stroke", async ({ page }) => {
  await begin(page, 5, 3);
  const session = await page.context().newCDPSession(page), prompt = await page.getByTestId("worksheet-item-w4").locator(".learning-worksheet-prompt").boundingBox(), from = { x: prompt!.x + 380, y: prompt!.y + 16 };
  const drawn = () => page.evaluate(() => (window as unknown as { __inkSeen: number }).__inkSeen);
  // Every frame is looked at: not even a line that is taken back again may show.
  await page.evaluate(() => {
    const seen = window as unknown as { __inkSeen: number }; seen.__inkSeen = 0;
    const count = () => document.querySelectorAll(".oll-android-vector-ink path, .oll-ink-layer svg path[data-octos-ink-drawn-at]").length;
    const first = count(), look = () => { seen.__inkSeen = Math.max(seen.__inkSeen, count() - first); requestAnimationFrame(look); }; look();
  });
  const before = (await sheet(page).boundingBox())!;
  await touch(session, "touchStart", [[from.x, from.y]]);
  for (let step = 1; step <= 6; step += 1) await touch(session, "touchMove", [[from.x - step * 15, from.y - step * 10]]);
  await touch(session, "touchEnd", []);
  await page.waitForTimeout(150);
  const after = (await sheet(page).boundingBox())!;
  expect([after.x - before.x, after.y - before.y].map(Math.round)).toEqual([-90, -60]);
  const start = { x: from.x - 90, y: from.y - 60 };
  await touch(session, "touchStart", [[start.x, start.y]]);
  await touch(session, "touchStart", [[start.x, start.y], [start.x + 60, start.y]]);
  for (let step = 1; step <= 6; step += 1) await touch(session, "touchMove", [[start.x - step * 8, start.y], [start.x + 60 + step * 8, start.y]]);
  await touch(session, "touchEnd", []);
  await page.waitForTimeout(150);
  expect((await sheet(page).boundingBox())!.width).toBeGreaterThan(before.width * 1.2);
  expect([await inkCount(page), await drawn()]).toEqual([0, 0]);

  // Back on the page; then written with a finger while a hand comes to rest beside it.
  await page.getByTestId("back-to-worksheet").click();
  await settled(page);
  await filled(page, 1);
  const box = await boxOf(page, "worksheet-answer-w1"), still = await sheet(page).boundingBox(), at = (step: number): [number, number] => [box.x + 30 + step * 8, box.y + 30 + step * 8];
  await touch(session, "touchStart", [at(0)]);
  await touch(session, "touchMove", [at(1)]);
  await touch(session, "touchStart", [at(1), [box.x + 60, box.y + 190]]);
  for (let step = 2; step <= 6; step += 1) await touch(session, "touchMove", [at(step), [box.x + 60 + step, box.y + 190]]);
  await touch(session, "touchEnd", []);
  await expect.poll(() => inkCount(page)).toBe(1);
  expect(await sheet(page).boundingBox()).toEqual(still);
});

test("two quick taps on the way to the last page do not hand in a finished worksheet", async ({ page }) => {
  await begin(page, 0, 2);
  for (const id of ["q1", "q2"]) {
    await turnTo(page, id);
    const question = page.getByTestId(`worksheet-item-${id}`), choice = question.getByRole("radio").first();
    if (await choice.count()) await choice.click();
    else await write(page, page.getByTestId(`worksheet-answer-${id}`), [[.4, .3], [.6, .8]]);
  }
  if (await page.getByTestId("worksheet-next-page").count() === 0) await page.getByTestId("worksheet-previous-page").click();
  await settled(page);
  const pages = await page.locator(".learning-worksheet-page").count(), label = page.getByTestId("worksheet-page");
  while (!(await label.innerText()).includes(`第 ${pages - 1} /`)) { await page.getByTestId("worksheet-next-page").click(); await page.waitForTimeout(100); }
  await settled(page);
  const button = await boxOf(page, "worksheet-next-page"), x = button.x + button.width / 2, y = button.y + button.height / 2;
  // Two presses of their own, not a double press.
  await page.evaluate(() => { const seen = window as unknown as { __details: number[] }; seen.__details = []; window.addEventListener("click", (event) => seen.__details.push(event.detail), true); });
  await page.mouse.click(x, y);
  await page.waitForTimeout(120);
  await expect(page.getByTestId("worksheet-submit")).toBeDisabled();
  await page.mouse.click(x + 12, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  expect((await page.evaluate(() => (window as unknown as { __details: number[] }).__details)).every((detail) => detail === 1)).toBe(true);
  await settled(page);
  await filled(page, pages);
  expect(await page.locator("[data-testid^='worksheet-go-'][data-state='missing']").count()).toBe(0);
  await expect(page.getByTestId("worksheet-frozen-ink")).toHaveCount(0);
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
});

test("the last page shows every question, leads to it, and offers another worksheet once this one is handed in", async ({ page }) => {
  await begin(page, 6, 4);
  await write(page, page.getByTestId("worksheet-answer-w1"), [[.4, .3], [.6, .8]]);
  await expect(page.locator(".learning-worksheet-page")).toHaveCount(5);
  await turnTo(page, "q3");
  await page.getByTestId("worksheet-next-page").dblclick();
  await settled(page);
  // The second press of the double one fell on the button that hands in, and did nothing.
  await expect(page.getByTestId("worksheet-overview")).toContainText("交卷前看一看");
  await shot(page, "overview");
  await expect(page.getByTestId("worksheet-go-w1")).toHaveAttribute("data-state", "done");
  await expect(page.getByTestId("worksheet-go-q4")).toHaveAttribute("data-state", "missing");
  await page.getByTestId("worksheet-go-q2").click();
  await settled(page);
  await filled(page, 3);
  await expect(page.getByTestId("worksheet-item-q2")).toHaveAttribute("data-active", "");
  await page.getByTestId("worksheet-next-page").click(); await settled(page);
  await page.getByTestId("worksheet-next-page").click(); await settled(page);
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-overview").getByRole("status")).toContainText("还有 9 题没有答案");
  await page.waitForTimeout(600);
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await expect(page.getByTestId("worksheet-go-q4")).toHaveAttribute("data-state", "unanswered");
  await expect(page.getByTestId("worksheet-pager").getByTestId("worksheet-start-button")).toBeVisible();
});

test("the teacher is a small portrait under the page, and is back beside a lesson; lessons from two pages keep apart", async ({ page }) => {
  test.setTimeout(150_000);
  await begin(page, 5, 1);
  const teacher = page.locator(".octos-teacher-avatar"), docked = (await teacher.boundingBox())!, pager = await boxOf(page, "worksheet-pager");
  expect([docked.width, docked.height].map(Math.round)).toEqual([40, 40]);
  expect(docked.y).toBeGreaterThanOrEqual(484);
  expect(docked.x).toBeLessThan(20);
  expect(apart(docked, pager)).toBe(true);
  const status = (await page.locator(".learning-history-sync-status").boundingBox())!;
  expect(status.x).toBeGreaterThanOrEqual(docked.x + docked.width);
  expect(status.y).toBeGreaterThanOrEqual(484);
  expect(apart(status, pager)).toBe(true);
  await write(page, page.getByTestId("worksheet-answer-w1"), [[.4, .3], [.6, .8]]);
  await turnTo(page, "q1");
  await page.getByTestId("worksheet-submit").click();
  await page.waitForTimeout(600);
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();

  const cards = () => page.evaluate(() => {
    const scale = document.querySelector(".learning-worksheet")!.getBoundingClientRect().width / 960, origin = document.querySelector(".learning-worksheet")!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(".board-node[data-id], [data-question-id]")].map((element) => { const rect = element.getBoundingClientRect(); return { id: element.dataset.id ?? element.dataset.questionId!, x: (rect.left - origin.left) / scale, y: (rect.top - origin.top) / scale, width: rect.width / scale, height: rect.height / scale }; }).filter((card) => card.width > 0);
  });
  const known = new Set<string>();
  const explain = async (id: string, title: string, beats: number) => {
    await turnTo(page, id);
    const asked = h.invokes.length;
    await page.getByTestId(`worksheet-explain-${id}`).click();
    await expect.poll(() => h.invokes.length).toBe(asked + 1);
    h.finishLatest(lesson(title, "a=b", beats));
    await expect(page.getByText(`${title}：先看条件`)).toBeVisible({ timeout: 60_000 });
    // Where it always is at a lesson, and with nothing of the worksheet's bar.
    await expect.poll(async () => (await teacher.boundingBox())!.x).toBeGreaterThan(800);
    expect((await teacher.boundingBox())!.height).toBeGreaterThan(80);
    await expect(page.getByTestId("worksheet-pager")).toHaveCount(0);
    // To its end, so that all of it is on the board.
    const next = page.getByRole("button", { name: "下一 OLL Beat" }), before = known.size;
    await expect(async () => { if (await next.isEnabled()) await next.click(); expect((await cards()).length).toBeGreaterThanOrEqual(before + beats + 1); }).toPass({ timeout: 30_000, intervals: [80] });
    await page.waitForTimeout(500);
    const all = await cards();
    await page.getByTestId("back-to-worksheet").click();
    await settled(page);
    await expect.poll(async () => Math.round((await teacher.boundingBox())!.width)).toBe(40);
    return all;
  };
  const first = await explain("q1", "第一课", 24);
  first.forEach((card) => known.add(card.id));
  await filled(page, 2);
  const second = await explain("w2", "第二课", 24);
  await filled(page, 1);
  // From the lesson by hand to the last page, and from there to a question: that is back at the worksheet.
  await page.getByRole("button", { name: "回到讲解" }).click();
  await expect(page.getByTestId("worksheet-pager")).toHaveCount(0);
  await settled(page);
  await page.getByRole("button", { name: "浏览白板" }).click();
  const go = page.getByTestId("worksheet-go-q1");
  await panTo(page, go);
  await expect(page.getByTestId("worksheet-pager")).toHaveCount(0);
  await go.click();
  await settled(page);
  await filled(page, 2);
  await expect(page.getByTestId("worksheet-pager")).toBeVisible();
  await expect.poll(async () => Math.round((await teacher.boundingBox())!.width)).toBe(40);
  const added = second.filter((card) => !known.has(card.id)), old = second.filter((card) => known.has(card.id));
  // Larger than a screen, both of them (down the board, or in columns on a TV); and neither in the other's way, nor on the paper.
  const span = (all: Box[], from: "x" | "y", size: "width" | "height") => Math.max(...all.map((card) => card[from] + card[size])) - Math.min(...all.map((card) => card[from]));
  for (const all of [first, added]) expect(span(all, "y", "height") > 540 || span(all, "x", "width") > 960).toBe(true);
  expect(added.length).toBe(25);
  for (const card of second) expect(card.x).toBeGreaterThan(960);
  for (const one of added) for (const other of old) expect(apart(one, other), `${one.id} and ${other.id}`).toBe(true);
});

test("a worksheet from before there were pages is written on, led through at one size, and handed in as before", async ({ page }) => {
  await begin(page, 6, 2);
  h.asStrip();
  await page.reload();
  await expect(sheet(page)).toBeVisible();
  await penReady(page);
  await atRest(page, sheet(page));
  await shot(page, "strip-1");
  await expect(page.getByTestId("worksheet-pager")).toHaveCount(0);
  await expect(page.locator(".learning-worksheet-page")).toHaveCount(0);
  const size = async () => (await sheet(page).boundingBox())!.width, first = await size(), visited: string[] = [];
  const view = async (id: string) => {
    const box = await page.getByTestId(`worksheet-item-${id}`).locator(".learning-worksheet-box, .learning-worksheet-choices").first().boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(46);
    expect(box!.y + box!.height).toBeLessThanOrEqual(540);
  };
  // From the button that ends the rows in sight to the next question not in sight, over and over.
  for (let steps = 0; steps < 8; steps += 1) {
    const active = await page.locator(".learning-worksheet > article[data-active]").getAttribute("data-testid");
    visited.push(active!.slice("worksheet-item-".length));
    await view(visited.at(-1)!);
    const buttons = page.locator("[data-testid^='worksheet-next-']");
    const last = await buttons.evaluateAll((all) => all.filter((button) => { const { top, bottom } = button.getBoundingClientRect(); return top > 84 && bottom < 540; }).at(-1)?.getAttribute("data-testid"));
    if (!last) break;
    await page.getByTestId(last).click();
    await settled(page);
    expect(Math.abs(await size() - first), "the same size all along").toBeLessThan(1);
  }
  expect(visited[0]).toBe("w1");
  expect(visited.at(-1)).toBe("q2");
  expect(new Set(visited).size).toBe(visited.length);
  await write(page, page.locator("[data-testid='worksheet-item-q2'] .learning-worksheet-box, [data-testid='worksheet-item-q2'] .learning-worksheet-choices button").first(), [[.4, .4], [.6, .6]]);
  await shot(page, "strip-last");
  await expect(page.locator(".octos-teacher")).toHaveClass(/is-docked/u);
  await page.getByTestId("worksheet-submit").click();
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await expect(page.getByTestId("worksheet-item-w1")).toContainText("还没有作答");
  const [notice, again] = [(await page.locator(".learning-history-sync-status").boundingBox())!, await boxOf(page, "worksheet-start-button")];
  expect(apart(notice, again)).toBe(true);
  await shot(page, "strip-graded");
});
