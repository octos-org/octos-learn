// The real /board workspace and the real worksheet service (its handler and SQLite store, in this process); only the
// login check, the lesson service and the reader of handwriting are stand-ins. Nothing leaves 127.0.0.1.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Locator, type Page, type WebSocketRoute } from "@playwright/test";
import type { LearnerProfile } from "../services/learning-history/learner-profile-contract.mjs";
import { createHistoryHandler } from "../services/learning-history/server.mjs";
import { HistoryStore } from "../services/learning-history/store.mjs";

export const lesson = (title: string, latex: string, beats = 2) => ({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title, goals: [title] },
  steps: Array.from({ length: beats }, (_, index) => ({ key: `s${index + 1}`, purpose: `第 ${index + 1} 步`, beats: [{ key: `b${index + 1}`, say: "我们一步一步来看这道题。", actions: [
    index === 0
      ? { do: "write", as: "n0", kind: "note", role: "conclusion", content: { text: `${title}：先看条件` }, place: { relation: "new_region", region_role: "lesson_origin" } }
      : { do: "write", as: `n${index}`, kind: "math", role: "derivation", content: { latex: `${latex}+${index}` }, place: { relation: "below", anchor: `n${index - 1}` } },
  ] }] })),
  close: { summary: "完成", focus: ["n0"] },
});

const READ = "learning.worksheet.transcribe";
/** The account a login is of: the usual one, or another learner on the same device. */
const accountOf = (authorization?: string | null) => authorization === "Bearer second-login" ? "second" : "learner";

