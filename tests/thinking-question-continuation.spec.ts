// Needs the OLL player that shows a thinking question with no reference answer (0.32.0).
// Offline, integrated: the real /board workspace with its service boundary mocked (the UI-protocol WebSocket and the
// file fetches). Four earlier lessons are on the board; the learner asks about the first lesson's thinking question.
// Nothing leaves 127.0.0.1: every other request is aborted and counted.
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { writeFileSync } from "node:fs";

// Screenshots and a run summary are written only when a folder is named.
const SHOTS = process.env.THINKING_QUESTION_SHOTS;
const SAME = "如果把这个条件去掉，结论还成立吗？";
const lesson = (title: string, cond: string, latex: string, prompt: string) => ({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title, goals: [title],
    reflections: [{ as: "think", anchor: "eq", availability: { kind: "after_lesson" }, prompt }] },
  steps: [
    { key: "s1", purpose: "写出条件", beats: [{ key: "b1", say: "先看条件。", actions: [{ do: "write", as: "cond", kind: "note", role: "conclusion", content: { text: cond }, place: { relation: "new_region", region_role: "lesson_origin" } }] }] },
    { key: "s2", purpose: "推出结论", beats: [{ key: "b2", say: "得到结论。", actions: [{ do: "write", as: "eq", kind: "math", role: "derivation", content: { latex }, place: { relation: "below", anchor: "cond" } }] }] },
  ],
  close: { summary: "完成", focus: ["eq"] },
});
const EARLIER = [
  ["t1-isosceles", lesson("等腰三角形的两个底角", "已知 AB = AC", "\\angle B = \\angle C", SAME)],
  ["t2-linear", lesson("一次函数的图像", "已知 k = 2，b = 1", "y = 2x + 1", "斜率变成负数，图像会怎样？")],
  ["t3-fractions", lesson("分数的加法", "已知分母不同", "\\frac{1}{2} + \\frac{1}{3} = \\frac{5}{6}", "为什么要先通分？")],
  ["t4-parallelogram", lesson("平行四边形的对角线", "已知 ABCD 是平行四边形", "AO = OC,\\ BO = OD", SAME)],
] as const;
const FOLLOW_UP = (title: string) => ({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title, goals: ["想清楚条件的作用"] },
  steps: [{ key: "f1", purpose: "去掉条件再看", beats: [{ key: "fb1", say: "如果没有 AB = AC，底角还相等吗？", actions: [
    { do: "write", as: "why", kind: "note", role: "conclusion", content: { text: "去掉 AB = AC：两个底角不一定相等" }, place: { relation: "new_region", region_role: "lesson_origin" } },
    { do: "write", as: "eg", kind: "math", role: "derivation", content: { latex: "AB = 3,\\ AC = 5 \\Rightarrow \\angle B > \\angle C" }, place: { relation: "below", anchor: "why" } },
  ] }] }],
  close: { summary: "条件决定结论", focus: ["eg"] },
});

interface Job { job_id: string; status: "running" | "succeeded"; path?: string; body?: unknown; turnId: string }
interface Harness {
  invokes: Array<{ args: Record<string, unknown> }>;
  outside: string[];
  /** Every /api/ request the page made, as answered here: the dev server's proxy is never reached. */
  api: string[];
  holdInvoke: boolean;
  invokeOutcome: "job" | "fail";
  releaseInvoke?: () => void;
  jobs: Job[];
}

