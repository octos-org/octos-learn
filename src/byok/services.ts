import { localizedCatalog, tr } from "@/i18n";
import { ApiError, getSelectedProfileId, getToken, request } from "@/api/client";

export type Capability = "asr" | "tts" | "admission";
export type ServiceState = "unconfigured" | "configured_unverified" | "checking" | "ready"
  | "invalid_credentials" | "resource_not_enabled" | "quota_exhausted" | "rate_limited"
  | "network_error" | "environment_unsupported";
export interface ServiceMetadata {
  provider: string;
  enabled: boolean;
  params: Record<string, string>;
  revision: string;
  has_credential: boolean;
  execution_target: "client";
  credential_revision?: string;
  local_credential?: boolean;
  local_storage_error?: boolean;
  account_synced?: boolean;
  account_revision?: string | null;
}
type ServiceSnapshot = ServiceMetadata & { key: string };
export interface ClientService extends Omit<ServiceMetadata, "has_credential"> { key: string; has_credential?: boolean }
export interface ServiceDraft { provider: string; enabled: boolean; params: Record<string, string>; key?: string }
interface Envelope<T> { profile_id: string; services: Partial<Record<Capability, T>> }
export interface CapabilityStatus { state: ServiceState; detail: string }
let scope = "";
let generation = 0;
let loaded = false;
let lessonConfigured: boolean | undefined;
let snapshots: Partial<Record<Capability, ServiceSnapshot>> = {};
let states: Partial<Record<Capability, CapabilityStatus>> = {};
let pending: Promise<void> | undefined;
let envelope: Envelope<ServiceMetadata> = { profile_id: "", services: {} };
// A pending TV draft can temporarily mask a different account credential.
let accountSnapshot: Envelope<ServiceMetadata> | undefined;
const PREFIX = "/api/learn/byok";

/** The TV app's native bridge, for the services the TV calls itself: speech,
 * with a key encrypted on that TV. Jev is never one of them. Suppliers can
 * refuse a TV's network by region, so every client asks Jev through the server
 * relay with the key saved in the account. */
export function nativeByok(capability: Capability): Window["OctosNativeByok"] {
  return capability === "admission" ? undefined : window.OctosNativeByok;
}
export function hasServiceCredential(value: ClientService | undefined, capability: Capability): boolean {
  return !!value && (!!value.key?.trim() || (!!value.has_credential && (!nativeByok(capability) || value.local_credential === true)));
}
function nativeResult(raw: string | undefined): void {
  if (!raw || !JSON.parse(raw).ok) throw new Error(tr("无法安全保存本机 Key。请更新 APK 或检查设备存储；不会回退到明文存储。"));
}
/** Best effort: delete the Jev copy an earlier app version may have kept on this
 * TV. Nothing reads it any more, so a failure is ignored, never blocks the
 * account's services, and is tried again at the next preparation. */