export interface Exchange { url: string; request: string; response: string; status: number }
/** What the reader finds in one box, as Learning Coach reports it. */
export interface Reading { status: "read" | "unclear" | "service_error"; text?: string; texts?: string[]; confidence?: "high" | "medium" | "low" }
interface ReadingJob { job_id: string; filename: string; args: Record<string, unknown>; image: Buffer; status: "running" | "succeeded" | "failed"; result?: unknown }
interface Job { job_id: string; status: "running" | "succeeded"; path?: string; body?: unknown; turnId: string }
export class Harness {
  invokes: { action: string; args: Record<string, unknown> }[] = [];
  jobs: Job[] = [];
  outside: string[] = [];
  /** What is read in each box; a box not named here is unclear. */
  readings: Record<string, Reading> = {};
  /** The reader's own failure: the error code Learning Coach would report. */
  readerFailure: string | null = null;
  /** Learning Coach is too old to read worksheets. */
  readerMissing = false;
  /** Readings stay under way until `finishReadings` is called. */
  holdReadings = false;
  /** Every image handed to the reader, with its request. */
  readingJobs: ReadingJob[] = [];
  /** The profile each image was sent for. */
  uploadedFor: string[] = [];
  /** Uploads that never come to an end. */
  holdUploads = false;
  /** The board's earlier jobs cannot be asked for. */
  jobsUnreachable = false;
  /** How long the list of boards takes, which a page waits for before it opens one. */
  boardListTakes = 0;
  private uploads = new Map<string, Buffer>();
  /** Every worksheet request the page made, with what the service answered. */
  worksheet: Exchange[] = [];
  sockets: string[] = [];
  /** The next worksheet requests to fail, by the end of their address: as a lost connection, or with a status. */
  failing: string[] = [];
  refusing: { end: string; status: number }[] = [];
  /** The learner profile service cannot be reached. */
  profileOffline = false;
  private store!: { learnerProfile(owner: string): LearnerProfile | null; saveLearnerProfile(owner: string, profile: object, revision: number): unknown; deleteSession(owner: string, sessionId: string): unknown; close(): void;
    db: { prepare(sql: string): { all(...values: unknown[]): Record<string, string>[] } } };
  /** The learning record can be reached as well, and with it the achievements. Set before `install`. */
  academy = false;
  /** Repeatable chance: the same seed gives the same quizzes. */
  seed = 1;
  private random() { this.seed = (this.seed + 0x6D2B79F5) | 0; let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  /** Every worksheet there is, the first one made first. */
  boards() { return this.store.db.prepare("SELECT worksheet_id,session_id FROM worksheets ORDER BY rowid").all() as unknown as { worksheet_id: string; session_id: string }[]; }
  /** As from another device. */
  deleteBoard(sessionId: string) { this.store.deleteSession("learner", sessionId); }
  saveProfile(profile: object) { this.store.saveLearnerProfile("learner", profile, 0); }
  /** What the service alone knows of the newest quiz: by item, the right answer. */
  answers(): Record<string, { kind: string; choice_id?: string; accepted?: string[][]; blanks?: string[]; explanation: string; family_id: string }> {
    return Object.fromEntries(this.store.db.prepare("SELECT item_id,key_json FROM worksheet_answer_keys WHERE worksheet_id=(SELECT worksheet_id FROM worksheets ORDER BY rowid DESC LIMIT 1)").all().map((row) => [row.item_id, JSON.parse(row.key_json!)]));
  }
  /** Turns the newest worksheet into one from before there were pages: a strip of questions, short ones two to a row. */
  asStrip() {
    const [row] = this.store.db.prepare("SELECT worksheet_id,public_json FROM worksheets ORDER BY rowid DESC LIMIT 1").all(), sheet = JSON.parse(row!.public_json!);
    let y = 120, left: number | null = null;
    const box = (x: number, top: number, width: number, height: number) => ({ x, y: top, width, height });
    let section: string | undefined;
    for (const item of sheet.items) {
      if (item.section_id !== section) { left = null; section = item.section_id; const part = sheet.sections.find((one: { section_id: string }) => one.section_id === section); part.bbox = box(32, y, 936, 44); y += 52; }
      for (const field of ["prompt_bbox", "choices_bbox", "result_bbox", "scratch_bbox"]) delete item[field];
      if (section === "warm_up" && !item.blanks && item.kind !== "choice") {
        const right: number | null = left, x = right === null ? 32 : 508, top = right ?? y;
        Object.assign(item, { compact: true, item_bbox: box(x, top, 460, 198), answer_bbox: box(x + 16, top + 56, 190, 130), scratch_bbox: box(x + 220, top + 56, 224, 130) });
        left = right === null ? top : null;
        if (right === null) y += 214;
        continue;
      }
      left = null;
      const inner = y + 104, choice = item.kind === "choice", height = 104 + (choice ? 76 : 230) + 12 + 176, width = item.blanks ? item.blanks.length * 220 : 300;
      Object.assign(item, { item_bbox: box(32, y, 936, height) }, choice ? {} : { answer_bbox: box(56, inner, width, 200), scratch_bbox: box(88 + width, inner, 856 - width, 230) });
      y += height + 24;
    }
    delete sheet.pages; delete sheet.overview;
    Object.assign(sheet, { frame: box(0, 0, 1000, y + 98), header: box(32, 24, 936, 80), footer: box(32, y, 936, 74) });
    this.store.db.prepare("UPDATE worksheets SET public_json=? WHERE worksheet_id=?").all(JSON.stringify(sheet), row!.worksheet_id);
  }
  profileOf(owner: string) { return this.store.learnerProfile(owner); }
  private server!: Server;
  private handler!: ReturnType<typeof createHistoryHandler>;
  private root = mkdtempSync(join(tmpdir(), "worksheet-e2e-"));

  async start() {
    this.store = new HistoryStore(join(this.root, "history.sqlite"));
    this.handler = createHistoryHandler({ sharedStore: () => this.store, analysisControlDirectory: join(this.root, "controls"), worksheets: true, worksheetRandom: () => this.random(),
      fetchImpl: (async (_url: string, options: RequestInit) => Response.json({ profile: { id: accountOf((options.headers as Record<string, string>).authorization) } })) as typeof fetch });
    this.server = createServer((request, response) => void this.handler(request, response));
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
  }
  async stop() {
    await new Promise((resolve) => this.server.close(resolve));
    this.handler.close();
    this.store.close();
    rmSync(this.root, { recursive: true, force: true });
  }
  /** A first start: nobody is signed in, and a profile can be made on this machine without a password. */
  async beforeFirstProfile(page: Page) {
    await page.addInitScript(() => { if (!sessionStorage.getItem("first-start")) { sessionStorage.setItem("first-start", "1"); localStorage.removeItem("octos_session_token"); } });
    await page.route("**/api/auth/status", (route) => route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: false, admin_token_login_enabled: false, allow_self_registration: false, local_solo_enabled: true, solo_profile_exists: false } }));
    await page.route("**/api/auth/solo/create", (route) => route.fulfill({ json: { token: "octos-learn-e2e", user_id: "learner", email: "learner@example.test", name: "Learner" } }));
  }
  finishReadings() {
    for (const job of this.readingJobs.filter((candidate) => candidate.status === "running")) {
      const { worksheet_id, submission_id, items } = job.args as { worksheet_id: string; submission_id: string; items: { item_id: string }[] };
      job.status = this.readerFailure ? "failed" : "succeeded";
      job.result = this.readerFailure ? { success: false, output: "failed", structured_metadata: { error_code: this.readerFailure } }
        : { success: true, output: "read", structured_metadata: { worksheet_transcription: { format: "octos.worksheet-transcription", version: 1, worksheet_id, submission_id,
          items: items.map(({ item_id }) => ({ item_id, ...(this.readings[item_id] ?? { status: "unclear" }) })) } } };
    }
  }
  finishLatest(body: unknown) {
    const job = this.jobs.at(-1)!;
    Object.assign(job, { path: `study/oll/${job.turnId}.octos-lesson.json`, body, status: "succeeded" });
  }
  async install(page: Page) {
    const base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => { this.outside.push(route.request().url()); return route.abort(); });
    await page.route((url) => url.pathname.startsWith("/api/"), (route) => route.fulfill({ status: 503, body: "offline test" }));
    if (this.academy) await page.route((url) => url.pathname.startsWith("/api/learn/history/"), async (route) => {
      const request = route.request(), url = new URL(request.url()), sent = request.headers();
      const answer = await fetch(`${base}${url.pathname}${url.search}`, { method: request.method(), headers: { authorization: sent.authorization ?? "", "x-learning-owner": sent["x-learning-owner"] ?? "", "content-type": "application/json" }, ...(request.postData() ? { body: request.postData()! } : {}) })
        // Asked for as the test came to its end, when the service is gone already.
        .catch(() => null);
      return answer ? route.fulfill({ status: answer.status, contentType: "application/json", body: await answer.text() }) : route.abort("connectionfailed");
    });
    await page.route((url) => url.pathname.startsWith("/api/learn/history/worksheets"), async (route) => {
      const request = route.request(), url = new URL(request.url());
      const failed = this.failing.findIndex((end) => url.pathname.endsWith(end));
      if (failed >= 0) { this.failing.splice(failed, 1); return route.abort("connectionfailed"); }
      const refused = this.refusing.findIndex(({ end }) => url.pathname.endsWith(end));
      if (refused >= 0) {
        const [{ status }] = this.refusing.splice(refused, 1) as [{ status: number }];
        this.worksheet.push({ url: url.pathname, request: request.postData() ?? "", response: "", status });
        return route.fulfill({ status, contentType: "application/json", body: "{}" });
      }
      const sent = request.headers();
      const answer = await fetch(`${base}${url.pathname}${url.search}`, { method: request.method(), headers: { authorization: sent.authorization ?? "", "x-learning-owner": sent["x-learning-owner"] ?? "", "content-type": "application/json" }, ...(request.postData() ? { body: request.postData()! } : {}) });
      const response = await answer.text();
      this.worksheet.push({ url: url.pathname, request: request.postData() ?? "", response, status: answer.status });
      return route.fulfill({ status: answer.status, contentType: "application/json", body: response });
    });
    await page.route("**/api/learn/history/learner-profile", async (route) => {
      if (this.profileOffline) return route.abort("connectionfailed");
      const request = route.request(), sent = request.headers();
      const answer = await fetch(`${base}/api/learn/history/learner-profile`, { method: request.method(), headers: { authorization: sent.authorization ?? "", "x-learning-owner": sent["x-learning-owner"] ?? "", "content-type": "application/json" }, ...(request.postData() ? { body: request.postData()! } : {}) });
      return route.fulfill({ status: answer.status, contentType: "application/json", body: await answer.text() });
    });
    await page.route("**/api/my/profile", (route) => route.fulfill({ json: {
      id: accountOf(route.request().headers().authorization), name: "Learner", enabled: true,
      config: { llm: { primary: { family_id: "google", model_id: "gemini-test", api_key_env: "GEMINI_API_KEY" }, fallbacks: [] }, env_vars: { GEMINI_API_KEY: "***" } },
    } }));
    await page.addInitScript(() => {
      if (localStorage.getItem("octos_session_token")) return;
      localStorage.setItem("octos_session_token", "octos-learn-e2e");
      localStorage.setItem("selected_profile", "learner");
      for (const account of ["learner", "second"]) localStorage.setItem(`octos-learn:setup-skipped:${account}`, "yes");
      localStorage.setItem("octos_learning_auto_camera", "false");
      localStorage.setItem("octos_learning_input_mode", "text");
    });
    await page.route("**/api/auth/status", (route) => route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true, admin_token_login_enabled: true, allow_self_registration: false } }));
    await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: { id: "learner", email: "learner@example.test", name: "Learner" }, portal: { accessible_profiles: [{ id: "learner", name: "Learner" }], can_access_admin_portal: false, home_profile_id: "learner" } } }));
    const files = () => this.jobs.flatMap((job, at) => job.status === "succeeded" && job.path ? [{ path: job.path, body: job.body, at }] : []);
    await page.route((url) => url.pathname === "/api/files" || url.pathname.startsWith("/api/files/"), (route) => {
      const url = new URL(route.request().url());
      const path = url.searchParams.get("path") ?? decodeURIComponent(url.pathname.replace(/^\/api\/files\//, ""));
      const file = files().find((candidate) => candidate.path === path);
      return file ? route.fulfill({ json: file.body }) : route.fulfill({ status: 404, body: "not found" });
    });
    await page.route("**/api/upload", (route) => {
      this.uploadedFor.push(route.request().headers()["x-profile-id"] ?? "");
      if (this.holdUploads) return;
      const body = route.request().postDataBuffer()!, start = body.indexOf("\r\n\r\n") + 4, name = /filename="([^"]+)"/u.exec(body.subarray(0, start).toString("latin1"))![1]!;
      // The real upload keeps the first file of a name and quietly skips the rest.
      if (this.uploads.has(name)) return route.fulfill({ json: [] });
      this.uploads.set(name, body.subarray(start, body.lastIndexOf("\r\n--")));
      return route.fulfill({ json: [`uploads/${name}`] });
    });
    let session = "";
    const wireReading = (job: ReadingJob) => ({ job_id: job.job_id, batch_id: `${job.job_id}-batch`, profile_id: "learner", session_id: session, action_id: READ, skill_id: "learning-coach",
      status: job.status, filename: job.filename, created_at: "2026-12-20T00:00:00Z", updated_at: new Date().toISOString(), ...(job.result ? { result: job.result } : {}) });
    const wire = (job: Job) => ({ job_id: job.job_id, batch_id: `${job.job_id}-batch`, profile_id: "learner", session_id: session, action_id: "learning.lesson.generate", skill_id: "learning-coach",
      status: job.status, created_at: "2026-12-20T00:00:00Z", updated_at: new Date().toISOString(), ...(job.path ? { materialized_paths: [job.path] } : {}) });
    await page.routeWebSocket(/\/api\/ui-protocol\/ws/, (ws: WebSocketRoute) => {
      const reply = (id: unknown, result: unknown) => { const text = JSON.stringify({ jsonrpc: "2.0", id, result }); this.sockets.push(text); ws.send(text); };
      const fail = (id: unknown, message: string) => ws.send(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message } }));
      ws.onMessage((message) => {
        this.sockets.push(String(message));
        const frame = JSON.parse(String(message)) as { id?: unknown; method: string; params?: Record<string, unknown> };
        if (frame.id === undefined) return;
        const params = frame.params ?? {};
        if (typeof params.session_id === "string" && params.session_id.startsWith("learn-")) session = params.session_id.split("#")[0]!;
        switch (frame.method) {
          case "session/open": return reply(frame.id, { opened: { session_id: params.session_id, active_profile_id: "learner", capabilities: { supported_features: ["skill.actions.v1", "skill.action_jobs.v1", "event.file_attached.v1", "projection.envelope.v2"] } } });
          case "session/files.list": return reply(frame.id, { files: files().map((file) => ({ filename: file.path.split("/").at(-1), path: file.path, size_bytes: 1000, modified_at: new Date(Date.UTC(2026, 11, 20, 0, file.at)).toISOString() })) });
          case "skill/action/list": return reply(frame.id, { actions: ["learning.lesson.generate"].map((id) => ({ id, input_schema: { properties: { learner_request: {}, current_lesson: {}, learner_background: {},
            plugins: { items: { enum: ["shared", "math", "physics"] } }, plugin_source: {} } } })) });
          case "skill/action/invoke": {
            const args = params.arguments as Record<string, unknown>;
            if (params.action_id === READ) {
              if (this.readerMissing) return fail(frame.id, `skill action '${READ}' is not available in this session`);
              const [path] = args.paths as string[], filename = path!.split("/").at(-1)!;
              const job: ReadingJob = { job_id: `reading-${this.readingJobs.length + 1}`, filename, args, image: this.uploads.get(filename)!, status: "running" };
              this.readingJobs.push(job);
              if (!this.holdReadings) this.finishReadings();
              return reply(frame.id, { action_id: READ, ok: true, queued: 1, jobs: [{ ...wireReading(job), status: "queued", result: undefined }] });
            }
            this.invokes.push({ action: String(params.action_id), args });
            const job: Job = { job_id: `job-${this.jobs.length + 1}`, status: "running", turnId: String(args.turn_id) };
            this.jobs.push(job);
            return reply(frame.id, { action_id: params.action_id, ok: true, queued: 1, jobs: [wire(job)] });
          }
          case "skill/action/job/list": if (this.jobsUnreachable && params.action_id === READ) return fail(frame.id, "temporarily unavailable");
            return reply(frame.id, { jobs: params.action_id === READ ? this.readingJobs.map(wireReading) : this.jobs.map(wire) });
          case "skill/action/job/read": {
            if (this.jobsUnreachable) return fail(frame.id, "temporarily unavailable");
            const reading = this.readingJobs.find((job) => job.job_id === params.job_id);
            if (reading) return reply(frame.id, { job: wireReading(reading) });
            return reply(frame.id, { job: wire(this.jobs.find((job) => job.job_id === params.job_id) ?? this.jobs.at(-1)!) });
          }
          case "session/list": setTimeout(() => reply(frame.id, { sessions: [] }), this.boardListTakes); return;
          default: return reply(frame.id, {});
        }
      });
    });
  }
}

