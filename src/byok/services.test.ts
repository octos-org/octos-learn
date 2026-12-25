import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ token: "alice", profile: "alice", request: vi.fn() }));
vi.mock("@/api/client", () => ({ getToken: () => api.token, getSelectedProfileId: () => api.profile, request: api.request }));
import { getService, getServiceStatus, hasServiceCredential, listClientServices, prepareClientServices, resetClientServices, serviceRequest, saveClientService, deleteClientService, getServiceForTest } from "./services";
const configured = (hasCredential = true) => ({ profile_id: "alice", services: { tts: { provider: "volcano", enabled: true, has_credential: hasCredential, params: { auth_mode: "api-key", resource_id: "seed-tts-2.0", voice: "voice-one" }, credential_revision: "key-hash", revision: "r1", execution_target: "client" } } });
beforeEach(() => { delete window.OctosNativeByok; api.token = "alice"; api.profile = "alice"; api.request.mockReset(); resetClientServices(); });
afterEach(() => { resetClientServices(); vi.useRealTimers(); delete window.OctosNativeByok; });
function native(local = true) {
  const bridge = { request: vi.fn(), cancel: vi.fn(), bindScope: vi.fn(() => '{"ok":true}'),
    reconcile: vi.fn((raw: string) => { const envelope = JSON.parse(raw); envelope.services.tts.local_credential = local; envelope.services.tts.account_synced = true; return JSON.stringify(envelope); }),
    saveCredential: vi.fn(() => '{"ok":true}'), removeCredential: vi.fn(() => '{"ok":true}'), clearCredentials: vi.fn(() => '{"ok":true}') };
  window.OctosNativeByok = bridge; return bridge;
}
describe("owner-scoped metadata and local native keys", () => {
  it("coalesces preparation, retains only metadata, and never fetches on provider reads", async () => {
    api.request.mockResolvedValue(configured());
    await Promise.all([prepareClientServices(), prepareClientServices()]);
    expect(api.request).toHaveBeenCalledOnce(); expect(api.request.mock.calls[0][0]).toBe("/api/learn/byok/prepare");
    expect(getService("tts")).toMatchObject({ key: "", has_credential: true });
    expect(hasServiceCredential(getService("tts"), "tts")).toBe(true);
    await prepareClientServices(); getService("tts"); expect(api.request).toHaveBeenCalledOnce();
    expect(getServiceStatus("tts").state).toBe("configured_unverified");
  });
  it("discards metadata and cancels provider work on account change", async () => {
    api.request.mockResolvedValue(configured()); await prepareClientServices(); const owned = serviceRequest();
    api.token = "bob"; api.profile = "bob";
    expect(getService("tts")).toBeUndefined(); expect(owned.signal.aborted).toBe(true);
    expect(getServiceStatus("tts").state).toBe("unconfigured");
  });
  it("discards delayed configuration from the previous identity before native binding", async () => {
    const bridge = native(); let resolve!: (value: unknown) => void;
    api.request.mockImplementation(() => new Promise(done => { resolve = done; }));
    const pending = prepareClientServices(); api.token = "bob"; resolve(configured()); await pending;
    expect(getService("tts")).toBeUndefined(); expect(bridge.bindScope).not.toHaveBeenCalled();
  });
  it("rejects a mismatched profile before touching the native store", async () => {
    const bridge = native();
    api.request.mockResolvedValue({ ...configured(), profile_id: "other" });
    await expect(listClientServices()).rejects.toMatchObject({ name: "AbortError" });
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
    expect(getService("tts")).toBeUndefined();
  });

  it.each(["identity", "generation"])("cancels stale settings reads after a change in %s", async change => {
    let finish!: (value: unknown) => void;
    api.request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stale = listClientServices();
    if (change === "identity") api.profile = "other";
    resetClientServices();
    api.request.mockResolvedValue({ ...configured(false), profile_id: api.profile });
    await prepareClientServices();
    finish(configured());
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    expect(getService("tts")?.has_credential).toBe(false);
  });

  it("never falls back to the withdrawn Octos API", async () => {
    api.request.mockRejectedValue(new Error("unavailable")); await expect(prepareClientServices()).rejects.toThrow();
    expect(api.request.mock.calls.every(call => call[0] === "/api/learn/byok/prepare")).toBe(true);
  });
  it("sends explicit revisions and no arbitrary profile id", async () => {
    api.request.mockResolvedValue(configured());
    await saveClientService("tts", { provider: "volcano", params: {}, enabled: true }, "r1");
    expect(JSON.parse(api.request.mock.calls[0][1].body)).toEqual({ provider: "volcano", params: {}, enabled: true, expected_revision: "r1" });
    await deleteClientService("tts", "r1");
    expect(api.request.mock.calls.some(call => call[0] === "/api/learn/byok/tts" && call[1].method === "DELETE")).toBe(true);
  });
  it("invalidates only the edited capability", async () => {
    api.request.mockResolvedValue(configured()); await prepareClientServices();
    const tts = serviceRequest(undefined, "tts"), asr = serviceRequest(undefined, "asr");
    await deleteClientService("asr", "r1"); expect(asr.signal.aborted).toBe(true); expect(tts.signal.aborted).toBe(false);
    expect(getService("tts")?.has_credential).toBe(true);
  });
  it("key presence connects automatically and an empty key disconnects", async () => {
    const value = configured(); value.services.tts.enabled = false; api.request.mockResolvedValue(value); await prepareClientServices();
    expect(getService("tts")?.enabled).toBe(true);
    expect((await getServiceForTest("tts", new AbortController().signal))?.key).toBe("");
    api.request.mockResolvedValue(configured(false)); await prepareClientServices(true);
    expect(hasServiceCredential(getService("tts"), "tts")).toBe(false);
    expect(getServiceStatus("tts").state).toBe("unconfigured");
  });
  it("native preparation binds the authenticated owner without exporting a key", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices();
    expect(bridge.bindScope).toHaveBeenCalledWith(location.origin, "alice"); expect(bridge.reconcile).toHaveBeenCalledOnce();
    expect(getService("tts")?.key).toBe(""); expect(hasServiceCredential(getService("tts"), "tts")).toBe(true);
    expect(bridge.saveCredential).not.toHaveBeenCalled();
  });
  it("requires entry on this TV when an account key exists only on the server", async () => {
    native(false); api.request.mockResolvedValue(configured()); await prepareClientServices();
    expect(hasServiceCredential(getService("tts"), "tts")).toBe(false); expect(getServiceStatus("tts").detail).toContain("录入一次");
  });
  it("saves locally before account persistence and never persists a draft in browser storage", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices();
    api.request.mockImplementation(async (url: string) => { if (url.endsWith("/tts")) expect(bridge.saveCredential).toHaveBeenCalledOnce(); return configured(); });
    await saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "synthetic-own-key" }, "r1");
    expect(bridge.saveCredential).toHaveBeenCalledWith("tts", expect.stringContaining("synthetic-own-key"));
    expect(JSON.stringify(localStorage)).not.toContain("synthetic-own-key");
  });
  it("refuses account save if local secure storage fails", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices();
    bridge.saveCredential.mockReturnValue('{"ok":false}'); api.request.mockClear();
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "synthetic-own-key" }, "r1")).rejects.toThrow("安全保存");
    expect(api.request).not.toHaveBeenCalled();
  });
  it("reports partial native saves and does not delete the local copy on server failure", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices();
    api.request.mockImplementation(async (url: string) => { if (url.endsWith("/tts")) throw new Error("offline"); return configured(); });
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "synthetic-own-key" }, "r1")).rejects.toThrow("已保存在本机");
    expect(bridge.removeCredential).not.toHaveBeenCalledWith("tts"); expect(bridge.clearCredentials).not.toHaveBeenCalled();
  });
  it("requires entry on this TV for speech recognition too", async () => {
    const bridge = native(false); bridge.reconcile.mockImplementation((raw: string) => {
      const envelope = JSON.parse(raw); envelope.services.asr.local_credential = false; return JSON.stringify(envelope);
    });
    api.request.mockResolvedValue({ profile_id: "alice", services: { asr: configured().services.tts } }); await prepareClientServices();
    expect(hasServiceCredential(getService("asr"), "asr")).toBe(false); expect(getServiceStatus("asr").detail).toContain("录入一次");
  });
  it("retains encrypted speech across expiry, then binds the newly authenticated profile", async () => {
    const bridge = native();
    api.request.mockResolvedValue(configured());
    await prepareClientServices();
    const active = serviceRequest();
    api.token = "";
    window.dispatchEvent(new Event("crew:token_cleared"));
    expect(active.signal.aborted).toBe(true);
    expect(getService("tts")).toBeUndefined();
    expect(bridge.clearCredentials).not.toHaveBeenCalled();
    api.token = "renewed";
    await prepareClientServices();
    expect(bridge.bindScope).toHaveBeenLastCalledWith(location.origin, configured().profile_id);
    expect(getService("tts")?.local_credential).toBe(true);
    api.profile = "other-profile";
    api.request.mockResolvedValue({ ...configured(), profile_id: api.profile });
    await prepareClientServices();
    expect(bridge.bindScope).toHaveBeenLastCalledWith(location.origin, api.profile);
  });

  it("reports a timeout and recovers on the first automatic retry", async () => {
    vi.useFakeTimers();
    api.request.mockImplementationOnce((_, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("timeout")));
    })).mockResolvedValue(configured());
    const failure = expect(prepareClientServices()).rejects.toThrow("timeout");
    expect(getServiceStatus("tts").state).toBe("checking");
    await vi.advanceTimersByTimeAsync(8000);
    await failure;
    expect(getServiceStatus("asr").state).toBe("network_error");
    await vi.advanceTimersByTimeAsync(1000);
    expect(getServiceStatus("tts").state).toBe("configured_unverified");
    expect(getServiceStatus("asr").state).toBe("unconfigured");
  });

  it.each(["online", "focus", "visibilitychange"])("bounds retries and resumes on %s", async event => {
    vi.useFakeTimers();
    api.request.mockRejectedValue(new Error("offline"));
    await expect(prepareClientServices()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(120000);
    expect(api.request).toHaveBeenCalledTimes(5);
    api.request.mockResolvedValue(configured());
    const target = event === "visibilitychange" ? document : window;
    target.dispatchEvent(new Event(event));
    target.dispatchEvent(new Event(event));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.request).toHaveBeenCalledTimes(6);
    expect(getServiceStatus("tts").state).toBe("configured_unverified");
  });

  it("cancels scheduled recovery on logout", async () => {
    vi.useFakeTimers();
    api.request.mockRejectedValue(new Error("offline"));
    await expect(prepareClientServices()).rejects.toThrow();
    window.dispatchEvent(new Event("crew:token_cleared"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(60000);
    expect(api.request).toHaveBeenCalledOnce();
  });

  it.each(["throws", "returns failure"])("blocks same-owner reuse when native logout %s until deletion succeeds", async failure => {
    const bridge = native();
    api.request.mockResolvedValue(configured());
    await prepareClientServices();
    const old = getService("tts");
    bridge.clearCredentials.mockImplementationOnce(() => {
      if (failure === "throws") throw new Error("bridge unavailable");
      return '{"ok":false}';
    }).mockReturnValueOnce('{"ok":false}');
    bridge.reconcile.mockClear();
    window.dispatchEvent(new Event("crew:explicit_logout"));
    api.token = "";
    window.dispatchEvent(new Event("crew:token_cleared"));
    const marker = "octos:byok-pending-native-clear";
    expect(localStorage.getItem(marker)).toBe("1");
    api.token = "renewed";
    await expect(prepareClientServices()).rejects.toThrow();
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(2);
    expect(bridge.reconcile).not.toHaveBeenCalled();
    expect(hasServiceCredential(old, "tts")).toBe(false);
    expect(getService("tts")).toBeUndefined();
    expect(localStorage.getItem(marker)).toBe("1");
    bridge.reconcile.mockImplementation(raw => raw);
    await prepareClientServices();
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(3);
    expect(bridge.reconcile).toHaveBeenCalledOnce();
    expect(localStorage.getItem(marker)).toBeNull();
    expect(hasServiceCredential(getService("tts"), "tts")).toBe(false);
  });

  it("logout clears native encrypted credentials and cancels all in-flight work", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices(); const owned = serviceRequest();
    window.dispatchEvent(new Event("crew:explicit_logout"));
    expect(owned.signal.aborted).toBe(true); expect(bridge.clearCredentials).toHaveBeenCalledOnce(); expect(getService("tts")).toBeUndefined();
  });
});

