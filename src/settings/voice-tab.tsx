import { useLocale } from "@/i18n/use-locale";
import { tr, translateStatus } from "@/i18n";
import { useEffect, useState } from "react";
import { AlertCircle, Brain, Check, CheckCircle2, Info, KeyRound, Loader2, Mic, RotateCcw, Save, Volume2 } from "lucide-react";
import { SERVICE_CAPABILITIES, SERVICE_DEFINITIONS, SPEECH_PROVIDERS, providersFor, savedProvider, serviceParams, supportsService } from "@/byok/service-config";
import { AZURE_REGION } from "@/byok/providers";
import { getService, saveClientService, type Capability, type ServiceMetadata } from "@/byok/services";
import { useServiceMetadata, type ServiceMetadataMap } from "@/byok/use-service-metadata";
import { formatSettingsError, type Profile } from "./settings-api";
import { VolcanoVoiceSelect } from "./volcano-voice-select";
import { AzureVoiceSelect } from "./azure-voice-select";
import { VoiceServiceTest } from "./voice-service-test";

/** `key` is only used when switching to another provider, which needs that provider's key. */
interface ServiceForm { provider: string; params: Record<string, string>; key?: string }
type VoiceForm = Record<Capability, ServiceForm>;
const icons = { tts: Volume2, asr: Mic, admission: Brain };
const inputClass = "w-full rounded-xl bg-surface-container px-4 py-3 text-sm text-text placeholder-muted/50 outline-none border border-transparent focus:border-accent/30 disabled:opacity-50 transition";
const labelClass = "mb-2 block text-xs font-medium text-muted";
function serviceForm(capability: Capability, saved?: ServiceMetadata): ServiceForm {
  return { provider: savedProvider(capability, saved), params: serviceParams(capability, saved) };
}
function initialForm(metadata: ServiceMetadataMap): VoiceForm {
  return Object.fromEntries(SERVICE_CAPABILITIES.map(capability => [capability, serviceForm(capability, metadata[capability])])) as VoiceForm;
}
function providerName(capability: Capability, provider: string): string {
  return capability !== "admission" && (provider === "volcano" || provider === "azure") ? SPEECH_PROVIDERS[provider].name : SERVICE_DEFINITIONS[capability].providerName;
}
export function VoiceTab({ profile }: { profile: Profile; onProfileUpdated: (profile: Profile) => void }) {
  useLocale();
  const services = useServiceMetadata();
  if (services.loading) return <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted"><Loader2 size={16} className="animate-spin" />{tr("Loading voice configuration…")}</p>;
  if (services.error) return <div role="alert" className="glass-section rounded-lg p-6 text-sm text-red-400">{services.error}<button className="ml-2 text-accent underline" onClick={services.reload}>{tr("Reload configuration")}</button></div>;
  return <VoiceEditor key={profile.id} initialMetadata={services.metadata} />;
}
function VoiceEditor({ initialMetadata }: { initialMetadata: ServiceMetadataMap }) {
  useLocale();
  const [metadata, setMetadata] = useState(initialMetadata);
  const [form, setForm] = useState(() => initialForm(initialMetadata));
  const [original, setOriginal] = useState(() => initialForm(initialMetadata));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const dirty = SERVICE_CAPABILITIES.filter(capability => JSON.stringify(form[capability]) !== JSON.stringify(original[capability]));
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(timer);
  }, [saved]);
  function update(capability: Capability, patch: Partial<ServiceForm>) {
    setForm(previous => ({ ...previous, [capability]: { ...previous[capability], ...patch } }));
    setSaved(false); setError("");
  }
  async function save(capabilities: readonly Capability[] = dirty) {
    setSaving(true); setSaved(false); setError("");
    let savingCapability: Capability | undefined;
    try {
      // Validate all pending edits before persisting any of them.
      for (const capability of capabilities) {
        const current = metadata[capability];
        const draft = form[capability];
        const switching = draft.provider !== savedProvider(capability, current);
        if (switching && !draft.key?.trim()) throw new Error(tr("Enter the {{v0}} key to switch providers.", { v0: providerName(capability, draft.provider) }));
        if (!switching && !supportsService(capability, current)) throw new Error(tr("Replace the {{v0}} credential in API Keys first.", { v0: SERVICE_DEFINITIONS[capability].title }));
        const configured = current?.has_credential || !!draft.key?.trim();
        if (configured && draft.provider === "volcano" && !draft.params.resource_id?.trim()) throw new Error(tr("Enter a resource ID for your speech service."));
        if (configured && draft.provider === "azure" && !AZURE_REGION.test(draft.params.region?.trim() ?? "")) throw new Error(tr("Enter your Azure Speech region, for example eastus."));
        if (configured && capability === "tts" && !draft.params.voice?.trim()) throw new Error(tr("Choose a voice for narration."));
      }
      for (const capability of capabilities) {
        const params = Object.fromEntries(Object.entries(form[capability].params).map(([name, value]) => [name, value.trim()]));
        const key = form[capability].key?.trim();
        savingCapability = capability;
        const next = await saveClientService(capability, { provider: form[capability].provider, enabled: !!metadata[capability]?.has_credential || !!key, params, ...(key ? { key } : {}) }, metadata[capability]?.revision);
        if (!next) throw new Error(tr("Configuration changed. Reload the page before saving again."));
        const nextForm = serviceForm(capability, next);
        setMetadata(previous => ({ ...previous, [capability]: next }));
        setOriginal(previous => ({ ...previous, [capability]: nextForm }));
        setForm(previous => ({ ...previous, [capability]: nextForm }));
      }
      setSaved(true);
    } catch (error) {
      const capability = savingCapability;
      if (capability) {
        const recovered = getService(capability);
        if (recovered && recovered.revision !== metadata[capability]?.revision) {
          setMetadata(previous => ({ ...previous, [capability]: recovered }));
          // Keep the failed draft retryable, even if the server stored identical parameters.
          if (recovered.provider !== form[capability].provider) {
            const next = serviceForm(capability, recovered);
            setOriginal(previous => ({ ...previous, [capability]: next }));
            setForm(previous => ({ ...previous, [capability]: next }));
          }
        }
      }
      setError(formatSettingsError(error, tr("Failed to save voice configuration. Your remaining edits are kept.")));
    }
    finally { setSaving(false); }
  }
  const reset = () => { const next = initialForm(metadata); setOriginal(next); setForm(next); setSaved(false); setError(""); };
  return <div className="space-y-6">
    {SERVICE_CAPABILITIES.map(capability => {
      const definition = SERVICE_DEFINITIONS[capability];
      const Icon = icons[capability];
      const current = metadata[capability];
      const draft = form[capability];
      const switching = draft.provider !== savedProvider(capability, current);
      const compatible = switching || supportsService(capability, current);
      const hasKey = !switching && !!current?.has_credential && compatible && current?.local_credential !== false;
      const missingSavedVoice = capability === "tts" && hasKey && !current?.params.voice?.trim();
      const edited = dirty.includes(capability);
      const field = (name: string, label: string, placeholder?: string) => <label className="block min-w-0">
        <span className={labelClass}>{label}</span>
        <input className={`${inputClass} font-mono`} value={draft.params[name] ?? ""} placeholder={placeholder} spellCheck={false} autoComplete="off"
          onChange={event => update(capability, { params: { ...draft.params, [name]: event.target.value } })} />
      </label>;
      return <section key={capability} aria-label={definition.title} className="glass-section rounded-lg p-6">
        <div className="mb-6 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Icon size={20} /></div>
          <div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-text-strong">{definition.title}{capability === "admission" && <span className="ml-2 text-xs font-normal text-muted"> {tr("Optional")}</span>}</h3><p className="mt-0.5 text-xs leading-5 text-muted">{definition.description}</p></div>
          <span className="flex shrink-0 items-center gap-1.5 pt-1 text-[10px] font-medium text-muted"><span className={`h-2 w-2 rounded-full ${missingSavedVoice ? "bg-amber-400" : hasKey ? "bg-green-400" : "bg-muted/30"}`} />{missingSavedVoice ? tr("Voice required") : hasKey ? tr("Configured") : tr("Key required")}</span>
        </div>
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block min-w-0"><span className={labelClass}>{tr("Provider")}</span><select className={inputClass} value={draft.provider}
              onChange={event => update(capability, { provider: event.target.value, params: serviceParams(capability, current, event.target.value), key: event.target.value === savedProvider(capability, current) ? undefined : "" })}>
              {providersFor(capability).map(provider => <option key={provider} value={provider}>{providerName(capability, provider)}</option>)}</select></label>
            {capability === "admission" ? field("model", tr("Model"), "jev-latest") : draft.provider === "azure" ? field("region", tr("Region"), "eastus") : field("resource_id", tr("Resource ID"))}
          </div>
          {(switching || draft.key !== undefined) && <div className="min-w-0"><label className="block"><span className={labelClass}>{tr("{{v0}} key", { v0: providerName(capability, draft.provider) })}</span>
            <input className={`${inputClass} font-mono`} type="password" autoComplete="new-password" spellCheck={false} value={draft.key ?? ""} placeholder={tr("Paste your own key")}
              onChange={event => update(capability, { key: event.target.value })} /></label>
            <p className="mt-2 text-xs leading-5 text-muted">{tr("Switching providers replaces the saved key for this service.")}{" "}
              <a className="text-accent hover:underline" href={draft.provider === "azure" ? SPEECH_PROVIDERS.azure.consoleUrl : SPEECH_PROVIDERS.volcano.consoleUrl} target="_blank" rel="noreferrer">{tr("Get API Key")}</a></p></div>}
          {capability !== "admission" && draft.provider === "azure" && <p className="text-xs leading-5 text-muted">{tr("Use Key 1 or Key 2 of your Azure AI Speech resource, and the region it was created in. Azure works on the web; the TV app supports Volcano only for now.")}</p>}
          {capability === "tts" && <>
            {draft.provider === "azure" ? <AzureVoiceSelect value={draft.params.voice ?? ""} onChange={value => update(capability, { params: { ...draft.params, voice: value } })} />
              : <VolcanoVoiceSelect hasCredential={hasKey} resourceId={draft.params.resource_id ?? ""} value={draft.params.voice ?? ""} onChange={value => update(capability, { params: { ...draft.params, voice: value } })} />}
            {missingSavedVoice && <p className="text-xs leading-5 text-amber-500">{tr("Your API key is saved, but lessons have no saved voice. Choose a Voice ID and save it to enable narration.")}</p>}
          </>}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-dark/50 px-4 py-3">
            <span className="flex items-center gap-2 text-xs text-muted">{hasKey ? <CheckCircle2 size={14} className="shrink-0 text-green-400" /> : <KeyRound size={14} className="shrink-0 text-amber-400" />}{current?.local_credential === false ? tr("Account key saved; enter it once on this TV") : hasKey ? tr("API key configured") : !compatible ? tr("Update the previous credential in API Keys") : tr("Add your own API key to connect")}</span>
            <a href="/settings?tab=api-keys#speech-services" className="text-xs font-medium text-accent hover:underline">{hasKey ? tr("Manage API key") : tr("Set up API key")}</a>
          </div>
          <p className="text-xs leading-5 text-muted">{current?.local_credential === false ? tr("Open API Keys and enter your key on this TV. It will be encrypted locally for direct calls; the server does not download it to this device.") : current?.account_synced === false ? tr("Using the key saved on this TV. Account sync failed; save it again in API Keys to retry.") : hasKey ? tr("Connected automatically with your saved API key. Remove the key in API Keys to disconnect.") : tr("Optional. Save your API key to connect; text learning remains available without it.")}</p>
        </fieldset>
        <div className="mt-5"><VoiceServiceTest key={JSON.stringify([current?.revision, draft.provider, draft.params])} capability={capability}
          draft={{ provider: draft.provider, enabled: hasKey, params: draft.params, revision: current?.revision ?? "draft", execution_target: "client" }} disabled={!hasKey || saving || (capability === "tts" && !draft.params.voice?.trim())} /></div>
        {edited && <div className="mt-4 space-y-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4">
          <p role="status" className="text-xs leading-5 text-amber-500">{tr("Unsaved changes. Tests preview these edits; lessons still use your saved settings.")}</p>
          <button type="button" className="inline-flex items-center gap-2 text-xs font-medium text-accent disabled:opacity-30" disabled={saving} onClick={() => void save([capability])}>
            <Save size={14} />{capability === "tts" ? tr("Save voice for lessons") : tr("Save these settings")}
          </button>
        </div>}
      </section>;
    })}
    <div className="flex items-start gap-2 rounded-xl bg-surface-dark/50 px-4 py-3 text-xs leading-5 text-muted">
      <Info size={14} className="mt-0.5 shrink-0" /><p>{tr("API Keys stores your credentials; Voice controls how they are used. Tests use your own provider account and may incur charges. Tests do not save changes. Jev requests go through the server, and speech in the browser may too; speech on the TV connects directly.")}</p>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void save()} disabled={saving || !dirty.length} aria-live="polite" className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-30 transition">
        {saving ? <Loader2 size={14} className="animate-spin" /> : saved ? <Check size={14} /> : <Save size={14} />}{saved ? tr("Saved") : tr("Save Changes")}
      </button>
      {dirty.length > 0 && <button type="button" onClick={reset} disabled={saving} className="flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm text-muted hover:text-text-strong hover:border-accent/30 transition"><RotateCcw size={14} />{tr("Reset")}</button>}
      {error && <p role="alert" className="flex items-center gap-2 text-xs text-red-400"><AlertCircle size={14} className="shrink-0" />{translateStatus(error)}</p>}
    </div>
  </div>;
}
