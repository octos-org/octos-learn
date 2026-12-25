import { tr } from "@/i18n";
import { createRequestId } from "@/lib/request-id";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { uploadFiles } from "@/api/chat";
import { transcribeCloudSpeech } from "@/api/cloud-asr";
import { availableService } from "@/byok/providers";
import { getServiceStatus } from "@/byok/services";
import { getVoiceRouting, markPrivateAsrFailed, type AsrRoute } from "@/api/voice-routing";
import {
  admitVoiceMessage,
  commitAdmittedVoiceMessage,
  interruptActiveTurn,
  sendMessage,
} from "@/runtime/ui-protocol-send";
import { getActiveBridge } from "@/runtime/ui-protocol-runtime";
import type { Thread, ThreadMessage } from "@/store/thread-store";
import { useRenderThreads } from "@/store/projection-render-adapter";
import * as ProjectionStore from "@/store/projection-store";
import * as VoiceTranscriptStore from "@/store/voice-transcript-store";
import { buildFileUrl } from "@/api/files";
import { buildApiHeaders, ensureSelectedProfileId } from "@/api/client";
import {
  preloadVoiceCaptureRuntime,
  useVoiceCapture,
} from "./use-voice-capture";
import {
  useCameraFrame,
  type CameraFrameSettings,
} from "./use-camera-frame";
import { playAudioBlob, stopAudio, unlockAudio } from "./audio-playback";
import { stripLearningContext } from "@/learning/learning-context";
import {
  PrivateAsrClient,
  privateAsrEnabled,
  preloadPrivateAsrRuntime,
} from "./private-asr-client";
import { onlyNoiseMessage } from "./capture-errors";
import {
  nativeAudioCaptureAvailable,
  nativePrivateAsrAvailable,
} from "./microphone";

export type VoiceState =
  | "idle"
  | "starting"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export function isPrivateAsrBusy(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return message === "语音服务正在使用中，你可以继续打字" || normalized.includes("busy") || normalized.includes("in use") || normalized.includes("single-session capacity");
}

function privateAsrErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  if (isPrivateAsrBusy(error)) {
    return tr("语音服务正在使用中，你可以继续打字");
  }
  if (normalized.includes("bridge") || normalized.includes("offline")) {
    return tr("本地语音服务暂时离线，已尝试使用备用识别。");
  }
  if (normalized.includes("expired")) {
    return tr("语音识别会话已过期，请重新开启语音。");
  }
  if (normalized.includes("disconnect") || normalized.includes("closed")) {
    return tr("语音识别连接已断开，请重新开启语音。");
  }
  return tr("私有语音识别暂不可用：{{v0}}", { v0: message });
}

const RETAINED_NATIVE_ASR_MS = 2 * 60_000;
let retainedNativePrivateAsr: PrivateAsrClient | null = null;
let retainedNativePrivateAsrTimer: ReturnType<typeof setTimeout> | undefined;

function takeRetainedNativePrivateAsr(): PrivateAsrClient | null {
  clearTimeout(retainedNativePrivateAsrTimer);
  retainedNativePrivateAsrTimer = undefined;
  const retained = retainedNativePrivateAsr;
  retainedNativePrivateAsr = null;
  if (!retained) return null;
  if (retained.isReusable()) return retained;
  void retained.stop();
  return null;
}

function retainNativePrivateAsr(client: PrivateAsrClient): void {
  clearTimeout(retainedNativePrivateAsrTimer);
  const previous = retainedNativePrivateAsr;
  retainedNativePrivateAsr = client;
  client.setConnectionErrorHandler(undefined);
  void client.setListening(false).catch(() => {
    if (retainedNativePrivateAsr === client) retainedNativePrivateAsr = null;
    void client.stop();
  });
  if (previous && previous !== client) void previous.stop();
  retainedNativePrivateAsrTimer = setTimeout(() => {
    if (retainedNativePrivateAsr === client) retainedNativePrivateAsr = null;
    void client.stop();
  }, RETAINED_NATIVE_ASR_MS);
}

