import { expect, test, type Locator, type Page } from "@playwright/test";
import { atRest, Harness, lesson, panTo, write } from "./worksheet-harness";

const SHOTS = process.env.WORKSHEET_SHOTS;
const PROFILE = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" };
/** A quiz with a choice, three plain numbers and a row: see `Harness.seed`. */
const EVERY_KIND = { seed: 34, topic: "移多补少" };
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

type Box = { x: number; y: number; width: number; height: number };
const item = (page: Page, id: string) => page.getByTestId(`worksheet-item-${id}`);
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const sheet = (page: Page) => page.getByTestId("learning-worksheet");
const panel = (page: Page) => page.getByTestId("worksheet-start-panel");
const warmUpCount = (page: Page) => page.getByTestId("worksheet-start-warm-ups");
const questionCount = (page: Page) => page.getByTestId("worksheet-start-questions");
async function openPanel(page: Page) {
  await page.goto("/board?new-board=1");
  await page.getByTestId("worksheet-start-button").click();
}
async function begin(page: Page) {
  await page.getByTestId("worksheet-start").click();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "书写笔迹" })).toHaveAttribute("aria-pressed", "true");
  await atRest(page, sheet(page)); // the opening camera move
}
/** Answers every question: the given choice, or a stroke in every part of the answer box. */
async function fill(page: Page, pickRight = false, order?: string[]) {
  const answers = h.answers();
  /** The button that leads past the questions in view: taken once the next question is not whole in it. */
  let next: Locator | null = null;
  const inView = async (id: string) => {
    const box = (await item(page, id).locator(".learning-worksheet-box, .learning-worksheet-choices").first().boundingBox())!;
    return box.y >= 74 && box.y + box.height <= page.viewportSize()!.height;
  };
  for (const id of order ?? Object.keys(answers)) {
    const key = answers[id]!;
    if (next && !await inView(id)) { await next.click(); await page.waitForTimeout(100); await atRest(page, sheet(page)); next = null; }
    if (key.kind === "choice") {
      const right = key.choice_id!.charCodeAt(0) - 97;
      await item(page, id).getByRole("radio").nth(pickRight ? right : right ? 0 : 1).click();
    } else {
      const parts = key.blanks?.length ?? 1;
      for (let part = 0; part < parts; part += 1) await write(page, page.getByTestId(`worksheet-answer-${id}`), [[(part + .4) / parts, .35], [(part + .5) / parts, .8]]);
    }
    const button = page.getByTestId(`worksheet-next-${id}`);
    if (await button.count()) next = button;
  }
  await expect(page.locator(".learning-ink-status")).toContainText("已保存");
}
async function handIn(page: Page) {
  await page.getByTestId("worksheet-submit").click();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeVisible();
}

