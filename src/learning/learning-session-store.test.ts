import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  adoptLearningSession,
  bindCoursePackArchiveDigest,
  cleanupProvisionalLearningSessions,
  createCoursePackLearningInstance,
  createProvisionalLearningSession,
  getCoursePackLearningInstance,
  getLearningSession,
  hasDurableLocalWhiteboardContent,
  isSubstantiveLearningText,
  listCoursePackLearningInstances,
  listLearningSessions,
  promoteLearningSession,
  deleteLearningSession,
  removeLearningSession,
  resolveCoursePackPreviewSession,
  resolveLearningEntrySession,
  updateLearningSession,
} from "./learning-session-store";
import { isRecoverableStorageLocked } from "./recoverable-storage";

describe("learning session lifecycle", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Math, "random").mockReturnValue(0.123456);
  });

  it("hides a wake-only provisional session until substantive ASR arrives", () => {
    const record = createProvisionalLearningSession(100);
    expect(listLearningSessions()).toEqual([]);

    promoteLearningSession(record.id, "这道二次函数题我不会", 200);

    expect(listLearningSessions()).toEqual([
      expect.objectContaining({
        id: record.id,
        status: "active",
        title: "这道二次函数题我不会",
        updatedAt: 200,
      }),
    ]);
  });

  it("does not promote a pure wake phrase", () => {
    const record = createProvisionalLearningSession(100);
    expect(isSubstantiveLearningText("你好，小章鱼。")).toBe(false);
    promoteLearningSession(record.id, "你好，小章鱼。", 200);
    expect(listLearningSessions()).toEqual([]);
  });

  it("resumes the latest unfinished session but not a completed one", () => {
    const first = createProvisionalLearningSession(100);
    promoteLearningSession(first.id, "学习英语", 200);
    expect(resolveLearningEntrySession(300).id).toBe(first.id);

    updateLearningSession(first.id, { status: "completed" }, 400);
    expect(resolveLearningEntrySession(500).id).not.toBe(first.id);
  });

  it("preserves the current provisional session across refresh", () => {
    const provisional = createProvisionalLearningSession(100);

    expect(resolveLearningEntrySession(200)).toEqual(provisional);
    expect(
      listLearningSessions({ includeProvisional: true }).map(
        (record) => record.id,
      ),
    ).toEqual([provisional.id]);
  });

  it("keeps course-pack previews ephemeral and restores the ordinary board", () => {
    const ordinary = createProvisionalLearningSession(100);
    const source = { packId: "contract-smoke", version: "0.0.1" };
    const preview = resolveCoursePackPreviewSession(source, "课程预览", 200);
    expect(preview.id).not.toBe(ordinary.id);
    expect(resolveCoursePackPreviewSession(source, "课程预览", 300).id).not.toBe(preview.id);
    expect(listLearningSessions({ includeProvisional: true })).toEqual([ordinary]);
    expect(resolveLearningEntrySession(400).id).toBe(ordinary.id);
  });

  it("does not resume a promoted pack preview as an ordinary lesson", () => {
    const preview = resolveCoursePackPreviewSession(
      { packId: "contract-smoke", version: "0.0.1" },
      "课程预览",
      100,
    );
    promoteLearningSession(preview.id, "预览课程", 200);
    expect(getLearningSession(preview.id)).toBeNull();
    expect(resolveLearningEntrySession(300).id).not.toBe(preview.id);
  });

  it("creates isolated version-pinned learning instances without mutating the pack", () => {
    const source = {
      packId: "grade-3-math",
      version: "1.0.0",
      archiveSha256: "a".repeat(64),
    };
    const first = createCoursePackLearningInstance(source, "三年级数学", 100);
    const second = createCoursePackLearningInstance(source, "三年级数学", 200);

    expect(second.id).not.toBe(first.id);
    expect(listCoursePackLearningInstances(source).map(({ id }) => id))
      .toEqual([second.id, first.id]);
    expect(getCoursePackLearningInstance(first.id, source)?.source).toEqual({
      kind: "course-pack",
      mode: "instance",
      ...source,
    });
  });

  it("binds a downloaded digest once and rejects a different archive", () => {
    const instance = createCoursePackLearningInstance(
      { packId: "grade-3-math", version: "1.0.0" },
      "三年级数学",
      100,
    );
    const digest = "b".repeat(64);

    expect(bindCoursePackArchiveDigest(instance.id, digest, 200)?.source?.archiveSha256)
      .toBe(digest);
    expect(bindCoursePackArchiveDigest(instance.id, "c".repeat(64), 300)).toBeNull();
    expect(getLearningSession(instance.id)?.source?.archiveSha256).toBe(digest);
  });

  it("keeps a board with a worksheet, and deletes the worksheet with the board", () => {
    const record = createProvisionalLearningSession(100);
    const key = `octos-learning-worksheet:v2:alice:${record.id}`;
    localStorage.setItem(key, "{}");
    expect(hasDurableLocalWhiteboardContent(record.id)).toBe(true);
    expect(deleteLearningSession(record.id, "alice")?.id).toBe(record.id);
    expect(localStorage.getItem(key)).toBeNull();
    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
  });

  it("cleans orphan provisional sessions after a false wake or crash", () => {
    const provisional = createProvisionalLearningSession(100);
    expect(cleanupProvisionalLearningSessions()).toEqual([provisional.id]);
    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
  });

  it("removes a learning session from the local index", () => {
    const record = createProvisionalLearningSession(100);
    promoteLearningSession(record.id, "学习物理", 200);
    expect(removeLearningSession(record.id)?.id).toBe(record.id);
    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
  });

  it("can rebuild a paused session discovered from the server", () => {
    adoptLearningSession({
      id: "learn-900-server",
      status: "paused",
      title: "几何证明",
      createdAt: 900,
      updatedAt: 950,
    });
    expect(listLearningSessions()).toEqual([
      expect.objectContaining({
        id: "learn-900-server",
        status: "paused",
        title: "几何证明",
      }),
    ]);
  });

  it("promotes a matching provisional entry when the server has a transcript", () => {
    const provisional = createProvisionalLearningSession(900);

    const reconciled = adoptLearningSession({
      ...provisional,
      status: "paused",
      title: "负数乘法",
      updatedAt: 950,
    });

    expect(reconciled).toEqual(
      expect.objectContaining({
        id: provisional.id,
        status: "paused",
        title: "负数乘法",
        updatedAt: 950,
      }),
    );
    expect(listLearningSessions()).toHaveLength(1);
  });

  it("does not overwrite a corrupted learning session index", () => {
    const key = "octos_learning_sessions_v2:anonymous";
    const raw = "{corrupted-session-index";
    localStorage.setItem(key, raw);

    const provisional = createProvisionalLearningSession(1_000);

    expect(provisional.id).toMatch(/^learn-1000-/u);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(isRecoverableStorageLocked(localStorage, key)).toBe(true);
    expect(
      localStorage.getItem("octos_learning_current_session_v2:anonymous"),
    ).toBeNull();
    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
  });

  it("isolates the local course index between authenticated profiles", () => {
    localStorage.setItem("selected_profile", "profile-alice");
    const alice = createProvisionalLearningSession(1_000);
    promoteLearningSession(alice.id, "Alice 的课程", 1_100);

    localStorage.setItem("selected_profile", "profile-bob");
    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
    const bob = createProvisionalLearningSession(2_000);
    promoteLearningSession(bob.id, "Bob 的课程", 2_100);

    expect(listLearningSessions()).toEqual([
      expect.objectContaining({ id: bob.id, title: "Bob 的课程" }),
    ]);

    localStorage.setItem("selected_profile", "profile-alice");
    expect(listLearningSessions()).toEqual([
      expect.objectContaining({ id: alice.id, title: "Alice 的课程" }),
    ]);
  });

  it("never adopts the legacy global course index into a new account", () => {
    localStorage.setItem(
      "octos_learning_sessions_v1",
      JSON.stringify([{
        id: "learn-900-legacy",
        status: "completed",
        title: "其他用户的旧课程",
        createdAt: 900,
        updatedAt: 950,
      }]),
    );
    localStorage.setItem("octos_learning_current_session", "learn-900-legacy");
    localStorage.setItem("selected_profile", "profile-new-user");

    expect(listLearningSessions({ includeProvisional: true })).toEqual([]);
    expect(resolveLearningEntrySession(1_000).id).not.toBe("learn-900-legacy");
  });

  it("recognizes saved ink and selection sources as durable whiteboard content", () => {
    const sessionId = "learn-901-ink";
    localStorage.setItem(
      `octos-learning-ink:v1:${sessionId}`,
      JSON.stringify({
        format: "oll.student-ink.svg",
        document_id: `learning-session:${sessionId}:student-ink`,
        document_version: 1,
        svg: "<svg><path /></svg>",
      }),
    );
    expect(hasDurableLocalWhiteboardContent(sessionId)).toBe(true);

    localStorage.removeItem(`octos-learning-ink:v1:${sessionId}`);
    localStorage.setItem(
      `learn:selection-enhancements:${sessionId}:v1`,
      JSON.stringify({ session_id: sessionId, sources: [{ source_id: "source-1" }] }),
    );
    expect(hasDurableLocalWhiteboardContent(sessionId)).toBe(true);

    localStorage.removeItem(
      `learn:selection-enhancements:${sessionId}:v1`,
    );
    localStorage.setItem(
      `octos-learning-questions:v1:${sessionId}`,
      JSON.stringify([{
        id: "turn-question",
        sessionId,
        text: "为什么会这样？",
        origin: "composer",
        createdAt: "2026-08-17T15:00:00.000Z",
        status: "answered",
      }]),
    );
    expect(hasDurableLocalWhiteboardContent(sessionId)).toBe(true);
    expect(hasDurableLocalWhiteboardContent("learn-902-empty")).toBe(false);
  });
});