const jev = (hasCredential = true) => ({ provider: "typesafe", enabled: hasCredential, has_credential: hasCredential, params: { model: "jev-latest" }, credential_revision: hasCredential ? "jev-hash" : "", revision: "j1", execution_target: "client" });
const account = (admission?: ReturnType<typeof jev>) => ({ profile_id: "alice", services: { ...configured().services, ...(admission ? { admission } : {}) } });
/** What the TV's store (NativeByokStore.reconcile) answers about Jev, by the
 * copy an earlier app version left there: none, one it can no longer read, or
 * one that never reached the account, which it reports as an entry of its own. */
type LeftoverJev = "none" | "unreadable" | "unsynced";
function tv(leftover: LeftoverJev) {
  const bridge = native();
  bridge.reconcile.mockImplementation((raw: string) => {
    const envelope = JSON.parse(raw); const { tts, admission } = envelope.services;
    if (tts) Object.assign(tts, { local_credential: true, account_synced: true });
    if (leftover === "unsynced") envelope.services.admission = { provider: "typesafe", params: { model: "jev-latest" }, has_credential: true, local_credential: true, account_synced: false, enabled: true, credential_revision: "old", revision: "local:old", execution_target: "client", account_revision: admission?.revision ?? null };
    else if (admission) Object.assign(admission, { local_credential: false, account_synced: true, ...(leftover === "unreadable" ? { local_storage_error: true } : {}) });
    return JSON.stringify(envelope);
  });
  return bridge;
}
describe("Jev on the TV: the account's saved key, never a key on the TV", () => {
  it.each<LeftoverJev>(["none", "unreadable", "unsynced"])("is configured by the account alone (Jev copy left on the TV: %s)", async leftover => {
    const bridge = tv(leftover); api.request.mockResolvedValue(account(jev())); await prepareClientServices();
    expect(getService("admission")).toEqual({ ...jev(), key: "" });
    expect(hasServiceCredential(getService("admission"), "admission")).toBe(true);
    expect(getServiceStatus("admission").state).toBe("configured_unverified"); expect(getServiceStatus("admission").detail).not.toContain("录入");
    // The settings pages read the same entry: no TV-only flags, so no request to enter the key on this TV.
    expect((await listClientServices()).services.admission).toEqual(jev());
    expect(JSON.parse(bridge.reconcile.mock.calls[0][0]).services).not.toHaveProperty("admission");
    // Speech still needs, and here has, its key on this TV.
    expect(getService("tts")).toMatchObject({ local_credential: true });
  });
  it.each<LeftoverJev>(["none", "unreadable", "unsynced"])("is not configured when the account has no Jev key (Jev copy left on the TV: %s)", async leftover => {
    tv(leftover); api.request.mockResolvedValue(account()); await prepareClientServices();
    expect(getService("admission")).toBeUndefined(); expect(getServiceStatus("admission")).toMatchObject({ state: "unconfigured" });
    expect(getServiceStatus("admission").detail).not.toContain("电视");
    api.request.mockResolvedValue(account(jev(false))); await prepareClientServices(true);
    expect(hasServiceCredential(getService("admission"), "admission")).toBe(false); expect(getServiceStatus("admission").detail).not.toContain("电视");
  });
  it.each([
    ["answers with an error", () => '{"error":true}'],
    ["answers that it was not removed", () => '{"ok":false}'],
    ["throws", () => { throw new Error("bridge failed"); }],
  ])("still loads every service when removing an old Jev copy %s", async (_case, remove) => {
    const bridge = tv("none"); bridge.removeCredential.mockImplementation(remove);
    api.request.mockResolvedValue(account(jev())); await expect(prepareClientServices()).resolves.toBeUndefined();
    expect(bridge.removeCredential.mock.calls).toEqual([["admission"]]);
    expect(getServiceStatus("admission").state).toBe("configured_unverified"); expect(getServiceStatus("tts").state).toBe("configured_unverified");
    expect(getService("tts")).toMatchObject({ local_credential: true });
    expect(Object.keys((await listClientServices()).services).sort()).toEqual(["admission", "tts"]);
  });
  it("still reports a native store that cannot answer about speech", async () => {
    const bridge = tv("none"); bridge.reconcile.mockReturnValue('{"error":true}'); api.request.mockResolvedValue(account(jev()));
    await expect(prepareClientServices()).rejects.toThrow("本机加密 Key");
  });
  it("saves, changes and removes the key in the account only", async () => {
    const bridge = tv("none"); api.request.mockResolvedValue(account(jev())); await prepareClientServices(); api.request.mockClear();
    expect(await saveClientService("admission", { provider: "typesafe", params: { model: "jev-latest" }, enabled: true, key: "synthetic-own-jev-key" }, "j1")).toEqual(jev());
    expect(api.request.mock.calls[0][0]).toBe("/api/learn/byok/admission"); expect(api.request.mock.calls[0][1].method).toBe("PUT");
    expect(JSON.parse(api.request.mock.calls[0][1].body)).toEqual({ provider: "typesafe", params: { model: "jev-latest" }, enabled: true, key: "synthetic-own-jev-key", expected_revision: "j1" });
    expect((await getServiceForTest("admission", new AbortController().signal, "j1"))?.revision).toBe("j1");
    api.request.mockClear(); await deleteClientService("admission", "j1");
    expect(api.request.mock.calls[0]).toEqual(["/api/learn/byok/admission", { method: "DELETE", body: JSON.stringify({ expected_revision: "j1" }) }]);
    expect(bridge.saveCredential).not.toHaveBeenCalled();
  });
  it("reports the account's own error when saving or removing fails, not a key kept on the TV", async () => {
    tv("none"); api.request.mockResolvedValue(account(jev())); await prepareClientServices();
    api.request.mockImplementation(async (url: string) => { if (url.endsWith("/admission")) throw new Error("offline"); return account(jev()); });
    await expect(saveClientService("admission", { provider: "typesafe", params: {}, enabled: true, key: "synthetic-own-jev-key" }, "j1")).rejects.toThrow(/^offline$/);
    await expect(deleteClientService("admission", "j1")).rejects.toThrow(/^offline$/);
  });
});

