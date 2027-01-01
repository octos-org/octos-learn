import { setLocale, tr } from "@/i18n";
import { worksheetCanvas } from "../test/worksheet-canvas";
import * as worksheetApi from "./worksheet/worksheet-api";
import { inkFixture, pagedFixture, submittedFixture } from "./worksheet/worksheet-fixture";
import { renderLearning } from "../test/render-learning";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  INK_SELECTION_FORMAT,
  INK_SELECTION_FORMAT_VERSION,
  inkSvgChecksum,
  createInkDocumentRecord,
  type InkDocumentStore,
  type InkSelectionSnapshot,
} from "octos-lesson-language/ink-runtime";
import type {
  VoiceConversation,
  VoiceConversationOptions,
} from "@/home/voice/use-voice-conversation";
import type { Thread } from "@/store/thread-store";
import { unlockAudio } from "@/home/voice/audio-playback";
import { uploadFiles } from "@/api/chat";
import {
  buildDegradedVisualRetryContext,
  buildDegradedVisualRetryPrompt,
} from "./degraded-visual-retry";
import * as documents from "./learning-document-store";
import { ollPlaybackStorageKey } from "./oll/oll-playback-storage";
import * as boardRuntime from "./oll/oll-lesson-runtime";
import { LearningWorkspace } from "./learning-workspace";
import { saveSelectionEnhancementState, selectionSnapshotToPngFile } from "./selection-enhancements";
import { BridgeTimeoutError } from "@/runtime/ui-protocol-bridge";
import { SelectionRequestState } from "./selection-request-state";
import { loadWhiteboardQuestions, saveWhiteboardQuestions, whiteboardQuestionsStorageKey } from "./whiteboard-questions";
import * as admissionFastGate from "./admission-fast-gate";
import { LearnTraceRecorder } from "./learn-trace";
import type { CanonicalEvent } from "octos-lesson-language";
import { compilePlaybackOperations } from "octos-lesson-language/player";
import { BrowserLessonSession, parseCanonicalJsonl } from "octos-lesson-language/web-runtime";
import mathTwoPointsSource from "./oll/fixtures/math-two-points.canonical.jsonl?raw";

const historyRecordingMock = vi.hoisted(() => {
  const record = vi.fn(), stage = vi.fn();
  return { enabled: false, record, stage, recorder: { record, stage }, setClassroomBusy: vi.fn() };
});
import { getSelectedProfileId, setSelectedProfileId, setToken } from "@/api/client";
import { awardsHeld } from "./academy/award-events";
import * as guestProgress from "./academy/guest-progress";
import { getTeacher, teacherReactions } from "./teachers/teachers";

vi.mock("./history/use-learning-history", () => ({
  useLearningHistoryRecorder: () => ({
    recorder: historyRecordingMock.enabled ? historyRecordingMock.recorder : undefined,
    coordinator: { setClassroomBusy: historyRecordingMock.setClassroomBusy, retry: vi.fn() },
    status: { pending: 0, syncing: false, conversationPending: 0, error: "", checked: true },
    localStatus: { pendingWrites: 0, error: "" },
  }),
}));

const conversationMock = vi.hoisted(() => ({
  state: "idle" as "idle" | "starting",
  startupDetail: null as string | null,
    overrides: {} as Record<string, unknown>,
  turns: [] as VoiceConversation["turns"],
  threads: [] as Thread[],
  start: vi.fn(async () => undefined),
  stop: vi.fn(),
  startCamera: vi.fn(async () => true),
  stopCamera: vi.fn(),
  toggleCamera: vi.fn(),
  captureCurrentFrame: vi.fn(async () => null as File | null),
  cameraActive: false,
  cameraStream: null as MediaStream | null,
  lastSentFrameUrl: null as string | null,
  cameraSettings: {
    rotation: 0 as const,
    mirror: false,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    documentMode: true,
  },
  updateCameraSettings: vi.fn(),
  resetCameraSettings: vi.fn(),
  options: null as VoiceConversationOptions | null,
  optionsHistory: [] as VoiceConversationOptions[],
}));
const sessionFilesMock = vi.hoisted(() => ({
  getSessionFiles: vi.fn(async () => []),
  invokeSkillAction: vi.fn(async () => ({ action_id: "learning.selection.enhance", ok: true, results: [] })),
  listSkillActionJobs: vi.fn(async () => []),
  listSkillActions: vi.fn(async () => [] as unknown[]),
}));
const lessonActionsWithContext = ["learning.lesson.generate", "learning.lesson.generate-from-camera", "learning.lesson.generate-from-selection"]
  .map((id) => ({ id, input_schema: { properties: { learner_request: {}, teacher_profile: {}, learner_background: {}, sandbox_widgets_enabled: { type: "boolean" } } } }));
const backgroundMock = vi.hoisted(() => ({
  getMyMemory: vi.fn(async () => ({ long_term: "学生说过以后讲新内容先看图。" })),
  connected: vi.fn(() => false),
  runs: vi.fn(async () => ({ runs: [] })),
  learningMap: vi.fn(async () => ({ rules_version: "map-states-v1", through: 0, taxonomy: { commit: "cn-k12-v1" }, topics: [] })),
  achievements: vi.fn(async () => ({ rules_version: "achievements-v1", achievements: [] as unknown[] })),
}));
const sendMessageMock = vi.hoisted(() => vi.fn());
const narrationTtsMock = vi.hoisted(() => ({
  useOllNarrationTts: vi.fn(() => ({ error: null, preparing: false })),
}));
const inkRuntimeMock = vi.hoisted(() => ({
  mountInkRuntime: vi.fn(),
}));

// Thinking questions a test adds to the lesson the runtime opens (the fixtures have none).
const injectedReflections = vi.hoisted(() => ({ value: null as null | Array<{ id: string; prompt: string; answer?: string; anchor?: string; available: boolean }> }));
// Lessons a test adds after the one the runtime opens: each { id, title, steps, nodeIds }, all already played.
const injectedTopics = vi.hoisted(() => ({ value: null as null | Array<{ id: string; title: string; steps: string[]; nodeIds: string[] }> }));
// The practice a test adds to the lesson the runtime opens, as authored.
const injectedPractice = vi.hoisted(() => ({ value: null as null | object[] }));
const ollRuntimeOpens = vi.hoisted(() => [] as Array<{
  source: string | null;
  deliveredStepIds: string[];
}>);
vi.mock("./oll/use-oll-lesson-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./oll/use-oll-lesson-runtime")>();
  return {
    ...actual,
    useOllLessonRuntime: (options: Parameters<typeof actual.useOllLessonRuntime>[0]) => {
      ollRuntimeOpens.push({
        source: options.source,
        deliveredStepIds: (options.deliveredProgram ?? []).flatMap((event) =>
          event.step ? [event.step.id] : []),
      });
      const opened = actual.useOllLessonRuntime(options);
      const runtime = opened && injectedPractice.value ? { ...opened, studentTaskDefinitions: injectedPractice.value as unknown as typeof opened.studentTaskDefinitions } : opened;
      const injected = injectedReflections.value;
      if (!runtime || !injected) return runtime;
      // The first card the lesson writes poses each injected question.
      const anchor = runtime.board?.nodes ? Object.keys(runtime.board.nodes)[0] : undefined;
      const added = (injectedTopics.value ?? []).map(({ id, title, steps, nodeIds }) => ({ id, title, nodeIds,
        steps: steps.map((stepTitle, index) => ({ id: `${id}-${index}`, title: stepTitle, event_index: index, start_cursor: 0, end_cursor: 1, focus_targets: [], beats: [] })) }));
      return { ...runtime, outline: [...runtime.outline, ...added] as typeof runtime.outline,
        reflections: injected.map((reflection) => ({ ...reflection, anchor: reflection.anchor ?? anchor ?? "" })) };
    },
  };
});
vi.mock("@/api/chat", () => ({ uploadFiles: vi.fn() }));
vi.mock("@/api/sessions", () => ({
  getSessionFiles: sessionFilesMock.getSessionFiles,
}));
vi.mock("@/api/skill-actions", () => ({
  invokeSkillAction: sessionFilesMock.invokeSkillAction,
  listSkillActionJobs: sessionFilesMock.listSkillActionJobs,
  listSkillActions: sessionFilesMock.listSkillActions,
}));
vi.mock("@/runtime/ui-protocol-send", () => ({ sendMessage: sendMessageMock }));
vi.mock("@/settings/settings-api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/settings/settings-api")>(),
  getMyMemory: backgroundMock.getMyMemory,
}));
vi.mock("@/runtime/ui-protocol-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/runtime/ui-protocol-runtime")>();
  return { ...actual, getAnyConnectedBridge: (...args: Parameters<typeof actual.getAnyConnectedBridge>) => backgroundMock.connected() ? ({} as never) : actual.getAnyConnectedBridge(...args) };
});
vi.mock("./history/history-api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./history/history-api")>(),
  openHistoryApi: vi.fn(async () => ({ runs: backgroundMock.runs, learningMap: backgroundMock.learningMap, achievements: backgroundMock.achievements })),
}));
vi.mock("@/home/voice/audio-playback", async importOriginal => ({
  ...await importOriginal<typeof import("@/home/voice/audio-playback")>(), unlockAudio: vi.fn(),
}));
vi.mock("@/home/voice/camera-preview", () => ({
  CameraPreview: () => <canvas data-testid="camera-preview" />,
}));
vi.mock("./oll/use-oll-narration-tts", () => ({
  useOllNarrationTts: narrationTtsMock.useOllNarrationTts,
}));
vi.mock("./oll/oll-ink-runtime", () => ({
  mountInkRuntime: inkRuntimeMock.mountInkRuntime,
}));
vi.mock("./selection-enhancements", async (importOriginal) => ({
  ...await importOriginal<typeof import("./selection-enhancements")>(),
  // jsdom draws no picture, so a selection is classified only in the test that supplies one.
  selectionSnapshotToPngFile: vi.fn(async () => { throw new Error("no canvas"); }),
  selectionContextToPngFile: vi.fn(async () =>
    new File(["selection"], "selection.png", { type: "image/png" }),
  ),
}));
vi.mock("@/store/projection-render-adapter", () => ({
  useRenderThreads: () => conversationMock.threads,
}));
vi.mock("@/home/use-ominix-runtime-summary", () => ({
  useOminixRuntimeSummary: () => ({
    ready: true,
    inputReady: true,
    // A configured profile can accept text before its voice runtime starts.
    llmReady: false,
    ttsReady: true,
    loading: false,
  }),
}));
vi.mock("@/home/voice/use-voice-conversation", () => ({
  useVoiceConversation: (
    _sessionId: string,
    _historyTopic: string | undefined,
    _onExit: (() => void) | undefined,
    options: VoiceConversationOptions,
  ) => {
    conversationMock.options = options;
    conversationMock.optionsHistory.push(options);
    return {
    state: conversationMock.state,
    startupDetail: conversationMock.startupDetail,
    lastUserText: "",
    lastAssistantText: conversationMock.turns.at(-1)?.assistantText ?? "",
    turns: conversationMock.turns,
    error: null,
    start: conversationMock.start,
    stop: conversationMock.stop,
    interrupt: vi.fn(),
    cameraActive: conversationMock.cameraActive,
    cameraStream: conversationMock.cameraStream,
    lastSentFrameUrl: conversationMock.lastSentFrameUrl,
    cameraError: null,
    cameraSettings: conversationMock.cameraSettings,
    updateCameraSettings: conversationMock.updateCameraSettings,
    resetCameraSettings: conversationMock.resetCameraSettings,
    startCamera: conversationMock.startCamera,
    stopCamera: conversationMock.stopCamera,
    toggleCamera: conversationMock.toggleCamera,
    captureCurrentFrame: conversationMock.captureCurrentFrame,
    generating: false,
    exiting: false,
    visual: null,
    dismissVisual: vi.fn(),
    ...conversationMock.overrides,
    };
  },
}));

