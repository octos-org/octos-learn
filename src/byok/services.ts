import { indexedNativeClear, nativeClearKey } from "./native-clear-marker";
import { localizedCatalog, tr } from "@/i18n";
import { getSelectedProfileId, getToken, request } from "@/api/client";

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
export interface ClientService extends Omit<ServiceMetadata, "has_credential"> { key: string; has_credential?: boolean }
export interface ServiceDraft { provider: string; enabled: boolean; params: Record<string, string>; key?: string }
interface Envelope<T> { profile_id: string; services: Partial<Record<Capability, T>> }
export interface CapabilityStatus { state: ServiceState; detail: string }
let scope = "";
let generation = 0;
let loadState: "idle" | "loading" | "ready" | "error" = "idle";
const retryDelays = [1000, 3000, 10000, 30000];
let retryCount = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

function resetPreparation() {
  clearTimeout(retryTimer);
  retryCount = 0;
  loadState = "idle";
}

function retryPreparation() {
  if (loadState === "error" && getToken() && identity() === scope) {
    void prepareClientServices().catch(() => undefined);
  }
}
let lessonConfigured: boolean | undefined;
let snapshots: Partial<Record<Capability, ClientService>> = {};
let states: Partial<Record<Capability, CapabilityStatus>> = {};
let pending: Promise<void> | undefined;
let envelope: Envelope<ServiceMetadata> = { profile_id: "", services: {} };
const PREFIX = "/api/learn/byok";

/** The TV app's native bridge, for the services the TV calls itself: speech,
 * with a key encrypted on that TV. Jev is never one of them. Suppliers can
 * refuse a TV's network by region, so every client asks Jev through the server
 * relay with the key saved in the account. */
export function nativeByok(capability: Capability): Window["OctosNativeByok"] {
  return capability === "admission" ? undefined : window.OctosNativeByok;
}
export function hasServiceCredential(value: ClientService | undefined, capability: Capability): boolean {
  if (nativeByok(capability) && needsNativeClear()) return false;
  return !!value && (!!value.key?.trim() || (!!value.has_credential && (!nativeByok(capability) || value.local_credential === true)));
}
function nativeResult(raw: string | undefined): void {
  if (!raw || JSON.parse(raw)?.ok !== true) throw new Error(tr("无法安全保存本机 Key。请更新 APK 或检查设备存储；不会回退到明文存储。"));
}
let logoutCleanup: Promise<void> | undefined;
let pendingNativeClear = false;
function needsNativeClear() {
  try { return pendingNativeClear || localStorage.getItem(nativeClearKey) === "1"; }
  catch { return true; }
}
async function removeNativeClearMarkers() {
  await indexedNativeClear("remove");
  localStorage.removeItem(nativeClearKey);
  pendingNativeClear = false;
}

async function clearNativeOnLogout(bridge: NonNullable<Window["OctosNativeByok"]>) {
  pendingNativeClear = true;
  let fallback: Promise<boolean> | undefined;
  try { localStorage.setItem(nativeClearKey, "1"); }
  catch { fallback = indexedNativeClear("set"); }
  try { nativeResult(bridge.clearCredentials?.()); }
  catch {
    // The next login must delete the old copy even for the same owner.
    try { await fallback; }
    catch { window.alert(tr("未能删除本机 Key，也无法保存删除请求。请清理设备存储后重试，暂勿关闭页面。")); }
    return;
  }
  // Deletion already succeeded. If cleanup fails, keep the guard for a retry.
  await fallback?.catch(() => undefined);
  await removeNativeClearMarkers().catch(() => undefined);
}
/** Best effort: delete the Jev copy an earlier app version may have kept on this
 * TV. Nothing reads it any more, so a failure is ignored, never blocks the
 * account's services, and is tried again at the next preparation. */
