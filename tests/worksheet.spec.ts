import { expect, test, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { atRest, Harness, lesson, markOf, turnTo, write } from "./worksheet-harness";

declare global {
  interface Window { __placement?: { loading: number; question: number; overlapping: string[] }; __holdInk?: boolean }
}
const SHOTS = process.env.WORKSHEET_SHOTS;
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

const answer = (page: Page, item: string) => page.getByTestId(`worksheet-answer-${item}`);
const scratch = (page: Page, item: string) => page.getByTestId(`worksheet-scratch-${item}`);
const item = (page: Page, id: string) => page.getByTestId(`worksheet-item-${id}`);
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const penReady = (page: Page) => expect(page.getByRole("button", { name: "书写笔迹" })).toHaveAttribute("aria-pressed", "true");
const open = async (page: Page) => {
  await page.goto("/board?worksheet=prototype");
  await expect(page.getByTestId("learning-worksheet")).toBeVisible();
  await penReady(page);
  await page.waitForTimeout(700); // the opening camera move
};
const inkCount = async (page: Page) => Number(/(\d+)/u.exec(await page.locator(".learning-ink-status").innerText())?.[1]);
const saved = (page: Page) => expect(page.locator(".learning-ink-status")).toContainText("已保存");

/** Answers all three questions: a choice, "1 1" in the second answer box, and both boxes of the third. */
async function fill(page: Page) {
  await page.getByRole("radio", { name: "8", exact: true }).click();
  await write(page, answer(page, "q2"), [[.3, .3], [.3, .8]]);
  await write(page, answer(page, "q2"), [[.6, .3], [.6, .8]]);
  await turnTo(page, "q3");
  await write(page, scratch(page, "q3"), [[.2, .3], [.5, .6]]);
  await write(page, answer(page, "q3"), [[.3, .3], [.7, .7]]);
  await saved(page);
}
async function handIn(page: Page) {
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeVisible();
}
/** Looks at every frame from now on for a card of a lesson over the worksheet, however briefly. */
const watchPlacement = (page: Page) => page.evaluate(() => {
  const seen = window.__placement = { loading: 0, question: 0, overlapping: [] as string[] };
  const look = () => {
    const sheet = document.querySelector('[data-testid="learning-worksheet"]')?.getBoundingClientRect();
    for (const card of document.querySelectorAll<HTMLElement>("[data-loading-id], [data-question-id], .board-node")) {
      const rect = card.getBoundingClientRect();
      if (!sheet || !rect.width) continue;
      if (card.dataset.loadingId) seen.loading += 1;
      if (card.dataset.questionId) seen.question += 1;
      if (rect.left < sheet.right && rect.right > sheet.left && rect.top < sheet.bottom && rect.bottom > sheet.top) seen.overlapping.push(card.outerHTML.slice(0, 120));
    }
    requestAnimationFrame(look);
  };
  look();
});
const frozen = (page: Page) => page.getByTestId("worksheet-frozen-ink").evaluate((svg) =>
  [...svg.querySelectorAll<SVGGElement>("g[data-worksheet-item]")].map((g) => ({ item: g.dataset.worksheetItem, region: g.dataset.worksheetInkRegion, d: [...g.querySelectorAll("path")].map((path) => path.getAttribute("d")).join("|") })));

test("worksheet: written, reloaded, handed in, explained beside it, returned to and reopened", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  h.readings = { q2: { status: "read", text: "11", confidence: "high" }, q3: { status: "read", text: "85", confidence: "low" } };
  await open(page);
  expect(new URL(page.url()).search).toBe("");
  await expect(page.locator(".learning-input-dock")).toHaveCount(0);
  await shot(page, "1-open");

  // Outside the boxes the pen moves the paper, exactly as far as it goes, and writes nothing.
  const paper = page.getByTestId("learning-worksheet"), before = (await paper.boundingBox())!, prompt = (await item(page, "q1").locator(".learning-worksheet-prompt").boundingBox())!;
  await page.mouse.move(prompt.x + 40, prompt.y + 90);
  await page.mouse.down();
  await page.mouse.move(prompt.x + 160, prompt.y + 160, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const moved = (await paper.boundingBox())!;
  expect([moved.x - before.x, moved.y - before.y].map(Math.round)).toEqual([120, 70]);
  expect(await inkCount(page)).toBe(0);
  await page.getByTestId("back-to-worksheet").click();
  await expect.poll(async () => (await paper.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await atRest(page, paper);
  await fill(page);
  expect(await inkCount(page)).toBe(4);
  await shot(page, "2-written");

  // Reloaded before submission: choice, ink and what each stroke belongs to are all back.
  await page.reload();
  await expect(page.getByRole("radio", { name: "8", exact: true })).toHaveAttribute("aria-checked", "true");
  await penReady(page);
  expect(await inkCount(page)).toBe(4);
  const beforeSubmission = [...h.worksheet];
  const socketsBefore = [...h.sockets];

  await handIn(page);
  await expect(markOf(page, "q1", "还不对")).toBeAttached();
  await expect(markOf(page, "q2", "还不对")).toBeAttached();
  const strokes = await frozen(page);
  expect(strokes.map(({ item, region }) => `${item}/${region}`)).toEqual(["q2/answer", "q2/answer", "q3/scratch", "q3/answer"]);

  // No answers are sent before submission. After grading, only settled items may include feedback.
  expect(beforeSubmission.length).toBeGreaterThan(1);
  const leaks = (text: string) => /"(?:answer|answers|answer_key|key|expected|completion|solution|correct[a-z_]*|token)"/u.test(text) || /(?<![\d.])(?:14|35)(?![\d.])/u.test(text);
  for (const { url, response } of beforeSubmission) {
    const { worksheet } = JSON.parse(response) as { worksheet: { items: unknown[]; title: string } | null };
    expect(leaks(JSON.stringify(worksheet?.items ?? [])), `${url} ${response}`).toBe(false);
    expect(JSON.stringify(Object.keys(worksheet ?? {}))).not.toMatch(/key|answer|token/u);
  }
  for (const text of socketsBefore) expect(text).not.toMatch(/worksheet|贴纸|36 \+/u);
  for (const { response } of h.worksheet) {
    const { submission } = JSON.parse(response) as { submission: { results: {
      item_id: string; status: string; explanation?: string; expected_answer?: string;
    }[] } | null };
    const answers: Record<string, string> = { q1: "6", q2: "14", q3: "35" };
    for (const { explanation, expected_answer, ...result } of submission?.results ?? []) {
      expect(expected_answer).toBe(["incorrect", "unanswered"].includes(result.status) ? answers[result.item_id] : undefined);
      expect(Boolean(explanation), JSON.stringify(result)).toBe(["correct", "incorrect", "unanswered"].includes(result.status));
      expect(leaks(JSON.stringify(result))).toBe(result.status === "correct" && /"recognized_text":"(?:14|35)"/u.test(JSON.stringify(result)));
    }
  }

  // The reader got one image with both written questions and no answer; an uncertain reading is confirmed, not marked.
  expect(h.readingJobs).toHaveLength(1);
  const [{ args: reading, image, filename }] = h.readingJobs as [typeof h.readingJobs[0]];
  expect(image.subarray(1, 4).toString("latin1")).toBe("PNG");
  expect(filename).toMatch(/^worksheet-[0-9a-f]{8}-/u);
  expect(Object.keys(reading).sort()).toEqual(["format", "items", "paths", "submission_id", "version", "worksheet_id"]);
  expect(reading.items).toEqual([{ item_id: "q2", label: "2", answer_format: "number" }, { item_id: "q3", label: "3", answer_format: "number" }]);
  expect(leaks(JSON.stringify(reading.items))).toBe(false);
  if (SHOTS) writeFileSync(`${SHOTS}/3-composite.png`, image);
  await expect(page.getByTestId("worksheet-result-q3")).toContainText("老师看到的是85");
  await page.getByTestId("worksheet-misread-q3").click();
  await shot(page, "4-confirm");
  await expect(page.getByTestId("worksheet-confirm-q3").getByRole("textbox")).toHaveValue("85");
  await page.getByTestId("worksheet-confirm-q3").getByRole("textbox").fill("三十五");
  await page.getByTestId("worksheet-confirm-q3").getByRole("button", { name: "就是它" }).click();
  await expect(page.getByText("请只写一个数")).toBeVisible();
  await page.getByTestId("worksheet-confirm-q3").getByRole("textbox").fill("35");
  await page.getByTestId("worksheet-confirm-q3").getByRole("button", { name: "就是它" }).click();
  await expect(markOf(page, "q3", "答对了")).toBeVisible();
  await expect(page.getByTestId("worksheet-percent")).toHaveText("33分");

  // One press asks for one lesson directly; neither the question nor its context can hold the reference answer.
  await turnTo(page, "q2");
  await watchPlacement(page);
  await page.getByTestId("worksheet-explain-q2").click();
  await expect.poll(() => h.invokes.length).toBe(1);
  const { action, args } = h.invokes[0]!;
  expect(action).toBe("learning.lesson.generate");
  expect(args.learner_request).toBe("请讲解练习第 2 题：36 + □ = 50，□ 里应该填几？");
  expect(args.current_lesson).toContain("学生的答案：11");
  expect(args).toMatchObject({ plugins: ["math"], plugin_source: "context" });
  expect(args.current_lesson).toContain("不正确");
  expect(leaks(JSON.stringify(args.current_lesson))).toBe(false);
  await expect(item(page, "q2")).toContainText("正在准备讲解…");
  h.finishLatest(lesson("填空题", "36+x=50", 8));
  await expect(page.getByText("填空题：先看条件")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".board-node[data-id]")).not.toHaveCount(0);
  // From the first frame it was drawn, the question's card and the lesson's loading card kept clear of the worksheet.
  const watched = await page.evaluate(() => window.__placement!);
  expect(watched.loading).toBeGreaterThan(0);
  expect(watched.question).toBeGreaterThan(0);
  expect(watched.overlapping).toEqual([]);

  // While it plays the board's own ink is hidden; the worksheet's frozen ink is not.
  await expect(page.getByTestId("oll-lesson-board")).toHaveAttribute("data-ink-suspended", "");
  const visible = () => page.getByTestId("worksheet-frozen-ink").evaluate((svg) => ({ strokes: svg.querySelectorAll("path").length, visibility: getComputedStyle(svg).visibility, opacity: getComputedStyle(svg).opacity }));
  expect(await visible()).toEqual({ strokes: 4, visibility: "visible", opacity: "1" });
  await shot(page, "5-lesson");

  // Back to the worksheet while the lesson plays: it stops, the question is framed to be read, and stays framed.
  await page.getByTestId("back-to-worksheet").click();
  await expect(page.getByRole("button", { name: "播放 OLL 课程", exact: true })).toBeVisible();
  await page.waitForTimeout(1200);
  const framed = (await item(page, "q2").boundingBox())!;
  const seen = page.viewportSize()!;
  expect(framed.x).toBeGreaterThanOrEqual(0);
  expect(framed.y).toBeGreaterThanOrEqual(0);
  expect(framed.x + framed.width).toBeLessThanOrEqual(seen.width);
  expect(framed.y + framed.height).toBeLessThanOrEqual(seen.height);
  expect(framed.width).toBeGreaterThan(560); // a 936-unit question: at least .6 of a pixel a unit
  await expect(page.getByTestId("back-to-worksheet")).toHaveCount(0);
  await shot(page, "6-back");
  await page.waitForTimeout(2500);
  expect(await item(page, "q2").boundingBox()).toEqual(framed);

  // Back to the lesson: it plays on and the camera follows it.
  await page.getByTestId("follow-lesson").click();
  await expect(page.getByRole("button", { name: "暂停 OLL 课程", exact: true })).toBeVisible();
  await expect.poll(async () => (await item(page, "q2").boundingBox())!.x).not.toBe(framed.x);
  await expect(page.getByRole("button", { name: "播放 OLL 课程", exact: true })).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);

  // Everything the lesson put on the board is right of the worksheet.
  const right = async () => page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="learning-worksheet"]')!.getBoundingClientRect();
    const others = [...document.querySelectorAll(".board-node, [data-question-id], [data-loading-id], [data-course-controls-id], [data-course-tasks-id], [data-course-reflection-id]")].map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0);
    return { count: others.length, overlapping: others.filter((rect) => rect.left < sheet.right && rect.right > sheet.left && rect.top < sheet.bottom && rect.bottom > sheet.top).length, gap: Math.min(...others.map((rect) => rect.left)) - sheet.right };
  });
  const placed = await right();
  expect(placed.count).toBeGreaterThan(3);
  expect(placed.overlapping).toBe(0);
  expect(placed.gap).toBeGreaterThan(0);
  await shot(page, "7-finished");

  // Reopened: the worksheet, its frozen ink, every result and the lesson link are as they were, and nothing is read again.
  const linked = JSON.parse(h.worksheet.at(-1)!.response) as { submission: { results: { item_id: string; lesson_turn_id?: string }[] } };
  expect(linked.submission.results.find((result) => result.item_id === "q2")!.lesson_turn_id).toBe(args.turn_id);
  const asked = h.worksheet.length;
  await page.reload();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached({ timeout: 60_000 });
  await expect(page.getByTestId("worksheet-explain-q2")).toContainText("看讲解", { timeout: 60_000 });
  expect(await frozen(page)).toEqual(strokes);
  await expect(markOf(page, "q1", "还不对")).toBeAttached();
  await expect(markOf(page, "q3", "答对了")).toBeAttached();
  await expect(page.getByTestId("worksheet-submit")).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(h.worksheet.slice(asked).map((exchange) => exchange.request)).toEqual(h.worksheet.slice(asked).map(() => ""));
  expect((await right()).overlapping).toBe(0);
  await shot(page, "8-reopened");
});

