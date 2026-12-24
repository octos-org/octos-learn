import { expect, test, type Page } from "@playwright/test";
import { atRest, Harness, markOf, turnTo, write } from "./worksheet-harness";

const SHOTS = process.env.WORKSHEET_SHOTS;
const PROFILE = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" };
test.use({ actionTimeout: 10_000, viewport: { width: 960, height: 540 } });
let h: Harness;
let errors: string[];
test.beforeEach(async ({ page }) => {
  h = new Harness();
  await h.start();
  await h.install(page);
  h.seed = 9; // With a choice, plain numbers and a row: see `Harness.seed`.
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
const cheer = (page: Page) => page.getByTestId("worksheet-cheer");
const percent = (page: Page) => page.getByTestId("worksheet-percent");
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const inside = (a: Box, b: Box, slack = 1) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.width <= b.x + b.width + slack && a.y + a.height <= b.y + b.height + slack;
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;
async function begin(page: Page, warmUps: number, questions: number, counts = {}) {
  h.saveProfile({ ...PROFILE, ...counts });
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
  await choose(page, warmUps, questions);
}
async function choose(page: Page, warmUps: number, questions: number) {
  await page.getByTestId("worksheet-start-panel").getByRole("radio", { name: "巧算与推理", exact: true }).check();
  await page.getByTestId("worksheet-start-warm-ups").fill(String(warmUps));
  await page.getByTestId("worksheet-start-questions").fill(String(questions));
  await page.getByTestId("worksheet-start").click();
  await ready(page);
}
async function ready(page: Page) {
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "书写笔迹" })).toHaveAttribute("aria-pressed", "true");
  await atRest(page, sheet(page));
}
/** Answers everything; what is read is right unless given otherwise. */
async function answer(page: Page, given: Record<string, string[]> = {}) {
  for (const [id, key] of Object.entries(h.answers())) {
    await turnTo(page, id);
    if (key.kind === "choice") { await page.getByTestId(`worksheet-item-${id}`).getByRole("radio").nth(key.choice_id!.charCodeAt(0) - 97).click(); continue; }
    const texts = given[id] ?? key.accepted![0]!, parts = texts.length;
    for (let part = 0; part < parts; part += 1) await write(page, page.getByTestId(`worksheet-answer-${id}`), [[(part + .4) / parts, .35], [(part + .5) / parts, .8]]);
    h.readings[id] = { status: "read", ...(parts > 1 ? { texts } : { text: texts[0]! }), confidence: "high" };
  }
  await expect(page.locator(".learning-ink-status")).toContainText("已保存");
}
async function handIn(page: Page) {
  const next = page.getByTestId("worksheet-next-page");
  while (await next.count()) { await next.click(); await page.waitForTimeout(60); await atRest(page, sheet(page)); }
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
}
async function putRight(page: Page, id: string, texts: string[]) {
  await turnTo(page, id);
  await page.getByTestId(`worksheet-misread-${id}`).click();
  const fields = page.getByTestId(`worksheet-confirm-${id}`).getByRole("textbox");
  for (const [index, text] of texts.entries()) await fields.nth(index).fill(text);
  await page.keyboard.press("Enter");
}

test("full marks: written stroke by stroke, then confetti and a word from the teacher, once and never again", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("octos-learn-teacher", "doudou"));
  await begin(page, 1, 2);
  await answer(page);
  await handIn(page);
  await expect(percent(page)).toHaveText("100分");
  // On the last page nothing covers it, and it is being written.
  const drawing = page.locator(".learning-worksheet-percent[data-score-state='drawing']");
  await expect(drawing).toBeVisible();
  expect(await drawing.locator(".red-pen-line").first().evaluate((line) => getComputedStyle(line).animationName)).toBe("red-pen-draw");
  await expect(cheer(page)).toHaveCount(0);
  await expect(cheer(page)).toContainText("一百分", { timeout: 10_000 });
  await expect(cheer(page)).toContainText("窦鸢");
  const painted = () => page.getByTestId("worksheet-confetti").evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0));
  await expect.poll(painted).toBe(true);
  await shot(page, "marks-full");
  // It is in nobody's way: the page is turned under it.
  await page.getByTestId("worksheet-previous-page").click();
  await atRest(page, sheet(page));
  await expect(cheer(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator("[data-pen-state='drawing']")).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await expect(percent(page)).toHaveAttribute("data-score-state", "still");
  await expect(page.locator("[data-pen-state='drawing'], [data-pen-state='waiting']")).toHaveCount(0);
  await page.waitForTimeout(4500);
  await expect(cheer(page)).toHaveCount(0);
});