test("the first worksheet: the button asks for the profile, goes straight on to the choice, and gives three warm-ups and five questions with no answers", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  await openPanel(page);
  await expect(page.getByTestId("learner-profile-dialog")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("learner-profile-grade").selectOption("primary_2");
  await page.getByTestId("learner-profile-dialog").getByRole("radio", { name: /夯实基础/u }).check();
  await page.getByTestId("learner-profile-dialog").locator("button[type=submit]").click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole("radio", { name: "夯实基础" })).toBeChecked();
  await expect(panel(page).getByRole("radio", { name: "综合" })).toBeChecked();
  await expect(warmUpCount(page)).toHaveValue("3");
  await expect(questionCount(page)).toHaveValue("5");
  const [box, view] = [(await panel(page).locator("section").boundingBox())!, page.viewportSize()!];
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  await shot(page, "1-panel-tv");
  await begin(page);
  expect(new URL(page.url()).search).toBe("");
  await expect(page.locator("[data-testid^='worksheet-item-']")).toHaveCount(8);
  await expect(sheet(page).getByRole("heading", { level: 3 })).toHaveText(["热身", "正卷"]);
  await expect(page.locator(".learning-worksheet-prompt > b")).toHaveText(["热身 1", "热身 2", "热身 3", "1", "2", "3", "4", "5"]);
  await expect(page.locator(".learning-input-dock")).toHaveCount(0);
  // The first question is whole on a small page: its prompt clear of the pen tools, its answer box inside the page.
  const [prompt, answerBox, tools] = await Promise.all([page.locator(".learning-worksheet-prompt").first(), item(page, "w1").locator(".learning-worksheet-box, .learning-worksheet-choices").first(), page.locator(".learning-ink-toolbar")].map(async (part) => (await part.boundingBox())!)) as [Box, Box, Box];
  expect(prompt.y).toBeGreaterThanOrEqual(tools.y + tools.height);
  expect(answerBox.x).toBeGreaterThanOrEqual(0);
  expect(answerBox.y + answerBox.height).toBeLessThanOrEqual(540);
  await shot(page, "2-quiz-tv");
  // From the last warm-up on to the questions: their first comes with the name of their part, clear of the pen tools.
  await page.getByTestId("worksheet-next-w2").click(); await page.waitForTimeout(100); await atRest(page, sheet(page));
  const heading = (await page.getByTestId("worksheet-section-main").locator("span").boundingBox())!, first = (await item(page, "q1").locator(".learning-worksheet-box, .learning-worksheet-choices").first().boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(74); // under the top bar
  expect(heading.x).toBeGreaterThanOrEqual(tools.x + tools.width);
  expect(first.y + first.height).toBeLessThanOrEqual(540);
  await shot(page, "2b-main-tv");

  // Nothing that reached the page says what is right, how it is solved, or which question of the bank it is.
  const answers = h.answers();
  for (const { response } of h.worksheet) {
    expect(response).not.toMatch(/"(?:accepted|answer|explanation|choice_key|params|family_id|instance_id|unit|level|topic|section|pack)"/u);
    for (const key of Object.values(answers)) { expect(response).not.toContain(key.explanation); expect(response).not.toContain(key.family_id); }
  }
  // Reloading brings back the same quiz, not another one.
  const prompts = await page.locator(".learning-worksheet-prompt > span").allInnerTexts();
  await page.reload();
  await expect(sheet(page)).toBeVisible();
  expect(await page.locator(".learning-worksheet-prompt > span").allInnerTexts()).toEqual(prompts);
});

test("a skipped profile still leads to the choice; Escape and a press outside close it; the last choice comes back", async ({ page }) => {
  await openPanel(page);
  await page.getByTestId("learner-profile-skip").click();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  h.saveProfile(PROFILE);
  await openPanel(page);
  await expect(panel(page)).toBeVisible();
  await page.mouse.click(20, 200);
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("worksheet-start-button").click();
  await panel(page).getByRole("radio", { name: "排队与重叠" }).check();
  await panel(page).getByRole("radio", { name: "夯实基础" }).check();
  await warmUpCount(page).fill("0");
  await begin(page);
  // Without warm-ups there is only the title, and the five questions.
  await expect(sheet(page).getByRole("heading")).toHaveText("排队与重叠小测");
  await expect(page.locator(".learning-worksheet-prompt > b")).toHaveText(["1", "2", "3", "4", "5"]);
  await openPanel(page);
  await expect(panel(page).getByRole("radio", { name: "排队与重叠" })).toBeChecked();
  await expect(panel(page).getByRole("radio", { name: "夯实基础" })).toBeChecked();
  // The numbers are for one sheet: the next one starts from the profile again.
  await expect(warmUpCount(page)).toHaveValue("3");
});