async function install(page: Page, h: Harness) {
  await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => { h.outside.push(route.request().url()); return route.abort(); });
  // Any other /api/ path is refused here, so nothing goes through the dev server's proxy to a backend. Registered
  // first, so the specific mocks below take precedence (Playwright tries the latest route first).
  await page.route((url) => url.pathname.startsWith("/api/"), (route) => {
    h.api.push(`${route.request().method()} ${new URL(route.request().url()).pathname} -> 503 (refused locally)`);
    return route.fulfill({ status: 503, body: "offline test" });
  });
  await page.addInitScript(() => {
    localStorage.setItem("octos_session_token", "octos-learn-e2e");
    localStorage.setItem("selected_profile", "learner");
    localStorage.setItem("octos_learning_auto_camera", "false");
    localStorage.setItem("octos_learning_input_mode", "text");
  });
  await page.route("**/api/auth/status", (route) => (h.api.push("GET /api/auth/status -> mock"), route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true, admin_token_login_enabled: true, allow_self_registration: false } })));
  await page.route("**/api/auth/me", (route) => (h.api.push("GET /api/auth/me -> mock"), route.fulfill({ json: { user: { id: "learner", email: "learner@example.test", name: "Learner" }, portal: { accessible_profiles: [{ id: "learner", name: "Learner" }], can_access_admin_portal: false, home_profile_id: "learner" } } })));
  const files = () => h.jobs.flatMap((job, index) => job.status === "succeeded" && job.path ? [{ path: job.path, body: job.body, at: index }] : []);
  await page.route((url) => url.pathname === "/api/files" || url.pathname.startsWith("/api/files/"), (route) => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get("path") ?? decodeURIComponent(url.pathname.replace(/^\/api\/files\//, ""));
    const file = files().find((candidate) => candidate.path === path);
    h.api.push(`GET /api/files ${path} -> ${file ? "mock" : "404"}`);
    return file ? route.fulfill({ json: file.body }) : route.fulfill({ status: 404, body: "not found" });
  });
  let session = "";
  const wire = (job: Job) => ({ job_id: job.job_id, batch_id: `${job.job_id}-batch`, profile_id: "learner", session_id: session,
    action_id: "learning.lesson.generate", skill_id: "learning-coach", status: job.status,
    created_at: "2026-12-20T00:00:00Z", updated_at: new Date().toISOString(),
    ...(job.status === "succeeded" && job.path ? { materialized_paths: [job.path] } : {}) });
  await page.routeWebSocket(/\/api\/ui-protocol\/ws/, (ws: WebSocketRoute) => {
    const reply = (id: unknown, result: unknown) => ws.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
    ws.onMessage(async (message) => {
      const frame = JSON.parse(String(message)) as { id?: unknown; method: string; params?: Record<string, unknown> };
      if (frame.id === undefined) return;
      const params = frame.params ?? {};
      if (typeof params.session_id === "string" && params.session_id.startsWith("learn-")) session = params.session_id.split("#")[0]!;
      switch (frame.method) {
        case "session/open": return reply(frame.id, { opened: { session_id: params.session_id, active_profile_id: "learner", capabilities: { supported_features: ["skill.actions.v1", "skill.action_jobs.v1", "event.file_attached.v1", "projection.envelope.v2"] } } });
        case "session/files.list": return reply(frame.id, { files: files().map((file) => ({ filename: file.path.split("/").at(-1), path: file.path, size_bytes: 1000, modified_at: new Date(Date.UTC(2026, 11, 20, 0, file.at)).toISOString() })) });
        case "skill/action/list": return reply(frame.id, { actions: ["learning.lesson.generate", "learning.lesson.generate-from-camera", "learning.lesson.generate-from-selection"].map((id) => ({ id, input_schema: { properties: { learner_request: {}, current_lesson: {} } } })) });
        case "skill/action/invoke": {
          const args = params.arguments as Record<string, unknown>;
          h.invokes.push({ args });
          if (h.holdInvoke) await new Promise<void>((resolve) => { h.releaseInvoke = resolve; });
          if (h.invokeOutcome === "fail") return reply(frame.id, { action_id: params.action_id, ok: false, results: [{ success: false, output: "模拟的服务失败" }] });
          const job: Job = { job_id: `job-${h.jobs.length + 1}`, status: "running", turnId: String(args.turn_id) };
          h.jobs.push(job);
          return reply(frame.id, { action_id: params.action_id, ok: true, queued: 1, jobs: [wire(job)] });
        }
        case "skill/action/job/list": return reply(frame.id, { jobs: params.action_id === undefined || params.action_id === "learning.lesson.generate" ? h.jobs.map(wire) : [] });
        case "skill/action/job/read": return reply(frame.id, { job: wire(h.jobs.find((job) => job.job_id === params.job_id) ?? h.jobs.at(-1)!) });
        case "session/list": return reply(frame.id, { sessions: [] });
        default: return reply(frame.id, {});
      }
    });
  });
}

/** The mocked service finishes the latest job: its lesson file appears (named by the request's turn, as the service does). */
function finishLatest(h: Harness, body: unknown) {
  const job = h.jobs.at(-1)!;
  job.path = `study/oll/${job.turnId}.octos-lesson.json`;
  job.body = body;
  job.status = "succeeded";
}

/** Pans the board, as a learner would (wheel, then a drag with the hand tool), until the target is inside the view. */
async function panTo(page: Page, target: import("@playwright/test").Locator) {
  const view = page.viewportSize()!;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const box = await target.boundingBox();
    if (!box) return;
    const dx = box.x + box.width / 2 - view.width / 2;
    const dy = box.y + box.height / 2 - view.height / 2;
    if (Math.abs(dx) < view.width / 2 - box.width / 2 - 20 && Math.abs(dy) < view.height / 2 - box.height / 2 - 120) return;
    const start = { x: 180, y: view.height / 2 };
    if (attempt % 2 === 0) {
      await page.mouse.move(start.x, start.y);
      await page.mouse.wheel(dx, dy);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x - dx, start.y - dy, { steps: 12 });
      await page.mouse.up();
    }
    await page.waitForTimeout(400);
  }
}

