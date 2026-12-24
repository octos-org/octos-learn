// A whiteboard on a device without a microphone or camera (a TV with nothing plugged in). Offline: the account, the
// speech service and the UI-protocol WebSocket are mocked, and every other request is refused.
import { expect, test, type Page } from "@playwright/test";
import zh from "../src/i18n/messages/zh.json" with { type: "json" };

const t = (source: keyof typeof zh) => zh[source];

async function openBoard(page: Page) {
  const recognitions: string[] = [];
  await page.route((url) => url.hostname !== "127.0.0.1" && url.hostname !== "localhost", (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("octos_session_token", "octos-learn-e2e");
    localStorage.setItem("selected_profile", "learner");
    localStorage.setItem("octos_learning_auto_camera", "false");
    localStorage.setItem("octos_learning_input_mode", "text");
  });
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/status") return route.fulfill({ json: { bootstrap_mode: false, email_login_enabled: true } });
    if (path === "/api/auth/me") return route.fulfill({ json: { user: { id: "learner", name: "Learner" }, portal: { home_profile_id: "learner", accessible_profiles: [{ id: "learner", name: "Learner" }], can_access_admin_portal: false } } });
    if (path.startsWith("/api/learn/byok") && path.endsWith("/relay")) {
      recognitions.push(path);
      await new Promise((resolve) => setTimeout(resolve, 250));
      return route.fulfill({ json: { status: 200, body: "{}", code: "20000003" } }); // The service heard no speech.
    }
    if (path.startsWith("/api/learn/byok")) return route.fulfill({ json: { profile_id: "learner", services: {
      asr: { provider: "volcano", enabled: true, params: { auth_mode: "api-key", resource_id: "volc.bigasr.auc_turbo" }, has_credential: true, credential_revision: "a".repeat(64), revision: "r1", execution_target: "client" },
    } } });
    return route.fulfill({ status: 503, body: "offline test" });
  });
  await page.routeWebSocket(/\/api\/ui-protocol\/ws/, (ws) => ws.onMessage((message) => {
    const { id, method, params } = JSON.parse(String(message)) as { id?: unknown; method: string; params?: Record<string, unknown> };
    if (id === undefined) return;
    const result = method === "session/open" ? { opened: { session_id: params?.session_id, active_profile_id: "learner", capabilities: { supported_features: [] } } }
      : method === "session/files.list" ? { files: [] } : method === "skill/action/list" ? { actions: [] }
      : method === "skill/action/job/list" ? { jobs: [] } : method === "session/list" ? { sessions: [] } : {};
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
  }));
  await page.goto("/board");
  await expect(page.getByRole("button", { name: t("启用语音") })).toBeVisible();
  // Every time the lesson panel comes up on the board.
  await page.evaluate(() => {
    const seen = { lessonPanels: 0 };
    Object.assign(window, { seen });
    let shown = false;
    new MutationObserver(() => {
      const now = document.querySelector('[aria-label*="正在搭建这节课"]') !== null;
      if (now && !shown) seen.lessonPanels += 1;
      shown = now;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  return recognitions;
}
const lessonPanels = (page: Page) => page.evaluate(() => (window as unknown as { seen: { lessonPanels: number } }).seen.lessonPanels);

test("a recorder with no microphone behind it stops with a message instead of flickering", async ({ page }) => {
  // What such a TV does: the recorder opens, and its noise is reported as speech again and again.
  await page.addInitScript(() => {
    let timer = 0;
    const emit = (detail: object) => window.dispatchEvent(new CustomEvent("octos-native-audio", { detail }));
    const sound = btoa("RIFF".padEnd(400, "\0"));
    Object.assign(window, { OctosNativeAudio: {
      hasMicrophonePermission: () => true, requestMicrophonePermission: () => {}, prepareForVoiceCapture: () => "{}",
      startVoiceCapture: () => { timer = window.setTimeout(() => { emit({ type: "speech-start" }); emit({ type: "utterance", wavBase64: sound }); }, 300); return '{"ok":true}'; },
      stopVoiceCapture: () => window.clearTimeout(timer),
    } });
  });
  const recognitions = await openBoard(page);
  await page.getByRole("button", { name: t("启用语音") }).click();
  await expect(page.getByRole("alert")).toContainText("麦克风一直没有收到说话声", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: t("启用语音") })).toHaveAttribute("aria-pressed", "false");
  const asked = recognitions.length;
  await page.waitForTimeout(2_000);
  expect(asked).toBe(4);
  expect(recognitions).toHaveLength(asked);
  expect(await lessonPanels(page)).toBe(0);
});

test("a recorder that fails to start leaves the button off every time, not stuck on starting", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { OctosNativeAudio: {
      hasMicrophonePermission: () => true, requestMicrophonePermission: () => {}, prepareForVoiceCapture: () => "{}",
      startVoiceCapture: () => '{"ok":false,"code":"start_failed","error":"AudioRecord"}', stopVoiceCapture: () => {},
    } });
  });
  await openBoard(page);
  const button = page.getByRole("button", { name: t("启用语音") });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await button.click();
    await expect(page.getByRole("alert")).toContainText("麦克风打不开");
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).toHaveAttribute("aria-busy", "false");
  }
});

test("no microphone and no camera: each button says what is missing and stays off", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Requested device not found", "NotFoundError"); };
  });
  await openBoard(page);
  await page.getByRole("button", { name: t("启用摄像头") }).click();
  await expect(page.getByRole("alert")).toContainText("没有找到摄像头");
  await expect(page.getByRole("button", { name: t("启用摄像头") })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: t("启用语音") }).click();
  // The camera's reason stays beside the microphone's.
  await expect(page.getByRole("alert")).toContainText("没有找到麦克风");
  await expect(page.getByRole("alert")).toContainText("没有找到摄像头");
  await expect(page.getByRole("button", { name: t("启用语音") })).toHaveAttribute("aria-pressed", "false");
  expect(await lessonPanels(page)).toBe(0);
});