test("the whole loop: written, read once in the background, marked, put right, and explained on the right", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  h.saveProfile(PROFILE);
  h.seed = EVERY_KIND.seed;
  await openPanel(page);
  await panel(page).getByRole("radio", { name: EVERY_KIND.topic }).check();
  await begin(page);
  const answers = h.answers(), ids = Object.keys(answers), warmUps = ids.filter((id) => id.startsWith("w")), main = ids.filter((id) => !warmUps.includes(id));
  const choice = ids.find((id) => answers[id]!.kind === "choice")!, row = ids.find((id) => answers[id]!.blanks)!;
  const [sure, misread, wrong] = main.filter((id) => id !== choice && id !== row) as [string, string, string];
  const right = (id: string) => answers[id]!.accepted![0]!;
  h.readings = {
    [sure]: { status: "read", text: right(sure)[0]!, confidence: "high" }, [misread]: { status: "read", text: "97", confidence: "high" },
    [wrong]: { status: "read", text: "96", confidence: "high" }, [row]: { status: "read", texts: [right(row)[0]!, "95"], confidence: "medium" },
    ...Object.fromEntries(warmUps.map((id) => [id, { status: "read", text: right(id)[0]!, confidence: "high" }])),
  };
  h.holdReadings = true;
  await fill(page);
  await shot(page, "3-written");
  await handIn(page);
  await expect(item(page, sure)).toContainText("正在看你写的答案");
  await expect.poll(() => h.readingJobs.length).toBe(1);

  // Closed while the answers are being read: opened again, the same reading is waited for, and no second one is made.
  await page.reload();
  await expect(page.getByTestId("worksheet-frozen-ink")).toBeVisible();
  await expect(item(page, sure)).toContainText("正在看你写的答案");
  h.finishReadings();
  await expect(item(page, sure)).toContainText("答对了");
  expect(h.readingJobs).toHaveLength(1);
  const { args, image } = h.readingJobs[0]!;
  expect(image.subarray(1, 4).toString("latin1")).toBe("PNG");
  expect((args.items as { item_id: string }[]).map(({ item_id }) => item_id).sort()).toEqual(ids.filter((id) => id !== choice).sort());
  // The reader knows the questions by their place on the sheet, warm-ups or not.
  expect((args.items as { item_id: string; label: string }[]).map(({ item_id, label }) => [item_id, label])).toEqual(ids.flatMap((id, index) => id === choice ? [] : [[id, String(index + 1)]]));
  expect(h.uploadedFor).toEqual(["learner"]);
  expect((args.items as { item_id: string; blanks?: number }[]).find(({ item_id }) => item_id === row)).toMatchObject({ answer_format: "row", blanks: 2 });
  for (const id of ids) expect(JSON.stringify(args)).not.toContain(answers[id]!.explanation);
  if (SHOTS) (await import("node:fs")).writeFileSync(`${SHOTS}/4-composite.png`, image);

  // Settled questions bring their explanation; the uncertain one asks and says nothing yet.
  for (const id of [choice, sure, misread, wrong]) await expect(page.getByTestId(`worksheet-explanation-${id}`)).toHaveText(answers[id]!.explanation);
  await expect(page.getByTestId(`worksheet-explanation-${row}`)).toHaveCount(0);
  for (const { response } of h.worksheet) expect(response).not.toContain(answers[row]!.explanation);

  await expect(sheet(page).locator("header")).toContainText("还有 1 题要你确认");
  // Read with confidence, but wrongly: one press, the number, done.
  await panTo(page, item(page, misread));
  await expect(item(page, misread)).toContainText("我看到的是：97");
  await shot(page, "5-misread");
  await page.getByTestId(`worksheet-misread-${misread}`).click();
  await page.keyboard.type(right(misread)[0]!);
  await page.keyboard.press("Enter");
  await expect(item(page, misread)).toContainText("答对了");
  await panTo(page, item(page, row));
  const parts = page.getByTestId(`worksheet-confirm-${row}`).getByRole("textbox");
  await expect(parts.nth(1)).toHaveValue("95");
  await shot(page, "6-row");
  await parts.nth(1).fill(right(row)[1]!);
  await page.keyboard.press("Enter");
  await expect(item(page, row)).toContainText("答对了");
  await expect(page.getByTestId(`worksheet-explanation-${row}`)).toHaveText(answers[row]!.explanation);

  // Warm-ups are counted for themselves, not into the five; it is said at both ends of the sheet.
  await expect(sheet(page).locator("footer")).toHaveText("热身 3/3 · 正卷 3/5");
  await shot(page, "6b-score");
  await expect(page.getByTestId("worksheet-score")).toHaveText("热身 3/3 · 正卷 3/5");

  // One lesson, on the right, asked for as math with what the learner wrote; the answer is in neither text.
  await panTo(page, item(page, wrong));
  await page.getByTestId(`worksheet-explain-${wrong}`).click();
  await expect.poll(() => h.invokes.length).toBe(1);
  const sent = h.invokes[0]!.args;
  expect(sent).toMatchObject({ plugins: ["math"], plugin_source: "context" });
  expect(sent.current_lesson).toContain("学生的答案：96");
  expect(sent.learner_request).toMatch(/^请讲解练习第 \d 题：/u);
  for (const text of [sent.learner_request, sent.current_lesson]) expect(text).not.toContain(answers[wrong]!.explanation);
  h.finishLatest(lesson("移多补少", "a=b", 4));
  await expect(page.getByText("移多补少：先看条件")).toBeVisible({ timeout: 60_000 });
  const [left, card] = [(await sheet(page).boundingBox())!, (await page.getByText("移多补少：先看条件").boundingBox())!];
  expect(card.x).toBeGreaterThan(left.x + left.width);
  await shot(page, "7-lesson");
});

