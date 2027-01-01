import { captionClock, recordedStageClock } from "./recorded-narration-clock";
import { tr } from "@/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { synthesizeSpeech, synthesizeCloudSpeech } from "@/api/voice";
import { getVoiceRouting, markPrivateTtsFailed, peekVoiceRouting } from "@/api/voice-routing";
import { ServiceError, type LessonVoices } from "@/byok/providers";
import { playPrivateSpeech } from "@/home/voice/private-tts";
import {
  playAudioBlob,
  stopAudio,
  type AudioPlaybackClock,
} from "@/home/voice/audio-playback";
import {
  nativePackagedAudioAvailable,
  nativeTtsAvailable,
  playNativeAudioBlob,
  playNativeTts,
  prefetchNativeTts,
  stopNativeTts,
} from "@/home/voice/native-tts";

export interface OllNarrationTtsOptions {
  recordedOnly?: boolean;
  /** The board and recording share an adjustable HTML media clock, even at 1×. */
  adjustableRecording?: boolean;
  playbackRate?: number;
  recordingDurationMs?: number;
  language?: string;
  upcomingLanguage?: string;
  prewarmLanguage?: string;
  enabled: boolean;
  playing: boolean;
  text: string;
  narrationId?: string;
  prefetchEnabled?: boolean;
  prewarmText?: string;
  prewarmNarrationId?: string;
  upcomingText?: string;
  upcomingNarrationId?: string;
  /** The teacher's voices for this narration; a prefetch made for another
   * teacher's voice is not reused. A clip already playing keeps the voice it
   * started with. */
  voices?: LessonVoices | null;
  /** Voices for the upcoming narration when it belongs to another teacher's
   * lesson; defaults to `voices`. */
  upcomingVoices?: LessonVoices | null;
  /** Voices for the prewarmed first sentence, which may belong to another
   * lesson than the current narration; defaults to `voices`. */
  prewarmVoices?: LessonVoices | null;
  /** The voice is not known yet: audible narration and prewarming wait for
   * it. Narration with audio off still completes at once. */
  voicePending?: boolean;
  /** Resolve narration bytes from a verified local CoursePack. When supplied,
   * neither native TTS nor the hosted synthesis API is consulted. */
  resolveAudio?: (
    narrationId: string,
    text: string,
    signal: AbortSignal,
  ) => Blob | null | Promise<Blob | null>;
  /**
   * The stage's playback request (OLL `seekGeneration`, North Star M2): a new one is a new playback of the same
   * narration, even of the same Beat (a seek back), and every callback carries the one its clip was started for.
   */
  playbackKey?: number;
  /** Where the clip should start, read once as it starts (OLL `speechOffsetMs`); 0 when left out. */
  readStartOffsetMs?: () => number;
  onSpeakingChange?: (speaking: boolean) => void;
  /** The clip started: where it actually started (0 for a clip that cannot start part way), and for which request. */
  onPlaybackStart?: (narrationId: string, start?: { offsetMs: number; playbackKey?: number }) => void;
  onPlaybackComplete?: (narrationId: string, playbackKey?: number) => void;
  onPlaybackEnd?: (narrationId: string, reason: "ended" | "disabled" | "failed" | "cancelled") => void;
  /** Verified packaged web/media audio only. Native bridges without a clock remain null. */
  onMediaClock?: (narrationId: string, clock: AudioPlaybackClock | null) => void;
  /** Every web/media clip's clock, whatever its source, for the stage to keep time by (North Star M2); null when it
   * stops. Native bridges and LiveKit have none. */
  onStageClock?: (narrationId: string, clock: AudioPlaybackClock | null, playbackKey?: number) => void;
}

export interface OllNarrationTtsState {
  error: string | null;
  preparing: boolean;
  waitingForGesture?: boolean;
  recordingUnavailable?: boolean;
  readRecording?: AudioPlaybackClock["read"];
}

interface PrefetchedSpeech {
  key: string;
  controller: AbortController;
  promise: Promise<Blob | null>;
  failure: { cause: unknown } | null;
}

function narrationFailure(cause: unknown): string {
  // Only our typed, sanitized provider errors may reach the whiteboard.
  return cause instanceof ServiceError
    ? tr("课程旁白：{{v0}} 文字旁白仍会显示。", { v0: cause.message })
    : tr("课程语音暂时不可用，旁白仍会显示。");
}