for (const apk of ["this one", "an older one"] as const) test(`worksheet: the pen of the APK (${apk}) writes only in the boxes and never over a control`, async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  await page.addInitScript((zones) => {
    const pen = { cancelled: [] as number[], rects: "", zones: [] as string[] };
    Object.assign(window, { pen, OctosNativeInk: { configure() {}, acknowledge() {}, cancel(id: number) { pen.cancelled.push(id); }, setExclusionRects(rects: string) { pen.rects = rects; },
      ...(zones ? { setInkZones(list: string) { pen.zones.push(list); } } : {}) } });
  }, apk === "this one");
  await open(page);
  const pen = () => page.evaluate(() => (window as unknown as { pen: { cancelled: number[]; rects: string; zones: string[] } }).pen);
  const stroke = (id: number, x: number, y: number) => page.evaluate(([id, x, y]) => {
    const batch = (window as unknown as { __octosNativeInkBatch(batch: unknown): void }).__octosNativeInkBatch;
    batch({ action: "down", pointerId: id, pointerType: "touch", points: [{ x, y, pressure: .5, time: 1 }] });
    batch({ action: "move", pointerId: id, pointerType: "touch", points: [{ x: x! + 10, y: y! + 15, pressure: .5, time: 2 }] });
    batch({ action: "up", pointerId: id, pointerType: "touch", points: [{ x: x! + 20, y: y! + 30, pressure: .5, time: 3 }] });
  }, [id, x, y] as const);
  const middle = async (locator: ReturnType<typeof answer>) => { const box = (await locator.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };
  const over = async (list: string, locator: ReturnType<typeof answer>) => {
    const flat = (JSON.parse(list || "[]") ?? []) as number[], [x, y] = await middle(locator);
    return Array.from({ length: flat.length / 4 }, (_, at) => flat.slice(at * 4, at * 4 + 4)).some(([left, top, right, bottom]) => x >= left! && x < right! && y >= top! && y < bottom!);
  };
  if (apk === "this one") {
    // Told where the boxes are, so nothing is ever drawn elsewhere: the scratch box beside the choices is one of them.
    for (const box of [answer(page, "q2"), scratch(page, "q2"), scratch(page, "q1")]) await expect.poll(async () => over((await pen()).zones.at(-1)!, box)).toBe(true);
    // The line about saving lies over the board, not on it: a box may be moved under it.
    await expect.poll(async () => over((await pen()).rects, page.locator(".learning-history-sync-status"))).toBe(true);
    for (const text of ["q1", "q2"]) expect(await over((await pen()).zones.at(-1)!, item(page, text).locator(".learning-worksheet-prompt"))).toBe(false);
    // While the page glides away nothing may be written, and then only where the boxes are now.
    const told = (await pen()).zones.length;
    await turnTo(page, "q3");
    await expect.poll(async () => over((await pen()).zones.at(-1)!, answer(page, "q3"))).toBe(true);
    expect((await pen()).zones.slice(told)[0]).toBe("[]");
    await turnTo(page, "q2");
    await expect.poll(async () => over((await pen()).zones.at(-1)!, answer(page, "q2"))).toBe(true);
  }
  await stroke(1, ...await middle(answer(page, "q2")));
  await stroke(2, ...await middle(scratch(page, "q2")));
  await expect.poll(() => inkCount(page)).toBe(2);
  // One an older APK draws outside every box is taken back.
  await stroke(3, ...await middle(item(page, "q2").locator(".learning-worksheet-prompt")));
  await expect.poll(async () => (await pen()).cancelled).toContain(3);
  expect(await inkCount(page)).toBe(2);
  // The Activity is told to leave every control in view alone, and to keep the boxes.
  await expect.poll(async () => over((await pen()).rects, page.getByTestId("worksheet-next-page"))).toBe(true);
  await expect.poll(async () => over((await pen()).rects, page.locator(".octos-teacher-avatar"))).toBe(true);
  expect(await over((await pen()).rects, answer(page, "q2"))).toBe(false);
  expect(await over((await pen()).rects, scratch(page, "q2"))).toBe(false);
  await saved(page);
  await turnTo(page, "q3");
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByText("还有 2 题没有答案")).toBeVisible();
  await page.waitForTimeout(600); // two presses of their own, not a double one
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();
  expect((await frozen(page)).map(({ item, region }) => `${item}/${region}`)).toEqual(["q2/answer", "q2/scratch"]);
  await expect(markOf(page, "q1", "还没有作答")).toBeAttached();
  await expect(markOf(page, "q3", "还没有作答")).toBeVisible();
});