for (const [name, prepare] of [["the model takes no images", () => { h.readerFailure = "WORKSHEET_VISION_UNSUPPORTED"; }], ["Learning Coach cannot read worksheets yet", () => { h.readerMissing = true; }]] as const) {
  test(`${name}: the learner types what they wrote and it is marked`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 960, height: 540 });
    h.saveProfile(PROFILE);
    prepare();
    await openPanel(page);
    await begin(page);
    await fill(page, true);
    await handIn(page);
    await expect(sheet(page)).toContainText("现在用的模型看不了手写");
    await expect(page.getByRole("button", { name: "再看一次" })).toHaveCount(0);
    const answers = h.answers(), written = Object.keys(answers).filter((id) => answers[id]!.kind !== "choice");
    for (const id of written) {
      await panTo(page, item(page, id));
      if (id === written[0]) await shot(page, `8-typed-${h.readerMissing ? "missing" : "vision"}`);
      const fields = page.getByTestId(`worksheet-confirm-${id}`).getByRole("textbox");
      for (const [index, text] of answers[id]!.accepted![0]!.entries()) await fields.nth(index).fill(text);
      await page.keyboard.press("Enter");
      await expect(item(page, id)).toContainText("答对了");
    }
    await expect(sheet(page)).not.toContainText("看不了手写");
    // What was typed is what counts, on any device that opens the board later.
    await page.reload();
    for (const id of written) await expect(item(page, id)).toContainText("答对了");
  });
}

test("a reading that failed once can be tried again, with a new image", async ({ page }) => {
  h.saveProfile(PROFILE);
  h.readerFailure = "WORKSHEET_READING_FAILED";
  await openPanel(page);
  await begin(page);
  await fill(page);
  await handIn(page);
  const [id, key] = Object.entries(h.answers()).find(([, answer]) => answer.kind !== "choice")!;
  await expect(page.getByTestId(`worksheet-confirm-${id}`)).toBeVisible();
  h.readerFailure = null;
  h.readings = { [id]: { status: "read", confidence: "high", ...(key.blanks ? { texts: key.accepted![0] } : { text: key.accepted![0]![0] }) } };
  await panTo(page, item(page, id));
  await item(page, id).getByRole("button", { name: "再看一次" }).click();
  await expect(item(page, id)).toContainText("答对了");
  expect(new Set(h.readingJobs.map((job) => job.filename)).size).toBe(h.readingJobs.length);
  expect((h.readingJobs.at(-1)!.args.items as unknown[])).toHaveLength(1);
});

test("a reading that cannot be looked up again is not sent twice; the learner can type meanwhile, and it is found later", async ({ page }) => {
  h.saveProfile(PROFILE);
  h.holdReadings = true;
  await openPanel(page);
  await begin(page);
  await fill(page);
  await handIn(page);
  await expect.poll(() => h.readingJobs.length).toBe(1);
  h.jobsUnreachable = true;
  const answers = h.answers();
  h.readings = Object.fromEntries(Object.entries(answers).flatMap(([id, key]) => key.accepted ? [[id, { status: "read" as const, confidence: "high" as const, ...(key.blanks ? { texts: key.accepted[0] } : { text: key.accepted[0]![0] }) }]] : []));
  h.finishReadings();
  await page.reload();
  await expect(page.getByTestId("worksheet-confirm-w1").getByRole("textbox")).toBeVisible();
  await panTo(page, item(page, "w1"));
  await page.getByTestId("worksheet-confirm-w1").getByRole("textbox").fill(answers.w1!.accepted![0]![0]!);
  await page.keyboard.press("Enter");
  await expect(item(page, "w1")).toContainText("答对了");
  h.jobsUnreachable = false;
  await panTo(page, item(page, "w2"));
  await item(page, "w2").getByRole("button", { name: "再看一次" }).click();
  await expect(item(page, "w2")).toContainText("答对了");
  expect([h.readingJobs.length, h.uploadedFor.length]).toEqual([1, 1]);
});