// Display names can change with the interface language. Only resource and
// speaker IDs determine synthesis identity and whether a prefetch is reusable.
function voiceIdentity(voices: LessonVoices | null | undefined): string {
  return voices ? JSON.stringify(Object.fromEntries(Object.entries(voices)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([resource, voice]) => [resource, { id: voice.id }]))) : "";
}

function speechKey(narrationId: string | undefined, text: string, voiceTag: string, language?: string): string | null {
  return narrationId && text ? `${narrationId}\u0000${text}\u0000${voiceTag}\u0000${language ?? ""}` : null;
}

/**
 * Plays the Runtime's current narration through the profile's system TTS.
 *
 * The hook knows nothing about the learner's input mode. Text and voice input
 * therefore share this exact synthesis, cancellation, and playback path.
 */
export function useOllNarrationTts({
  recordedOnly = false,
  adjustableRecording = false,
  playbackRate = 1,
  recordingDurationMs,
  language,
  upcomingLanguage,
  prewarmLanguage,
  enabled,
  playing,
  text,
  narrationId,
  prefetchEnabled = false,
  prewarmText = "",
  prewarmNarrationId,
  upcomingText = "",
  upcomingNarrationId,
  voices,
  upcomingVoices,
  prewarmVoices,
  voicePending = false,
  resolveAudio,
  onSpeakingChange,
  onPlaybackStart,
  onPlaybackComplete,
  onPlaybackEnd,
  onMediaClock,
  onStageClock,
  playbackKey,
  readStartOffsetMs,
}: OllNarrationTtsOptions): OllNarrationTtsState {
  const rate = useRef(playbackRate);
  const recorded = useRef<{ key: string | null; clock: ReturnType<typeof recordedStageClock>; media: AudioPlaybackClock } | null>(null);
  const readRecording = useCallback(() => recorded.current?.media.read() ?? null, []);
  useEffect(() => {
    rate.current = playbackRate;
    recorded.current?.clock.setRate(playbackRate);
  }, [playbackRate]);

  const normalizedText = text.trim();
  const normalizedPrewarmText = prewarmText.trim();
  const normalizedUpcomingText = upcomingText.trim();
  const requestedVoiceTag = voiceIdentity(voices);
  // Once a clip plays, a change of voice waits for the next clip rather than
  // cutting the sentence off and starting it again.
  const [clipVoice, setClipVoice] = useState<{ id: string; tag: string } | null>(null);
  if (playing && !voicePending && narrationId && clipVoice?.id !== narrationId) setClipVoice({ id: narrationId, tag: requestedVoiceTag });
  const voiceTag = clipVoice && playing && clipVoice.id === narrationId ? clipVoice.tag : requestedVoiceTag;
  const upcomingVoiceTag = upcomingVoices === undefined ? requestedVoiceTag : voiceIdentity(upcomingVoices);
  const prewarmVoiceTag = prewarmVoices === undefined ? requestedVoiceTag : voiceIdentity(prewarmVoices);
  const lessonVoices = useMemo<LessonVoices | null>(() => voiceTag ? JSON.parse(voiceTag) : null, [voiceTag]);
  const warmVoices = useMemo<LessonVoices | null>(() => prewarmVoiceTag ? JSON.parse(prewarmVoiceTag) : null, [prewarmVoiceTag]);
  const nextVoices = useMemo<LessonVoices | null>(() => upcomingVoiceTag ? JSON.parse(upcomingVoiceTag) : null, [upcomingVoiceTag]);
  const currentKey = speechKey(narrationId, normalizedText, voiceTag, language);
  const prewarmKey = speechKey(prewarmNarrationId, normalizedPrewarmText, prewarmVoiceTag, prewarmLanguage ?? language);
  const upcomingKey = speechKey(upcomingNarrationId, normalizedUpcomingText, upcomingVoiceTag, upcomingLanguage ?? language);
  const [failure, setFailure] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [blockedPlayback, setBlockedPlayback] = useState<string>();
  const [startedKey, setStartedKey] = useState<string | null>(null);
  const prefetchedSpeechRef = useRef<PrefetchedSpeech | null>(null);
  const nativePrefetchRef = useRef<{
    key: string;
    cancel: () => void;
  } | null>(null);
  const callbacksRef = useRef({
    readStartOffsetMs,
    onStageClock,
    onSpeakingChange,
    onPlaybackStart,
    onPlaybackComplete,
    onPlaybackEnd,
    onMediaClock,
  });

  useEffect(() => {
    const clear = (event: Event) => {
      if (event.type === "octos:client-service-changed" && (event as CustomEvent).detail !== "tts") return;
      prefetchedSpeechRef.current?.controller.abort(); prefetchedSpeechRef.current = null;
      nativePrefetchRef.current?.cancel(); nativePrefetchRef.current = null;
    };
    window.addEventListener("octos:client-services-reset", clear);
    window.addEventListener("octos:client-service-changed", clear);
    return () => { window.removeEventListener("octos:client-services-reset", clear); window.removeEventListener("octos:client-service-changed", clear); };
  }, []);

  useEffect(() => {
    callbacksRef.current = {
      readStartOffsetMs,
      onStageClock,
      onSpeakingChange,
      onPlaybackStart,
      onPlaybackComplete,
      onPlaybackEnd,
      onMediaClock,
    };
  }, [onPlaybackComplete, onPlaybackEnd, onPlaybackStart, onSpeakingChange, onMediaClock, onStageClock, readStartOffsetMs]);

  // One end per playback of a beat: the effect below reruns when the voice
  // becomes known or changes, and must not end the same playback again. A
  // beat played again (after a stop or a seek back, also a seek within the same
  // beat: a new playback key) is a new playback.
  const playbackId = narrationId === undefined ? undefined : `${narrationId}\u0000${playbackKey ?? ""}`;
  const endedNarrationRef = useRef<string | null>(null);
  // Completion has its own once-only guard: a playback cancelled (its end recorded) and then muted must still tell
  // the lesson it is done, or the lesson waits for it forever (review of Learn #321).
  const completedNarrationRef = useRef<string | null>(null);
  useEffect(() => {
    if (!playing || endedNarrationRef.current !== playbackId) endedNarrationRef.current = null;
    if (!playing || completedNarrationRef.current !== playbackId) completedNarrationRef.current = null;
  }, [playbackId, playing]);

  useEffect(() => {
    const request = new AbortController();
    let current = true;
    let completed = false;
    const key = playbackKey;
    if (narrationId) {
      callbacksRef.current.onMediaClock?.(narrationId, null);
      callbacksRef.current.onStageClock?.(narrationId, null, key);
    }
    const reportEnd = (reason: "ended" | "disabled" | "failed" | "cancelled") => {
      if (!current || completed || !narrationId || !playbackId || endedNarrationRef.current === playbackId) return false;
      completed = true;
      endedNarrationRef.current = playbackId;
      callbacksRef.current.onMediaClock?.(narrationId, null);
      callbacksRef.current.onStageClock?.(narrationId, null, key);
      callbacksRef.current.onPlaybackEnd?.(narrationId, reason);
      return true;
    };
    // A host that passes no playback key (the Teach pages) is called as before.
    const completePlayback = (reason: "ended" | "disabled" | "failed") => {
      if (!current || !narrationId || !playbackId || completedNarrationRef.current === playbackId) return;
      // The end is recorded once per playback (a cancelled one already was); the lesson is told it is done once.
      reportEnd(reason);
      completedNarrationRef.current = playbackId;
      if (recordedOnly) recorded.current = null;
      if (key === undefined) callbacksRef.current.onPlaybackComplete?.(narrationId);
      else callbacksRef.current.onPlaybackComplete?.(narrationId, key);
    };

    if (!enabled || !playing || !normalizedText) {
      queueMicrotask(() => {
        if (!current) return;
        setPreparing(false);
        setStartedKey(null);
      });
      callbacksRef.current.onSpeakingChange?.(false);
      stopAudio();
      stopNativeTts();
      if (!enabled && playing && normalizedText) completePlayback("disabled");
      return () => {
        current = false;
        request.abort();
      };
    }
    // Audible narration waits until its teacher's voice is known; nothing is
    // synthesized meanwhile, so no sentence starts in one voice and restarts.
    if (voicePending) {
      queueMicrotask(() => {
        if (!current) return;
        setPreparing(true);
        setStartedKey(null);
      });
      return () => {
        current = false;
        request.abort();
      };
    }

    queueMicrotask(() => {
      if (!current) return;
      setPreparing(true);
      setStartedKey(null);
    });
    const usePackagedAudio = Boolean(resolveAudio && narrationId);
    const cached = !usePackagedAudio
      && currentKey && prefetchedSpeechRef.current?.key === currentKey
      ? prefetchedSpeechRef.current
      : null;
    if (cached) {
      // Removing it from the prefetch slot transfers ownership to playback.
      prefetchedSpeechRef.current = null;
    }
    const audioRequest = cached?.controller ?? request;
    const invalidate = () => {
      reportEnd("cancelled");
      current = false; request.abort(); audioRequest.abort();
      prefetchedSpeechRef.current?.controller.abort(); prefetchedSpeechRef.current = null;
      stopAudio(); stopNativeTts(); setPreparing(false); setStartedKey(null);
    };
    const configChanged = (event: Event) => { if ((event as CustomEvent).detail === "tts") invalidate(); };
    window.addEventListener("octos:client-services-reset", invalidate);
    window.addEventListener("octos:client-service-changed", configChanged);
    const packagedAudio = usePackagedAudio && narrationId
      ? Promise.resolve().then(() => resolveAudio?.(
          narrationId,
          normalizedText,
          audioRequest.signal,
        ) ?? null)
      : null;
    const finishAudio = () => {
      if (!current) return;
      callbacksRef.current.onSpeakingChange?.(false);
      completePlayback("ended");
    };
    // Where the clip starts is read once, as it starts (North Star M2). A clip that cannot start part way (native
    // TTS or packaged audio, LiveKit) starts at 0 and says so; the stage starts its speech phase again with it.
    const stageOffsetMs = Math.max(0, callbacksRef.current.readStartOffsetMs?.() ?? 0);
    const requestedOffsetMs = recordedOnly && stageOffsetMs > 0 && recorded.current?.key === currentKey
      ? recorded.current.clock.mediaTime(stageOffsetMs) : stageOffsetMs;
    let clockForRequest: AudioPlaybackClock | undefined;
    let startedOffsetMs = 0;
    let startReported = false;
    const audioStart = requestedOffsetMs > 0
      ? { offsetMs: requestedOffsetMs, onStarted: (offsetMs: number) => { startedOffsetMs = offsetMs; } }
      : undefined;
    // A fallback after the start was reported (LiveKit speech that started, at 0, then failed) starts where the stage
    // now stands, not where it stood before the rewind (review of Learn #321).
    const startFor = () => {
      if (!startReported) return audioStart;
      const liveMs = Math.max(0, callbacksRef.current.readStartOffsetMs?.() ?? 0);
      return liveMs > 0 ? { offsetMs: liveMs, onStarted: () => {} } : undefined;
    };
    const stageClock = (clock: AudioPlaybackClock) => {
      if (!current || audioRequest.signal.aborted || !narrationId) return;
      if (recordedOnly) {
        const stage = recordedStageClock(clock, startedOffsetMs ? stageOffsetMs : 0, startedOffsetMs, rate.current);
        recorded.current = { key: currentKey, clock: stage, media: clock };
        clockForRequest = stage;
      } else {
        callbacksRef.current.onStageClock?.(narrationId, clock, key);
      }
    };
    const playWebAudio = (audio: Blob, mouthClock = false) => {
      const mouth = mouthClock && Boolean(callbacksRef.current.onMediaClock);
      const observe = recordedOnly || mouth || callbacksRef.current.onStageClock
        ? (clock: AudioPlaybackClock) => {
            stageClock(clock);
            if (mouth && current && !audioRequest.signal.aborted && narrationId) callbacksRef.current.onMediaClock?.(narrationId, clock);
          }
        : undefined;
      const start = startFor();
      if (recordedOnly) {
        return playAudioBlob(audio, finishAudio, audioRequest.signal, observe, {
          offsetMs: 0, ...start, playbackRate: rate.current,
          onGestureWait: waiting => setBlockedPlayback(waiting ? playbackId : undefined),
        });
      }
      if (start) return playAudioBlob(audio, finishAudio, audioRequest.signal, observe, start);
      return observe ? playAudioBlob(audio, finishAudio, audioRequest.signal, observe) : playAudioBlob(audio, finishAudio, audioRequest.signal);
    };
    const playCloudTts = (useCache = true) =>
      nativeTtsAvailable()
        ? playNativeTts(normalizedText, finishAudio, audioRequest.signal)
          .catch((error) => {
            if (audioRequest.signal.aborted) throw error;
            return synthesizeCloudSpeech(normalizedText, audioRequest.signal, lessonVoices, language)
              .then(audio => playWebAudio(audio));
          })
        : (useCache && cached ? cached.promise : synthesizeCloudSpeech(normalizedText, audioRequest.signal, lessonVoices, language))
          .then(audio => {
            if (useCache && cached?.failure) throw cached.failure.cause;
            return audio ?? synthesizeCloudSpeech(normalizedText, audioRequest.signal, lessonVoices, language);
          })
          .then(audio => playWebAudio(audio));
    const playFallbackTts = async () => {
      const routing = await getVoiceRouting();
      if (!current || audioRequest.signal.aborted) return false;
      if (routing.tts === "private") {
        const fallback = () => {
          markPrivateTtsFailed();
          return playCloudTts(false);
        };
        try {
          return await playPrivateSpeech(normalizedText, finishAudio, audioRequest.signal, () => {
            if (!current || audioRequest.signal.aborted) return;
            void fallback().catch(() => {
              if (!current) return;
              setFailure(tr("课程语音暂时不可用，旁白仍会显示。"));
              finishAudio();
            });
          });
        } catch (error) {
          if (audioRequest.signal.aborted) throw error;
          return fallback();
        }
      }
      if (routing.tts === "cloud") return playCloudTts();
      return (cached?.promise ?? synthesizeSpeech(
            normalizedText,
            audioRequest.signal,
            lessonVoices,
            language,
          ).then((audio) => audio as Blob | null))
          .then((audio) => {
            if (cached?.failure) throw cached.failure.cause;
            return audio ?? synthesizeSpeech(normalizedText, audioRequest.signal, lessonVoices, language);
          })
          .then((audio) => playWebAudio(audio));
    };
    const playback = packagedAudio
      ? packagedAudio.then((audio) => {
          if (!audio) {
            return recordedOnly ? false : playFallbackTts();
          }
          return nativePackagedAudioAvailable() && !(recordedOnly && adjustableRecording)
            ? playNativeAudioBlob(audio, finishAudio, audioRequest.signal)
            : playWebAudio(audio, true);
        })
      : recordedOnly ? Promise.resolve(false) : playFallbackTts();

    const reportStart = () => {
      if (!narrationId) return;
      startReported = true;
      const offsetMs = recordedOnly && startedOffsetMs ? stageOffsetMs : startedOffsetMs;
      if (key === undefined && !audioStart) callbacksRef.current.onPlaybackStart?.(narrationId);
      else callbacksRef.current.onPlaybackStart?.(narrationId, { offsetMs, playbackKey: key });
      // OLL resets its speech clock on entering during_speech. Attach now so
      // even the first beat measures its spread from zero, excluding lead-in.
      if (clockForRequest) callbacksRef.current.onStageClock?.(narrationId, clockForRequest, key);
    };
    const failed = (message: string) => {
      setPreparing(false);
      setStartedKey(null);
      callbacksRef.current.onSpeakingChange?.(false);
      setFailure(message);
      if (!recordedOnly) {
        completePlayback("failed");
        return;
      }
      // Keep the external speech boundary open while the learner reads.
      const duration = recordingDurationMs && Number.isFinite(recordingDurationMs) && recordingDurationMs > 0
        ? recordingDurationMs : Math.min(20_000, Math.max(2_000, Array.from(normalizedText).length * 160));
      startedOffsetMs = requestedOffsetMs;
      stageClock(captionClock(duration, requestedOffsetMs, audioRequest.signal, () => completePlayback("failed")));
      reportStart();
    };

    void playback
      .then((started) => {
        if (!current || audioRequest.signal.aborted) return;
        setFailure(null);
        if (!started) {
          failed(tr("当前设备无法播放课程语音，旁白仍会显示。"));
          return;
        }
        setPreparing(false);
        callbacksRef.current.onSpeakingChange?.(true);
        setStartedKey(currentKey);
        reportStart();
      })
      .catch((cause: unknown) => {
        if (
          !current ||
          audioRequest.signal.aborted ||
          (!recordedOnly && cause instanceof DOMException && cause.name === "AbortError")
        ) {
          return;
        }
        failed(narrationFailure(cause));
      });

    return () => {
      window.removeEventListener("octos:client-services-reset", invalidate);
      window.removeEventListener("octos:client-service-changed", configChanged);
      reportEnd("cancelled");
      current = false;
      request.abort();
      if (cached) cached.controller.abort();
      callbacksRef.current.onSpeakingChange?.(false);
      stopAudio();
      stopNativeTts();
    };
  }, [
    enabled,
    narrationId,
    playbackId,
    recordedOnly,
    adjustableRecording,
    recordingDurationMs,
    playbackKey,
    normalizedText,
    currentKey,
    lessonVoices,
    playing,
    resolveAudio,
    voicePending,
    language,
  ]);

  useEffect(() => {
    const existing = prefetchedSpeechRef.current;
    const nativeExisting = nativePrefetchRef.current;
    if (recordedOnly || resolveAudio || !enabled || !prefetchEnabled) {
      if (existing) {
        existing.controller.abort();
        prefetchedSpeechRef.current = null;
      }
      if (nativeExisting) {
        nativeExisting.cancel();
        nativePrefetchRef.current = null;
      }
      return;
    }
    // Nothing is prewarmed in a voice that may turn out to be the wrong one.
    if (voicePending) return;
    const currentHasStarted = Boolean(currentKey && startedKey === currentKey);
    const candidateKey = currentHasStarted ? upcomingKey : prewarmKey;
    const candidateText = currentHasStarted
      ? normalizedUpcomingText
      : normalizedPrewarmText;
    const candidateVoices = currentHasStarted ? nextVoices : warmVoices;
    const candidateLanguage = (currentHasStarted ? upcomingLanguage : prewarmLanguage) ?? language;
    if (!candidateKey || !candidateText) return;
    // The playback effect above claims a web prefetch before this effect runs.
    // Do not immediately recreate the same request while audio startup is
    // still pending (and before `startedKey` can be published).
    if (playing && candidateKey === currentKey) return;
    if (peekVoiceRouting()?.tts === "cloud" && nativeTtsAvailable()) {
      if (nativeExisting?.key === candidateKey) return;
      nativeExisting?.cancel();
      const controller = new AbortController();
      const cancelNative = prefetchNativeTts(
        candidateText,
        controller.signal,
      );
      nativePrefetchRef.current = cancelNative
        ? {
            key: candidateKey,
            cancel: () => {
              controller.abort();
              cancelNative();
            },
          }
        : null;
      return;
    }
    if (existing?.key === candidateKey) return;
    if (existing) existing.controller.abort();

    const controller = new AbortController();
    const entry: PrefetchedSpeech = {
      key: candidateKey,
      controller,
      failure: null,
      promise: getVoiceRouting().then(routing => {
        if (controller.signal.aborted || routing.tts === "private"
          || (routing.tts === "cloud" && nativeTtsAvailable())) return null;
        return routing.tts === "cloud"
          ? synthesizeCloudSpeech(candidateText, controller.signal, candidateVoices, candidateLanguage)
          : synthesizeSpeech(candidateText, controller.signal, candidateVoices, candidateLanguage);
      })
        .then((audio) => audio)
        .catch(cause => { entry.failure = { cause }; return null; }),
    };
    prefetchedSpeechRef.current = entry;
  }, [
    currentKey,
    enabled,
    nextVoices,
    warmVoices,
    normalizedPrewarmText,
    normalizedUpcomingText,
    prefetchEnabled,
    recordedOnly,
    prewarmKey,
    playing,
    startedKey,
    upcomingKey,
    resolveAudio,
    voicePending,
    language,
    upcomingLanguage,
    prewarmLanguage,
  ]);

  useEffect(() => () => {
    const pending = prefetchedSpeechRef.current;
    if (pending) pending.controller.abort();
    prefetchedSpeechRef.current = null;
    nativePrefetchRef.current?.cancel();
    nativePrefetchRef.current = null;
  }, []);

  const waitingForGesture = Boolean(recordedOnly && enabled && playing && !voicePending && playbackId && blockedPlayback === playbackId);
  return {
    error: enabled && !recordedOnly ? failure : null,
    preparing: preparing && !waitingForGesture,
    waitingForGesture,
    recordingUnavailable: recordedOnly && enabled && playing && !voicePending && !preparing && Boolean(failure),
    readRecording: recordedOnly ? readRecording : undefined,
  };
}
