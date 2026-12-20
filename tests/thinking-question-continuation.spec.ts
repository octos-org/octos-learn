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
    { do: "write", as: "eg", kind: "math", role: "derivation", content: { latex: "AB = 3,\\ AC = 5 \\Rightarrow \\angle C > \\angle B" }, place: { relation: "below", anchor: "why" } },
  ] }] }],
  close: { summary: "条件决定结论", focus: ["eg"] },
});

interface Job { job_id: string; status: "running" | "succeeded"; path?: string; body?: unknown; turnId: string }
interface Harness {
  invokes: Array<{ args: Record<string, unknown> }>;
  outside: string[];
  holdInvoke: boolean;
  invokeOutcome: "job" | "fail";
  releaseInvoke?: () => void;
  jobs: Job[];
}

async function install(page: Page, h: Harness) {
  await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => { h.outside.push(route.request().url()); return route.abort(); });
  await page.addInitScript(() => {
    localStorage.setItem("octos_session_token", "octos-learn-e2e");
    localStorage.setItem("selected_profile", "learner");
    localStorage.setItem("octos_learning_auto_camera", "false");
    localStorage.setItem("octos_learning_input_mode", "text");
  });
  await page.route("**/api/auth/status", (route) => route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true, admin_token_login_enabled: true, allow_self_registration: false } }));
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: { id: "learner", email: "learner@example.test", name: "Learner" }, portal: { accessible_profiles: [{ id: "learner", name: "Learner" }], can_access_admin_portal: false, home_profile_id: "learner" } } }));
  const files = () => h.jobs.flatMap((job, index) => job.status === "succeeded" && job.path ? [{ path: job.path, body: job.body, at: index }] : []);
  await page.route((url) => url.pathname === "/api/files" || url.pathname.startsWith("/api/files/"), (route) => {
    const url = new URL(route.request().url());
    const path = url.searchParams.get("path") ?? decodeURIComponent(url.pathname.replace(/^\/api\/files\//, ""));
    const file = files().find((candidate) => candidate.path === path);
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

// A card names the lesson that posed it (the lesson's question id: the turn that asked for it).
const cardOf = (page: Page, turnId: string) => page.locator(`[data-testid="oll-reflection-card"][data-course-reflection-id="${turnId}"]`);
const askOf = (page: Page, turnId: string) => cardOf(page, turnId).getByRole("button", { name: "请老师讲讲" });

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`asks about the first lesson's question, waits, continues on the same board, recovers from a failure (${viewport.width})`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize(viewport);
    const h: Harness = { invokes: [], outside: [], holdInvoke: false, invokeOutcome: "job", jobs: [] };
    await install(page, h);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto("/board");
    // Four earlier lessons, each asked in the composer and delivered by the mocked service, as on a real board.
    for (const [index, [, body]] of EARLIER.entries()) {
      await expect(page.getByLabel("输入学习问题")).toBeEnabled();
      await page.getByLabel("输入学习问题").fill(`讲讲${body.lesson.title}`);
      await page.getByRole("button", { name: "发送问题" }).click();
      await expect.poll(() => h.jobs.length).toBe(index + 1);
      finishLatest(h, body);
      await expect(page.getByTestId("oll-reflection-card")).toHaveCount(index + 1, { timeout: 90_000 });
    }
    await expect(page.getByTestId("oll-reflection-card").filter({ hasText: SAME })).toHaveCount(2);
    const seeded = h.invokes.length;
    const first = h.jobs[0]!.turnId;
    const fourth = h.jobs[3]!.turnId;
    await expect(cardOf(page, first)).toContainText(SAME);
    await expect(cardOf(page, fourth)).toContainText(SAME);
    const card = (_p: Page, _q: string, nth = 0) => cardOf(page, nth === 0 ? first : fourth);
    const ask = (_p: Page, _q: string, nth = 0) => askOf(page, nth === 0 ? first : fourth);
    h.holdInvoke = true;
    h.invokeOutcome = "fail";
    const shot = async (name: string, target = card(page, SAME, 0)) => {
      await panTo(page, target);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${viewport.width}.png` });
    };
    await shot("e1-before-click");

    // 1. A failure first: the request is held, then the service fails.
    await ask(page, SAME, 0).click();
    await expect.poll(() => h.invokes.length).toBe(seeded + 1);
    await expect(ask(page, SAME, 0)).toBeDisabled();
    // Pressing again (the button is off; a press on it does nothing), and the other card with the same words if shown.
    await ask(page, SAME, 0).dispatchEvent("click");
    if (await ask(page, SAME, 1).count()) await ask(page, SAME, 1).dispatchEvent("click");
    await page.waitForTimeout(500);
    expect(h.invokes.length).toBe(seeded + 1);
    await shot("e2-pending-request");
    h.releaseInvoke?.();
    await expect(ask(page, SAME, 0)).toBeEnabled();
    await shot("e3-after-failure");

    // 2. Pressed again: the same question and its own lesson go again; accepted as a background job, then held running.
    h.invokeOutcome = "job";
    h.holdInvoke = false;
    await ask(page, SAME, 0).click();
    await expect.poll(() => h.invokes.length).toBe(seeded + 2);
    const [failed, sent] = h.invokes.slice(seeded).map((invoke) => invoke.args);
    for (const args of [failed!, sent!]) {
      expect(args.learner_request).toBe(`请老师讲讲这道思考题：${SAME}`);
      const lines = String(args.current_lesson).split("\n");
      expect(lines[1]).toBe("学生问的是这节课的思考题：等腰三角形的两个底角");
      expect(lines[2]).toBe(`这道思考题：${SAME}（没有参考答案）`);
      expect(String(args.current_lesson)).toContain("这节课的板书：已知 AB = AC；\\angle B = \\angle C");
      expect(args.paths).toBeUndefined();
    }
    expect(failed!.current_lesson).toBe(sent!.current_lesson);
    await expect(ask(page, SAME, 0)).toBeDisabled();
    await ask(page, SAME, 0).dispatchEvent("click");
    await page.waitForTimeout(3000); // past a job poll
    expect(h.invokes.length).toBe(seeded + 2);
    await shot("e4-pending-lesson");

    // 3. The lesson arrives: it is added to the same board; the earlier lessons and the question card stay.
    finishLatest(h, FOLLOW_UP("去掉条件以后，底角还相等吗？"));
    await expect(page.getByText("去掉 AB = AC：两个底角不一定相等")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("oll-reflection-card").filter({ hasText: SAME })).toHaveCount(2);
    await expect(page.getByText("已知 AB = AC", { exact: true })).toHaveCount(1);
    // The learner's view stays where they panned (the first lesson, its card still there) while the new lesson plays.
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e5a-continuation-arrives-learner-view-${viewport.width}.png` });
    // The product's own control follows the lesson: the new lesson on the same board, below the earlier ones.
    await page.getByRole("button", { name: "回到讲解" }).click();
    await page.waitForTimeout(1500);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/e5b-continuation-on-same-board-${viewport.width}.png` });
    await expect(ask(page, SAME, 0)).toBeEnabled({ timeout: 60_000 });

    if (SHOTS) writeFileSync(`${SHOTS}/e-run-${viewport.width}.json`, JSON.stringify({ invokes: h.invokes.length, seeded, outside: h.outside, page_errors: errors,
      sent: { learner_request: sent!.learner_request, current_lesson: sent!.current_lesson } }, null, 1));
    expect(h.outside).toEqual([]);
    expect(errors).toEqual([]);
  });
}