/** Four earlier lessons, each asked in the composer and delivered by the mocked service, as on a real board. */
async function seedFourLessons(page: Page, h: Harness) {
  await page.goto("/board");
  for (const [index, [, body]] of EARLIER.entries()) {
    await expect(page.getByLabel("输入学习问题")).toBeEnabled();
    await page.getByLabel("输入学习问题").fill(`讲讲${body.lesson.title}`);
    await page.getByRole("button", { name: "发送问题" }).click();
    await expect.poll(() => h.jobs.length).toBe(index + 1);
    finishLatest(h, body);
    await expect(page.getByTestId("oll-reflection-card")).toHaveCount(index + 1, { timeout: 90_000 });
  }
  await expect(page.getByTestId("oll-reflection-card").filter({ hasText: SAME })).toHaveCount(2);
  return { seeded: h.invokes.length, first: h.jobs[0]!.turnId, fourth: h.jobs[3]!.turnId };
}

/**
 * Where an element is in the learner's actual view: its box against the viewport, and whether the point at its centre
 * hits it (so a card under the top bar or the composer does not count as seen).
 */
async function onScreen(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const element = document.querySelector(sel);
    if (!element) return { present: false, inside: false, hit: false, visibleFraction: 0 };
    const r = element.getBoundingClientRect();
    const w = window.innerWidth, h = window.innerHeight;
    const ix = Math.max(0, Math.min(r.right, w) - Math.max(r.left, 0));
    const iy = Math.max(0, Math.min(r.bottom, h) - Math.max(r.top, 0));
    const visibleFraction = r.width * r.height > 0 ? Math.round((ix * iy) / (r.width * r.height) * 100) / 100 : 0;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const top = cx >= 0 && cx < w && cy >= 0 && cy < h ? document.elementFromPoint(cx, cy) : null;
    return { present: true, inside: r.left >= 0 && r.top >= 0 && r.right <= w && r.bottom <= h,
      hit: Boolean(top && (top === element || element.contains(top))), visibleFraction,
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
  }, selector);
}

/** What this browser holds before a reload: the local learning database's stores and the localStorage keys. */
async function localState(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("octos-learning-documents");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stores: Record<string, { count: number; keys: string[] }> = {};
    for (const name of Array.from(db.objectStoreNames)) {
      const store = db.transaction(name, "readonly").objectStore(name);
      const [count, keys] = await Promise.all([store.count(), store.getAllKeys()].map((request) =>
        new Promise<unknown>((resolve) => { request.onsuccess = () => resolve(request.result); })));
      stores[name] = { count: count as number, keys: (keys as IDBValidKey[]).slice(0, 12).map((key) => String(key).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gu, "<id>")) };
    }
    db.close();
    return { indexeddb: stores, local_storage_keys: Object.keys(localStorage).sort() };
  });
}