/** Reject punctuation and short hesitation-only ASR results before admission. */
export function isMeaningfulVoiceTranscript(transcript: string): boolean {
  const spoken = transcript
    .trim()
    .replace(/[\s，。！？、,.!?；;：:“”‘’'"（）()—…-]+/g, "");
  if (!spoken) return false;
  return !/^[嗯呃额啊哦噢唔诶欸哎唉哼]+$/u.test(spoken);
}

export interface VoiceConversation {
  selectionTurnPending?: boolean;
  state: VoiceState;
  /**
   * The learner's words were accepted and are being answered. "thinking" alone
   * does not say so: a recording is also checked for speech in that state, and
   * the microphone restarts in it after a recording that held none.
   */
  answering?: boolean;
  /** The microphone itself failed (missing, blocked, unplugged, only noise). */
  microphoneFailed?: boolean;
  /** Human-readable detail while the voice runtime is starting. */
  startupDetail: string | null;
  lastUserText: string;
  lastAssistantText: string;
  turns: VoiceConversationTurn[];
  error: string | null;
  start: (options?: VoiceConversationStartOptions) => Promise<void>;
  stop: (options?: VoiceConversationStopOptions) => void;
  interrupt: () => void;
  /** Whether the camera is on (each spoken turn then attaches a frame). */
  cameraActive: boolean;
  /** Live camera stream for the self-preview (null when off). */
  cameraStream: MediaStream | null;
  /** Object URL of the exact frame last sent to the AI (the model's view —
   *  downscaled, not mirrored). Replaced on the next send, auto-cleared after
   *  a while. Null when none/expired. */
  lastSentFrameUrl: string | null;
  /** Last camera error (permission denied / no device). */
  cameraError: string | null;
  cameraSettings: CameraFrameSettings;
  updateCameraSettings: (patch: Partial<CameraFrameSettings>) => void;
  resetCameraSettings: () => void;
  /** Start only the camera, without changing microphone/conversation state. */
  startCamera: () => Promise<boolean>;
  /** Stop only the camera stream. */
  stopCamera: () => void;
  /** Toggle the camera on/off. */
  toggleCamera: () => void;
  /** Capture the exact current frame for a text-originated application turn. */
  captureCurrentFrame: () => Promise<File | null>;
  /** The latest rich-output artifact (image/HTML) to render, or null. */
  visual: VisualArtifact | null;
  /** True while a visual is being generated (marker seen, artifact not yet in). */
  generating: boolean;
  /** Dismiss the currently shown visual artifact. */
  dismissVisual: () => void;
  /** UPCR-2026-025: true once an exit intent fired; the view shows a farewell
   *  while the last reply audio finishes, then navigates home. */
  exiting: boolean;
}

export interface VoiceConversationStartOptions {
  /** Submit already-captured audio instead of waiting for a new utterance. */
  initialAudio?: Blob | null;
  /** Wake audio deliberately excludes the camera frame. */
  includeCamera?: boolean;
}

export interface VoiceConversationStopOptions {
  /** Stop microphone/conversation state without turning off the camera. */
  preserveCamera?: boolean;
}

export interface VoiceTurnSendContext {
  sessionId: string;
  turnId: string;
  mediaPaths: string[];
  currentFramePath?: string;
  /** Profile used for this media upload. */
  mediaProfileId?: string;
  /** Application-owned attachments, excluding speech and the live frame. */
  additionalMediaPaths?: string[];
}

export interface LearningClientTiming {
  submitted_at_epoch_ms?: number;
  camera_capture_started_at_epoch_ms?: number;
  camera_capture_completed_at_epoch_ms?: number;
  audio_upload_started_at_epoch_ms?: number;
  audio_upload_completed_at_epoch_ms?: number;
  media_upload_started_at_epoch_ms?: number;
  media_upload_completed_at_epoch_ms?: number;
  voice_admission_started_at_epoch_ms?: number;
  voice_admission_completed_at_epoch_ms?: number;
  skill_invocation_started_at_epoch_ms?: number;
  camera_media_bytes?: number;
}

export interface VoiceAdmittedSpeechContext extends VoiceTurnSendContext {
  /** Transcript accepted by the server-side ASR admission gate. */
  transcript: string;
  /** Short-lived proof associated with this admitted utterance. */
  admissionId: string;
  /** Diagnostic timestamps forwarded to the direct lesson generator. */
  clientTiming: LearningClientTiming;
}

export type VoiceUtteranceOptions = Pick<VoiceConversationOptions,
  "getAdditionalTurnFiles" | "shouldIncludeCameraFrame" | "buildTurnText"
  | "onAdmittedSpeech" | "onTurnStart" | "allowHesitationAdmission"> & { contextKind?: "selection" };

export interface VoiceConversationOptions {
  /**
   * Whether an upstream semantic admission gate (e.g. TypeSafe Jev) handles
   * hesitation and filler filtering. When true, raw transcripts are forwarded
   * to onAdmittedSpeech without being dropped by client-side regex heuristics.
   */
  allowHesitationAdmission?: boolean;
  /** Freeze application context at speech onset, before upload/admission. */
  captureUtteranceOptions?: () => VoiceUtteranceOptions;
  /** Build application context after uploads resolve, so frame paths are exact. */
  buildTurnText?: (context: VoiceTurnSendContext) => string;
  /** Add application-owned files to exactly the next captured voice turn. */
  getAdditionalTurnFiles?: () => Promise<File[]> | File[];
  /**
   * Let the owning surface suppress the live camera frame for a specific
   * turn. /learn uses this when an ink selection is the learner's explicit
   * visual context, so a simultaneously enabled camera is never captured or
   * uploaded for that turn.
   */
  shouldIncludeCameraFrame?: () => boolean;
  /** Start the privacy-visible camera stream when voice capture starts. */
  autoStartCamera?: boolean;
  /** Learning sessions show their recent hydrated history when resumed. */
  showExistingTurns?: boolean;
  /**
   * Whether this controller consumes assistant-reply audio attachments.
   * Disable it when another playback surface owns the audible response.
   */
  playReplyAudio?: boolean;
  /**
   * Another audio surface currently owns speaker playback. Microphone capture
   * pauses until that playback ends so the assistant cannot hear itself.
   */
  externalSpeechActive?: boolean;
  /**
   * Keep microphone capture paused briefly after external speaker playback
   * ends. This lets acoustic echo and the final audio frame drain before the
   * surface resumes listening. Defaults to immediate resume.
   */
  externalSpeechReleaseDelayMs?: number;
  /** Reports the exact client turn as soon as a captured utterance is accepted. */
  onTurnStart?: (turnId: string) => void;
  /** Reports the exact client turn after the assistant has finished replying. */
  onTurnComplete?: (turnId: string) => void;
  /** Reports a terminal turn failure separately from successful completion. */
  onTurnError?: (turnId: string, error: Error) => void;
  /**
   * Lets an application consume admitted speech without starting the general
   * Agent turn. Return true only after the application accepted the request,
   * and "ignored" when it judged that the words were not meant for it.
   */
  onAdmittedSpeech?: (
    context: VoiceAdmittedSpeechContext,
  ) => Promise<boolean | "ignored"> | boolean | "ignored";
}

export interface VoiceConversationTurn {
  id: string;
  userText: string;
  assistantText: string;
  awaitingTranscript: boolean;
}

/** A rich-output artifact the assistant produced for this voice turn. */
export type VisualKind = "html" | "image";
export interface VisualArtifact {
  /** Workspace-relative path, fetched via /api/files (session-scoped). */
  path: string;
  kind: VisualKind;
}

/**
 * Assemble the files for one spoken turn: always the audio, plus a camera frame
 * when the camera is on and a frame is available. A failed/empty grab degrades
 * to audio-only so the turn still goes through. Exported for unit tests.
 */
export async function assembleTurnFiles(
  audio: File,
  cameraActive: boolean,
  grabFrame: () => Promise<File | null>,
): Promise<File[]> {
  if (!cameraActive) return [audio];
  const frame = await grabFrame();
  return frame ? [audio, frame] : [audio];
}

const AUDIO_EXT = /\.(wav|mp3|ogg|m4a|flac)$/i;

/** Safety net: if no reply audio shows up within this window after sending,
 *  return to listening. On-device ominix can thrash ASR↔TTS model reloads
 *  under memory pressure (tens of seconds each), so this is deliberately
 *  generous; cloud STT/TTS or more RAM would let us shrink it. */
const REPLY_TIMEOUT_MS = 90000;
/** How long the "frame sent to the AI" thumbnail lingers before auto-hiding. */
const SENT_FRAME_TTL_MS = 12000;
/** A recorder with no real microphone behind it can deliver noise for ever, and
 *  every recording is a recognition request on the learner's own key. This many
 *  recordings in a row without a word, however long each one is, end voice mode.
 *  So does the same number inside the window when some held words that were not
 *  meant for the application: noise can be recognized as words. */
const MAX_RECORDINGS_WITHOUT_SPEECH = 4;
const WITHOUT_SPEECH_WINDOW_MS = 30_000;
const LISTENING_VAD_OPTIONS = {
  // Keep normal listening on the capture layer's noise-resistant baseline.
  // A production `/learn` false trigger contained only seven v5-positive
  // frames (224ms): the previous 0.5/220ms override admitted it, while the
  // baseline below rejects it without coming close to rejecting real speech.
  positiveSpeechThreshold: 0.6,
  negativeSpeechThreshold: 0.4,
  minSpeechMs: 300,
  redemptionMs: 700,
};
const THINKING_INTERRUPT_VAD_OPTIONS = {
  positiveSpeechThreshold: 0.75,
  negativeSpeechThreshold: 0.55,
  minSpeechMs: 700,
  redemptionMs: 650,
};
const SPEAKING_INTERRUPT_VAD_OPTIONS = {
  positiveSpeechThreshold: 0.68,
  negativeSpeechThreshold: 0.48,
  minSpeechMs: 620,
  redemptionMs: 700,
};

/** Find the most recent unplayed assistant audio from threads. Exported for unit tests. */
export function pickFreshAudio(
  threads: Thread[],
  played: Set<string>,
): { path: string; text: string } | null {
  for (let i = threads.length - 1; i >= 0; i--) {
    const t = threads[i];
    const asst = t.responses.filter((m: ThreadMessage) => m.role === "assistant");
    for (let j = asst.length - 1; j >= 0; j--) {
      const audio = asst[j].files.find((f) => AUDIO_EXT.test(f.path));
      if (audio && !played.has(audio.path)) {
        return { path: audio.path, text: asst[j].text };
      }
    }
  }
  return null;
}

/** Collect ALL unplayed assistant audio in chronological order (oldest first).
 *  Used for sentence-streamed replies: one turn emits several audio files that
 *  must play in arrival order. Exported for unit tests. */
export function collectFreshAudio(
  threads: Thread[],
  played: Set<string>,
  ignoredThreadIds: Set<string> = new Set(),
): { path: string; text: string }[] {
  return collectFreshAudioWithTurnIds(threads, played, ignoredThreadIds).map(
    ({ path, text }) => ({ path, text }),
  );
}

export function collectFreshAudioWithTurnIds(
  threads: Thread[],
  played: Set<string>,
  ignoredThreadIds: Set<string> = new Set(),
): { path: string; text: string; turnId: string }[] {
  const out: { path: string; text: string; turnId: string }[] = [];
  for (let i = 0; i < threads.length; i++) {
    if (ignoredThreadIds.has(threads[i].id)) continue;
    const asst = threads[i].responses.filter(
      (m: ThreadMessage) => m.role === "assistant",
    );
    for (let j = 0; j < asst.length; j++) {
      for (const f of asst[j].files) {
        if (AUDIO_EXT.test(f.path) && !played.has(f.path)) {
          out.push({ path: f.path, text: asst[j].text, turnId: threads[i].id });
        }
      }
    }
  }
  return out;
}

export function buildVoiceTurns(
  threads: Thread[],
  baseline = 0,
  liveTranscripts: ReadonlyMap<string, string> = new Map(),
  provisionalTurnIds: readonly string[] = [],
): VoiceConversationTurn[] {
  const visibleThreads = threads
    .slice(baseline)
    .filter((thread) => !thread.backgroundChild);
  const canonicalIds = new Set<string>();
  const canonicalTurns = visibleThreads.map((thread) => {
    canonicalIds.add(thread.id);
    if (thread.turnId) canonicalIds.add(thread.turnId);
    const assistants: ThreadMessage[] = [
      ...thread.responses.filter((m) => m.role === "assistant"),
      ...(thread.pendingAssistant ? [thread.pendingAssistant] : []),
    ];
    const assistantText = stripVisualMarker(
      [...assistants].reverse().find((m) => m.text.trim().length > 0)?.text ?? "",
    );
    const userText = stripLearningContext(
      liveTranscripts.get(thread.id) ??
        (thread.turnId ? liveTranscripts.get(thread.turnId) : undefined) ??
        thread.userMsg.text,
    );
    const awaitingTranscript =
      userText.length === 0 &&
      thread.userMsg.files.some((f) => AUDIO_EXT.test(f.path));
    return {
      id: thread.id,
      userText,
      assistantText,
      awaitingTranscript,
    };
  });
  const provisionalTurns = provisionalTurnIds
    .filter((turnId) => !canonicalIds.has(turnId))
    .map((turnId) => {
      const userText = stripLearningContext(liveTranscripts.get(turnId) ?? "");
      return {
        id: turnId,
        userText,
        assistantText: "",
        awaitingTranscript: userText.length === 0,
      };
    });
  return [...canonicalTurns, ...provisionalTurns];
}

const HTML_EXT = /\.html?$/i;
const VISUAL_IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;
/** Mirror of the backend in-band marker `[[VISUAL:kind|brief]]`. */
const VISUAL_MARKER = /\[\[VISUAL:(html|illustrated|image|infographic)\|([^\]]*)\]\]/;
/** Safety net: clear the "generating" state if no artifact arrives in time. */
const VISUAL_TIMEOUT_MS = 90000;

/** Whether the assistant reply carries an in-band visual marker. */
export function hasVisualMarker(text: string): boolean {
  const m = VISUAL_MARKER.exec(text);
  return m !== null && m[2].trim().length > 0;
}

/** Strip a trailing `[[VISUAL:...]]` marker so it isn't shown to the user. */
export function stripVisualMarker(text: string): string {
  const i = text.indexOf("[[VISUAL:");
  return i >= 0 ? text.slice(0, i).trimEnd() : text;
}

/**
 * UPCR-2026-025: whether a `crew:voice_exit` event should be acted on. It must
 * target THIS voice session AND carry a turn id we have not already consumed —
 * guarding against ledger replays / duplicate events (re-delivered on reconnect)
 * re-triggering navigation for an already-handled turn. Exported for unit tests.
 */
export function shouldHandleExitEvent(
  detail: { sessionId?: string; turnId?: string } | undefined,
  sessionId: string,
  consumed: Set<string>,
): boolean {
  if (!detail || detail.sessionId !== sessionId) return false;
  const turnId = typeof detail.turnId === "string" ? detail.turnId : "";
  if (turnId && consumed.has(turnId)) return false;
  return true;
}

export function shouldHandleNoSpeechEvent(
  detail: { sessionId?: string; topic?: string; threadId?: string; turnId?: string } | undefined,
  sessionId: string,
  topic: string | undefined,
  activeTurnId: string | null,
): boolean {
  if (!detail || detail.sessionId !== sessionId) return false;
  if ((detail.topic ?? undefined) !== (topic ?? undefined)) return false;
  const eventTurnId = detail.threadId ?? detail.turnId ?? "";
  return activeTurnId === null || eventTurnId === activeTurnId;
}

/**
 * UPCR-2026-025: whether a farewell clip is still actively playing or queued —
 * i.e. the goodbye may still be heard, so navigation must wait for the
 * drainQueue grace-timer rather than be forced by the fallback timer. Note this
 * deliberately does NOT treat `thinking` as active: a turn that produced NO
 * farewell audio sits in `thinking`, and the fallback must still leave there.
 * Exported for unit tests.
 */
export function farewellAudioActive(
  playing: boolean,
  queueLength: number,
  state: VoiceState,
): boolean {
  return playing || queueLength > 0 || state === "speaking";
}

/** Collect ALL unseen assistant visual artifacts (image/HTML) in order. */
export function collectFreshVisuals(
  threads: Thread[],
  seen: Set<string>,
  ignoredThreadIds: Set<string> = new Set(),
): VisualArtifact[] {
  const out: VisualArtifact[] = [];
  for (let i = 0; i < threads.length; i++) {
    if (ignoredThreadIds.has(threads[i].id)) continue;
    const asst = threads[i].responses.filter(
      (m: ThreadMessage) => m.role === "assistant",
    );
    for (let j = 0; j < asst.length; j++) {
      for (const f of asst[j].files) {
        if (seen.has(f.path)) continue;
        if (HTML_EXT.test(f.path)) out.push({ path: f.path, kind: "html" });
        else if (VISUAL_IMAGE_EXT.test(f.path))
          out.push({ path: f.path, kind: "image" });
      }
    }
  }
  return out;
}

export function useVoiceConversation(
  sessionId: string,
  historyTopic?: string,
  /** UPCR-2026-025: called to leave the voice screen (e.g. navigate('/')) when
   *  the user expresses an exit intent — invoked AFTER the farewell audio. */
  onExit?: () => void,
  options?: VoiceConversationOptions,
): VoiceConversation {
  const buildTurnText = options?.buildTurnText;
  const getAdditionalTurnFiles = options?.getAdditionalTurnFiles;
  const captureUtteranceOptionsRef = useRef(options?.captureUtteranceOptions);
  useEffect(() => {
    captureUtteranceOptionsRef.current = options?.captureUtteranceOptions;
  }, [options?.captureUtteranceOptions]);
  const utteranceOptionsRef = useRef<VoiceUtteranceOptions | null>(null);
  const [selectionTurnPending, setSelectionTurnPending] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  const [onlyNoise, setOnlyNoise] = useState(false);
  const withoutSpeechAtRef = useRef<number[]>([]);
  const withoutSpeechInARowRef = useRef(0);
  const captureUtteranceContext = useCallback(() => {
    utteranceOptionsRef.current = captureUtteranceOptionsRef.current?.() ?? null;
  }, []);
  const shouldIncludeCameraFrame = options?.shouldIncludeCameraFrame;
  const playReplyAudio = options?.playReplyAudio !== false;
  const externalSpeechActive = options?.externalSpeechActive === true;
  const externalSpeechReleaseDelayMs = Math.max(
    0,
    options?.externalSpeechReleaseDelayMs ?? 0,
  );
  const onTurnStart = options?.onTurnStart;
  const onTurnComplete = options?.onTurnComplete;
  const onTurnError = options?.onTurnError;
  const onAdmittedSpeech = options?.onAdmittedSpeech;
  const allowHesitationAdmission = options?.allowHesitationAdmission === true;
  const threads = useRenderThreads(sessionId, historyTopic);
  const capture = useVoiceCapture();
  // Destructure the STABLE function refs (useVoiceCapture returns a fresh
  // object each render, but start/stop are useCallback([])-stable). Depending
  // on `capture` the object would churn identity every render and make the
  // unmount effect below tear the VAD down on every re-render.
  const captureStart = capture.start;
  const captureStop = capture.stop;
  const captureError = capture.error;
  const captureGetError = capture.getError;
  const captureActive = capture.capturing;
  const camera = useCameraFrame();
  // Stable fns (useCallback([])); the object identity churns each render.
  const cameraStart = camera.start;
  const cameraStop = camera.stop;
  const cameraGrab = camera.grabFrame;
  const cameraActive = camera.active;
  const cameraStream = camera.stream;
  const cameraError = camera.error;
  const cameraSettings = camera.settings;
  const updateCameraSettings = camera.updateSettings;
  const resetCameraSettings = camera.resetSettings;
  const [state, setState] = useState<VoiceState>("idle");
  const [startupDetail, setStartupDetail] = useState<string | null>(null);
  const [privateAsrError, setPrivateAsrError] = useState<string | null>(null);
  const [lastAssistantText, setLastAssistantText] = useState("");
  const [provisionalTurnIds, setProvisionalTurnIds] = useState<readonly string[]>(
    [],
  );
  const transcriptSnapshot = useSyncExternalStore(
    VoiceTranscriptStore.subscribe,
    () => VoiceTranscriptStore.getSnapshot(sessionId, historyTopic),
    () => VoiceTranscriptStore.getSnapshot(sessionId, historyTopic),
  );
  const [visual, setVisual] = useState<VisualArtifact | null>(null);
  const [generating, setGenerating] = useState(false);
  const [exiting, setExiting] = useState(false);

  // Rich output: artifacts already surfaced (so re-renders / re-entry don't
  // re-show them), the `turn_id` of the visual currently shown as "generating"
  // (#1477 — so only THAT turn's failure / artifact clears the placeholder, not
  // a stale sibling turn's), and a safety timer to clear a stuck state.
  const seenVisualsRef = useRef<Set<string>>(new Set());
  const generatingTurnRef = useRef<string | null>(null);
  const generatingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Read camera-on inside the stable send callback without re-creating it.
  const cameraActiveRef = useRef(false);
  useLayoutEffect(() => { cameraActiveRef.current = cameraActive; });

  // The exact frame last sent to the AI, as an object URL (for the bottom
  // thumbnail). We own the URL's lifetime: revoke on replace / hide / unmount.
  const [lastSentFrameUrl, setLastSentFrameUrl] = useState<string | null>(null);
  const lastSentFrameUrlRef = useRef<string | null>(null);
  const sentFrameTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearSentFrame = useCallback(() => {
    clearTimeout(sentFrameTimerRef.current);
    if (lastSentFrameUrlRef.current) {
      URL.revokeObjectURL(lastSentFrameUrlRef.current);
      lastSentFrameUrlRef.current = null;
    }
    setLastSentFrameUrl(null);
  }, []);

  const showSentFrame = useCallback(
    (frame: File) => {
      if (typeof URL.createObjectURL !== "function") return;
      clearTimeout(sentFrameTimerRef.current);
      if (lastSentFrameUrlRef.current) {
        URL.revokeObjectURL(lastSentFrameUrlRef.current);
      }
      const url = URL.createObjectURL(frame);
      lastSentFrameUrlRef.current = url;
      setLastSentFrameUrl(url);
      sentFrameTimerRef.current = setTimeout(clearSentFrame, SENT_FRAME_TTL_MS);
    },
    [clearSentFrame],
  );
  const captureCurrentFrame = useCallback(async (): Promise<File | null> => {
    if (!cameraActiveRef.current) return null;
    const frame = await cameraGrab();
    if (frame) showSentFrame(frame);
    return frame;
  }, [cameraGrab, showSentFrame]);

  const playedPathsRef = useRef<Set<string>>(new Set());
  const ignoredTurnIdsRef = useRef<Set<string>>(new Set());
  const activeTurnIdRef = useRef<string | null>(null);
  const speechInterruptArmedRef = useRef(false);
  // Which callback/threshold set the single live MicVAD is currently using.
  // A streamed reply can contain dozens of audio files; keep the `speaking`
  // capture mode across clip boundaries instead of re-running captureStart()
  // for every file.
  const captureModeRef = useRef<"listening" | "thinking" | "speaking" | null>(null);
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stateRef = useRef<VoiceState>("idle");
  useLayoutEffect(() => { stateRef.current = state; });
  const externalSpeechActiveRef = useRef(externalSpeechActive);
  const previousExternalSpeechActiveRef = useRef(false);
  const externalSpeechReleaseTimerRef = useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);
  const externalSpeechResumeAtRef = useRef(0);
  // Latest threads, for reading inside stable callbacks without churning deps.
  const threadsRef = useRef(threads);
  useLayoutEffect(() => { threadsRef.current = threads; });
  // Thread count when this voice session started; used to suppress showing the
  // PREVIOUS turn's question/answer until a new turn happens this session.
  const turnBaselineRef = useRef(0);
  const [turnBaseline, setTurnBaseline] = useState(0);

  // Sentence-streamed reply audio: a FIFO queue of workspace-relative paths to
  // play in order, a "currently playing" flag, and a grace timer used to wait
  // for late sentences before returning to listening.
  const audioQueueRef = useRef<string[]>([]);
  const audioTurnByPathRef = useRef<Map<string, string>>(new Map());
  const speakingTurnIdRef = useRef<string | null>(null);
  const playingPathRef = useRef<string | null>(null);
  const playingRef = useRef(false);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Drain-loop supersession token. interrupt()/stop() bump it after clearing
  // the queue; a drain loop whose generation no longer matches was superseded
  // mid-clip (its playOne resolved via stopAudio) and must NOT schedule the
  // return-to-listening grace timer — the interrupt path has already chosen
  // the next state, and a stale 1.5s timer could otherwise catch the user's
  // follow-up turn in `thinking` and knock it back to listening.
  const drainGenRef = useRef(0);

  // Voice exit intent (UPCR-2026-025): a `crew:voice_exit` DOM event sets
  // `exitPendingRef`; the drainQueue grace-timer then leaves /voice AFTER the
  // farewell audio finishes (so the goodbye is heard). `exitedRef` guards the
  // one-shot teardown; `exitFallbackTimerRef` is a safety net for a missing /
  // late farewell. `onExitRef` holds the latest navigation callback;
  // `performExitRef` breaks the cycle with `stop` (set after `stop` each render).
  const exitPendingRef = useRef(false);
  const exitedRef = useRef(false);
  const exitFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Turn ids whose `voice/exit` we've already acted on — dedups ledger replays /
  // duplicate events so a stale exit can't re-trigger navigation.
  const consumedExitTurnsRef = useRef<Set<string>>(new Set());
  const onExitRef = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => { onExitRef.current = onExit; });
  const performExitRef = useRef<() => void>(() => {});

  // Cancellation token for start()'s async bridge-connect wait (same idiom
  // as use-voice-capture's startGenRef). stop() bumps it; start() re-checks
  // after every await, so leaving /voice mid-poll can never reach
  // beginListening() after teardown — that re-acquired the microphone under
  // a fresh VAD generation nothing tears down (post-unmount mic leak).
  const startGenRef = useRef(0);
  const asrRouteRef = useRef<AsrRoute>("unavailable");
  const cloudAsrAvailableRef = useRef(false);
  const cloudAsrRequestsRef = useRef(new Set<AbortController>());
  const privateAsrRef = useRef<PrivateAsrClient | null>(null);
  const privateAsrRecoveryRef = useRef<Promise<boolean> | null>(null);
  const recoverPrivateAsrRef = useRef<(
    failed: PrivateAsrClient,
    error: unknown,
    generation: number,
  ) => Promise<boolean>>(async () => false);

  // Private ASR reserves the single remote worker before the browser VAD is
  // initialized. If VAD/ONNX startup fails, release that reservation
  // immediately; otherwise a failed browser can leave the only worker busy
  // until the session TTL expires.
  useEffect(() => {
    if (!captureError || captureActive) return;
    const privateAsr = privateAsrRef.current;
    if (!privateAsr) return;
    privateAsrRef.current = null;
    privateAsr.setConnectionErrorHandler(undefined);
    void privateAsr.stop();
  }, [captureActive, captureError]);

  // Stable refs that break the circular dependency between beginListening ↔
  // drainQueue. Each stores itself into its own ref every render.
  const beginListeningRef = useRef<(
    options?: { deferReady?: boolean },
  ) => Promise<boolean>>(async () => false);
  const requestListeningResumeRef = useRef<() => void>(() => {});
  const beginBargeInRef = useRef<() => Promise<void>>(async () => {});
  const sendUtteranceRef = useRef<
    (
      wav: Blob,
      includeCamera?: boolean,
      privateTranscript?: string,
    ) => Promise<void>
  >(async () => {});
  const drainQueueRef = useRef<() => Promise<void>>(async () => {});
  const bargeInCandidateRef = useRef<{
    mode: "thinking" | "speaking";
    supersedesTurnId?: string;
    oldRenderTurnId?: string;
    pausedAudioPath?: string;
    pausedAudioTurnId?: string;
  } | null>(null);

  const releaseAudio = useCallback(() => {
    stopAudio();
  }, []);

  const restoreBargeInCandidate = useCallback(() => {
    const candidate = bargeInCandidateRef.current;
    bargeInCandidateRef.current = null;
    speechInterruptArmedRef.current = false;
    if (!candidate) {
      void beginListeningRef.current();
      return;
    }
    if (candidate.mode === "speaking" && candidate.pausedAudioPath) {
      stateRef.current = "speaking";
      setState("speaking");
      // `stopAudio()` resolves the old drain asynchronously. Wait until its
      // finally block drops `playingRef` and removes the just-paused path,
      // then reinsert that sentence at the head and restart it from 0.
      void (async () => {
        while (playingRef.current) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        audioQueueRef.current.unshift(candidate.pausedAudioPath as string);
        if (candidate.pausedAudioTurnId) {
          audioTurnByPathRef.current.set(
            candidate.pausedAudioPath as string,
            candidate.pausedAudioTurnId,
          );
        }
        await drainQueueRef.current();
      })();
      return;
    }
    stateRef.current = candidate.mode;
    setState(candidate.mode);
    void beginBargeInRef.current();
  }, []);

  const forgetRecordingsWithoutSpeech = useCallback(() => {
    withoutSpeechAtRef.current = [];
    withoutSpeechInARowRef.current = 0;
  }, []);

  /** Voice ends because of the microphone; the reason is in the capture error or `onlyNoise`. */
  const endOnMicrophoneFailure = useCallback(() => {
    captureModeRef.current = null;
    void captureStop();
    setStartupDetail(null);
    stateRef.current = "error";
    setState("error");
  }, [captureStop]);

  /**
   * A recording held nothing for the application: listen again, unless that is
   * all the microphone gives. `words` are what was recognized in it, if anything.
   */
  const resumeWithoutSpeech = useCallback((words = "", resume = restoreBargeInCandidate) => {
    if (!bargeInCandidateRef.current) {
      setAnswering(false);
      const now = Date.now();
      withoutSpeechAtRef.current = [...withoutSpeechAtRef.current, now]
        .filter((at) => now - at < WITHOUT_SPEECH_WINDOW_MS);
      // Words overheard in the room prove that the microphone works.
      withoutSpeechInARowRef.current = isMeaningfulVoiceTranscript(words) ? 0 : withoutSpeechInARowRef.current + 1;
      if (Math.max(withoutSpeechAtRef.current.length, withoutSpeechInARowRef.current) >= MAX_RECORDINGS_WITHOUT_SPEECH) {
        forgetRecordingsWithoutSpeech();
        setOnlyNoise(true);
        endOnMicrophoneFailure();
        return;
      }
    }
    resume();
  }, [endOnMicrophoneFailure, forgetRecordingsWithoutSpeech, restoreBargeInCandidate]);

  const requestTurnInterrupt = useCallback(
    (reason: string): boolean => {
      const activeClientMessageId = activeTurnIdRef.current;
      const pendingThread =
        (activeClientMessageId
          ? threadsRef.current.find((thread) => thread.id === activeClientMessageId)
          : undefined) ??
        threadsRef.current.find(
          (t) =>
            t.pendingAssistant !== null &&
            t.pendingAssistant.status === "streaming",
        );
      const turnId = pendingThread?.turnId ?? activeClientMessageId ?? pendingThread?.id ?? null;
      if (!turnId) return false;
      // Audio/reply bookkeeping keys on render-thread ids (the canonical user
      // cmid), whereas interrupt RPCs use the server's explicit turn id.
      const ignoredThreadId = pendingThread?.id ?? activeClientMessageId;
      if (ignoredThreadId) ignoredTurnIdsRef.current.add(ignoredThreadId);
      if (activeTurnIdRef.current === activeClientMessageId) {
        activeTurnIdRef.current = null;
      }
      void interruptActiveTurn({
        sessionId,
        historyTopic,
        turnId,
        reason,
      }).catch(() => {
        // Best-effort: local state has already moved on.
      });
      return true;
    },
    [historyTopic, sessionId],
  );

  const sendCapturedUtterance = useCallback(
    async (
      wav: Blob,
      includeCamera?: boolean,
      privateTranscript?: string,
    ) => {
      const generation = startGenRef.current;
      setSubmissionError(null);
      const context = utteranceOptionsRef.current ?? captureUtteranceOptionsRef.current?.();
      utteranceOptionsRef.current = null;
      setSelectionTurnPending(context?.contextKind === "selection");
      const getFiles = context?.getAdditionalTurnFiles ?? getAdditionalTurnFiles;
      const includeFrame = context?.shouldIncludeCameraFrame ?? shouldIncludeCameraFrame;
      const buildText = context?.buildTurnText ?? buildTurnText;
      const admitSpeech = context?.onAdmittedSpeech ?? onAdmittedSpeech;
      const turnStart = context?.onTurnStart ?? onTurnStart;
      const allowHesitation = context?.allowHesitationAdmission ?? allowHesitationAdmission;
      const candidate = bargeInCandidateRef.current;
      if (!candidate) {
        // Reserve the local voice surface while upload + ASR admission run.
        // This is not a visible/provisional turn: `onTurnStart` still waits
        // for admitted speech, while /learn can prevent a text turn from
        // racing the eventual atomic voice commit on the same session.
        stateRef.current = "thinking";
        setState("thinking");
        setAnswering(false);
      }
      try {
        const turnId = createRequestId();
        const file = new File([wav], "utterance.wav", { type: "audio/wav" });
        const clientTiming: LearningClientTiming = {
          submitted_at_epoch_ms: Date.now(),
        };
        const recognizeCloud = async () => {
          const controller = new AbortController();
          cloudAsrRequestsRef.current.add(controller);
          const timeout = setTimeout(() => controller.abort(), 35_000);
          clientTiming.voice_admission_started_at_epoch_ms = Date.now();
          try { return await transcribeCloudSpeech(wav, controller.signal); }
          finally {
            clearTimeout(timeout);
            cloudAsrRequestsRef.current.delete(controller);
            clientTiming.voice_admission_completed_at_epoch_ms = Date.now();
          }
        };
        // When the camera is on, attach the current frame so the turn is a
        // video call (audio + image); the server transcribes the audio and the
        // VLM sees the frame. Degrades to audio-only on a failed grab.
        const cameraRequested = includeCamera ?? cameraActiveRef.current;
        const cameraAllowed = includeFrame?.() ?? true;
        let applicationTranscript = privateTranscript?.trim();
        const cloudAsr = asrRouteRef.current === "cloud" && !applicationTranscript;
        if (!admitSpeech && cloudAsr) {
          const result = await recognizeCloud();
          if (generation !== startGenRef.current) return;
          if (result.status === "no_speech" || !result.transcript.trim()) { resumeWithoutSpeech(); return; }
          applicationTranscript = result.transcript.trim();
        }
        if (applicationTranscript && !allowHesitation && !isMeaningfulVoiceTranscript(applicationTranscript)) {
          resumeWithoutSpeech();
          return;
        }
        const applicationAdmission = Boolean(applicationTranscript && admitSpeech);
        const admissionSupported =
          Boolean(admitSpeech) && (cloudAsr || applicationAdmission);
        const directAdmission = admissionSupported && Boolean(admitSpeech);
        let admission: Awaited<ReturnType<typeof admitVoiceMessage>> | undefined;
        let capturedFiles: File[];
        let additionalFiles: File[];
        let files: File[];
        let paths: string[];
        // Snapshot the routing profile once for the complete upload. The
        // question card must later fetch a camera frame from this same owner,
        // even if the globally selected profile changes meanwhile.
        const mediaProfileId = await ensureSelectedProfileId() ?? undefined;
        if (generation !== startGenRef.current) return;

        if (directAdmission) {
          // Camera capture and selection snapshot preparation can run while
          // the server uploads/transcribes audio. Neither is needed by ASR.
          const framePromise = cameraRequested && cameraAllowed
            ? (() => {
                clientTiming.camera_capture_started_at_epoch_ms = Date.now();
                return cameraGrab().finally(() => {
                  clientTiming.camera_capture_completed_at_epoch_ms = Date.now();
                });
              })()
            : Promise.resolve<File | null>(null);
          const additionalFilesPromise = Promise.resolve(
            getFiles?.() ?? [],
          );
          // Attach rejection handlers while cloud recognition is in flight.
          void Promise.allSettled([framePromise, additionalFilesPromise]);
          if (cloudAsr) {
            const result = await recognizeCloud();
            if (generation !== startGenRef.current) return;
            if (result.status === "no_speech" || !result.transcript.trim()
              || (!allowHesitation && !isMeaningfulVoiceTranscript(result.transcript))) {
              resumeWithoutSpeech();
              return;
            }
            applicationTranscript = result.transcript.trim();
          }
          let audioPath: string | undefined;
          if (applicationTranscript) {
            admission = {
              status: "speech",
              admissionId: `${cloudAsr ? "cloud-asr" : "private-asr"}:${turnId}`,
              transcript: applicationTranscript,
              turnId,
            };
          } else {
            clientTiming.audio_upload_started_at_epoch_ms = Date.now();
            [audioPath] = await uploadFiles([file], "recording");
            clientTiming.audio_upload_completed_at_epoch_ms = Date.now();
            if (!audioPath) throw new Error("Voice audio upload returned no path");
            clientTiming.voice_admission_started_at_epoch_ms = Date.now();
            try {
              admission = await admitVoiceMessage({
                sessionId, historyTopic, text: "", media: [audioPath], clientMessageId: turnId, liveVideo: false,
              });
            } catch (error) {
              if (generation !== startGenRef.current) return;
              if (!cloudAsrAvailableRef.current) throw error;
              const result = await recognizeCloud();
              if (generation !== startGenRef.current) return;
              markPrivateAsrFailed();
              asrRouteRef.current = "cloud";
              applicationTranscript = result.transcript.trim();
              audioPath = undefined; // Do not attach the abandoned admission upload.
              admission = result.status === "no_speech" || !applicationTranscript
                ? { status: "no_speech", turnId }
                : { status: "speech", admissionId: `cloud-asr:${turnId}`, transcript: applicationTranscript, turnId };
            }
            clientTiming.voice_admission_completed_at_epoch_ms = Date.now();
          }
          if (admission.status === "no_speech") {
            // Capture may already be in flight, but a rejected utterance must
            // never upload an otherwise unused camera/selection image.
            void Promise.allSettled([framePromise, additionalFilesPromise]);
            resumeWithoutSpeech();
            return;
          }
          const [frame, preparedAdditionalFiles] = await Promise.all([
            framePromise,
            additionalFilesPromise,
          ]);
          capturedFiles = applicationTranscript
            ? (frame ? [frame] : [])
            : (frame ? [file, frame] : [file]);
          additionalFiles = preparedAdditionalFiles;
          const contextFiles = [...(frame ? [frame] : []), ...additionalFiles];
          clientTiming.camera_media_bytes = frame?.size;
          clientTiming.media_upload_started_at_epoch_ms = Date.now();
          const contextPaths = contextFiles.length > 0
            ? await uploadFiles(contextFiles, "recording")
            : [];
          clientTiming.media_upload_completed_at_epoch_ms = Date.now();
          files = [...capturedFiles, ...additionalFiles];
          paths = audioPath ? [audioPath, ...contextPaths] : contextPaths;
        } else {
          if (cameraRequested && cameraAllowed) {
            clientTiming.camera_capture_started_at_epoch_ms = Date.now();
          }
          if (!applicationTranscript) throw new Error(tr("请先配置自己的语音输入服务，可继续打字。"));
          const frame = cameraRequested && cameraAllowed ? await cameraGrab() : null;
          capturedFiles = frame ? [frame] : [];
          if (cameraRequested && cameraAllowed) {
            clientTiming.camera_capture_completed_at_epoch_ms = Date.now();
          }
          additionalFiles = await getFiles?.() ?? [];
          files = [...capturedFiles, ...additionalFiles];
          clientTiming.camera_media_bytes = capturedFiles.find(
            (candidateFile) => candidateFile.type.startsWith("image/"),
          )?.size;
          clientTiming.media_upload_started_at_epoch_ms = Date.now();
          paths = files.length ? await uploadFiles(files, "recording") : [];
          clientTiming.media_upload_completed_at_epoch_ms = Date.now();
        }
        if (generation !== startGenRef.current) return;
        // Only an actual camera capture is a live frame. A selection snapshot
        // supplied by /learn is additional context, not a camera image.
        const sentFrame = capturedFiles.find((f) => f.type.startsWith("image/"));
        const additionalMediaPaths = paths.slice(capturedFiles.length);
        let turnFailed = false;
        const onVoiceTurnError = (error: Error) => {
          turnFailed = true;
          onTurnError?.(turnId, error);
        };
        const onVoiceTurnComplete = () => {
          if (activeTurnIdRef.current === turnId) {
            activeTurnIdRef.current = null;
          }
          if (!playReplyAudio && stateRef.current === "thinking") {
            requestListeningResumeRef.current();
          }
          if (!turnFailed) onTurnComplete?.(turnId);
        };
        const beginCommittedVoiceTurn = () => {
          setProvisionalTurnIds((current) =>
            current.includes(turnId) ? current : [...current, turnId],
          );
          activeTurnIdRef.current = turnId;
          stateRef.current = "thinking";
          setState("thinking");
          turnStart?.(turnId);
        };
        const armReplyTimeout = () => {
          forgetRecordingsWithoutSpeech();
          void beginBargeInRef.current();
          clearTimeout(replyTimerRef.current);
          replyTimerRef.current = setTimeout(() => {
            if (stateRef.current === "thinking") {
              void beginListeningRef.current();
            }
          }, REPLY_TIMEOUT_MS);
        };

        if (!admissionSupported) {
          if (generation !== startGenRef.current) return;
          const sentFrameIndex = sentFrame ? files.indexOf(sentFrame) : -1;
          const currentFramePath =
            sentFrameIndex >= 0 ? paths[sentFrameIndex] : undefined;
          const text =
            buildText?.({
              sessionId,
              turnId,
              mediaPaths: paths,
              currentFramePath,
              mediaProfileId,
              additionalMediaPaths,
            }) ?? "";

          if (sentFrame) showSentFrame(sentFrame);
          if (candidate?.oldRenderTurnId) {
            ignoredTurnIdsRef.current.add(candidate.oldRenderTurnId);
          }
          bargeInCandidateRef.current = null;
          if (candidate) {
            drainGenRef.current++;
            releaseAudio();
          }
          audioQueueRef.current = [];
          audioTurnByPathRef.current.clear();
          speakingTurnIdRef.current = null;
          if (candidate?.supersedesTurnId) {
            await interruptActiveTurn({
              sessionId,
              historyTopic,
              turnId: candidate.supersedesTurnId,
              reason: "legacy voice barge-in",
            });
          }
          beginCommittedVoiceTurn();
          setAnswering(true);
          sendMessage({
            sessionId,
            historyTopic,
            text: [applicationTranscript, text].filter(Boolean).join("\n"),
            media: paths,
            clientMessageId: turnId,
            liveVideo: sentFrame !== undefined,
            onError: onVoiceTurnError,
            onComplete: onVoiceTurnComplete,
          });
          armReplyTimeout();
          return;
        }

        if (!admission) {
          clientTiming.voice_admission_started_at_epoch_ms = Date.now();
          admission = await admitVoiceMessage({
            sessionId,
            historyTopic,
            text: "",
            media: paths,
            clientMessageId: turnId,
            liveVideo: sentFrame !== undefined,
          });
          clientTiming.voice_admission_completed_at_epoch_ms = Date.now();
        }
        if (admission.status === "no_speech") {
          resumeWithoutSpeech();
          return;
        }
        if (!allowHesitation && !isMeaningfulVoiceTranscript(admission.transcript)) {
          resumeWithoutSpeech();
          return;
        }
        if (generation !== startGenRef.current) return;
        const sentFrameIndex = sentFrame ? files.indexOf(sentFrame) : -1;
        const currentFramePath =
          sentFrameIndex >= 0 ? paths[sentFrameIndex] : undefined;
        const text =
          buildText?.({
            sessionId,
            turnId,
            mediaPaths: paths,
            currentFramePath,
            mediaProfileId,
            additionalMediaPaths,
          }) ?? "";
        // Admission is the hard boundary: only proven speech becomes visible
        // or gains authority to interrupt the old turn. Hidden Learn context
        // and camera frames are assembled only after this point.
        if (sentFrame) showSentFrame(sentFrame);
        if (candidate?.oldRenderTurnId) {
          ignoredTurnIdsRef.current.add(candidate.oldRenderTurnId);
        }
        bargeInCandidateRef.current = null;
        // A reply that was still `thinking` when the learner began speaking
        // can start local playback while upload/ASR admission is in flight.
        // Once speech is admitted, supersede that drain as well as a reply
        // that was already speaking when capture began. Otherwise the old
        // sentence and its grace timer can leak into the new turn.
        if (candidate) {
          drainGenRef.current++;
          releaseAudio();
        }
        audioQueueRef.current = [];
        audioTurnByPathRef.current.clear();
        speakingTurnIdRef.current = null;
        beginCommittedVoiceTurn();
        if (admitSpeech) {
          try {
            const handled = await admitSpeech({
              sessionId,
              turnId,
              transcript: admission.transcript,
              admissionId: admission.admissionId,
              mediaPaths: paths,
              currentFramePath,
              mediaProfileId,
              additionalMediaPaths,
              clientTiming,
            });
            if (handled !== "ignored") forgetRecordingsWithoutSpeech();
            if (handled) {
              activeTurnIdRef.current = null;
              if (stateRef.current === "thinking") {
                const resume = () => requestListeningResumeRef.current();
                if (handled === "ignored") resumeWithoutSpeech(admission.transcript, resume);
                else resume();
              }
              return;
            }
            if (applicationTranscript) {
              throw new Error("Private ASR transcript was not handled by /learn");
            }
          } catch (cause) {
            const error = cause instanceof Error
              ? cause
              : new Error(String(cause));
            onVoiceTurnError(error);
            activeTurnIdRef.current = null;
            if (stateRef.current === "thinking") {
              requestListeningResumeRef.current();
            }
            return;
          }
        }
        // Only now is it sure that the words are answered: the application may
        // have judged that they were not meant for it.
        setAnswering(true);
        await commitAdmittedVoiceMessage(
          {
            sessionId,
            historyTopic,
            text,
            media: paths,
            clientMessageId: turnId,
            // #1478: this turn carries a live camera frame iff one was actually
            // attached (camera on + grab succeeded) — tell the server so it
            // treats the frame as a real-time view, never inferred from media.
            liveVideo: sentFrame !== undefined,
            onError: onVoiceTurnError,
            onComplete: onVoiceTurnComplete,
          },
          admission.admissionId,
          candidate?.supersedesTurnId,
        );
        armReplyTimeout();
      } catch (e) {
        if (generation !== startGenRef.current) return;
        console.error("[voice] upload/send failed", e);
        setSubmissionError(e instanceof Error ? e.message : tr("语音问题发送失败，请重试。"));
        const failedTurnId = activeTurnIdRef.current;
        if (failedTurnId) {
          setProvisionalTurnIds((current) =>
            current.filter((turnId) => turnId !== failedTurnId),
          );
        }
        if (candidate && bargeInCandidateRef.current) {
          restoreBargeInCandidate();
        } else {
          clearSentFrame();
          setState("error");
        }
      } finally {
        if (generation === startGenRef.current) {
          setSelectionTurnPending(false);
        }
      }
    },
    [
      allowHesitationAdmission,
      cameraGrab,
      getAdditionalTurnFiles,
      shouldIncludeCameraFrame,
      historyTopic,
      buildTurnText,
      onAdmittedSpeech,
      onTurnStart,
      onTurnComplete,
      onTurnError,
      playReplyAudio,
      sessionId,
      showSentFrame,
      clearSentFrame,
      releaseAudio,
      restoreBargeInCandidate,
      resumeWithoutSpeech,
      forgetRecordingsWithoutSpeech,
    ],
  );

  const finishCapturedUtterance = useCallback(
    async (wav: Blob, includeCamera?: boolean) => {
      const generation = startGenRef.current;
      setSelectionTurnPending(utteranceOptionsRef.current?.contextKind === "selection");
      const privateAsr = privateAsrRef.current;
      if (!privateAsr) {
        await sendUtteranceRef.current(wav, includeCamera);
        return;
      }
      if (!bargeInCandidateRef.current) {
        stateRef.current = "thinking";
        setState("thinking");
      }
      try {
        await privateAsr.setListening(false);
        const transcript = await privateAsr.commit();
        if (generation !== startGenRef.current) return;
        setPrivateAsrError(null);
        await sendUtteranceRef.current(wav, includeCamera, transcript);
      } catch (error) {
        if (generation !== startGenRef.current) return;
        if (cloudAsrAvailableRef.current) {
          // NativeAudioBridge emits complete WAV utterances even when RTC
          // disappears, so the SAME utterance can be replayed to cloud ASR.
          privateAsrRef.current = null;
          privateAsr.setConnectionErrorHandler(undefined);
          void privateAsr.stop();
          markPrivateAsrFailed();
          asrRouteRef.current = "cloud";
          setPrivateAsrError(null);
          await sendUtteranceRef.current(wav, includeCamera);
          return;
        }
        if (privateAsr.isNativeRtcActive() || nativeAudioCaptureAvailable()) {
          // The native or bridged stream cannot replay an utterance after its ASR
          // session fails. Rebuild it immediately and resume listening so the
          // next utterance works without toggling the microphone off and on.
          await recoverPrivateAsrRef.current(privateAsr, error, generation);
          setSelectionTurnPending(false);
          return;
        }
        const message = privateAsrErrorMessage(error);
        setPrivateAsrError(message);
        // Private ASR is an optional public-deployment transport. Preserve the
        // existing Octos audio admission as a per-utterance fallback.
        console.warn("[voice] private ASR failed; using Octos ASR fallback", error);
        await sendUtteranceRef.current(wav, includeCamera);
      }
    },
    [],
  );

  const beginBargeIn = useCallback(async () => {
    if (externalSpeechActiveRef.current) return;
    if (stateRef.current !== "thinking" && stateRef.current !== "speaking") return;
    const captureMode = stateRef.current;
    if (captureModeRef.current === captureMode) return;
    captureModeRef.current = captureMode;
    speechInterruptArmedRef.current = false;
    const vadOptions =
      captureMode === "speaking"
        ? SPEAKING_INTERRUPT_VAD_OPTIONS
        : THINKING_INTERRUPT_VAD_OPTIONS;
    const privateAsr = privateAsrRef.current;
    await privateAsr?.setListening(true).catch((error) => {
      console.warn("[voice] private ASR could not resume", error);
    });
    const bargeInGen = startGenRef.current;
    const captureReady = await captureStart(
      (wav: Blob) => {
        if (
          !speechInterruptArmedRef.current ||
          (stateRef.current !== "thinking" && stateRef.current !== "speaking")
        ) {
          return;
        }
        captureModeRef.current = null;
        void captureStop();
        void finishCapturedUtterance(wav);
      },
      {
        ...vadOptions,
        onSpeechStart: captureUtteranceContext,
        ...(privateAsr ? { getStream: privateAsr.getVadStream } : {}),
        onSpeechConfirmed: () => {
          if (
            speechInterruptArmedRef.current ||
            (stateRef.current !== "thinking" && stateRef.current !== "speaking")
          ) {
            return;
          }
          speechInterruptArmedRef.current = true;
          clearTimeout(replyTimerRef.current);
          clearTimeout(graceTimerRef.current);
          const activeClientMessageId = activeTurnIdRef.current;
          const pendingThread =
            (activeClientMessageId
              ? threadsRef.current.find((thread) => thread.id === activeClientMessageId)
              : undefined) ??
            threadsRef.current.find(
              (thread) =>
                thread.pendingAssistant !== null &&
                thread.pendingAssistant.status === "streaming",
            );
          const oldRenderTurnId =
            captureMode === "speaking"
              ? speakingTurnIdRef.current ?? pendingThread?.id
              : pendingThread?.id ?? activeClientMessageId ?? undefined;
          bargeInCandidateRef.current = {
            mode: captureMode,
            supersedesTurnId:
              pendingThread?.turnId ??
              activeClientMessageId ??
              speakingTurnIdRef.current ??
              undefined,
            oldRenderTurnId,
            pausedAudioPath:
              captureMode === "speaking"
                ? playingPathRef.current ?? undefined
                : undefined,
            pausedAudioTurnId:
              captureMode === "speaking"
                ? speakingTurnIdRef.current ?? undefined
                : undefined,
          };
          if (stateRef.current === "speaking") {
            drainGenRef.current++;
            releaseAudio();
          }
        },
        onVADMisfire: () => {
          utteranceOptionsRef.current = null;
          if (bargeInCandidateRef.current) {
            restoreBargeInCandidate();
          } else {
            speechInterruptArmedRef.current = false;
          }
        },
      },
    );
    if (captureReady === false && bargeInGen === startGenRef.current && captureGetError()) endOnMicrophoneFailure();
  }, [
    captureGetError,
    captureStart,
    captureStop,
    endOnMicrophoneFailure,
    finishCapturedUtterance,
    captureUtteranceContext,
    releaseAudio,
    restoreBargeInCandidate,
  ]);

  // Define beginListening and playReply with useCallback; each calls the other via its ref.

  const beginListening = useCallback(async (
    listeningOptions?: { deferReady?: boolean },
  ) => {
    const listeningGen = startGenRef.current;
    if (externalSpeechActiveRef.current) {
      // External narration (the teacher) is speaking — surface it as
      // "speaking", not "thinking" (issue #315).
      stateRef.current = "speaking";
      setState("speaking");
      return false;
    }
    setAnswering(false);
    captureModeRef.current = "listening";
    const privateAsr = privateAsrRef.current;
    const captureReady = await captureStart(
      (wav: Blob) => {
        // Ignore late utterances that land after we've left listening.
        if (stateRef.current !== "listening") return;
        captureModeRef.current = null;
        void captureStop();
        void finishCapturedUtterance(wav);
      },
      {
        ...LISTENING_VAD_OPTIONS,
        onSpeechStart: captureUtteranceContext,
        onVADMisfire: () => { utteranceOptionsRef.current = null; },
        ...(privateAsr ? { getStream: privateAsr.getVadStream } : {}),
      },
    );
    if (listeningGen !== startGenRef.current) return false;
    if (captureReady === false) {
      // Not left to the effect on the capture error: the same failure twice in a
      // row is the same text, which changes nothing it could react to.
      if (captureGetError()) endOnMicrophoneFailure();
      return false;
    }
    if (listeningOptions?.deferReady) return true;
    // Do not claim that the microphone is listening while the VAD model and
    // WASM runtime are still loading. Also keep the Agora track muted until
    // local speech admission is actually ready.
    stateRef.current = "listening";
    setState("listening");
    await privateAsr?.setListening(true).catch((error) => {
      console.warn("[voice] private ASR could not resume", error);
    });
    return true;
  }, [captureGetError, captureStart, captureStop, endOnMicrophoneFailure, finishCapturedUtterance, captureUtteranceContext]);

  const recoverPrivateAsr = useCallback(async (
    failed: PrivateAsrClient,
    error: unknown,
    generation: number,
  ): Promise<boolean> => {
    if (
      (!cloudAsrAvailableRef.current && !failed.isNativeRtcActive() && !nativeAudioCaptureAvailable()) ||
      generation !== startGenRef.current
    ) {
      return false;
    }
    if (privateAsrRecoveryRef.current) return privateAsrRecoveryRef.current;

    const recovery = (async () => {
      if (cloudAsrAvailableRef.current) {
        privateAsrRef.current = null;
        failed.setConnectionErrorHandler(undefined);
        void failed.stop();
        if (generation !== startGenRef.current) return false;
        markPrivateAsrFailed();
        asrRouteRef.current = "cloud";
        setStartupDetail(null);
        setPrivateAsrError(null);
        // Keep an utterance already captured by VAD; its callback will submit
        // the WAV to cloud ASR. Do not interrupt a pending application turn.
        return true;
      }
      const current = privateAsrRef.current;
      if (current && current !== failed && current.isReusable()) return true;
      if (current === failed) privateAsrRef.current = null;
      failed.setConnectionErrorHandler(undefined);
      void captureStop();
      await failed.stop();
      if (generation !== startGenRef.current) return false;

      setStartupDetail(tr("正在恢复语音识别…"));
      const replacement = new PrivateAsrClient((nextError: Error) => {
        void recoverPrivateAsrRef.current(
          replacement,
          nextError,
          startGenRef.current,
        );
      });
      privateAsrRef.current = replacement;
      try {
        await replacement.start();
        if (
          generation !== startGenRef.current
          || privateAsrRef.current !== replacement
        ) {
          await replacement.stop();
          return false;
        }
        setStartupDetail(null);
        setPrivateAsrError(tr("刚才没有识别清楚，语音识别已自动恢复，请再说一次。"));
        if (bargeInCandidateRef.current) {
          restoreBargeInCandidate();
          return true;
        }
        return beginListeningRef.current();
      } catch (recoveryError) {
        if (privateAsrRef.current === replacement) privateAsrRef.current = null;
        replacement.setConnectionErrorHandler(undefined);
        await replacement.stop();
        if (generation !== startGenRef.current) return false;
        setStartupDetail(null);
        setPrivateAsrError(privateAsrErrorMessage(recoveryError ?? error));
        stateRef.current = "error";
        setState("error");
        return false;
      }
    })();
    privateAsrRecoveryRef.current = recovery;
    try {
      return await recovery;
    } finally {
      if (privateAsrRecoveryRef.current === recovery) {
        privateAsrRecoveryRef.current = null;
      }
    }
  }, [captureStop, restoreBargeInCandidate]);

  const requestListeningResume = useCallback(() => {
    clearTimeout(externalSpeechReleaseTimerRef.current);
    const resume = () => {
      externalSpeechReleaseTimerRef.current = undefined;
      if (
        externalSpeechActiveRef.current ||
        activeTurnIdRef.current !== null ||
        (stateRef.current !== "thinking" && stateRef.current !== "speaking")
      ) {
        return;
      }
      void beginListeningRef.current();
    };
    const remainingMs = Math.max(
      0,
      externalSpeechResumeAtRef.current - Date.now(),
    );
    if (remainingMs > 0) {
      externalSpeechReleaseTimerRef.current = setTimeout(resume, remainingMs);
    } else {
      resume();
    }
  }, []);

  // Fetch + play ONE reply-audio file, resolving when playback ends. Does NOT
  // return to listening — `drainQueue` orchestrates ordering across sentences.
  const playOne = useCallback(
    async (path: string): Promise<void> => {
      try {
        // /api/files resolves workspace-relative paths only when scoped to a
        // session; pass ?session=<id> so the server can locate it.
        const fetchUrl = `${buildFileUrl(path)}?session=${encodeURIComponent(sessionId)}`;
        const resp = await fetch(fetchUrl, { headers: buildApiHeaders() });
        if (!resp.ok) {
          console.error("[voice] reply audio fetch failed", resp.status);
          return;
        }
        const blob = await resp.blob();
        stateRef.current = "speaking";
        setState("speaking");
        await beginBargeInRef.current();
        // Play through the autoplay-unlocked AudioContext (see audio-playback.ts);
        // resolve when playback ends, fails to start, OR decode/start throws —
        // otherwise a single bad clip wedges the queue in "speaking" forever.
        await new Promise<void>((resolve) => {
          playAudioBlob(blob, () => resolve())
            .then((started) => {
              if (!started) resolve();
            })
            .catch((e) => {
              console.error("[voice] reply playback failed", e);
              resolve();
            });
        });
      } catch (e) {
        console.error("[voice] reply playback failed", e);
      }
    },
    [sessionId],
  );

  // Play queued sentence audios in order. New sentences pushed during playback
  // are picked up by the loop. When the queue drains, wait a short grace window
  // for late sentences before returning to listening.
  const drainQueue = useCallback(async (): Promise<void> => {
    if (playingRef.current) return; // a drain loop is already running
    const drainGen = drainGenRef.current;
    playingRef.current = true;
    try {
      while (audioQueueRef.current.length > 0) {
        const next = audioQueueRef.current.shift() as string;
        playingPathRef.current = next;
        speakingTurnIdRef.current = audioTurnByPathRef.current.get(next) ?? null;
        await playOne(next);
        audioTurnByPathRef.current.delete(next);
        if (playingPathRef.current === next) playingPathRef.current = null;
        speakingTurnIdRef.current = null;
      }
    } finally {
      playingRef.current = false;
    }
    // interrupt()/stop() superseded this drain while a clip was in flight —
    // they already chose the next state (listening / idle), so scheduling the
    // grace timer here would be stale (and could later beginListening() into
    // the follow-up turn's `thinking`).
    if (drainGenRef.current !== drainGen) return;
    clearTimeout(graceTimerRef.current);
    graceTimerRef.current = setTimeout(() => {
      if (
        audioQueueRef.current.length === 0 &&
        !playingRef.current &&
        (stateRef.current === "speaking" || stateRef.current === "thinking")
      ) {
        // UPCR-2026-025: the farewell audio has finished — if an exit intent is
        // pending, leave /voice now instead of returning to listening.
        if (exitPendingRef.current) {
          performExitRef.current();
        } else {
          void beginListeningRef.current();
        }
      }
    }, 1500);
  }, [playOne]);

  // Keep refs up to date after every render so closures always call the latest version.
  useLayoutEffect(() => {
    beginListeningRef.current = beginListening;
    recoverPrivateAsrRef.current = recoverPrivateAsr;
    requestListeningResumeRef.current = requestListeningResume;
    beginBargeInRef.current = beginBargeIn;
    sendUtteranceRef.current = sendCapturedUtterance;
    drainQueueRef.current = drainQueue;
  });

  useEffect(() => {
    const wasActive = previousExternalSpeechActiveRef.current;
    externalSpeechActiveRef.current = externalSpeechActive;
    previousExternalSpeechActiveRef.current = externalSpeechActive;
    clearTimeout(externalSpeechReleaseTimerRef.current);
    if (externalSpeechActive) {
      speechInterruptArmedRef.current = false;
      captureModeRef.current = null;
      void captureStop();
      void privateAsrRef.current?.setListening(false).catch((error) => {
        console.warn("[voice] private ASR could not pause", error);
      });
      if (stateRef.current === "listening") {
        // External narration took over the audio channel — show
        // "speaking" rather than "thinking" (issue #315).
        stateRef.current = "speaking";
        setState("speaking");
      }
      return;
    }
    if (wasActive) {
      externalSpeechResumeAtRef.current =
        Date.now() + externalSpeechReleaseDelayMs;
    }
    if (
      wasActive &&
      (stateRef.current === "thinking" || stateRef.current === "speaking") &&
      activeTurnIdRef.current === null
    ) {
      requestListeningResumeRef.current();
    }
  }, [captureStop, externalSpeechActive, externalSpeechReleaseDelayMs]);

  const start = useCallback(async (
    startOptions?: VoiceConversationStartOptions,
  ) => {
    setOnlyNoise(false);
    setAnswering(false);
    forgetRecordingsWithoutSpeech();
    if (!availableService("asr")) {
      setPrivateAsrError(getServiceStatus("asr").detail + tr(" 可在设置中连接语音输入，或继续打字。"));
      setState("error"); return;
    }
    // Capture this start's generation. A later stop() (unmount, exit) or a
    // newer start() bumps the counter; every await below re-checks it and
    // abandons, so a stale start can never re-acquire the microphone.
    const gen = ++startGenRef.current;
    cloudAsrRequestsRef.current.forEach((request) => request.abort());
    cloudAsrRequestsRef.current.clear();
    setPrivateAsrError(null);
    stateRef.current = "starting";
    setState("starting");
    setStartupDetail(tr("正在加载语音组件…"));
    // These two downloads used to begin one after the other: first Agora,
    // then Silero/ONNX. Start both immediately; their consumers reuse the
    // same promises and browser cache below.
    void preloadVoiceCaptureRuntime().catch((error) => {
      console.warn("[voice] VAD runtime preload failed", error);
    });
    const routingPromise = getVoiceRouting().then((routing) => ({ routing }), (error: unknown) => ({ error }));
    // Unlock audio playback now, while we're still close to the user's entry
    // gesture (the click that mounted the voice view). Replies arrive tens of
    // seconds later and would otherwise be blocked by the autoplay policy.
    unlockAudio();
    // Mark all PRE-EXISTING reply audio as already played, so re-entering voice
    // chat doesn't replay the previous turn's reply — only audio produced after
    // this point is picked up. (Previously only a browser refresh cleared it.)
    playedPathsRef.current = new Set(
      collectFreshAudio(
        threadsRef.current,
        new Set(),
        ignoredTurnIdsRef.current,
      ).map((a) => a.path),
    );
    ignoredTurnIdsRef.current = new Set();
    activeTurnIdRef.current = null;
    bargeInCandidateRef.current = null;
    captureModeRef.current = null;
    const baseline = options?.showExistingTurns ? 0 : threadsRef.current.length;
    turnBaselineRef.current = baseline;
    setTurnBaseline(baseline);
    setLastAssistantText("");
    setProvisionalTurnIds([]);
    VoiceTranscriptStore.clearScope(sessionId, historyTopic);
    // Rich output: mark pre-existing artifacts as seen so re-entry doesn't
    // re-surface a prior turn's visual; reset the live visual/generating state.
    seenVisualsRef.current = new Set(
      collectFreshVisuals(
        threadsRef.current,
        new Set(),
        ignoredTurnIdsRef.current,
      ).map((v) => v.path),
    );
    setVisual(null);
    setGenerating(false);
    generatingTurnRef.current = null;
    clearTimeout(generatingTimerRef.current);
    audioQueueRef.current = [];
    audioTurnByPathRef.current.clear();
    speakingTurnIdRef.current = null;
    playingPathRef.current = null;
    playingRef.current = false;
    clearTimeout(graceTimerRef.current);
    clearTimeout(externalSpeechReleaseTimerRef.current);
    externalSpeechResumeAtRef.current = 0;
    // UPCR-2026-025: a fresh start clears any prior exit-pending state (e.g. an
    // error-retry re-entry); a real exit unmounts the view so this never undoes
    // an in-flight navigation.
    exitPendingRef.current = false;
    exitedRef.current = false;
    clearTimeout(exitFallbackTimerRef.current);
    setExiting(false);
    // Wait for the WS bridge to actually connect before we start listening.
    // Otherwise a fast first utterance races the (re)connect and the turn
    // never reaches the server — the "you must wait a few seconds after a
    // refresh" footgun. Poll the runtime's active-bridge connection state;
    // proceed anyway after a ceiling so a missing bridge can't wedge us.
    const deadline = Date.now() + 12000;
    setStartupDetail(tr("正在连接白板服务…"));
    while (Date.now() < deadline) {
      const b = getActiveBridge(sessionId, historyTopic);
      if (b?.getConnectionState?.() === "connected") break;
      await new Promise((r) => setTimeout(r, 200));
      // stop() ran while we were waiting (the user left /voice) — abandon
      // before beginListening() re-acquires the mic with no owner left to
      // tear it down.
      if (startGenRef.current !== gen) return;
    }
    if (startGenRef.current !== gen) return;
    const routeResult = await routingPromise;
    if (startGenRef.current !== gen) return;
    if (!("routing" in routeResult)) {
      setPrivateAsrError(tr("语音服务状态检查失败，请检查网络后重试。"));
      stateRef.current = "error";
      setState("error");
      setStartupDetail(null);
      return;
    }
    asrRouteRef.current = routeResult.routing.asr;
    cloudAsrAvailableRef.current = routeResult.routing.cloudAsrAvailable;
    if (asrRouteRef.current === "unavailable") {
      setPrivateAsrError(routeResult.routing.cloudAsrDetail);
      stateRef.current = "error";
      setState("error");
      setStartupDetail(null);
      return;
    }
    if (asrRouteRef.current === "private") {
      void preloadPrivateAsrRuntime().catch(() => undefined);
    }
    // Let StrictMode's effect cleanup/replay invalidate the first development
    // start before it can reserve the single private-ASR worker.
    await Promise.resolve();
    if (startGenRef.current !== gen) return;
    let listeningPrepared = false;
    let listeningAttempted = false;
    let listeningPreparation: Promise<boolean> | null = null;
    let privateStartFailed = false;
    if (
      asrRouteRef.current === "private" && privateAsrEnabled() &&
      onAdmittedSpeech &&
      !privateAsrRef.current
    ) {
      const privateAsr = nativePrivateAsrAvailable()
        ? takeRetainedNativePrivateAsr() ?? new PrivateAsrClient()
        : new PrivateAsrClient();
      const handlePrivateAsrError = (error: Error) => {
        if (cloudAsrAvailableRef.current) {
          void recoverPrivateAsrRef.current(privateAsr, error, startGenRef.current);
          return;
        }
        if (!privateAsr.isNativeRtcActive() && !nativeAudioCaptureAvailable()) {
          if (privateAsrRef.current === privateAsr) privateAsrRef.current = null;
          privateAsr.setConnectionErrorHandler(undefined);
          void privateAsr.stop();
          setPrivateAsrError(privateAsrErrorMessage(error));
          return;
        }
        void recoverPrivateAsrRef.current(
          privateAsr,
          error,
          startGenRef.current,
        );
      };
      privateAsr.setConnectionErrorHandler(handlePrivateAsrError);
      // The private transport and local VAD share one microphone stream but
      // otherwise initialize independently. Starting them together removes
      // the previous 40–50 second serial gap seen on the public deployment.
      privateAsrRef.current = privateAsr;
      setStartupDetail(tr("正在连接语音识别服务并启动人声检测…"));
      const shouldPrepareListening = !startOptions?.initialAudio;
      listeningAttempted = shouldPrepareListening;
      const preparedListening = shouldPrepareListening
        ? beginListening({ deferReady: true })
        : Promise.resolve(false);
      listeningPreparation = preparedListening;
      let startupTimer: ReturnType<typeof setTimeout> | undefined;
      const privateStartup = cloudAsrAvailableRef.current
        ? Promise.race([
            privateAsr.start(),
            new Promise<never>((_, reject) => {
              startupTimer = setTimeout(() => reject(new Error("Private ASR startup timed out")), 5000);
            }),
          ])
        : privateAsr.start();
      const privateResult = await privateStartup.finally(() => clearTimeout(startupTimer)).then(
        () => ({ status: "fulfilled" as const }),
        (reason: unknown) => ({ status: "rejected" as const, reason }),
      );
      if (startGenRef.current !== gen) {
        if (privateAsrRef.current === privateAsr) {
          privateAsrRef.current = null;
        }
        void privateAsr.stop();
        return;
      }
      if (privateResult.status === "rejected") {
        privateStartFailed = true;
        if (privateAsrRef.current === privateAsr) {
          privateAsrRef.current = null;
        }
        void privateAsr.stop();
        const message = privateAsrErrorMessage(privateResult.reason);
        const useCloudFallback = cloudAsrAvailableRef.current;
        if (useCloudFallback) {
          markPrivateAsrFailed();
          asrRouteRef.current = "cloud";
          setPrivateAsrError(null);
        } else setPrivateAsrError(message);
        if (!useCloudFallback && nativePrivateAsrAvailable()) {
          // There is no useful WebView microphone fallback on this device.
          // Surface the native Agora join error immediately and keep the
          // server's batch-ASR preflight from masking it.
          stateRef.current = "error";
          captureModeRef.current = null;
          void captureStop();
          setState("error");
          setStartupDetail(null);
          return;
        }
        if (!useCloudFallback && isPrivateAsrBusy(privateResult.reason)) {
          // Capacity is not a transport failure: don't keep recording into an
          // unavailable service or silently send the audio through another ASR.
          stateRef.current = "idle";
          captureModeRef.current = null;
          void captureStop();
          setState("idle");
          setStartupDetail(null);
          return;
        }
        if (!useCloudFallback) console.warn("[voice] private ASR unavailable; keeping Octos ASR fallback", privateResult.reason);
      } else {
        setPrivateAsrError(null);
        listeningPrepared = await preparedListening;
      }
    }
    if (startGenRef.current !== gen) return;
    if (options?.autoStartCamera) {
      // A Learn turn must know whether a camera frame is available before it
      // begins accepting the learner's first utterance. Otherwise a fast first
      // question races camera startup and silently degrades to audio-only.
      const cameraReady = await cameraStart();
      cameraActiveRef.current = cameraReady;
      if (startGenRef.current !== gen) {
        if (cameraReady) cameraStop();
        return;
      }
    }
    if (startOptions?.initialAudio) {
      setStartupDetail(null);
      // A wake/selection recording predates the RTC join. It cannot be
      // committed as live private audio; use the cloud batch adapter for this
      // first recording while retaining private RTC for subsequent speech.
      const liveRoute = asrRouteRef.current;
      if (liveRoute === "private" && cloudAsrAvailableRef.current) asrRouteRef.current = "cloud";
      try {
        await sendCapturedUtterance(startOptions.initialAudio, startOptions.includeCamera ?? false);
      } finally {
        if (startGenRef.current === gen && privateAsrRef.current) asrRouteRef.current = liveRoute;
      }
      return;
    }
    if (listeningAttempted && privateStartFailed && listeningPreparation) {
      // The private control plane failed before the browser answered its
      // microphone prompt. Surface that failure now and let the already-started
      // local VAD become the fallback asynchronously; start() must not remain
      // blocked behind an unanswered permission dialog.
      setStartupDetail(tr("正在启动麦克风和人声检测…"));
      void listeningPreparation.then((ready) => {
        if (startGenRef.current !== gen) return;
        setStartupDetail(null);
        if (!ready) return;
        stateRef.current = "listening";
        setState("listening");
      }).catch((error) => {
        if (startGenRef.current !== gen) return;
        setStartupDetail(null);
        setPrivateAsrError(
          error instanceof Error ? error.message : "microphone unavailable",
        );
      });
      return;
    }
    if (listeningAttempted) {
      setStartupDetail(null);
      if (listeningPrepared) {
        const activePrivateAsr = privateAsrRef.current;
        stateRef.current = "listening";
        setState("listening");
        await activePrivateAsr?.setListening(true).catch((error) => {
          console.warn("[voice] private ASR could not begin listening", error);
        });
      }
      return;
    }
    setStartupDetail(tr("正在启动麦克风和人声检测…"));
    await beginListening();
    setStartupDetail(null);
  }, [
    beginListening,
    captureStop,
    cameraStart,
    cameraStop,
    historyTopic,
    options?.autoStartCamera,
    options?.showExistingTurns,
    sendCapturedUtterance,
    sessionId,
    onAdmittedSpeech,
    forgetRecordingsWithoutSpeech,
  ]);

  const stop = useCallback((stopOptions?: VoiceConversationStopOptions) => {
    utteranceOptionsRef.current = null;
    setSelectionTurnPending(false);
    setAnswering(false);
    // Invalidate any in-flight start() (it re-checks this after each await).
    startGenRef.current++;
    cloudAsrRequestsRef.current.forEach((request) => request.abort());
    cloudAsrRequestsRef.current.clear();
    // Supersede any suspended drain loop so it exits without scheduling a
    // stale grace timer (releaseAudio() below resolves its awaited clip).
    drainGenRef.current++;
    clearTimeout(replyTimerRef.current);
    clearTimeout(graceTimerRef.current);
    clearTimeout(externalSpeechReleaseTimerRef.current);
    externalSpeechResumeAtRef.current = 0;
    activeTurnIdRef.current = null;
    speechInterruptArmedRef.current = false;
    captureModeRef.current = null;
    audioQueueRef.current = [];
    audioTurnByPathRef.current.clear();
    speakingTurnIdRef.current = null;
    playingPathRef.current = null;
    bargeInCandidateRef.current = null;
    playingRef.current = false;
    clearTimeout(generatingTimerRef.current);
    generatingTurnRef.current = null;
    setVisual(null);
    setGenerating(false);
    clearTimeout(exitFallbackTimerRef.current);
    setProvisionalTurnIds([]);
    VoiceTranscriptStore.clearScope(sessionId, historyTopic);
    void captureStop();
    const privateAsr = privateAsrRef.current;
    privateAsrRef.current = null;
    if (
      privateAsr
      && nativePrivateAsrAvailable()
      && privateAsr.isReusable()
    ) {
      // Keep the native Agora/session pair warm briefly. Switching Learn
      // conversations then only rebinds the listener and VAD instead of
      // reserving a new worker and showing the full startup sequence again.
      retainNativePrivateAsr(privateAsr);
    } else {
      privateAsr?.setConnectionErrorHandler(undefined);
      void privateAsr?.stop();
    }
    if (!stopOptions?.preserveCamera) {
      cameraStop();
      clearSentFrame();
    }
    if (playReplyAudio) releaseAudio();
    stateRef.current = "idle";
    setState("idle");
    setStartupDetail(null);
  }, [
    captureStop,
    cameraStop,
    clearSentFrame,
    playReplyAudio,
    releaseAudio,
    historyTopic,
    sessionId,
  ]);

  // Leave the voice screen: one-shot. Tears down capture/audio/camera, then
  // invokes the navigation callback (e.g. navigate('/')). Called from the exit
  // event (already-idle case), the drain grace-timer (after the farewell), or
  // the fallback timer — `exitedRef` makes the duplicate calls no-ops.
  const performExit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    exitPendingRef.current = false;
    clearTimeout(exitFallbackTimerRef.current);
    stop();
    onExitRef.current?.();
  }, [stop]);
  useLayoutEffect(() => { performExitRef.current = performExit; });

  const toggleCamera = useCallback(() => {
    if (cameraActiveRef.current) {
      cameraStop();
    } else {
      void cameraStart();
    }
  }, [cameraStart, cameraStop]);

  const interrupt = useCallback(() => {
    if (externalSpeechActiveRef.current) {
      releaseAudio();
      return;
    }
    if (stateRef.current === "speaking") {
      const turnId = speakingTurnIdRef.current;
      if (turnId) ignoredTurnIdsRef.current.add(turnId);
      audioQueueRef.current = [];
      audioTurnByPathRef.current.clear();
      speakingTurnIdRef.current = null;
      // Supersede the drain loop BEFORE releaseAudio() resolves its awaited
      // clip: when it resumes it must exit without scheduling a stale grace
      // timer — we return to listening right here.
      drainGenRef.current++;
      clearTimeout(graceTimerRef.current);
      releaseAudio();
      void beginListeningRef.current();
    } else if (stateRef.current === "thinking") {
      clearTimeout(replyTimerRef.current);
      clearTimeout(graceTimerRef.current);
      audioQueueRef.current = [];
      audioTurnByPathRef.current.clear();
      speakingTurnIdRef.current = null;
      // A drain loop can be alive in `thinking` too (its first clip is still
      // in the fetch phase) — supersede it the same way.
      drainGenRef.current++;
      speechInterruptArmedRef.current = false;
      requestTurnInterrupt("user tapped orb while thinking");
      captureModeRef.current = null;
      void captureStop();
      void privateAsrRef.current?.setListening(false).catch((error) => {
        console.warn("[voice] private ASR could not pause", error);
      });
      void beginListeningRef.current();
    }
  }, [captureStop, releaseAudio, requestTurnInterrupt]);

  useEffect(() => {
    const projectionKey = ProjectionStore.projectionStoreKey(
      sessionId,
      historyTopic,
    );
    return ProjectionStore.onEnvelopeObserved((storeKey, envelope) => {
      if (!playReplyAudio) return;
      if (
        storeKey !== projectionKey ||
        envelope.payload.type !== "file_attached" ||
        (stateRef.current !== "thinking" && stateRef.current !== "speaking")
      ) {
        return;
      }
      const path = envelope.payload.data.path;
      if (!AUDIO_EXT.test(path) || playedPathsRef.current.has(path)) return;
      const renderThreadId =
        ProjectionStore.clientMessageIdForTurn(storeKey, envelope.turn_id) ??
        envelope.client_message_id ??
        envelope.thread_id;
      if (ignoredTurnIdsRef.current.has(renderThreadId)) return;

      // Reply audio is an interaction side effect, not durable chat content.
      // Playback is a path-idempotent interaction side effect. Observe before
      // canonical seq dedupe so older servers that assign the same seq to
      // consecutive sentence files cannot truncate the spoken reply.
      playedPathsRef.current.add(path);
      audioTurnByPathRef.current.set(path, renderThreadId);
      audioQueueRef.current.push(path);
      speechInterruptArmedRef.current = false;
      activeTurnIdRef.current = null;
      clearTimeout(replyTimerRef.current);
      clearTimeout(graceTimerRef.current);
      void drainQueueRef.current();
    });
  }, [historyTopic, playReplyAudio, sessionId]);

  const [previousCaptureError, setPreviousCaptureError] = useState<string | null>(null);
  if (captureError !== previousCaptureError) {
    setPreviousCaptureError(captureError);
    if (captureError) {
      setStartupDetail(null);
      setState("error");
    }
  }
  useEffect(() => {
    if (!captureError) return;
    captureModeRef.current = null;
    void captureStop();
  }, [captureError, captureStop]);

  // Play the assistant's TTS audio as soon as it lands in the thread, decoupled
  // from turn/completed timing (TTS is produced post-reply and can arrive
  // seconds after the turn completes). Only acts while "thinking".
  useEffect(() => {
    if (!playReplyAudio) return;
    if (state !== "thinking" && state !== "speaking") return;
    const fresh = collectFreshAudioWithTurnIds(
      threads,
      playedPathsRef.current,
      ignoredTurnIdsRef.current,
    );
    if (fresh.length === 0) return;
    speechInterruptArmedRef.current = false;
    activeTurnIdRef.current = null;
    clearTimeout(replyTimerRef.current);
    clearTimeout(graceTimerRef.current);
    // Mark + enqueue synchronously so a re-render mid-teardown doesn't
    // re-collect the same audio.
    for (const f of fresh) {
      playedPathsRef.current.add(f.path);
      audioTurnByPathRef.current.set(f.path, f.turnId);
      audioQueueRef.current.push(f.path);
      setLastAssistantText(stripVisualMarker(f.text));
    }
    // Keep the barge-in VAD alive while reply audio plays so the user can
    // interrupt by speaking. drainQueue is guarded by playingRef against
    // concurrent runs.
    void drainQueueRef.current();
  }, [playReplyAudio, threads, state]);

  // Rich output: surface visual artifacts as they land (decoupled from turn
  // timing — HTML authoring / image gen can finish seconds after the reply).
  // Only SHOWS the latest artifact here; clearing the "generating" placeholder
  // is turn-attributed in the typed-event effect below (#1477), so a late
  // artifact from an EARLIER turn does not clear a newer turn's placeholder.
  useEffect(() => {
    const fresh = collectFreshVisuals(
      threads,
      seenVisualsRef.current,
      ignoredTurnIdsRef.current,
    );
    if (fresh.length > 0) {
      for (const v of fresh) seenVisualsRef.current.add(v.path);
      setVisual(fresh[fresh.length - 1]);
    }
  }, [threads]);

  // #1477 voice rich output: drive the "generating" placeholder off the typed
  // visual lifecycle events instead of scraping an in-band `[[VISUAL:...]]`
  // marker out of the assistant text (the backend no longer puts that marker on
  // the wire). The placeholder is ATTRIBUTED to a turn_id: only the active
  // turn's own success (`visual/succeeded`), failure (`visual/failed`), or the
  // safety timeout clears it — so if visual A is still generating when the user
  // starts visual B, A's late success/failure never clears B's placeholder.
  // Success is a dedicated typed event, NOT inferred from `file/attached`.
  // Consume the router's `crew:visual_*` DOM events rather than subscribing to
  // the bridge directly. The router is attached AT bridge startup (before the
  // bridge becomes `active`) and re-attaches on reconnect, so a window listener
  // never races the async bridge start — a direct `getActiveBridge(...)`
  // subscription here ran at mount, found no bridge yet, bailed, and never
  // re-ran, so the placeholder never showed (#1477 follow-up). Filtered by
  // sessionId; attributed by turn_id so a stale turn's success/failure cannot
  // clear a newer turn's placeholder.
  useEffect(() => {
    const forThisSession = (d: unknown): d is { sessionId: string; turnId: string } =>
      !!d &&
      typeof d === "object" &&
      (d as { sessionId?: unknown }).sessionId === sessionId;
    const clearForTurn = (turnId: string) => {
      if (generatingTurnRef.current !== turnId) return;
      setGenerating(false);
      generatingTurnRef.current = null;
      clearTimeout(generatingTimerRef.current);
    };
    const onGenerating = (ev: Event) => {
      const d = (ev as CustomEvent).detail;
      if (!forThisSession(d)) return;
      generatingTurnRef.current = d.turnId;
      setGenerating(true);
      clearTimeout(generatingTimerRef.current);
      generatingTimerRef.current = setTimeout(() => {
        // Safety net only — the active turn's success/failure never arrived.
        setGenerating(false);
        generatingTurnRef.current = null;
      }, VISUAL_TIMEOUT_MS);
    };
    const onResolved = (ev: Event) => {
      const d = (ev as CustomEvent).detail;
      if (forThisSession(d)) clearForTurn(d.turnId);
    };
    // Success + failure are both typed lifecycle events (#1477); the
    // placeholder is never cleared by inferring success from a `file/attached`
    // file extension.
    window.addEventListener("crew:visual_generating", onGenerating);
    window.addEventListener("crew:visual_succeeded", onResolved);
    window.addEventListener("crew:visual_failed", onResolved);
    return () => {
      window.removeEventListener("crew:visual_generating", onGenerating);
      window.removeEventListener("crew:visual_succeeded", onResolved);
      window.removeEventListener("crew:visual_failed", onResolved);
    };
  }, [sessionId]);

  // Voice exit intent (UPCR-2026-025): consume the router's `crew:voice_exit`
  // DOM event (filtered by sessionId). Mark exit pending + show the farewell
  // state; the drainQueue grace-timer performs the navigation after the reply
  // audio drains, so the goodbye is heard first. If nothing is queued/playing
  // (the farewell already finished, or the model sent no audio), leave now. A
  // fallback timer covers the case where reply audio never arrives. Listening on
  // `window` (not the bridge) avoids racing the async bridge start — the router
  // re-attaches on reconnect and keeps dispatching (mirrors the visual hook).
  useEffect(() => {
    const EXIT_FALLBACK_MS = 8000;
    const onExitEvent = (ev: Event) => {
      const d = (ev as CustomEvent).detail as
        | { sessionId?: string; turnId?: string }
        | undefined;
      // Filter by session AND dedup by turn id (replay / duplicate guard).
      if (!shouldHandleExitEvent(d, sessionId, consumedExitTurnsRef.current)) {
        return;
      }
      const turnId = typeof d?.turnId === "string" ? d.turnId : "";
      if (turnId) consumedExitTurnsRef.current.add(turnId);
      exitPendingRef.current = true;
      setExiting(true);
      // If a farewell is playing/queued OR the reply is still arriving
      // (`thinking`), wait — the drainQueue grace-timer leaves after the audio
      // drains. Otherwise (idle/listening, nothing in flight) the farewell is
      // already done or never came, so leave now.
      const inFlight =
        farewellAudioActive(
          playingRef.current,
          audioQueueRef.current.length,
          stateRef.current,
        ) || stateRef.current === "thinking";
      if (!inFlight) {
        performExitRef.current();
        return;
      }
      clearTimeout(exitFallbackTimerRef.current);
      exitFallbackTimerRef.current = setTimeout(() => {
        if (!exitPendingRef.current) return;
        // Review fix: a farewell may still be playing/queued past the fallback
        // window (slow fetch/decode, long clip). Do NOT cut it off — defer to
        // the drainQueue grace-timer, which performExit()s once the audio
        // drains. Only force-exit when nothing is in flight (e.g. the model
        // produced no farewell audio at all, so the turn is stuck in `thinking`
        // with an empty queue).
        if (
          farewellAudioActive(
            playingRef.current,
            audioQueueRef.current.length,
            stateRef.current,
          )
        ) {
          return;
        }
        performExitRef.current();
      }, EXIT_FALLBACK_MS);
    };
    window.addEventListener("crew:voice_exit", onExitEvent);
    return () => window.removeEventListener("crew:voice_exit", onExitEvent);
  }, [sessionId]);

  useEffect(() => {
    const onTranscript = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as
        | {
            sessionId?: string;
            topic?: string;
            threadId?: string;
            turnId?: string;
            transcript?: string;
          }
        | undefined;
      if (
        !detail ||
        detail.sessionId !== sessionId ||
        (detail.topic ?? undefined) !== (historyTopic ?? undefined)
      ) {
        return;
      }
      const threadId = detail.threadId ?? detail.turnId ?? "";
      const transcript = detail.transcript?.trim() ?? "";
      if (!threadId || !transcript) return;
      VoiceTranscriptStore.upsert(
        sessionId,
        historyTopic,
        threadId,
        transcript,
      );
    };
    window.addEventListener("crew:voice_transcript", onTranscript);
    return () =>
      window.removeEventListener("crew:voice_transcript", onTranscript);
  }, [historyTopic, sessionId]);

  useEffect(() => {
    const onNoSpeech = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as
        | {
            sessionId?: string;
            topic?: string;
            turnId?: string;
            threadId?: string;
          }
        | undefined;
      if (
        !shouldHandleNoSpeechEvent(
          detail,
          sessionId,
          historyTopic,
          activeTurnIdRef.current,
        )
      ) {
        return;
      }
      clearTimeout(replyTimerRef.current);
      clearTimeout(graceTimerRef.current);
      activeTurnIdRef.current = null;
      speechInterruptArmedRef.current = false;
      audioQueueRef.current = [];
      audioTurnByPathRef.current.clear();
      speakingTurnIdRef.current = null;
      const silentTurnId = detail?.threadId ?? detail?.turnId;
      if (silentTurnId) {
        VoiceTranscriptStore.remove(sessionId, historyTopic, silentTurnId);
        setProvisionalTurnIds((current) =>
          current.filter((turnId) => turnId !== silentTurnId),
        );
      }
      if (stateRef.current === "thinking") {
        void beginListeningRef.current();
      }
    };
    window.addEventListener("crew:voice_no_speech", onNoSpeech);
    return () => window.removeEventListener("crew:voice_no_speech", onNoSpeech);
  }, [historyTopic, sessionId]);

  // Stop ONLY on real unmount. Use a ref so identity churn of `stop` across
  // re-renders never re-fires this cleanup (that was tearing the VAD down on
  // every render). `[]` deps → cleanup runs once, at unmount.
  const stopRef = useRef(stop);
  useLayoutEffect(() => { stopRef.current = stop; });
  useEffect(() => {
    const reset = () => stopRef.current();
    const changed = (event: Event) => { if ((event as CustomEvent).detail === "asr") reset(); };
    window.addEventListener("octos:client-services-reset", reset);
    window.addEventListener("octos:client-service-changed", changed);
    return () => { window.removeEventListener("octos:client-services-reset", reset); window.removeEventListener("octos:client-service-changed", changed); stopRef.current(); };
  }, []);

  const visibleTurnIds = [
    ...provisionalTurnIds,
    ...transcriptSnapshot.turnIds.filter(
      (turnId) => !provisionalTurnIds.includes(turnId),
    ),
  ];
  const turns = buildVoiceTurns(
    threads,
    turnBaseline,
    transcriptSnapshot.transcripts,
    visibleTurnIds,
  );
  const lastUserText = turns.at(-1)?.userText ?? "";

  const dismissVisual = useCallback(() => setVisual(null), []);

  return {
    selectionTurnPending,
    state,
    startupDetail,
    lastUserText,
    lastAssistantText,
    turns,
    answering,
    microphoneFailed: Boolean(capture.error) || onlyNoise,
    error: capture.error ?? (onlyNoise ? onlyNoiseMessage() : null) ?? submissionError ?? privateAsrError,
    start,
    stop,
    interrupt,
    cameraActive,
    cameraStream,
    lastSentFrameUrl,
    cameraError,
    cameraSettings,
    updateCameraSettings,
    resetCameraSettings,
    startCamera: cameraStart,
    stopCamera: cameraStop,
    toggleCamera,
    captureCurrentFrame,
    visual,
    generating,
    dismissVisual,
    exiting,
  };
}