test("worksheet: a lost connection loses nothing, and a lesson that arrives at the worksheet waits", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  h.readings = { q2: { status: "read", text: "15", confidence: "high" }, q3: { status: "read", text: "36", confidence: "high" } };
  await open(page);
  await fill(page);
  h.failing.push("/submissions", "/transcription");
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByText("还没交上去，写的都还在。")).toBeVisible();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeAttached();

  // Reloaded with the submission still on this device: the same one is sent, once. Then only the reading is retried.
  await page.reload();
  await expect(page.getByText("暂时没能批改，写的都还在。")).toBeVisible();
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(markOf(page, "q3", "还不对")).toBeAttached();
  await expect(markOf(page, "q2", "还不对")).toBeAttached();
  // (React's development double mount may send it twice; the service answers both with the one submission.)
  const submissions = h.worksheet.filter((exchange) => exchange.url.endsWith("/submissions"));
  expect(new Set(submissions.map((exchange) => exchange.request)).size).toBe(1);
  expect(new Set(submissions.map((exchange) => (JSON.parse(exchange.response) as { submission: { submitted_at: string } }).submission.submitted_at)).size).toBe(1);

  // The first explanation is still being prepared when the learner goes back; it does not start by itself.
  await page.getByTestId("worksheet-explain-q3").click();
  await expect.poll(() => h.invokes.length).toBe(1);
  await page.getByTestId("back-to-worksheet").click();
  h.finishLatest(lesson("竖式题", "63-28", 2));
  await expect(page.getByTestId("worksheet-explain-q3")).toContainText("看讲解", { timeout: 60_000 });
  const play = page.getByRole("button", { name: "播放 OLL 课程", exact: true }), pause = page.getByRole("button", { name: "暂停 OLL 课程", exact: true });
  await expect(play).toBeVisible();
  const framed = await item(page, "q3").boundingBox();
  await page.waitForTimeout(2000);
  await expect(play).toBeVisible();
  expect(await item(page, "q3").boundingBox()).toEqual(framed);
  await page.getByTestId("worksheet-explain-q3").click();
  await expect(pause).toBeVisible();

  // Left part-way for another question's explanation: that one plays from its own beginning.
  await page.getByTestId("back-to-worksheet").click();
  await expect(play).toBeVisible();
  await turnTo(page, "q2");
  await page.getByTestId("worksheet-explain-q2").click();
  await expect.poll(() => h.invokes.length).toBe(2);
  h.finishLatest(lesson("第二课", "36+x=50", 2));
  await expect(pause).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("第二课：先看条件")).toBeVisible();
});