test("an upload that hangs ends in typing the answer; with another profile selected, no handwriting leaves at all", async ({ page }) => {
  test.setTimeout(90_000);
  h.saveProfile(PROFILE);
  h.holdUploads = true;
  await openPanel(page);
  await begin(page);
  await fill(page);
  await handIn(page);
  await expect(item(page, "w1")).toContainText("正在看你写的答案");
  await expect(page.getByTestId("worksheet-confirm-w1")).toBeVisible({ timeout: 30_000 });
  expect([h.uploadedFor, h.readingJobs]).toEqual([["learner"], []]);
  // The same login, another of its profiles.
  h.holdUploads = false;
  await page.evaluate(() => { localStorage.setItem("selected_profile", "sibling"); });
  await panTo(page, item(page, "w1"));
  await item(page, "w1").getByRole("button", { name: "再看一次" }).click();
  await page.waitForTimeout(1500);
  expect([h.uploadedFor, h.readingJobs]).toEqual([["learner"], []]);
});

test("a quiz that cannot be made says so and can be asked for again", async ({ page }) => {
  h.saveProfile(PROFILE);
  await openPanel(page);
  await expect(panel(page)).toBeVisible();
  h.failing = ["/worksheets"];
  await page.getByTestId("worksheet-start").click();
  await expect(page.getByTestId("worksheet-opening")).toContainText("暂时出不了试卷");
  await page.getByTestId("worksheet-opening").getByRole("button").click();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId("worksheet-opening")).toHaveCount(0);
});

/** Two boxes on the page, neither reaching into the other. */
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
const boxOf = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