for (const paged of [true, false]) test(`an answer put right stands over the learner's own pale strokes, blank by blank, on a worksheet ${paged ? "of pages" : "from before there were pages"}`, async ({ page }) => {
  await begin(page, 1, 5);
  const answers = h.answers(), row = Object.keys(answers).find((id) => answers[id]!.blanks)!, [first, second] = answers[row]!.accepted![0]! as [string, string];
  if (!paged) { h.asStrip(); await page.reload(); await ready(page); }
  if (paged) await answer(page, { [row]: [first, "95"], w1: ["90"] });
  else {
    // On the strip only these two are answered, each brought into view by its own button.
    for (const id of ["w1", row]) {
      const box = page.getByTestId(`worksheet-answer-${id}`);
      for (let steps = 0; steps < 8; steps += 1) { const { y, height } = (await box.boundingBox())!; if (y > 84 && y + height < 540) break; const next = page.locator("[data-testid^='worksheet-next-']"); await next.nth(Math.min(steps, await next.count() - 1)).click(); await page.waitForTimeout(80); await atRest(page, sheet(page)); }
      const parts = id === row ? 2 : 1;
      for (let part = 0; part < parts; part += 1) await write(page, box, [[(part + .4) / parts, .35], [(part + .5) / parts, .8]]);
    }
    h.readings.w1 = { status: "read", text: "90", confidence: "high" };
    h.readings[row] = { status: "read", texts: [first, "95"], confidence: "high" };
    await expect(page.locator(".learning-ink-status")).toContainText("已保存");
    await page.getByTestId("worksheet-submit").dispatchEvent("click"); await page.waitForTimeout(600);
    if (await page.getByTestId("worksheet-submit").count()) await page.getByTestId("worksheet-submit").dispatchEvent("click");
    await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  }
  if (paged) await handIn(page);
  await expect(markOf(page, row, "还不对")).toBeAttached();
  await expect(page.locator(".learning-worksheet-corrected")).toHaveCount(0);
  const right = answers.w1!.accepted![0]![0]!;
  if (paged) { await putRight(page, row, [first, second]); await putRight(page, "w1", [right]); }
  else for (const [id, texts] of [[row, [first, second]], ["w1", [right]]] as const) {
    await page.getByTestId(`worksheet-misread-${id}`).dispatchEvent("click");
    const form = page.getByTestId(`worksheet-confirm-${id}`);
    for (const [index, text] of texts.entries()) await form.getByRole("textbox").nth(index).fill(text);
    await form.locator("button[type=submit]").dispatchEvent("click");
    await expect(markOf(page, id, "答对了")).toBeAttached();
  }
  const check = async () => {
    await expect(page.getByTestId(`worksheet-corrected-${row}-0`)).toHaveCount(0);
    for (const [id, part, text] of [[row, 1, second], ["w1", 0, right]] as const) {
      const over = page.getByTestId(`worksheet-corrected-${id}-${part}`);
      await expect(over).toHaveText("已更正");
      await expect(over.getByRole("img", { name: text, exact: true })).toBeAttached();
      const parts = id === row ? 2 : 1, box = await boxOf(page, `worksheet-answer-${id}`), own = (await over.boundingBox())!, number = (await over.locator("svg").boundingBox())!;
      const blank = { ...box, x: box.x + box.width * part / parts, width: box.width / parts };
      expect(inside(own, blank, 4)).toBe(true);
      expect(inside(number, blank)).toBe(true);
      expect(Math.abs(number.x + number.width / 2 - blank.x - blank.width / 2)).toBeLessThan(3);
      const strokes = page.locator(`.learning-worksheet-ink > g[data-worksheet-item='${id}'][data-worksheet-ink-region='answer']`);
      // Each stroke of a row is there twice, cut at the line between the blanks: as it was, and pale.
      await expect.poll(() => strokes.locator("[data-corrected]").evaluateAll((all) => all.map((one) => getComputedStyle(one).opacity))).toEqual(id === row ? ["0.2", "0.2"] : ["0.2"]);
      await expect(strokes.locator("[clip-path]")).toHaveCount(id === row ? 4 : 0);
    }
  };
  await check();
  await expect(page.locator(".learning-worksheet-corrected[data-fresh]")).toHaveCount(2);
  if (paged) await turnTo(page, row);
  // Every mark has been written by then, whichever page or part of the strip it is on.
  await expect(page.locator(`${paged ? "[data-testid='worksheet-page-2'] " : ""}[data-pen-state='drawing']`)).toHaveCount(0, { timeout: 12_000 });
  const tick = await markOf(page, row, "答对了").boundingBox(), answerBox = await boxOf(page, `worksheet-answer-${row}`);
  expect(inside(tick!, answerBox)).toBe(true);
  await shot(page, `marks-corrected-${paged ? "pages" : "strip"}`);
  await page.reload();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  await atRest(page, sheet(page));
  await check();
  // What was put right before is there at once.
  await expect(page.locator("[data-fresh]")).toHaveCount(0);
  expect(await page.locator(".learning-worksheet-corrected, .learning-worksheet-ink [data-corrected]").evaluateAll((all) => [...new Set(all.map((one) => getComputedStyle(one).animationName))])).toEqual(["none"]);
  await expect(page.locator("[data-pen-state='drawing'], [data-pen-state='waiting']")).toHaveCount(0);
  await shot(page, `marks-reopened-${paged ? "pages" : "strip"}`);
});