function removeStaleJevCopy(bridge: NonNullable<Window["OctosNativeByok"]>): void {
  try { bridge.removeCredential?.("admission"); } catch { /* see above */ }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
// Binding can clear the previous scope. Validate even entries handled by the relay.
const parameterNames = {
  volcano: ["auth_mode", "resource_id", "voice"],
  azure: ["region", "voice"],
  typesafe: ["model"],
};
function validMetadata(capability: string, value: unknown): boolean {
  if (!isRecord(value) || "key" in value) return false;
  const provider = value.provider;
  if (provider !== "volcano" && provider !== "azure" && provider !== "typesafe") return false;
  return (provider === "typesafe" ? capability === "admission" : capability === "tts" || capability === "asr")
    && typeof value.enabled === "boolean" && typeof value.has_credential === "boolean"
    && value.execution_target === "client" && typeof value.revision === "string" && !!value.revision.trim()
    && typeof value.credential_revision === "string"
    && (value.has_credential ? /^[0-9a-f]{64}$/.test(value.credential_revision) : value.credential_revision === "")
    && isRecord(value.params) && Object.entries(value.params).every(([name, param]) =>
      parameterNames[provider].includes(name) && typeof param === "string");
}
function validateEnvelope(result: Envelope<ServiceMetadata>) {
  const records = result?.services;
  const selected = getSelectedProfileId();
  if (!isRecord(records) || typeof result.profile_id !== "string" || !result.profile_id.trim()
    || (selected && selected !== result.profile_id)
    || Object.entries(records).some(([name, value]) => !validMetadata(name, value))) {
    throw new Error(tr("Could not load service configuration. Reload to try again."));
  }
}
function reconcile(result: Envelope<ServiceMetadata>, confirmOnly?: Capability): Envelope<ServiceMetadata> {
  const bridge = window.OctosNativeByok;
  if (!bridge) return result;
  if (!confirmOnly) {
    nativeResult(bridge.bindScope?.(location.origin, result.profile_id));
    removeStaleJevCopy(bridge);
  }
  // The TV keeps speech keys only: the native store is asked about speech, and
  // Jev's entry is always the account's.
  const { admission, ...speech } = result.services;
  const payload = { profile_id: result.profile_id, services: speech, confirm_only: confirmOnly };
  const local = JSON.parse(bridge.reconcile?.(JSON.stringify(payload)) ?? "null") as Envelope<ServiceMetadata> | null;
  if (!local?.services || local.profile_id !== result.profile_id) throw new Error(tr("无法读取本机加密 Key，请在这台设备重新录入。"));
  const services = { ...local.services, admission };
  if (!admission) delete services.admission;
  return { ...local, services };
}
const listeners = new Set<() => void>();
const requests = new Map<AbortController, Capability | undefined>();
const identity = () => `${getToken() ?? ""}\0${getSelectedProfileId() ?? ""}`;
const names: Record<Capability, string> = localizedCatalog({ asr: "语音输入", tts: "旁白", admission: "Jev 输入预判" });
function emit() { listeners.forEach(fn => fn()); }
export function resetClientServices(): void {
  generation++;
  scope = identity();
  loaded = false;
  accountSnapshot = undefined;
  lessonConfigured = undefined;
  snapshots = {};
  envelope = { profile_id: "", services: {} };
  states = {};
  pending = undefined;
  requests.forEach((_capability, controller) => controller.abort());
  requests.clear();
  window.dispatchEvent(new Event("octos:client-services-reset"));
  // Clear legacy shared credentials, including encrypted Android preferences.
  try { window.OctosNativeTts?.configure?.(JSON.stringify({ version: 1, enabled: false })); } catch { /* old bridge */ }
  try { window.OctosNativeTts?.stop?.(); } catch { /* old bridge */ }
  emit();
}
function invalidateCapability(capability: Capability): void {
  generation++;
  pending = undefined;
  loaded = false;
  accountSnapshot = undefined;
  delete snapshots[capability];
  delete states[capability];
  requests.forEach((owner, controller) => { if (owner === capability) controller.abort(); });
  window.dispatchEvent(new CustomEvent("octos:client-service-changed", { detail: capability }));
  emit();
}
function ensureIdentity() { if (scope !== identity()) resetClientServices(); }
export function subscribeServices(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
export function setServiceStatus(capability: Capability, state: ServiceState, detail: string): void {
  ensureIdentity(); states = { ...states, [capability]: { state, detail } }; emit();
}
export function getService(capability: Capability): ServiceSnapshot | undefined {
  ensureIdentity(); return snapshots[capability];
}
export function getServiceStatus(capability: Capability): CapabilityStatus {
  ensureIdentity();
  return states[capability] ?? { state: "unconfigured", detail: tr("{{v0}}尚未配置，请在设置中保存本人服务 Key。", { v0: names[capability] }) };
}
export function setLessonConfigured(value: boolean): void { ensureIdentity(); lessonConfigured = value; emit(); }
export function getLessonConfigured(): boolean | undefined { ensureIdentity(); return lessonConfigured; }
export function clientServicesLoaded(): boolean { ensureIdentity(); return loaded; }
export function cachedServiceMetadata(profileId: string) {
  ensureIdentity();
  return loaded && envelope.profile_id === profileId ? envelope.services : undefined;
}
/** The preparation in flight, if any. A per-request caller may wait on it; it never starts one. */
export function pendingClientServices(): Promise<void> | undefined { ensureIdentity(); return pending; }
function applyMetadata(result: Envelope<ServiceMetadata>) {
  const previous = snapshots;
  envelope = reconcile(result);
  accountSnapshot = result;
  generation++;
  snapshots = Object.fromEntries(Object.entries(envelope.services).map(([capability, value]) => [capability, { ...value, key: "" }]));
  loaded = true;
  for (const capability of ["asr", "tts", "admission"] as const) {
    const value = snapshots[capability];
    const old = states[capability];
    if (!value || !hasServiceCredential(value, capability)) {
      states[capability] = { state: "unconfigured", detail: value?.local_storage_error ? tr("本机加密 Key 无法读取；请在 API Keys 重新录入，账号保存的 Key 不受影响。") : value?.has_credential && nativeByok(capability) ? tr("账号已保存 Key；请在这台电视的 API Keys 中录入一次，之后在本机直接调用。") : tr("{{v0}}尚未配置，请在设置中保存本人服务 Key。", { v0: names[capability] }) };
    }
    else {
      // Key presence is the activation intent, including previously saved/off records.
      snapshots[capability] = { ...value, enabled: true };
      if (!old || previous[capability]?.revision !== value.revision) states[capability] = { state: "configured_unverified", detail: tr("账号已配置，此设备尚未验证。") };
    }
  }
  emit();
}
/** Login / settings lifecycle only. Never call from a per-utterance provider adapter. */
export function prepareClientServices(force = false): Promise<void> {
  ensureIdentity();
  if (!force && loaded) return Promise.resolve();
  if (pending) return pending;
  const owner = scope;
  const version = generation;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const task = request<Envelope<ServiceMetadata>>(`${PREFIX}/prepare`, { method: "POST", signal: controller.signal })
    .then(result => {
      if (owner !== identity() || version !== generation) return;
      validateEnvelope(result);
      applyMetadata(result);
    }).finally(() => { clearTimeout(timeout); if (pending === task) pending = undefined; });
  pending = task;
  return task;
}
/** Explicit settings tests can use saved credentials without persisting test parameters. */
export async function getServiceForTest(capability: Capability, signal: AbortSignal, expectedRevision?: string): Promise<ClientService | undefined> {
  const owner = identity();
  const cached = getService(capability);
  if (signal.aborted) throw new DOMException("Canceled", "AbortError");
  if (cached && (!expectedRevision || cached.revision === expectedRevision)) return cached;
  await prepareClientServices(true);
  if (signal.aborted || owner !== identity()) throw new DOMException("Canceled", "AbortError");
  return getService(capability);
}
export async function listClientServices(): Promise<Envelope<ServiceMetadata>> {
  await prepareClientServices(true);
  return envelope;
}
// A read started before the write may still be in flight. Supersede that read
// without discarding the last good snapshot if the new request fails.
function refreshAfterWrite() {
  generation++;
  pending = undefined;
  return prepareClientServices(true);
}
export async function saveClientService(capability: Capability, draft: ServiceDraft, revision?: string,
  checkIdentity?: (profileId?: string) => void): Promise<ServiceMetadata | undefined> {
  const owner = identity();
  const check = (profileId?: string) => {
    if (!getToken() || owner !== identity()) throw new DOMException("Canceled", "AbortError");
    checkIdentity?.(profileId);
  };
  check();
  const bridge = nativeByok(capability);
  if (bridge) {
    await prepareClientServices();
    check(envelope.profile_id);
    if (draft.key !== undefined) nativeResult(bridge.saveCredential?.(capability, JSON.stringify(draft)));
  }
  const saved = getService(capability);
  const expected = saved?.account_synced === false ? saved.account_revision ?? null : revision ?? null;
  check();
  const version = generation;
  let result: Envelope<ServiceMetadata>;
  try {
    result = await request<Envelope<ServiceMetadata>>(`${PREFIX}/${capability}`, {
      method: "PUT", body: JSON.stringify({ ...draft, expected_revision: expected }),
    });
  } catch (error) {
    check();
    const localKey = bridge ? draft.key : undefined;
    // A lost response can hide a committed write. Recover its revision for retry.
    if (localKey !== undefined || !(error instanceof ApiError) || (!bridge && [502, 503, 504].includes(error.status))) {
      if (localKey !== undefined && version === generation) invalidateCapability(capability);
      check();
      await refreshAfterWrite().catch(() => undefined);
      check();
    }
    if (localKey !== undefined) {
      throw new Error(localKey.trim() ? tr("Key 已保存在本机，但账号保存失败。请重试保存以同步到账号。") : tr("本机 Key 已移除，但账号保存失败。请重试清除账号 Key。"), { cause: error });
    }
    throw error;
  }
  check(result?.profile_id);
  if (result) validateEnvelope(result);
  try {
    // A successful PUT proves this credential was committed, even if another
    // read already saw its replacement. Never publish the confirmation as a snapshot.
    if (result && bridge && draft.key?.trim()) {
      try { reconcile(result, capability); }
      catch (error) {
        check();
        await refreshAfterWrite().catch(() => undefined);
        throw error;
      }
    }
    check();
    if (!result || generation !== version) {
      // A successful conditional write had to follow the expected revision.
      // If an intervening read saw a third revision behind this same pending
      // key, honor it immediately, even if the next read goes offline.
      const current = envelope.services[capability];
      if (bridge && result && accountSnapshot?.profile_id === result.profile_id && current?.account_synced === false
        && current.credential_revision === result.services[capability]?.credential_revision
        && (accountSnapshot.services[capability]?.revision ?? null) !== expected) {
        applyMetadata(accountSnapshot);
        check();
        await refreshAfterWrite().catch(() => undefined);
      } else {
        await refreshAfterWrite();
      }
    } else {
      invalidateCapability(capability);
      check();
      applyMetadata(result);
    }
    check(envelope.profile_id);
    return envelope.services[capability];
  } finally {
    if (owner === identity()) announceChange(capability);
  }
}
export async function deleteClientService(capability: Capability, revision: string): Promise<void> {
  const owner = identity();
  const bridge = nativeByok(capability);
  if (bridge) nativeResult(bridge.removeCredential?.(capability));
  const saved = getService(capability);
  const expected = saved?.account_synced === false ? saved.account_revision ?? null : revision;
  try {
    await request(`${PREFIX}/${capability}`, { method: "DELETE", body: JSON.stringify({ expected_revision: expected }) });
  } catch (error) {
    if (bridge && owner === identity()) {
      invalidateCapability(capability); await prepareClientServices().catch(() => undefined);
      throw new Error(tr("本机 Key 已移除，但账号删除失败。请重试删除账号 Key。"), { cause: error });
    }
    throw error;
  }
  if (owner !== identity()) return;
  invalidateCapability(capability);
  await prepareClientServices();
  announceChange(capability);
}
function announceChange(capability: Capability) {
  try { localStorage.setItem("octos:client-services-revision", JSON.stringify({ capability, profile_id: getSelectedProfileId(), revision: Date.now() })); } catch { /* no secrets */ }
}
/** Abort all provider work when identity/configuration changes. */
export function serviceRequest(signal?: AbortSignal, capability?: Capability): { signal: AbortSignal; dispose: () => void } {
  ensureIdentity();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  requests.set(controller, capability);
  return { signal: controller.signal, dispose: () => { requests.delete(controller); signal?.removeEventListener("abort", abort); } };
}
if (typeof window !== "undefined") {
  window.addEventListener("crew:token_cleared", () => {
    resetClientServices();
    try { nativeResult(window.OctosNativeByok?.clearCredentials?.()); } catch { /* surface on next preparation; never use a previous identity */ }
  });
  window.addEventListener("octos:identity-changed", resetClientServices);
  window.addEventListener("storage", event => {
    if (event.key === "octos:client-services-revision") {
      try {
        const value = JSON.parse(event.newValue ?? "null") as { capability?: Capability; profile_id?: string } | null;
        if (value?.profile_id !== getSelectedProfileId() || !value?.capability || !["asr", "tts", "admission"].includes(value.capability)) return;
        invalidateCapability(value.capability);
        if (getToken()) void prepareClientServices().catch(() => undefined);
      } catch { /* malformed non-secret notification */ }
    } else if (["octos_session_token", "octos_auth_token", "selected_profile"].includes(event.key ?? "")) {
      resetClientServices();
      if (getToken()) void prepareClientServices().catch(() => undefined);
    }
  });
}