for (const { warmUps, main, topic, columns } of [{ warmUps: 10, main: 5, topic: "综合", columns: 2 }, { warmUps: 20, main: 10, topic: "排队与重叠", columns: 3 }]) {
  test(`${warmUps} warm-ups and ${main} questions on a TV: two to a row, all written, read from one image, and marked`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 960, height: 540 });
    h.saveProfile({ ...PROFILE, default_warmup_count: warmUps });
    await openPanel(page);
    await expect(warmUpCount(page)).toHaveValue(String(warmUps));
    await panel(page).getByRole("radio", { name: topic }).check();
    await questionCount(page).fill(String(main));
    await begin(page);
    await expect(page.locator(".learning-worksheet-prompt > b")).toHaveText([...Array.from({ length: warmUps }, (_, index) => `热身 ${index + 1}`), ...Array.from({ length: main }, (_, index) => String(index + 1))]);

    const answers = h.answers(), ids = Object.keys(answers), written = ids.filter((id) => answers[id]!.kind !== "choice");
    expect(new Set(Object.values(answers).map((key) => key.explanation + key.family_id + JSON.stringify(key.accepted))).size).toBeGreaterThan(ids.length - 3);
    for (const { response } of h.worksheet) for (const key of Object.values(answers)) { expect(response).not.toContain(key.explanation); expect(response).not.toContain(key.family_id); }
    const order = [...Array.from({ length: warmUps }, (_, index) => `w${index + 1}`), ...Array.from({ length: main }, (_, index) => `q${index + 1}`)];
    h.readings = Object.fromEntries(written.map((id) => [id, { status: "read", confidence: "high", ...(answers[id]!.blanks ? { texts: answers[id]!.accepted![0] } : { text: id === "w2" ? "777" : answers[id]!.accepted![0]![0] }) }]));
    h.holdReadings = true;
    // One view after another, two rows each: whole, clear of the bar and the pen tools, and large enough to write in.
    const tools = (await page.locator(".learning-ink-toolbar").boundingBox())!;
    // The app shows a view whole below its tools, smaller than the web page does; its arrow is then as large as the tools.
    const [least, leastArrow] = await page.evaluate(() => document.documentElement.dataset.runtimePlatform === "android") ? [75, 27] : [90, 42];
    for (let first = 1; first <= warmUps; first += 4) {
      const view = [0, 1, 2, 3].map((more) => first + more).filter((n) => n <= warmUps).map((n) => `w${n}`);
      for (const id of view) {
        const [answer, scratch] = [await boxOf(page, `worksheet-answer-${id}`), await boxOf(page, `worksheet-scratch-${id}`)];
        expect(answer.height, id).toBeGreaterThanOrEqual(least);
        expect(answer.width, id).toBeGreaterThanOrEqual(least * 1.4);
        expect(apart(answer, scratch), id).toBe(true);
        for (const box of [answer, scratch]) {
          expect(box.x, id).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, id).toBeLessThanOrEqual(960);
          expect(box.y, id).toBeGreaterThanOrEqual(74);
          expect(box.y + box.height, id).toBeLessThanOrEqual(540);
          expect(apart(box, tools), id).toBe(true);
        }
        const prompt = item(page, id).locator(".learning-worksheet-prompt");
        expect(await prompt.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), id).toBe(true);
        expect(apart((await prompt.locator("b").boundingBox())!, tools), id).toBe(true);
      }
      await shot(page, `9-${warmUps}-view-${first}`);
      const next = page.getByTestId(`worksheet-next-${view[1]}`), button = (await next.boundingBox())!;
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(leastArrow);
      // Nothing lies over it, the teacher least of all.
      expect(await next.evaluate((element) => { const { x, y, width, height } = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(x + width / 2, y + height / 2)); })).toBe(true);
      for (const id of view) await write(page, page.getByTestId(`worksheet-answer-${id}`), [[.4, .35], [.5, .8]]);
      await next.click(); await page.waitForTimeout(100); await atRest(page, sheet(page));
    }
    await fill(page, true, order.slice(warmUps));
    const footerAt = async () => (await sheet(page).locator("footer").boundingBox())!.y, lastAt = async () => (await item(page, order.at(-1)!).boundingBox())!.y;
    const before = await lastAt();
    await handIn(page);
    // Handed in, the warm-ups open for their results; the question the learner is at stays where it is.
    expect(Math.abs(await lastAt() - before)).toBeLessThan(2);
    expect(await footerAt()).toBeGreaterThan(before);
    await expect.poll(() => h.readingJobs.length).toBe(1);
    const { args, image } = h.readingJobs[0]!, asked = args.items as { item_id: string; label: string }[];
    expect(asked.map(({ item_id, label }) => [item_id, label])).toEqual(order.flatMap((id, index) => written.includes(id) ? [[id, String(index + 1)]] : []));
    if (SHOTS) (await import("node:fs")).writeFileSync(`${SHOTS}/9-${warmUps}-composite.png`, image);
    const [width, height] = [image.readUInt32BE(16), image.readUInt32BE(20)];
    expect(Math.max(width, height)).toBeLessThanOrEqual(3072);
    expect(height / width).toBeLessThan(columns === 2 ? 2.2 : 2.6);
    h.finishReadings();
    const last = order.filter((id) => written.includes(id)).at(-1)!;
    await expect(item(page, last)).toContainText("答对了");
    await expect(page.getByTestId("worksheet-score")).toHaveText(`热身 ${warmUps - 1}/${warmUps} · 正卷 ${main}/${main}`);

    // Every result is under its own question, whole, and the ink is still in its boxes.
    for (const id of ["w1", "w2", `w${warmUps - 1}`, `w${warmUps}`]) {
      await panTo(page, item(page, id));
      const cell = (await item(page, id).boundingBox())!, answer = await boxOf(page, `worksheet-answer-${id}`), result = (await item(page, id).locator(".learning-worksheet-result").boundingBox())!;
      const explanation = await boxOf(page, `worksheet-explanation-${id}`), ink = (await page.locator(`[data-worksheet-item=${id}][data-worksheet-ink-region=answer] path`).first().boundingBox())!;
      expect(result.y).toBeGreaterThanOrEqual(answer.y + answer.height - 1);
      expect(explanation.y + explanation.height).toBeLessThanOrEqual(cell.y + cell.height + 1);
      expect(ink.x).toBeGreaterThanOrEqual(answer.x - 4);
      expect(ink.y).toBeGreaterThanOrEqual(answer.y - 4);
      expect(ink.y + ink.height).toBeLessThanOrEqual(answer.y + answer.height + 4);
    }
    await panTo(page, item(page, "w2"));
    await shot(page, `9-${warmUps}-results`);
    await page.getByTestId("worksheet-misread-w2").click();
    await shot(page, `9-${warmUps}-correct`);
    await page.keyboard.type(answers.w2!.accepted![0]![0]!);
    await page.keyboard.press("Enter");
    await expect(item(page, "w2")).toContainText("答对了");
    // Opened again, at whatever size: the same places.
    const places = async () => {
      const whole = (await sheet(page).boundingBox())!, one = (await item(page, "w2").boundingBox())!;
      return [(one.y - whole.y) / whole.height, one.height / whole.height];
    };
    const kept = await places();
    await page.reload();
    await expect(item(page, "w2")).toContainText("答对了");
    await atRest(page, sheet(page));
    for (const [index, value] of (await places()).entries()) expect(value).toBeCloseTo(kept[index]!, 3);
  });
}

