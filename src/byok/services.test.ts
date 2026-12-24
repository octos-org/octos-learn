import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ token: "alice", profile: "alice", request: vi.fn() }));
vi.mock("@/api/client", () => ({ ApiError: class extends Error {}, getToken: () => api.token, getSelectedProfileId: () => api.profile, request: api.request }));
import { getService, getServiceStatus, hasServiceCredential, listClientServices, prepareClientServices, resetClientServices, serviceRequest, saveClientService, deleteClientService, getServiceForTest } from "./services";
const configured = (hasCredential = true) => ({ profile_id: "alice", services: { tts: { provider: "volcano", enabled: true, has_credential: hasCredential, params: { auth_mode: "api-key", resource_id: "seed-tts-2.0", voice: "voice-one" }, credential_revision: hasCredential ? "a".repeat(64) : "", revision: "r1", execution_target: "client" } } });
beforeEach(() => { delete window.OctosNativeByok; api.token = "alice"; api.profile = "alice"; api.request.mockReset(); resetClientServices(); });
afterEach(() => { delete window.OctosNativeByok; });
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
  it.each([null, [], 1, "invalid", new Date(0)])("rejects malformed services before binding or mutating native storage (%j)", async services => {
    const bridge = native();
    api.request.mockResolvedValue({ profile_id: "alice", services });
    await expect(prepareClientServices()).rejects.toThrow();
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.removeCredential).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
  });
  it.each([
    { params: { key: "unexpected" } }, { params: { region: "eastus" } },
    { provider: "azure", params: { auth_mode: "unexpected" } }, { provider: "azure", params: { key: "unexpected" } },
    { params: [] }, { params: { voice: 1 } }, { provider: "typesafe" }, { key: "unexpected" },
    { revision: " " }, { has_credential: "false" }, { enabled: 1 }, { execution_target: "server" },
    { credential_revision: "bad" }, { has_credential: false, enabled: false, credential_revision: "bad" },
  ])("rejects an invalid speech sibling before any native calls (%j)", async change => {
    const bridge = native();
    const { tts } = configured().services;
    api.request.mockResolvedValue({ profile_id: "alice", services: { tts, asr: { ...tts, ...change } } });
    await expect(prepareClientServices()).rejects.toThrow();
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.removeCredential).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
  });
  it.each([
    null, { provider: "volcano" }, { params: { key: "unexpected" } }, { params: { voice: "unexpected" } },
    { params: { model: 1 } }, { credential_revision: "invalid" }, { has_credential: "true" },
  ])("rejects malformed admission metadata before native mutation (%j)", async change => {
    const bridge = native();
    const admission = change && { ...jev(), ...change };
    api.request.mockResolvedValue({ profile_id: "alice", services: { ...configured().services, admission } });
    await expect(prepareClientServices()).rejects.toThrow();
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.removeCredential).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
  });
  it("rejects out-of-provider parameters on the web without replacing cached metadata", async () => {
    const value = configured();
    api.request.mockResolvedValueOnce(value).mockResolvedValueOnce({
      ...value, services: { admission: { ...jev(), params: { key: "unexpected" } } },
    });
    await prepareClientServices();
    await expect(prepareClientServices(true)).rejects.toThrow();
    expect(getService("tts")?.revision).toBe("r1");
    expect(getService("admission")).toBeUndefined();
  });
  it("validates a PUT envelope before even confirming its pending revision", async () => {
    const bridge = native();
    api.request.mockResolvedValueOnce(configured()).mockResolvedValueOnce({
      profile_id: "alice", services: { ...configured().services, admission: { ...jev(), params: { key: "unexpected" } } },
    });
    await prepareClientServices();
    vi.clearAllMocks();
    await expect(saveClientService("tts", { provider: "volcano", enabled: true, params: {}, key: "replacement" }, "r1")).rejects.toThrow();
    expect(bridge.reconcile).not.toHaveBeenCalled();
    expect(bridge.bindScope).not.toHaveBeenCalled();
    expect(bridge.removeCredential).not.toHaveBeenCalled();
  });
  it("keeps the last good web snapshot if transport recovery also fails", async () => {
    api.request.mockResolvedValueOnce(configured()).mockRejectedValue(new TypeError("offline"));
    await prepareClientServices();
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true }, "r1")).rejects.toThrow("offline");
    expect(api.request).toHaveBeenCalledTimes(3);
    expect(getService("tts")?.revision).toBe("r1");
    await prepareClientServices();
    expect(api.request).toHaveBeenCalledTimes(3);
  });
  it.each(["refresh", "storage"])("never reconciles a delayed PUT over a newer %s result", async source => {
    const bridge = native();
    const latest = configured();
    latest.services.tts.revision = "newer";
    let finish!: (value: typeof latest) => void;
    api.request.mockResolvedValueOnce(configured())
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue(latest);
    await prepareClientServices();
    const save = saveClientService("tts", { provider: "volcano", params: {}, enabled: true }, "r1");
    await vi.waitFor(() => expect(api.request).toHaveBeenCalledTimes(2));
    if (source === "storage") window.dispatchEvent(new StorageEvent("storage", {
      key: "octos:client-services-revision", newValue: JSON.stringify({ profile_id: "alice", capability: "tts" }),
    }));
    await prepareClientServices(true);
    expect(getService("tts")?.revision).toBe("newer");
    const delayed = configured();
    delayed.services.tts.revision = "older";
    finish(delayed);
    expect((await save)?.revision).toBe("newer");
    expect(getService("tts")?.revision).toBe("newer");
    expect(bridge.reconcile.mock.calls.map(([raw]) => JSON.parse(raw).services.tts.revision))
      .toEqual(["r1", "newer", "newer"]);
  });
  it("checks the pinned editor again after preparation and before any TV write", async () => {
    const bridge = native();
    let active = true;
    api.request.mockImplementation(async () => { active = false; return configured(); });
    const check = () => { if (!active) throw new DOMException("Canceled", "AbortError"); };
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "replacement" }, "r1", check))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(bridge.saveCredential).not.toHaveBeenCalled();
    expect(api.request).toHaveBeenCalledOnce();
  });
  it("rechecks identity between the native write and the account PUT", async () => {
    const bridge = native();
    api.request.mockResolvedValue(configured());
    bridge.saveCredential.mockImplementation(() => { api.profile = "bob"; return '{"ok":true}'; });
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "replacement" }, "r1"))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(api.request).toHaveBeenCalledOnce();
  });
  it.each([true, false])("discards the old account's PUT outcome after switching logins (success: %s)", async success => {
    const bridge = native();
    api.request.mockResolvedValueOnce(configured()).mockImplementationOnce(async () => {
      api.token = "other";
      if (!success) throw new Error("offline");
      return configured();
    });
    await expect(saveClientService("tts", { provider: "volcano", params: {}, enabled: true, key: "replacement" }, "r1"))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(bridge.reconcile).toHaveBeenCalledOnce();
    expect(getService("tts")).toBeUndefined();
    expect(api.request).toHaveBeenCalledTimes(2);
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
  it("logout clears native encrypted credentials and cancels all in-flight work", async () => {
    const bridge = native(); api.request.mockResolvedValue(configured()); await prepareClientServices(); const owned = serviceRequest();
    window.dispatchEvent(new Event("crew:token_cleared"));
    expect(owned.signal.aborted).toBe(true); expect(bridge.clearCredentials).toHaveBeenCalledOnce(); expect(getService("tts")).toBeUndefined();
  });
});

const jev = (hasCredential = true) => ({ provider: "typesafe", enabled: hasCredential, has_credential: hasCredential, params: { model: "jev-latest" }, credential_revision: hasCredential ? "b".repeat(64) : "", revision: "j1", execution_target: "client" });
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
