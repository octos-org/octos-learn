import { ApiError } from "@/api/client";
import { tr } from "@/i18n";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
const api = vi.hoisted(() => ({ request: vi.fn() }));
const capture = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(async () => {}), capturing: false, error: null, getError: vi.fn() }));
vi.mock("@/api/client", async importOriginal => ({ ...await importOriginal<typeof import("@/api/client")>(), getToken: () => "alice", getSelectedProfileId: () => "alice", request: api.request }));
vi.mock("@/home/voice/use-voice-capture", () => ({ useVoiceCapture: () => capture }));
vi.mock("@/home/voice/audio-playback", () => ({ unlockAudio: vi.fn(), playAudioBlob: vi.fn(async () => true) }));
import { ServiceSettings } from "@/byok/service-settings";
import { getService, resetClientServices } from "@/byok/services";
import { ApiKeysTab } from "./api-keys-tab";
import { VoiceTab } from "./voice-tab";
import { normalizeProfileConfig, type Profile } from "./settings-api";

// The settings pages as the TV app shows them: an account with saved speech and
// Jev keys, and a native store that has neither key.
const profile = { id: "alice", name: "alice", enabled: true, data_dir: null, config: normalizeProfileConfig({}), created_at: "", updated_at: "", status: { running: false, pid: null, started_at: null, uptime_secs: null } } as Profile;
const service = (provider: string, params: Record<string, string>) => ({ provider, params, enabled: true, has_credential: true, credential_revision: "digest", revision: `${provider}-r1`, execution_target: "client" });
const account = () => ({ profile_id: "alice", services: {
  tts: service("volcano", { auth_mode: "api-key", resource_id: "seed-tts-2.0", voice: "own-voice" }),
  admission: service("typesafe", { model: "jev-latest" }),
} });
const native = { bindScope: vi.fn(() => '{"ok":true}'), request: vi.fn(), cancel: vi.fn(), saveCredential: vi.fn(() => '{"ok":true}'), removeCredential: vi.fn(() => '{"ok":true}'), clearCredentials: vi.fn(() => '{"ok":true}'),
  reconcile: vi.fn((raw: string) => {
    const envelope = JSON.parse(raw);
    for (const entry of Object.values(envelope.services) as Record<string, unknown>[]) Object.assign(entry, { local_credential: false, account_synced: true });
    return JSON.stringify(envelope);
  }) };
const calls = (path: string) => api.request.mock.calls.filter(([url]) => url === `/api/learn/byok/${path}`).map(([, init]) => ({ method: init.method, body: init.body && JSON.parse(init.body) }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ version: 1, voices: [] })));
  window.OctosNativeByok = native; resetClientServices();
  api.request.mockImplementation(async (url: string) => url.endsWith("/relay") ? { status: 200, body: JSON.stringify({ answers: { learning: { noul: 0.9 } } }), code: null } : account());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete window.OctosNativeByok; resetClientServices(); });

it("Voice: Jev is connected with the account's key and tests through the relay, while speech still asks for its key on this TV", async () => {
  render(<VoiceTab profile={profile} onProfileUpdated={vi.fn()} />);
  const jev = within(await screen.findByRole("region", { name: tr("Input Understanding") }));
  expect(jev.getByText(tr("Configured"))).toBeTruthy();
  expect(jev.queryByText(tr("Account key saved; enter it once on this TV"))).toBeNull();
  fireEvent.click(jev.getByRole("button", { name: tr("Test connection") }));
  expect(await jev.findByText(tr("Jev connected successfully."))).toBeTruthy();
  expect(calls("admission/relay")).toEqual([{ method: "POST", body: { provider: "typesafe", params: { model: "jev-latest" }, expected_revision: "typesafe-r1", payload: expect.objectContaining({ model: "jev-latest" }) } }]);
  const speech = within(screen.getByRole("region", { name: tr("Text to Speech") }));
  expect(speech.getByText(tr("Account key saved; enter it once on this TV"))).toBeTruthy();
  expect(speech.getByRole("button", { name: tr("Test voice") })).toHaveProperty("disabled", true);
  expect(native.request).not.toHaveBeenCalled();
});

