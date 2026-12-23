import { expect, test, type Page } from "@playwright/test";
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
async function fill(page: Page, pickRight = false) {
  const answers = h.answers();
  for (const [id, key] of Object.entries(answers)) {
    if (key.kind === "choice") {
      const right = key.choice_id!.charCodeAt(0) - 97;
      await item(page, id).getByRole("radio").nth(pickRight ? right : right ? 0 : 1).click();
    } else {
      const parts = key.blanks?.length ?? 1;
      for (let part = 0; part < parts; part += 1) await write(page, page.getByTestId(`worksheet-answer-${id}`), [[(part + .4) / parts, .35], [(part + .5) / parts, .8]]);
    }
    const next = page.getByTestId(`worksheet-next-${id}`);
    if (await next.count()) { await next.click(); await page.waitForTimeout(100); await atRest(page, sheet(page)); }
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
  await expect(panel(page).getByRole("checkbox", { name: "包含热身题" })).toBeChecked();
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
  for (const id of ["w1", "w2", "w3"]) { await page.getByTestId(`worksheet-next-${id}`).click(); await page.waitForTimeout(100); await atRest(page, sheet(page)); }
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
  await panel(page).getByRole("checkbox", { name: "包含热身题" }).uncheck();
  await begin(page);
  // Without warm-ups there is only the title, and the five questions.
  await expect(sheet(page).getByRole("heading")).toHaveText("排队与重叠小测");
  await expect(page.locator(".learning-worksheet-prompt > b")).toHaveText(["1", "2", "3", "4", "5"]);
  await openPanel(page);
  await expect(panel(page).getByRole("radio", { name: "排队与重叠" })).toBeChecked();
  await expect(panel(page).getByRole("radio", { name: "夯实基础" })).toBeChecked();
  await expect(panel(page).getByRole("checkbox", { name: "包含热身题" })).not.toBeChecked();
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
