import { useLocale } from "@/i18n/use-locale";
import { tr, translateStatus } from "@/i18n";
import { useEffect, useMemo, useState } from "react";
import {
  Cpu,
  Save,
  Loader2,
  Check,
  RotateCcw,
  Plug,
  Settings2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Shuffle,
  Info,
} from "lucide-react";
import { request } from "@/api/client";
import { isUnrunnableFamily } from "@/learning/setup-state";
import {
  fetchProviderModels,
  formatSettingsError,
  updateMyProfileConfig,
  profileModelSaveMessage,
  type Profile,
  type LlmPrimary,
} from "./settings-api";
import {
  buildCredentialEnvPatch,
  findProvider,
  isLessonCapable,
  isLessonModelTested,
  providersForDeployment,
  showsBaseUrl,
  usesJsonCredential,
  type LlmProvider,
} from "./llm-providers";

/* ─── Props ─── */

interface LlmTabProps {
  profile: Profile;
  onProfileUpdated: (p: Profile) => void;
}

/* ─── Form State ─── */

interface FallbackEntry {
  family_id: string;
  model_id: string;
}

interface ModelOption {
  id: string;
  name: string;
}

interface LlmFormState {
  family_id: string;
  model_id: string;
  custom_family_id: string;
  custom_model_id: string;
  base_url: string;
  /** Inline JSON credential (Vertex SA JSON). Blank = keep what's stored. */
  sa_json: string;
  system_prompt: string;
  max_output_tokens: string;
  max_history: string;
  max_iterations: string;
  max_concurrent_sessions: string;
  browser_timeout_secs: string;
  fallbacks: FallbackEntry[];
  adaptive_routing_enabled: boolean;
}

type TestStatus = "idle" | "testing" | "connected" | "failed";

const AVAILABLE_LLM_PROVIDERS = providersForDeployment(
  import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true",
);

/* ─── Helpers ─── */

function resolveProviderFromProfile(familyId: string): LlmProvider | undefined {
  return AVAILABLE_LLM_PROVIDERS.find((p) => p.id === familyId);
}

function profileToForm(profile: Profile): LlmFormState {
  const familyId = profile.config.llm.primary.family_id ?? "";
  const knownProvider = resolveProviderFromProfile(familyId);
  const primaryRoute = profile.config.llm.primary.route;

  const rawRouting = profile.config.adaptive_routing;
  const adaptiveEnabled =
    rawRouting != null &&
    typeof rawRouting === "object" &&
    (rawRouting as Record<string, unknown>).enabled === true;

  return {
    family_id: knownProvider ? familyId : familyId ? "__custom_family__" : "",
    model_id: knownProvider ? (profile.config.llm.primary.model_id ?? "") : "",
    custom_family_id: knownProvider ? "" : familyId,
    custom_model_id: knownProvider ? "" : (profile.config.llm.primary.model_id ?? ""),
    base_url: primaryRoute?.base_url ?? knownProvider?.defaultBaseUrl ?? "",
    // Never prefill the secret; blank means "keep what's stored".
    sa_json: "",
    system_prompt: profile.config.gateway.system_prompt ?? "",
    max_output_tokens:
      profile.config.gateway.max_output_tokens != null
        ? String(profile.config.gateway.max_output_tokens)
        : "",
    max_history:
      profile.config.gateway.max_history != null
        ? String(profile.config.gateway.max_history)
        : "",
    max_iterations:
      profile.config.gateway.max_iterations != null
        ? String(profile.config.gateway.max_iterations)
        : "",
    max_concurrent_sessions:
      profile.config.gateway.max_concurrent_sessions != null
        ? String(profile.config.gateway.max_concurrent_sessions)
        : "",
    browser_timeout_secs:
      profile.config.gateway.browser_timeout_secs != null
        ? String(profile.config.gateway.browser_timeout_secs)
        : "",
    fallbacks: Array.isArray(profile.config.llm.fallbacks)
      ? profile.config.llm.fallbacks.map((f: LlmPrimary) => ({
          family_id: f.family_id ?? "",
          model_id: f.model_id ?? "",
        }))
      : [],
    adaptive_routing_enabled: adaptiveEnabled,
  };
}

