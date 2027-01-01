import { DeviceHistoryQueue } from "./history/device-queue";
import { tr } from "@/i18n";
import { prepareClientServices } from "@/byok/services";
import { showcaseEntry } from "@/test/showcase-catalog";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { BrowserRouter, Outlet } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LearningWorkspaceProps } from "./learning-workspace";
import {
  createCoursePackLearningInstance,
  createProvisionalLearningSession,
  getLearningSession,
  listCoursePackLearningInstances,
  listLearningSessions,
  listWorksheetSessions,
  promoteLearningSession,
} from "./learning-session-store";
import { storeWakeAudio } from "./wake-audio-handoff";
import * as documentStore from "./learning-document-store";
import { LearningWhiteboard } from "./oll/oll-lesson-runtime";
import { mountInkRuntime } from "./oll/oll-ink-runtime";
import { LearningPage } from "./learning-page";
import { AppRoutes } from "../App";
import { AWARDS_EARNED_EVENT, awardsHeld } from "./academy/award-events";
import { AwardHost } from "./academy/award-host";

vi.mock("@/byok/services", () => ({ prepareClientServices: vi.fn(async () => {}) }));
vi.mock("@/byok/providers", () => ({ availableService: () => true }));
vi.mock("@/byok/events", () => ({ openCapabilitySettings: vi.fn() }));
const navigateMock = vi.hoisted(() => vi.fn());
const setTitleMock = vi.hoisted(() => vi.fn(async () => ({})));
const deleteSessionMock = vi.hoisted(() => vi.fn(async () => undefined));
const sessionApiMock = vi.hoisted(() => ({
  listSessions: vi.fn(async () => [] as unknown[]),
  getSessionFiles: vi.fn(async (sessionId: string) => [
    {
      filename: "turn-1.octos-lesson.json",
      path: `sessions/${sessionId}/turn-1.octos-lesson.json`,
      size_bytes: 1,
      modified_at: "2026-07-29T00:00:00Z",
    },
  ]),
}));
const learningWorkspaceMock = vi.hoisted(() => ({
  props: null as LearningWorkspaceProps | null,
}));
const nativeTtsConfigMock = vi.hoisted(() => ({
  available: false,
  fetch: vi.fn(),
  configure: vi.fn(),
}));
const coursePackLibraryMock = vi.hoisted(() => ({
  load: vi.fn(),
}));
vi.mock("octos-course-library/browser", () => ({
  loadCoursePackArchive: coursePackLibraryMock.load,
  coursePackFileBlob: vi.fn(),
}));
vi.mock("react-router-dom", async (original) => ({
  ...await original<typeof import("react-router-dom")>(),
  useNavigate: () => navigateMock,
}));
vi.mock("../auth/auth-guard", () => ({ AuthGuard: () => <Outlet /> }));
vi.mock("./setup-whiteboard", () => ({ LearningSetupGate: ({ children }: { children: ReactNode }) => children, SetupWhiteboard: () => null }));
vi.mock("./academy/award-ceremony", () => ({ default: () => <div data-testid="ceremony" /> }));

vi.mock("@/api/sessions", () => ({
  deleteSession: deleteSessionMock,
  getSessionFiles: sessionApiMock.getSessionFiles,
  listSessions: sessionApiMock.listSessions,
  setSessionTitle: setTitleMock,
}));

vi.mock("@/runtime/runtime-provider", () => ({
  ScopedRuntimeBridge: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/runtime/session-context", () => ({
  SessionContext: {
    Provider: ({ children }: { children: ReactNode }) => children,
  },
  useModeState: () => ({ queueMode: null, adaptiveMode: null }),
}));

vi.mock("@/components/ui-protocol-question-host", () => ({
  UiProtocolQuestionHost: () => null,
}));

vi.mock("@/home/voice/audio-playback", () => ({
  unlockAudio: vi.fn(),
}));

vi.mock("@/home/voice/private-asr-client", () => ({
  privateAsrEnabled: () => false,
  preloadPrivateAsrRuntime: vi.fn(async () => {}),
}));

vi.mock("@/home/voice/use-voice-capture", () => ({
  preloadVoiceCaptureRuntime: vi.fn(async () => {}),
}));

vi.mock("@/api/voice", () => ({
  fetchNativeTtsConfig: nativeTtsConfigMock.fetch,
}));

vi.mock("@/home/voice/native-tts", () => ({
  nativeTtsBridgeAvailable: () => nativeTtsConfigMock.available,
  configureNativeTts: nativeTtsConfigMock.configure,
}));

vi.mock("./oll/oll-ink-runtime", () => ({ mountInkRuntime: vi.fn() }));
vi.mock("./learning-workspace", () => ({
  LearningWorkspace: (props: LearningWorkspaceProps) => {
    learningWorkspaceMock.props = props;
    return <div data-testid="learning-workspace" />;
  },
}));

