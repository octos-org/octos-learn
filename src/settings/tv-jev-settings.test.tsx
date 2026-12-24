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
import { ApiError } from "@/api/client";
import { cachedServiceMetadata, getService, prepareClientServices, resetClientServices, serviceRequest } from "@/byok/services";
import { ApiKeysTab } from "./api-keys-tab";
import { VoiceTab } from "./voice-tab";
import { normalizeProfileConfig, type Profile } from "./settings-api";

// The settings pages as the TV app shows them: an account with saved speech and
// Jev keys, and a native store that has neither key.
const profile = { id: "alice", name: "alice", enabled: true, data_dir: null, config: normalizeProfileConfig({}), created_at: "", updated_at: "", status: { running: false, pid: null, started_at: null, uptime_secs: null } } as Profile;
const service = (provider: string, params: Record<string, string>) => ({ provider, params, enabled: true, has_credential: true, credential_revision: "a".repeat(64), revision: `${provider}-r1`, execution_target: "client" });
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
  window.OctosNativeByok = { ...native, reconcile: raw => {
    const payload = JSON.parse(raw);
    return payload.confirm_only ? JSON.stringify({ profile_id: payload.profile_id, services: {} }) : native.reconcile(raw);
  } };
  resetClientServices();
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
  }));
  const { unmount } = render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "replacement" } });
  fireEvent.change(screen.getByLabelText(tr("Volcano ASR API Key")), { target: { value: "second" } });
  const work = serviceRequest(undefined, "tts");
  localStorage.removeItem("octos:client-services-revision");
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await waitFor(() => expect(calls("tts")).toHaveLength(1));
  unmount();
  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    Object.assign(result.services.tts, { local_credential: true, account_synced: true });
    return JSON.stringify(result);
  });
  await act(async () => finish());
  expect(work.signal.aborted).toBe(true);
  work.dispose();
  expect(getService("tts")).toMatchObject({ revision: "updated", local_credential: true, account_synced: true });
  expect(JSON.parse(localStorage.getItem("octos:client-services-revision")!)).toMatchObject({ capability: "tts", profile_id: "alice" });
  expect(calls("asr")).toHaveLength(0);
  expect(native.saveCredential).toHaveBeenCalledOnce();
});

it("reflects an ASR rotation while saving TTS, including the missing local key", async () => {
  const { services } = account();
  const asr = service("volcano", {});
  const rotated = { ...asr, revision: "rotated", credential_revision: "b".repeat(64) };
  api.request.mockResolvedValueOnce({ profile_id: "alice", services: { ...services, asr } })
    .mockResolvedValueOnce({ profile_id: "alice", services: { ...services, asr: rotated } });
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

it.each([true, false])("confirms a delayed TV PUT before reconciling the rotation that overtook it (refresh succeeds: %s)", async refresh => {
  const committed = account();
  committed.services.tts.revision = "committed";
  const rotated = account();
  Object.assign(rotated.services.tts, { revision: "rotated", credential_revision: "b".repeat(64) });
  let finish!: () => void;
  api.request.mockResolvedValueOnce(account()).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(committed);
  })).mockResolvedValueOnce(rotated);
  if (refresh) api.request.mockResolvedValueOnce(rotated);
  else api.request.mockRejectedValueOnce(new TypeError("offline"));
  let local: "pending" | "confirmed" | "removed" = "removed";
  const seen: string[] = [];
  window.OctosNativeByok = {
    ...native,
    saveCredential: () => { local = "pending"; return '{"ok":true}'; },
    reconcile: raw => {
      const payload = JSON.parse(raw);
      const remote = payload.services.tts;
      seen.push(remote.revision);
      if (remote.credential_revision === committed.services.tts.credential_revision && local === "pending") local = "confirmed";
      if (!payload.confirm_only && remote.revision === "rotated" && local === "confirmed") local = "removed";
      if (local === "pending") Object.assign(remote, committed.services.tts, { revision: "local", account_synced: false });
      remote.local_credential = local !== "removed";
      return JSON.stringify(payload);
    },
  };
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  fireEvent.change(input, { target: { value: "first" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await waitFor(() => expect(calls("tts")).toHaveLength(1));
  await act(async () => prepareClientServices(true));
  expect(getService("tts")?.account_synced).toBe(false);
  await act(async () => finish());
  expect(seen.slice(0, 4)).toEqual(["volcano-r1", "rotated", "committed", "rotated"]);
  expect(calls("prepare")).toHaveLength(3);
  expect(local).toBe("removed");
  expect(getService("tts")).toMatchObject({ revision: "rotated", local_credential: false });
  expect(input).toHaveProperty("value", "");
  expect(input).toHaveProperty("placeholder", tr("Enter key on this TV"));
  expect(screen.getByText(tr("TV key needed"))).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText(tr("Saved"))).toBeNull();
});

it("preserves a newer snapshot and announces a superseded PUT even if refresh fails after unmount", async () => {
  delete window.OctosNativeByok;
  const newer = account();
  newer.services.tts.revision = "newer";
  let finish!: () => void;
  api.request.mockResolvedValueOnce(account()).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(account());
  })).mockResolvedValueOnce(newer).mockRejectedValueOnce(new TypeError("offline"));
  const { unmount } = render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "first" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await waitFor(() => expect(calls("tts")).toHaveLength(1));
  unmount();
  localStorage.removeItem("octos:client-services-revision");
  await prepareClientServices(true);
  const snapshot = getService("tts");
  expect(snapshot?.revision).toBe("newer");
  await act(async () => finish());
  expect(calls("prepare")).toHaveLength(3);
  expect(getService("tts")).toBe(snapshot);
  expect(cachedServiceMetadata("alice")?.tts?.revision).toBe("newer");
  expect(JSON.parse(localStorage.getItem("octos:client-services-revision")!)).toMatchObject({ capability: "tts", profile_id: "alice" });
});