it("API Keys: a Jev key saved on the TV goes to the account only", async () => {
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("TypeSafe Jev API Key"));
  // One request to enter a key on this TV: for speech, not for Jev.
  expect(screen.getAllByText(tr("Account key saved. Enter it once on this TV to enable direct calls; keys are not downloaded from the server."))).toHaveLength(1);
  fireEvent.change(input, { target: { value: "synthetic-own-jev-key" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  await screen.findByRole("button", { name: tr("Saved") });
  expect(calls("admission")).toEqual([{ method: "PUT", body: { provider: "typesafe", enabled: true, params: { model: "jev-latest" }, key: "synthetic-own-jev-key", expected_revision: "typesafe-r1" } }]);
  expect(native.saveCredential).not.toHaveBeenCalled();
});

it("finishes an in-flight TV save after leaving API Keys without starting another edit", async () => {
  const updated = account();
  updated.services.tts.revision = "updated";
  let finish!: () => void;
  api.request.mockResolvedValueOnce(account()).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(updated);
  })).mockResolvedValue(updated);
  const { unmount } = render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  fireEvent.change(screen.getByLabelText(tr("Volcano ASR API Key")), { target: { value: "second" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await waitFor(() => expect(calls("tts")).toHaveLength(1));
  unmount();
  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    Object.assign(result.services.tts, { local_credential: true, account_synced: true });
    return JSON.stringify(result);
  });
  await act(async () => finish());
  await waitFor(() => expect(getService("tts")).toMatchObject({ revision: "updated", local_credential: true, account_synced: true }));
  expect(calls("asr")).toHaveLength(0);
  expect(native.saveCredential).toHaveBeenCalledOnce();
});