/** Drags the board, with no writing tool on, until the target is near the middle of the view. */
export async function panTo(page: Page, target: Locator) {
  const view = page.viewportSize()!;
  await expect(target).toBeVisible();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const box = (await target.boundingBox())!;
    const step = (away: number, most: number) => Math.max(-most, Math.min(most, away));
    const dx = step(view.width / 2 - box.x - box.width / 2, 400), dy = step(view.height / 2 - box.y - box.height / 2, view.height * .4);
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) return;
    // From the empty board left of the worksheet, or from the middle once a lesson has moved the view.
    // Higher or lower where a control is in the way: a drag that starts on one does not move the board.
    const from = await page.evaluate(({ x, height }) => {
      const free = [.5, .45, .55, .4, .6, .35].map((part) => height * part).find((y) => !document.elementFromPoint(x, y)?.closest("a,button,input,label,select,textarea"));
      return { x, y: free ?? height * .5 };
    }, { x: dx < -40 ? view.width * .7 : 60, height: view.height });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
}

/** Waits until the camera has come to rest: the element has been in one place for a while. */
export async function atRest(page: Page, target: Locator) {
  let last = "", same = 0;
  await expect(async () => {
    for (; same < 4; await page.waitForTimeout(60)) {
      const now = JSON.stringify(await target.boundingBox());
      same = now === last ? same + 1 : 0;
      last = now;
    }
  }).toPass({ timeout: 10_000 });
}

