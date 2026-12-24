import { useLocale } from "@/i18n/use-locale";
import { localizedCatalog, tr, translateStatus } from "@/i18n";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";
import {
  Save,
  Loader2,
  Check,
  RotateCcw,
  Cpu,
  Radio,
  Server,
  KeyRound,
  Volume2,
  ExternalLink,
} from "lucide-react";
import {
  formatSettingsError,
  updateMyProfileConfig,
  type Profile,
} from "./settings-api";
import { LLM_PROVIDERS } from "./llm-providers";
import { SERVICE_CAPABILITIES, SERVICE_DEFINITIONS, SPEECH_PROVIDERS, isSpeechProvider, savedProvider, serviceParams, supportsService } from "@/byok/service-config";
import { getService, listClientServices, saveClientService, type Capability, type ServiceMetadata } from "@/byok/services";
import type { ServiceMetadataMap } from "@/byok/use-service-metadata";

// An absent edit keeps the credential. Only the Remove button can stage deletion.
type CredentialEdit = { provider: string } & ({ kind: "replace"; value: string } | { kind: "clear" });
const providerChanged = () => tr("The speech provider changed. Enter a key for the current provider.");

const accountRevisionOf = (service?: ServiceMetadata) =>
  service?.account_synced === false ? service.account_revision ?? null : service?.revision ?? null;

function needsLocalKey(capability: Capability, service?: ServiceMetadata) {
  const tvSpeech = capability !== "admission" && !!window.OctosNativeByok;
  return !!service?.has_credential && (!!service.local_storage_error || service.local_credential === false
    || (tvSpeech && service.local_credential !== true));
}

function currentMetadata(capability: Capability): ServiceMetadata | undefined {
  const service = getService(capability);
  if (!service) return;
  const { key, ...metadata } = service;
  return { ...metadata, has_credential: metadata.has_credential ?? !!key };
}

function serviceHint(capability: Capability, current?: ServiceMetadata) {
  if (!supportsService(capability, current)) return tr("Replace the previous credential with a new Volcano API Key.");
  if (current?.local_storage_error) return tr("The encrypted local key could not be read. Enter it again on this TV; your account key has not been removed.");
  if (needsLocalKey(capability, current)) return tr("Account key saved. Enter it once on this TV to enable direct calls; keys are not downloaded from the server.");
  if (current?.account_synced === false) return tr("Saved on this TV. Account sync failed; enter and save again to retry.");
  if (capability !== "admission" && window.OctosNativeByok && current?.local_credential === true && current.has_credential) return tr("Key encrypted and saved on this TV.");
  return tr("Save a key to connect automatically. Leave the field blank to keep your current key.");
}

interface ApiKeysTabProps {
  profile: Profile;
  onProfileUpdated: (p: Profile) => void;
}

interface KeyField {
  key: string; // env var name stored in config.env_vars
  name: string; // human label
  description: string;
}

interface KeyGroup {
  id: string;
  title: string;
  description: string;
  icon: typeof Cpu;
  fields: KeyField[];
}

// One field per provider that takes a single-line API key. JSON-credential
// providers (e.g. Vertex) stay inline in the LLM tab; keyless providers
// (Ollama, custom) have no env key at all.
const LLM_KEY_FIELDS: KeyField[] = LLM_PROVIDERS.filter(
  (p) => p.envKey && p.credentialKind !== "json",
).map((p) => ({
  key: p.envKey,
  name: p.name,
  description: tr("API key for {{v0}} models", { v0: p.name }),
}));