function optionalInt(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = parseInt(trimmed, 10);
  return Number.isNaN(n) ? null : n;
}

function modelNameFromId(id: string): string {
  return id
    .split(/[-_:/]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function mergeModelOptions(
  staticModels: ModelOption[],
  fetchedIds: string[],
  configuredModelId: string,
): ModelOption[] {
  const options: ModelOption[] = [];
  const seen = new Set<string>();
  const add = (model: ModelOption) => {
    if (!model.id || seen.has(model.id)) return;
    seen.add(model.id);
    options.push(model);
  };

  for (const model of staticModels) add(model);
  for (const id of fetchedIds) add({ id, name: modelNameFromId(id) || id });
  if (
    configuredModelId &&
    configuredModelId !== "__custom__" &&
    !seen.has(configuredModelId)
  ) {
    add({ id: configuredModelId, name: `${configuredModelId} (configured)` });
  }
  return options;
}

/* ─── Shared UI atoms ─── */

const inputClass =
  "w-full rounded-xl bg-surface-container px-4 py-3 text-sm text-text placeholder-muted/50 outline-none border border-transparent focus:border-accent/30 transition";
const selectClass =
  "w-full rounded-xl bg-surface-container px-4 py-3 text-sm text-text outline-none border border-transparent focus:border-accent/30 transition appearance-none cursor-pointer";
const labelClass = "mb-1.5 block text-xs font-medium text-muted";

/* ─── Component ─── */

export function LlmTab({ profile, onProfileUpdated }: LlmTabProps) {
  useLocale();
  const [form, setFormState] = useState<LlmFormState>(() => profileToForm(profile));
  const [original, setOriginal] = useState<LlmFormState>(() =>
    profileToForm(profile),
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<TestStatus>("idle");
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [providerModelIds, setProviderModelIds] = useState<Record<string, string[]>>({});
  const [modelCatalogLoading, setModelCatalogLoading] = useState(false);
  const [modelCatalogError, setModelCatalogError] = useState<string | null>(null);

  // User edits invalidate the saved status; API/catalog hydration does not.
  const setForm: typeof setFormState = (value) => {
    setSaveMessage("");
    setSaved(false);
    setFormState(value);
  };
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  const isDirty = JSON.stringify(form) !== JSON.stringify(original);
  const isCustom = form.family_id === "__custom_family__";
  const selectedProvider = isCustom ? undefined : findProvider(form.family_id);
  const needsBaseUrl = selectedProvider
    ? showsBaseUrl(selectedProvider)
    : isCustom;
  const isJsonCredential = usesJsonCredential(selectedProvider);
  // The key name a custom provider runs with: an already-`custom` profile's own (a custom Ark route's ARK_API_KEY),
  // else Octos's default for `custom`, CUSTOM_API_KEY. Another family's saved key name (a listed provider's, or a legacy
  // Mistral profile's MISTRAL_API_KEY) is not carried over, so an old key is not sent to the new endpoint.
  const savedPrimary = profile.config.llm.primary;
  const savedCustomKeyEnv = isCustom && savedPrimary.family_id === "custom"
    ? savedPrimary.route?.api_key_env?.trim() || ""
    : "";
  // env_vars values come back masked; a non-empty entry means it's already set.
  const credentialAlreadyConfigured = Boolean(
    selectedProvider?.envKey &&
      profile.config.env_vars?.[selectedProvider.envKey],
  );
  const providerModels = useMemo(
    () =>
      mergeModelOptions(
        selectedProvider?.models ?? [],
        selectedProvider ? (providerModelIds[selectedProvider.id] ?? []) : [],
        form.model_id,
      ),
    [form.model_id, providerModelIds, selectedProvider],
  );

  /* ── Derived effective IDs (what we send to API) ── */
  const effectiveFamilyId = isCustom
    ? form.custom_family_id
    : form.family_id;
  const effectiveModelId = isCustom
    ? form.custom_model_id
    : form.model_id === "__custom__" ||
        (selectedProvider && providerModels.length === 0)
      ? form.custom_model_id
      : form.model_id;

  // Octos runs a family it does not register only under the name custom (see isUnrunnableFamily).
  const unrunnableName = isUnrunnableFamily(effectiveFamilyId);
  const lessonCapable = isLessonCapable(effectiveFamilyId, import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true") && !unrunnableName;

  useEffect(() => {
    if (!selectedProvider) {
      setModelCatalogLoading(false);
      setModelCatalogError(null);
      return;
    }

    const controller = new AbortController();
    const provider = selectedProvider;
    const baseUrl = showsBaseUrl(provider)
      ? form.base_url.trim()
      : provider.defaultBaseUrl;

    setModelCatalogLoading(true);
    setModelCatalogError(null);
    void fetchProviderModels(
      {
        provider: provider.id,
        model: form.model_id || provider.models[0]?.id || "",
        api_key_env: provider.envKey || undefined,
        api_key: provider.envKey ? undefined : "not-required",
        base_url: baseUrl || undefined,
        profile_id: profile.id,
      },
      { signal: controller.signal },
    )
      .then((ids) => {
        setProviderModelIds((prev) => ({ ...prev, [provider.id]: ids }));
        if (ids.length > 0) {
          setFormState((current) =>
            current.family_id === provider.id && !current.model_id
              ? { ...current, model_id: ids[0] }
              : current,
          );
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setModelCatalogError(tr("Live model catalog unavailable; using saved/static options."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setModelCatalogLoading(false);
      });

    return () => controller.abort();
  }, [
    form.base_url,
    form.model_id,
    profile.id,
    selectedProvider,
  ]);

  /* ── Provider change ── */
  const handleProviderChange = (newFamilyId: string) => {
    const provider = findProvider(newFamilyId);
    setForm((f) => ({
      ...f,
      family_id: newFamilyId,
      model_id: provider?.models[0]?.id ?? "",
      custom_family_id: "",
      custom_model_id: "",
      base_url: provider?.defaultBaseUrl ?? "",
    }));
    setTestStatus("idle");
  };

  /* ── Test Connection ── */
  const handleTestConnection = async () => {
    if (!effectiveFamilyId) return;
    if (!effectiveModelId.trim()) {
      setTestStatus("failed");
      setTestMessage(tr("Select or enter a model ID before testing."));
      return;
    }
    setTestStatus("testing");
    setTestMessage(null);
    try {
      // A custom provider tests with the key it runs with.
      const envKey = selectedProvider?.envKey || savedCustomKeyEnv
        || (isCustom && effectiveFamilyId === "custom" ? "CUSTOM_API_KEY" : "");
      const baseUrl = needsBaseUrl
        ? form.base_url.trim()
        : selectedProvider?.defaultBaseUrl;
      // For a JSON-credential provider, test the freshly-pasted JSON directly
      // (it isn't saved yet). Blank → omit so the backend resolves the saved
      // keychain value. Non-JSON providers test the saved api_key_env.
      const jsonCred = isJsonCredential ? form.sa_json.trim() : "";
      const apiKey = jsonCred || (envKey ? undefined : "not-required");
      const resp = await request<{ ok: boolean; message?: string; error?: string }>("/api/my/test-provider", {
        method: "POST",
        body: JSON.stringify({
          provider: effectiveFamilyId,
          model: effectiveModelId,
          api_key_env: envKey || undefined,
          api_key: apiKey,
          base_url: baseUrl || undefined,
          profile_id: profile.id,
        }),
      });
      if (resp.ok) {
        setTestStatus("connected");
        setTestMessage(resp.message || tr("Connected"));
      } else {
        setTestStatus("failed");
        setTestMessage(resp.error || resp.message || tr("Connection failed"));
      }
    } catch (err) {
      setTestStatus("failed");
      setTestMessage(
        formatSettingsError(err, tr("Connection test endpoint unavailable")),
      );
    }
    setTimeout(() => {
      setTestStatus("idle");
      setTestMessage(null);
    }, 4000);
  };

  /* ── Save ── */
  const handleSave = async () => {
    setSaving(true);
    setError(null);

    const fallbacksPayload: LlmPrimary[] = form.fallbacks
      .filter((f) => f.family_id.trim())
      .map((f) => ({ family_id: f.family_id.trim(), model_id: f.model_id.trim() }));
    const primaryRoute = {
      api_key_env: selectedProvider?.envKey || savedCustomKeyEnv || null,
      base_url: needsBaseUrl ? form.base_url.trim() || null : null,
    };

    // For JSON-credential providers (Vertex), overlay the pasted SA JSON onto
    // env_vars; the backend relocates it into the keychain. Blank = no change.
    const envPatch = buildCredentialEnvPatch(
      selectedProvider,
      profile.config.env_vars ?? {},
      form.sa_json,
    );

    try {
      const result = await updateMyProfileConfig(profile, {
        ...(envPatch ? { env_vars: envPatch } : {}),
        llm: {
          primary: {
            family_id: effectiveFamilyId,
            model_id: effectiveModelId,
            route: primaryRoute.api_key_env || primaryRoute.base_url ? primaryRoute : null,
          },
          fallbacks: fallbacksPayload,
        },
        gateway: {
          ...profile.config.gateway,
          system_prompt: form.system_prompt.trim() || null,
          max_output_tokens: optionalInt(form.max_output_tokens),
          max_history: optionalInt(form.max_history),
          max_iterations: optionalInt(form.max_iterations),
          max_concurrent_sessions: optionalInt(form.max_concurrent_sessions),
          browser_timeout_secs: optionalInt(form.browser_timeout_secs),
        },
        adaptive_routing: { enabled: form.adaptive_routing_enabled },
      });
      onProfileUpdated(result);
      const newForm = profileToForm(result);
      setFormState(newForm);
      setOriginal(newForm);
      setSaveMessage(profileModelSaveMessage(result));
      setSaved(true);
    } catch (err) {
      setError(formatSettingsError(err, tr("Failed to update LLM config.")));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setForm({ ...original });
    setTestStatus("idle");
  };

  return (
    <div className="space-y-6">
      {/* ── Model Selection ── */}
      <div className="glass-section rounded-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Cpu size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-strong">
              {tr("LLM Configuration")}</h3>
            <p className="text-xs text-muted">
              {tr("Select a provider and model for this profile")}</p>
          </div>
        </div>

        <div className="space-y-5">
          {/* Provider Family */}
          <div>
            <label className={labelClass}>{tr("Provider")}</label>
            <select
              value={form.family_id}
              onChange={(e) => handleProviderChange(e.target.value)}
              className={selectClass}
            >
              <option value="">{tr("Select a provider...")}</option>
              {AVAILABLE_LLM_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div role="status" className="text-xs text-muted">
            <p>{lessonCapable ? tr("可用于课程生成") : tr("暂不支持课程生成")}</p>
            {unrunnableName ? (
              <p>{tr("自定义服务商的 ID 须为 custom 才能使用，并在“个人资料 → 环境变量”中添加 CUSTOM_API_KEY。")}</p>
            ) : effectiveFamilyId && !lessonCapable && (
              <p>{tr("当前模型平台暂不支持生成课程，请选择其他模型平台。原设置会保留，直到你保存新的选择。")}</p>
            )}
            {["google", "gemini"].includes(effectiveFamilyId) && effectiveModelId !== "gemini-3.6-flash" && (
              <p>{tr("课程已针对 Gemini 3.6 Flash 调优，推荐选择该模型")}</p>
            )}
            {!["google", "gemini"].includes(effectiveFamilyId) && effectiveModelId
              && lessonCapable
              && !isLessonModelTested(effectiveFamilyId, effectiveModelId) && (
              <p>{tr("该模型尚未经过课程测试，课程可能生成失败或质量较差")}</p>
            )}
          </div>

          {/* Custom provider ID (only when Custom selected) */}
          {isCustom && (
            <div>
              <label className={labelClass}>{tr("Custom Provider ID")}</label>
              <input
                type="text"
                value={form.custom_family_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, custom_family_id: e.target.value }))
                }
                placeholder={tr("e.g. my-provider")}
                className={inputClass}
              />
            </div>
          )}

          {/* Model selector (when provider has models) */}
          {!isCustom && providerModels.length > 0 && (
            <div>
              <label className={labelClass}>{tr("Model")}</label>
              <select
                value={form.model_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, model_id: e.target.value }))
                }
                className={selectClass}
              >
                {providerModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
                <option value="__custom__">{tr("Custom model...")}</option>
              </select>
              {(modelCatalogLoading || modelCatalogError) && (
                <p className="mt-2 text-xs text-muted">
                  {modelCatalogLoading ? tr("Loading live model catalog...") : modelCatalogError}
                </p>
              )}
            </div>
          )}

          {/* Custom model input (custom provider, empty model list, or "Custom model..." chosen) */}
          {(isCustom ||
            (selectedProvider && providerModels.length === 0) ||
            form.model_id === "__custom__") && (
            <div>
              <label className={labelClass}>
                {isCustom || providerModels.length === 0
                  ? tr("Model ID")
                  : tr("Custom Model ID")}
              </label>
              <input
                type="text"
                value={form.custom_model_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, custom_model_id: e.target.value }))
                }
                placeholder={tr("e.g. my-model-v2")}
                className={inputClass}
              />
            </div>
          )}

          {/* Inline JSON credential (e.g. Vertex service-account JSON) */}
          {isJsonCredential && (
            <div>
              <label className={labelClass}>{tr("Service Account JSON")}</label>
              <textarea
                value={form.sa_json}
                onChange={(e) =>
                  setForm((f) => ({ ...f, sa_json: e.target.value }))
                }
                placeholder={
                  credentialAlreadyConfigured
                    ? tr("Stored in keychain — paste new JSON to replace")
                    : tr("Paste the full service-account JSON…")
                }
                rows={6}
                spellCheck={false}
                className="w-full resize-y rounded-xl bg-surface-container px-4 py-3 font-mono text-xs text-text placeholder-muted/50 outline-none border border-transparent focus:border-accent/30 transition"
              />
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                {credentialAlreadyConfigured ? (
                  <>
                    <CheckCircle2 size={13} className="text-green-400" />
                    {tr("Configured (stored in macOS Keychain). Leave blank to keep.")}</>
                ) : (
                  <>
                    <AlertCircle size={13} className="text-amber-400" />
                    {tr("The private key is stored in the macOS Keychain, never in plaintext config. macOS only.")}</>
                )}
              </p>
            </div>
          )}

          {/* Env key hint (single-line API-key providers) */}
          {!isJsonCredential && selectedProvider?.envKey && (
            <div className="flex items-start gap-2 rounded-xl bg-surface-dark/50 px-4 py-3">
              {credentialAlreadyConfigured ? (
                <>
                  <CheckCircle2
                    size={14}
                    className="mt-0.5 shrink-0 text-green-400"
                  />
                  <span className="text-xs text-muted">
                    <code className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-[11px] text-text">
                      {selectedProvider.envKey}
                    </code>{" "}
                    {tr("is configured in API Keys.")}
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle
                    size={14}
                    className="mt-0.5 shrink-0 text-amber-400"
                  />
                  <span className="text-xs text-muted">
                    {tr("Requires")}{" "}
                    <code className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-[11px] text-text">
                      {selectedProvider.envKey}
                    </code>{" "}
                    {tr("in Environment Variables (see the API Keys tab)")}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Base URL (ollama / vllm / custom) */}
          {needsBaseUrl && (
            <div>
              <label className={labelClass}>{tr("Base URL")}</label>
              <input
                type="text"
                aria-label={tr("Base URL")}
                value={form.base_url}
                onChange={(e) =>
                  setForm((f) => ({ ...f, base_url: e.target.value }))
                }
                placeholder={
                  selectedProvider?.defaultBaseUrl ?? "https://api.example.com"
                }
                className={inputClass}
              />
              {selectedProvider?.id === "moonshot" && (
                <p className="mt-2 text-xs text-muted">
                  {tr("China API keys use https://api.moonshot.cn/v1. Global API keys use https://api.moonshot.ai/v1.")}</p>
              )}
            </div>
          )}

          {/* Test Connection */}
          {form.family_id && (
            <div className="flex items-center gap-3">
              <button
                onClick={handleTestConnection}
                disabled={testStatus === "testing" || !effectiveFamilyId}
                className="flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted hover:text-text-strong hover:border-accent/30 disabled:opacity-30 transition"
              >
                {testStatus === "testing" ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Plug size={14} />
                )}
                {testStatus === "testing" ? tr("Testing...") : tr("Test Connection")}
              </button>
              {testStatus === "connected" && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-green-400">
                  <CheckCircle2 size={14} />
                  {testMessage || tr("Connected")}
                </span>
              )}
              {testStatus === "failed" && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-red-400">
                  <XCircle size={14} />
                  {testMessage || tr("Connection failed")}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Fallback Models ── */}
      <div className="glass-section rounded-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Shuffle size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-strong">
              {tr("Fallback Models")}</h3>
            <p className="text-xs text-muted">
              {tr("Ordered list of fallback providers tried if the primary fails")}</p>
          </div>
        </div>

        <div className="space-y-3">
          {form.fallbacks.length === 0 && (
            <p className="text-xs text-muted py-2">
              {tr("No fallbacks configured. Add one below.")}</p>
          )}

          {form.fallbacks.map((entry, idx) => {
            const fbProvider = findProvider(entry.family_id);
            const fbModels = fbProvider
              ? mergeModelOptions(
                  fbProvider.models,
                  providerModelIds[fbProvider.id] ?? [],
                  entry.model_id,
                )
              : [];
            return (
              <div
                key={idx}
                className="flex items-start gap-2 rounded-xl bg-surface-container p-3"
              >
                {/* Order badge */}
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-dark text-xs font-semibold text-muted mt-0.5">
                  {idx + 1}
                </span>

                {/* Provider + Model selects */}
                <div className="flex flex-1 flex-col gap-2 sm:flex-row">
                  <select
                    value={entry.family_id}
                    onChange={(e) => {
                      const newFamilyId = e.target.value;
                      const newProvider = findProvider(newFamilyId);
                      setForm((f) => {
                        const updated = [...f.fallbacks];
                        updated[idx] = {
                          family_id: newFamilyId,
                          model_id: newProvider?.models[0]?.id ?? "",
                        };
                        return { ...f, fallbacks: updated };
                      });
                    }}
                    className={selectClass}
                  >
                    <option value="">{tr("Select provider...")}</option>
                    {AVAILABLE_LLM_PROVIDERS.filter(
                      (p) => p.id !== "__custom_family__",
                    ).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  {fbModels.length > 0 ? (
                    <select
                      value={entry.model_id}
                      onChange={(e) =>
                        setForm((f) => {
                          const updated = [...f.fallbacks];
                          updated[idx] = {
                            ...updated[idx],
                            model_id: e.target.value,
                          };
                          return { ...f, fallbacks: updated };
                        })
                      }
                      className={selectClass}
                    >
                      {fbModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={entry.model_id}
                      onChange={(e) =>
                        setForm((f) => {
                          const updated = [...f.fallbacks];
                          updated[idx] = {
                            ...updated[idx],
                            model_id: e.target.value,
                          };
                          return { ...f, fallbacks: updated };
                        })
                      }
                      placeholder={tr("Model ID...")}
                      className={inputClass}
                    />
                  )}
                </div>

                {/* Reorder + remove buttons */}
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    onClick={() =>
                      setForm((f) => {
                        if (idx === 0) return f;
                        const updated = [...f.fallbacks];
                        [updated[idx - 1], updated[idx]] = [
                          updated[idx],
                          updated[idx - 1],
                        ];
                        return { ...f, fallbacks: updated };
                      })
                    }
                    disabled={idx === 0}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-border text-muted hover:text-text-strong hover:border-accent/30 disabled:opacity-20 transition"
                    title={tr("Move up")}
                  >
                    <ChevronUp size={13} />
                  </button>
                  <button
                    onClick={() =>
                      setForm((f) => {
                        if (idx === f.fallbacks.length - 1) return f;
                        const updated = [...f.fallbacks];
                        [updated[idx], updated[idx + 1]] = [
                          updated[idx + 1],
                          updated[idx],
                        ];
                        return { ...f, fallbacks: updated };
                      })
                    }
                    disabled={idx === form.fallbacks.length - 1}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-border text-muted hover:text-text-strong hover:border-accent/30 disabled:opacity-20 transition"
                    title={tr("Move down")}
                  >
                    <ChevronDown size={13} />
                  </button>
                </div>

                <button
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      fallbacks: f.fallbacks.filter((_, i) => i !== idx),
                    }))
                  }
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border text-muted hover:text-red-400 hover:border-red-400/30 transition mt-0.5"
                  title={tr("Remove fallback")}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}

          <button
            onClick={() =>
              setForm((f) => ({
                ...f,
                fallbacks: [
                  ...f.fallbacks,
                  { family_id: "", model_id: "" },
                ],
              }))
            }
            className="flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-2.5 text-sm text-muted hover:text-text-strong hover:border-accent/30 transition w-full justify-center"
          >
            <Plus size={14} />
            {tr("Add Fallback")}</button>
        </div>
      </div>

      {/* ── Adaptive Routing ── */}
      <div className="glass-section rounded-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Settings2 size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-strong">
              {tr("Adaptive Routing")}</h3>
            <p className="text-xs text-muted">
              {tr("Automatically route between primary and fallbacks based on latency and error rates")}</p>
          </div>
        </div>

        <div className="space-y-4">
          {/* Toggle row */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-text">{tr("Enable adaptive routing")}</span>
            <button
              role="switch"
              aria-checked={form.adaptive_routing_enabled}
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  adaptive_routing_enabled: !f.adaptive_routing_enabled,
                }))
              }
              className={[
                "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none",
                form.adaptive_routing_enabled ? "bg-accent" : "bg-surface-dark",
              ].join(" ")}
            >
              <span
                className={[
                  "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform",
                  form.adaptive_routing_enabled
                    ? "translate-x-5"
                    : "translate-x-0",
                ].join(" ")}
              />
            </button>
          </div>

          {/* Info panel (shown when enabled) */}
          {form.adaptive_routing_enabled && (
            <div className="flex items-start gap-3 rounded-xl bg-accent/5 border border-accent/20 px-4 py-3">
              <Info size={14} className="mt-0.5 shrink-0 text-accent" />
              <div className="space-y-1">
                <p className="text-xs font-medium text-text-strong">
                  {tr("How adaptive routing works")}</p>
                <ul className="list-disc list-inside space-y-0.5 text-xs text-muted">
                  <li>{tr("Tracks p50/p95 latency per model over a rolling window")}</li>
                  <li>{tr("Automatically shifts traffic away from slow or erroring models")}</li>
                  <li>{tr("Primary model is preferred when healthy; fallbacks are tried in order")}</li>
                  <li>{tr("No manual intervention needed — weights adjust in real time")}</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Prompt & Output ── */}
      <div className="glass-section rounded-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Settings2 size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-strong">
              {tr("Prompt & Output")}</h3>
            <p className="text-xs text-muted">
              {tr("System prompt and output token limit")}</p>
          </div>
        </div>

        <div className="space-y-5">
          {/* System prompt */}
          <div>
            <label className={labelClass}>{tr("System Prompt")}</label>
            <textarea
              value={form.system_prompt}
              onChange={(e) =>
                setForm((f) => ({ ...f, system_prompt: e.target.value }))
              }
              placeholder={tr("Optional system prompt override...")}
              rows={4}
              className="w-full resize-y rounded-xl bg-surface-container px-4 py-3 text-sm text-text placeholder-muted/50 outline-none border border-transparent focus:border-accent/30 transition"
            />
          </div>

          {/* Max Output Tokens */}
          <div>
            <label className={labelClass}>{tr("Max Output Tokens")}</label>
            <input
              type="number"
              min={256}
              max={128000}
              step={256}
              value={form.max_output_tokens}
              onChange={(e) =>
                setForm((f) => ({ ...f, max_output_tokens: e.target.value }))
              }
              placeholder={tr("Leave empty for default")}
              className={inputClass}
            />
          </div>
        </div>
      </div>

      {/* ── Gateway Advanced ── */}
      <div className="glass-section rounded-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Settings2 size={20} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text-strong">
              {tr("Gateway Parameters")}</h3>
            <p className="text-xs text-muted">
              {tr("Advanced session and iteration limits")}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {/* Max History */}
          <div>
            <label className={labelClass}>{tr("Max History")}</label>
            <input
              type="number"
              min={1}
              max={200}
              value={form.max_history}
              onChange={(e) =>
                setForm((f) => ({ ...f, max_history: e.target.value }))
              }
              placeholder={tr("Default")}
              className={inputClass}
            />
          </div>

          {/* Max Iterations */}
          <div>
            <label className={labelClass}>{tr("Max Iterations")}</label>
            <input
              type="number"
              min={1}
              max={100}
              value={form.max_iterations}
              onChange={(e) =>
                setForm((f) => ({ ...f, max_iterations: e.target.value }))
              }
              placeholder={tr("Default")}
              className={inputClass}
            />
          </div>

          {/* Max Concurrent Sessions */}
          <div>
            <label className={labelClass}>{tr("Max Concurrent Sessions")}</label>
            <input
              type="number"
              min={1}
              max={50}
              value={form.max_concurrent_sessions}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  max_concurrent_sessions: e.target.value,
                }))
              }
              placeholder={tr("Default")}
              className={inputClass}
            />
          </div>

          {/* Browser Timeout */}
          <div>
            <label className={labelClass}>{tr("Browser Timeout (seconds)")}</label>
            <input
              type="number"
              min={5}
              max={600}
              value={form.browser_timeout_secs}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  browser_timeout_secs: e.target.value,
                }))
              }
              placeholder={tr("Default")}
              className={inputClass}
            />
          </div>
        </div>
      </div>

      {/* ── Actions ── */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleSave}
          disabled={saving || !isDirty}
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-30 transition"
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : saved ? (
            <Check size={14} />
          ) : (
            <Save size={14} />
          )}
          {saved ? tr("Saved") : tr("Save Changes")}
        </button>
        {saveMessage && <span role="status" className="text-sm text-muted">{saveMessage}</span>}
        {isDirty && (
          <button
            onClick={handleReset}
            className="flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm text-muted hover:text-text-strong hover:border-accent/30 transition"
          >
            <RotateCcw size={14} />
            {tr("Reset")}</button>
        )}
        {error && (
          <span role="alert" className="text-xs text-red-400">{translateStatus(error)}</span>
        )}
      </div>
    </div>
  );
}