describe("LearningPage", () => {
  beforeEach(() => {
    cleanup();
    window.history.replaceState({}, "", "/learn");
    Object.defineProperty(window, "isSecureContext", {
      configurable: true,
      value: true,
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [] })),
      },
    });
    localStorage.clear();
    localStorage.setItem("octos_learning_auto_camera", "true");
    navigateMock.mockReset();
    setTitleMock.mockClear();
    deleteSessionMock.mockClear();
    sessionApiMock.listSessions.mockReset();
    sessionApiMock.listSessions.mockResolvedValue([]);
    sessionApiMock.getSessionFiles.mockReset();
    sessionApiMock.getSessionFiles.mockImplementation(async (sessionId) => [
      {
        filename: "turn-1.octos-lesson.json",
        path: `sessions/${sessionId}/turn-1.octos-lesson.json`,
        size_bytes: 1,
        modified_at: "2026-07-29T00:00:00Z",
      },
    ]);
    learningWorkspaceMock.props = null;
    nativeTtsConfigMock.available = false;
    nativeTtsConfigMock.fetch.mockReset();
    nativeTtsConfigMock.fetch.mockResolvedValue({ version: 1, enabled: false });
    nativeTtsConfigMock.configure.mockReset();
    coursePackLibraryMock.load.mockReset();
  });

  it("holds medals from one worksheet until the board of the next has taken over, however long finding the boards takes", async () => {
    window.history.replaceState({}, "", "/board?new-board=1");
    const first = render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.onStartWorksheet).toBeTypeOf("function"));
    expect(awardsHeld()).toBe(false);
    // Nothing comes up while the first board is still being saved, and it stays there when that fails.
    learningWorkspaceMock.props!.onInkSaveHandlerChange!(async () => { throw new Error("not saved"); });
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    learningWorkspaceMock.props!.onStartWorksheet!({ mode: "tower", tower_floor: 1 });
    expect(awardsHeld()).toBe(true);
    await waitFor(() => expect(alert).toHaveBeenCalledOnce());
    expect([awardsHeld(), navigateMock.mock.calls.length]).toEqual([false, 0]);
    learningWorkspaceMock.props!.onInkSaveHandlerChange!(null);

    let found!: (sessions: unknown[]) => void;
    sessionApiMock.listSessions.mockReturnValue(new Promise((resolve) => { found = resolve; }));
    learningWorkspaceMock.props!.onStartWorksheet!({ mode: "tower", tower_floor: 1 });
    await waitFor(() => expect(navigateMock).toHaveBeenCalledOnce());
    window.history.replaceState({}, "", navigateMock.mock.calls[0]![0]);
    first.unmount();
    learningWorkspaceMock.props = null;
    render(<BrowserRouter><AppRoutes /></BrowserRouter>);
    await waitFor(() => expect(sessionApiMock.listSessions).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("learning-workspace")).toBeTruthy();
    expect(awardsHeld()).toBe(false);
    await act(async () => found([]));
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    // This workspace has no further hold of its own.
    expect(awardsHeld()).toBe(false);

    // Going home is no way to another board.
    learningWorkspaceMock.props!.onBack!();
    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(2));
    expect(awardsHeld()).toBe(false);
    alert.mockRestore();
  });

  it("a late save from a closed board cannot release the next board's pending save", async () => {
    const save = async () => {
      window.history.replaceState({}, "", "/board?new-board=1");
      const page = render(<LearningPage />);
      await screen.findByTestId("learning-workspace");
      let finish!: () => void;
      learningWorkspaceMock.props!.onInkSaveHandlerChange!(() => new Promise<void>(resolve => { finish = resolve; }));
      learningWorkspaceMock.props!.onStartWorksheet!({ mode: "tower", tower_floor: 1 });
      expect(awardsHeld()).toBe(true);
      return { page, finish };
    };
    const first = await save();
    first.page.unmount();
    const second = await save();
    await act(async () => first.finish());
    expect(navigateMock).not.toHaveBeenCalled();
    expect(awardsHeld()).toBe(true);
    second.page.unmount();
    expect(awardsHeld()).toBe(false);
    await act(async () => second.finish());
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("keeps awards queued through Back and Forward discovery even when an abandoned save fails", async () => {
    window.history.replaceState({ key: "first", idx: 0 }, "", "/board?session=learn-100-first");
    window.history.pushState({ key: "second", idx: 1 }, "", "/board?session=learn-200-second");
    render(<BrowserRouter><AppRoutes /><AwardHost /></BrowserRouter>);
    await screen.findByTestId("learning-workspace");
    expect(awardsHeld()).toBe(false);
    let fail!: () => void;
    learningWorkspaceMock.props!.onInkSaveHandlerChange!(() => new Promise((_, reject) => { fail = () => reject(new Error("cancelled")); }));
    learningWorkspaceMock.props!.onStartWorksheet!({ mode: "tower", tower_floor: 1 });
    expect(awardsHeld()).toBe(true);

    let back!: (sessions: unknown[]) => void, forward!: (sessions: unknown[]) => void;
    sessionApiMock.listSessions
      .mockReturnValueOnce(new Promise(resolve => { back = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { forward = resolve; }));
    window.history.back();
    await waitFor(() => expect(sessionApiMock.listSessions).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("learning-workspace")).toBeNull();
    await act(async () => {
      fail();
      window.dispatchEvent(new CustomEvent(AWARDS_EARNED_EVENT, { detail: [{ achievement_id: "worksheet-first" }] }));
    });
    expect(awardsHeld()).toBe(true);
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("ceremony")).toBeNull();

    window.history.forward();
    await waitFor(() => expect(sessionApiMock.listSessions).toHaveBeenCalledTimes(3));
    await act(async () => back([]));
    expect(awardsHeld()).toBe(true);
    expect(screen.queryByTestId("ceremony")).toBeNull();
    await act(async () => forward([]));
    await screen.findByTestId("learning-workspace");
    expect(awardsHeld()).toBe(false);
    expect(await screen.findByTestId("ceremony")).toBeTruthy();
  });

  it("opens the opt-in OLL fixture without Skill or device gates", async () => {
    window.history.replaceState(
      {},
      "",
      "/learn?oll-fixture=geometry-v2",
    );
    localStorage.clear();

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props?.ollFixture).toBe("geometry-v2");
    expect(learningWorkspaceMock.props?.voiceEnabled).toBe(false);
    expect(
      screen.queryByRole("heading", { name: /learning-coach/ }),
    ).toBeNull();
  });

  it("opens the unit-circle shared-variable fixture without Skill or device gates", async () => {
    window.history.replaceState(
      {},
      "",
      "/learn?oll-fixture=unit-circle-sine",
    );
    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props?.ollFixture).toBe("unit-circle-sine");
    expect(learningWorkspaceMock.props?.voiceEnabled).toBe(false);
  });

  it("keeps repeated anonymous learn links transient, even with a requested instance", async () => {
    coursePackLibraryMock.load.mockResolvedValue({
      manifest: { packId: "contract-smoke", version: "0.0.2" }, archiveSha256: "a".repeat(64),
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new ArrayBuffer(8)));
    for (let i = 0; i < 2; i++) {
      window.history.replaceState({}, "", "/board?course-pack=contract-smoke&course-mode=learn&course-instance=learn-stale");
      learningWorkspaceMock.props = null;
      const page = render(<LearningPage />);
      await waitFor(() => expect(learningWorkspaceMock.props?.courseAccessMode).toBe("preview"));
      expect(learningWorkspaceMock.props?.onStartCourseInteraction).toBeUndefined();
      expect(listCoursePackLearningInstances({ packId: "contract-smoke", version: "0.0.2" })).toEqual([]);
      page.unmount();
    }
  });

  it.each(["web", "android"])("opens hosted guest playback on %s without starting a private board or services", async platform => {
    document.documentElement.dataset.runtimePlatform = platform;
    const release = showcaseEntry("hosted-math", "1.0.0");
    release.capabilities.liveAi = "none";
    const source = { manifest: release, archiveSha256: release.archiveSha256 };
    const request = vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
      if (url === "/api/learn/course-packs") return Response.json({ schemaVersion: 1, generatedAt: "test", packs: [release] });
      if (url === release.archiveUrl) return new Response(new ArrayBuffer(release.archiveBytes));
      return new Response(null, { status: 404 });
    });
    coursePackLibraryMock.load.mockResolvedValue(source);
    vi.mocked(prepareClientServices).mockClear();
    window.history.replaceState({}, "", "/board?course-pack=hosted-math&course-version=1.0.0&course-mode=learn&course-instance=learn-stale&new-board=1&draft=private&session=learn-old&quiz=tower");
    try {
      render(<LearningPage />);
      await waitFor(() => expect(learningWorkspaceMock.props?.coursePack?.pack).toEqual(source));
      expect(learningWorkspaceMock.props).toMatchObject({ courseAccessMode: "preview", playbackMode: "live", voiceEnabled: false });
      expect(learningWorkspaceMock.props?.onStartCourseInteraction).toBeUndefined();
      expect(learningWorkspaceMock.props?.onWhiteboardActivity).toBeUndefined();
      expect(learningWorkspaceMock.props?.onStartWorksheet).toBeUndefined();
      expect(learningWorkspaceMock.props?.worksheetRequest).toBeUndefined();
      expect(learningWorkspaceMock.props?.initialDraft).toBeUndefined();
      expect(prepareClientServices).not.toHaveBeenCalled();
      expect(sessionApiMock.listSessions).not.toHaveBeenCalled();
      expect(sessionApiMock.getSessionFiles).not.toHaveBeenCalled();
      expect(localStorage.getItem("octos_learning_sessions_v2:anonymous")).toBeNull();
      expect(screen.getByTestId("learning-workspace").closest("[data-guest-course]")).toBeTruthy();
    } finally {
      delete document.documentElement.dataset.runtimePlatform;
      request.mockRestore();
    }
  });

  it("opens a verified local CoursePack without server sync or TTS configuration", async () => {
    window.history.replaceState({}, "", "/learn?course-pack=contract-smoke");
    const source = {
      manifest: {
        packId: "contract-smoke",
        version: "0.0.2",
      },
      archiveSha256: "a".repeat(64),
    };
    coursePackLibraryMock.load.mockResolvedValue(source);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new ArrayBuffer(8), { status: 200 }),
    );
    nativeTtsConfigMock.available = true;

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props?.coursePack).toEqual({
      id: "contract-smoke",
      pack: source,
      courseRegion: undefined,
    }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/contract-smoke-0.0.2.ocpack",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(sessionApiMock.listSessions).not.toHaveBeenCalled();
    expect(nativeTtsConfigMock.fetch).not.toHaveBeenCalled();
    expect(learningWorkspaceMock.props?.courseAccessMode).toBe("preview");
    expect(learningWorkspaceMock.props?.voiceEnabled).toBe(false);
    expect(learningWorkspaceMock.props?.onStartCourseInteraction).toBeUndefined();
    expect(screen.getByRole("button", { name: tr("返回首页") })).toBeTruthy();
  });

  it("creates an isolated instance only when a preview starts interactive learning", async () => {
    localStorage.setItem("octos_session_token", "session");
    window.history.replaceState(
      {},
      "",
      "/learn?course-pack=contract-smoke&course-mode=preview&course-title=%E6%95%B0%E5%AD%A6%E8%AF%BE",
    );
    const source = {
      manifest: { packId: "contract-smoke", version: "0.0.2" },
      archiveSha256: "a".repeat(64),
    };
    coursePackLibraryMock.load.mockResolvedValue(source);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new ArrayBuffer(8), { status: 200 }),
    );
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.courseAccessMode).toBe("preview"));

    act(() => learningWorkspaceMock.props?.onStartCourseInteraction?.());

    await waitFor(() => expect(learningWorkspaceMock.props?.courseAccessMode).toBe("instance"));
    const instance = getLearningSession(learningWorkspaceMock.props!.sessionId);
    expect(instance?.title).toBe("数学课");
    expect(instance?.source).toEqual({
      kind: "course-pack",
      mode: "instance",
      packId: "contract-smoke",
      version: "0.0.2",
      archiveSha256: "a".repeat(64),
    });
    expect(window.location.search).toContain("course-mode=learn");
    expect(window.location.search).toContain(`course-instance=${instance?.id}`);
  });

  it("continues the explicitly selected CoursePack instance", async () => {
    localStorage.setItem("octos_session_token", "session");
    const digest = "a".repeat(64);
    const instance = createCoursePackLearningInstance({
      packId: "contract-smoke",
      version: "0.0.2",
      archiveSha256: digest,
    }, "数学课", 100);
    window.history.replaceState(
      {},
      "",
      `/learn?course-pack=contract-smoke&course-mode=learn&course-instance=${instance.id}`,
    );
    coursePackLibraryMock.load.mockResolvedValue({
      manifest: { packId: "contract-smoke", version: "0.0.2" },
      archiveSha256: digest,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new ArrayBuffer(8), { status: 200 }),
    );

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props?.sessionId).toBe(instance.id));
    expect(learningWorkspaceMock.props?.courseAccessMode).toBe("instance");
    expect(learningWorkspaceMock.props?.onStartCourseInteraction).toBeUndefined();
  });

  it("makes the CoursePack instance with newly saved ink the latest resumable instance", async () => {
    localStorage.setItem("octos_session_token", "session");
    const digest = "a".repeat(64);
    const source = {
      packId: "contract-smoke",
      version: "0.0.2",
      archiveSha256: digest,
    };
    const edited = createCoursePackLearningInstance(source, "数学课", 100);
    createCoursePackLearningInstance(source, "另一个实例", 200);
    window.history.replaceState(
      {},
      "",
      `/learn?course-pack=contract-smoke&course-mode=learn&course-instance=${edited.id}`,
    );
    coursePackLibraryMock.load.mockResolvedValue({
      manifest: { packId: "contract-smoke", version: "0.0.2" },
      archiveSha256: digest,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new ArrayBuffer(8), { status: 200 }),
    );

    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.sessionId).toBe(edited.id));
    act(() => learningWorkspaceMock.props?.onWhiteboardActivity?.());

    expect(listCoursePackLearningInstances(source)[0]?.id).toBe(edited.id);
  });

  it.each([true, false])("opens immediately and protects the live board during discovery (remote match %s)", async (match) => {
    let finish!: (sessions: unknown[]) => void;
    sessionApiMock.listSessions.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    window.history.replaceState({}, "", "/board?new-board=1");
    render(<LearningPage />);
    expect(screen.getByTestId("learning-workspace")).toBeTruthy();
    const id = learningWorkspaceMock.props!.sessionId!;
    if (!match) act(() => learningWorkspaceMock.props?.onWhiteboardActivity?.());
    const before = getLearningSession(id);
    await act(async () => finish([{ id: "learn-300-history", title: "History" }, ...(match ? [{ id, title: "Stale" }] : [])]));
    expect(getLearningSession("learn-300-history")).toBeTruthy();
    expect(learningWorkspaceMock.props!.sessionId).toBe(id);
    expect(getLearningSession(id)).toEqual(before);
  });

  it("opens the entry board when restoring the current session exceeds storage quota", async () => {
    const stale = createProvisionalLearningSession(100);
    promoteLearningSession(stale.id, "Previous lesson");
    let finish!: () => void;
    sessionApiMock.listSessions.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve([]); }));
    render(<LearningPage />);
    expect(screen.queryByTestId("learning-workspace")).toBeNull();
    const write = Storage.prototype.setItem;
    const quota = vi.fn(() => { throw new DOMException("Storage full", "QuotaExceededError"); });
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith("octos_learning_current_session_v2:")) quota();
      write.call(this, key, value);
    });
    try {
      await act(async () => finish());
      expect(quota).toHaveBeenCalledOnce();
      await screen.findByTestId("learning-workspace");
      expect(learningWorkspaceMock.props?.sessionId).toBe(stale.id);
      expect(sessionApiMock.listSessions).toHaveBeenCalledOnce();
    } finally { spy.mockRestore(); }
  });

  it("never reconciles an unresolved login into the last of two queued profile changes", async () => {
    localStorage.setItem("octos_session_token", "session");
    const remote = "learn-100-remote";
    sessionApiMock.listSessions.mockResolvedValue([{ id: remote, title: "Earlier lesson" }]);
    render(<LearningPage />);
    localStorage.setItem("selected_profile", "profile-a");
    localStorage.setItem("selected_profile", "profile-b");
    const local = createProvisionalLearningSession(200);
    const before = promoteLearningSession(local.id, "Saved here");
    await act(async () => {
      // Both events read the final value from storage.
      for (const newValue of ["profile-a", "profile-b"]) {
        window.dispatchEvent(new StorageEvent("storage", { key: "selected_profile", newValue }));
      }
    });
    await screen.findByTestId("learning-workspace");
    expect(sessionApiMock.listSessions).not.toHaveBeenCalled();
    expect(getLearningSession(remote)).toBeNull();
    expect(getLearningSession(local.id)).toEqual(before);
    expect(sessionApiMock.getSessionFiles).not.toHaveBeenCalled();
  });

  it("does not adopt, prune or retry after the profile changes during file discovery under the same login", async () => {
    localStorage.setItem("octos_session_token", "session");
    localStorage.setItem("selected_profile", "profile-a");
    window.history.replaceState({}, "", "/board?new-board=1");
    const deleted = vi.spyOn(DeviceHistoryQueue.prototype, "deletedSessionIds").mockResolvedValue([]);
    vi.useFakeTimers();
    try {
      sessionApiMock.listSessions.mockResolvedValue([{ id: "learn-100-remote", title: "History" }]);
      const files = await sessionApiMock.getSessionFiles("learn-100-remote");
      sessionApiMock.getSessionFiles.mockClear();
      let release!: () => void;
      sessionApiMock.getSessionFiles.mockReturnValueOnce(new Promise((resolve) => { release = () => resolve(files); }));
      await act(async () => { render(<LearningPage />); });
      expect(sessionApiMock.getSessionFiles).toHaveBeenCalledOnce();
      localStorage.setItem("selected_profile", "profile-b");
      const local = createProvisionalLearningSession(200);
      const before = promoteLearningSession(local.id, "Saved here");
      await act(async () => { release(); await vi.advanceTimersByTimeAsync(2000); });
      expect(getLearningSession("learn-100-remote")).toBeNull();
      expect(getLearningSession(local.id)).toEqual(before);
      expect(deleted.mock.calls).toEqual([["profile-a"]]);
      expect(sessionApiMock.listSessions).toHaveBeenCalledOnce();
    } finally {
      deleted.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps the resolved owner across the retry delay", async () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState({}, "", "/board?new-board=1");
      localStorage.setItem("octos_session_token", "session");
      localStorage.setItem("selected_profile", "profile-a");
      sessionApiMock.listSessions.mockRejectedValueOnce(new Error("offline"));
      await act(async () => { render(<LearningPage />); });
      localStorage.setItem("selected_profile", "profile-b");
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(sessionApiMock.listSessions).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it("drains a failed batch before retrying the six file requests", async () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState({}, "", "/board?new-board=1");
      sessionApiMock.listSessions.mockResolvedValue(Array.from({ length: 6 }, (_, i) => ({ id: `learn-${i}` })));
      let release!: () => void;
      const slow = new Promise<void>((resolve) => { release = resolve; });
      let active = 0, peak = 0, requests = 0;
      sessionApiMock.getSessionFiles.mockImplementation(async () => {
        peak = Math.max(peak, ++active);
        try {
          if (++requests === 1) throw new Error("offline");
          if (requests <= 6) await slow;
          return [];
        } finally { active--; }
      });
      await act(async () => { render(<LearningPage />); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(requests).toBe(6);
      await act(async () => { release(); await vi.advanceTimersByTimeAsync(500); });
      expect(requests).toBe(12);
      expect(peak).toBeLessThanOrEqual(6);
    } finally { vi.useRealTimers(); }
  });

  it("keeps the provisional board intact while the drawer discovers other lessons", async () => {
    window.history.replaceState({}, "", "/board?new-board=1");
    await act(async () => { render(<LearningPage />); });
    const id = learningWorkspaceMock.props!.sessionId!;
    const before = getLearningSession(id);
    expect(before?.status).toBe("provisional");
    sessionApiMock.listSessions.mockResolvedValue([{ id, title: "Stale" }, { id: "learn-300-other", title: "Other lesson" }]);
    fireEvent.click(screen.getByRole("button", { name: tr("打开学习记录") }));
    expect(await screen.findByText("Other lesson")).toBeTruthy();
    expect(getLearningSession(id)).toEqual(before);
  });

  it("creates a genuinely new blank board once and resumes it on refresh", async () => {
    const previous = createProvisionalLearningSession(100);
    promoteLearningSession(previous.id, "旧白板", 200);
    window.history.replaceState({}, "", "/board?new-board=1");

    const first = render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const newSessionId = learningWorkspaceMock.props!.sessionId;
    expect(newSessionId).not.toBe(previous.id);
    expect(window.location.search).not.toContain("new-board");
    first.unmount();
    learningWorkspaceMock.props = null;

    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props!.sessionId).toBe(newSessionId);
  });

  it("passes a suggested question to a new board's input once, without keeping it in the address", async () => {
    const draft = "坐标是什么？" + "a".repeat(1184);
    window.history.replaceState({}, "", `/board?new-board=1&draft=${encodeURIComponent(draft)}`);
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props!.initialDraft).toBe(draft);
    expect(window.location.search).not.toContain("draft");
  });

  it("uses a home action as the standalone navigation", async () => {
    window.history.replaceState({}, "", "/learn?oll-fixture=geometry-v2");

    render(<LearningPage />);

    fireEvent.click(
      await screen.findByRole("button", { name: tr("返回首页") }),
    );
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/"));
  });

  it.each(["throw", "reject", "cancel"])("releases Home and the award hold after navigation %s", async outcome => {
    window.history.replaceState({}, "", "/board?new-board=1");
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    if (outcome === "throw") navigateMock.mockImplementationOnce(() => { throw new Error("navigation failed"); });
    if (outcome === "reject") navigateMock.mockRejectedValueOnce(new Error("navigation failed"));
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.onStartWorksheet).toBeTypeOf("function"));
    const home = screen.getByRole<HTMLButtonElement>("button", { name: tr("返回首页") });
    await act(async () => learningWorkspaceMock.props!.onStartWorksheet!({ mode: "tower", tower_floor: 1 }));
    expect(navigateMock).toHaveBeenCalledOnce();
    expect(awardsHeld()).toBe(false);
    expect(home.disabled).toBe(false);
    expect(alert).toHaveBeenCalledTimes(outcome === "cancel" ? 0 : 1);
    fireEvent.click(home);
    await waitFor(() => expect(navigateMock).toHaveBeenLastCalledWith("/"));
    alert.mockRestore();
  });

  it("flushes the current ink document before returning home", async () => {
    window.history.replaceState({}, "", "/learn?oll-fixture=geometry-v2");
    let finishSave: (() => void) | undefined;
    const save = vi.fn(() => new Promise<void>((resolve) => {
      finishSave = resolve;
    }));

    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    act(() => learningWorkspaceMock.props?.onInkSaveHandlerChange?.(save));
    const home = screen.getByRole<HTMLButtonElement>("button", { name: tr("返回首页") });
    fireEvent.click(home);
    expect(home.disabled).toBe(true);
    expect(home.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(home);
    expect(save).toHaveBeenCalledOnce();
    expect(navigateMock).not.toHaveBeenCalledWith("/");
    act(() => finishSave?.());
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/"));
  });

  it("waits for editor destruction that starts during the document flush before navigating", async () => {
    let finishFlush!: () => void, finishDestroy!: () => void;
    const flushing = new Promise<void>(resolve => { finishFlush = resolve; });
    const closing = new Promise<void>(resolve => { finishDestroy = resolve; });
    const flush = vi.spyOn(documentStore, "flushLearningDocumentWrites").mockReturnValueOnce(flushing);
    const destroy = vi.fn(() => closing);
    vi.mocked(mountInkRuntime).mockReturnValueOnce({
      ready: Promise.resolve(), state: { saved: true }, selectionDrag: undefined,
      activePointers: new Map(), nativeInkPointers: new Map(), nativeDomPointers: new Map(),
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), destroy,
    } as unknown as ReturnType<typeof mountInkRuntime>);
    try {
      render(<LearningPage />);
      await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
      const { closingInk, onInkSaveHandlerChange } = learningWorkspaceMock.props!;
      const editor = render(<LearningWhiteboard inkSessionId="closing" closingInk={closingInk} onInkSaveHandlerChange={onInkSaveHandlerChange} />);
      fireEvent.click(screen.getByRole("button", { name: tr("返回首页") }));
      await waitFor(() => expect(flush).toHaveBeenCalledOnce());
      editor.unmount();
      expect(destroy).toHaveBeenCalledOnce();
      await act(async () => finishFlush());
      expect(navigateMock).not.toHaveBeenCalled();
      await act(async () => finishDestroy());
      expect(flush).toHaveBeenCalledTimes(2);
      expect(navigateMock).toHaveBeenCalledWith("/");
    } finally { flush.mockRestore(); }
  });

  it.each(["preview", "learn"])("saves ink and returns a %s course to its source collection", async (mode) => {
    localStorage.setItem("octos_session_token", "session");
    window.history.replaceState({}, "", `/board?course-pack=contract-smoke&course-mode=${mode}&collection=linear-functions`);
    coursePackLibraryMock.load.mockResolvedValue({
      manifest: { packId: "contract-smoke", version: "0.0.2" },
      archiveSha256: "a".repeat(64),
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new ArrayBuffer(8), { status: 200 }),
    );
    let finishSave: (() => void) | undefined;
    const save = vi.fn(() => new Promise<void>((resolve) => { finishSave = resolve; }));

    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.coursePack).toBeTruthy());
    act(() => learningWorkspaceMock.props?.onInkSaveHandlerChange?.(save));
    const back = screen.getByRole("button", { name: tr("返回"), exact: true });
    expect(back.getAttribute("title")).toBe(tr("返回课程集"));
    expect(back.querySelector(".lucide-arrow-left")).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("返回首页") })).toBeNull();
    fireEvent.click(back);
    expect(save).toHaveBeenCalledOnce();
    expect(navigateMock).not.toHaveBeenCalled();
    act(() => finishSave?.());
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/?collection=linear-functions"));
  });

  it("offers history instead of settings and saves ink before switching sessions", async () => {
    const previous = createProvisionalLearningSession(100);
    promoteLearningSession(previous.id, "之前的数学课", 101);
    window.history.replaceState({}, "", "/board?new-board=1&oll-fixture=geometry-v2");
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const save = vi.fn(async () => {});
    act(() => learningWorkspaceMock.props?.onInkSaveHandlerChange?.(save));
    expect(screen.queryByRole("button", { name: "打开设置" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("打开学习记录") }));
    expect(screen.getByRole("dialog", { name: tr("学习记录") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /之前的数学课/u }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(`/board?session=${previous.id}`));
    expect(save).toHaveBeenCalledOnce();
  });

  it("saves ink before leaving the board for the records page", async () => {
    window.history.replaceState({}, "", "/board?new-board=1&oll-fixture=geometry-v2");
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const save = vi.fn(async () => {});
    act(() => learningWorkspaceMock.props?.onInkSaveHandlerChange?.(save));
    fireEvent.click(screen.getByRole("button", { name: tr("打开学习记录") }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("每次学习的经过与删除").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/records?tab=facts"));
    expect(save).toHaveBeenCalledOnce();
  });

  it("treats learning-coach as a built-in product capability", async () => {
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(screen.queryByText(/安装 learning-coach/)).toBeNull();
  });

  it("hands wake audio to a hidden provisional learning session", async () => {
    const wake = new Blob(["wake"], { type: "audio/wav" });
    storeWakeAudio(wake);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props?.sessionId).toMatch(/^learn-/);
    expect(learningWorkspaceMock.props?.initialAudio).toBe(wake);
    expect(
      learningWorkspaceMock.props?.conversationOptions?.autoStartCamera,
    ).toBe(false);
    expect(
      learningWorkspaceMock.props?.conversationOptions?.playReplyAudio,
    ).toBe(false);
    expect(listLearningSessions()).toEqual([]);
    expect(
      learningWorkspaceMock.props?.conversationOptions?.buildTurnText?.({
        sessionId: learningWorkspaceMock.props.sessionId,
        turnId: "turn-1",
        mediaPaths: ["uploads/wake.wav"],
      }),
    ).toContain("entry: wake-word");
  });

  it("enters the whiteboard directly in text-only mode on every launch", async () => {
    localStorage.setItem("octos_learning_auto_camera", "true");
    localStorage.setItem("octos_learning_input_mode", "voice");

    render(<LearningPage />);

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.voiceEnabled).toBe(false),
    );
    expect(
      learningWorkspaceMock.props?.conversationOptions?.autoStartCamera,
    ).toBe(false);
    expect(localStorage.getItem("octos_learning_input_mode")).toBe("text");
    expect(localStorage.getItem("octos_learning_auto_camera")).toBe("false");
    expect(screen.queryByText("启用小章鱼学习助手")).toBeNull();

    const sessionId = learningWorkspaceMock.props?.sessionId as string;
    await act(async () => {
      learningWorkspaceMock.props?.onLearnerInput?.(
        "请在白板上讲解一个新的二次函数问题",
      );
    });
    expect(getLearningSession(sessionId)?.status).toBe("active");
    fireEvent.click(
      screen.getByRole("button", { name: tr("返回首页") }),
    );
    await waitFor(() => {
      expect(getLearningSession(sessionId)?.status).toBe("paused");
      expect(navigateMock).toHaveBeenCalledWith("/");
    });
  });

  it("clears legacy Android credentials without acquiring a platform key", async () => {
    const config = {
      version: 1,
      enabled: true,
      app_id: "server-app",
      access_token: "server-token",
      cluster: "volcano_tts",
      voice_type: "zh_female_xiaohe_uranus_bigtts",
    } as const;
    nativeTtsConfigMock.available = true;
    nativeTtsConfigMock.fetch.mockResolvedValue(config);

    render(<LearningPage />);

    await waitFor(() => {
      expect(nativeTtsConfigMock.configure).toHaveBeenCalledWith({ version: 1, enabled: false });
    });
  });

  it("can enable voice without also enabling the camera in a text-only lesson", async () => {
    localStorage.setItem("octos_learning_auto_camera", "false");
    localStorage.setItem("octos_learning_input_mode", "text");
    const stopTrack = vi.fn();
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: stopTrack }],
    }));
    const originalMediaDevices = Object.getOwnPropertyDescriptor(
      navigator,
      "mediaDevices",
    );
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });

    try {
      render(<LearningPage />);
      await waitFor(() =>
        expect(learningWorkspaceMock.props?.voiceEnabled).toBe(false),
      );
      await act(async () => {
        await learningWorkspaceMock.props?.onUseVoiceMode?.();
      });

      await waitFor(() =>
        expect(learningWorkspaceMock.props?.voiceEnabled).toBe(true),
      );
      expect(getUserMedia).toHaveBeenCalledWith({
        audio: expect.objectContaining({
          channelCount: 1,
          autoGainControl: true,
          noiseSuppression: true,
        }),
      });
      expect(stopTrack).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem("octos_learning_input_mode")).toBe("voice");
      expect(localStorage.getItem("octos_learning_auto_camera")).toBe("false");
    } finally {
      if (originalMediaDevices) {
        Object.defineProperty(
          navigator,
          "mediaDevices",
          originalMediaDevices,
        );
      } else {
        Reflect.deleteProperty(navigator, "mediaDevices");
      }
    }
  });

  it("does not time out or delete an idle provisional whiteboard", async () => {
    vi.useFakeTimers();
    try {
      render(<LearningPage />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      const provisional = listLearningSessions({
        includeProvisional: true,
      })[0];
      expect(provisional?.status).toBe("provisional");

      act(() => {
        vi.advanceTimersByTime(30 * 60 * 1000);
      });

      expect(navigateMock).not.toHaveBeenCalled();
      expect(deleteSessionMock).not.toHaveBeenCalledWith(provisional.id);
      expect(getLearningSession(provisional.id)?.status).toBe("provisional");
    } finally {
      vi.useRealTimers();
    }
  });

  it("carries the existing board summary into a follow-up turn", async () => {
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());

    act(() => {
      learningWorkspaceMock.props?.onBoardContextChange?.({
        lastAppliedAction: "turn-1-formula-2",
        boardSummary: "y=x^2+6x+5；y=(x+3)^2-4；顶点(-3,-4)",
      });
    });

    const context =
      learningWorkspaceMock.props?.conversationOptions?.buildTurnText?.({
        sessionId: learningWorkspaceMock.props.sessionId,
        turnId: "turn-2",
        mediaPaths: [],
      }) ?? "";
    expect(context).toContain("last_applied_action: turn-1-formula-2");
    expect(context).toContain(
      "board_summary: y=x^2+6x+5；y=(x+3)^2-4；顶点(-3,-4)",
    );
    expect(context).not.toContain("pending_goal");
  });

  it("promotes and titles the session after substantive ASR", async () => {
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const sessionId = learningWorkspaceMock.props?.sessionId as string;

    await act(async () => {
      learningWorkspaceMock.props?.onTurnsChange?.([
        {
          id: "turn-1",
          userText: "这道二次函数题我不会",
          assistantText: "",
          awaitingTranscript: false,
        },
      ]);
    });

    expect(listLearningSessions()).toEqual([
      expect.objectContaining({
        id: sessionId,
        status: "active",
        title: "这道二次函数题我不会",
      }),
    ]);
    expect(setTitleMock).toHaveBeenCalledWith(
      sessionId,
      "这道二次函数题我不会",
    );
  });

  it("rebuilds and resumes a server learning session when the local index is lost", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      {
        id: "learn-900-server",
        message_count: 4,
        title: "几何证明",
      },
    ]);
    render(<LearningPage />);

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.sessionId).toBe("learn-900-server"),
    );
    expect(listLearningSessions()).toEqual([
      expect.objectContaining({
        id: "learn-900-server",
        status: "active",
        title: "几何证明",
      }),
    ]);
  });

  it("opens a board without waiting for, or asking about, the account's worksheets", async () => {
    const fetcher = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetcher);
    localStorage.setItem("octos_session_token", "token");
    window.history.replaceState({}, "", "/learn?new-board=1");
    render(<LearningPage />);
    await waitFor(() => expect(screen.getByTestId("learning-workspace")).toBeTruthy(), { timeout: 900 });
    expect(fetcher.mock.calls.filter((call: unknown[]) => String(call[0]).includes("/worksheets"))).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("keeps and opens a board known only for the worksheet another device started on it", async () => {
    listWorksheetSessions([{ id: "learn-300-sheet", status: "paused", title: "小练习", createdAt: 300, updatedAt: 300 }], true);
    sessionApiMock.listSessions.mockResolvedValue([{ id: "learn-900-server", message_count: 4, title: "几何证明" }]);
    window.history.replaceState({}, "", "/learn?session=learn-300-sheet");
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props?.sessionId).toBe("learn-300-sheet"));
    expect(listLearningSessions().map(({ id }) => id).sort()).toEqual(["learn-300-sheet", "learn-900-server"]);
  });

  it("returns to the launcher after adopting a server-backed OLL session", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      { id: "learn-200-geometry", message_count: 4, title: "几何课程" },
      { id: "learn-100-algebra", message_count: 4, title: "代数课程" },
    ]);
    render(<LearningPage />);

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.sessionId).toBe(
        "learn-200-geometry",
      ),
    );
    expect(learningWorkspaceMock.props?.playbackMode).toBe("review");
    fireEvent.click(
      screen.getByRole("button", { name: tr("返回首页") }),
    );
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/"));
  });

  it("leaves review mode as soon as a voice turn starts", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      { id: "learn-200-geometry", message_count: 4, title: "几何课程" },
    ]);
    render(<LearningPage />);

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.sessionId).toBe(
        "learn-200-geometry",
      ),
    );
    expect(learningWorkspaceMock.props?.playbackMode).toBe("review");

    act(() => {
      learningWorkspaceMock.props?.conversationOptions?.onTurnStart?.(
        "turn-before-asr",
      );
    });

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.playbackMode).toBe("live"),
    );
  });

  it("does not expose a transcript-only learning session without an OLL lesson", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      { id: "learn-903-no-lesson", message_count: 2, title: "失败课程" },
    ]);
    sessionApiMock.getSessionFiles.mockResolvedValue([]);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props?.sessionId).not.toBe(
      "learn-903-no-lesson",
    );
    expect(getLearningSession("learn-903-no-lesson")).toBeNull();
  });

  it("restores a whiteboard session that contains a selection enhancement", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      { id: "learn-903-selection", message_count: 1, title: "生成函数图像" },
    ]);
    sessionApiMock.getSessionFiles.mockResolvedValue([{
      filename: "turn-1.octos-selection-enhancement.json",
      path: "study/oll/turn-1.octos-selection-enhancement.json",
      size_bytes: 1,
      modified_at: "2026-08-17T00:00:00Z",
    }]);

    render(<LearningPage />);

    await waitFor(() =>
      expect(learningWorkspaceMock.props?.sessionId).toBe(
        "learn-903-selection",
      ),
    );
    expect(getLearningSession("learn-903-selection")).toEqual(
      expect.objectContaining({ title: "生成函数图像" }),
    );
  });

  it("repairs a provisional local session from its durable server transcript", async () => {
    const { id: sessionId } = createProvisionalLearningSession(900);
    sessionApiMock.listSessions.mockResolvedValue([
      { id: sessionId, message_count: 2, title: "负数乘法" },
    ]);
    render(<LearningPage />);

    await waitFor(() =>
      expect(getLearningSession(sessionId)).toEqual(
        expect.objectContaining({
          status: "active",
          title: "负数乘法",
        }),
      ),
    );
    expect(deleteSessionMock).not.toHaveBeenCalledWith(sessionId);
  });

  it("preserves a local session title while reconciling its server transcript", async () => {
    const { id: sessionId } = createProvisionalLearningSession(901);
    promoteLearningSession(sessionId, "已保存课程", 902);
    sessionApiMock.listSessions.mockResolvedValue([
      { id: sessionId, message_count: 2, title: "[[LEARNING_SESSION]]" },
    ]);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(getLearningSession(sessionId)).toEqual(
      expect.objectContaining({ title: "已保存课程" }),
    );
    expect(deleteSessionMock).not.toHaveBeenCalledWith(sessionId);
  });

  it("does not expose a confirmed empty server shell as a learning session", async () => {
    sessionApiMock.listSessions.mockResolvedValue([
      { id: "learn-902-empty", message_count: 0, title: null },
    ]);
    sessionApiMock.getSessionFiles.mockResolvedValue([]);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(getLearningSession("learn-902-empty")).toBeNull();
    expect(deleteSessionMock).not.toHaveBeenCalledWith("learn-902-empty");
  });

  it("drops a stale local index after an authoritative server list", async () => {
    const { id: staleId } = createProvisionalLearningSession(904);
    promoteLearningSession(staleId, "旧的本地会话", 905);
    sessionApiMock.listSessions.mockResolvedValue([]);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(getLearningSession(staleId)).toBeNull();
    expect(learningWorkspaceMock.props?.sessionId).not.toBe(staleId);
  });

  it("keeps CoursePack instances out of ordinary session sync and navigation", async () => {
    const instance = createCoursePackLearningInstance({
      packId: "grade-3-math",
      version: "1.0.0",
      archiveSha256: "a".repeat(64),
    }, "三年级数学课程实例", 908);
    sessionApiMock.listSessions.mockResolvedValue([]);

    render(<LearningPage />);

    await waitFor(() => expect(sessionApiMock.listSessions).toHaveBeenCalled());
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(getLearningSession(instance.id)).toEqual(instance);
    expect(learningWorkspaceMock.props?.sessionId).not.toBe(instance.id);

    expect(screen.getByRole("button", { name: tr("返回首页") })).toBeTruthy();
  });

  it("keeps a local whiteboard with saved ink when the server has no lesson", async () => {
    const { id: sessionId } = createProvisionalLearningSession(906);
    promoteLearningSession(sessionId, "手写白板", 907);
    localStorage.setItem(
      `octos-learning-ink:v1:${sessionId}`,
      JSON.stringify({
        format: "oll.student-ink.svg",
        document_id: `learning-session:${sessionId}:student-ink`,
        document_version: 1,
        svg: "<svg><path /></svg>",
      }),
    );
    sessionApiMock.listSessions.mockResolvedValue([]);

    render(<LearningPage />);

    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    expect(learningWorkspaceMock.props?.sessionId).toBe(sessionId);
    expect(getLearningSession(sessionId)).toEqual(
      expect.objectContaining({ status: "active", title: "手写白板" }),
    );
  });

  it("promotes a new conversation as soon as saved handwriting exists", async () => {
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const sessionId = learningWorkspaceMock.props?.sessionId as string;

    act(() => learningWorkspaceMock.props?.onWhiteboardActivity?.());

    expect(getLearningSession(sessionId)).toEqual(
      expect.objectContaining({ status: "active", title: "手写白板" }),
    );
    act(() => learningWorkspaceMock.props?.onLearnerInput?.("生成函数图像"));
    expect(getLearningSession(sessionId)?.title).toBe(tr("生成函数图像"));
  });

  it("completes the session after a spoken exit review", async () => {
    render(<LearningPage />);
    await waitFor(() => expect(learningWorkspaceMock.props).not.toBeNull());
    const sessionId = learningWorkspaceMock.props?.sessionId as string;
    await act(async () => {
      learningWorkspaceMock.props?.onTurnsChange?.([
        {
          id: "turn-1",
          userText: "一起学习概率",
          assistantText: "好",
          awaitingTranscript: false,
        },
      ]);
    });
    await act(async () => {
      learningWorkspaceMock.props?.onVoiceExit?.();
    });
    expect(getLearningSession(sessionId)?.status).toBe("completed");
    expect(navigateMock).toHaveBeenCalledWith("/");
  });
});