test("the numbers set in the settings are where the next worksheet starts, on another device too", async ({ page, browser }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  h.saveProfile(PROFILE);
  const other = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await h.install(other);
  await openPanel(other);
  await expect(warmUpCount(other)).toHaveValue("3");
  await page.goto("/settings?tab=learner");
  await expect(page.getByTestId("learner-profile-warm-ups")).toHaveValue("3");
  await page.getByTestId("learner-profile-warm-ups").fill("10");
  await page.getByTestId("learner-profile-questions").fill("8");
  await page.getByTestId("learner-profile-form").getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByTestId("learner-profile-form").getByRole("status")).toContainText("保存好了");
  expect(h.profileOf("learner")).toMatchObject({ default_warmup_count: 10, default_question_count: 8 });
  for (const device of [page, other]) {
    await openPanel(device);
    await expect(warmUpCount(device)).toHaveValue("10");
    await expect(questionCount(device)).toHaveValue("8");
  }
  // Out of range: said in the panel, which still fits, and nothing is started.
  for (const text of ["-1", "1.5", "100", "1e1", "25"]) {
    await warmUpCount(page).fill(text);
    await page.getByTestId("worksheet-start").click();
    await expect(panel(page).getByRole("alert")).toHaveText("请填整数：热身题 0 到 20，正卷题 1 到 20");
    await expect(warmUpCount(page)).toHaveValue(text);
  }
  await shot(page, "10-panel-wrong");
  const box = (await panel(page).locator("section").boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(540);
  await warmUpCount(page).fill("0");
  await questionCount(page).fill("1");
  await begin(page);
  await expect(page.locator(".learning-worksheet-prompt > b")).toHaveText(["1"]);
  await expect(sheet(page).getByRole("heading", { level: 3 })).toHaveCount(0);
  await other.context().close();
});