const GROUPS: KeyGroup[] = localizedCatalog([
  {
    id: "llm_providers",
    title: "LLM Providers",
    description:
      "API keys for model providers. The LLM tab binds the selected model to one of these keys.",
    icon: Cpu,
    fields: LLM_KEY_FIELDS,
  },
  {
    id: "channels",
    title: "Channels",
    description: "Credentials for messaging channels and the email tool.",
    icon: Radio,
    fields: [
      {
        key: "TELEGRAM_BOT_TOKEN",
        name: "Telegram Bot Token",
        description: "Bot token from @BotFather",
      },
      {
        key: "LARK_APP_ID",
        name: "Lark App ID",
        description: "Lark suite app ID",
      },
      {
        key: "LARK_APP_SECRET",
        name: "Lark App Secret",
        description: "Lark suite app secret",
      },
      {
        key: "FEISHU_APP_ID",
        name: "Feishu App ID",
        description: "Feishu channel app ID",
      },
      {
        key: "FEISHU_APP_SECRET",
        name: "Feishu App Secret",
        description: "Feishu channel app secret",
      },
      {
        key: "SMTP_PASSWORD",
        name: "SMTP Password",
        description: "Password for the email tool's SMTP account",
      },
    ],
  },
  {
    id: "infrastructure",
    title: "Infrastructure",
    description: "Tokens for local infrastructure and tunnels.",
    icon: Server,
    fields: [
      {
        key: "NGROK_AUTHTOKEN",
        name: "ngrok Authtoken",
        description: "Authtoken for ngrok tunnels",
      },
    ],
  },
]);

const ALL_FIELDS = GROUPS.flatMap((g) => g.fields);

// Stored values arrive masked from the server (e.g. "sk-a***xyz"); echoing
// them back on save makes the backend keep the real secret.
function profileToValues(profile: Profile): Record<string, string> {
  const env = profile.config.env_vars ?? {};
  const values: Record<string, string> = {};
  for (const field of ALL_FIELDS) values[field.key] = env[field.key] ?? "";
  return values;
}