/** After a reload, the read of saved ink is kept waiting for as long as the page says so. */
const holdInk = (page: Page) => page.addInitScript(() => {
  window.__holdInk = sessionStorage.getItem("hold-ink") === "1";
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
    const request = get.call(this, key);
    const wait = () => { if (window.__holdInk) get.call(this, key).addEventListener("success", wait); };
    if (typeof key === "string" && key.startsWith("octos-learning-ink:")) request.addEventListener("success", wait);
    return request;
  };
});

test("worksheet: nothing can be handed in before the saved ink is back", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await holdInk(page);
  await open(page);
  await fill(page);
  await page.evaluate(() => sessionStorage.setItem("hold-ink", "1"));
  await page.reload();
  await expect(page.getByText("正在找回写过的笔迹…")).toBeAttached();
  await expect(page.getByTestId("worksheet-submit")).toBeDisabled();
  await page.evaluate(() => { window.__holdInk = false; });
  await penReady(page);
  expect(await inkCount(page)).toBe(4);
  await handIn(page);
  expect(await frozen(page)).toHaveLength(4);
  const [sent] = h.worksheet.filter((exchange) => exchange.url.endsWith("/submissions"));
  expect((JSON.parse(sent!.request) as { ink: { strokes: unknown[] } }).ink.strokes).toHaveLength(4);
});

