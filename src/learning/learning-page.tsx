import { getLocale, tr } from "@/i18n";
import { cameraSource, type CameraLease } from "@/media/camera-source";
import { useLocale } from "@/i18n/use-locale";
import { flushLearningDocumentWrites, refreshSessionInk } from "./learning-document-store";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Home,
  LoaderCircle,
  Menu,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  setSessionTitle,
} from "@/api/sessions";
import { UiProtocolQuestionHost } from "@/components/ui-protocol-question-host";
import { ScopedRuntimeBridge } from "@/runtime/runtime-provider";
import {
  SessionContext,
  useModeState,
  type AdaptiveMode,
  type QueueMode,
} from "@/runtime/session-context";
import { unlockAudio } from "@/home/voice/audio-playback";
import { describeCaptureError } from "@/home/voice/capture-errors";
import {
  ensureNativeMicrophonePermission,
  getEchoCancelledMicStream,
  nativeAudioCaptureAvailable,
  prepareNativeAudioCapture,
} from "@/home/voice/microphone";
import {
} from "@/home/voice/private-asr-client";
import { preloadVoiceCaptureRuntime } from "@/home/voice/use-voice-capture";
import { useWakeLock } from "@/home/use-wake-lock";
import { prepareClientServices } from "@/byok/services";
import { availableService } from "@/byok/providers";
import { openCapabilitySettings } from "@/byok/events";
import {
  configureNativeTts,
  nativeTtsBridgeAvailable,
} from "@/home/voice/native-tts";
import type {
  VoiceConversationOptions,
  VoiceConversationTurn,
} from "@/home/voice/use-voice-conversation";
import { buildLearningSessionContext, buildLearningTurnContext } from "./learning-context";
import { LearningWorkspace } from "./learning-workspace";
import { getCachedEmbeddedCatalog, selectLatestCoursePacks } from "./course-pack/course-pack-catalog";
import { parseCoursePackId } from "./course-pack/course-pack-loader";
import { useCoursePack } from "./course-pack/use-course-pack";
import type { LearningBoardContext } from "./learning-board-context";
import {
  bindCoursePackArchiveDigest,
  createCoursePackLearningInstance,
  createProvisionalLearningSession,
  adoptLearningSession,
  getCoursePackLearningInstance,
  getLearningSession,
  hasDurableLocalWhiteboardContent,
  isSubstantiveLearningText,
  listLearningSessions,
  promoteLearningSession,
  removeLearningSession,
  resolveCoursePackPreviewSession,
  resolveLearningEntrySession,
  titleFromLearningText,
  updateLearningSession,
  type LearningSessionRecord,
} from "./learning-session-store";
import { holdAwards } from "./academy/award-events";
import { useAwardTransition } from "./academy/use-award-transition";
import { LearningHistory } from "./learning-history";
import { learningSessionHref } from "./learning-session-href";
import { newBoardHref, readNewBoardDraft } from "./new-board-href";
import { requestedWorksheet, WORKSHEET_PARAMETERS, worksheetHref, worksheetPrototypeEnabled, type QuizChoice, type SpecialSheet } from "./worksheet/worksheet-entry";
import { onIdentityChange, useSignedInToken } from "./history/use-signed-in-token";
import { signedInAccount } from "./history/signed-in-account";
import { discoverServerLearningSessions } from "./learning-session-sync";
import { consumeWakeAudio } from "./wake-audio-handoff";
import {
  acquireLearningTabLease,
  getLearningTabOwner,
  releaseLearningTabLease,
  renewLearningTabLease,
} from "./learning-tab-lease";

const AUTO_CAMERA_KEY = "octos_learning_auto_camera";
const INPUT_MODE_KEY = "octos_learning_input_mode";
const LEARNING_TAB_ID = getLearningTabOwner();

type LearningMediaCapability =
  | { available: true }
  | { available: false; message: string };

function detectLearningMediaCapability(): LearningMediaCapability {
  if (nativeAudioCaptureAvailable()) return { available: true };
  if (window.isSecureContext === false) {
    return {
      available: false,
      message:
        tr("当前页面不是安全连接，浏览器已停用麦克风和摄像头。请使用 HTTPS 地址；同一台电脑也可以使用 http://localhost:5173/learn。"),
    };
  }
  if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
    return {
      available: false,
      message:
        tr("当前浏览器无法访问麦克风和摄像头。请确认浏览器支持媒体设备，并检查系统或浏览器权限设置。"),
    };
  }
  return { available: true };
}