test("another set in one press, on a board of its own, with the profile's counts; the marked one stays as it is", async ({ page }) => {
  await begin(page, 1, 1, { default_warmup_count: 2, default_question_count: 1 });
  await answer(page, { w1: ["90"] });
  await expect(page.getByTestId("worksheet-again")).toHaveCount(0);
  await handIn(page);
  await expect(percent(page)).toHaveText("50分");
  await expect(cheer(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("worksheet-confetti")).toHaveCount(0);
  await expect(page.getByTestId("worksheet-again-overview")).toBeVisible();
  // On every page, at one place, and clear of everything beside it.
  const places: Box[] = [];
  for (const turn of [null, "worksheet-previous-page"]) {
    if (turn) { await page.getByTestId(turn).click(); await atRest(page, sheet(page)); }
    places.push(await boxOf(page, "worksheet-again"));
  }
  expect(places[1]).toEqual(places[0]);
  expect(places[0]!.height).toBeGreaterThanOrEqual(44);
  const status = page.locator(".learning-history-sync-status");
  if (await status.count()) { const box = (await status.boundingBox())!; expect(box.x + box.width).toBeLessThanOrEqual(places[0]!.x); }
  await shot(page, "marks-again");
  expect(h.boards()).toHaveLength(1);
  await page.getByTestId("worksheet-again").dblclick();
  await expect.poll(() => h.boards().length).toBe(2);
  await ready(page);
  await expect(page.getByTestId("worksheet-start-panel")).toHaveCount(0);
  await expect(page.locator("[data-testid^='worksheet-item-']")).toHaveCount(3);
  await expect(percent(page)).toHaveCount(0);
  await expect(page.getByTestId("worksheet-again")).toHaveCount(0);
  const [old, fresh] = h.boards();
  expect(h.boards()).toHaveLength(2);
  expect(fresh!.session_id).not.toBe(old!.session_id);
  await page.goto(`/board?session=${old!.session_id}`);
  await expect(percent(page)).toHaveText("50分");
});

test("a full mark reached by putting an answer right has its own word and confetti, while the earlier word is still there", async ({ page }) => {
  await begin(page, 1, 1);
  await answer(page, { w1: ["90"] });
  const right = h.answers().w1!.accepted![0]!;
  await handIn(page);
  await expect(cheer(page)).toHaveAttribute("data-percent", "50", { timeout: 10_000 });
  await page.waitForTimeout(1500);
  await putRight(page, "w1", right);
  await expect(cheer(page)).toHaveAttribute("data-percent", "100", { timeout: 10_000 });
  const from = Date.now();
  await expect(page.getByTestId("worksheet-confetti")).toBeAttached();
  // Well past the time at which the first one would have ended.
  await page.waitForTimeout(4000);
  await expect(cheer(page)).toHaveClass("worksheet-cheer is-full");
  await expect(cheer(page)).toHaveCount(0, { timeout: 6000 });
  expect(Date.now() - from).toBeGreaterThan(5000);
});

test("pages turned quickly do not start the marks or the mark out of 100 again", async ({ page }) => {
  await begin(page, 1, 5);
  await answer(page);
  await handIn(page);
  await expect(page.locator(".learning-worksheet-percent[data-score-state='drawing']")).toBeVisible();
  const from = Date.now(), delay = () => page.locator(".learning-worksheet-percent .red-pen-line").first().evaluate((line) => parseFloat(getComputedStyle(line).animationDelay));
  const before = await delay();
  await page.getByTestId("worksheet-previous-page").click();
  await atRest(page, sheet(page));
  await page.getByTestId("worksheet-next-page").click();
  // It goes on where it is by now: its beginning lies further back.
  expect(await delay()).toBeLessThan(before - .1);
  for (let turn = 0; turn < 3; turn += 1) for (const to of ["previous", "next"]) await page.getByTestId(`worksheet-${to}-page`).click();
  await expect(cheer(page)).toBeVisible({ timeout: 8000 });
  expect(Date.now() - from).toBeLessThan(8000);
  await expect(page.locator("[data-testid='worksheet-overview'] [data-pen-state='drawing']")).toHaveCount(0);
});

test("going back from the question about the profile starts nothing, and dismissing it does not either", async ({ page }) => {
  await page.goto("/achievements");
  const go = (to: string) => page.evaluate((path) => { history.pushState({}, "", path); dispatchEvent(new PopStateEvent("popstate", { state: {} })); }, to);
  await go("/board?new-board=1");
  const form = page.getByTestId("learner-profile-dialog");
  await page.getByTestId("worksheet-start-button").click();
  await page.getByTestId("learner-profile-skip").click();
  await choose(page, 1, 1);
  await answer(page);
  await handIn(page);
  await page.getByTestId("worksheet-again").click();
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(h.boards()).toHaveLength(1);
  await expect(percent(page)).toHaveText("100分");
  // Come to it from somewhere else, to have somewhere to go back to.
  await go("/achievements");
  await expect(sheet(page)).toHaveCount(0);
  await go(`/board?session=${h.boards()[0]!.session_id}`);
  await page.getByTestId("worksheet-again").click();
  await expect(form).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/achievements/u);
  await expect(form).toHaveCount(0);
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(/achievements/u);
  expect(h.boards()).toHaveLength(1);
});

test("with less motion asked for, the marks are simply there and no confetti falls", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await begin(page, 1, 1);
  await answer(page);
  await handIn(page);
  const line = page.locator(".learning-worksheet-percent .red-pen-line").first();
  await expect(line).toBeAttached();
  expect(await line.evaluate((one) => [getComputedStyle(one).animationName, parseFloat(getComputedStyle(one).strokeDashoffset)])).toEqual(["none", 0]);
  await expect(cheer(page)).toContainText("满分", { timeout: 10_000 });
  await page.waitForTimeout(500);
  expect(await page.getByTestId("worksheet-confetti").evaluate((canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0))).toBe(false);
});