for (const board of ["worksheet", "ordinary"] as const) test(`${board} board: leaving for the home page before the saved ink is back keeps the ink`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await holdInk(page);
  if (board === "worksheet") { await open(page); await fill(page); }
  else {
    await page.goto("/board?new-board=1");
    await page.getByRole("button", { name: "书写笔迹" }).click();
    await penReady(page);
    await write(page, page.getByTestId("oll-lesson-board"), [[.4, .4], [.6, .5]]);
    await saved(page);
  }
  const strokes = await inkCount(page), address = page.url();
  expect(strokes).toBeGreaterThan(0);
  const stored = () => page.evaluate(() => new Promise<number>((resolve, reject) => {
    const opening = indexedDB.open("octos-learning-documents");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const all = opening.result.transaction("documents").objectStore("documents").getAll();
      all.onsuccess = () => { opening.result.close(); resolve((all.result as { svg?: string }[]).reduce((most, { svg }) => Math.max(most, svg?.match(/data-octos-ink-drawn-at/gu)?.length ?? 0), 0)); };
    };
  }));
  expect(await stored()).toBe(strokes);
  await page.evaluate(() => sessionStorage.setItem("hold-ink", "1"));
  await page.reload();
  await page.getByRole("button", { name: "返回首页" }).first().click();
  await expect(page).toHaveURL(/\/$/u);
  await page.waitForTimeout(500);
  expect(await stored()).toBe(strokes);
  await page.evaluate(() => { sessionStorage.removeItem("hold-ink"); window.__holdInk = false; });
  await page.goto(address);
  await expect.poll(() => inkCount(page)).toBe(strokes);
});