function preloadLearningVoiceRuntime(): void {
  void preloadVoiceCaptureRuntime().catch((error) => {
    console.warn("[learn] VAD runtime preload failed", error);
  });

}

async function requestLearningDevices(autoCamera: boolean): Promise<{
  autoCamera: boolean;
  voiceEnabled: boolean;
}> {
  if (!availableService("asr")) {
    openCapabilitySettings("asr");
    throw new Error(tr("请先连接自己的语音输入服务；可以继续打字。"));
  }
  const capability = detectLearningMediaCapability();
  if (!capability.available) throw new Error(capability.message);
  unlockAudio();
  // Permission acquisition, Agora loading, and Silero/ONNX downloads are
  // independent. Begin the network work inside the user's activation gesture
  // instead of waiting for getUserMedia and the ASR session sequentially.
  preloadLearningVoiceRuntime();
  let microphoneStream: MediaStream | null = null;
  let cameraLease: CameraLease | null = null;
  try {
    // Use the same Android-compatible acquisition path as the live voice
    // capture. Requesting audio+video directly here used to fail at the
    // permission gate before the USB-input fallbacks could run.
    if (nativeAudioCaptureAvailable()) {
      // AudioRecord is opened by the voice capture hook. Preparing here keeps
      // this permission gate independent of the broken Android 8 WebView mic.
      await ensureNativeMicrophonePermission();
      prepareNativeAudioCapture();
    } else {
      microphoneStream = await getEchoCancelledMicStream().catch((error: unknown) => {
        // A device failure has a name; the Android fallback explains itself.
        throw error instanceof DOMException ? new Error(describeCaptureError(error)) : error;
      });
    }
    if (autoCamera) {
      cameraLease = await cameraSource.acquire("teacher-frame");
    }
  } finally {
    microphoneStream?.getTracks().forEach((track) => track.stop());
    cameraLease?.release();
  }
  localStorage.setItem(AUTO_CAMERA_KEY, String(autoCamera));
  localStorage.setItem(INPUT_MODE_KEY, "voice");
  return { autoCamera, voiceEnabled: true };
}

function LearningSessionScope({
  offline,
  record,
  children,
}: {
  offline: boolean;
  record: LearningSessionRecord;
  children: ReactNode;
}) {
  useLocale();
  const { queueMode, adaptiveMode } = useModeState(record.id);
  const [activeTask, setActiveTask] = useState(false);
  const setServerTaskActive = useCallback(
    (_sessionId: string, active: boolean) => setActiveTask(active),
    [],
  );
  const sessionValue = useMemo(
    () => ({
      sessions: [],
      currentSessionId: record.id,
      historyTopic: "",
      currentSessionTitle: record.title,
      currentSessionStats: null,
      activeTaskOnServer: activeTask,
      queueMode: queueMode as QueueMode,
      adaptiveMode: adaptiveMode as AdaptiveMode,
      setServerTaskActive,
      renameSession: () => {},
      updateSessionStats: () => {},
      switchSession: () => {},
      goBack: async () => false,
      createSession: () => record.id,
      removeSession: async () => {},
      branchSession: async () => {
        throw new Error("session fork is not available on this surface");
      },
      refreshSessions: async () => {},
      markSessionActive: () => {},
    }),
    [
      activeTask,
      adaptiveMode,
      queueMode,
      record.id,
      record.title,
      setServerTaskActive,
    ],
  );

  return (
    <SessionContext.Provider value={sessionValue}>
      {offline ? children : <ScopedRuntimeBridge>{children}</ScopedRuntimeBridge>}
    </SessionContext.Provider>
  );
}

function LearningServerSync({
  onDone,
}: {
  onDone: (
    discovered: LearningSessionRecord[],
    owner: string | null,
  ) => void;
}) {
  useLocale();
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const account = signedInAccount();
    const stop = onIdentityChange(() => {
      if (account.changed()) finish([], null);
    });
    function finish(sessions: LearningSessionRecord[], owner: string | null) {
      if (cancelled) return;
      cancelled = true;
      stop();
      if (timer !== undefined) window.clearTimeout(timer);
      onDone(sessions, owner);
    }

    const sync = async () => {
      attempts += 1;
      try {
        // Board entry must not wait for historical lesson/title downloads.
        const discovered = await discoverServerLearningSessions({ recoverTitles: false, account });
        finish(discovered, account.check() ?? "anonymous");
      } catch {
        if (cancelled) return;
        if (!account.changed() && attempts < 4) {
          timer = window.setTimeout(() => void sync(), 300);
        } else {
          finish([], null);
        }
      }
    };

    if (account.unresolved) finish([], null);
    else void sync();
    return () => {
      cancelled = true;
      stop();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [onDone]);
  return null;
}