it("updates sibling TV status on remount when an earlier PUT finishes and preserves new edits", async () => {
  const asr = service("volcano", {});
  const initial = { ...account(), services: { ...account().services, asr } };
  const latest = { ...account(), services: { ...account().services, asr: { ...asr, revision: "rotated", credential_revision: "c".repeat(64) } } };
  let finish!: () => void;
  api.request.mockResolvedValueOnce(initial).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve(latest);
  })).mockResolvedValueOnce(initial).mockResolvedValue(latest);
  const reconcile = (raw: string) => {
    const payload = JSON.parse(raw);
    payload.services.asr.local_credential = payload.services.asr.revision !== "rotated";
    payload.services.tts.local_credential = true;
    return JSON.stringify(payload);
  };
  native.reconcile.mockImplementationOnce(reconcile).mockImplementationOnce(reconcile).mockImplementationOnce(reconcile);
  const show = () => render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const { unmount } = show();
  fireEvent.change(await screen.findByLabelText(tr("Volcano TTS API Key")), { target: { value: "first" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await waitFor(() => expect(calls("tts")).toHaveLength(1));
  unmount();
  show();
  const input = await screen.findByLabelText(tr("Volcano ASR API Key"));
  expect(input).toHaveProperty("placeholder", "••••••••");
  fireEvent.change(input, { target: { value: "new draft" } });
  await act(async () => finish());
  expect(input).toHaveProperty("placeholder", tr("Enter key on this TV"));
  expect(input).toHaveProperty("value", "new draft");
  expect(screen.getByText(tr("TV key needed"))).toBeTruthy();
  expect(calls("asr")).toHaveLength(0);
});

it.each(["replace", "remove"])("drops a Volcano %s draft if a lost PUT is followed by an Azure switch", async kind => {
  delete window.OctosNativeByok;
  const switched = account();
  switched.services.tts = service("azure", { region: "eastus", voice: "en-US-AnaNeural" });
  api.request.mockResolvedValueOnce(account()).mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(switched);
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  if (kind === "replace") fireEvent.change(input, { target: { value: "first" } });
  else fireEvent.click(screen.getAllByRole("button", { name: tr("Remove key") })[0]);
  const save = screen.getByRole("button", { name: tr("Save speech keys") });
  fireEvent.click(save);
  expect(await screen.findByLabelText(tr("Azure Speech key"))).toHaveProperty("value", "");
  expect(screen.getByRole("alert").textContent).toContain(tr("The speech provider changed. Enter a key for the current provider."));
  expect(save).toHaveProperty("disabled", true);
  fireEvent.click(save);
  expect(calls("tts")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText(tr("Azure Speech key")), { target: { value: "second" } });
  fireEvent.click(save);
  await screen.findByText(tr("Saved"));
  expect(calls("tts")[1].body).toMatchObject({ provider: "azure", key: "second", expected_revision: "azure-r1" });
});

it.each([0, 502, 503, 504])("recovers the committed web revision after a lost PUT (status %i) and retries the draft", async status => {
  delete window.OctosNativeByok;
  const updated = account();
  updated.services.tts.revision = "committed";
  api.request.mockResolvedValueOnce(account()).mockRejectedValueOnce(status ? new ApiError(status, "gateway") : new TypeError("offline")).mockResolvedValue(updated);
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  fireEvent.change(input, { target: { value: "replacement" } });
  const save = screen.getByRole("button", { name: tr("Save speech keys") });
  fireEvent.click(save);
  await screen.findByRole("alert");
  expect(calls("prepare")).toHaveLength(2);
  expect(input).toHaveProperty("value", "replacement");
  fireEvent.click(save);
  await screen.findByText(tr("Saved"));
  expect(calls("tts").map(call => call.body.expected_revision)).toEqual(["volcano-r1", "committed"]);
});

it.each(["Voice", "ServiceSettings"])("%s keeps the draft and retries with the recovered revision", async editor => {
  delete window.OctosNativeByok;
  const updated = account();
  updated.services.tts.revision = "committed";
  updated.services.tts.params.voice = "draft-voice";
  const voice = editor === "Voice";
  const failure = voice ? new TypeError("offline") : new ApiError(504, "gateway");
  api.request.mockResolvedValueOnce(account()).mockRejectedValueOnce(failure).mockResolvedValue(updated);
  render(voice ? <VoiceTab profile={profile} onProfileUpdated={vi.fn()} /> : <ServiceSettings only="tts" />);
  const input = await screen.findByLabelText(voice ? tr("Custom Voice ID") : tr("与资源匹配的音色 ID"));
  fireEvent.change(input, { target: { value: "draft-voice" } });
  if (!voice) fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "replacement" } });
  const save = screen.getByRole("button", { name: voice ? tr("Save Changes") : tr("保存配置") });
  fireEvent.click(save);
  await screen.findByText(failure.message);
  expect(input).toHaveProperty("value", "draft-voice");
  if (!voice) expect(screen.getByLabelText("API Key")).toHaveProperty("value", "replacement");
  expect(save).toHaveProperty("disabled", false);
  fireEvent.click(save);
  await waitFor(() => expect(calls("tts")).toHaveLength(2));
  expect(calls("tts").map(call => call.body.expected_revision)).toEqual(["volcano-r1", "committed"]);
  expect(calls("tts")[1].body.params.voice).toBe("draft-voice");
  if (!voice) expect(calls("tts")[1].body.key).toBe("replacement");
});