test("worksheet: one the service will not take is given back to be changed, and that one is not sent again", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await fill(page);
  h.refusing.push({ end: "/submissions", status: 413 });
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByText("写得太多，这次没能交上去。擦掉一些草稿，再交一次。")).toBeVisible();
  await expect(page.getByTestId("worksheet-frozen-ink")).toHaveCount(0);
  await penReady(page);
  expect(await inkCount(page)).toBe(4);

  await page.reload();
  await penReady(page);
  expect(await inkCount(page)).toBe(4);
  const submissions = () => h.worksheet.filter((exchange) => exchange.url.endsWith("/submissions"));
  expect(submissions()).toHaveLength(1);
  await handIn(page);
  await expect(markOf(page, "q1", "还不对")).toBeAttached();
  expect(submissions().map(({ status }) => status)).toEqual([413, 200]);
  expect(new Set(submissions().map(({ request }) => (JSON.parse(request) as { submission_id: string }).submission_id)).size).toBe(2);
});

test("worksheet: a question still finding its place when the learner goes back does not take the camera", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  h.readings = { q2: { status: "read", text: "11", confidence: "high" }, q3: { status: "read", text: "35", confidence: "high" } };
  await open(page);
  await fill(page);
  await handIn(page);
  await turnTo(page, "q2");
  await expect(page.getByTestId("worksheet-explain-q2")).toBeVisible();
  // Back the moment there is a way back, before the frame in which the question would get its place.
  await page.evaluate(() => new Promise<void>((resolve) => {
    const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    new MutationObserver((_, observer) => { const back = find("back-to-worksheet"); if (back) { observer.disconnect(); back.click(); resolve(); } }).observe(document.body, { childList: true, subtree: true });
    find("worksheet-explain-q2")!.click();
  }));
  await expect.poll(() => h.invokes.length).toBe(1);
  await page.waitForTimeout(1200);
  const framed = (await item(page, "q2").boundingBox())!;
  expect(framed.x).toBeGreaterThanOrEqual(0);
  expect(framed.x + framed.width).toBeLessThanOrEqual(1366);
  await expect(page.locator("[data-loading-id]")).toBeAttached();
  h.finishLatest(lesson("填空题", "36+x=50", 2));
  await expect(page.getByTestId("worksheet-explain-q2")).toContainText("看讲解", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(await item(page, "q2").boundingBox()).toEqual(framed);
});

