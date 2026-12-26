import { tr, translateStatus } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { subscribeServices } from "@/byok/services";
import { useEffect, useState } from "react";
import type { VoiceReadiness } from "@/settings/settings-api";
import { getVoiceRouting } from "@/api/voice-routing";

export type OminixRuntimeTone = "default" | "success" | "warning" | "danger";

export interface OminixRuntimeSummary {
  label: string;
  tone: OminixRuntimeTone;
  ready: boolean;
  /** ASR + LLM are ready, so spoken input can be submitted. */
  inputReady: boolean;
  /** Independent of microphone/ASR availability. Unknown during failed probes. */
  llmReady?: boolean;
  /** Narration audio can be synthesized by the configured TTS route. */
  ttsReady: boolean;
  loading: boolean;
  canRepair: boolean;
  state: string;
  /**
   * Whether the UI should surface the voice status at all. Only a problem
   * state (`warning`/`danger`) warrants a notification — a ready engine is
   * used silently, and the transient "checking" state stays quiet too. UI
   * surfaces should render the status label only when this is true.
   */
  needsAttention: boolean;
  refresh: () => Promise<void>;
}

type OminixRuntimeSnapshot = Omit<
  OminixRuntimeSummary,
  "refresh" | "needsAttention"
>;

const POLL_MS = 10_000;

const INITIAL_SUMMARY: OminixRuntimeSnapshot = {
  label: "Checking voice engine",
  tone: "default",
  ready: false,
  inputReady: false,
  ttsReady: false,
  loading: true,
  canRepair: false,
  state: "checking",
};

let cachedSummary: OminixRuntimeSnapshot = INITIAL_SUMMARY;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(summary: OminixRuntimeSnapshot) => void>();

function emit(summary: OminixRuntimeSnapshot) {
  cachedSummary = summary;
  listeners.forEach((listener) => listener(summary));
}

/**
 * Collapse the three-leg pipeline readiness into the UI snapshot. The check
 * confirms the WHOLE voice path is usable under the caller's current config —
 * ASR (private, external, or on-device), LLM, and TTS validated per their
 * effective routes. When a
 * leg blocks, its `detail` becomes the label so the UI names the exact gap
 * instead of a generic "models not ready".
 *
 * `canRepair` is true only for on-device-engine gaps (ASR model / local TTS),
 * which the OMiniX repair flow can fix; LLM and cloud-credential gaps are a
 * settings task, not a repair, so they report `canRepair: false`.
 */
export function summarizeVoiceReadiness(
  readiness: VoiceReadiness,
  hostedTtsAvailable = false,
): OminixRuntimeSnapshot {
  const ttsReady = readiness.tts.ready || hostedTtsAvailable;
  const pipelineReady = readiness.ready || (
    readiness.asr.ready && readiness.llm.ready && ttsReady
  );
  if (pipelineReady) {
    return {
      label: "Voice engine ready",
      tone: "success",
      ready: true,
      inputReady: true,
      llmReady: readiness.llm.ready,
      ttsReady,
      loading: false,
      canRepair: false,
      state: "ready",
    };
  }

  // Report the first failing leg, in pipeline order: ASR → LLM → TTS.
  if (!readiness.asr.ready) {
    const localAsr = readiness.asr.mode === "ominix";
    return {
      label: readiness.asr.detail,
      tone: "warning",
      ready: false,
      inputReady: false,
      llmReady: readiness.llm.ready,
      ttsReady,
      loading: false,
      canRepair: localAsr,
      state: `asr_not_ready_${readiness.asr.mode}`,
    };
  }

  if (!readiness.llm.ready) {
    return {
      label: readiness.llm.detail,
      tone: "warning",
      ready: false,
      inputReady: false,
      llmReady: false,
      ttsReady,
      loading: false,
      canRepair: false,
      state: "llm_not_ready",
    };
  }

  const localTts = readiness.tts.mode === "local";
  return {
    label: readiness.tts.detail,
    tone: "warning",
    ready: false,
    inputReady: true,
    llmReady: true,
    ttsReady: false,
    loading: false,
    canRepair: localTts,
    state: `tts_not_ready_${readiness.tts.mode}`,
  };
}

export function refreshOminixRuntimeSummary(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = getVoiceRouting(true)
    .then((routing) => {
      const summary = summarizeVoiceReadiness(routing.readiness);
      emit({
        ...summary,
        // These legacy fields gate attempts, rather than claiming a verified
        // connection. Labels/ready come from actual capability test state.
        inputReady: routing.asr !== "unavailable",
        ttsReady: routing.tts !== "unavailable",
        ...(routing.readinessKnown === false ? {
          ready: false, llmReady: undefined, label: tr("模型配置状态暂时无法确认。"), state: "llm_unknown", canRepair: false,
        } : {}),
      });
    })
    .catch(() => {
      emit({
        label: "Voice engine check unavailable",
        tone: "warning",
        ready: false,
        inputReady: false,
        ttsReady: false,
        loading: false,
        canRepair: false,
        state: "unknown",
      });
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function useOminixRuntimeSummary(enabled = true) {
  useLocale();
  const [summary, setSummary] = useState<OminixRuntimeSnapshot>(cachedSummary);

  useEffect(() => {
    if (!enabled) return;
    listeners.add(setSummary);
    const unsubscribe = subscribeServices(() => { void refreshOminixRuntimeSummary(); });
    void refreshOminixRuntimeSummary();
    const timer = window.setInterval(() => {
      void refreshOminixRuntimeSummary();
    }, POLL_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshOminixRuntimeSummary();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const onSpeechConfigured = () => {
      if (inFlight) void inFlight.then(() => refreshOminixRuntimeSummary());
      else void refreshOminixRuntimeSummary();
    };
    window.addEventListener("octos:native-speech-configured", onSpeechConfigured);
    return () => {
      listeners.delete(setSummary);
      unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("octos:native-speech-configured", onSpeechConfigured);
    };
  }, [enabled]);

  return {
    ...summary,
    label: translateStatus(summary.label),
    needsAttention: summary.tone === "warning" || summary.tone === "danger",
    refresh: refreshOminixRuntimeSummary,
  };
}