// A card names the lesson that posed it (the lesson's question id: the turn that asked for it).
const cardOf = (page: Page, turnId: string) => page.locator(`[data-testid="oll-reflection-card"][data-course-reflection-id="${turnId}"]`);
const askOf = (page: Page, turnId: string) => cardOf(page, turnId).getByRole("button", { name: "请老师讲讲" });

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`asks about the first lesson's question, waits, continues on the same board, recovers from a failure (${viewport.width})`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize(viewport);
    const h: Harness = { invokes: [], outside: [], api: [], holdInvoke: false, invokeOutcome: "job", jobs: [] };
    await install(page, h);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const { seeded, first, fourth } = await seedFourLessons(page, h);
    await expect(cardOf(page, first)).toContainText(SAME);
    await expect(cardOf(page, fourth)).toContainText(SAME);
    const shot = async (name: string, target = cardOf(page, first)) => {
      await panTo(page, target);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${viewport.width}.png` });
    };
    const expectFocus = (args: Record<string, unknown>, title: string) => {
      expect(args.learner_request).toBe(`请老师讲讲这道思考题：${SAME}`);
      const lines = String(args.current_lesson).split("\n");
      expect(lines[1]).toBe(`学生问的是这节课的思考题：${title}`);
      expect(lines[2]).toBe(`这道思考题：${SAME}（没有参考答案）`);
      expect(args.paths).toBeUndefined();
    };

    // 1. The latest lesson's card (the common case): the request is held, then the service fails. While a request is
    // pending the newest lesson counts as possibly still arriving, so its card is not shown (existing behaviour, as for
    // any card of the newest lesson): nothing can be pressed twice. After the failure it is back and usable, and a
    // second press sends the same context.
    h.holdInvoke = true;
    h.invokeOutcome = "fail";
    await shot("e0-latest-before-click", cardOf(page, fourth));
    await askOf(page, fourth).click();
    await expect.poll(() => h.invokes.length).toBe(seeded + 1);
    await page.waitForTimeout(500);
    const latestShownWhilePending = await cardOf(page, fourth).count();
    if (latestShownWhilePending) {
      await expect(askOf(page, fourth)).toBeDisabled();
      await askOf(page, fourth).dispatchEvent("click");
    }
    // The same words on the first lesson's card are a different question: its button is off while this is pending.
    await panTo(page, cardOf(page, first));
    await expect(askOf(page, first)).toBeDisabled();
    await askOf(page, first).dispatchEvent("click");
    await page.waitForTimeout(500);
    expect(h.invokes.length).toBe(seeded + 1);
    await shot("e2-pending-request", cardOf(page, first));
    h.releaseInvoke?.();
    await expect(askOf(page, first)).toBeEnabled();
    await panTo(page, cardOf(page, fourth));
    await expect(askOf(page, fourth)).toBeEnabled();
    await shot("e3-after-failure", cardOf(page, fourth));
    h.holdInvoke = false;
    await askOf(page, fourth).click();
    await expect.poll(() => h.invokes.length).toBe(seeded + 2);
    await expect(askOf(page, fourth)).toBeEnabled();
    const [latestFailed, latestAgain] = h.invokes.slice(seeded).map((invoke) => invoke.args);
    expectFocus(latestFailed!, "平行四边形的对角线");
    expect(latestAgain!.current_lesson).toBe(latestFailed!.current_lesson);

    // 2. The first lesson's card, same words, four lessons back: its own lesson goes first. Accepted as a background job,
    // the button stays off until the lesson arrives.
    h.invokeOutcome = "job";
    await shot("e1-before-click");
    await askOf(page, first).click();
    await expect.poll(() => h.invokes.length).toBe(seeded + 3);
    const sent = h.invokes.at(-1)!.args;
    expectFocus(sent, "等腰三角形的两个底角");
    expect(String(sent.current_lesson)).toContain("这节课的板书，按步骤：\n第 1 步（写出条件）：已知 AB = AC\n第 2 步（推出结论）：\\angle B = \\angle C");
    await expect(askOf(page, first)).toBeDisabled();
    await askOf(page, first).dispatchEvent("click");
    await page.waitForTimeout(3000); // past a job poll
    expect(h.invokes.length).toBe(seeded + 3);
    // Intentional hold: the learner pans back to the first lesson while the answer is generated (the screenshot's pan
    // is that move). The press had ended the earlier hold; this move holds the camera again.
    await shot("e4-pending-lesson");

    // 3. The lesson arrives: it is added to the same board; the earlier lessons and both question cards stay.
    finishLatest(h, FOLLOW_UP("去掉条件以后，底角还相等吗？"));
    await expect(page.getByText("去掉 AB = AC：两个底角不一定相等")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("oll-reflection-card").filter({ hasText: SAME })).toHaveCount(2);
    await expect(page.getByText("已知 AB = AC", { exact: true })).toHaveCount(1);
    // The learner moved the board after the press, so the view stays where they panned (the first lesson, its card
    // still there) while the new lesson plays, and "回到讲解" is offered. With no move, the next test shows the camera
    // brings the new lesson into view by itself.
    await expect(page.getByRole("button", { name: "回到讲解" })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e5a-continuation-arrives-learner-view-${viewport.width}.png` });
    // The product's own control follows the lesson: the new lesson on the same board, below the earlier ones.
    await page.getByRole("button", { name: "回到讲解" }).click();
    await page.waitForTimeout(1500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e5b-continuation-on-same-board-${viewport.width}.png` });
    await expect(askOf(page, first)).toBeEnabled({ timeout: 60_000 });

    // 4. Reopened: the five lessons, the four question cards and the follow-up are all still on the board.
    const beforeReload = await localState(page);
    // History is never confirmed written: its account check (/api/my/profile) is refused here.
    expect(beforeReload.indexeddb["history-events"]?.count ?? 0).toBe(0);
    await page.reload();
    await expect(page.getByTestId("oll-reflection-card")).toHaveCount(4, { timeout: 90_000 });
    await expect(page.getByText("去掉 AB = AC：两个底角不一定相等")).toHaveCount(1);
    await expect(cardOf(page, first)).toContainText(SAME);
    await expect(askOf(page, first)).toBeEnabled();
    await shot("e6-after-reload");

    if (SHOTS) writeFileSync(`${SHOTS}/e-run-${viewport.width}.json`, JSON.stringify({ invokes: h.invokes.length, seeded, before_reload: beforeReload, latest_card_shown_while_pending: latestShownWhilePending > 0, outside: h.outside, api: [...new Set(h.api)], page_errors: errors,
      sent_first_lesson: { learner_request: sent.learner_request, current_lesson: sent.current_lesson },
      sent_latest_lesson: { learner_request: latestFailed!.learner_request, current_lesson: latestFailed!.current_lesson } }, null, 1));
    expect(h.outside).toEqual([]);
    // Only the mocked service and local refusals answered: no /api/ request went past this page.
    expect(h.api.every((line) => / -> (mock|404|503 \(refused locally\))$/u.test(line))).toBe(true);
    expect(errors).toEqual([]);
  });

  test(`after a press on the first lesson's card, the camera shows the new lesson with no further move (${viewport.width})`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize(viewport);
    const h: Harness = { invokes: [], outside: [], api: [], holdInvoke: false, invokeOutcome: "job", jobs: [] };
    await install(page, h);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    const { seeded, first } = await seedFourLessons(page, h);
    // The learner pans back to the first lesson to find its card: their own move, which holds the camera.
    await panTo(page, cardOf(page, first));
    const backToLesson = page.getByRole("button", { name: "回到讲解" });
    const facts: Record<string, unknown> = { held_before_press: await backToLesson.isVisible() };
    // A real click at the button's place (no scrolling into view, no dispatch). From here on: screenshots only.
    const button = (await askOf(page, first).boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect.poll(() => h.invokes.length).toBe(seeded + 1);
    expect(String(h.invokes.at(-1)!.args.current_lesson).split("\n")[1]).toBe("学生问的是这节课的思考题：等腰三角形的两个底角");
    await page.waitForTimeout(1500);
    facts.pending = { back_to_lesson_shown: await backToLesson.isVisible(), first_card: await onScreen(page, `[data-course-reflection-id="${first}"]`) };
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c1-pending-no-move-${viewport.width}.png` });
    await page.waitForTimeout(3000);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c2-generating-no-move-${viewport.width}.png` });

    finishLatest(h, FOLLOW_UP("去掉条件以后，底角还相等吗？"));
    const why = '[data-id$=":node:why"]';
    const eg = '[data-id$=":node:eg"]';
    await expect(page.locator(why)).toHaveCount(1, { timeout: 60_000 });
    facts.first_content_appears = { back_to_lesson_shown: await backToLesson.isVisible(), why: await onScreen(page, why) };
    // The camera may still be moving: wait (no input) until the first card of the new lesson is in view, or 15 s.
    const t0 = Date.now();
    await expect.poll(async () => (await onScreen(page, why)).hit, { timeout: 15_000 }).toBe(true).catch(() => undefined);
    facts.why_in_view_after_ms = Date.now() - t0;
    facts.why_settled = await onScreen(page, why);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/c3-continuation-arrives-no-move-${viewport.width}.png` });
    await expect(page.locator(eg)).toHaveCount(1, { timeout: 60_000 });
    await expect(askOf(page, first)).toBeEnabled({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    facts.lesson_end = { back_to_lesson_shown: await backToLesson.isVisible(), why: await onScreen(page, why), eg: await onScreen(page, eg) };
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/c4-lesson-end-no-move-${viewport.width}.png` });
      writeFileSync(`${SHOTS}/c-run-${viewport.width}.json`, JSON.stringify({ ...facts, outside: h.outside, api: [...new Set(h.api)], page_errors: errors }, null, 1));
    }
    // With no move after the press, the new lesson is in the learner's view, not under the top bar or composer.
    expect((facts.lesson_end as { why: { hit: boolean } }).why.hit).toBe(true);
    expect((facts.lesson_end as { eg: { hit: boolean } }).eg.hit).toBe(true);
    expect((facts.lesson_end as { back_to_lesson_shown: boolean }).back_to_lesson_shown).toBe(false);
    expect(h.outside).toEqual([]);
    expect(h.api.every((line) => / -> (mock|404|503 \(refused locally\))$/u.test(line))).toBe(true);
    expect(errors).toEqual([]);
  });
}