describe("durable native logout", () => {
  afterEach(() => vi.restoreAllMocks());

  function fullStorage() {
    const setItem = Storage.prototype.setItem;
    return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === "octos:byok-pending-native-clear") throw new DOMException("Full", "QuotaExceededError");
      setItem.call(this, key, value);
    });
  }

  it("reports loss of both marker stores and keeps blocking a stale key in memory", async () => {
    const { logout } = await import("@/api/auth");
    const bridge = native();
    api.request.mockResolvedValue(configured());
    await prepareClientServices();
    const old = getService("tts");
    bridge.clearCredentials.mockReturnValueOnce('{"ok":false}').mockReturnValueOnce('{"ok":false}');
    bridge.reconcile.mockClear();
    fullStorage();
    const database = vi.spyOn(indexedDB, "open").mockImplementation(() => { throw new Error("unavailable"); });
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await logout();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("无法保存删除请求"));
    database.mockRestore();
    api.token = "renewed";
    await expect(prepareClientServices()).rejects.toThrow();
    expect(hasServiceCredential(old, "tts")).toBe(false);
    expect(bridge.reconcile).not.toHaveBeenCalled();
    await prepareClientServices();
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(3);
  });

  it("retries deletion before same-owner login after a reload with localStorage full", async () => {
    const { logout } = await import("@/api/auth");
    const bridge = native();
    api.request.mockResolvedValue(configured());
    await prepareClientServices();
    expect(hasServiceCredential(getService("tts"), "tts")).toBe(true);
    bridge.clearCredentials.mockReturnValueOnce('{"ok":false}').mockReturnValueOnce('{"ok":false}');
    bridge.bindScope.mockClear();
    bridge.reconcile.mockClear();
    const writes = fullStorage();
    await logout();
    expect(writes).toHaveBeenCalledWith("octos:byok-pending-native-clear", "1");
    expect(localStorage.getItem("octos:byok-pending-native-clear")).toBeNull();
    expect(bridge.clearCredentials).toHaveBeenCalledOnce();

    vi.resetModules();
    const reloaded = await import("./services");
    api.token = "renewed";
    await expect(reloaded.prepareClientServices()).rejects.toThrow();
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(2);
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
    expect(reloaded.getService("tts")).toBeUndefined();

    bridge.clearCredentials.mockImplementationOnce(() => {
      bridge.reconcile.mockImplementation(raw => raw);
      return '{"ok":true}';
    });
    await reloaded.prepareClientServices();
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(3);
    expect(bridge.reconcile).toHaveBeenCalledOnce();
    expect(reloaded.hasServiceCredential(reloaded.getService("tts"), "tts")).toBe(false);
    await reloaded.prepareClientServices(true);
    expect(bridge.clearCredentials).toHaveBeenCalledTimes(3);
    reloaded.resetClientServices();
  });
});