function removeStaleJevCopy(bridge: NonNullable<Window["OctosNativeByok"]>): void {
  try { bridge.removeCredential?.("admission"); } catch { /* see above */ }
}
function reconcile(result: Envelope<ServiceMetadata>): Envelope<ServiceMetadata> {
  const bridge = window.OctosNativeByok;
  if (!bridge) return result;
  nativeResult(bridge.bindScope?.(location.origin, result.profile_id));
  removeStaleJevCopy(bridge);
  // The TV keeps speech keys only: the native store is asked about speech, and
  // Jev's entry is always the account's.
  const { admission, ...speech } = result.services;
  const local = JSON.parse(bridge.reconcile?.(JSON.stringify({ ...result, services: speech })) ?? "null") as Envelope<ServiceMetadata> | null;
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
  resetPreparation();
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
  resetPreparation();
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
export function getService(capability: Capability): ClientService | undefined {
  ensureIdentity(); return snapshots[capability];
}
export function getServiceStatus(capability: Capability): CapabilityStatus {
  ensureIdentity();
  if (getToken() && loadState === "loading") return { state: "checking", detail: tr("正在检查…") };
  if (getToken() && loadState === "error") {
    return { state: "network_error", detail: tr("暂时无法读取服务配置，请检查网络。") };
  }
  return states[capability] ?? { state: "unconfigured", detail: tr("{{v0}}尚未配置，请在设置中保存本人服务 Key。", { v0: names[capability] }) };
}
export function setLessonConfigured(value: boolean): void { ensureIdentity(); lessonConfigured = value; emit(); }
export function getLessonConfigured(): boolean | undefined { ensureIdentity(); return lessonConfigured; }
export function clientServicesLoaded(): boolean { ensureIdentity(); return loadState === "ready"; }
/** The preparation in flight, if any. A per-request caller may wait on it; it never starts one. */
export function pendingClientServices(): Promise<void> | undefined { ensureIdentity(); return pending; }
/** Login / settings lifecycle only. Never call from a per-utterance provider adapter. */
export function prepareClientServices(force = false): Promise<void> {
  ensureIdentity();
  if (loadState === "ready" && window.OctosNativeByok && needsNativeClear()) resetClientServices();
  if (!force && loadState === "ready") return Promise.resolve();
  if (pending) return pending;
  clearTimeout(retryTimer);
  loadState = "loading";
  const owner = scope;
  const version = generation;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const task = request<Envelope<ServiceMetadata>>(`${PREFIX}/prepare`, { method: "POST", signal: controller.signal })
    .then(async result => {
      const stale = () => owner !== identity() || version !== generation;
      if (stale()) return;
      const selected = getSelectedProfileId();
      if (selected && result.profile_id !== selected) throw new DOMException("Profile changed", "AbortError");
      const bridge = window.OctosNativeByok;
      if (bridge) {
        await logoutCleanup;
        const marked = await indexedNativeClear("read");
        if (stale()) return;
        if (needsNativeClear() || marked) {
          pendingNativeClear = true;
          nativeResult(bridge.clearCredentials?.());
          await removeNativeClearMarkers();
          if (stale()) return;
        }
      }
      const previous = snapshots;
      envelope = reconcile(result);
      snapshots = Object.fromEntries(Object.entries(envelope.services).map(([capability, value]) => [capability, { ...value, key: "" }]));
      loadState = "ready";
      retryCount = 0;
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
    }).catch(error => {
      if (version === generation && owner === identity()) {
        loadState = "error";
        if (getToken() && retryCount < retryDelays.length) {
          retryTimer = setTimeout(retryPreparation, retryDelays[retryCount++]);
        }
        emit();
      }
      throw error;
    }).finally(() => { clearTimeout(timeout); if (pending === task) pending = undefined; });
  pending = task;
  emit();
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
  ensureIdentity();
  const owner = scope;
  const version = generation;
  await prepareClientServices(true);
  if (owner !== identity() || version !== generation) throw new DOMException("Canceled", "AbortError");
  return envelope;
}
export async function saveClientService(capability: Capability, draft: ServiceDraft, revision?: string): Promise<ServiceMetadata | undefined> {
  const owner = identity();
  const bridge = nativeByok(capability);
  if (bridge) {
    await prepareClientServices();
    if (owner !== identity()) throw new DOMException("Canceled", "AbortError");
    if (draft.key !== undefined) nativeResult(bridge.saveCredential?.(capability, JSON.stringify(draft)));
  }
  const saved = getService(capability);
  const expected = saved?.account_synced === false ? saved.account_revision ?? null : revision ?? null;
  let result: Envelope<ServiceMetadata>;
  try {
    result = await request<Envelope<ServiceMetadata>>(`${PREFIX}/${capability}`, {
      method: "PUT", body: JSON.stringify({ ...draft, expected_revision: expected }),
    });
  } catch (error) {
    if (bridge && draft.key !== undefined && owner === identity()) {
      invalidateCapability(capability);
      await prepareClientServices().catch(() => undefined);
      throw new Error(draft.key.trim() ? tr("Key 已保存在本机，但账号保存失败。请重试保存以同步到账号。") : tr("本机 Key 已移除，但账号保存失败。请重试清除账号 Key。"), { cause: error });
    }
    throw error;
  }
  if (owner !== identity()) return;
  invalidateCapability(capability);
  await prepareClientServices();
  announceChange(capability);
  return envelope.services[capability] ?? result.services[capability];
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
  window.addEventListener("online", retryPreparation);
  window.addEventListener("focus", retryPreparation);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retryPreparation();
  });
  // Reauthentication keeps the encrypted copy. bindScope clears it on an owner change.
  window.addEventListener("crew:token_cleared", resetClientServices);
  window.addEventListener("crew:explicit_logout", event => {
    resetClientServices();
    const bridge = window.OctosNativeByok;
    if (bridge) {
      logoutCleanup = clearNativeOnLogout(bridge);
      if (event instanceof CustomEvent) event.detail?.waitUntil?.(logoutCleanup);
    }
  });
  window.addEventListener("octos:identity-changed", resetClientServices);
  window.addEventListener("storage", event => {
    if (event.key === nativeClearKey && event.newValue === "1") {
      resetClientServices();
    } else if (event.key === "octos:client-services-revision") {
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