describe("LearningWorkspace", () => {
  it("builds a component-only retry request that preserves the existing board", () => {
    const degraded = {
      boardId: "learning-board-session-1",
      boardRevision: 12,
      nodeId: "lesson:node:paraboloid-scene",
      visualId: "paraboloid-scene",
      surface: "scene3d",
      purpose: "展示可旋转的抛物面与水平截面",
      title: "这个互动画面暂时没有生成成功",
    };
    expect(buildDegradedVisualRetryPrompt(degraded)).toBe(
      "请重新生成没有成功展示的三维场景“展示可旋转的抛物面与水平截面”。只补充这个画面，不要重做整堂课。",
    );
    const context = buildDegradedVisualRetryContext(degraded);
    expect(context).toContain("request_source: explicit_board_follow_up");
    expect(context).toContain("board_id: learning-board-session-1");
    expect(context).toContain("board_revision: 12");
    expect(context).toContain('"target_id":"lesson:node:paraboloid-scene"');
    expect(context).toContain('"as":"failed-visual"');
  });

  beforeEach(() => {
    cleanup();
    historyRecordingMock.enabled = false; historyRecordingMock.record.mockClear(); historyRecordingMock.stage.mockClear();
    conversationMock.turns = [];
    conversationMock.threads = [];
    conversationMock.state = "idle";
    conversationMock.overrides = {};
    conversationMock.startupDetail = null;
    conversationMock.start.mockClear();
    conversationMock.stop.mockClear();
    conversationMock.startCamera.mockClear();
    conversationMock.stopCamera.mockClear();
    conversationMock.toggleCamera.mockClear();
    conversationMock.captureCurrentFrame.mockReset();
    conversationMock.captureCurrentFrame.mockResolvedValue(null);
    conversationMock.cameraActive = false;
    conversationMock.cameraStream = null;
    conversationMock.lastSentFrameUrl = null;
    conversationMock.cameraSettings = {
      rotation: 0,
      mirror: false,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
      documentMode: true,
    };
    conversationMock.updateCameraSettings.mockClear();
    conversationMock.resetCameraSettings.mockClear();
    conversationMock.options = null;
    conversationMock.optionsHistory = [];
    narrationTtsMock.useOllNarrationTts.mockClear();
    narrationTtsMock.useOllNarrationTts.mockReturnValue({
      error: null,
      preparing: false,
    });
    inkRuntimeMock.mountInkRuntime.mockReset();
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => {
      const state = {
        mode: "navigate" as const,
        component_count: 0,
        selected_count: 0,
        pen_color: "#176b62",
        selection_color: null,
        selection_input: "unknown" as const,
        selection_mode: "rectangle" as const,
        selection_revision: 0,
        document_version: 0,
        saved: true,
      };
      return {
        ready: Promise.resolve(),
        state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        setPenColor: vi.fn(),
        setSelectionColor: vi.fn(),
        setSelectionMode: vi.fn(),
        selectAll: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
        mergeSavedDocument: vi.fn(async () => null),
        destroy: vi.fn(async () => undefined),
      };
    });
    sessionFilesMock.getSessionFiles.mockReset();
    sessionFilesMock.getSessionFiles.mockResolvedValue([]);
    sessionFilesMock.invokeSkillAction.mockReset();
    sessionFilesMock.invokeSkillAction.mockResolvedValue({
      action_id: "learning.selection.enhance",
      ok: true,
      results: [],
    });
    sessionFilesMock.listSkillActionJobs.mockReset();
    sessionFilesMock.listSkillActionJobs.mockResolvedValue([]);
    sessionFilesMock.listSkillActions.mockReset();
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext);
    backgroundMock.connected.mockReset();
    backgroundMock.connected.mockReturnValue(false);
    sendMessageMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    guestProgress.clearGuestProgress();
    delete document.documentElement.dataset.runtimePlatform;
    vi.useRealTimers();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the live camera and the exact frame sent with the voice turn", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    conversationMock.cameraActive = true;
    conversationMock.cameraStream = {
      getTracks: () => [],
    } as unknown as MediaStream;
    conversationMock.lastSentFrameUrl = "blob:sent-frame";

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-camera-feedback"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByTestId("camera-preview")).toBeTruthy();
    expect(screen.getByText(tr("老师看到的画面"))).toBeTruthy();
    expect(
      screen.getByAltText("本轮已发送给老师的画面").getAttribute("src"),
    ).toBe("blob:sent-frame");
    expect(screen.getByText(tr("本轮已发送"))).toBeTruthy();
  });

  it("answers a tap that interrupts the teacher with the teacher's short fixed line", async () => {
    conversationMock.state = "speaking";
    await renderLearning(
      <LearningWorkspace sessionId="learn-voice-interrupt" voiceEnabled onBack={vi.fn()} />,
    );
    vi.useFakeTimers();
    try {
      fireEvent.click(document.querySelector(".octos-teacher-avatar")!);
      expect(screen.getByText(getTeacher("alan").reactions.interrupted)).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
      expect(screen.queryByText(getTeacher("alan").reactions.interrupted)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads new achievements after an upload and holds their ceremony while a lesson is in progress", async () => {
    setToken("award-token");
    await renderLearning(<LearningWorkspace sessionId="learn-award" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" />);
    expect(await screen.findByText("连接 AD：一步一步看懂 SSS 全等")).toBeTruthy();
    // The fixture lesson has started but not finished.
    await waitFor(() => expect(awardsHeld()).toBe(true));
    act(() => { window.dispatchEvent(new CustomEvent("octos:history-uploaded", { detail: { owner: "o", uploaded: 1 } })); });
    await waitFor(() => expect(backgroundMock.achievements).toHaveBeenCalled());
    // No caption repeats what the ceremony announces.
    expect(screen.queryByText(/颁发「/)).toBeNull();
  });

  it("shows an explicit startup panel while voice dependencies are loading", async () => {
    conversationMock.state = "starting";
    conversationMock.startupDetail = "正在连接语音识别服务并启动人声检测…";

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-starting"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByRole("status", {
      name: tr("正在准备语音识别"),
    }).textContent).toContain("正在连接语音识别服务并启动人声检测");
    expect(screen.getByText(new RegExp(tr("首次使用需要加载约 17 MB，请保持页面打开。").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ""))).toBeTruthy();
  });

  it("announces a lesson, on the board and by the teacher, only once the learner's words are being answered", async () => {
    const lessonPanel = () => screen.queryByLabelText(/正在搭建这节课/);
    const board = <LearningWorkspace sessionId="learn-voice-recognizing" voiceEnabled onBack={vi.fn()} />;
    conversationMock.state = "thinking";
    const preparing = teacherReactions(getTeacher("alan")).preparing;
    conversationMock.overrides = { answering: false };
    await renderLearning(board);
    expect(lessonPanel()).toBeNull();
    expect(document.body.textContent).not.toContain(preparing);
    cleanup();
    conversationMock.overrides = { answering: true };
    await renderLearning(board);
    expect(lessonPanel()).toBeTruthy();
    expect(document.body.textContent).toContain(preparing);
  });

  it("switches voice off when the microphone fails, and keeps saying why", async () => {
    conversationMock.state = "error";
    conversationMock.overrides = { microphoneFailed: true, error: "没有找到麦克风。", cameraError: "没有找到摄像头。" };
    const onUseTextMode = vi.fn();
    const board = (voiceEnabled: boolean) =>
      <LearningWorkspace sessionId="learn-no-microphone" voiceEnabled={voiceEnabled} onUseTextMode={onUseTextMode} onBack={vi.fn()} />;
    const view = await renderLearning(board(true));
    expect(onUseTextMode).toHaveBeenCalledOnce();
    conversationMock.state = "idle";
    await act(async () => { view.rerender(board(false)); });
    expect(screen.getByRole("button", { name: tr("启用语音") }).getAttribute("aria-pressed")).toBe("false");
    // Both devices can be missing at once; neither message hides the other.
    expect(screen.getByRole("alert").textContent).toBe("没有找到麦克风。 没有找到摄像头。");
    expect(onUseTextMode).toHaveBeenCalledOnce();
  });

  it("shows a camera failure beside an earlier failure to turn voice on", async () => {
    const onUseVoiceMode = vi.fn(async () => { throw new Error("没有找到麦克风。"); });
    const board = <LearningWorkspace sessionId="learn-no-devices" voiceEnabled={false} onUseVoiceMode={onUseVoiceMode} onBack={vi.fn()} />;
    const view = await renderLearning(board);
    await act(async () => { screen.getByRole("button", { name: tr("启用语音") }).click(); });
    expect(screen.getByRole("alert").textContent).toBe("没有找到麦克风。");
    conversationMock.overrides = { cameraError: "没有找到摄像头。" };
    await act(async () => { view.rerender(<LearningWorkspace sessionId="learn-no-devices" voiceEnabled={false} onUseVoiceMode={onUseVoiceMode} onBack={vi.fn()} />); });
    expect(screen.getByRole("alert").textContent).toBe("没有找到麦克风。 没有找到摄像头。");
  });

  it("leaves voice on for an error that is not the microphone's", async () => {
    conversationMock.state = "error";
    conversationMock.overrides = { error: "语音服务状态检查失败，请检查网络后重试。" };
    const onUseTextMode = vi.fn();
    await renderLearning(<LearningWorkspace sessionId="learn-voice-network" voiceEnabled onUseTextMode={onUseTextMode} onBack={vi.fn()} />);
    expect(onUseTextMode).not.toHaveBeenCalled();
  });

  it("lets the learner calibrate the exact camera frame sent to the teacher", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    conversationMock.cameraActive = true;
    conversationMock.cameraStream = {
      getTracks: () => [],
    } as unknown as MediaStream;

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-camera-calibration"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      screen.getByRole("button", { name: tr("调整摄像头画面") }).click();
    });
    screen.getByRole("button", { name: tr("向右旋转摄像头画面") }).click();
    expect(conversationMock.updateCameraSettings).toHaveBeenCalledWith({
      rotation: 90,
    });
    expect(
      screen.getByRole("button", { name: new RegExp(tr("试卷清晰模式").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "") }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("lets text mode enable voice without also enabling the camera", async () => {
    const onUseVoiceMode = vi.fn(async () => undefined);
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-enable-voice"
        voiceEnabled={false}
        onUseVoiceMode={onUseVoiceMode}
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      screen.getByRole("button", { name: tr("启用语音") }).click();
      await Promise.resolve();
    });
    expect(onUseVoiceMode).toHaveBeenCalledTimes(1);
    expect(conversationMock.toggleCamera).not.toHaveBeenCalled();
  });

  it.each([true, false])("offers guest help without credentials, service warnings or live inputs (embedded: %s)", async isEmbedded => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ enabled: false, active: false })));
    narrationTtsMock.useOllNarrationTts.mockReturnValue({ error: "recording unavailable", preparing: false });
    const checkpoints = vi.spyOn(documents, "createIndexedPlaybackStore");
    await renderLearning(<LearningWorkspace sessionId="guest-pack" courseAccessMode="instance" onBack={vi.fn()}
      coursePack={{ isEmbedded, id: "math-two-points", pack: {
        archiveSha256: "a".repeat(64), events: parseCanonicalJsonl(mathTwoPointsSource),
        manifest: { packId: "math-two-points", version: "1.0.0", title: "两点", narration: { segments: [] } },
      } } as never} />);
    expect(await screen.findByText(tr("问老师"))).toBeTruthy();
    expect(checkpoints).not.toHaveBeenCalled();
    expect(document.querySelectorAll(".learning-error")).toHaveLength(0);
    expect(document.querySelector(".guest-orientation")?.textContent).toContain(tr("横屏观看，图形更清晰，拖动互动控件更方便"));
    expect(screen.queryByText(/API Key|TTS|ASR/u)).toBeNull();
    expect(document.querySelector(".learning-runtime-warning")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(sessionFilesMock.listSkillActions).not.toHaveBeenCalled();
    expect(sessionFilesMock.getSessionFiles).not.toHaveBeenCalled();
    expect(conversationMock.start).not.toHaveBeenCalled();
  });

  function publicCourse() {
    const events = parseCanonicalJsonl(mathTwoPointsSource);
    const beatId = events[1].step!.beats[0].id;
    const track = (id: string) => ({
      manifestUrl: `/api/learn/course-packs/math-two-points/1.0.0/voices/${id}/manifest.json`,
      manifestSha256: "c".repeat(64),
    });
    return {
      id: "math-two-points", defaultTeacher: "alan", voiceTracks: { doudou: track("doudou"), sufei: track("sufei") },
      pack: {
        archiveSha256: "a".repeat(64), events, files: new Map([["one.mp3", new Uint8Array([1])]]),
        manifest: {
          packId: "math-two-points", version: "1.0.0", title: "两点",
          capabilities: { offlinePlayback: true, offlineNarration: true, interactiveWhiteboard: true, liveAi: "none" },
          narration: { segments: [{ beatId, file: "one.mp3", durationMs: 1100 }] },
        },
      },
    };
  }

  it.each(["web", "android"])("offers all verified teachers and temporary guest ink on %s without private services", async platform => {
    vi.useFakeTimers();
    document.documentElement.dataset.runtimePlatform = platform;
    if (platform === "android") {
      vi.stubGlobal("OctosNativeTts", { playAudio: vi.fn() });
      vi.stubGlobal("Audio", vi.fn(() => ({ playbackRate: 1, preservesPitch: false })));
    }
    const request = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", request);
    const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
    const saved = vi.spyOn(documents.indexedInkStore, "save");
    const source = publicCourse();
    await renderLearning(<LearningWorkspace sessionId="guest-play" onBack={vi.fn()} coursePack={source as never} />);
    const speed = screen.getByLabelText(tr("播放速度")) as HTMLSelectElement;
    expect(speed.value).toBe("0.85");
    const picker = screen.getByLabelText(tr("选择陪学老师")) as HTMLSelectElement;
    expect([...picker.options].map(item => item.value)).toEqual(["alan", "doudou", "sufei"]);
    expect(screen.getByRole("button", { name: tr("书写笔迹") })).toBeTruthy();
    expect(screen.getByText(/仅本次课堂可见|This lesson only/u)).toBeTruthy();
    const props = board.mock.calls.at(-1)![0];
    expect(props.learnerCameraHold).toBe(true);
    expect(props.onClassifyInkSelection).toBeUndefined();
    expect(props.onAskInkSelection).toBeUndefined();
    expect(props.onRetryDegradedVisual).toBeUndefined();
    expect(props.onInkActivity).toBeUndefined();
    const { store, storageKey } = inkRuntimeMock.mountInkRuntime.mock.calls.at(-1)![0];
    const stroke = { content_revision: 1 };
    await store.save(storageKey, stroke);
    expect(await store.load(storageKey)).toEqual(stroke);
    expect(saved).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({ playing: true, recordedOnly: true, adjustableRecording: true, playbackRate: 0.85, prefetchEnabled: false }));
    fireEvent.change(speed, { target: { value: "1" } });
    for (const id of ["doudou", "sufei"] as const) {
      await act(async () => { fireEvent.change(picker, { target: { value: id } }); });
      expect(picker.value).toBe(id);
      expect(request).toHaveBeenCalledWith(
        source.voiceTracks[id].manifestUrl, expect.objectContaining({ redirect: "error" }));
    }
    fireEvent.change(picker, { target: { value: "alan" } });
    expect(picker.value).toBe("alan");
    expect(speed.value).toBe("1");
    expect(board.mock.calls.at(-1)![0].runtime?.playbackSpeed).toBe(1);
    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({ adjustableRecording: true, playbackRate: 1 }));
    expect(request.mock.calls.every(([url]) => String(url).startsWith("/api/learn/course-packs/"))).toBe(true);
    expect(narrationTtsMock.useOllNarrationTts.mock.calls.every(([options]) => options.recordedOnly)).toBe(true);
    expect(sessionFilesMock.listSkillActions).not.toHaveBeenCalled();
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
    expect(sessionFilesMock.getSessionFiles).not.toHaveBeenCalled();
    expect(conversationMock.start).not.toHaveBeenCalled();
    expect(historyRecordingMock.stage).not.toHaveBeenCalled();
  });

  it("shows the recording play button only during a blocked course and leaves the lesson playing on click", async () => {
    vi.useFakeTimers();
    const course = publicCourse();
    const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
    const lesson = () => <LearningWorkspace sessionId="guest-autoplay" onBack={vi.fn()} coursePack={course as never} />;
    const view = await renderLearning(lesson());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    const button = () => screen.queryByRole("button", { name: tr("播放课程") });
    expect(button()).toBeNull();
    const blocked = { error: null, preparing: false, waitingForGesture: true };
    narrationTtsMock.useOllNarrationTts.mockReturnValue(blocked);
    view.rerender(lesson());
    expect(button()).not.toBeNull();
    expect(screen.queryByRole("button", { name: tr("暂停 OLL 课程") })).toBeNull();
    expect(document.querySelector(".octos-teacher-avatar")?.getAttribute("data-state")).toBe("idle");
    expect(document.querySelector(".octos-teacher-state")?.textContent).toBe(tr("准备好了"));
    fireEvent.click(button()!);
    expect(board.mock.calls.at(-1)![0].runtime?.playing).toBe(true);
    narrationTtsMock.useOllNarrationTts.mockReturnValue({ error: null, preparing: false });
    view.rerender(lesson());
    expect(button()).toBeNull();
    expect(screen.getByRole("button", { name: tr("暂停 OLL 课程") })).toBeTruthy();
    expect(document.querySelector(".octos-teacher-avatar")?.getAttribute("data-state")).toBe("speaking");
    expect(document.querySelector(".octos-teacher-state")?.textContent).toBe(tr("课程播放中"));
  });

  it.each(["live", "review"] as const)("marks the guest course on %s playback only, once per start and real end, never on a seek", async mode => {
    const note = vi.spyOn(guestProgress, "noteGuestCourse");
    const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
    const runtime = () => board.mock.calls.at(-1)![0].runtime!;
    const audio = () => narrationTtsMock.useOllNarrationTts.mock.calls.at(-1)![0]!;
    const course = publicCourse();
    vi.useFakeTimers();
    await renderLearning(<LearningWorkspace sessionId="guest-evidence" playbackMode={mode} onBack={vi.fn()} coursePack={course as never} />);
    if (mode === "review") {
      expect(runtime().playing).toBe(false);
      expect(note).not.toHaveBeenCalled();
      act(() => runtime().restart());
    }
    await act(() => vi.advanceTimersByTimeAsync(600));
    const pack = { packId: "math-two-points", version: "1.0.0", title: "两点" };
    expect(note).toHaveBeenCalledExactlyOnceWith({ ...pack, completed: false });
    if (mode === "review") {
      act(() => runtime().viewStep(runtime().outline[0].steps[0].id));
      expect(note).toHaveBeenCalledOnce();
      act(() => runtime().restart());
    }
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(audio().playing).toBe(true);
    act(() => audio().onPlaybackStart(audio().narrationId));
    act(() => audio().onPlaybackEnd(audio().narrationId, "ended"));
    act(() => audio().onPlaybackComplete(audio().narrationId, audio().playbackKey));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(runtime().deliverySettled).toBe(true);
    expect(note).toHaveBeenCalledTimes(2);
    expect(note).toHaveBeenLastCalledWith({ ...pack, completed: true });
    act(() => runtime().restart());
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(note).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["web", true, true],
    ["android", true, false],
    ["native bridge", true, false],
    ["modern Android", true, true],
    ["legacy", false, false],
    ["missing recording", false, false],
    ["guest missing recording", true, false],
    ["missing beat", false, false],
  ] as const)("uses compatible narration and speed controls for %s CoursePacks", async (mode, recordedOnly, adjustable) => {
    if (mode !== "guest missing recording") setToken("signed-in");
    const events = parseCanonicalJsonl(mathTwoPointsSource);
    const segments = events.flatMap(event => event.step?.beats ?? []).filter(beat => beat.narration?.text)
      .map(beat => ({ beatId: beat.id, file: beat.id + ".mp3", durationMs: 1100 }));
    if (mode === "legacy") segments.length = 0;
    if (mode === "missing beat") segments.pop();
    const files = new Map(segments.map(segment => [segment.file, new Uint8Array([1])]));
    if (mode.endsWith("missing recording")) files.clear();
    if (mode === "native bridge" || mode === "modern Android") vi.stubGlobal("OctosNativeTts", { playAudio: vi.fn() });
    if (mode === "android" || mode === "modern Android") document.documentElement.dataset.runtimePlatform = "android";
    if (mode === "modern Android") vi.stubGlobal("Audio", vi.fn(() => ({ playbackRate: 1, webkitPreservesPitch: false })));
    if (mode === "native bridge" || mode === "android") vi.stubGlobal("Audio", vi.fn(() => ({ playbackRate: 1 })));
    try {
      await renderLearning(<LearningWorkspace sessionId="pack-speed" courseAccessMode="preview" onBack={vi.fn()}
        coursePack={{ isEmbedded: mode === "guest missing recording", id: "math-two-points", pack: {
          archiveSha256: "a".repeat(64), events, files,
          manifest: { packId: "math-two-points", version: "1.0.0", title: "两点", narration: { segments },
            capabilities: { offlineNarration: mode !== "legacy" } },
        } } as never} />);
      fireEvent.click(await screen.findByRole("button", { name: tr("重新播放 OLL 课程") }));
      const selector = screen.queryByLabelText<HTMLSelectElement>(tr("播放速度"));
      expect(Boolean(selector)).toBe(adjustable);
      if (selector) {
        expect(selector.value).toBe("0.85");
        expect([...selector.options].map(option => option.value)).toEqual(["0.75", "0.85", "1", "1.25", "1.5", "2"]);
        expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
          expect.objectContaining({ adjustableRecording: true, playbackRate: 0.85 }));
        fireEvent.change(selector, { target: { value: "2" } });
      }
      await waitFor(() => expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true, recordedOnly, adjustableRecording: adjustable, playbackRate: adjustable ? 2 : 1, resolveAudio: expect.any(Function) }),
      ));
    } finally {
      if (mode === "android" || mode === "modern Android") delete document.documentElement.dataset.runtimePlatform;
    }
  });

  it("fast-starts a follow-up and keeps spoken playback at 2× → 1× → 2×", async () => {
    setToken("signed-in");
    const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
    const clock = vi.spyOn(BrowserLessonSession.prototype, "setSpeed");
    const runtime = () => board.mock.calls.at(-1)![0].runtime!;
    const audio = () => narrationTtsMock.useOllNarrationTts.mock.calls.at(-1)![0]!;
    const events = parseCanonicalJsonl(mathTwoPointsSource);
    const beatId = events[1].step!.beats[0].id;
    sessionFilesMock.getSessionFiles.mockResolvedValue([{
      filename: "follow.octos-lesson.json", path: "study/oll/follow.octos-lesson.json",
      size_bytes: 100, modified_at: "2026-10-09T10:00:00Z",
    }]);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "zh-CN", title: "追问", goals: ["观察"] },
      steps: [{ key: "more", purpose: "解释", beats: [{ key: "first", say: "再看一次。", actions: [{
        do: "write", as: "note", kind: "text", role: "concept",
        content: { text: "追问" }, place: { relation: "new_region" },
      }] }] }],
      close: { summary: "总结", focus: ["note"] },
    })));
    await renderLearning(<LearningWorkspace sessionId="pack-follow-speed" onBack={vi.fn()}
      coursePack={{ id: "math-two-points", pack: {
        archiveSha256: "a".repeat(64), events, files: new Map([["one.mp3", new Uint8Array([1])]]),
        manifest: { packId: "math-two-points", version: "1.0.0", capabilities: { offlineNarration: true },
          narration: { segments: [{ beatId, file: "one.mp3", durationMs: 1100 }] } },
      } } as never} />);
    await waitFor(() => expect(runtime()?.outline).toHaveLength(2));
    const [pack, follow] = runtime().outline;
    expect(follow.questionId).toBeTruthy();
    vi.useFakeTimers();
    act(() => runtime().playStep(pack.steps[0].id));
    expect(runtime().playbackSpeed).toBe(0.85);
    expect(audio()).toMatchObject({ playbackRate: 0.85, recordedOnly: true, adjustableRecording: true });
    fireEvent.change(screen.getByLabelText(tr("播放速度")), { target: { value: "2" } });
    const check = (speed: number) => {
      expect(clock).toHaveBeenLastCalledWith(speed);
      expect(runtime().playbackSpeed).toBe(speed);
      expect(audio()).toMatchObject({ playbackRate: speed, recordedOnly: speed === 2 });
    };
    check(2);
    act(() => runtime().playStep(follow.steps[0].id));
    expect(clock).toHaveBeenLastCalledWith(6);
    expect(runtime().playbackSpeed).toBe(6);
    expect(audio()).toMatchObject({ playbackRate: 1, recordedOnly: false, adjustableRecording: false });
    expect(screen.queryByLabelText(tr("播放速度"))).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(audio().text).toBe("再看一次。");
    check(1);
    act(() => audio().onPlaybackStart(audio().narrationId));
    check(1);
    act(() => audio().onPlaybackComplete(audio().narrationId, audio().playbackKey));
    check(1);
    act(() => runtime().playStep(pack.steps[0].id));
    check(2);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(audio().narrationId).toBe(beatId);
    check(2);
  });

  it("keeps a CoursePack preview read-only until the learner opts in", async () => {
    setToken("signed-in");
    const onStartCourseInteraction = vi.fn();
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-pack-preview"
        voiceEnabled={false}
        courseAccessMode="preview"
        onStartCourseInteraction={onStartCourseInteraction}
        coursePack={{
          id: "grade-3-math",
          pack: {
            archiveSha256: "a".repeat(64),
            events: [{
              dsl: "octos.lesson",
              version: "0.1",
              profile: "canonical",
              event: "lesson.open",
              lesson_id: "lesson-preview",
              sequence: 0,
              board: {
                board_id: "board-preview",
                base_revision: 0,
                region_intent: "new_topic",
              },
              lesson: {
                mode: "explain",
                language: "zh-CN",
                title: "预览课",
                goals: ["验证预览边界"],
              },
            }],
            manifest: {
              packId: "grade-3-math",
              version: "1.0.0",
              narration: { voiceId: "fixture", segments: [] },
            },
          },
        } as never}
        onBack={vi.fn()}
      />,
    );

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: tr("启用语音") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("启用摄像头") })).toBeNull();
    expect(screen.getByRole("button", { name: tr("开始互动学习") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("开始互动学习") }));
    expect(onStartCourseInteraction).toHaveBeenCalledOnce();
    await act(async () => Promise.resolve());
    expect(inkRuntimeMock.mountInkRuntime).not.toHaveBeenCalled();
  });

  it("replays a read-only CoursePack without persisting an ink replay header", async () => {
    const sessionId = "learn-preview-replay";
    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        courseAccessMode="preview"
        coursePack={{
          id: "math-two-points",
          pack: {
            archiveSha256: "a".repeat(64),
            events: parseCanonicalJsonl(mathTwoPointsSource),
            manifest: {
              packId: "math-two-points",
              version: "1.0.0",
              narration: { voiceId: "fixture", segments: [] },
            },
          },
        }}
        onBack={vi.fn()}
      />,
    );
    const replay = await screen.findByRole("button", { name: tr("重新播放 OLL 课程") });
    expect((replay as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(replay);
    fireEvent.click(replay);
    await documents.flushLearningDocumentWrites();
    expect(inkRuntimeMock.mountInkRuntime).not.toHaveBeenCalled();
    expect(await documents.learningDocument.load(`octos-learning-ink-replay:v1:${sessionId}`)).toBeUndefined();
    expect(localStorage.getItem(`octos-learning-ink-run:v2:${sessionId}`)).toBeNull();
  });

  it("leaves a CoursePack preview's camera as it always was: moving the board does not hold it (North Star M1b)", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-pack-preview-camera"
        voiceEnabled={false}
        courseAccessMode="preview"
        coursePack={{
          id: "grade-3-math",
          pack: {
            archiveSha256: "a".repeat(64),
            events: [{
              dsl: "octos.lesson", version: "0.1", profile: "canonical", event: "lesson.open",
              lesson_id: "lesson-preview", sequence: 0,
              board: { board_id: "board-preview", base_revision: 0, region_intent: "new_topic" },
              lesson: { mode: "explain", language: "zh-CN", title: "预览课", goals: ["验证预览边界"] },
            }],
            manifest: { packId: "grade-3-math", version: "1.0.0", narration: { voiceId: "fixture", segments: [] } },
          },
        } as never}
        onBack={vi.fn()}
      />,
    );
    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 360, clientY: 260 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    await act(async () => Promise.resolve());
    expect(screen.queryByTestId("follow-lesson")).toBeNull();
  });

  it("keeps the camera independent in text mode and opens settings from its preview", async () => {
    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-camera-settings-in-text-mode"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: tr("调整摄像头画面") })).toBeNull();
    screen.getByRole("button", { name: tr("启用摄像头") }).click();
    expect(conversationMock.toggleCamera).toHaveBeenCalledTimes(1);

    conversationMock.cameraActive = true;
    conversationMock.cameraStream = {
      getTracks: () => [],
    } as unknown as MediaStream;
    view.rerender(
      <LearningWorkspace
        sessionId="learn-camera-settings-in-text-mode"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      screen.getByRole("button", { name: tr("调整摄像头画面") }).click();
      await Promise.resolve();
    });

    expect(conversationMock.startCamera).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: tr("调整老师看到的画面") })).toBeTruthy();
    screen.getByRole("button", { name: tr("关闭摄像头画面设置") }).click();
    expect(conversationMock.stopCamera).not.toHaveBeenCalled();
  });

  it("releases microphone capture when switching from voice to text mode", async () => {
    const { rerender } = await renderLearning(
      <LearningWorkspace
        sessionId="learn-switch-to-text"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );
    expect(conversationMock.start).toHaveBeenCalledTimes(1);

    rerender(
      <LearningWorkspace
        sessionId="learn-switch-to-text"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect(conversationMock.stop).toHaveBeenCalledWith({
      preserveCamera: true,
    });
  });

  it("does not project ordinary assistant prose onto the OLL whiteboard", async () => {
    const longReply =
      "第一步：先看 $x^2 + 6x$。配方公式是 $(x+b)^2=x^2+2bx+b^2$。\n\n所以得到 $y=(x+3)^2-4$。";
    conversationMock.turns = [
      {
        id: "turn-1",
        userText: "把 y = x² + 6x + 5 配方，并说出顶点。",
        assistantText: longReply,
        awaitingTranscript: false,
      },
    ];

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-test"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByText(tr("向 Octos 提问，我们从这里开始"))).toBeTruthy();
    expect(screen.queryByText(longReply)).toBeNull();
    expect(screen.queryByRole("button", { name: "下一步" })).toBeNull();
  });

  it("provides the shared handwriting toolbar on a new blank whiteboard", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-blank-whiteboard-ink"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(inkRuntimeMock.mountInkRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          storageKey: "octos-learning-ink:v1:learn-blank-whiteboard-ink",
          documentId:
            "learning-session:learn-blank-whiteboard-ink:student-ink",
        }),
      );
      expect(screen.getByLabelText(tr("白板书写工具"))).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: tr("书写笔迹") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("擦除笔迹") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("框选多个笔迹") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "自由圈选笔迹" })).toBeNull();
  });

  it("places the gesture input toggle alongside voice and camera controls", async () => {
    localStorage.setItem("octos-learn-experiment-air-writing", "true");
    try {
      await renderLearning(<LearningWorkspace sessionId="learn-gesture-input" voiceEnabled={false} onBack={vi.fn()} />);
      const gestures = await screen.findByRole("button", { name: tr("启用手势") });
      const actions = gestures.closest(".learning-workspace-actions");
      expect(actions?.contains(screen.getByRole("button", { name: tr("启用语音") }))).toBe(true);
      expect(actions?.contains(screen.getByRole("button", { name: tr("启用摄像头") }))).toBe(true);
      expect(screen.getByLabelText(tr("白板书写工具")).contains(gestures)).toBe(false);
      expect(screen.queryByRole("button", { name: tr("手势练习") })).toBeNull();
    } finally { localStorage.removeItem("octos-learn-experiment-air-writing"); }
  });

  it("speaks a completed plain reply without covering the board with a notice", async () => {
    vi.useFakeTimers();
    conversationMock.turns = [{
      id: "camera-clarification",
      userText: "这道题怎么写",
      assistantText: "画面有些模糊，请把试卷转正并移近一点。",
      awaitingTranscript: false,
    }];
    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-camera-clarification"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnComplete?.("camera-clarification");
      view.rerender(
        <LearningWorkspace
          sessionId="learn-camera-clarification"
          voiceEnabled
          onBack={vi.fn()}
        />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(2_600);
    });

    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enabled: true,
        playing: true,
        text: "画面有些模糊，请把试卷转正并移近一点。",
        narrationId: "plain-reply:camera-clarification",
      }),
    );
    expect(screen.queryByText(/本轮没有更新白板/)).toBeNull();
  });

  it("pins an English course request before a UI language switch and submits only once", async () => {
    historyRecordingMock.enabled = true;
    setLocale("en-US", false);
    await renderLearning(<LearningWorkspace sessionId="learn-language-pinning" voiceEnabled={false} onBack={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请解释勾股定理 x²+y²=z²" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    act(() => setLocale("zh-CN", false));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith("learn-language-pinning", "learning.lesson.generate", expect.objectContaining({ language: "en-US", learner_request: "请解释勾股定理 x²+y²=z²" }));
    expect(sendMessageMock).not.toHaveBeenCalled();
    // The model context follows the submitted course, and history keeps the
    // teacher's stored name whatever the interface language.
    const profile = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.teacher_profile;
    expect(profile).toContain("Teacher for this lesson: Alan");
    expect(profile).not.toContain("本次授课老师");
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_routed",
      data: expect.objectContaining({ teacher_id: "alan", teacher_name: "阿澜" }) }));
  });

  it("places lesson generation feedback on the whiteboard", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-loading-lesson"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请解释勾股定理" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    expect(await screen.findByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeTruthy();
    expect(screen.getByText(tr("我的问题"))).toBeTruthy();
    expect(screen.getByText("请解释勾股定理")).toBeTruthy();
    expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-loading-lesson",
    )).toContain("请解释勾股定理");
    await waitFor(() => expect(localStorage.getItem(
      "octos-learning-course-regions:v1:learn-loading-lesson",
    )).toContain("learn-loading-lesson"));
    expect(screen.queryByText(/白板暂未更新/)).toBeNull();
  });

  it.each(["web", "android"])("routes an admitted voice lesson directly to the background lesson action on %s", async host => {
    if (host === "android") vi.stubGlobal("Android", {});
    historyRecordingMock.enabled = true;
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "voice-lesson-job",
        batch_id: "voice-lesson-batch",
        profile_id: "alan0x",
        session_id: "learn-voice-question",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-22T00:00:00Z",
        updated_at: "2026-08-22T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-question"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnStart?.("voice-lesson-turn");
    });
    expect(screen.queryByText(tr("我的问题"))).toBeNull();

    await act(async () => {
      const handled = await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-voice-question",
        turnId: "voice-lesson-turn",
        transcript: "自然对数的意义是怎么推导的？",
        admissionId: "voice-admission-1",
        mediaPaths: ["uploads/utterance.wav"],
        additionalMediaPaths: [],
      });
      expect(handled).toBe(true);
    });

    expect(await screen.findByText("自然对数的意义是怎么推导的？"))
      .toBeTruthy();
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_submitted", questionId: "voice-lesson-turn", data: { text: "自然对数的意义是怎么推导的？", modality: "voice" } }));
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-voice-question",
      "learning.lesson.generate",
      expect.objectContaining({
        turn_id: "voice-lesson-turn",
        learner_request: "自然对数的意义是怎么推导的？",
        request_source: "self_contained",
        input_modality: "voice",
      }),
    );
    expect(sendMessageMock).not.toHaveBeenCalled();
    await waitFor(() => expect(localStorage.getItem(
      "octos-learning-course-regions:v1:learn-voice-question",
    )).toContain("voice-lesson-turn"));

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "voice-lesson-job",
          batch_id: "voice-lesson-batch",
          profile_id: "alan0x",
          session_id: "learn-voice-question",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          created_at: "2026-08-22T00:00:00Z",
          updated_at: "2026-08-22T00:00:05Z",
        },
      }));
    });
    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.sandbox_widgets_enabled).toBe(host === "web" ? true : undefined);
  });

  it("shows a clarification instead of a guessed lesson for ambiguous admitted speech", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "voice-clarify-job",
        batch_id: "voice-clarify-batch",
        profile_id: "alan0x",
        session_id: "learn-voice-clarify",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-23T00:00:00Z",
        updated_at: "2026-08-23T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-clarify"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      const handled = await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-voice-clarify",
        turnId: "voice-clarify-turn",
        transcript: "The book.",
        admissionId: "voice-clarify-admission",
        mediaPaths: ["uploads/utterance.wav"],
        additionalMediaPaths: [],
      });
      expect(handled).toBe(true);
    });

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "voice-clarify-job",
          batch_id: "voice-clarify-batch",
          profile_id: "alan0x",
          session_id: "learn-voice-clarify",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "你想了解这本书的哪一方面？",
            structured_metadata: {
              lesson_disposition: "clarify",
              learner_response: "你想了解这本书的哪一方面？",
            },
          },
          created_at: "2026-08-23T00:00:00Z",
          updated_at: "2026-08-23T00:00:02Z",
        },
      }));
    });

    expect(await screen.findByText("你想了解这本书的哪一方面？"))
      .toBeTruthy();
    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(screen.queryByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeNull();
    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenCalledWith(
      expect.objectContaining({
        playing: true,
        text: "你想了解这本书的哪一方面？",
      }),
    );
  });

  it("keeps a filler voice question and explains why no lesson was generated", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "voice-ignore-job",
        batch_id: "voice-ignore-batch",
        profile_id: "alan0x",
        session_id: "learn-voice-ignore",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-23T00:00:00Z",
        updated_at: "2026-08-23T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-ignore"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-voice-ignore",
        turnId: "voice-ignore-turn",
        transcript: "嗯。",
        admissionId: "voice-ignore-admission",
        mediaPaths: ["uploads/utterance.wav"],
        additionalMediaPaths: [],
      });
    });
    expect(await screen.findByText("嗯。")).toBeTruthy();

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "voice-ignore-job",
          batch_id: "voice-ignore-batch",
          profile_id: "alan0x",
          session_id: "learn-voice-ignore",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "",
            structured_metadata: {
              lesson_disposition: "ignore",
              learner_response: "",
            },
          },
          created_at: "2026-08-23T00:00:00Z",
          updated_at: "2026-08-23T00:00:02Z",
        },
      }));
    });

    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(screen.getByText("嗯。")).toBeTruthy();
    expect(await screen.findByText(
      tr("提问信息不足，无法生成课程。请告诉我你想学习的具体内容。"),
    )).toBeTruthy();
    expect(screen.queryByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeNull();
    expect(screen.queryByText(
      tr("这节课讲完了，你可以缩放白板回顾刚才的内容。"),
    )).toBeNull();
    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenCalledWith(
      expect.objectContaining({
        playing: true,
        text: "提问信息不足，无法生成课程。请告诉我你想学习的具体内容。",
      }),
    );
  });

  it("routes a camera voice request directly while keeping selection voice on its own path", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate-from-camera",
      ok: true,
      queued: 0,
      jobs: [],
      results: [],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-context-voice"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    const cameraHandled = await conversationMock.options?.onAdmittedSpeech?.({
      sessionId: "learn-context-voice",
      turnId: "camera-turn",
      transcript: "请讲解镜头里的题目",
      admissionId: "camera-admission",
      mediaPaths: ["uploads/utterance.wav", "uploads/frame.jpg"],
      currentFramePath: "uploads/frame.jpg",
      additionalMediaPaths: [],
    });
    const selectionHandled = await conversationMock.options?.onAdmittedSpeech?.({
      sessionId: "learn-context-voice",
      turnId: "selection-turn",
      transcript: "解释我框选的部分",
      admissionId: "selection-admission",
      mediaPaths: ["uploads/utterance.wav", "uploads/selection.png"],
      additionalMediaPaths: ["uploads/selection.png"],
    });

    expect(cameraHandled).toBe(true);
    expect(selectionHandled).toBe(false);
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1);
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-context-voice",
      "learning.lesson.generate-from-camera",
      expect.objectContaining({
        paths: ["uploads/frame.jpg"],
        learner_request: "请讲解镜头里的题目",
        request_source: "current_image",
        input_modality: "voice",
      }),
    );
  });

  it("routes a spoken lesson request with an active ink selection to course generation", async () => {
    const evaluateGate = admissionFastGate.evaluateAdmissionFastGate;
    const gateFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answers: {
          disposition: {
            choice: "clarify",
            probabilities: { clarify: 0.95, ignore: 0.04, generate_lesson: 0.01 },
            confidence: 0.94,
          },
          is_self_contained: { noul: 0.05 },
        },
      }),
    });
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate")
      .mockImplementation((input) => evaluateGate(input, {
        apiKey: "test-key",
        fetchFn: gateFetch,
      }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(["selection"], { type: "image/png" }),
    }));
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:selection-question"),
      revokeObjectURL: vi.fn(),
    });
    const listeners = new Set<(state: {
      mode: "select" | "navigate";
      component_count: number;
      selected_count: number;
      pen_color: string;
      selection_color: string | null;
      selection_input: "pen";
      selection_mode: "rectangle";
      selection_revision: number;
      document_version: number;
      saved: boolean;
    }) => void>();
    let state = {
      mode: "select" as "select" | "navigate",
      component_count: 1,
      selected_count: 1,
      pen_color: "#176b62",
      selection_color: "#176b62",
      selection_input: "pen" as const,
      selection_mode: "rectangle" as const,
      selection_revision: 1,
      document_version: 2,
      saved: true,
    };
    const snapshot: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-direct-selection-voice",
      document_id: "learning-session:learn-direct-selection-voice:student-ink",
      document_version: 2,
      created_at: "2026-08-25T12:00:00.000Z",
      bounds: { x: 120, y: 160, width: 240, height: 120 },
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: 120, y: 160 },
          { x: 360, y: 160 },
          { x: 360, y: 280 },
          { x: 120, y: 280 },
        ],
      },
      component_ids: ["stroke:direct-selection-voice"],
      checksum: { algorithm: "sha-256", value: "d".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
      ready: Promise.resolve(),
      state,
      subscribe: vi.fn((listener: (next: typeof state) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn(),
      setPenColor: vi.fn(),
      setSelectionColor: vi.fn(),
      setSelectionMode: vi.fn(),
      selectAll: vi.fn(),
      captureSelectionSnapshot: vi.fn(async () => snapshot),
      undo: vi.fn(),
      redo: vi.fn(),
      mergeSavedDocument: vi.fn(async () => null),
      destroy: vi.fn(async () => undefined),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-direct-selection-voice"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => expect(
      conversationMock.options?.shouldIncludeCameraFrame?.(),
    ).toBe(false));
    const frozenOptions = conversationMock.options!.captureUtteranceOptions!();
    const additionalFiles = await frozenOptions.getAdditionalTurnFiles?.();
    act(() => {
      state = { ...state, mode: "navigate", selected_count: 0, selection_revision: 2 };
      listeners.forEach((listener) => listener(state));
    });
    expect(frozenOptions.shouldIncludeCameraFrame?.()).toBe(false);
    expect(additionalFiles).toEqual([expect.objectContaining({
      name: "selection.png",
      type: "image/png",
    })]);

    frozenOptions.onTurnStart?.("selection-voice-turn");
    const handled = await frozenOptions.onAdmittedSpeech?.({
      sessionId: "learn-direct-selection-voice",
      turnId: "selection-voice-turn",
      transcript: "这种公式应该如何解，请给我上一节课",
      admissionId: "selection-voice-admission",
      mediaPaths: ["uploads/utterance.wav", "uploads/selection.png"],
      currentFramePath: undefined,
      additionalMediaPaths: ["uploads/selection.png"],
    });

    expect(handled).toBe(true);
    expect(gateSpy).toHaveBeenCalledWith(expect.objectContaining({
      text: "这种公式应该如何解，请给我上一节课",
      hasSelection: true,
    }));
    expect(gateFetch).toHaveBeenCalledTimes(1);
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1);
    expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-direct-selection-voice",
      "learning.lesson.generate-from-selection",
      expect.objectContaining({
        paths: ["uploads/selection.png"],
        learner_request: "这种公式应该如何解，请给我上一节课",
        request_source: "ink_selection",
        input_modality: "voice",
      }),
    );
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalledWith(
      expect.anything(),
      "learning.selection.enhance",
      expect.anything(),
    );
    await waitFor(() => expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-direct-selection-voice",
    )).toContain('"imagePath":"uploads/selection.png"'));
    expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-direct-selection-voice",
    )).toContain('"answerPresentation":"lesson"');

    act(() => {
      state = {
        ...state,
        mode: "navigate",
        selected_count: 0,
        selection_revision: 2,
      };
      listeners.forEach((listener) => listener(state));
    });
    await waitFor(() => expect(
      conversationMock.options?.shouldIncludeCameraFrame?.(),
    ).toBe(true));
    expect(await conversationMock.options?.getAdditionalTurnFiles?.()).toEqual([]);
  });

  it("discards a timed out voice result when the next request discovers both files", async () => {
    const listeners = new Set<(state: {
      mode: "select" | "navigate";
      component_count: number;
      selected_count: number;
      pen_color: string;
      selection_color: string | null;
      selection_input: "pen";
      selection_mode: "rectangle";
      selection_revision: number;
      document_version: number;
      saved: boolean;
    }) => void>();
    let state = {
      mode: "select" as "select" | "navigate",
      component_count: 1,
      selected_count: 1,
      pen_color: "#176b62",
      selection_color: "#176b62",
      selection_input: "pen" as const,
      selection_mode: "rectangle" as const,
      selection_revision: 1,
      document_version: 2,
      saved: true,
    };
    const snapshot: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-direct-selection-voice",
      document_id: "learning-session:learn-direct-selection-voice:student-ink",
      document_version: 2,
      created_at: "2026-08-25T12:00:00.000Z",
      bounds: { x: 120, y: 160, width: 240, height: 120 },
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: 120, y: 160 },
          { x: 360, y: 160 },
          { x: 360, y: 280 },
          { x: 120, y: 280 },
        ],
      },
      component_ids: ["stroke:direct-selection-voice"],
      checksum: { algorithm: "sha-256", value: "d".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
      ready: Promise.resolve(),
      state,
      subscribe: vi.fn((listener: (next: typeof state) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn(),
      setPenColor: vi.fn(),
      setSelectionColor: vi.fn(),
      setSelectionMode: vi.fn(),
      selectAll: vi.fn(),
      captureSelectionSnapshot: vi.fn(async () => snapshot),
      undo: vi.fn(),
      redo: vi.fn(),
      mergeSavedDocument: vi.fn(async () => null),
      destroy: vi.fn(async () => undefined),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-direct-selection-voice"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => expect(
      conversationMock.options?.shouldIncludeCameraFrame?.(),
    ).toBe(false));
    const frozenOptions = conversationMock.options!.captureUtteranceOptions!();
    const additionalFiles = await frozenOptions.getAdditionalTurnFiles?.();
    act(() => {
      state = { ...state, mode: "navigate", selected_count: 0, selection_revision: 2 };
      listeners.forEach((listener) => listener(state));
    });
    expect(frozenOptions.shouldIncludeCameraFrame?.()).toBe(false);
    expect(additionalFiles).toEqual([expect.objectContaining({
      name: "selection.png",
      type: "image/png",
    })]);

    let rejectFirst!: (cause: Error) => void;
    sessionFilesMock.invokeSkillAction.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }));
    const send = (turnId: string) => frozenOptions.onAdmittedSpeech!({
      sessionId: "learn-direct-selection-voice", turnId,
      transcript: "请解释这个式子", admissionId: `admission-${turnId}`,
      mediaPaths: ["uploads/utterance.wav", "uploads/selection.png"],
      additionalMediaPaths: ["uploads/selection.png"],
    });
    let first!: Promise<boolean | void>;
    act(() => { first = Promise.resolve(send("expired-turn")); });
    await waitFor(() => expect(rejectFirst).toBeTypeOf("function"));
    // The selected (default) teacher's fixed line.
    expect(screen.getByText(getTeacher("alan").reactions.selection)).toBeTruthy();
    expect(document.querySelector(".learning-whiteboard-loading-block")).toBeNull();
    expect(document.querySelector(".learning-selection-enhancement")).toBeTruthy();
    expect(screen.getByText(tr("正在生成小章鱼辅助"))).toBeTruthy();
    expect(screen.queryByText("正在准备课程")).toBeNull();
    await act(async () => { rejectFirst(new BridgeTimeoutError("skill.action.invoke", 30000)); await first; });
    const files = ["expired-turn", "success-turn"].map((turn) => ({
      filename: `${turn}.octos-selection-enhancement.json`,
      path: `skill-output/study/selections/${turn}.octos-selection-enhancement.json`,
      size_bytes: 700, modified_at: "2026-09-07T00:00:00Z",
    }));
    sessionFilesMock.getSessionFiles.mockResolvedValue(files as never);
    const fetched: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const turn = String(url).includes("expired-turn") ? "expired-turn" : "success-turn";
      fetched.push(turn);
      return { ok: true, json: async () => ({
        profile: "octos.selection-enhancement", version: "0.2", turn_id: turn,
        created_at: "2026-09-07T00:00:00Z", source: snapshot,
        board: { board_id: "learning-whiteboard:learn-direct-selection-voice", revision: 0, targets: [] },
        tool_id: "custom-question", interpretation: { kind: "math", content: "y=x^2", confidence: "high" },
        response: { kind: "explanation", title: turn === "expired-turn" ? "迟到的旧答案" : "第二次独立答案", text: "式子说明" },
      }) };
    }));
    await act(async () => { await send("success-turn"); });
    await waitFor(() => expect(screen.getByText("第二次独立答案")).toBeTruthy());
    act(() => window.dispatchEvent(new Event("crew:bridge_connected")));
    await waitFor(() => expect(sessionFilesMock.getSessionFiles.mock.calls.length).toBeGreaterThan(2));
    expect(fetched).not.toContain("expired-turn");
    expect(screen.queryByText("迟到的旧答案")).toBeNull();
    expect(new SelectionRequestState("learn-direct-selection-voice").status("expired-turn")).toBe("timed-out");
    expect(new SelectionRequestState("learn-direct-selection-voice").status("success-turn")).toBe("accepted");
  });

  it.each(["web", "android"])("uses an active ink selection when a text-only learner asks for a lesson on %s", async host => {
    if (host === "android") vi.stubGlobal("Android", {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(["selection"], { type: "image/png" }),
    }));
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:selection-question"),
      revokeObjectURL: vi.fn(),
    });
    const state = {
      mode: "select" as const,
      component_count: 1,
      selected_count: 1,
      pen_color: "#176b62",
      selection_color: "#176b62",
      selection_input: "pen" as const,
      selection_mode: "rectangle" as const,
      selection_revision: 1,
      document_version: 2,
      saved: true,
    };
    const snapshot: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-selection-text-lesson",
      document_id: "learning-session:learn-selection-text:student-ink",
      document_version: 2,
      created_at: "2026-09-10T00:00:00.000Z",
      bounds: { x: 100, y: 140, width: 260, height: 120 },
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: 100, y: 140 },
          { x: 360, y: 140 },
          { x: 360, y: 260 },
          { x: 100, y: 260 },
        ],
      },
      component_ids: ["stroke:formula"],
      checksum: { algorithm: "sha-256", value: "e".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    const captureSelectionSnapshot = vi.fn(async () => snapshot);
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
      ready: Promise.resolve(),
      state,
      subscribe: vi.fn((listener: (next: typeof state) => void) => {
        listener(state);
        return () => undefined;
      }),
      setMode: vi.fn(),
      setPenColor: vi.fn(),
      setSelectionColor: vi.fn(),
      setSelectionMode: vi.fn(),
      selectAll: vi.fn(),
      captureSelectionSnapshot,
      undo: vi.fn(),
      redo: vi.fn(),
      mergeSavedDocument: vi.fn(async () => null),
      destroy: vi.fn(async () => undefined),
    }));
    vi.mocked(uploadFiles).mockResolvedValue(["uploads/selected-formula.png"]);
    sessionFilesMock.invokeSkillAction.mockResolvedValue({
      action_id: "learning.lesson.generate-from-selection",
      ok: true,
      results: [],
      jobs: [],
    });
    // The installed Coach declares the component fields, and Jev answers (owner, 2026-11-28).
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({
      disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 240, latencyMs: 240,
      componentSignal: { component_scores: { fraction_model: 0.7, none: 0.3 } },
    });
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
      input_schema: { properties: { ...action.input_schema.properties, component_scores: {}, component_scores_unavailable: {} } } })));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-selection-text"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
    await act(async () => {});

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "讲一节课" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-selection-text",
      "learning.lesson.generate-from-selection",
      expect.objectContaining({
        paths: ["uploads/selected-formula.png"],
        learner_request: "讲一节课",
        request_source: "ink_selection",
        input_modality: "text",
        component_scores: { fraction_model: 0.7, none: 0.3 },
      }),
    ));
    expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]).not.toHaveProperty("component_scores_unavailable");
    expect(gateSpy.mock.calls.at(-1)?.[0].hasSelection).toBe(true);
    gateSpy.mockRestore();
    expect(captureSelectionSnapshot).toHaveBeenCalledTimes(1);
    expect(sendMessageMock).not.toHaveBeenCalled();
    await waitFor(() => expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-selection-text",
    )).toContain('"imagePath":"uploads/selected-formula.png"'));
    expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.sandbox_widgets_enabled).toBe(host === "web" ? true : undefined);
  });

  it("captures and displays one current frame for a text question when the camera is active", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(["camera-frame"], { type: "image/jpeg" }),
    }));
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:camera-frame"),
      revokeObjectURL: vi.fn(),
    });
    conversationMock.cameraActive = true;
    conversationMock.captureCurrentFrame.mockResolvedValue(new File(
      ["camera-frame"],
      "camera-frame.jpg",
      { type: "image/jpeg" },
    ));
    vi.mocked(uploadFiles).mockResolvedValueOnce(["uploads/camera-frame.jpg"]);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate-from-camera",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "camera-text-job",
        batch_id: "camera-text-batch",
        profile_id: "alan0x",
        session_id: "learn-camera-text",
        action_id: "learning.lesson.generate-from-camera",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-25T00:00:00Z",
        updated_at: "2026-08-25T00:00:00Z",
      }],
      results: [],
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-camera-text"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请解释我手上的这道题" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-camera-text",
      "learning.lesson.generate-from-camera",
      expect.objectContaining({
        paths: ["uploads/camera-frame.jpg"],
        learner_request: "请解释我手上的这道题",
        request_source: "current_image",
        input_modality: "text",
      }),
    ));
    expect(conversationMock.captureCurrentFrame).toHaveBeenCalledTimes(1);
    expect((await screen.findByAltText(
      "本次问题随附的摄像头画面",
    )).getAttribute("src")).toBe("blob:camera-frame");
    expect(sendMessageMock).not.toHaveBeenCalled();
    cleanup();
  });

  it("clears the lesson loader and speaks a voice turn failure", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-error"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnStart?.("voice-error-turn");
    });
    await act(async () => {
      const handled = await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-voice-error",
        turnId: "voice-error-turn",
        transcript: "请解释自然对数",
        admissionId: "voice-admission-error",
        mediaPaths: ["uploads/utterance.wav"],
        additionalMediaPaths: [],
      });
      expect(handled).toBe(true);
    });

    const failure = new Error("请求有点多，等几秒再试一次。");
    act(() => {
      conversationMock.options?.onTurnError?.("voice-error-turn", failure);
    });

    expect(screen.queryByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeNull();
    expect(await screen.findByText(tr("没有生成成功"))).toBeTruthy();
    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenCalledWith(
      expect.objectContaining({
        playing: true,
        text: "请求有点多，等几秒再试一次。",
      }),
    );
  });

  it("shows a separate loading block when another lesson is requested on a populated whiteboard", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "lesson-job-follow-up",
        batch_id: "lesson-batch-follow-up",
        profile_id: "alan0x",
        session_id: "learn-follow-up-loading",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-19T00:00:00Z",
        updated_at: "2026-08-19T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-follow-up-loading"
        voiceEnabled={false}
        onBack={vi.fn()}
        ollFixture="geometry-v2"
      />,
    );

    expect(await screen.findByText("连接 AD：一步一步看懂 SSS 全等")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请再讲一节二元函数课程" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    expect(await screen.findByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeTruthy();
    expect(screen.getByText("请再讲一节二元函数课程")).toBeTruthy();
    const region = await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(
        "octos-learning-course-regions:v1:learn-follow-up-loading",
      ) ?? "[]") as Array<{ origin?: { x: number; y: number } }>;
      expect(saved).toHaveLength(1);
      expect(saved[0]?.origin).toBeTruthy();
      return saved[0]!;
    });
    const oldLessonRight = Math.max(...Array.from(
      document.querySelectorAll<HTMLElement>(".board-node"),
    ).map((node) => Number.parseFloat(node.style.left)
      + Number.parseFloat(node.style.width)));
    expect(region.origin!.x).toBeGreaterThanOrEqual(oldLessonRight + 180);
  });

  it("shows a restored selection lesson still generating with the teacher it was asked of, not today's choice", async () => {
    const sessionId = "learn-restored-selection";
    localStorage.setItem("octos-learn-teacher", "doudou");
    localStorage.setItem(`octos-learning-questions:v1:${sessionId}`, JSON.stringify([{ id: "q-selection", sessionId, text: "解释这部分",
      origin: "selection", createdAt: "2026-10-29T08:00:00.000Z", status: "pending", answerPresentation: "lesson",
      source: { sourceId: "s1", bounds: { x: 0, y: 0, width: 10, height: 10 } } }]));
    const owner = encodeURIComponent(getSelectedProfileId() ?? "anonymous");
    localStorage.setItem(`octos-learn-lesson-teachers:v1:${owner}:${sessionId}`, JSON.stringify({ "q-selection": "sufei" }));
    await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()} />);
    await waitFor(() => expect(document.querySelector(".teacher-portrait")?.getAttribute("data-teacher")).toBe("sufei"));
  });

  it("sends learner background read while idle, and learns action support once the bridge connects", async () => {
    historyRecordingMock.enabled = true;
    setToken("learner-token");
    // Cold load: no connection yet, so the first idle read has no memory.
    backgroundMock.runs.mockResolvedValue({ runs: [{ run_id: "r", session_id: "s", updated_seq: 1, question_preview: "什么是斜率", first_occurred_at: "2026-10-20T08:00:00.000Z",
      course: null, question_count: 2, completed_beats: 12, task_attempts: 3, start_recorded: true }] });
    // The session bridge is not connected yet on mount.
    sessionFilesMock.listSkillActions.mockRejectedValueOnce(new Error("no connected bridge")).mockRejectedValueOnce(new Error("no connected bridge"));
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-background" voiceEnabled={false} onBack={vi.fn()} />);
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalledTimes(2));
    await act(async () => {
      backgroundMock.connected.mockReturnValue(true);
      window.dispatchEvent(new Event("crew:bridge_connected"));
    });
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(backgroundMock.getMyMemory).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请解释勾股定理" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, string>;
    expect(params.teacher_profile).toContain("本次授课老师：阿澜");
    expect(params.learner_background).toContain("学生说过以后讲新内容先看图。");
    // The lesson remembers who taught it, so a replay keeps this teacher.
    const taught = Object.keys(localStorage).find((key) => key.startsWith("octos-learn-lesson-teachers:v1:") && key.endsWith(":learn-background"));
    expect(Object.values(JSON.parse(localStorage.getItem(taught!)!))).toEqual(["alan"]);
    expect(params.learner_background).toContain("“什么是斜率”：提问 2 次");
  });

  describe("worksheet explanations", () => {
    const selection = "learning.lesson.generate-from-selection";
    const sessionId = "learn-sheet";

    afterEach(() => {
      Reflect.deleteProperty(SVGElement.prototype, "getBBox");
      vi.mocked(uploadFiles).mockReset();
    });

    async function openSheet({ status = "incorrect", scratch = true, selectionSupport = "enabled", choice = false }:
      { status?: "correct" | "incorrect"; scratch?: boolean; selectionSupport?: "enabled" | "missing" | "disabled"; choice?: boolean } = {}) {
      const state = choice ? submittedFixture([{ item_id: "w1", status: "incorrect", source: "recognition", recognized_text: "55" },
        { item_id: "w2", status: "correct" }, { item_id: "q1", status, source: "choice" }, { item_id: "q2", status: "correct" }])
        : submittedFixture([{ item_id: "a", status: "correct" },
        { item_id: "b", status, source: "recognition", recognized_text: status === "correct" ? "42" : "43" }]);
      if (choice) {
        state.worksheet = pagedFixture();
        state.submission!.choices = { q1: "x" };
        state.submission!.ink = inkFixture(["s1", "w1", "answer"], ["s2", "q1", "scratch"]);
      } else if (scratch) state.submission!.ink.strokes.push(...inkFixture(["s2", "b", "scratch"]).strokes);
      const linkLesson = vi.fn(async () => state);
      const confirm = vi.fn();
      vi.spyOn(worksheetApi, "openWorksheetApi").mockResolvedValue({
        owner: "learner", forSession: async () => state, linkLesson, confirm,
      } as unknown as worksheetApi.WorksheetApi);
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext
        .filter(({ id }) => selectionSupport !== "missing" || id !== selection)
        .map(({ id }) => ({ id, ...(id === selection && selectionSupport === "disabled" && { available: false }),
          input_schema: { properties: { current_lesson: {}, plugins: { items: { enum: ["math", "physics"] } } } } })));
      vi.mocked(uploadFiles).mockReset().mockResolvedValue(["uploads/work.png"]);
      const view = await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()}
        worksheetRequest={{ pack_id: "prototype-three" }} />);
      const button = await screen.findByTestId(choice ? "worksheet-explain-q1" : "worksheet-explain-b");
      return { ...worksheetCanvas(), button, linkLesson, confirm, state, unmount: view.unmount };
    }

    it.each([true, false])("paints once before preparing and follows a single explanation (scratch %s)", async scratch => {
      const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
      const latest = () => board.mock.calls.at(-1)![0];
      const { button, encode } = await openSheet({ scratch });
      act(() => {
        latest().worksheet!.onReturn();
        latest().onLearnerHoldChange!(true);
      });
      expect(latest().worksheet?.focus.active).toBe(true);
      const before = latest().followLessonRequest!;
      act(() => { button.click(); button.click(); });
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "正在准备讲解…" }).disabled).toBe(true);
      expect(encode).not.toHaveBeenCalled();
      expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
      expect(latest().worksheet?.focus.active).toBe(false);
      expect(latest().worksheet?.shown).toBe(false);
      expect(latest().followLessonRequest).toBeGreaterThan(before);
      expect(screen.queryByTestId("follow-lesson")).toBeNull();
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      expect(encode).toHaveBeenCalledTimes(scratch ? 1 : 0);
    });

    it("follows a newly delivered explanation and a replay after the learner held the worksheet", async () => {
      const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
      const latest = () => board.mock.calls.at(-1)![0];
      const { button } = await openSheet({ scratch: false });
      vi.stubGlobal("fetch", vi.fn(async () => ({
        ok: true, json: async () => ({
          dsl: "octos.lesson", version: "0.1", profile: "authoring",
          lesson: { mode: "explain", language: "zh-CN", title: "减法", goals: ["口算"] },
          steps: [{ key: "explain", purpose: "解释", beats: [{
            key: "intro", say: "先从五十里减去八。", actions: [{
              do: "write", as: "formula", kind: "math", role: "concept",
              content: { latex: "50-8=42" }, place: { relation: "new_region" },
            }],
          }] }],
          close: { summary: "总结", focus: ["formula"] },
        }),
      })));
      sessionFilesMock.getSessionFiles.mockImplementation(async () => {
        const turnId = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.turn_id;
        if (!turnId) return [];
        const filename = `${turnId}.octos-lesson.json`;
        return [{ filename, path: `study/oll/${filename}`, size_bytes: 100, modified_at: new Date().toISOString() }];
      });
      fireEvent.click(button);
      const launched = latest().followLessonRequest!;
      await waitFor(() => expect(latest().worksheet?.lessons.b).toBe("ready"));
      await waitFor(() => expect(latest().followLessonRequest).toBeGreaterThan(launched));
      fireEvent.click(screen.getByTestId("back-to-worksheet"));
      act(() => latest().onLearnerHoldChange!(true));
      expect(screen.getByTestId("follow-lesson")).toBeTruthy();
      expect(latest().worksheet?.shown).toBe(true);
      const before = latest().followLessonRequest!;
      fireEvent.click(screen.getByTestId("worksheet-explain-b"));
      expect(latest().followLessonRequest).toBeGreaterThan(before);
      expect(latest().worksheet?.focus.active).toBe(false);
      expect(latest().worksheet?.shown).toBe(false);
      expect(screen.queryByTestId("follow-lesson")).toBeNull();
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
    });

    it.each(["incorrect", "correct"] as const)("sends the %s answer and scratch work in one math lesson and shows the badge", async (status) => {
      const { button, context, linkLesson } = await openSheet({ status });
      fireEvent.click(button);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      expect(context.fillText.mock.calls.map(([label]) => label)).toEqual(["草稿区", "作答区"]);
      expect(uploadFiles).toHaveBeenCalledOnce();
      expect(uploadFiles).toHaveBeenCalledWith([expect.objectContaining({ type: "image/png" })], "upload",
        expect.objectContaining({ profileId: "learner" }));
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, selection, expect.objectContaining({
        request_source: "ink_selection", paths: ["uploads/work.png"], plugins: ["math"],
        learner_request: "请讲解练习第 2 题：50 − 8",
        current_lesson: expect.stringContaining(status === "incorrect" ? "具体哪一步" : "验算"),
        client_timing: expect.objectContaining({ media_upload_started_at_epoch_ms: expect.any(Number), media_upload_completed_at_epoch_ms: expect.any(Number) }),
      }));
      expect(await screen.findByText("已附草稿过程")).toBeTruthy();
      const [question] = loadWhiteboardQuestions(sessionId);
      expect(question.worksheet).toEqual({ worksheetId: "sheet-1", itemId: "b", hasScratchImage: true });
      expect(linkLesson).toHaveBeenCalledWith("sheet-1", "sub-1", "b", question.id);
    });

    it.each(["no scratch", "no selection action", "disabled action", "render error", "upload error", "missing path"])("uses one plain math request for %s", async (reason) => {
      const { button, encode } = await openSheet({ scratch: reason !== "no scratch",
        selectionSupport: reason === "disabled action" ? "disabled" : reason === "no selection action" ? "missing" : "enabled" });
      if (reason === "render error") encode.mockImplementationOnce((done) => done(null));
      if (reason === "upload error") vi.mocked(uploadFiles).mockRejectedValueOnce(new Error("offline"));
      if (reason === "missing path") vi.mocked(uploadFiles).mockResolvedValueOnce([]);
      fireEvent.click(button);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      const attempted = reason === "upload error" || reason === "missing path";
      expect(encode).toHaveBeenCalledTimes(attempted || reason === "render error" ? 1 : 0);
      expect(uploadFiles).toHaveBeenCalledTimes(attempted ? 1 : 0);
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, "learning.lesson.generate", expect.objectContaining({
        request_source: "self_contained", plugins: ["math"], current_lesson: expect.stringContaining("学生的答案：43"),
      }));
      const params = (sessionFilesMock.invokeSkillAction.mock.calls as unknown[][])[0][2] as Record<string, unknown>;
      expect(params).not.toHaveProperty("paths");
      expect(params.current_lesson).not.toMatch(/附图|草稿/);
      await waitFor(() => expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "answered" }]));
      expect(screen.queryByText("已附草稿过程")).toBeNull();
      expect(loadWhiteboardQuestions(sessionId)[0].worksheet?.hasScratchImage).toBeUndefined();
    });

    it.each(["rejects", "hangs"])("drops cached scratch support when selection is disabled and composer refresh %s", async (outcome) => {
      const { button, encode } = await openSheet();
      sessionFilesMock.listSkillActions.mockImplementationOnce(() => outcome === "rejects"
        ? Promise.reject(new Error("composer unavailable")) : new Promise(() => {}))
        .mockResolvedValueOnce([{ id: selection, available: false, input_schema: { properties: { current_lesson: {} } } }]);
      await act(async () => { window.dispatchEvent(new Event("crew:bridge_connected")); });
      fireEvent.click(button);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      expect(encode).not.toHaveBeenCalled();
      expect(uploadFiles).not.toHaveBeenCalled();
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, "learning.lesson.generate",
        expect.objectContaining({ current_lesson: expect.stringContaining("学生的答案：43") }));
    });

    const unavailable = `rpc-error[-32602] skill action '${selection}' is not available in this session`;

    it("reuses one card and turn for a definitive pre-acceptance rejection and removes the scratch badge", async () => {
      historyRecordingMock.enabled = true;
      const { button, linkLesson } = await openSheet();
      sessionFilesMock.invokeSkillAction.mockRejectedValueOnce(new Error(unavailable));
      fireEvent.click(button);
      await waitFor(() => expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "answered" }]));
      const [question] = loadWhiteboardQuestions(sessionId);
      expect(question.worksheet?.hasScratchImage).toBeUndefined();
      expect(screen.queryByText("已附草稿过程")).toBeNull();
      expect(linkLesson).toHaveBeenCalledOnce();
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(2);
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenNthCalledWith(1, sessionId, selection, expect.objectContaining({ turn_id: question.id }));
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenNthCalledWith(2, sessionId, "learning.lesson.generate", expect.objectContaining({
        turn_id: question.id, request_source: "self_contained", plugins: ["math"], current_lesson: expect.not.stringMatching(/附图|草稿/),
      }));
      expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_routed", data: expect.objectContaining({ media: [] }) }));
      expect(historyRecordingMock.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "request_failed" }));
    });

    it.each(["corrected", "removed"])("rechecks a result %s while the selection request awaits rejection", async (change) => {
      const { button, confirm } = await openSheet();
      let reject!: (error: Error) => void;
      sessionFilesMock.invokeSkillAction.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
      const updated = submittedFixture([{ item_id: "a", status: "correct" },
        { item_id: "b", status: "correct", recognized_text: "42", source: "learner", revision: 2 }]);
      if (change === "removed") updated.submission!.results.pop();
      let finish!: () => void;
      confirm.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(updated); }));
      fireEvent.click(button);
      fireEvent.click(screen.getByTestId("worksheet-misread-b"));
      const form = screen.getByTestId("worksheet-confirm-b");
      fireEvent.change(within(form).getByRole("textbox"), { target: { value: "42" } });
      fireEvent.submit(form);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, selection,
        expect.objectContaining({ current_lesson: expect.stringContaining("学生的答案：43") })));
      await act(async () => {
        finish();
        reject(new Error(unavailable));
      });
      if (change === "removed") {
        expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
        expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "failed" }]);
        return;
      }
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(2);
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenNthCalledWith(2, sessionId, "learning.lesson.generate",
        expect.objectContaining({ current_lesson: expect.stringMatching(/学生的答案：42\n批改结果：正确。$/) }));
    });

    it.each(["lost response", "accepted"])("never retries a selection with an uncertain or accepted outcome (%s)", async (outcome) => {
      const { button } = await openSheet();
      if (outcome === "lost response") sessionFilesMock.invokeSkillAction.mockRejectedValueOnce(new Error("timeout"));
      else sessionFilesMock.getSessionFiles.mockRejectedValueOnce(new Error(unavailable));
      fireEvent.click(button);
      await waitFor(() => expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "failed" }]));
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
    });

    it("attaches just the paged choice's scratch panel and reads the latest choice even at the same revision", async () => {
      const { button, confirm, state, context } = await openSheet({ choice: true });
      let finish!: (paths: string[]) => void;
      vi.mocked(uploadFiles).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      fireEvent.click(button);
      await waitFor(() => expect(uploadFiles).toHaveBeenCalledOnce());
      expect(context.fillText.mock.calls.map(([label]) => label)).toEqual(["草稿区"]);
      const submission = state.submission!;
      confirm.mockResolvedValueOnce({ ...state, submission: { ...submission, choices: { q1: "y" },
        results: [{ item_id: "w1", status: "correct", recognized_text: "56", source: "learner", revision: 2 }, ...submission.results.slice(1)] } });
      fireEvent.click(screen.getByTestId("worksheet-misread-w1"));
      const form = screen.getByTestId("worksheet-confirm-w1");
      fireEvent.change(within(form).getByRole("textbox"), { target: { value: "56" } });
      fireEvent.submit(form);
      await screen.findByTestId("worksheet-corrected-w1-0");
      await act(async () => finish(["uploads/work.png"]));
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, selection, expect.objectContaining({
        paths: ["uploads/work.png"], current_lesson: expect.stringContaining("学生的答案：9"),
      }));
    });

    it.each(["corrected", "removed"])("rechecks the result when it is %s during upload", async (change) => {
      const { button, confirm } = await openSheet();
      let finish!: (paths: string[]) => void;
      vi.mocked(uploadFiles).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      fireEvent.click(button);
      await waitFor(() => expect(uploadFiles).toHaveBeenCalledOnce());
      const updated = submittedFixture([{ item_id: "a", status: "correct" },
        { item_id: "b", status: "correct", recognized_text: "42", source: "learner", revision: 2 }]);
      if (change === "removed") updated.submission!.results.pop();
      confirm.mockResolvedValueOnce(updated);
      fireEvent.click(screen.getByTestId("worksheet-misread-b"));
      const form = screen.getByTestId("worksheet-confirm-b");
      fireEvent.change(within(form).getByRole("textbox"), { target: { value: "42" } });
      expect(loadWhiteboardQuestions(sessionId)).toEqual([]);
      // The reply and upload can settle in the same React batch.
      await act(async () => {
        fireEvent.submit(form);
        finish(["uploads/work.png"]);
      });
      if (change === "removed") {
        expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
        expect(loadWhiteboardQuestions(sessionId)).toEqual([]);
        return;
      }
      expect(screen.getByTestId("worksheet-corrected-b-0")).toBeTruthy();
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(sessionId, selection, expect.objectContaining({
        current_lesson: expect.stringMatching(/学生的答案：42\n批改结果：正确。\n.*验算/),
      }));
    });

    it.each(["profile change", "board closed"])("settles a persisted question after a late rejection on %s", async (change) => {
      historyRecordingMock.enabled = true;
      const { button, unmount } = await openSheet();
      let reject!: (error: Error) => void;
      sessionFilesMock.invokeSkillAction.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
      fireEvent.click(button);
      await waitFor(() => expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "pending" }]));
      const [question] = loadWhiteboardQuestions(sessionId);
      if (change === "profile change") act(() => setSelectedProfileId("other"));
      else unmount();
      const other = { ...question, sessionId: "other-board" };
      saveWhiteboardQuestions(other.sessionId, [other]);
      await act(async () => reject(new Error(unavailable)));
      expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ id: question.id, status: "failed" }]);
      expect(loadWhiteboardQuestions(other.sessionId)).toEqual([other]);
      expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "request_failed", questionId: question.id }));
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
      expect(screen.queryByText(unavailable)).toBeNull();
    });

    it.each(["before reopen", "after reopen", "read failure", "write failure"])("recovers a failed job when the board closes during the session file lookup (%s)", async (timing) => {
      const { button, unmount } = await openSheet();
      const job = { job_id: "worksheet-job", session_id: sessionId, action_id: selection, status: "queued" };
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: selection, ok: true, jobs: [job] });
      fireEvent.click(button);
      const key = `octos-learning-lesson-jobs:v1:${sessionId}`;
      await waitFor(() => expect(localStorage.getItem(key)).toContain(job.job_id));
      const [question] = loadWhiteboardQuestions(sessionId);
      let finish!: (files: []) => void;
      sessionFilesMock.getSessionFiles.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      await act(async () => {
        window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail: { ...job, status: "failed" } }));
      });
      unmount();
      expect(localStorage.getItem(key)).toContain(job.job_id);
      const reopen = () => renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()} />);
      if (timing === "after reopen") await reopen();
      if (timing === "read failure") {
        const getItem = Storage.prototype.getItem;
        const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
          if (key !== whiteboardQuestionsStorageKey(sessionId)) return getItem.call(this, key);
          read.mockRestore();
          throw new Error("storage temporarily unavailable");
        });
      } else if (timing === "write failure") {
        vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("storage full"); });
      }
      await act(async () => finish([]));
      if (timing === "read failure" || timing === "write failure") {
        expect(localStorage.getItem(key)).toContain(job.job_id);
        expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ id: question.id, status: "pending" }]);
        sessionFilesMock.listSkillActionJobs.mockResolvedValueOnce([{ ...job, status: "failed" }]);
      }
      if (timing !== "after reopen") await reopen();
      await waitFor(() => expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{
        id: question.id, status: "failed", error: tr("课程生成失败，请重试。"),
      }]));
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("keeps the next profile's request busy when the old worksheet invocation fails", async () => {
      const { button } = await openSheet();
      let reject!: (error: Error) => void;
      let accept!: () => void;
      sessionFilesMock.invokeSkillAction
        .mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }))
        .mockImplementationOnce(() => new Promise((resolve) => {
          accept = () => resolve({ action_id: "learning.lesson.generate", ok: true, results: [] });
        }));
      fireEvent.click(button);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      act(() => setSelectedProfileId("other"));
      const input = await screen.findByLabelText<HTMLTextAreaElement>(tr("输入学习问题"));
      fireEvent.change(input, { target: { value: "请讲解单位圆" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(2));
      await act(async () => reject(new Error("old request failed")));
      expect(screen.queryByText("old request failed")).toBeNull();
      expect(input.disabled).toBe(true);
      expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "failed" }, { status: "pending" }]);
      await act(async () => accept());
      expect(input.disabled).toBe(false);
      expect(loadWhiteboardQuestions(sessionId)).toMatchObject([{ status: "failed" }, { status: "answered" }]);
    });

    it("releases the preparation lock even when audio cannot be unlocked", async () => {
      const { button } = await openSheet({ scratch: false });
      vi.mocked(unlockAudio).mockImplementationOnce(() => { throw new DOMException("Audio unavailable", "NotSupportedError"); });
      fireEvent.click(button);
      expect(screen.getByText("正在准备讲解…")).toBeTruthy();
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce());
      await waitFor(() => expect(screen.queryByText("正在准备讲解…")).toBeNull());
      expect(screen.getByLabelText<HTMLTextAreaElement>(tr("输入学习问题")).disabled).toBe(false);
    });

    it("keeps the worksheet in focus when the learner returns during scratch upload", async () => {
      const board = vi.spyOn(boardRuntime, "LearningWhiteboard");
      const latest = () => board.mock.calls.at(-1)![0];
      const { button, linkLesson } = await openSheet();
      let finish!: (paths: string[]) => void;
      vi.mocked(uploadFiles).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      fireEvent.click(button);
      await waitFor(() => expect(uploadFiles).toHaveBeenCalledOnce());
      fireEvent.click(screen.getByTestId("back-to-worksheet"));
      const before = latest().followLessonRequest;
      await act(async () => finish(["uploads/work.png"]));
      await waitFor(() => expect(linkLesson).toHaveBeenCalledOnce());
      expect(latest().worksheet?.focus.active).toBe(true);
      expect(latest().worksheet?.shown).toBe(true);
      expect(latest().followLessonRequest).toBe(before);
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledOnce();
    });

    it("ignores repeated presses and a late upload after the worksheet closes", async () => {
      const { button, unmount, linkLesson } = await openSheet();
      let finish!: (paths: string[]) => void;
      vi.mocked(uploadFiles).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
      act(() => { button.click(); button.click(); });
      await waitFor(() => expect(uploadFiles).toHaveBeenCalledOnce());
      expect(screen.getByText("正在准备讲解…")).toBeTruthy();
      const signal = vi.mocked(uploadFiles).mock.calls[0][2]?.signal;
      unmount();
      expect(signal?.aborted).toBe(true);
      await act(async () => finish(["uploads/late.png"]));
      expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
      expect(loadWhiteboardQuestions(sessionId)).toEqual([]);
      expect(linkLesson).not.toHaveBeenCalled();
    });
  });

  describe("what a question about the learner's ink sends", () => {
    /** Two points on a line, each on its own slider, with everything on the board inside the learner's selection. */
    const openTwoPoints = async (sessionId: string, fields: Record<string, unknown> = {}) => {
      const state = { ready: true, mode: "select", pen_color: "black", selection_color: "blue", document_version: 1, component_count: 1, selected_count: 1, selection_revision: 1, saved: true };
      const bounds = { x: -10_000, y: -10_000, width: 20_000, height: 20_000 };
      inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
        ready: Promise.resolve(), state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => { listener(state); return () => undefined; }),
        setMode: vi.fn(), setPenColor: vi.fn(), setSelectionColor: vi.fn(), setSelectionMode: vi.fn(), selectAll: vi.fn(), undo: vi.fn(), redo: vi.fn(),
        captureSelectionSnapshot: vi.fn(async () => ({ format: INK_SELECTION_FORMAT, format_version: INK_SELECTION_FORMAT_VERSION, source_id: `ink-${sessionId}`, document_id: `learning-session:${sessionId}:student-ink`, document_version: 1, created_at: "2026-12-22T12:00:00.000Z",
          bounds, region: { kind: "rectangle", closed: true, points: [{ x: -10_000, y: -10_000 }, { x: 10_000, y: -10_000 }, { x: 10_000, y: 10_000 }, { x: -10_000, y: 10_000 }] },
          component_ids: ["stroke:s"], checksum: { algorithm: "sha-256", value: "e".repeat(64) }, svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>' })),
        mergeSavedDocument: vi.fn(async () => null), destroy: vi.fn(async () => undefined),
      }));
      vi.mocked(uploadFiles).mockResolvedValue(["uploads/ink.png"]);
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action, input_schema: { properties: { ...action.input_schema.properties, current_lesson: {}, ...fields } } })));
      sessionFilesMock.invokeSkillAction.mockResolvedValue({ action_id: "any", ok: true, results: [], jobs: [] });
      await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()} ollFixture="math-two-points" playbackMode="review" />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      await act(async () => {});
      // The plot is drawn a moment after the lesson opens; only drawn parts can be selected.
      await waitFor(() => expect(document.querySelector('svg [data-id$="moving-point"]')).toBeTruthy());
      fireEvent.click(await screen.findByRole("button", { name: tr("问小章鱼") }));
      return screen.findAllByRole("radio");
    };
    const requests = (action: string) => (sessionFilesMock.invokeSkillAction.mock.calls as unknown[][]).filter(([, id]) => id === action).map(([, , params]) => params as Record<string, unknown>);
    const send = async (question: string) => {
      fireEvent.change(screen.getByLabelText(tr("针对选区的问题")), { target: { value: question } });
      const submit = document.querySelector<HTMLButtonElement>(".learning-selection-question-input button[type=submit]")!;
      await waitFor(() => expect(submit.disabled).toBe(false));
      fireEvent.click(submit);
      await waitFor(() => expect(requests("learning.selection.enhance")).toHaveLength(1));
      return requests("learning.selection.enhance")[0]!;
    };

    it("carries nothing of the lesson when the learner chose only their handwriting", async () => {
      const radios = await openTwoPoints("learn-ink-only");
      expect(radios.length).toBeGreaterThan(1);
      fireEvent.click(radios[0]!);
      const params = await send("这里写得对吗");
      expect((params.board as { targets: unknown[] }).targets).toEqual([]);
      expect(params).not.toHaveProperty("lesson_title");
      expect(params).not.toHaveProperty("board_summary");
      expect(JSON.stringify(params)).not.toMatch(/固定直线|斜率|直线 AB|点A横坐标/u);
    });

    it("starts a lesson from only their handwriting without the lesson on the board, nor shows it to the gate", async () => {
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({ disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 1, latencyMs: 1 });
      fireEvent.click((await openTwoPoints("learn-ink-only-lesson"))[0]!);
      const explain = screen.getAllByRole("button", { name: tr("解释这部分") }).at(-1)! as HTMLButtonElement;
      await waitFor(() => expect(explain.disabled).toBe(false));
      fireEvent.click(explain);
      await waitFor(() => expect(requests("learning.lesson.generate-from-selection")).toHaveLength(1));
      const [params] = requests("learning.lesson.generate-from-selection");
      expect(params).not.toHaveProperty("current_lesson");
      expect(JSON.stringify(params)).not.toMatch(/固定直线|直线 AB|点A横坐标/u);
      expect(gateSpy.mock.calls.at(-1)?.[0].currentLesson).toBeUndefined();
      gateSpy.mockRestore();
    });

    it.each([["their handwriting only", 0, { plugins: [], plugin_source: "none" }], ["a part of the lesson", 1, { plugins: ["math"], plugin_source: "context" }]])(
      "a lesson asked for from %s takes the earlier lesson's subject only with the lesson", async (_name, radio, expected) => {
        const sessionId = `learn-ink-subject-${radio}`;
        localStorage.setItem(`octos-learning-questions:v1:${sessionId}`, JSON.stringify([{ id: "q-earlier", sessionId, text: "什么是斜率", origin: "composer",
          createdAt: "2026-12-20T08:00:00.000Z", status: "answered", lessonPlugins: { math: "0.1.0" } }]));
        const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({ disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 1, latencyMs: 1 });
        const radios = await openTwoPoints(sessionId, { plugins: { items: { enum: ["math", "physics", "shared"] } }, plugin_source: {}, plugin_confidence: {} });
        fireEvent.click(radios[radio]!);
        const explain = screen.getAllByRole("button", { name: tr("解释这部分") }).at(-1)! as HTMLButtonElement;
        await waitFor(() => expect(explain.disabled).toBe(false));
        fireEvent.click(explain);
        await waitFor(() => expect(requests("learning.lesson.generate-from-selection")).toHaveLength(1));
        expect(requests("learning.lesson.generate-from-selection")[0]).toMatchObject(expected);
        gateSpy.mockRestore();
      });

    it.each([["still to find", 4, true], ["found", -1, false]])("sends a selected point's place only while it is %s", async (_name, value, sent) => {
      // OLL reads names in any letter case. Point A opens at x = -1.
      injectedPractice.value = [{ as: "find", prompt: "把 A 移过去", hints: ["看横坐标"], availability: { kind: "after_lesson" }, allowed_operations: [{ kind: "variable_change", variable: "number_01", controls: ["slider"] }],
        completion: { kind: "expression_target", expression: "NUMBER_01", value, tolerance: 0.1 } }];
      // jsdom lays nothing out: the drawn parts of a card are given a size that any selection meets, wherever the camera is.
      const measure = Element.prototype.getBoundingClientRect;
      const drawn = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        return this instanceof SVGElement && this.dataset.id ? new DOMRect(-1e6, -1e6, 2e6, 2e6) : measure.call(this);
      });
      vi.mocked(selectionSnapshotToPngFile).mockResolvedValue(new File(["ink"], "ink.png", { type: "image/png" }));
      try {
        await openTwoPoints(`learn-point-${value}`);
        fireEvent.click(screen.getByRole("radio", { name: /^A/u }));
        await waitFor(() => expect(requests("learning.selection.classify").length).toBeGreaterThan(0));
        const params = await send("为什么在这里？");
        expect(params.board).toMatchObject({ targets: [{ kind: "plot-point", label: "A" }] });
        expect(String(params.board_summary)).toContain("学生接着问的这节课：固定直线上的两点与斜率");
        expect(/\\"x\\":-1/u.test(JSON.stringify(params))).toBe(sent);
        // Reading the ink runs before the learner says what they ask about: it never carries the lesson, solved or not.
        for (const read of requests("learning.selection.classify")) {
          expect(read.board).toMatchObject({ targets: [] });
          expect(JSON.stringify(read)).not.toMatch(/固定直线|直线 AB|点A横坐标|\\"x\\":/u);
        }
        expect(/A = \(-1, -1\)|点A横坐标 x1 = -1/u.test(String(params.board_summary))).toBe(sent);
      } finally {
        injectedPractice.value = null;
        drawn.mockRestore();
        vi.mocked(selectionSnapshotToPngFile).mockRejectedValue(new Error("no canvas"));
      }
    });
  });

  it("tells a selection card what lesson the selection is in, not how many operations have played", async () => {
    vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValueOnce({
      disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 240, latencyMs: 240 });
    const state = { ready: true, mode: "select", pen_color: "black", selection_color: "blue", document_version: 1, selected_count: 1, selection_revision: 1, undoable: false, redoable: false };
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
      ready: Promise.resolve(), state,
      subscribe: vi.fn((listener: (next: typeof state) => void) => { listener(state); return () => undefined; }),
      setMode: vi.fn(), setPenColor: vi.fn(), setSelectionColor: vi.fn(), setSelectionMode: vi.fn(), selectAll: vi.fn(), undo: vi.fn(), redo: vi.fn(),
      captureSelectionSnapshot: vi.fn(async () => ({ format: INK_SELECTION_FORMAT, format_version: INK_SELECTION_FORMAT_VERSION, source_id: "ink-selection-card", document_id: "learning-session:learn-selection-card:student-ink", document_version: 1, created_at: "2026-08-25T12:00:00.000Z",
        bounds: { x: 120, y: 160, width: 240, height: 120 }, region: { kind: "rectangle", closed: true, points: [{ x: 120, y: 160 }, { x: 360, y: 160 }, { x: 360, y: 280 }, { x: 120, y: 280 }] },
        component_ids: ["stroke:card"], checksum: { algorithm: "sha-256", value: "e".repeat(64) }, svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>' })),
      mergeSavedDocument: vi.fn(async () => null), destroy: vi.fn(async () => undefined),
    }));
    await renderLearning(<LearningWorkspace sessionId="learn-selection-card" voiceEnabled onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
    expect(await screen.findByText("连接 AD：一步一步看懂 SSS 全等")).toBeTruthy();
    await waitFor(() => expect(conversationMock.options?.shouldIncludeCameraFrame?.()).toBe(false));
    const options = conversationMock.options!.captureUtteranceOptions!();
    await options.getAdditionalTurnFiles?.();
    options.onTurnStart?.("card-turn");
    await act(async () => { await options.onAdmittedSpeech?.({ sessionId: "learn-selection-card", turnId: "card-turn", transcript: "这里写得对吗", admissionId: "card-admission",
      mediaPaths: ["uploads/utterance.wav", "uploads/selection.png"], currentFramePath: undefined, additionalMediaPaths: ["uploads/selection.png"] }); });
    const call = sessionFilesMock.invokeSkillAction.mock.calls.find((each) => (each as unknown[])[1] === "learning.selection.enhance") as unknown[] | undefined;
    const summary = String((call?.[2] as Record<string, unknown>).board_summary);
    expect(summary).toContain("学生接着问的这节课：连接 AD：一步一步看懂 SSS 全等");
    expect(summary).toContain("这节课的板书，按步骤：");
    expect(summary).not.toMatch(/进度 \d+\/\d+/u);
  });

  it("tells the lesson what this board just taught when the Learning Coach declares current_lesson", async () => {
    historyRecordingMock.enabled = true;
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
      input_schema: { properties: { ...action.input_schema.properties, current_lesson: {} } } })));
    backgroundMock.connected.mockReturnValue(true);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-current-lesson" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
    expect(await screen.findByText("连接 AD：一步一步看懂 SSS 全等")).toBeTruthy();
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "刚才最后那一步我没懂" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, string>;
    expect(params.current_lesson).toContain("最近一节课：");
    expect(params.current_lesson).toContain("连接 AD：一步一步看懂 SSS 全等");
    // The gate reads the short list; the lesson gets it too, then the lesson asked about in detail, its board by step.
    const gate = gateSpy.mock.calls.at(-1)?.[0].currentLesson ?? "";
    expect(gate).not.toContain("这节课的板书，按步骤：");
    expect(params.current_lesson.startsWith(`${gate}\n\n学生接着问的这节课：连接 AD：一步一步看懂 SSS 全等\n`)).toBe(true);
    expect(params.current_lesson).toMatch(/这节课的板书，按步骤：\n第 1 步（/u);
    gateSpy.mockRestore();
  });

  it("asks the teacher about a thinking question with no reference answer from its card: the composer's lesson path, text only", async () => {
    historyRecordingMock.enabled = true;
    const prompt = "为什么 SSS 能保证两个三角形全等？用你自己的话说说。";
    injectedReflections.value = [{ id: "open", prompt, available: true }];
    conversationMock.cameraActive = true;
    try {
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
        input_schema: { properties: { ...action.input_schema.properties, current_lesson: {} } } })));
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      await renderLearning(<LearningWorkspace sessionId="learn-open-reflection" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      const card = await screen.findByTestId("oll-reflection-card");
      await act(async () => {});
      // Showing the question asks nothing.
      expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
      expect(gateSpy).not.toHaveBeenCalled();
      expect(within(card).queryByRole("button", { name: tr("查看答案") })).toBeNull();
      fireEvent.click(within(card).getByRole("button", { name: tr("请老师讲讲") }));
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1));
      const [, actionId, params] = sessionFilesMock.invokeSkillAction.mock.calls[0] as [unknown, string, Record<string, string>];
      // The typed-text lesson request, though the camera is on: no frame is taken or attached.
      expect(actionId).toBe("learning.lesson.generate");
      expect(conversationMock.captureCurrentFrame).not.toHaveBeenCalled();
      expect(JSON.stringify(params)).toContain(tr("请老师讲讲这道思考题：{{v0}}", { v0: prompt }));
      // The teacher gets this board's lesson with the question and no answer for it.
      // The question's own lesson comes first, with the question and no answer for it.
      expect(params.current_lesson.split("\n")[1]).toBe("学生问的是这节课的思考题：连接 AD：一步一步看懂 SSS 全等");
      expect(params.current_lesson).toContain(`这道思考题：${prompt}（没有参考答案）`);
      expect(params.current_lesson).not.toContain("参考答案：");
      expect(gateSpy.mock.calls.at(-1)?.[0]).toMatchObject({ hasCameraFrame: false, hasSelection: false });
      // The gate reads the same question and lesson, without the detail that only the lesson needs.
      expect(gateSpy.mock.calls.at(-1)?.[0].currentLesson?.split("\n").slice(0, 3)).toEqual(params.current_lesson.split("\n").slice(0, 3));
      // However the gate reads the press, it is never dropped or questioned: an "ignore" or "clarify" still asks.
      for (const disposition of ["ignore", "clarify"] as const) {
        gateSpy.mockResolvedValueOnce({ disposition, confidence: 0.9, isSelfContained: true, source: "jev_direct", elapsedMs: 300, latencyMs: 300 });
        sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
        const calls = sessionFilesMock.invokeSkillAction.mock.calls.length;
        await act(async () => {});
        await waitFor(() => expect(within(screen.getByTestId("oll-reflection-card")).getByRole<HTMLButtonElement>("button", { name: tr("请老师讲讲") }).disabled).toBe(false));
        fireEvent.click(within(screen.getByTestId("oll-reflection-card")).getByRole("button", { name: tr("请老师讲讲") }));
        await waitFor(() => expect(sessionFilesMock.invokeSkillAction.mock.calls.length).toBe(calls + 1));
      }
      gateSpy.mockRestore();
    } finally {
      injectedReflections.value = null;
      conversationMock.cameraActive = false;
    }
  });

  it("a press accepted as a background job keeps the card's button off until the lesson ends: no second request", async () => {
    const prompt = "为什么 SSS 能保证两个三角形全等？用你自己的话说说。";
    injectedReflections.value = [{ id: "open", prompt, available: true }];
    try {
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
        input_schema: { properties: { ...action.input_schema.properties, current_lesson: {} } } })));
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, queued: 1, jobs: [{
        job_id: "reflection-job", batch_id: "reflection-batch", profile_id: "learner", session_id: "learn-reflection-job",
        action_id: "learning.lesson.generate", skill_id: "learning-coach", status: "queued",
        created_at: "2026-12-20T00:00:00Z", updated_at: "2026-12-20T00:00:00Z" }] });
      await renderLearning(<LearningWorkspace sessionId="learn-reflection-job" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      const button = () => within(screen.getByTestId("oll-reflection-card")).getByRole<HTMLButtonElement>("button", { name: tr("请老师讲讲") });
      await screen.findByTestId("oll-reflection-card");
      await act(async () => {});
      fireEvent.click(button());
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1));
      // Accepted: the request is no longer in flight, but its lesson is still being made.
      await act(async () => {});
      expect(button().disabled).toBe(true);
      fireEvent.click(button());
      await act(async () => {});
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1);
      // The job fails: the button can be pressed again.
      act(() => { window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail: {
        job_id: "reflection-job", batch_id: "reflection-batch", profile_id: "learner", session_id: "learn-reflection-job",
        action_id: "learning.lesson.generate", skill_id: "learning-coach", status: "failed",
        created_at: "2026-12-20T00:00:00Z", updated_at: "2026-12-20T00:00:05Z" } })); });
      await waitFor(() => expect(button().disabled).toBe(false));
    } finally {
      injectedReflections.value = null;
    }
  });

  it("asked from the earliest of four lessons, the teacher gets that lesson first; the gate reads the same; a typed request after it does not", async () => {
    historyRecordingMock.enabled = true;
    const same = "如果把这个条件去掉，结论还成立吗？";
    // The fixture's lesson is the first; three more follow, the last posing a question with the same words.
    injectedTopics.value = [
      { id: "later-2", title: "一次函数的图像", steps: ["列表描点"], nodeIds: ["n2"] },
      { id: "later-3", title: "分数的加法", steps: ["通分"], nodeIds: ["n3"] },
      { id: "later-4", title: "平行四边形的对角线", steps: ["证明对角线互相平分"], nodeIds: ["n4"] },
    ];
    injectedReflections.value = [{ id: "first", prompt: same, available: true }, { id: "fourth", prompt: same, anchor: "n4", available: true }];
    try {
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
        input_schema: { properties: { ...action.input_schema.properties, current_lesson: {} } } })));
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValue({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      await renderLearning(<LearningWorkspace sessionId="learn-old-reflection" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      const card = await screen.findByTestId("oll-reflection-card");
      await act(async () => {});
      fireEvent.click(within(card).getByRole("button", { name: tr("请老师讲讲") }));
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(1));
      const pressed = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, string>;
      const lines = pressed.current_lesson.split("\n");
      expect(lines[1]).toBe("学生问的是这节课的思考题：连接 AD：一步一步看懂 SSS 全等");
      expect(lines[2]).toBe(`这道思考题：${same}（没有参考答案）`);
      // That lesson, not the latest, is the one sent in detail, with its board by step.
      expect(pressed.current_lesson).toMatch(/\n\n学生接着问的这节课：连接 AD：一步一步看懂 SSS 全等\n[^]*这节课的板书，按步骤：\n第 1 步（/u);
      // The same words posed by the fourth lesson are not this question's source.
      expect(pressed.current_lesson.slice(0, pressed.current_lesson.indexOf("白板上其他最近的课："))).not.toContain("平行四边形的对角线");
      const gate = gateSpy.mock.calls.at(-1)?.[0].currentLesson ?? "";
      expect(gate.length).toBeLessThanOrEqual(1800);
      expect(gate.split("\n").slice(0, 3)).toEqual(lines.slice(0, 3));
      expect(gate).toContain("这节课的板书：");

      // A typed request afterwards gets the latest lessons, as before: the first lesson, now fourth from the end, is not there.
      await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>(tr("输入学习问题")).disabled).toBe(false));
      fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "刚才最后那一步我没懂" } });
      fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledTimes(2));
      const typed = sessionFilesMock.invokeSkillAction.mock.calls[1]?.[2] as Record<string, string>;
      expect(typed.current_lesson.split("\n")[1]).toBe("最近一节课：平行四边形的对角线");
      expect(typed.current_lesson).not.toContain("学生问的是这节课的思考题");
      expect(typed.current_lesson).not.toContain("连接 AD：一步一步看懂 SSS 全等");
      expect(gateSpy.mock.calls.at(-1)?.[0].currentLesson).toBe(typed.current_lesson);
      gateSpy.mockRestore();
    } finally {
      injectedReflections.value = null;
      injectedTopics.value = null;
      sessionFilesMock.invokeSkillAction.mockReset();
    }
  });

  it("sends the subject signal from Jev's answer when the Learning Coach declares plugins (subject plan P2)", async () => {
    historyRecordingMock.enabled = true;
    const installed = ["math", "physics", "chemistry", "biology", "earth_space", "shared"];
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({
      disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 300, latencyMs: 300,
      subject: "earth_space",
      subjectAnswer: { choice: "earth_space", probabilities: { earth_space: 0.86, biology: 0.09, none: 0.05 }, confidence: 0.8 },
    });
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
      input_schema: { properties: { ...action.input_schema.properties, plugins: { items: { enum: installed } }, plugin_confidence: {}, plugin_source: {} } } })));
    backgroundMock.connected.mockReturnValue(true);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-subject-signal" voiceEnabled={false} onBack={vi.fn()} />);
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "为什么会下雨？" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    expect(gateSpy.mock.calls.at(-1)?.[0].subjectPlugins).toEqual(installed);
    const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(params.plugins).toEqual(["earth_space", "biology"]);
    expect(params.plugin_confidence).toBe(0.86);
    expect(params.plugin_source).toBe("jev");
    gateSpy.mockRestore();
  });

  it("sends no subject signal when the installed Learning Coach does not declare plugins", async () => {
    historyRecordingMock.enabled = true;
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext);
    backgroundMock.connected.mockReturnValue(true);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-subject-signal-old" voiceEnabled={false} onBack={vi.fn()} />);
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "为什么会下雨？" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    expect(gateSpy.mock.calls.at(-1)?.[0].subjectPlugins).toBeUndefined();
    const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(params).not.toHaveProperty("plugins");
    expect(params).not.toHaveProperty("plugin_source");
    gateSpy.mockRestore();
  });

  describe("component scores (owner, 2026-11-28: Jev picks the components)", () => {
    const componentActions = lessonActionsWithContext.map((action) => ({ ...action,
      input_schema: { properties: { ...action.input_schema.properties, component_scores: {}, component_scores_unavailable: {} } } }));
    const scores = { make_ten: 0.81, number_line_steps: 0.09, none: 0.02 };
    const admitted = (componentSignal?: admissionFastGate.AdmissionFastGateResult["componentSignal"]) => ({
      disposition: "generate_lesson" as const, confidence: 0.95, isSelfContained: true, source: "jev_direct" as const, elapsedMs: 300, latencyMs: 300,
      ...(componentSignal ? { componentSignal } : {}),
    });
    const sendText = async (sessionId: string, text: string) => {
      await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()} />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      await act(async () => {});
      fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
      return sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, unknown>;
    };

    it.each(["web", "android", "legacy", "incompatible"])("negotiates widget support for %s lesson requests", async host => {
      historyRecordingMock.enabled = true;
      const gate = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted());
      const incompatible = lessonActionsWithContext.map(({ id }) => ({
        id, input_schema: { properties: { sandbox_widgets_enabled: { type: "string" } } },
      }));
      sessionFilesMock.listSkillActions.mockResolvedValue(host === "legacy" ? [] : host === "incompatible" ? incompatible : lessonActionsWithContext);
      if (host === "android") vi.stubGlobal("Android", {});
      try {
        const params = await sendText("learn-widget-policy", "Explain fractions");
        if (host === "web") expect(params.sandbox_widgets_enabled).toBe(true);
        else expect(params).not.toHaveProperty("sandbox_widgets_enabled");
      } finally {
        vi.unstubAllGlobals();
        gate.mockRestore();
      }
    });

    it("asks Jev and sends its scores with a typed lesson request, and the trace says which field was sent", async () => {
      historyRecordingMock.enabled = true;
      const traced = vi.spyOn(LearnTraceRecorder.prototype, "recordOnce");
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted({ component_scores: scores }));
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      const params = await sendText("learn-component-scores", "8 + 5 怎么凑十？");
      expect(gateSpy.mock.calls.at(-1)?.[0].askComponents).toBe(true);
      expect(params.component_scores).toEqual(scores);
      expect(params).not.toHaveProperty("component_scores_unavailable");
      const started = traced.mock.calls.find(([key]) => key.endsWith(":skill-invocation-started"))?.[1];
      expect(started?.data).toMatchObject({ component_field: "component_scores", component_scores: scores, component_gate: "asked" });
      gateSpy.mockRestore();
      traced.mockRestore();
    });

    it("sends why there are no scores when Jev timed out", async () => {
      historyRecordingMock.enabled = true;
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({
        ...admitted({ component_scores_unavailable: "jev_timeout" }), source: "passthrough", confidence: 0 });
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      const params = await sendText("learn-component-timeout", "8 + 5 怎么凑十？");
      expect(params.component_scores_unavailable).toBe("jev_timeout");
      expect(params).not.toHaveProperty("component_scores");
      gateSpy.mockRestore();
    });

    it.each(["web", "android"])("sends the scores with a spoken camera lesson request on %s", async host => {
      if (host === "android") vi.stubGlobal("Android", {});
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted({ component_scores: scores }));
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate-from-camera", ok: true, queued: 0, jobs: [], results: [] });
      await renderLearning(<LearningWorkspace sessionId="learn-component-camera" voiceEnabled onBack={vi.fn()} />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      await act(async () => {});
      await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-component-camera", turnId: "camera-component-turn", transcript: "请讲解镜头里的题目", admissionId: "camera-admission",
        mediaPaths: ["uploads/utterance.wav", "uploads/frame.jpg"], currentFramePath: "uploads/frame.jpg", additionalMediaPaths: [],
      });
      expect(gateSpy.mock.calls.at(-1)?.[0].askComponents).toBe(true);
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith("learn-component-camera", "learning.lesson.generate-from-camera",
        expect.objectContaining({ component_scores: scores }));
      expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]).not.toHaveProperty("component_scores_unavailable");
      gateSpy.mockRestore();
      expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.sandbox_widgets_enabled).toBe(host === "web" ? true : undefined);
    });

    it("sends neither field for a typed turn whose gate did not ask (the Coach's support arrived after the gate)", async () => {
      historyRecordingMock.enabled = true;
      // A gate result without a component signal: Jev was not asked for this turn.
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted());
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      const params = await sendText("learn-component-not-asked", "8 + 5 怎么凑十？");
      expect(params).not.toHaveProperty("component_scores");
      expect(params).not.toHaveProperty("component_scores_unavailable");
      gateSpy.mockRestore();
    });

    it("sends neither field for a spoken turn whose gate did not ask", async () => {
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted());
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate-from-camera", ok: true, queued: 0, jobs: [], results: [] });
      await renderLearning(<LearningWorkspace sessionId="learn-component-voice-not-asked" voiceEnabled onBack={vi.fn()} />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      await act(async () => {});
      await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-component-voice-not-asked", turnId: "camera-not-asked-turn", transcript: "请讲解镜头里的题目", admissionId: "camera-admission",
        mediaPaths: ["uploads/utterance.wav", "uploads/frame.jpg"], currentFramePath: "uploads/frame.jpg", additionalMediaPaths: [],
      });
      const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, unknown>;
      expect(params.request_source).toBe("current_image");
      expect(params).not.toHaveProperty("component_scores");
      expect(params).not.toHaveProperty("component_scores_unavailable");
      gateSpy.mockRestore();
    });

    // An active ink selection, as in "uses an active ink selection when a text-only learner asks for a lesson".
    const selectInk = () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(["selection"], { type: "image/png" }),
      }));
      vi.stubGlobal("URL", {
        ...URL,
        createObjectURL: vi.fn(() => "blob:selection-question"),
        revokeObjectURL: vi.fn(),
      });
      const state = {
        mode: "select" as const,
        component_count: 1,
        selected_count: 1,
        pen_color: "#176b62",
        selection_color: "#176b62",
        selection_input: "pen" as const,
        selection_mode: "rectangle" as const,
        selection_revision: 1,
        document_version: 2,
        saved: true,
      };
      const snapshot: InkSelectionSnapshot = {
        format: INK_SELECTION_FORMAT,
        format_version: INK_SELECTION_FORMAT_VERSION,
        source_id: "source-selection-text-lesson",
        document_id: "learning-session:learn-selection-text:student-ink",
        document_version: 2,
        created_at: "2026-09-10T00:00:00.000Z",
        bounds: { x: 100, y: 140, width: 260, height: 120 },
        region: {
          kind: "rectangle",
          closed: true,
          points: [
            { x: 100, y: 140 },
            { x: 360, y: 140 },
            { x: 360, y: 260 },
            { x: 100, y: 260 },
          ],
        },
        component_ids: ["stroke:formula"],
        checksum: { algorithm: "sha-256", value: "e".repeat(64) },
        svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
      };
      const captureSelectionSnapshot = vi.fn(async () => snapshot);
      inkRuntimeMock.mountInkRuntime.mockImplementation(() => ({
        ready: Promise.resolve(),
        state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        setPenColor: vi.fn(),
        setSelectionColor: vi.fn(),
        setSelectionMode: vi.fn(),
        selectAll: vi.fn(),
        captureSelectionSnapshot,
        undo: vi.fn(),
        redo: vi.fn(),
        mergeSavedDocument: vi.fn(async () => null),
        destroy: vi.fn(async () => undefined),
      }));
      return captureSelectionSnapshot;
    };
    const explainSelection = async (sessionId: string) => {
      selectInk();
      vi.mocked(uploadFiles).mockResolvedValue(["uploads/selected-formula.png"]);
      sessionFilesMock.listSkillActions.mockResolvedValue(componentActions);
      sessionFilesMock.invokeSkillAction.mockResolvedValue({ action_id: "learning.lesson.generate-from-selection", ok: true, results: [], jobs: [] });
      await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false} onBack={vi.fn()} />);
      await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
      await act(async () => {});
      fireEvent.click(await screen.findByRole("button", { name: tr("解释这部分") }));
      await waitFor(() => expect(sessionFilesMock.invokeSkillAction.mock.calls
        .some(([, action]) => action === "learning.lesson.generate-from-selection")).toBe(true));
      return sessionFilesMock.invokeSkillAction.mock.calls
        .find(([, action]) => action === "learning.lesson.generate-from-selection")?.[2] as Record<string, unknown>;
    };

    it("asks Jev with the selected image for a one-tap explain, and sends its scores (owner, 2026-11-29)", async () => {
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue(admitted({ component_scores: scores }));
      const params = await explainSelection("learn-explain-scores");
      const gateInput = gateSpy.mock.calls.at(-1)?.[0];
      expect(gateInput).toMatchObject({ hasSelection: true, askComponents: true, modality: "text" });
      expect(gateInput?.text).toBe(tr("请结合这部分内容给我上一节课。请先判断它是公式、题目、解题过程还是其他学习内容，再围绕其含义、关键知识和解题或应用方法进行讲解，目标是让我理解并会用。"));
      expect(gateInput?.image).toMatchObject({ type: "image", format: "png" });
      expect(gateInput?.image?.data_base64.length).toBeGreaterThan(0);
      expect(params.component_scores).toEqual(scores);
      expect(params).not.toHaveProperty("component_scores_unavailable");
      gateSpy.mockRestore();
    });

    it("sends the gate's reason for a one-tap explain when Jev timed out or is not configured", async () => {
      for (const reason of ["jev_timeout", "jev_not_configured"] as const) {
        sessionFilesMock.invokeSkillAction.mockClear();
        const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValue({
          ...admitted({ component_scores_unavailable: reason }), source: "passthrough", confidence: 0 });
        const params = await explainSelection(`learn-explain-${reason}`);
        expect(params.component_scores_unavailable).toBe(reason);
        expect(params).not.toHaveProperty("component_scores");
        gateSpy.mockRestore();
        cleanup();
      }
    });

    it("neither asks Jev nor sends a component field to a Learning Coach that does not declare them", async () => {
      historyRecordingMock.enabled = true;
      const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
      sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext);
      backgroundMock.connected.mockReturnValue(true);
      sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
      const params = await sendText("learn-component-old-coach", "8 + 5 怎么凑十？");
      expect(gateSpy.mock.calls.at(-1)?.[0].askComponents).toBe(false);
      expect(params).not.toHaveProperty("component_scores");
      expect(params).not.toHaveProperty("component_scores_unavailable");
      gateSpy.mockRestore();
    });
  });

  it("does not show the admission gate the board when the installed Learning Coach cannot receive it", async () => {
    historyRecordingMock.enabled = true;
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate");
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext);
    backgroundMock.connected.mockReturnValue(true);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-current-lesson-old" voiceEnabled={false} onBack={vi.fn()} ollFixture="geometry-v2" playbackMode="review" />);
    expect(await screen.findByText("连接 AD：一步一步看懂 SSS 全等")).toBeTruthy();
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalled());
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "刚才最后那一步我没懂" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(gateSpy).toHaveBeenCalled());
    expect(gateSpy.mock.calls.at(-1)?.[0].currentLesson).toBeUndefined();
    gateSpy.mockRestore();
  });

  it("omits teacher settings for a Learning Coach install that does not declare them", async () => {
    historyRecordingMock.enabled = true;
    // Learning Coach 0.15 declared learner_context (a nearby problem) but not the new fields.
    sessionFilesMock.listSkillActions.mockResolvedValue(lessonActionsWithContext.map((action) => ({ ...action,
      input_schema: { properties: action.id === "learning.lesson.generate" ? { learner_request: {}, tutor_context: {}, learner_context: {} } : { learner_request: {} } } })));
    backgroundMock.connected.mockReturnValue(true);
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: "learning.lesson.generate", ok: true, results: [{ success: true, output: "ok" }] });
    await renderLearning(<LearningWorkspace sessionId="learn-old-coach" voiceEnabled={false} onBack={vi.fn()} />);
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalledTimes(2));
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请解释勾股定理" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const params = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2] as Record<string, unknown>;
    for (const field of ["teacher_profile", "learner_background", "current_lesson", "tutor_context", "learner_context"]) expect(params).not.toHaveProperty(field);
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_routed", data: { conversation_route: "direct-action", media: [] } }));
  });

  it("sends a composer lesson directly to the background lesson action", async () => {
    historyRecordingMock.enabled = true;
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "lesson-job-1",
        batch_id: "lesson-batch-1",
        profile_id: "alan0x",
        session_id: "learn-direct-lesson",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-19T00:00:00Z",
        updated_at: "2026-08-19T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-direct-lesson"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );
    // Installed action support is learned while the classroom is idle.
    await waitFor(() => expect(sessionFilesMock.listSkillActions).toHaveBeenCalledTimes(2));
    await act(async () => {});

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请解释勾股定理" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
      "learn-direct-lesson",
      "learning.lesson.generate",
      expect.objectContaining({
        learner_request: "请解释勾股定理",
        request_source: "self_contained",
        language: "zh-CN",
        sandbox_widgets_enabled: true,
        input_modality: "text",
      }),
    ));
    const turnId = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.turn_id;
    expect(turnId).toEqual(expect.any(String));
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_submitted", questionId: turnId, data: { text: "请解释勾股定理", modality: "text" } }));
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "question_routed", questionId: turnId, data: { conversation_route: "direct-action", media: [], teacher_id: "alan", teacher_name: "阿澜" } }));
    // The selected preset teacher is fixed at submission and reaches every lesson entry.
    expect(sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.teacher_profile).toContain("本次授课老师：阿澜");
    expect(localStorage.getItem(
      "octos-learning-lesson-jobs:v1:learn-direct-lesson",
    )).toContain("lesson-job-1");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        dsl: "octos.lesson",
        version: "0.1",
        profile: "authoring",
        lesson: {
          mode: "explain",
          language: "zh-CN",
          title: "勾股定理",
          goals: ["理解勾股定理"],
        },
        steps: [{
          key: "explain",
          purpose: "解释定理",
          beats: [{
            key: "statement",
            say: "我们来看勾股定理。",
            actions: [{
              do: "write",
              as: "theorem-card",
              kind: "math",
              role: "concept",
              content: { latex: "a^2+b^2=c^2" },
              place: { relation: "new_region" },
            }],
          }],
        }],
        close: { summary: "定理讲解完成", focus: ["theorem-card"] },
      }),
    }));

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "lesson-job-1",
          batch_id: "lesson-batch-1",
          profile_id: "alan0x",
          session_id: "learn-direct-lesson",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "Validated OLL lesson generated.",
            structured_metadata: { lesson_plan_plugins: { math: "0.1.0", shared: "0.1.0" } },
            artifacts: [{
              handle: "ws/generated-lesson",
              display_name: `${turnId}.octos-lesson.json`,
              media_type: "application/json",
              size: 512,
            }],
          },
          created_at: "2026-08-19T00:00:00Z",
          updated_at: "2026-08-19T00:00:05Z",
        },
      }));
    });
    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(await screen.findByText("勾股定理")).toBeTruthy();
    expect(loadWhiteboardQuestions("learn-direct-lesson")).toEqual([
      expect.objectContaining({ id: turnId, lessonPlugins: { math: "0.1.0", shared: "0.1.0" } }),
    ]);
    await waitFor(() => expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "answer_delivered", questionId: turnId, data: expect.objectContaining({ text: "我们来看勾股定理。" }) })));
    expect(localStorage.getItem(
      "octos-learning-lesson-jobs:v1:learn-direct-lesson",
    )).toBeNull();
  });

  it("does not announce the previous lesson's end while the new lesson file is loading", async () => {
    const sessionId = "learn-delivery-handoff";
    const makeFile = (id: string) => ({
      filename: `${id}.octos-lesson.json`,
      path: `study/oll/${id}.octos-lesson.json`,
      size_bytes: 100,
      modified_at: id === "old-turn" ? "2026-09-04T10:00:00Z" : "2026-09-04T11:00:00Z",
    });
    const makeLesson = (id: string) => ({
      dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "zh-CN", title: id, goals: ["理解公式"] },
      steps: [{ key: "explain", purpose: "解释", beats: [{
        key: "intro", say: `${id}的第一段旁白`, actions: [{
          do: "write", as: "formula", kind: "math", role: "concept",
          content: { latex: "y=x^2" }, place: { relation: "new_region" },
        }],
      }] }],
      close: { summary: "总结", focus: ["formula"] },
    });
    sessionFilesMock.getSessionFiles.mockResolvedValue([makeFile("old-turn")]);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true, json: async () => makeLesson(url.includes("old-turn") ? "旧课程" : "新课程"),
    })));
    const view = await renderLearning(<LearningWorkspace sessionId={sessionId} voiceEnabled={false}
      playbackMode="review" onBack={vi.fn()} />);
    const finishText = "这节课讲完了，你可以缩放白板回顾刚才的内容。";
    await screen.findByText(finishText);
    view.rerender(<LearningWorkspace sessionId={sessionId} voiceEnabled={false}
      playbackMode="live" onBack={vi.fn()} />);

    const job = {
      job_id: "handoff-job", batch_id: "handoff-batch", profile_id: "alan0x",
      session_id: sessionId, action_id: "learning.lesson.generate", skill_id: "learning-coach",
      status: "queued", created_at: "2026-09-04T11:00:00Z", updated_at: "2026-09-04T11:00:00Z",
    };
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: job.action_id, ok: true, queued: 1, jobs: [job],
    });
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请讲一节新课" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(finishText)).toBeNull());
    const turnId = sessionFilesMock.invokeSkillAction.mock.calls[0]![2]!.turn_id as string;
    let resolveFiles!: (files: ReturnType<typeof makeFile>[]) => void;
    sessionFilesMock.getSessionFiles.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFiles = resolve;
    }));
    await act(async () => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail: {
        ...job, status: "succeeded", result: { success: true, artifacts: [{
          handle: "ws/new-lesson", display_name: `${turnId}.octos-lesson.json`,
          media_type: "application/json", size: 100,
        }] },
      } }));
    });
    // The new lesson was given 阿澜's settings, so its ending is her line.
    const teacherFinishText = getTeacher("alan").reactions.lessonComplete;
    expect(screen.queryByText(finishText)).toBeNull();
    expect(screen.queryByText(teacherFinishText)).toBeNull();
    expect(screen.queryByText(tr("课程完成"))).toBeNull();
    await act(async () => resolveFiles([makeFile("old-turn"), makeFile(turnId)]));
    expect(screen.queryByText(finishText)).toBeNull();
    expect(screen.queryByText(teacherFinishText)).toBeNull();
    await waitFor(() => expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({ playing: true, text: "新课程的第一段旁白" }),
    ), { timeout: 4000 });
    const narration = narrationTtsMock.useOllNarrationTts.mock.calls.at(-1)![0]!;
    act(() => {
      narration.onPlaybackStart?.(narration.narrationId!);
      narration.onPlaybackComplete?.(narration.narrationId!);
    });
    // Completing the actual new narration still produces the normal ending.
    await waitFor(() => expect(screen.getByText(teacherFinishText)).toBeTruthy(), { timeout: 4000 });
  });

  it.each(["failed", "cancelled"] as const)("records a %s generation job once without retaining provider errors", async status => {
    historyRecordingMock.enabled = true;
    const job = { job_id: "failed-history-job", batch_id: "failed-history-batch", profile_id: "alan0x",
      session_id: "learn-failed-history", action_id: "learning.lesson.generate", skill_id: "learning-coach", status: "queued",
      created_at: "2026-09-04T00:00:00Z", updated_at: "2026-09-04T00:00:00Z" };
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: job.action_id, ok: true, queued: 1, jobs: [job] });
    await renderLearning(<LearningWorkspace sessionId={job.session_id} voiceEnabled={false} onBack={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请解释等比数列求和公式" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const questionId = sessionFilesMock.invokeSkillAction.mock.calls[0]![2]!.turn_id as string;
    const detail = { ...job, status, result: { success: false, output: "synthetic-private-provider-error" } };
    await act(async () => { window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail })); });
    await waitFor(() => expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({
      kind: "request_failed", questionId, runKey: `question:${questionId}`,
      data: { execution_id: job.job_id, status, reason: "job-ended" },
    })));
    await act(async () => { window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail })); });
    const failures = historyRecordingMock.record.mock.calls.filter(([draft]) => draft.kind === "request_failed");
    expect(failures).toHaveLength(1);
    expect(JSON.stringify(failures)).not.toContain("synthetic-private-provider-error");
    expect(historyRecordingMock.record.mock.calls.some(([draft]) => draft.kind === "course_delivered")).toBe(false);
  });

  it("records an earlier failed job before file lookup and while a sibling generation job continues", async () => {
    historyRecordingMock.enabled = true;
    const job = { job_id: "first-job", batch_id: "two-job-batch", profile_id: "alan0x", session_id: "learn-two-failure-jobs",
      action_id: "learning.lesson.generate", skill_id: "learning-coach", status: "queued", created_at: "2026-09-04T00:00:00Z", updated_at: "2026-09-04T00:00:00Z" };
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({ action_id: job.action_id, ok: true, queued: 2, jobs: [job, { ...job, job_id: "second-job" }] });
    await renderLearning(<LearningWorkspace sessionId={job.session_id} voiceEnabled={false} onBack={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), { target: { value: "请解释等比数列求和公式" } });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const questionId = sessionFilesMock.invokeSkillAction.mock.calls[0]![2]!.turn_id as string;
    await act(async () => { window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail: { ...job, status: "failed" } })); });
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "request_failed", questionId,
      data: { execution_id: "first-job", status: "failed", reason: "job-ended" } }));
    let resolveFiles!: (files: []) => void;
    sessionFilesMock.getSessionFiles.mockImplementationOnce(() => new Promise(resolve => { resolveFiles = resolve; }));
    await act(async () => { window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", { detail: { ...job, job_id: "second-job", status: "cancelled" } })); });
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({ kind: "request_failed", questionId,
      data: { execution_id: "second-job", status: "cancelled", reason: "job-ended" } }));
    await act(async () => { resolveFiles([]); });
  });

  it("does not finish a successful job when no lesson artifact was delivered", async () => {
    historyRecordingMock.enabled = true;
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "lesson-job-without-artifact",
        batch_id: "lesson-batch-without-artifact",
        profile_id: "alan0x",
        session_id: "learn-missing-lesson-artifact",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-09-04T00:00:00Z",
        updated_at: "2026-09-04T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-missing-lesson-artifact"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请解释等比数列求和公式" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "lesson-job-without-artifact",
          batch_id: "lesson-batch-without-artifact",
          profile_id: "alan0x",
          session_id: "learn-missing-lesson-artifact",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "Validated OLL lesson generated.",
            artifacts: [],
          },
          created_at: "2026-09-04T00:00:00Z",
          updated_at: "2026-09-04T00:00:05Z",
        },
      }));
    });

    expect(await screen.findAllByText(
      tr("课程已经生成，但白板没有收到课程内容，请重试。"),
    )).not.toHaveLength(0);
    expect(screen.queryByText(tr("已回答"))).toBeNull();
    expect(historyRecordingMock.record).toHaveBeenCalledWith(expect.objectContaining({
      kind: "request_failed", data: { execution_id: "lesson-job-without-artifact", status: "failed", reason: "missing-artifact" },
    }));
    expect(screen.queryByText(
      tr("这节课讲完了，你可以缩放白板回顾刚才的内容。"),
    )).toBeNull();
  });

  it("shows clarification for an incomplete composer request instead of a guessed course", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "text-clarify-job",
        batch_id: "text-clarify-batch",
        profile_id: "alan0x",
        session_id: "learn-text-clarify",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-23T00:00:00Z",
        updated_at: "2026-08-23T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-text-clarify"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "The book." },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());
    const turnId = sessionFilesMock.invokeSkillAction.mock.calls[0]?.[2]?.turn_id;
    expect(turnId).toEqual(expect.any(String));

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "text-clarify-job",
          batch_id: "text-clarify-batch",
          profile_id: "alan0x",
          session_id: "learn-text-clarify",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "你想了解这本书的哪一方面？",
            structured_metadata: {
              lesson_disposition: "clarify",
              learner_response: "你想了解这本书的哪一方面？",
            },
          },
          created_at: "2026-08-23T00:00:00Z",
          updated_at: "2026-08-23T00:00:02Z",
        },
      }));
    });

    expect(await screen.findByText("你想了解这本书的哪一方面？"))
      .toBeTruthy();
    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(screen.queryByLabelText(
      /正在搭建这节课。先整理重点，再把讲解和互动画面放到白板上/,
    )).toBeNull();
    expect(screen.queryByTestId("oll-controls")).toBeNull();
    expect(screen.queryByText(tr("这块白板会保存我们的思考过程")))
      .toBeNull();
    expect(screen.queryByText(tr("向 Octos 提问，我们从这里开始")))
      .toBeNull();
  });

  it("shows an unsupported lesson result once without a technical error banner", async () => {
    sessionFilesMock.invokeSkillAction.mockResolvedValueOnce({
      action_id: "learning.lesson.generate",
      ok: true,
      queued: 1,
      jobs: [{
        job_id: "text-unsupported-job",
        batch_id: "text-unsupported-batch",
        profile_id: "alan0x",
        session_id: "learn-text-unsupported",
        action_id: "learning.lesson.generate",
        skill_id: "learning-coach",
        status: "queued",
        created_at: "2026-08-23T00:00:00Z",
        updated_at: "2026-08-23T00:00:00Z",
      }],
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-text-unsupported"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "请让我拖动任意三角形顶点并实时重算外接圆" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));
    await waitFor(() => expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalled());

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:skill_action_job_updated", {
        detail: {
          job_id: "text-unsupported-job",
          batch_id: "text-unsupported-batch",
          profile_id: "alan0x",
          session_id: "learn-text-unsupported",
          action_id: "learning.lesson.generate",
          skill_id: "learning-coach",
          status: "succeeded",
          result: {
            success: true,
            output: "目前还不能完整生成这节课：当前还不能自由拖动三角形顶点并实时重算外接圆。",
            structured_metadata: {
              lesson_disposition: "unsupported",
              learner_response: "目前还不能完整生成这节课：当前还不能自由拖动三角形顶点并实时重算外接圆。",
            },
          },
          created_at: "2026-08-23T00:00:00Z",
          updated_at: "2026-08-23T00:00:02Z",
        },
      }));
    });

    expect(await screen.findByText(
      "目前还不能完整生成这节课：当前还不能自由拖动三角形顶点并实时重算外接圆。",
    )).toBeTruthy();
    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Lesson generation already exhausted/iu)).toBeNull();
  });

  it("restores a direct lesson job after the page reloads", async () => {
    localStorage.setItem(
      "octos-learning-lesson-jobs:v1:learn-restored-job",
      JSON.stringify([{
        jobId: "lesson-job-restored",
        turnId: "lesson-turn-restored",
        referenceIds: [],
      }]),
    );
    localStorage.setItem(
      "octos-learning-questions:v1:learn-restored-job",
      JSON.stringify([{
        id: "lesson-turn-restored",
        sessionId: "learn-restored-job",
        text: "请解释自然对数的由来",
        origin: "composer",
        createdAt: "2026-08-19T00:00:00Z",
        status: "pending",
      }]),
    );
    sessionFilesMock.listSkillActionJobs.mockResolvedValueOnce([{
      job_id: "lesson-job-restored",
      batch_id: "lesson-batch-restored",
      profile_id: "alan0x",
      session_id: "learn-restored-job",
      action_id: "learning.lesson.generate",
      skill_id: "learning-coach",
      status: "succeeded",
      created_at: "2026-08-19T00:00:00Z",
      updated_at: "2026-08-19T00:00:10Z",
    }]);

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-restored-job"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(sessionFilesMock.listSkillActionJobs).toHaveBeenCalledWith(
      "learn-restored-job",
      { actionId: "learning.lesson.generate" },
    );
    expect(localStorage.getItem(
      "octos-learning-lesson-jobs:v1:learn-restored-job",
    )).toBeNull();
  });

  it("restores and updates a direct lesson job during course pack playback", async () => {
    setToken("signed-in");
    localStorage.setItem(
      "octos-learning-lesson-jobs:v1:learn-course-pack-job",
      JSON.stringify([{
        jobId: "lesson-job-pack-restored",
        turnId: "lesson-turn-pack-restored",
        referenceIds: [],
        actionId: "learning.lesson.generate-from-selection",
      }]),
    );
    localStorage.setItem(
      "octos-learning-questions:v1:learn-course-pack-job",
      JSON.stringify([{
        id: "lesson-turn-pack-restored",
        sessionId: "learn-course-pack-job",
        text: "请结合我选中的白板内容给我上一节课",
        origin: "composer",
        answerPresentation: "lesson",
        createdAt: "2026-08-19T00:00:00Z",
        status: "pending",
      }]),
    );
    sessionFilesMock.listSkillActionJobs.mockImplementation(async (_sessionId, opts) => {
      if (opts?.actionId === "learning.lesson.generate-from-selection") {
        return [{
          job_id: "lesson-job-pack-restored",
          batch_id: "lesson-batch-pack-restored",
          profile_id: "alan0x",
          session_id: "learn-course-pack-job",
          action_id: "learning.lesson.generate-from-selection",
          skill_id: "learning-coach",
          status: "succeeded",
          created_at: "2026-08-19T00:00:00Z",
          updated_at: "2026-08-19T00:00:10Z",
        }];
      }
      return [];
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-course-pack-job"
        voiceEnabled={false}
        coursePack={{
          id: "pack-math",
          pack: {
            archiveSha256: "b".repeat(64),
            events: [{
              dsl: "octos.lesson",
              version: "0.1",
              profile: "canonical",
              event: "lesson.open",
              lesson_id: "lesson-pack",
              sequence: 0,
              board: {
                board_id: "board-pack",
                base_revision: 0,
                region_intent: "new_topic",
              },
              lesson: {
                mode: "explain",
                language: "zh-CN",
                title: "长方形面积与周长",
                goals: ["学习面积"],
              },
            }],
            manifest: {
              packId: "pack-math",
              version: "1.0.0",
              narration: { voiceId: "fixture", segments: [] },
            },
          },
        }}
        onBack={vi.fn()}
      />,
    );

    expect(await screen.findByText(tr("已回答"))).toBeTruthy();
    expect(localStorage.getItem(
      "octos-learning-lesson-jobs:v1:learn-course-pack-job",
    )).toBeNull();
  });

  it("opens a reloaded CoursePack only after its saved generated lessons load", async () => {
    setToken("signed-in");
    // The Runtime rejects a checkpoint that runs past the program it opens
    // with. Opening the pack before its generated lesson loads would drop
    // progress in that lesson and replay the pack from its first Step.
    ollRuntimeOpens.length = 0;
    const packEvents = parseCanonicalJsonl(mathTwoPointsSource);
    let resolveFiles!: (files: unknown[]) => void;
    sessionFilesMock.getSessionFiles.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFiles = resolve as (files: unknown[]) => void;
    }));
    let resolveLesson!: () => void;
    const lessonReady = new Promise<void>((resolve) => { resolveLesson = resolve; });
    vi.stubGlobal("fetch", vi.fn(async () => {
      await lessonReady;
      return {
        ok: true,
        json: async () => ({
          dsl: "octos.lesson", version: "0.1", profile: "authoring",
          lesson: { mode: "explain", language: "zh-CN", title: "解释 y = sin x", goals: ["理解正弦"] },
          steps: [{ key: "explain", purpose: "解释", beats: [{
            key: "intro", say: "看这个公式。", actions: [{
              do: "write", as: "formula", kind: "math", role: "concept",
              content: { latex: "y=\\sin x" }, place: { relation: "new_region" },
            }],
          }] }],
          close: { summary: "总结", focus: ["formula"] },
        }),
      };
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-pack-reload"
        voiceEnabled={false}
        coursePack={{
          id: "math-two-points",
          pack: {
            archiveSha256: "c".repeat(64),
            events: packEvents,
            manifest: {
              packId: "math-two-points",
              version: "1.0.0",
              narration: { voiceId: "fixture", segments: [] },
            },
          },
        }}
        onBack={vi.fn()}
      />,
    );
    expect(ollRuntimeOpens.some((call) => call.source !== null)).toBe(false);

    await act(async () => {
      resolveFiles([{
        filename: "sin-turn.octos-lesson.json",
        path: "study/oll/sin-turn.octos-lesson.json",
        size_bytes: 100,
        modified_at: "2026-10-09T10:00:00Z",
      }]);
    });
    expect(ollRuntimeOpens.some((call) => call.source !== null)).toBe(false);

    await act(async () => { resolveLesson(); });
    await waitFor(() =>
      expect(ollRuntimeOpens.some((call) => call.source !== null)).toBe(true));
    const packStepIds = packEvents.flatMap((event) => event.step ? [event.step.id] : []);
    const firstOpen = ollRuntimeOpens.find((call) => call.source !== null)!;
    expect(firstOpen.deliveredStepIds.slice(0, packStepIds.length)).toEqual(packStepIds);
    expect(firstOpen.deliveredStepIds.length).toBeGreaterThan(packStepIds.length);
  });

  it("does not speak a generic reply for a voice turn with no learner transcript", async () => {
    vi.useFakeTimers();
    const genericReply = "好的，你看看还有其他题目需要讲解吗？";
    conversationMock.turns = [{
      id: "empty-voice-turn",
      userText: "",
      assistantText: genericReply,
      awaitingTranscript: true,
    }];
    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-empty-voice-turn"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnComplete?.("empty-voice-turn");
      view.rerender(
        <LearningWorkspace
          sessionId="learn-empty-voice-turn"
          voiceEnabled
          onBack={vi.fn()}
        />,
      );
    });
    await act(async () => {
      vi.advanceTimersByTime(2_600);
    });

    expect(screen.queryByText(genericReply)).toBeNull();
    expect(narrationTtsMock.useOllNarrationTts).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: genericReply }),
    );
    expect(screen.queryByText(/本轮没有更新白板/)).toBeNull();
  });

  it("waits for a delayed transcript before classifying the completed reply", async () => {
    vi.useFakeTimers();
    const assistantReply = "我们先把根式里面的十八分解成九乘二。";
    conversationMock.turns = [{
      id: "late-transcript-turn",
      userText: "",
      assistantText: assistantReply,
      awaitingTranscript: true,
    }];
    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-late-transcript"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnComplete?.("late-transcript-turn");
      view.rerender(
        <LearningWorkspace
          sessionId="learn-late-transcript"
          voiceEnabled
          onBack={vi.fn()}
        />,
      );
      vi.advanceTimersByTime(5_000);
    });
    expect(narrationTtsMock.useOllNarrationTts).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: assistantReply }),
    );

    conversationMock.turns = [{
      id: "late-transcript-turn",
      userText: "根号十八减根号二怎么算",
      assistantText: assistantReply,
      awaitingTranscript: false,
    }];
    view.rerender(
      <LearningWorkspace
        sessionId="learn-late-transcript"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );
    await act(async () => {
      vi.advanceTimersByTime(2_600);
    });

    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({
        playing: true,
        text: assistantReply,
        narrationId: "plain-reply:late-transcript-turn",
      }),
    );
  });

  it("suspends voice capture in the render that starts OLL playback", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-voice-playback-ownership"
        voiceEnabled
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    expect(conversationMock.options?.externalSpeechActive).toBe(true);
    expect(conversationMock.options?.externalSpeechReleaseDelayMs).toBe(1200);
    expect(
      conversationMock.optionsHistory.every(
        (options) => options.externalSpeechActive === true,
      ),
    ).toBe(true);
  });

  it("keeps lesson narration active while the student moves a variable control", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-student-control-during-narration"
        voiceEnabled
        ollFixture="unit-circle-sine"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
        expect.objectContaining({
          enabled: true,
          playing: true,
          narrationId: expect.any(String),
        }),
      );
    });
    expect(document.querySelector(".learning-whiteboard-loading-block")).toBeNull();
    expect(screen.queryByText("正在准备课程语音")).toBeNull();
    expect(screen.queryByRole("slider", { name: "旋转角 θ" })).toBeNull();
    const pendingNarration = narrationTtsMock.useOllNarrationTts.mock.calls
      .at(-1)?.[0];
    act(() => {
      pendingNarration?.onPlaybackStart?.(pendingNarration.narrationId!);
    });

    const slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    const initialNarration = narrationTtsMock.useOllNarrationTts.mock.calls.at(-1)?.[0];
    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: String(Math.PI / 2) } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });

    await waitFor(() => {
      expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
        expect.objectContaining({
          enabled: true,
          playing: true,
          narrationId: initialNarration?.narrationId,
        }),
      );
    });
    expect(conversationMock.options?.externalSpeechActive).toBe(true);
  });

  it("suspends voice capture and locks sibling sends while a text turn is pending", async () => {
    let releaseLessonStart!: () => void;
    sessionFilesMock.invokeSkillAction.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        releaseLessonStart = resolve;
      });
      return {
        action_id: "learning.lesson.generate",
        ok: true,
        results: [],
        jobs: [],
      };
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-text-voice-exclusion"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox", { name: tr("输入学习问题") });
    expect(conversationMock.options?.externalSpeechActive).toBe(false);

    fireEvent.change(input, { target: { value: "请讲解单位圆" } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);

    await waitFor(() => {
      expect(sessionFilesMock.invokeSkillAction).toHaveBeenCalledWith(
        "learn-text-voice-exclusion",
        "learning.lesson.generate",
        expect.objectContaining({ learner_request: "请讲解单位圆" }),
      );
    });
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(conversationMock.options?.externalSpeechActive).toBe(true);
    expect((input as HTMLInputElement).disabled).toBe(true);

    await act(async () => {
      releaseLessonStart();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(conversationMock.options?.externalSpeechActive).toBe(false);
      expect((input as HTMLInputElement).disabled).toBe(false);
    });
  });

  it("feeds the OLL fixture into the real /learn Runtime as incremental events", async () => {
    vi.useFakeTimers();
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-stream-test"
        voiceEnabled={false}
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: tr("打开本课目录") }),
    ).toBeTruthy();
    expect(screen.getByText(tr("课程播放中"))).toBeTruthy();
    expect(screen.queryByText(tr("轻触开始"))).toBeNull();
    act(() => vi.advanceTimersByTime(260));
    act(() => {
      screen.getByRole("button", { name: tr("打开本课目录") }).click();
    });
    expect(screen.getByRole("dialog", { name: tr("本课目录") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("暂停 OLL 课程") })).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /查看步骤：/ }).length,
    ).toBeGreaterThan(0);
    const expandStep = screen.getAllByRole(
      "button",
      { name: /展开.+的讲解片段/ },
    )[0]!;
    act(() => expandStep.click());
    expect(
      screen.getAllByRole("button", { name: /查看讲解片段：/ }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: /从步骤开始播放：/ }).length,
    ).toBeGreaterThan(0);
    act(() => {
      screen.getAllByRole("button", { name: /查看讲解片段：/ })[0]!.click();
    });
    expect(screen.queryByRole("dialog", { name: tr("本课目录") })).toBeNull();
  });

  it.each([
    ["text", false],
    ["voice", true],
  ] as const)(
    "enables the shared OLL narration path in %s input mode",
    async (_mode, voiceEnabled) => {
      await renderLearning(
        <LearningWorkspace
          sessionId={`learn-narration-${_mode}`}
          voiceEnabled={voiceEnabled}
          ollFixture="geometry-v2"
          onBack={vi.fn()}
        />,
      );

      expect(narrationTtsMock.useOllNarrationTts).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: true,
          onSpeakingChange: expect.any(Function),
        }),
      );
    },
  );

  it("animates the teacher while the next lesson Beat is preparing", async () => {
    narrationTtsMock.useOllNarrationTts.mockReturnValue({
      error: null,
      preparing: true,
    });
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-narration-preparing"
        voiceEnabled
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    const teacher = screen.getByRole("button", {
      name: tr("Octos 正在准备下一步"),
    });
    expect(teacher.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText(tr("稍等一下"))).toBeTruthy();
  });

  it("restarts TTS on a saved lesson and opens a clean ink document", async () => {
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-narration-review"
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true, playing: false }),
    );

    fireEvent.click(screen.getByRole("button", {
      name: tr("重新播放 OLL 课程"),
    }));

    await waitFor(() => {
      expect(narrationTtsMock.useOllNarrationTts).toHaveBeenLastCalledWith(
        expect.objectContaining({
          enabled: true,
          playing: true,
          narrationId: expect.any(String),
          text: expect.stringMatching(/\S/),
        }),
      );
    });
    expect(localStorage.getItem(
      "octos-learning-ink-run:v2:learn-narration-review",
    )).toBe("1");
    expect(localStorage.getItem(
      "octos-learning-ink-merge-source:v2:learn-narration-review",
    )).toBe("learn-narration-review");
    await waitFor(() => {
      expect(inkRuntimeMock.mountInkRuntime).toHaveBeenLastCalledWith(
        expect.objectContaining({
          storageKey:
            "octos-learning-ink:v1:learn-narration-review:replay:1",
          documentId:
            "learning-session:learn-narration-review:replay:1:student-ink",
        }),
      );
    });
    expect(inkRuntimeMock.mountInkRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        storageKey: "octos-learning-ink:v1:learn-narration-review",
        documentId: "learning-session:learn-narration-review:student-ink",
      }),
    );
  });

  it("opens a clean ink document when a saved step is replayed from the course outline", async () => {
    const sessionId = "learn-outline-step-replay";
    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: tr("打开本课目录") }));
    fireEvent.click(screen.getAllByRole("button", {
      name: /从步骤开始播放：/,
    })[0]!);

    expect(localStorage.getItem(
      `octos-learning-ink-run:v2:${sessionId}`,
    )).toBe("1");
    expect(localStorage.getItem(
      `octos-learning-ink-merge-source:v2:${sessionId}`,
    )).toBe(sessionId);
    await waitFor(() => {
      expect(inkRuntimeMock.mountInkRuntime).toHaveBeenLastCalledWith(
        expect.objectContaining({
          storageKey: `octos-learning-ink:v1:${sessionId}:replay:1`,
          documentId:
            `learning-session:${sessionId}:replay:1:student-ink`,
        }),
      );
    });
  });

  it.each([
    { strict: false, mode: "live" }, { strict: true, mode: "live" },
    { strict: false, mode: "review" }, { strict: true, mode: "review" },
  ] as const)("recovers pending ink on a completed $mode checkpoint (StrictMode=$strict)", async ({ strict, mode }) => {
    const actual = await vi.importActual<typeof documents>("./learning-document-store");
    const playback = vi.spyOn(documents, "createIndexedPlaybackStore").mockImplementation(actual.createIndexedPlaybackStore);
    const saved = vi.spyOn(documents, "hasStoredInk").mockImplementation(actual.hasStoredInk);
    const sessionId = `completed-${mode}-${strict}`;
    const key = ollPlaybackStorageKey(sessionId, "math-two-points");
    const base = `octos-learning-ink:v1:${sessionId}`;
    const target = base + ":replay:2";
    const original = await createInkDocumentRecord({
      documentId: `learning-session:${sessionId}:student-ink`, documentVersion: 1, editorVersion: "1",
      svg: '<svg><path d="M0 0L1 1"/></svg>',
    });
    const defaultMount = inkRuntimeMock.mountInkRuntime.getMockImplementation()!;
    let reloaded = false;
    const imports = vi.fn();
    inkRuntimeMock.mountInkRuntime.mockImplementation((options: {
      store: InkDocumentStore; storageKey: string; documentId: string;
    }) => ({
      ...defaultMount(options),
      async mergeSavedDocument(source: string) {
        imports(source, options.storageKey);
        // Reload after the final playback commit, before the import can save.
        if (!reloaded) return new Promise(() => {});
        const record = await options.store.load(source);
        if (record) await options.store.save(options.storageKey, { ...record, document_id: options.documentId });
      },
    }));
    const open = (playbackMode: "live" | "review") => renderLearning(
      <LearningWorkspace sessionId={sessionId} playbackMode={playbackMode} ollFixture="math-two-points" onBack={vi.fn()} />,
      { reactStrictMode: strict },
    );
    try {
      await documents.initializeLearningDocuments();
      await documents.indexedInkStore.save(base, original);
      const first = await open("review");
      const replay = await screen.findByRole("button", { name: tr("重新播放 OLL 课程") });
      await waitFor(() => expect(screen.getByText(tr("课程完成"))).toBeTruthy());
      fireEvent.click(replay);
      fireEvent.click(replay);
      expect(imports).not.toHaveBeenCalled();
      const next = screen.getByRole("button", { name: tr("下一 OLL Beat") }) as HTMLButtonElement;
      for (let i = 0; i < 30 && !next.disabled; i++) fireEvent.click(next);
      await waitFor(() => expect(imports).toHaveBeenCalledWith(base, target));
      await documents.flushLearningDocumentWrites();
      // The classroom stays open for follow-ups, so completion is the
      // final operation cursor, even when the incremental player says waiting.
      const checkpoint = await documents.learningDocument.load<{ cursor: number; canonical_events: CanonicalEvent[] }>(key);
      expect(checkpoint!.cursor).toBe(compilePlaybackOperations(checkpoint!.canonical_events, { allowIncomplete: true }).length);
      expect(next.disabled).toBe(true);
      expect(documents.storedInkReplay(sessionId)).toMatchObject({ run: 2, pending: [0] });
      expect(await documents.indexedInkStore.load(target)).toBeNull();
      first.unmount();
      await documents.flushLearningDocumentWrites();
      localStorage.clear();
      reloaded = true;
      imports.mockClear();
      await open(mode);
      await waitFor(() => expect(documents.storedInkReplay(sessionId)?.pending).toEqual([]));
      expect(imports.mock.calls).toEqual([[base, target]]);
      expect(await documents.indexedInkStore.load(target)).toMatchObject({ svg: original.svg });
      expect(localStorage.getItem(`octos-learning-ink-merge-source:v2:${sessionId}`)).toBeNull();
      expect(screen.queryByText(/等待恢复笔迹/)).toBeNull();
    } finally {
      playback.mockRestore();
      saved.mockRestore();
    }
  });

  it("restores earlier ink into the current document after replay completes", async () => {
    localStorage.setItem(
      "octos-learning-ink-run:v2:learn-finished-replay",
      "1",
    );
    localStorage.setItem(
      "octos-learning-ink-merge-source:v2:learn-finished-replay",
      "learn-finished-replay",
    );

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-finished-replay"
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      const currentInk = inkRuntimeMock.mountInkRuntime.mock.results.at(-1)?.value;
      expect(currentInk?.mergeSavedDocument).toHaveBeenCalledWith(
        "octos-learning-ink:v1:learn-finished-replay",
        "learning-session:learn-finished-replay:student-ink",
      );
    });
    await waitFor(() => {
      expect(localStorage.getItem(
        "octos-learning-ink-merge-source:v2:learn-finished-replay",
      )).toBeNull();
    });
    expect(localStorage.getItem(
      "octos-learning-ink-cumulative-run:v2:learn-finished-replay",
    )).toBe("1");
    expect(inkRuntimeMock.mountInkRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        storageKey:
          "octos-learning-ink:v1:learn-finished-replay:replay:1",
      }),
    );
  });

  it("hides selection questions with the ink during replay and restores them together", async () => {
    const sessionId = "learn-replay-student-additions";
    localStorage.setItem(
      `octos-learning-questions:v1:${sessionId}`,
      JSON.stringify([{
        id: "selection-question",
        sessionId,
        text: "解释我后来圈出的这一部分",
        origin: "selection",
        createdAt: "2026-08-17T12:00:00.000Z",
        status: "answered",
        source: {
          sourceId: "selection-source",
          bounds: { x: 20, y: 30, width: 120, height: 80 },
        },
      }, {
        id: "composer-question",
        sessionId,
        text: "最初发起课程的问题",
        origin: "composer",
        createdAt: "2026-08-17T11:00:00.000Z",
        status: "answered",
        position: { x: 10, y: 10 },
      }]),
    );
    localStorage.setItem(`octos-learning-ink-run:v2:${sessionId}`, "1");
    localStorage.setItem(
      `octos-learning-ink-merge-source:v2:${sessionId}`,
      sessionId,
    );
    let finishMerge!: () => void;
    const mergePending = new Promise<void>((resolve) => {
      finishMerge = resolve;
    });
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => {
      const state = {
        mode: "navigate" as const,
        component_count: 0,
        selected_count: 0,
        pen_color: "#176b62",
        selection_color: null,
        selection_input: "unknown" as const,
        selection_mode: "rectangle" as const,
        selection_revision: 0,
        document_version: 0,
        saved: true,
      };
      return {
        ready: Promise.resolve(),
        state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        setPenColor: vi.fn(),
        setSelectionColor: vi.fn(),
        setSelectionMode: vi.fn(),
        selectAll: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
        mergeSavedDocument: vi.fn(() => mergePending),
        destroy: vi.fn(async () => undefined),
      };
    });

    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByText("最初发起课程的问题")).toBeTruthy();
    expect(screen.queryByText("解释我后来圈出的这一部分")).toBeNull();

    await act(async () => {
      finishMerge();
      await mergePending;
    });

    expect(await screen.findByText("解释我后来圈出的这一部分")).toBeTruthy();
  });

  it("settles delivery and switches teacher state from playing to completed when topic playback ends", async () => {
    const sessionId = "learn-topic-replay-settle";
    localStorage.setItem(
      `octos-learning-questions:v1:${sessionId}`,
      JSON.stringify([{
        id: "selection-question",
        sessionId,
        text: "解释我后来圈出的这一部分",
        origin: "selection",
        createdAt: "2026-08-17T12:00:00.000Z",
        status: "answered",
        source: {
          sourceId: "selection-source",
          bounds: { x: 20, y: 30, width: 120, height: 80 },
        },
      }]),
    );
    localStorage.setItem(`octos-learning-ink-run:v2:${sessionId}`, "1");
    localStorage.setItem(
      `octos-learning-ink-merge-source:v2:${sessionId}`,
      sessionId,
    );
    let finishMerge!: () => void;
    const mergePending = new Promise<void>((resolve) => {
      finishMerge = resolve;
    });
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => {
      const state = {
        mode: "navigate" as const,
        component_count: 0,
        selected_count: 0,
        pen_color: "#176b62",
        selection_color: null,
        selection_input: "unknown" as const,
        selection_mode: "rectangle" as const,
        selection_revision: 0,
        document_version: 0,
        saved: true,
      };
      return {
        ready: Promise.resolve(),
        state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        setPenColor: vi.fn(),
        setSelectionColor: vi.fn(),
        setSelectionMode: vi.fn(),
        selectAll: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
        mergeSavedDocument: vi.fn(() => mergePending),
        destroy: vi.fn(async () => undefined),
      };
    });

    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(tr("课程完成"))).toBeTruthy();
    });

    await act(async () => {
      finishMerge();
      await mergePending;
    });

    expect(await screen.findByText("解释我后来圈出的这一部分")).toBeTruthy();
  });

  it("restores ink from earlier saved run even after an empty intermediate replay", async () => {
    const sessionId = "learn-multi-run-ink-restore";
    localStorage.setItem(
      `octos-learning-questions:v1:${sessionId}`,
      JSON.stringify([{
        id: "selection-question",
        sessionId,
        text: "追问的问题内容",
        origin: "selection",
        createdAt: "2026-08-17T12:00:00.000Z",
        status: "answered",
        source: {
          sourceId: "selection-source",
          bounds: { x: 20, y: 30, width: 120, height: 80 },
        },
      }]),
    );
    // Run 1 had saved ink
    localStorage.setItem(
      `octos-learning-ink:v1:${sessionId}:replay:1`,
      JSON.stringify({ format: "octos.ink", version: 1 }),
    );
    // Run 2 was an empty replay (did not save ink)
    localStorage.setItem(`octos-learning-ink-run:v2:${sessionId}`, "2");
    localStorage.setItem(
      `octos-learning-ink-merge-source:v2:${sessionId}`,
      `${sessionId}:replay:2`,
    );

    let finishMerge!: () => void;
    const mergePending = new Promise<void>((resolve) => {
      finishMerge = resolve;
    });
    const mockMergeSavedDocument = vi.fn(() => mergePending);
    inkRuntimeMock.mountInkRuntime.mockImplementation(() => {
      const state = {
        mode: "navigate" as const,
        component_count: 0,
        selected_count: 0,
        pen_color: "#176b62",
        selection_color: null,
        selection_input: "unknown" as const,
        selection_mode: "rectangle" as const,
        selection_revision: 0,
        document_version: 0,
        saved: true,
      };
      return {
        ready: Promise.resolve(),
        state,
        subscribe: vi.fn((listener: (next: typeof state) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        setPenColor: vi.fn(),
        setSelectionColor: vi.fn(),
        setSelectionMode: vi.fn(),
        selectAll: vi.fn(),
        undo: vi.fn(),
        redo: vi.fn(),
        mergeSavedDocument: mockMergeSavedDocument,
        destroy: vi.fn(async () => undefined),
      };
    });

    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(tr("课程完成"))).toBeTruthy();
    });

    await waitFor(() => {
      // It should have resolved the merge source back to replay:1 where ink actually exists!
      expect(mockMergeSavedDocument).toHaveBeenCalledWith(
        `octos-learning-ink:v1:${sessionId}:replay:1`,
        `learning-session:${sessionId}:replay:1:student-ink`,
      );
    });

    await act(async () => {
      finishMerge();
      await mergePending;
    });

    expect(await screen.findByText("追问的问题内容")).toBeTruthy();
  });

  it("keeps the recovery source when merging ink fails instead of marking it completed", async () => {
    const id = "learn-ink-merge-failure";
    localStorage.setItem(`octos-learning-ink-run:v2:${id}`, "1");
    localStorage.setItem(`octos-learning-ink-merge-source:v2:${id}`, id);
    const defaultMount = inkRuntimeMock.mountInkRuntime.getMockImplementation()!;
    inkRuntimeMock.mountInkRuntime.mockImplementation((...args) => ({
      ...defaultMount(...args),
      mergeSavedDocument: vi.fn(async () => { throw new Error("读取旧笔迹失败"); }),
    }));
    await renderLearning(<LearningWorkspace sessionId={id} playbackMode="review" ollFixture="geometry-v2" onBack={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("读取旧笔迹失败"));
    expect(localStorage.getItem(`octos-learning-ink-merge-source:v2:${id}`)).toBe(id);
    expect(localStorage.getItem(`octos-learning-ink-cumulative-run:v2:${id}`)).not.toBe("1");
    expect(screen.getByText(new RegExp(tr(" · 恢复失败").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ""))).toBeTruthy();
  });

  it("restores all composite board nodes from fullBoard when delivery is settled", async () => {
    const sessionId = "learn-composite-board-restore";
    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(tr("课程完成"))).toBeTruthy();
    });

    expect(screen.getByText("① 已知与目标")).toBeTruthy();
    expect(screen.getByText("② 连接 AD")).toBeTruthy();
  });

  it("dismisses the lesson completion speech bubble after standard reading time while keeping completed state label", async () => {
    vi.useFakeTimers();
    const sessionId = "learn-completion-bubble-dismiss";
    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    const completionText = "这节课讲完了，你可以缩放白板回顾刚才的内容。";
    expect(screen.getByText(completionText)).toBeTruthy();
    expect(screen.getByText(tr("课程完成"))).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6500);
    });

    expect(screen.queryByText(completionText)).toBeNull();
    expect(screen.getByText(tr("课程完成"))).toBeTruthy();
  });

  it("recovers ink hidden by the previous replay implementation once", async () => {
    localStorage.setItem(
      "octos-learning-ink-run:v2:learn-legacy-replay",
      "1",
    );

    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-legacy-replay"
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      const currentInk = inkRuntimeMock.mountInkRuntime.mock.results.at(-1)?.value;
      expect(currentInk?.mergeSavedDocument).toHaveBeenCalledWith(
        "octos-learning-ink:v1:learn-legacy-replay",
        "learning-session:learn-legacy-replay:student-ink",
      );
    });
    await waitFor(() => {
      expect(localStorage.getItem(
        "octos-learning-ink-cumulative-run:v2:learn-legacy-replay",
      )).toBe("1");
    });

    view.unmount();
    inkRuntimeMock.mountInkRuntime.mockClear();
    await renderLearning(
      <LearningWorkspace
        sessionId="learn-legacy-replay"
        playbackMode="review"
        ollFixture="geometry-v2"
        onBack={vi.fn()}
      />,
    );
    await waitFor(() => expect(inkRuntimeMock.mountInkRuntime).toHaveBeenCalled());
    const restoredInk = inkRuntimeMock.mountInkRuntime.mock.results.at(-1)?.value;
    expect(restoredInk?.mergeSavedDocument).not.toHaveBeenCalled();
  });

  it("loads a delivered OLL Authoring artifact into the /learn Runtime", async () => {
    const fallbackReply = "这是主模型额外生成的完整文本讲解，不应显示在教师气泡里。";
    conversationMock.turns = [{
      id: "client-turn",
      userText: "讲解",
      assistantText: fallbackReply,
      awaitingTranscript: false,
    }];
    conversationMock.threads = [{
      id: "client-turn",
      turnId: "server-turn",
      userMsg: {
        id: "user",
        role: "user",
        text: "讲解",
        files: [],
        toolCalls: [],
        status: "complete",
        timestamp: 1,
      },
      responses: [{
        id: "assistant",
        role: "assistant",
        text: "我们开始。",
        files: [{
          filename: "server-turn.octos-lesson.json",
          path: "study/oll/server-turn.octos-lesson.json",
        }],
        toolCalls: [],
        status: "complete",
        timestamp: 2,
      }],
      pendingAssistant: null,
    }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        dsl: "octos.lesson",
        version: "0.1",
        profile: "authoring",
        lesson: {
          mode: "explain",
          language: "zh-CN",
          title: "模型生成的 OLL 课程",
          goals: ["解释概念"],
        },
        steps: [{
          key: "explain",
          purpose: "写出结论",
          beats: [{
            key: "write",
            say: "先写出核心结论。",
            actions: [{
              do: "write",
              as: "answer",
              kind: "note",
              role: "conclusion",
              content: { text: "核心结论" },
              place: { relation: "new_region", region_role: "lesson_origin" },
            }],
          }],
        }],
        close: { summary: "完成讲解", focus: ["answer"] },
      }),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-model-test"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("模型生成的 OLL 课程")).toBeTruthy();
      expect(screen.getByTestId("oll-controls")).toBeTruthy();
    });
    await waitFor(() => expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-model-test",
    )).toContain('"id":"server-turn"'));
    expect(localStorage.getItem(
      "octos-learning-questions:v1:learn-model-test",
    )).toContain('"text":"讲解"');
    await waitFor(() => {
      const regions = JSON.parse(localStorage.getItem(
        "octos-learning-course-regions:v1:learn-model-test",
      ) ?? "[]") as Array<{
        questionId: string;
        origin: { x: number; y: number };
      }>;
      expect(regions.some((region) => region.questionId === "server-turn"))
        .toBe(true);
      return regions;
    });
    act(() => {
      conversationMock.options?.onTurnComplete?.("client-turn");
    });
    expect(screen.queryByText(fallbackReply)).toBeNull();
    expect(narrationTtsMock.useOllNarrationTts).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: fallbackReply }),
    );
    expect(
      screen.queryByText("课程已经写到白板上，我们开始吧。"),
    ).toBeNull();
  });

  it("does not turn a local selection enhancement into TTS narration", async () => {
    vi.useFakeTimers();
    const fallbackReply = "这是选区旁边的局部解释，不是一节需要朗读的课程。";
    conversationMock.turns = [{
      id: "selection-turn",
      userText: "解释这里",
      assistantText: fallbackReply,
      awaitingTranscript: false,
    }];
    conversationMock.threads = [{
      id: "selection-turn",
      turnId: "selection-turn",
      userMsg: {
        id: "selection-user",
        role: "user",
        text: "解释这里",
        files: [],
        toolCalls: [],
        status: "complete",
        timestamp: 1,
      },
      responses: [{
        id: "selection-assistant",
        role: "assistant",
        text: fallbackReply,
        files: [{
          filename: "selection-turn.octos-selection-enhancement.json",
          path: "study/oll/selection-turn.octos-selection-enhancement.json",
        }],
        toolCalls: [],
        status: "complete",
        timestamp: 2,
      }],
      pendingAssistant: null,
    }];
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));

    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-selection-no-tts"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    act(() => {
      conversationMock.options?.onTurnComplete?.("selection-turn");
      view.rerender(
        <LearningWorkspace
          sessionId="learn-selection-no-tts"
          voiceEnabled
          onBack={vi.fn()}
        />,
      );
      vi.advanceTimersByTime(3_000);
    });

    expect(screen.queryByText(/本轮没有更新白板/)).toBeNull();
    expect(narrationTtsMock.useOllNarrationTts).not.toHaveBeenCalledWith(
      expect.objectContaining({
        text: fallbackReply,
        narrationId: "plain-reply:selection-turn",
      }),
    );
  });

  it("loads a rounded selection enhancement and deletes its whole combined card", async () => {
    const sessionId = "learn-selection-rounded-bounds";
    const svg = '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>';
    const region = {
      kind: "rectangle" as const,
      closed: true,
      points: [
        { x: 523, y: 189 },
        { x: 754, y: 189 },
        { x: 754, y: 308.77777777777777 },
        { x: 523, y: 308.77777777777777 },
      ],
    };
    const componentIds = ["stroke:rounded-bounds"];
    const source = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "ink-source-rounded-bounds",
      document_id: `learning-session:${sessionId}:student-ink`,
      document_version: 6,
      created_at: "2026-08-17T10:00:00.000Z",
      bounds: { x: 523, y: 189, width: 231, height: 119.77777777777777 },
      region,
      component_ids: componentIds,
      checksum: {
        algorithm: "sha-256" as const,
        value: await inkSvgChecksum(JSON.stringify({
          svg,
          region,
          component_ids: componentIds,
        })),
      },
      svg,
    } satisfies InkSelectionSnapshot;
    saveSelectionEnhancementState({
      profile: "octos.selection-enhancement-state",
      version: "0.1",
      session_id: sessionId,
      sources: [source],
      hidden_enhancement_turn_ids: [],
    });
    saveWhiteboardQuestions(sessionId, [{
      id: "plot-turn",
      sessionId,
      text: "请画出 $y=x^2$。",
      origin: "selection",
      createdAt: "2026-08-17T10:00:00.500Z",
      status: "answered",
      source: {
        sourceId: source.source_id,
        bounds: source.bounds,
      },
    }]);
    sessionFilesMock.getSessionFiles.mockResolvedValue([{
      filename: "plot-turn.octos-selection-enhancement.json",
      path: "skill-output/study/selections/plot-turn.octos-selection-enhancement.json",
      size_bytes: 900,
      modified_at: "2026-08-17T10:00:01.000Z",
    }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        profile: "octos.selection-enhancement",
        version: "0.2",
        turn_id: "plot-turn",
        created_at: "2026-08-17T10:00:01.000Z",
        source: {
          source_id: source.source_id,
          document_id: source.document_id,
          document_version: source.document_version,
          bounds: {
            ...source.bounds,
            height: source.bounds.height - 1e-12,
          },
          checksum: source.checksum,
        },
        board: {
          board_id: `learning-whiteboard:${sessionId}`,
          revision: 0,
          targets: [],
        },
        tool_id: "generate-plot",
        interpretation: {
          kind: "math",
          content: "y = x^2",
          confidence: "high",
        },
        response: {
          kind: "plot",
          title: "二次函数 y = x² 图像",
          text: "这是所选函数的图像。",
          expression: "x^2",
          x_range: { min: -5, max: 5 },
          y_range: { min: -2, max: 25 },
        },
      }),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("二次函数 y = x² 图像")).toBeTruthy();
    });
    expect(screen.queryByText(tr("选区辅助内容无法对应到已保存的原稿快照")))
      .toBeNull();

    fireEvent.click(screen.getByRole("button", {
      name: tr("删除这条辅助内容"),
    }));
    await waitFor(() => {
      expect(screen.queryByText("二次函数 y = x² 图像")).toBeNull();
      expect(screen.queryByText(/请画出/)).toBeNull();
    });
    expect(screen.queryByText(/正在生成选区辅助内容/)).toBeNull();
  });

  it("keeps a durable auxiliary card visible when its browser-local source is missing", async () => {
    const sessionId = "learn-selection-source-missing";
    sessionFilesMock.getSessionFiles.mockResolvedValue([{
      filename: "historical-turn.octos-selection-enhancement.json",
      path: "skill-output/study/selections/historical-turn.octos-selection-enhancement.json",
      size_bytes: 700,
      modified_at: "2026-08-17T11:00:01.000Z",
    }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        profile: "octos.selection-enhancement",
        version: "0.2",
        turn_id: "historical-turn",
        created_at: "2026-08-17T11:00:01.000Z",
        source: {
          source_id: "missing-local-source",
          document_id: `learning-session:${sessionId}:student-ink`,
          document_version: 4,
          bounds: { x: 120, y: 80, width: 180, height: 90 },
          checksum: { algorithm: "sha-256", value: "a".repeat(64) },
        },
        board: {
          board_id: `learning-whiteboard:${sessionId}`,
          revision: 0,
          targets: [],
        },
        tool_id: "explain",
        interpretation: {
          kind: "math",
          content: "y=x^2",
          confidence: "high",
        },
        response: {
          kind: "explanation",
          title: "保留下来的历史说明",
          text: "已经生成的答案仍然可以查看。",
        },
      }),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("保留下来的历史说明")).toBeTruthy();
    });
    expect(screen.getByText(tr("原选区快照已不在本浏览器，保留生成结果")))
      .toBeTruthy();
    expect(screen.queryByText(tr("选区辅助内容无法对应到已保存的原稿快照")))
      .toBeNull();
  });

  it.each(["pending", "timed-out"] as const)("discards %s artifacts on reload and reconnect", async (status) => {
    const sessionId = "learn-selection-source-missing";
    sessionFilesMock.getSessionFiles.mockResolvedValue([{
      filename: "historical-turn.octos-selection-enhancement.json",
      path: "skill-output/study/selections/historical-turn.octos-selection-enhancement.json",
      size_bytes: 700,
      modified_at: "2026-08-17T11:00:01.000Z",
    }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        profile: "octos.selection-enhancement",
        version: "0.2",
        turn_id: "historical-turn",
        created_at: "2026-08-17T11:00:01.000Z",
        source: {
          source_id: "missing-local-source",
          document_id: `learning-session:${sessionId}:student-ink`,
          document_version: 4,
          bounds: { x: 120, y: 80, width: 180, height: 90 },
          checksum: { algorithm: "sha-256", value: "a".repeat(64) },
        },
        board: {
          board_id: `learning-whiteboard:${sessionId}`,
          revision: 0,
          targets: [],
        },
        tool_id: "explain",
        interpretation: {
          kind: "math",
          content: "y=x^2",
          confidence: "high",
        },
        response: {
          kind: "explanation",
          title: "保留下来的历史说明",
          text: "已经生成的答案仍然可以查看。",
        },
      }),
    }));

    const requests = new SelectionRequestState(sessionId);
    requests.begin("historical-turn");
    if (status === "timed-out") requests.timeout("historical-turn");
    await renderLearning(
      <LearningWorkspace
        sessionId={sessionId}
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => expect(sessionFilesMock.getSessionFiles).toHaveBeenCalled());
    act(() => { window.dispatchEvent(new Event("crew:bridge_connected")); });
    await waitFor(() => expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("保留下来的历史说明")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("restores an OLL lesson from durable session files after refresh", async () => {
    sessionFilesMock.getSessionFiles.mockResolvedValue([
      {
        filename: "restored-turn.octos-lesson.json",
        path: "skill-output/study/oll/restored-turn.octos-lesson.json",
        size_bytes: 100,
        modified_at: "2026-07-28T15:45:27.000Z",
      },
    ]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
        dsl: "octos.lesson",
        version: "0.1",
        profile: "authoring",
        lesson: {
          mode: "explain",
          language: "zh-CN",
          title: "刷新后恢复的课程",
          goals: ["恢复白板"],
        },
        steps: [{
          key: "restore",
          purpose: "恢复课程",
          beats: [{
            key: "restore-board",
            say: "恢复白板。",
            actions: [{
              do: "write",
              as: "restored-card",
              kind: "note",
              role: "conclusion",
              content: { text: "已恢复" },
              place: { relation: "new_region" },
            }],
          }],
        }],
        close: { summary: "恢复完成", focus: ["restored-card"] },
        }),
      }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-restored"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("刷新后恢复的课程")).toBeTruthy();
    });
    expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledWith(
      "learn-restored",
    );
  });

  it("refetches durable OLL artifacts when the bridge reconnects", async () => {
    sessionFilesMock.getSessionFiles
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        {
          filename: "reconnected-turn.octos-lesson.json",
          path: "study/oll/reconnected-turn.octos-lesson.json",
          size_bytes: 100,
          modified_at: "2026-07-28T15:45:27.000Z",
        },
      ]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        dsl: "octos.lesson",
        version: "0.1",
        profile: "authoring",
        lesson: {
          mode: "explain",
          language: "zh-CN",
          title: "重连后恢复的课程",
          goals: ["恢复漏掉的白板文件事件"],
        },
        steps: [{
          key: "restore",
          purpose: "恢复课程",
          beats: [{
            key: "restore-board",
            say: "重新读取白板课程。",
            actions: [{
              do: "write",
              as: "reconnected-card",
              kind: "note",
              role: "conclusion",
              content: { text: "重连恢复成功" },
              place: { relation: "new_region" },
            }],
          }],
        }],
        close: { summary: "恢复完成", focus: ["reconnected-card"] },
      }),
    }));

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-reconnected"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(1),
    );
    expect(screen.queryByTestId("oll-controls")).toBeNull();

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:bridge_connected"));
    });

    await waitFor(() => {
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(2);
      expect(screen.getByText("重连后恢复的课程")).toBeTruthy();
    });
  });

  it("loads the first playable lesson section while the generation tool is still running", async () => {
    const part0File = {
      filename: "progressive-turn.part-000.octos-lesson.json",
      path: "study/oll/progressive-turn.part-000.octos-lesson.json",
      size_bytes: 100,
      modified_at: "2026-08-14T16:00:00.000Z",
    };
    const part1File = {
      filename: "progressive-turn.part-001.octos-lesson.json",
      path: "study/oll/progressive-turn.part-001.octos-lesson.json",
      size_bytes: 200,
      modified_at: "2026-08-14T16:00:01.000Z",
    };
    sessionFilesMock.getSessionFiles
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([part0File])
      .mockResolvedValue([part0File, part1File]);
    const partialLesson = {
      dsl: "octos.lesson",
      version: "0.1",
      profile: "authoring",
      lesson: {
        mode: "explain",
        language: "zh-CN",
        title: "先到达的第一节",
        goals: ["先播放已经完成的部分"],
      },
      steps: [{
        key: "observe",
        purpose: "先观察",
        beats: [{
          key: "first-board",
          say: "我们先看第一部分。",
          actions: [{
            do: "write",
            as: "first-card",
            kind: "note",
            role: "concept",
            content: { text: "第一部分已经准备好" },
            place: { relation: "new_region" },
          }],
        }],
      }],
      close: { summary: "第一部分完成", focus: ["first-card"] },
    };
    const secondStep = {
      key: "explain",
      purpose: "继续解释",
      beats: [{
        key: "second-board",
        say: "现在继续第二部分。",
        actions: [{
          do: "write",
          as: "second-card",
          kind: "note",
          role: "concept",
          content: { title: "第二部分", items: ["第二部分也已经准备好"] },
          place: { relation: "below", anchor: "first-card" },
        }],
      }],
    };
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.includes("part-001")
        ? { ...partialLesson, steps: [...partialLesson.steps, secondStep] }
        : partialLesson,
    }));
    vi.stubGlobal("fetch", fetchMock);

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-progressive"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(1),
    );

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:tool_progress", {
        detail: {
          sessionId: "learn-progressive",
          tool: "oll_generate_lesson",
          message: "[artifact:oll_lesson_part] part=0 (study/oll/progressive-turn.part-000.octos-lesson.json)",
          terminal: false,
        },
      }));
    });

    await waitFor(() => {
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(2);
      expect(screen.getByText("先到达的第一节")).toBeTruthy();
      expect(screen.getByTestId("oll-controls")).toBeTruthy();
      expect(screen.getByLabelText(tr("课程内容仍在生成"))).toBeTruthy();
      expect(screen.queryByText("正在补充白板内容")).toBeNull();
    });

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:tool_progress", {
        detail: {
          sessionId: "learn-progressive",
          tool: "oll_generate_lesson",
          message: "[artifact:oll_lesson_part] part=1 (study/oll/progressive-turn.part-001.octos-lesson.json)",
          terminal: false,
        },
      }));
    });
    await waitFor(() => {
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls.some(([url]) =>
        String(url).includes("part-001.octos-lesson.json"))).toBe(true);
    });

    act(() => {
      window.dispatchEvent(new CustomEvent("crew:tool_progress", {
        detail: {
          sessionId: "learn-progressive",
          tool: "oll_generate_lesson",
          message: "lesson generation completed",
          terminal: true,
        },
      }));
    });
    await waitFor(() => {
      expect(screen.queryByLabelText(tr("课程内容仍在生成"))).toBeNull();
    });
  });

  it("does not infer an OLL path when the durable file list is empty", async () => {
    sessionFilesMock.getSessionFiles.mockResolvedValue([]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-no-artifact"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(sessionFilesMock.getSessionFiles).toHaveBeenCalledWith(
        "learn-no-artifact",
      ),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("oll-controls")).toBeNull();
    expect(screen.getByText(tr("向 Octos 提问，我们从这里开始"))).toBeTruthy();
  });

  it("surfaces a durable file-list failure without falling back to prose", async () => {
    conversationMock.turns = [{
      id: "turn-with-prose",
      userText: "讲解负数乘法",
      assistantText: "这段普通文本不能替代 OLL 课程。",
      awaitingTranscript: false,
    }];
    sessionFilesMock.getSessionFiles.mockRejectedValue(
      new Error("白板文件列表暂不可用"),
    );
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-file-list-error"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "白板文件列表暂不可用",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText("这段普通文本不能替代 OLL 课程。")).toBeNull();
    expect(screen.queryByTestId("oll-controls")).toBeNull();
  });

  it("keeps loading an OLL artifact while later assistant deltas rerender the thread", async () => {
    const makeThread = (assistantText: string): Thread => ({
      id: "client-streaming-turn",
      turnId: "server-streaming-turn",
      userMsg: {
        id: "streaming-user",
        role: "user",
        text: "讲解负数乘法",
        files: [],
        toolCalls: [],
        status: "complete",
        timestamp: 1,
      },
      responses: [{
        id: "artifact-only-assistant",
        role: "assistant",
        text: "",
        files: [{
          filename: "server-streaming-turn.octos-lesson.json",
          path: "skill-output/study/oll/server-streaming-turn.octos-lesson.json",
        }],
        toolCalls: [],
        status: "complete",
        timestamp: 2,
      }, {
        id: "streaming-assistant",
        role: "assistant",
        text: assistantText,
        files: [],
        toolCalls: [],
        status: "complete",
        timestamp: 3,
      }],
      pendingAssistant: null,
    });
    conversationMock.threads = [makeThread("白板已经准备好")];

    let resolveFetch!: (value: {
      ok: boolean;
      json: () => Promise<unknown>;
    }) => void;
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise((resolve, reject) => {
        resolveFetch = resolve;
        requestSignal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }));

    const view = await renderLearning(
      <LearningWorkspace
        sessionId="learn-streaming-artifact-test"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    await waitFor(() => expect(requestSignal).toBeTruthy());
    conversationMock.threads = [makeThread(
      "白板已经准备好，下面是模型仍在继续流式输出的长文本。",
    )];
    view.rerender(
      <LearningWorkspace
        sessionId="learn-streaming-artifact-test"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    expect(requestSignal?.aborted).toBe(false);
    resolveFetch({
      ok: true,
      json: async () => ({
        dsl: "octos.lesson",
        version: "0.1",
        profile: "authoring",
        lesson: {
          mode: "explain",
          language: "zh-CN",
          title: "流式回复中的 OLL 课程",
          goals: ["解释负数乘法"],
        },
        steps: [{
          key: "explain",
          purpose: "写出核心结论",
          beats: [{
            key: "write",
            say: "先看规律。",
            actions: [{
              do: "write",
              as: "answer",
              kind: "note",
              role: "conclusion",
              content: { text: "负负得正" },
              place: { relation: "new_region", region_role: "lesson_origin" },
            }],
          }],
        }],
        close: { summary: "完成讲解", focus: ["answer"] },
      }),
    });

    await waitFor(() => {
      expect(screen.getByText("流式回复中的 OLL 课程")).toBeTruthy();
      expect(screen.getByTestId("oll-controls")).toBeTruthy();
    });
  });

  it("discards voice filler words via admission fast-gate without creating a question or invoking lesson action", async () => {
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValueOnce({
      disposition: "ignore",
      confidence: 0.95,
      reason: "Filler words",
      latencyMs: 65,
      source: "typesafe_jev",
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-gate-ignore"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    let handled = false;
    await act(async () => {
      handled = Boolean(await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-gate-ignore",
        turnId: "voice-filler-turn",
        transcript: "嗯...啊...",
        admissionId: "adm-filler",
        mediaPaths: ["uploads/filler.wav"],
        additionalMediaPaths: [],
      }));
    });

    expect(handled).toBe(true);
    expect(gateSpy).toHaveBeenCalledWith(expect.objectContaining({
      text: "嗯...啊...",
      modality: "voice",
    }));
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
    expect(screen.queryByText("嗯...啊...")).toBeNull();
    gateSpy.mockRestore();
  });

  it("prompts for clarification via admission fast-gate when voice utterance is ambiguous", async () => {
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValueOnce({
      disposition: "clarify",
      confidence: 0.9,
      reason: "你想了解函数的哪部分知识？",
      latencyMs: 80,
      source: "typesafe_jev",
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-gate-clarify"
        voiceEnabled
        onBack={vi.fn()}
      />,
    );

    let handled = false;
    await act(async () => {
      handled = Boolean(await conversationMock.options?.onAdmittedSpeech?.({
        sessionId: "learn-gate-clarify",
        turnId: "voice-clarify-turn",
        transcript: "函数",
        admissionId: "adm-clarify",
        mediaPaths: ["uploads/clarify.wav"],
        additionalMediaPaths: [],
      }));
    });

    expect(handled).toBe(true);
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
    expect(await screen.findByText("你想了解函数的哪部分知识？")).toBeTruthy();
    gateSpy.mockRestore();
  });

  it("intercepts keyboard filler input via admission fast-gate without creating a question", async () => {
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValueOnce({
      disposition: "ignore",
      confidence: 0.95,
      reason: "Filler text",
      latencyMs: 50,
      source: "typesafe_jev",
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-gate-text-ignore"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "呃呃呃" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    await waitFor(() => {
      expect(gateSpy).toHaveBeenCalledWith(expect.objectContaining({
        text: "呃呃呃",
        modality: "text",
      }));
    });
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
    expect(screen.queryByText("呃呃呃")).toBeNull();
    gateSpy.mockRestore();
  });

  it("shows error prompt when keyboard input needs clarification via admission fast-gate", async () => {
    const gateSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockResolvedValueOnce({
      disposition: "clarify",
      confidence: 0.88,
      reason: "输入内容不够明确，请补充你想学习的具体知识点。",
      latencyMs: 55,
      source: "typesafe_jev",
    });

    await renderLearning(
      <LearningWorkspace
        sessionId="learn-gate-text-clarify"
        voiceEnabled={false}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(tr("输入学习问题")), {
      target: { value: "讲一下那个" },
    });
    fireEvent.click(screen.getByRole("button", { name: tr("发送问题") }));

    expect(await screen.findByText("输入内容不够明确，请补充你想学习的具体知识点。")).toBeTruthy();
    expect(sessionFilesMock.invokeSkillAction).not.toHaveBeenCalled();
    gateSpy.mockRestore();
  });
});

// These Runtime/UI tests use small synchronous fixtures. IndexedDB durability
// and disk failures are covered separately in learning-document-store.test.ts
// and the real-browser persistence tests.
vi.mock("./learning-document-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./learning-document-store")>();
  const { LocalPlaybackStore } = await import("octos-lesson-language/web-runtime");
  return {
    ...actual,
    createIndexedPlaybackStore: async () => new LocalPlaybackStore(),
    hasStoredInk: (key: string) => localStorage.getItem(key) !== null,
  };
});