it("reflects an ASR rotation while saving TTS, including the missing local key", async () => {
  const { services } = account();
  const asr = service("volcano", {});
  const rotated = { ...asr, revision: "rotated", credential_revision: "changed" };
  api.request.mockResolvedValueOnce({ profile_id: "alice", services: { ...services, asr } })
    .mockResolvedValue({ profile_id: "alice", services: { ...services, asr: rotated } });
  const reconcile = (raw: string) => {
    const result = JSON.parse(raw);
    result.services.asr.local_credential = result.services.asr.revision !== "rotated";
    result.services.tts.local_credential = true;
    return JSON.stringify(result);
  };
  native.reconcile.mockImplementationOnce(reconcile).mockImplementationOnce(reconcile);
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano ASR API Key"));
  expect(input).toHaveProperty("placeholder", "••••••••");
  fireEvent.change(screen.getByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await screen.findByText(tr("TV key needed"));
  expect(input).toHaveProperty("placeholder", tr("Enter key on this TV"));
  expect(calls("asr")).toHaveLength(0);
});

it("retries a conflicting ASR replacement against its original revision after TTS refreshes the account", async () => {
  delete window.OctosNativeByok;
  const initial = { ...account().services, asr: service("volcano", {}) };
  const rotated = { ...initial, asr: { ...initial.asr, revision: "rotated", credential_revision: "changed" } };
  api.request.mockResolvedValueOnce({ profile_id: profile.id, services: initial })
    .mockImplementation(async (url, init) => {
      if (url.endsWith("/asr") && JSON.parse(init.body).expected_revision !== rotated.asr.revision) {
        throw new ApiError(409, "Revision conflict");
      }
      return { profile_id: profile.id, services: rotated };
    });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  const asr = screen.getByLabelText(tr("Volcano ASR API Key"));
  fireEvent.change(asr, { target: { value: "asr-draft" } });
  const save = screen.getByRole("button", { name: tr("Save speech keys") });
  fireEvent.click(save);
  await screen.findByRole("alert");
  expect(asr).toHaveProperty("value", "asr-draft");
  await act(async () => { fireEvent.click(save); });
  expect(calls("tts")).toHaveLength(1);
  expect(calls("asr").map(call => call.body.expected_revision)).toEqual(["volcano-r1", "volcano-r1"]);
  expect(screen.getByRole("alert").textContent).toContain("Revision conflict");
  expect(asr).toHaveProperty("value", "asr-draft");
});

it.each([false, undefined])("drops the saved TTS confirmation when ASR reveals a TTS rotation (local_credential: %s)", async local => {
  const initial = { ...account().services, asr: service("volcano", {}) };
  let services = initial;
  let finishAsr!: () => void;
  api.request.mockImplementation(async url => {
    if (url.endsWith("/tts")) services = { ...initial, tts: { ...initial.tts, revision: "saved" } };
    if (url.endsWith("/asr")) {
      await new Promise<void>(resolve => { finishAsr = resolve; });
      services = {
        ...initial,
        tts: { ...initial.tts, revision: "rotated", credential_revision: "changed" },
        asr: { ...initial.asr, revision: "saved" },
      };
    }
    return { profile_id: profile.id, services };
  });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const tts = await screen.findByLabelText(tr("Volcano TTS API Key"));
  const asr = screen.getByLabelText(tr("Volcano ASR API Key"));
  const reconcile = (raw: string) => {
    const result = JSON.parse(raw);
    result.services.tts.local_credential = result.services.tts.revision === "saved" ? true : local;
    result.services.asr.local_credential = result.services.asr.revision === "saved";
    return JSON.stringify(result);
  };
  native.reconcile.mockImplementationOnce(reconcile).mockImplementationOnce(reconcile);
  fireEvent.change(tts, { target: { value: "tts-draft" } });
  fireEvent.change(asr, { target: { value: "asr-draft" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  const confirmation = tr("Key encrypted and saved on this TV.");
  await screen.findByText(confirmation);
  expect(tts).toHaveProperty("placeholder", "••••••••");
  await act(async () => finishAsr());
  await waitFor(() => expect(getService("tts")?.revision).toBe("rotated"));
  expect(getService("tts")?.local_credential).toBe(local);
  expect(tts).toHaveProperty("placeholder", tr("Enter key on this TV"));
  expect(screen.getByText(tr("TV key needed"))).toBeTruthy();
  expect(screen.getAllByText(confirmation)).toHaveLength(1);
  expect(asr).toHaveProperty("placeholder", "••••••••");
});

it("keeps the original ASR revision when TTS refreshes the account before removal", async () => {
  delete window.OctosNativeByok;
  const initial = { ...account().services, asr: service("volcano", {}) };
  const refreshed = { ...initial, asr: { ...initial.asr, revision: "rotated" } };
  api.request.mockResolvedValueOnce({ profile_id: profile.id, services: initial })
    .mockImplementation(async url => {
      if (url.endsWith("/asr")) throw new Error("Revision conflict");
      return { profile_id: profile.id, services: refreshed };
    });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  fireEvent.click(screen.getAllByRole("button", { name: tr("Remove key") })[1]);
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await screen.findByRole("alert");
  expect(calls("tts")).toHaveLength(1);
  expect(calls("asr").map(call => call.body)).toEqual([
    expect.objectContaining({ provider: "volcano", key: "", enabled: false, expected_revision: "volcano-r1" }),
  ]);
  expect(screen.getByRole("button", { name: tr("Save speech keys") })).toHaveProperty("disabled", true);
});

it.each(["replace", "clear"])("discards an ASR %s if the provider switches during TTS save", async kind => {
  delete window.OctosNativeByok;
  const initial = { ...account().services, asr: service("volcano", {}) };
  const switched = { ...initial, asr: service("azure", {}) };
  api.request.mockResolvedValueOnce({ profile_id: profile.id, services: initial })
    .mockResolvedValue({ profile_id: profile.id, services: switched });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  if (kind === "clear") fireEvent.click(screen.getAllByRole("button", { name: tr("Remove key") })[1]);
  else fireEvent.change(screen.getByLabelText(tr("Volcano ASR API Key")), { target: { value: "asr-draft" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  expect((await screen.findByRole("alert")).textContent).toContain(tr("The speech provider changed. Enter a key for the current provider."));
  expect(calls("tts")).toHaveLength(1);
  expect(calls("asr")).toHaveLength(0);
  expect(screen.getByLabelText(tr("Azure Speech key"))).toHaveProperty("value", "");
  expect(screen.getByRole("button", { name: tr("Save speech keys") })).toHaveProperty("disabled", true);
});

it("shows the active local key after Reset when the TV write succeeded and the account PUT failed", async () => {
  api.request.mockImplementation(async url => {
    if (url.endsWith("/tts")) throw new Error("offline");
    return account();
  });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    Object.assign(result.services.tts, { local_credential: true, account_synced: false, revision: "local", account_revision: "volcano-r1" });
    return JSON.stringify(result);
  });
  fireEvent.change(input, { target: { value: "replacement" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await screen.findByRole("alert");
  expect(native.saveCredential).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: tr("Reset") }));
  expect(input).toHaveProperty("value", "");
  expect(input).toHaveProperty("placeholder", "••••••••");
  expect(screen.getByText(tr("Saved on this TV. Account sync failed; enter and save again to retry."))).toBeTruthy();
  expect(screen.queryByText(tr("TV key needed"))).toBeNull();
});

it("resets a conflicting TV draft to the local key and uses the rotated account revision for a fresh save", async () => {
  const rotated = account();
  rotated.services.tts.revision = "rotated";
  const saved = account();
  saved.services.tts.revision = "saved";
  api.request.mockResolvedValueOnce(account())
    .mockRejectedValueOnce(new ApiError(409, "Revision conflict"))
    .mockResolvedValueOnce(rotated)
    .mockResolvedValue(saved);
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  const save = screen.getByRole("button", { name: tr("Save speech keys") });
  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    const tts = result.services.tts;
    Object.assign(tts, { local_credential: true, account_synced: false, account_revision: tts.revision, revision: "local" });
    return JSON.stringify(result);
  });
  fireEvent.change(input, { target: { value: "conflicting-draft" } });
  fireEvent.click(save);
  await screen.findByRole("alert");
  expect(native.saveCredential).toHaveBeenCalledOnce();
  expect(input).toHaveProperty("value", "conflicting-draft");

  fireEvent.click(screen.getByRole("button", { name: tr("Reset") }));
  expect(input).toHaveProperty("value", "");
  expect(input).toHaveProperty("placeholder", "••••••••");
  expect(screen.getByText(tr("Saved on this TV. Account sync failed; enter and save again to retry."))).toBeTruthy();
  expect(screen.queryByText(tr("TV key needed"))).toBeNull();

  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    Object.assign(result.services.tts, { local_credential: true, account_synced: true });
    return JSON.stringify(result);
  });
  fireEvent.change(input, { target: { value: "fresh-key" } });
  fireEvent.click(save);
  await screen.findByText(tr("Saved"));
  expect(calls("tts").map(call => call.body)).toEqual([
    expect.objectContaining({ key: "conflicting-draft", expected_revision: "volcano-r1" }),
    expect.objectContaining({ key: "fresh-key", expected_revision: "rotated" }),
  ]);
});

it("stops before the profile PUT if the editor is invalidated during the profile read", async () => {
  api.request.mockImplementation(async url => {
    if (url === "/api/my/profile") {
      window.dispatchEvent(new Event("octos:identity-changed"));
      return profile;
    }
    return account();
  });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  fireEvent.change(screen.getByLabelText("SMTP_PASSWORD"), { target: { value: "changed" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") })); });
  expect(api.request.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0);
  expect(native.saveCredential).not.toHaveBeenCalled();
});

it("setup and the board's settings: Jev says it uses the relay and never asks for a key on this TV", async () => {
  render(<ServiceSettings only="admission" />);
  const jev = within(await screen.findByRole("region", { name: tr("输入预判（Jev，可选）") }));
  expect(jev.getByText(tr("Jev 输入经服务器转发，使用你自己的 Key。"))).toBeTruthy();
  expect(jev.getByText(tr("本人 Key 已保存，服务已连接；无需额外启用。"))).toBeTruthy();
  expect(jev.queryByText(tr("本机通过原生网络直连供应商。"))).toBeNull();
  expect(jev.queryByText(/需在本机录入一次|请在这台电视录入一次/)).toBeNull();
  fireEvent.click(jev.getByRole("button", { name: tr("测试 Jev 草稿") }));
  await waitFor(() => expect(jev.getByText(tr("已成功调用 Jev。测试不会保存或覆盖账号配置。"))).toBeTruthy());
  expect(calls("admission/relay")).toHaveLength(1); expect(native.request).not.toHaveBeenCalled();
});

// A lesson waits 10 s for Jev on the TV and 8 s on the web. An answer that comes
// later must fail the connection test too.
it.each([[".env.android", 10_000], [".env.public", 8_000]])("the Jev connection tests wait as long as a lesson does (%s)", async (file, budget) => {
  const configured = readFileSync(file, "utf8").match(/^VITE_TYPESAFE_ADMISSION_TIMEOUT_MS=(\d+)$/m)?.[1];
  expect(Number(configured)).toBe(budget);
  vi.stubEnv("VITE_TYPESAFE_ADMISSION_TIMEOUT_MS", configured);
  let relayMs = 0;
  api.request.mockImplementation((url: string, init: RequestInit) => url.endsWith("/relay") ? new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ status: 200, body: JSON.stringify({ answers: { learning: { noul: 0.9 } } }), code: null }), relayMs);
    init.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Canceled", "AbortError")); });
  }) : Promise.resolve(account()));
  const pages = [
    { page: <VoiceTab profile={profile} onProfileUpdated={vi.fn()} />, region: tr("Input Understanding"), button: tr("Test connection"), success: tr("Jev connected successfully.") },
    { page: <ServiceSettings only="admission" />, region: tr("输入预判（Jev，可选）"), button: tr("测试 Jev 草稿"), success: tr("已成功调用 Jev。测试不会保存或覆盖账号配置。") },
  ];
  try {
    for (const { page, region, button, success } of pages) {
      render(page);
      const jev = within(await screen.findByRole("region", { name: region }));
      vi.useFakeTimers();
      const test = async (answerMs: number, waitMs: number) => {
        relayMs = answerMs; fireEvent.click(jev.getByRole("button", { name: button }));
        await act(async () => { await vi.advanceTimersByTimeAsync(waitMs); });
      };
      await test(budget - 100, budget - 100);
      expect(jev.getByText(success)).toBeTruthy();
      await test(budget + 1000, budget);
      expect(jev.getByText(tr("供应商连接超时，请重试或检查网络。"))).toBeTruthy(); expect(jev.queryByText(success)).toBeNull();
      vi.useRealTimers(); cleanup();
    }
  } finally { vi.useRealTimers(); vi.unstubAllEnvs(); }
});