/** Turns the pages of the worksheet until the question is on the one in sight. */
export async function turnTo(page: Page, id: string) {
  const at = page.locator(".learning-worksheet-page").filter({ has: page.getByTestId(`worksheet-item-${id}`) });
  const wanted = Number((await at.getAttribute("data-testid"))!.split("-").at(-1)), label = page.getByTestId("worksheet-page");
  for (;;) {
    const now = Number(/\d+/u.exec(await label.innerText())![0]);
    if (now === wanted) break;
    await page.getByTestId(now < wanted ? "worksheet-next-page" : "worksheet-previous-page").click();
    await expect(label).toContainText(new RegExp(`^\\D*${now + Math.sign(wanted - now)}\\D`, "u"));
  }
  await page.waitForTimeout(60);
  await atRest(page, page.getByTestId("learning-worksheet"));
}
/** How a question on a page came out: the mark in its answer. */
export const markOf = (page: Page, id: string, mark: "答对了" | "还不对" | "还没有作答" | "还要你确认") => page.getByTestId(`worksheet-item-${id}`).getByRole("img", { name: mark });

/** One stroke inside an element, its points as fractions of the element's box. */
export async function write(page: Page, target: Locator, points: [number, number][]) {
  const box = (await target.boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(points[0]!));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(80);
}
