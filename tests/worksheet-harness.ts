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

/** The account a login is of: the usual one, or another learner on the same device. */
const accountOf = (authorization?: string | null) => authorization === "Bearer second-login" ? "second" : "learner";

export interface Exchange { url: string; request: string; response: string; status: number }
interface Job { job_id: string; status: "running" | "succeeded"; path?: string; body?: unknown; turnId: string }
export class Harness {
  invokes: { action: string; args: Record<string, unknown> }[] = [];
  jobs: Job[] = [];
  outside: string[] = [];
  /** Every worksheet request the page made, with what the service answered. */
  worksheet: Exchange[] = [];
  sockets: string[] = [];
  /** The next worksheet requests to fail, by the end of their address: as a lost connection, or with a status. */
  failing: string[] = [];
  refusing: { end: string; status: number }[] = [];
  /** The learner profile service cannot be reached. */
  profileOffline = false;
  private store!: { learnerProfile(owner: string): LearnerProfile | null; close(): void };
  profileOf(owner: string) { return this.store.learnerProfile(owner); }
  private server!: Server;
  private handler!: ReturnType<typeof createHistoryHandler>;
  private root = mkdtempSync(join(tmpdir(), "worksheet-e2e-"));

  async start() {
    this.store = new HistoryStore(join(this.root, "history.sqlite"));
    this.handler = createHistoryHandler({ sharedStore: () => this.store, analysisControlDirectory: join(this.root, "controls"), worksheets: true,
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
  finishLatest(body: unknown) {
    const job = this.jobs.at(-1)!;
    Object.assign(job, { path: `study/oll/${job.turnId}.octos-lesson.json`, body, status: "succeeded" });
  }
  async install(page: Page) {
    const base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => { this.outside.push(route.request().url()); return route.abort(); });
    await page.route((url) => url.pathname.startsWith("/api/"), (route) => route.fulfill({ status: 503, body: "offline test" }));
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
    let session = "";
    const wire = (job: Job) => ({ job_id: job.job_id, batch_id: `${job.job_id}-batch`, profile_id: "learner", session_id: session, action_id: "learning.lesson.generate", skill_id: "learning-coach",
      status: job.status, created_at: "2026-12-20T00:00:00Z", updated_at: new Date().toISOString(), ...(job.path ? { materialized_paths: [job.path] } : {}) });
    await page.routeWebSocket(/\/api\/ui-protocol\/ws/, (ws: WebSocketRoute) => {
      const reply = (id: unknown, result: unknown) => { const text = JSON.stringify({ jsonrpc: "2.0", id, result }); this.sockets.push(text); ws.send(text); };
      ws.onMessage((message) => {
        this.sockets.push(String(message));
        const frame = JSON.parse(String(message)) as { id?: unknown; method: string; params?: Record<string, unknown> };
        if (frame.id === undefined) return;
        const params = frame.params ?? {};
        if (typeof params.session_id === "string" && params.session_id.startsWith("learn-")) session = params.session_id.split("#")[0]!;
        switch (frame.method) {
          case "session/open": return reply(frame.id, { opened: { session_id: params.session_id, active_profile_id: "learner", capabilities: { supported_features: ["skill.actions.v1", "skill.action_jobs.v1", "event.file_attached.v1", "projection.envelope.v2"] } } });
          case "session/files.list": return reply(frame.id, { files: files().map((file) => ({ filename: file.path.split("/").at(-1), path: file.path, size_bytes: 1000, modified_at: new Date(Date.UTC(2026, 11, 20, 0, file.at)).toISOString() })) });
          case "skill/action/list": return reply(frame.id, { actions: ["learning.lesson.generate"].map((id) => ({ id, input_schema: { properties: { learner_request: {}, current_lesson: {}, learner_background: {} } } })) });
          case "skill/action/invoke": {
            const args = params.arguments as Record<string, unknown>;
            this.invokes.push({ action: String(params.action_id), args });
            const job: Job = { job_id: `job-${this.jobs.length + 1}`, status: "running", turnId: String(args.turn_id) };
            this.jobs.push(job);
            return reply(frame.id, { action_id: params.action_id, ok: true, queued: 1, jobs: [wire(job)] });
          }
          case "skill/action/job/list": return reply(frame.id, { jobs: this.jobs.map(wire) });
          case "skill/action/job/read": return reply(frame.id, { job: wire(this.jobs.find((job) => job.job_id === params.job_id) ?? this.jobs.at(-1)!) });
          case "session/list": return reply(frame.id, { sessions: [] });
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
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const box = (await target.boundingBox())!;
    const step = (away: number, most: number) => Math.max(-most, Math.min(most, away));
    const dx = step(view.width / 2 - box.x - box.width / 2, 400), dy = step(view.height / 2 - box.y - box.height / 2, 200);
    if (Math.abs(dx) < 40 && Math.abs(dy) < 40) return;
    // From the empty board left of the worksheet, or from the middle once a lesson has moved the view.
    const from = { x: dx < 0 ? view.width * .7 : 60, y: view.height * .5 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
}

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