export function LearningPage({ visit }: { visit?: symbol }) {
  useLocale();
  const navigate = useNavigate();
  const [historyOpen, setHistoryOpen] = useState(false);
  // Keep the screen on during lessons (long narration + no interaction;
  // audit L7 — only /home held a wake lock before).
  useWakeLock();
  const ollFixture = useMemo<"geometry-v2" | "unit-circle-sine" | "math-two-points" | "math-circle-area" | undefined>(() => {
    const requested = new URLSearchParams(window.location.search).get(
      "oll-fixture",
    );
    return requested === "geometry-v2" || requested === "unit-circle-sine"
      || requested === "math-two-points" || requested === "math-circle-area"
      ? requested
      : undefined;
  }, []);
  const requestedCoursePack = useMemo(() => new URLSearchParams(
    window.location.search,
  ).get("course-pack"), []);
  const coursePackId = useMemo(
    () => parseCoursePackId(requestedCoursePack),
    [requestedCoursePack],
  );
  const signedIn = useSignedInToken();
  const guestCourse = Boolean(coursePackId && !signedIn);
  const requestedCourseVersion = useMemo(() => new URLSearchParams(window.location.search).get("course-version")
    ?? selectLatestCoursePacks(getCachedEmbeddedCatalog()?.packs ?? []).find(pack => pack.packId === requestedCoursePack)?.version,
  [requestedCoursePack]);
  const linkCourseMode = useMemo<"preview" | "instance">(() =>
    new URLSearchParams(window.location.search).get("course-mode") === "learn"
      ? "instance"
      : "preview", []);
  const requestedCourseInstance = useMemo(() => new URLSearchParams(
    window.location.search,
  ).get("course-instance"), []);
  const requestedCourseTitle = useMemo(() => new URLSearchParams(
    window.location.search,
  ).get("course-title")?.trim() || undefined, []);
  // A worksheet starts on a board of its own.
  const [worksheetRequest] = useState(() => coursePackId ? undefined : requestedWorksheet(window.location.search));
  const newBoardRequested = useMemo(() => Boolean(worksheetRequest) || !coursePackId && new URLSearchParams(
    window.location.search,
  ).get("new-board") === "1", [coursePackId, worksheetRequest]);
  // A suggested question for a new board only fills the input box.
  const newBoardDraft = useMemo(() => newBoardRequested
    ? readNewBoardDraft(window.location.search) : undefined, [newBoardRequested]);
  const collectionId = useMemo(() => new URLSearchParams(
    window.location.search,
  ).get("collection"), []);
  const returnToCollection = Boolean(coursePackId && collectionId);
  const returnDestination = coursePackId && collectionId
    ? `/?collection=${encodeURIComponent(collectionId)}`
    : "/";
  const returnLabel = returnToCollection ? tr("返回") : tr("返回首页");
  const staticPlayback = Boolean(ollFixture || coursePackId);
  const requestedCourseMode = guestCourse ? "preview" : linkCourseMode;
  useEffect(() => {
    // Never retain credentials distributed by the old platform sidecar.
    if (nativeTtsBridgeAvailable()) configureNativeTts({ version: 1, enabled: false });
    if (!guestCourse) void prepareClientServices().catch(() => undefined);
  }, [guestCourse]);
  const [hasTabLease] = useState(() =>
    acquireLearningTabLease(LEARNING_TAB_ID),
  );

  // Auto-recover from the lease-blocked dead screen (audit L8): once
  // the other tab closes, its lease expires within the TTL and this
  // poll acquires it — then reload to boot the real workspace. A live
  // owner renews every 5s against a 15s TTL, so we can never steal it.
  useEffect(() => {
    if (hasTabLease) return;
    const id = window.setInterval(() => {
      if (acquireLearningTabLease(LEARNING_TAB_ID)) {
        window.location.reload();
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [hasTabLease]);
  const wakeAudio = useMemo(() => guestCourse ? null : consumeWakeAudio(), [guestCourse]);
  const [initialEntry] = useState(() => {
    if (!hasTabLease) {
      return {
        record: {
          id: "learn-blocked",
          status: "provisional" as const,
          title: tr("学习助手已在另一个标签页中打开"),
          createdAt: 0,
          updatedAt: 0,
        },
      };
    }
    const hadResumableSession = newBoardRequested || !coursePackId && listLearningSessions().some(
      (session) => !session.source
        && (session.status === "active" || session.status === "paused"),
    );
    const packSource = coursePackId ? {
      packId: coursePackId,
      version: requestedCourseVersion ?? "0.0.2",
    } : null;
    const requestedInstance = packSource && requestedCourseMode === "instance"
      && requestedCourseInstance
      ? getCoursePackLearningInstance(requestedCourseInstance, packSource)
      : null;
    const params = new URLSearchParams(window.location.search);
    const requestedSessionId = packSource ? null : params.get("session");
    const requestedSession = requestedSessionId ? getLearningSession(requestedSessionId) : null;
    const resolved = packSource
      ? requestedCourseMode === "instance"
        ? requestedInstance ?? createCoursePackLearningInstance(
            packSource,
            requestedCourseTitle ?? tr("课程：{{v0}}", { v0: coursePackId }),
          )
        : resolveCoursePackPreviewSession(
            packSource,
            requestedCourseTitle ?? tr("预览：{{v0}}", { v0: coursePackId }),
          )
      : newBoardRequested
      ? createProvisionalLearningSession()
      : requestedSession && !requestedSession.source ? requestedSession : resolveLearningEntrySession();
    const record =
      resolved.status === "paused"
        ? updateLearningSession(resolved.id, { status: "active" }) ?? resolved
        : resolved;
    return {
      hadResumableSession,
      record,
      worksheetItem: record.id === requestedSessionId && record.worksheet && params.get("view") === "worksheet"
        ? params.get("item") ?? "" : undefined,
    };
  });
  useEffect(() => {
    if (!newBoardRequested) return;
    // The entry query is a one-shot creation instruction. Removing it after
    // mount lets refresh resume this board instead of creating another one.
    const url = new URL(window.location.href);
    url.searchParams.delete("new-board");
    url.searchParams.delete("draft");
    WORKSHEET_PARAMETERS.forEach((name) => url.searchParams.delete(name));
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [newBoardRequested]);
  const [record, setRecord] = useState<LearningSessionRecord>(
    initialEntry.record,
  );
  const [courseAccessMode, setCourseAccessMode] = useState<"preview" | "instance">(
    coursePackId ? requestedCourseMode : "instance",
  );
  const [lockedCourseDigest] = useState(
    () => "source" in initialEntry.record
      ? initialEntry.record.source?.archiveSha256
      : undefined,
  );
  const coursePackLoad = useCoursePack(
    coursePackId,
    requestedCourseVersion,
    lockedCourseDigest,
    guestCourse,
  );
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(() =>
    (coursePackId && requestedCourseMode === "instance") || initialEntry.record.status === "provisional"
      ? null
      : initialEntry.record.id,
  );
  const recordRef = useRef(record);
  useEffect(() => {
    recordRef.current = record;
  }, [record]);
  useEffect(() => {
    const digest = coursePackLoad.source?.pack.archiveSha256;
    if (guestCourse || !digest || record.source?.mode !== "instance"
      || record.source.archiveSha256 === digest) return;
    bindCoursePackArchiveDigest(record.id, digest);
  }, [coursePackLoad.source, guestCourse, record.id, record.source]);
  const boardContextRef = useRef<LearningBoardContext>({});
  const [devicePreferences, setDevicePreferences] = useState<{
    autoCamera: boolean;
    voiceEnabled: boolean;
  }>({ autoCamera: false, voiceEnabled: false });
  useEffect(() => {
    // Enter the whiteboard immediately and make media an explicit opt-in on
    // every launch. This also clears a voice preference saved by older APKs.
    if (guestCourse) return;
    localStorage.setItem(AUTO_CAMERA_KEY, "false");
    localStorage.setItem(INPUT_MODE_KEY, "text");
  }, [guestCourse]);
  const freshBoard = newBoardRequested && initialEntry.record.status === "provisional";
  const [serverSyncReady, setServerSyncReady] = useState(staticPlayback || freshBoard);
  const markerSentRef = useRef(false);
  const [wakeSessionId, setWakeSessionId] = useState<string | null>(
    wakeAudio ? record.id : null,
  );

  const handleServerSync = useCallback(
    (
      discovered: LearningSessionRecord[],
      owner: string | null,
    ) => {
      // Queue readiness before any fallible storage writes. React batches
      // this with the resumed record when reconciliation succeeds.
      setServerSyncReady(true);
      if (owner === null) return;

      // This workspace can already have promoted its provisional record,
      // switched boards, or started a save. Reconcile history only. Neither
      // the entry record nor the live one belongs to this remote snapshot.
      const protectedId = (id: string) => freshBoard &&
        (id === initialEntry.record.id || id === recordRef.current.id);
      const adopted = discovered.filter((session) => !protectedId(session.id)).map((session) => adoptLearningSession(session, owner));
      // Known from the list of boards, not asked for here: opening a board does not wait for worksheets.
      const holdsWorksheet = (session: LearningSessionRecord) => Boolean(session.worksheet) && worksheetPrototypeEnabled();
      const keepIds = new Set(adopted.map((session) => session.id));
      for (const local of listLearningSessions({ account: owner })) {
        if (protectedId(local.id) || local.source?.kind === "course-pack") continue;
        if (
          !keepIds.has(local.id)
          && !holdsWorksheet(local)
          && !hasDurableLocalWhiteboardContent(local.id)
        ) {
          removeLearningSession(local.id, owner);
        }
      }

      if (freshBoard) return;
      const current = recordRef.current;
      if (current.source?.kind === "course-pack") return;
      const currentHasLocalWhiteboard =
        hasDurableLocalWhiteboardContent(current.id);
      const currentWasRemoved =
        current.status !== "provisional"
        && !keepIds.has(current.id)
        && !holdsWorksheet(current)
        && !currentHasLocalWhiteboard;
      if (
        (currentWasRemoved ||
          (
            !initialEntry.hadResumableSession
            && current.status === "provisional"
            && !currentHasLocalWhiteboard
          )) &&
        adopted.length > 0
      ) {
        const latest = [...adopted].sort(
          (a, b) => b.updatedAt - a.updatedAt,
        )[0];
        if (current.id !== latest.id) removeLearningSession(current.id, owner);
        const resumed =
          updateLearningSession(latest.id, { status: "active" }, Date.now(), owner) ??
          adoptLearningSession({ ...latest, status: "active" }, owner);
        markerSentRef.current = false;
        boardContextRef.current = {};
        setReviewSessionId(resumed.id);
        setWakeSessionId(wakeAudio ? resumed.id : null);
        setRecord(resumed);
      } else if (currentWasRemoved) {
        const next = createProvisionalLearningSession(Date.now(), owner);
        markerSentRef.current = false;
        boardContextRef.current = {};
        setReviewSessionId(null);
        setWakeSessionId(null);
        setRecord(next);
      }
    },
    [
      freshBoard,
      initialEntry.record.id,
      initialEntry.hadResumableSession,
      wakeAudio,
    ],
  );

  useEffect(() => {
    if (!hasTabLease) return;
    const timer = window.setInterval(() => {
      renewLearningTabLease(LEARNING_TAB_ID);
    }, 5_000);
    return () => {
      window.clearInterval(timer);
      releaseLearningTabLease(LEARNING_TAB_ID);
    };
  }, [hasTabLease]);

  const buildTurnText = useCallback<NonNullable<VoiceConversationOptions["buildTurnText"]>>(
    (context) => {
      const turnContext = buildLearningTurnContext({
        preferredLanguage: getLocale(),
        sessionId: record.id,
        turnId: context.turnId,
        provisional:
          record.status === "provisional" ? true : undefined,
        currentFrame: context.currentFramePath,
        lastAppliedAction: boardContextRef.current.lastAppliedAction,
        boardSummary: boardContextRef.current.boardSummary,
      });
      if (!markerSentRef.current) {
        markerSentRef.current = true;
        const sessionContext = buildLearningSessionContext({
          preferredLanguage: getLocale(),
          sessionId: record.id,
          entry:
            wakeSessionId === record.id ? "wake-word" : "direct",
          provisional: record.status === "provisional",
        });
        return `${sessionContext}\n${turnContext}`;
      }
      return turnContext;
    },
    [record.id, record.status, wakeSessionId],
  );

  const conversationOptions = useMemo<VoiceConversationOptions>(
    () => ({
      autoStartCamera:
        devicePreferences?.voiceEnabled === true &&
        devicePreferences.autoCamera,
      buildTurnText,
      playReplyAudio: false,
      showExistingTurns: true,
      onTurnStart: () => {
        setReviewSessionId((current) =>
          current === record.id ? null : current,
        );
      },
    }),
    [buildTurnText, devicePreferences, record.id],
  );

  const handleBoardContextChange = useCallback(
    (context: LearningBoardContext) => {
      boardContextRef.current = context;
    },
    [],
  );

  const useTextMode = useCallback(() => {
    localStorage.setItem(INPUT_MODE_KEY, "text");
    setDevicePreferences((current) => ({
      autoCamera: current?.autoCamera ?? false,
      voiceEnabled: false,
    }));
  }, []);

  const useVoiceMode = useCallback(async () => {
    const preferences = await requestLearningDevices(false);
    setDevicePreferences(preferences);
  }, []);

  const handleLearnerInput = useCallback(
    (text: string) => {
      const currentRecord = recordRef.current;
      setReviewSessionId((current) =>
        current === currentRecord.id ? null : current,
      );
      if (!isSubstantiveLearningText(text)) return;
      let promoted: LearningSessionRecord | null = null;
      if (currentRecord.status === "provisional") {
        promoted = promoteLearningSession(currentRecord.id, text);
      } else if ([tr("手写白板", {}, "zh-CN"), tr("手写白板", {}, "en-US")].includes(currentRecord.title)) {
        promoted = updateLearningSession(currentRecord.id, {
          title: titleFromLearningText(text),
        });
      } else if (currentRecord.source?.mode === "instance") {
        promoted = updateLearningSession(currentRecord.id, { status: "active" });
      }
      if (!promoted) return;
      recordRef.current = promoted;
      setRecord(promoted);
      if (currentRecord.source?.mode === "instance") return;
      void setSessionTitle(promoted.id, promoted.title).catch(() => {
        // Local title remains usable when an older server cannot persist it.
      });
    },
    [],
  );

  const handleWhiteboardActivity = useCallback(() => {
    const currentRecord = recordRef.current;
    if (currentRecord.source?.mode === "instance") {
      const updated = updateLearningSession(currentRecord.id, { status: "active" });
      if (!updated) return;
      recordRef.current = updated;
      setRecord(updated);
      return;
    }
    if (currentRecord.status !== "provisional") return;
    const promoted = promoteLearningSession(currentRecord.id, tr("手写白板"));
    if (!promoted) return;
    recordRef.current = promoted;
    setRecord(promoted);
    void setSessionTitle(promoted.id, promoted.title).catch(() => {
      // Ink is already durable locally; the title can be retried after the
      // first server-backed action creates the corresponding session.
    });
  }, []);

  // Outlive workspace replacements, including ones during the last document commit.
  const [closingInk] = useState(() => new Set<Promise<void>>());
  const inkSaveHandlerRef = useRef<(() => Promise<void>) | null>(null);
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const beginTransition = useAwardTransition();
  /** Until this page is gone: whatever is still being saved then must not take the learner anywhere. */
  const hereRef = useRef(false);
  useEffect(() => { hereRef.current = true; return () => { hereRef.current = false; }; }, []);
  const handleInkSaveHandlerChange = useCallback((
    handler: (() => Promise<void>) | null,
  ) => {
    inkSaveHandlerRef.current = handler;
  }, []);

  const handleTurnsChange = useCallback(
    (turns: VoiceConversationTurn[]) => {
      const substantive = turns.find((turn) =>
        isSubstantiveLearningText(turn.userText),
      );
      if (substantive) handleLearnerInput(substantive.userText);
    },
    [handleLearnerInput],
  );

  const startCourseInteraction = useCallback(() => {
    const pack = coursePackLoad.source?.pack;
    if (!coursePackId || !pack) return;
    const next = createCoursePackLearningInstance({
      packId: coursePackId,
      version: pack.manifest.version,
      archiveSha256: pack.archiveSha256,
    }, requestedCourseTitle ?? record.title.replace(/^预览：/u, ""));
    const url = new URL(window.location.href);
    url.searchParams.set("course-mode", "learn");
    url.searchParams.set("course-instance", next.id);
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    recordRef.current = next;
    markerSentRef.current = false;
    boardContextRef.current = {};
    setCourseAccessMode("instance");
    setReviewSessionId(null);
    setWakeSessionId(null);
    setRecord(next);
  }, [
    coursePackId,
    coursePackLoad.source,
    record.title,
    requestedCourseTitle,
  ]);

  const leaveTo = useCallback(async (destination: string, complete = false) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    let transition: ReturnType<typeof beginTransition> | undefined;
    let navigated = false;
    let saved = false;
    try {
      if (destination.startsWith("/board")) transition = beginTransition();
      if (!guestCourse) {
        await inkSaveHandlerRef.current?.();
        do {
          if (closingInk.size) await Promise.all(closingInk);
          await flushLearningDocumentWrites();
        } while (closingInk.size);
      }
      if (!hereRef.current) return;
      const current = recordRef.current;
      if (!guestCourse && complete) {
        const completed = updateLearningSession(current.id, { status: "completed" });
        if (completed) {
          recordRef.current = completed;
          setRecord(completed);
        }
      } else if (!guestCourse && current.status === "active") {
        updateLearningSession(current.id, { status: "paused" });
      }
      saved = true;
      const from = window.location.href;
      await navigate(destination);
      navigated = window.location.href !== from;
    } catch {
      if (hereRef.current) window.alert(saved ? tr("页面跳转失败，请重试。") : tr("学习进度或笔迹尚未保存成功，请重试保存后再离开。"));
    } finally {
      // A successful board handoff keeps its hold until unmount. A cancelled navigation stays here.
      if (!navigated && hereRef.current) {
        leavingRef.current = false;
        setLeaving(false);
        transition?.finish();
      }
    }
  }, [beginTransition, closingInk, guestCourse, navigate]);

  const startWorksheet = useCallback((sheet: QuizChoice | SpecialSheet) => void leaveTo(worksheetHref(sheet)), [leaveTo]);

  const finishAndLeave = useCallback(() => leaveTo("/", true), [leaveTo]);

  // Child effects run first, so an opening worksheet already has its own hold at handoff.
  const noBoard = !hasTabLease || Boolean(requestedCoursePack && !coursePackId) || Boolean(coursePackLoad.error);
  // The Hall can outlive another tab's entire editing session. Refresh
  // after acquiring the lease and before the workspace chooses its ink run.
  const inkBoard = noBoard || guestCourse || freshBoard || courseAccessMode === "preview" ? null : record.id;
  const [loadedInkBoard, setLoadedInkBoard] = useState<string | Error>();
  useEffect(() => {
    if (!inkBoard) return;
    let active = true;
    void refreshSessionInk(inkBoard).then(
      () => { if (active) setLoadedInkBoard(inkBoard); },
      error => { if (active) setLoadedInkBoard(error instanceof Error ? error : new Error(String(error))); },
    );
    return () => { active = false; };
  }, [inkBoard]);
  const workspaceReady = serverSyncReady && !coursePackLoad.loading && (!inkBoard || loadedInkBoard === inkBoard);
  useEffect(() => {
    if (visit && (noBoard || workspaceReady)) holdAwards(visit, false);
  }, [visit, noBoard, workspaceReady]);

  if (loadedInkBoard instanceof Error) throw loadedInkBoard;
  if (!hasTabLease) {
    return (
      <div className="relative flex h-screen w-screen items-center justify-center bg-black px-6 text-white">
        <button
          type="button"
          onClick={() => navigate(returnDestination)}
          className="absolute left-5 top-6 flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-white/60 transition hover:border-white/30 hover:text-white"
        >
          <ArrowLeft size={16} />
          {returnLabel}
        </button>
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">{tr("学习助手已在另一个标签页中使用")}</h1>
          <p className="mt-3 text-sm leading-6 text-white/55">
            {tr("为避免两个页面同时占用麦克风，请先关闭另一个学习页。关闭后本页会在数秒内自动恢复。")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-black text-white" data-guest-course={guestCourse || undefined}>
      {!guestCourse && historyOpen && <LearningHistory currentId={record.id} entryId={freshBoard ? initialEntry.record.id : undefined} onClose={() => setHistoryOpen(false)}
        onNew={draft => void leaveTo(newBoardHref(draft))}
        onOpenRecords={() => void leaveTo("/records?tab=facts")}
        onSelect={session => {
          if (session.id === record.id) { setHistoryOpen(false); return; }
          void leaveTo(learningSessionHref(session));
        }} />}
      <main className="relative min-w-0 flex-1" data-air-scope="" inert={historyOpen}>
        <div
          className="learning-top-action-group absolute left-3 top-6 z-20 flex items-center gap-2"
          data-learning-board-occlusion=""
        >
          <button
            type="button"
            data-air-command="home"
            disabled={leaving}
            aria-busy={leaving}
            aria-label={returnLabel}
            title={returnToCollection ? tr("返回课程集") : returnLabel}
            onClick={() => void leaveTo(returnDestination)}
            className="learning-top-action-button flex h-10 w-10 items-center justify-center rounded-full border border-black/10 bg-white/80 text-stone-600 shadow-sm backdrop-blur-md hover:text-cyan-800"
          >
            {leaving ? <LoaderCircle className="animate-spin" size={20} aria-hidden="true" /> : returnToCollection ? <ArrowLeft size={20} aria-hidden="true" /> : <Home size={20} />}
          </button>
          {!guestCourse && <button
            type="button"
            data-air-command="history"
            aria-label={tr("打开学习记录")}
            title={tr("学习记录")}
            onClick={() => setHistoryOpen(true)}
            className="learning-top-action-button flex h-10 w-10 items-center justify-center rounded-full border border-black/10 bg-white/80 text-stone-600 shadow-sm backdrop-blur-md hover:text-cyan-800"
          >
            <Menu size={19} />
          </button>}
        </div>
        <LearningSessionScope record={record} offline={guestCourse}>
          {!staticPlayback && <LearningServerSync onDone={handleServerSync} />}
          {requestedCoursePack && !coursePackId ? (
            <div className="flex h-full items-center justify-center text-sm text-red-200">
              {tr("无法识别课程包“")}{requestedCoursePack}”
            </div>
          ) : coursePackLoad.error ? (
            <div className="flex h-full items-center justify-center text-sm text-red-200">
              {coursePackLoad.error}
            </div>
          ) : workspaceReady ? (
            <LearningWorkspace
              key={`${record.id}:${coursePackLoad.source?.pack.archiveSha256 ?? "live"}`}
              sessionId={record.id}
              initialDraft={newBoardDraft}
              worksheetItem={record.id === initialEntry.record.id ? initialEntry.worksheetItem : undefined}
              worksheetRequest={record.id === initialEntry.record.id ? worksheetRequest : undefined}
              onStartWorksheet={!guestCourse && worksheetPrototypeEnabled() ? startWorksheet : undefined}
              playbackMode={
                reviewSessionId === record.id ? "review" : "live"
              }
              initialAudio={
                wakeSessionId === record.id ? wakeAudio : null
              }
              conversationOptions={conversationOptions}
              voiceEnabled={!guestCourse && courseAccessMode !== "preview" && devicePreferences.voiceEnabled}
              courseAccessMode={courseAccessMode}
              onStartCourseInteraction={!guestCourse && courseAccessMode === "preview"
                ? startCourseInteraction
                : undefined}
              onUseTextMode={useTextMode}
              onUseVoiceMode={guestCourse ? undefined : useVoiceMode}
              onLearnerInput={guestCourse ? undefined : handleLearnerInput}
              onWhiteboardActivity={guestCourse ? undefined : handleWhiteboardActivity}
              closingInk={closingInk}
              onInkSaveHandlerChange={handleInkSaveHandlerChange}
              onTurnsChange={guestCourse ? undefined : handleTurnsChange}
              onBoardContextChange={handleBoardContextChange}
              onBack={() => void leaveTo("/")}
              onVoiceExit={finishAndLeave}
              ollFixture={ollFixture}
              coursePack={coursePackLoad.source ?? undefined}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-white/45">
              {coursePackLoad.loading ? tr("正在准备课程包…") : tr("正在恢复学习会话…")}
            </div>
          )}
          {!guestCourse && <UiProtocolQuestionHost />}
        </LearningSessionScope>
      </main>
    </div>
  );
}