function KeyFieldRow({
  field,
  value,
  onChange,
  showIdentifier = true,
  disabled = false,
  service,
  tvNeeded = false,
  removing,
  onRemove,
}: {
  field: KeyField;
  value: string;
  onChange: (val: string) => void;
  showIdentifier?: boolean;
  disabled?: boolean;
  service?: ServiceMetadata;
  tvNeeded?: boolean;
  removing?: boolean;
  onRemove?: () => void;
}) {
  useLocale();
  const configured = showIdentifier ? Boolean(value.trim()) : service?.has_credential && !tvNeeded;

  return (
    <div className="rounded-xl bg-surface-container/60 p-4 border border-transparent hover:border-border transition">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h4 className="text-sm font-medium text-text-strong">{field.name}</h4>
          <p className="text-xs text-muted">{field.description}</p>
          {showIdentifier && <p className="mt-0.5 font-mono text-[11px] text-muted/70">{field.key}</p>}
        </div>
        <div className="shrink-0 flex items-center gap-1.5">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              tvNeeded ? "bg-amber-400" : configured ? "bg-green-400" : "bg-muted/30"
            }`}
          />
          <span className={`text-xs font-medium ${tvNeeded ? "text-amber-400" : configured && !showIdentifier ? "text-green-400" : "text-muted"}`}>
            {tvNeeded ? tr("TV key needed") : configured ? tr("Configured") : tr("Not set")}
          </span>
        </div>
      </div>

      <input
        type="password"
        disabled={disabled}
        aria-label={field.key}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={removing ? tr("Will be removed on save") : tvNeeded ? tr("Enter key on this TV")
          : service?.has_credential ? "••••••••" : tr("Enter {{v0}}", { v0: field.name })}
        spellCheck={false}
        autoComplete="off"
        className="w-full rounded-xl bg-surface-dark/50 px-4 py-2.5 text-sm text-text placeholder-muted/50 outline-none border border-transparent focus:border-accent/30 transition font-mono"
      />
      {service?.has_credential && <button type="button" disabled={disabled} onClick={onRemove}
        className="mt-2 text-xs font-medium text-accent underline">
        {removing ? tr("Undo removal") : tr("Remove key")}
      </button>}
    </div>
  );
}

export function ApiKeysTab(props: ApiKeysTabProps) {
  const [version, reset] = useReducer((n: number) => n + 1, 0);
  return <KeyEditor key={`${props.profile.id}:${version}`} {...props} reset={reset} />;
}

function KeyEditor({ profile, onProfileUpdated, reset }: ApiKeysTabProps & { reset: () => void }) {
  useLocale();
  const [values, setValues] = useState<Record<string, string>>(() =>
    profileToValues(profile),
  );
  const [original, setOriginal] = useState<Record<string, string>>(() =>
    profileToValues(profile),
  );
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  const [owner] = useState(() => ({ token: getToken(), selected: getSelectedProfileId(), profileId: profile.id }));
  useLayoutEffect(() => {
    mountedRef.current = true;
    const invalidate = () => { mountedRef.current = false; reset(); };
    const storage = (event: StorageEvent) => {
      if (event.key === null || ["octos_session_token", "octos_auth_token", "selected_profile"].includes(event.key)) invalidate();
    };
    window.addEventListener("octos:identity-changed", invalidate);
    window.addEventListener("crew:token_cleared", invalidate);
    window.addEventListener("storage", storage);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("octos:identity-changed", invalidate);
      window.removeEventListener("crew:token_cleared", invalidate);
      window.removeEventListener("storage", storage);
    };
  }, [reset]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [speechOnly, setSpeechOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check the response owner even when no profile has been selected yet.
  const [metadata, setMetadata] = useState<ServiceMetadataMap>();
  const [loadError, setLoadError] = useState(false);
  const [version, reload] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let canceled = false;
    listClientServices().then(result => {
      if (canceled || !mountedRef.current) return;
      if (result.profile_id !== profile.id) setLoadError(true);
      else setMetadata(result.services);
    }).catch(() => { if (!canceled && mountedRef.current) setLoadError(true); });
    return () => { canceled = true; };
  }, [profile.id, version]);
  useEffect(() => {
    if (window.location.hash === "#speech-services") document.getElementById("speech-services")?.scrollIntoView({ block: "start" });
  }, []);
  const [edits, setEdits] = useState<Partial<Record<Capability, CredentialEdit>>>({});
  const edit = (capability: Capability, change?: CredentialEdit) => {
    setEdits(previous => {
      const next = { ...previous };
      if (change) next[capability] = change;
      else delete next[capability];
      return next;
    });
    setSaved(false);
    setError(null);
  };
  const dirtyServices = SERVICE_CAPABILITIES.filter(capability => {
    const change = edits[capability];
    return change?.kind === "clear" || change?.value.trim();
  });
  const dirtySpeech = dirtyServices.filter(capability => capability !== "admission");
  const envDirty = ALL_FIELDS.some(
    (f) => (values[f.key] ?? "") !== (original[f.key] ?? ""),
  );

  const isDirty = envDirty || dirtyServices.length > 0;
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => { if (mountedRef.current) setSaved(false); }, 2000);
    return () => clearTimeout(timer);
  }, [saved]);

  const handleSave = async (onlySpeech: boolean) => {
    if (savingRef.current || !mountedRef.current) return;
    const token = getToken();
    const selected = getSelectedProfileId();
    const profileId = profile.id;
    const sameIdentity = () => !!token && token === owner.token && token === getToken()
      && selected === owner.selected && selected === getSelectedProfileId()
      && (selected ?? profileId) === profileId && profileId === owner.profileId;
    const checkOwner = (id = profileId) => {
      if (!mountedRef.current || !sameIdentity() || id !== profileId) throw new DOMException("Canceled", "AbortError");
    };
    savingRef.current = true;
    setSpeechOnly(onlySpeech);
    setSaved(false);
    setSaving(true);
    setError(null);

    const remaining = { ...edits };
    const refreshMetadata = (capability: Capability, next?: ServiceMetadata) => {
      const refreshed: ServiceMetadataMap = next ? { [capability]: next } : {};
      for (const other of SERVICE_CAPABILITIES) {
        if (other !== capability && !remaining[other]) refreshed[other] = currentMetadata(other);
      }
      setMetadata(previous => ({ ...previous, ...refreshed }));
    };
    let writing: Capability | undefined;
    try {
      checkOwner();
      // A save refreshes all services. Pin every edit before the first await.
      const batch = (onlySpeech ? dirtySpeech : dirtyServices).map(capability => {
        const current = metadata?.[capability];
        const change = edits[capability]!;
        const key = change.kind === "clear" ? "" : change.value.trim();
        if (key.includes("•")) throw new Error(tr("Enter the actual key without mask characters."));
        return {
          capability, expectedRevision: current?.revision, accountRevision: current?.account_revision,
          draft: { provider: change.provider, enabled: !!key, params: serviceParams(capability, current), key },
        };
      });
      if (!onlySpeech && envDirty) {
        // Merge over the existing env vars so unrelated keys (search engines,
        // TTS tokens, free-form vars) survive. Untouched fields still hold their
        // masked value — the backend restores the real secret for those. A
        // cleared field removes the key.
        const mergedEnv: Record<string, string> = { ...profile.config.env_vars };
        for (const field of ALL_FIELDS) {
          const val = (values[field.key] ?? "").trim();
          if (val) {
            mergedEnv[field.key] = val;
          } else {
            delete mergedEnv[field.key];
          }
        }
        checkOwner();
        const result = await updateMyProfileConfig(profile, { env_vars: mergedEnv }, {}, checkOwner);
        checkOwner(result.id);
        const next = profileToValues(result);
        setValues(next);
        setOriginal(next);
        onProfileUpdated(result);
        checkOwner();
      }
      for (const { capability, draft, expectedRevision, accountRevision } of batch) {
        checkOwner();
        writing = capability;
        const live = getService(capability) ?? metadata?.[capability];
        if (live && live.provider !== draft.provider) throw new Error(providerChanged());
        // Unsynced local keys use the live account revision inside saveClientService.
        if (live?.account_synced === false && live.account_revision !== accountRevision) {
          throw new Error(tr("The account key changed. Check the current key before saving again."));
        }
        const next = await saveClientService(capability, draft, expectedRevision);
        checkOwner();
        if (!next) throw new Error(tr("Reload {{v0}} before saving again.", { v0: SERVICE_DEFINITIONS[capability].title }));
        delete remaining[capability];
        refreshMetadata(capability, next);
        edit(capability);
        writing = undefined;
        if (next.provider !== draft.provider) throw new Error(providerChanged());
        if (next.account_synced === false || next.has_credential !== draft.enabled || needsLocalKey(capability, next)) {
          throw new Error(tr("The account key changed. Check the current key before saving again."));
        }
      }
      setSaved(true);
    } catch (err) {
      if (!mountedRef.current) return;
      if (!sameIdentity()) return reset();
      // A failed account write can still have changed the TV's local copy.
      if (writing) {
        const current = currentMetadata(writing);
        const baseline = metadata?.[writing];
        const change = remaining[writing];
        const staleRemoval = change?.kind === "clear" && (current?.revision !== baseline?.revision
          || current?.account_revision !== baseline?.account_revision);
        const discard = current && (current.provider !== change?.provider || staleRemoval);
        if (discard) edit(writing);
        // A local-only write may change the TV revision. Keep the account revision pinned for retries.
        const canRefresh = discard || accountRevisionOf(current) === accountRevisionOf(baseline);
        refreshMetadata(writing, canRefresh ? current : undefined);
      }
      setError(formatSettingsError(err, tr("Failed to save API keys.")));
    } finally {
      savingRef.current = false;
      if (mountedRef.current && sameIdentity()) setSaving(false);
    }
  };

  const handleReset = () => {
    const next = profileToValues(profile);
    setValues(next);
    setOriginal(next);
    setEdits({});
    // Discarding the drafts releases their pinned revisions, including after a TV-only save.
    if (metadata) {
      const refreshed: ServiceMetadataMap = {};
      for (const capability of SERVICE_CAPABILITIES) refreshed[capability] = currentMetadata(capability);
      setMetadata(refreshed);
    }
    setError(null);
    setSaved(false);
  };

  return (
    <div className="space-y-6">
      {GROUPS.map((group) => {
        const Icon = group.icon;
        return (
          <div key={group.id} className="space-y-6"><div className="glass-section rounded-lg p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                <Icon size={20} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-text-strong">
                  {group.title}
                </h3>
                <p className="text-xs text-muted">{group.description}</p>
              </div>
            </div>

            <div className="space-y-3">
              {group.fields.map((field) => (
                <KeyFieldRow
                  key={field.key}
                  field={field}
                  value={values[field.key] ?? ""}
                  disabled={saving}
                  onChange={(val) => { setValues((v) => ({ ...v, [field.key]: val })); setSaved(false); setError(null); }}
                />
              ))}
            </div>
          </div>
          {group.id === "llm_providers" && <section id="speech-services" aria-label={tr("Speech & Learning")} className="glass-section rounded-lg p-6">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Volume2 size={20} /></div>
              <div><h3 className="text-sm font-semibold text-text-strong">{tr("Speech & Learning")}</h3><p className="text-xs text-muted">{tr("Your provider keys for Voice. Configure resources and enable services in the Voice tab.")}</p></div>
            </div>
            {!metadata && !loadError ? <p role="status" className="flex items-center gap-2 text-sm text-muted"><Loader2 size={14} className="animate-spin" /> {tr("Loading service keys…")}</p>
              : loadError ? <div role="alert" className="text-sm text-red-400">{tr("Could not load service configuration. Reload to try again.")} <button onClick={() => { setLoadError(false); reload(); }} className="text-accent underline">{tr("Reload services")}</button></div>
              : <div className="space-y-3">{SERVICE_CAPABILITIES.map(capability => {
                const definition = SERVICE_DEFINITIONS[capability];
                const current = metadata?.[capability];
                const change = edits[capability];
                const provider = savedProvider(capability, current);
                const speech = capability !== "admission" && isSpeechProvider(provider) ? SPEECH_PROVIDERS[provider] : undefined;
                return <div key={capability}>
                  <KeyFieldRow field={{ key: provider === "azure" ? tr("Azure Speech key") : definition.keyLabel, name: capability === "admission" ? definition.providerName : `${speech?.name ?? definition.providerName} · ${capability === "tts" ? "TTS" : "ASR"}`, description: definition.description }}
                    value={change?.kind === "replace" ? change.value : ""} disabled={saving} showIdentifier={false} service={current} tvNeeded={needsLocalKey(capability, current)}
                    removing={change?.kind === "clear"}
                    onRemove={() => edit(capability, change?.kind === "clear" ? undefined : { provider, kind: "clear" })}
                    onChange={value => edit(capability, value ? { provider, kind: "replace", value } : undefined)} />
                  {provider === "azure" && <p className="mt-2 px-1 text-xs leading-5 text-muted">{tr("Use Key 1 or Key 2 of your Azure AI Speech resource, and the region it was created in. Azure works on the web; the TV app supports Volcano only for now.")} {tr("Choose the provider in the Voice tab.")}</p>}
                  {provider === "volcano" && <p className="mt-2 px-1 text-xs leading-5 text-muted">{tr("Use an API Key from the Doubao Speech console. An Ark / LLM API Key or a legacy Access Token cannot be used here. The same Speech Key can be entered for TTS and ASR if both services are enabled in its project.")}</p>}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted">
                    <span>{serviceHint(capability, current)}</span>
                    <a className="inline-flex items-center gap-1 text-accent hover:underline" href={speech?.consoleUrl ?? definition.consoleUrl} target="_blank" rel="noreferrer">{tr("Get API Key") + " "}<ExternalLink size={11} /></a>
                  </div>
                  {capability === "asr" && <div className="my-4 flex items-center gap-3">
                    <button type="button" onClick={() => void handleSave(true)} disabled={saving || !dirtySpeech.length}
                      className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-30 transition">
                      {saving && speechOnly ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                      {tr("Save speech keys")}
                    </button>
                    {speechOnly && saved && <span role="status" className="text-sm text-green-400">{tr("Saved")}</span>}
                    {speechOnly && error && <span role="alert" className="text-sm text-red-400">{translateStatus(error)}</span>}
                  </div>}
                </div>;
              })}</div>}
          </section>}
          </div>
        );
      })}

      <div className="flex items-start gap-2 rounded-xl bg-surface-dark/50 px-4 py-3">
        <KeyRound size={14} className="mt-0.5 shrink-0 text-muted" />
        <p className="text-xs text-muted">
          {tr("Keys are stored per profile. To disconnect a speech or learning service, select Remove key and save.")}</p>
      </div>

      {/* Save actions */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => void handleSave(false)}
          disabled={saving || !isDirty || (dirtyServices.length > 0 && !metadata)}
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-30 transition"
        >
          {saving && !speechOnly ? (
            <Loader2 size={14} className="animate-spin" />
          ) : saved && !speechOnly ? (
            <Check size={14} />
          ) : (
            <Save size={14} />
          )}
          {saved && !speechOnly ? tr("Saved") : tr("Save Changes")}
        </button>
        {isDirty && (
          <button
            onClick={handleReset}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm text-muted hover:text-text-strong hover:border-accent/30 transition"
          >
            <RotateCcw size={14} />
            {tr("Reset")}</button>
        )}
        {!speechOnly && error && (
          <span role="alert" className="text-xs text-red-400">{translateStatus(error)}</span>
        )}
      </div>
    </div>
  );
}