it("uses committed metadata even when a follow-up fetch would fail, including the next save revision", async () => {
  delete window.OctosNativeByok;
  const initial = account();
  const next = account();
  next.services.tts.revision = "updated";
  api.request.mockReset().mockResolvedValueOnce(initial).mockImplementation(async (_url, init) => {
    if (init.method !== "PUT") throw new Error("offline");
    return next;
  });
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  for (const value of ["first", "second"]) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
    await screen.findByText(tr("Saved"));
  }
  expect(calls("tts").map(call => call.body.expected_revision)).toEqual(["volcano-r1", "updated"]);
  expect(calls("prepare")).toHaveLength(1);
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

it("recovers a committed revision after a native refresh error before permitting a retry", async () => {
  const updated = account();
  updated.services.tts.revision = "updated";
  api.request.mockResolvedValueOnce(account()).mockResolvedValue(updated);
  render(<ApiKeysTab profile={profile} onProfileUpdated={vi.fn()} />);
  const input = await screen.findByLabelText(tr("Volcano TTS API Key"));
  native.reconcile.mockReturnValueOnce('{"error":true}');
  fireEvent.change(input, { target: { value: "replacement" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await screen.findByRole("alert");
  expect(await screen.findByLabelText(tr("Volcano TTS API Key"))).toHaveProperty("value", "replacement");
  native.reconcile.mockImplementationOnce(raw => {
    const result = JSON.parse(raw);
    result.services.tts.local_credential = true;
    return JSON.stringify(result);
  });
  fireEvent.click(screen.getByRole("button", { name: tr("Save speech keys") }));
  await screen.findByText(tr("Saved"));
  expect(calls("tts").map(call => call.body.expected_revision)).toEqual(["volcano-r1", "updated"]);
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