test("a stroke that ran off the paper ends at its edge once handed in, and stays off the lesson side", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  h.saveProfile(PROFILE);
  await openPanel(page);
  await warmUpCount(page).fill("4");
  await questionCount(page).fill("1");
  await begin(page);
  // From the scratch box of the right-hand question, straight on to far beyond the paper.
  const paper = (await sheet(page).boundingBox())!, scratch = await boxOf(page, "worksheet-scratch-w2"), y = scratch.y + scratch.height * .6;
  const reach = Math.min(1590, paper.x + paper.width + 300);
  expect(reach - paper.x - paper.width).toBeGreaterThan(120);
  await page.mouse.move(scratch.x + 30, y);
  await page.mouse.down();
  await page.mouse.move(reach, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(80);
  /** Whether hiding the frozen ink changes anything in this part of the page. */
  const hasInk = async (clip: Box) => {
    const ink = page.getByTestId("worksheet-frozen-ink"), seen = await page.screenshot({ clip });
    await ink.evaluate((element) => { element.style.visibility = "hidden"; });
    const without = await page.screenshot({ clip });
    await ink.evaluate((element) => { element.style.visibility = ""; });
    return !seen.equals(without);
  };
  await page.getByTestId("worksheet-next-w2").click();
  await page.waitForTimeout(100);
  await atRest(page, sheet(page));
  await page.getByTestId("worksheet-submit").click();
  await handIn(page);
  await expect(page.getByTestId("worksheet-explain-w2")).toBeVisible();
  // The whole stroke was handed in: it goes on beyond the paper, which is as wide as the frozen ink's own frame.
  const [stroke, paperWidth] = await page.getByTestId("worksheet-frozen-ink").evaluate((element) => {
    const { x, width } = element.querySelector<SVGGElement>("[data-worksheet-item=w2]")!.getBBox();
    return [x + width, (element as unknown as SVGSVGElement).viewBox.baseVal.width];
  });
  expect(stroke).toBeGreaterThan(paperWidth! + 100);
  await panTo(page, item(page, "w2"));
  await page.getByTestId("worksheet-explain-w2").click();
  await expect.poll(() => h.invokes.length).toBe(1);
  h.finishLatest(lesson("热身", "36+27", 1));
  await expect(page.getByTestId("back-to-worksheet")).toBeVisible();
  await expect(page.getByTestId("worksheet-explain-w2")).toContainText("看这道题的讲解", { timeout: 60_000 });
  await page.getByTestId("back-to-worksheet").click();
  await page.waitForTimeout(400);
  await atRest(page, sheet(page));
  await panTo(page, item(page, "w2"));
  await atRest(page, sheet(page));
  const now = (await sheet(page).boundingBox())!, box = await boxOf(page, "worksheet-scratch-w2"), edge = now.x + now.width, row = { y: box.y, height: box.height };
  expect(await hasInk({ x: box.x, width: box.width, ...row })).toBe(true);
  expect(await hasInk({ x: edge + 2, width: 1600 - edge - 2, ...row })).toBe(false);
  await shot(page, "11-overrun");
});

for (const online of [true, false]) test(`opened again with ${online ? "a slow" : "no"} connection, the board starts at the question in hand, where it now is`, async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  h.saveProfile({ ...PROFILE, default_warmup_count: 12 });
  await openPanel(page);
  await questionCount(page).fill("1");
  await begin(page);
  // Handed in on another device, or in another tab: here the worksheet is known only as it was being answered.
  await write(page, page.getByTestId("worksheet-answer-w1"), [[.4, .35], [.5, .8]]);
  await expect(item(page, "w1")).toHaveAttribute("data-active", "");
  await page.waitForTimeout(400);
  const made = h.worksheet.map(({ response }) => (JSON.parse(response) as { worksheet?: { worksheet_id: string } }).worksheet?.worksheet_id).find(Boolean)!;
  const handedIn = await page.evaluate(async (id) => (await fetch(`/api/learn/history/worksheets/${id}/submissions`, { method: "POST", headers: { authorization: "Bearer octos-learn-e2e", "x-learning-owner": "learner", "content-type": "application/json" },
    body: JSON.stringify({ submission_id: crypto.randomUUID(), choices: {}, ink: { format: "octos.worksheet-ink", version: 1, strokes: [] } }) })).status, made);
  expect(handedIn).toBe(200);
  await page.route((url) => url.pathname.startsWith("/api/learn/history/worksheets"), async (route) => {
    if (!online) return route.abort("connectionfailed");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.fallback();
  });
  await page.reload();
  await expect(online ? page.getByTestId("worksheet-explanation-w1") : page.getByText("暂时打不开这份练习，写过的都还在。")).toBeAttached();
  await page.waitForTimeout(400);
  await atRest(page, sheet(page));
  await shot(page, `12-reopened-${online}`);
  // Whole and in sight: its boxes, and under them its result.
  for (const part of [page.getByTestId("worksheet-answer-w1"), ...(online ? [page.getByTestId("worksheet-explanation-w1")] : [])]) {
    const box = (await part.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(46);
    expect(box.y + box.height).toBeLessThanOrEqual(540);
  }
});