test("worksheet: another account on the same board sees none of it, and the first finds it again", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await fill(page);
  const signIn = (token: string) => page.evaluate((value) => { localStorage.setItem("octos_session_token", value); window.dispatchEvent(new Event("octos:identity-changed")); }, token);
  const asked = h.worksheet.length;
  await signIn("second-login");
  await expect(page.getByTestId("learning-worksheet")).toHaveCount(0);
  // The service is asked whether this account has one here, and says no.
  await page.waitForTimeout(800);
  expect(h.worksheet.slice(asked).map(({ request, response }) => [request, (JSON.parse(response) as { worksheet: unknown }).worksheet])).toEqual([["", null]]);
  await signIn("octos-learn-e2e");
  await penReady(page);
  await expect(page.getByRole("radio", { name: "8", exact: true })).toHaveAttribute("aria-checked", "true");
  expect(await inkCount(page)).toBe(4);
  expect(h.worksheet.slice(asked).every(({ status, request }) => status === 200 && request === "")).toBe(true);
});

test("worksheet: another device finds the board and its worksheet, before and after it is handed in", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page);
  await fill(page);
  const other = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  other.on("pageerror", (error) => errors.push(String(error)));
  await h.install(other);
  await other.goto("/");
  await other.locator("a, button").filter({ hasText: "继续上次的学习" }).filter({ hasText: "小练习" }).click();
  await expect(other.getByTestId("learning-worksheet")).toBeVisible();
  await penReady(other);
  await expect(other.getByText("这张试卷是在别的设备上开始的，那边写的内容不会出现在这里。")).toBeVisible();
  expect(await inkCount(other)).toBe(0);
  await expect(other.getByRole("radio", { name: "8", exact: true })).toHaveAttribute("aria-checked", "false");
  await shot(other, "other-device");

  await handIn(page);
  await other.reload();
  await expect(other.getByTestId("worksheet-frozen-ink")).toBeVisible();
  expect(await frozen(other)).toEqual(await frozen(page));
  await expect(other.getByText("这张试卷是在别的设备上开始的，那边写的内容不会出现在这里。")).toHaveCount(0);
  await other.context().close();
});

test("a board opened without a worksheet has none and asks for none", async ({ page }) => {
  await page.goto("/board?new-board=1");
  await expect(page.locator(".learning-input-dock")).toBeVisible();
  await expect(page.getByRole("button", { name: "书写笔迹" })).toBeVisible();
  await expect(page.getByTestId("learning-worksheet")).toHaveCount(0);
  await expect(page.getByTestId("back-to-worksheet")).toHaveCount(0);
  // Nor for the list of them: opening a board does not wait for that.
  expect(h.worksheet).toEqual([]);
});
