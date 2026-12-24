import { beforeEach, describe, expect, it, vi } from "vitest";
import { markBoardDeleted } from "./deleted-boards";
import { discoverServerLearningSessions } from "./learning-session-sync";
import { adoptLearningSession, getLearningSession } from "./learning-session-store";
const api = vi.hoisted(() => ({ list: vi.fn(), files: vi.fn(), messages: vi.fn() }));
const who = vi.hoisted(() => ({ token: "alice" as string | null, profile: null as string | null }));
vi.mock("@/api/sessions", () => ({ listSessions: api.list, getSessionFiles: api.files, getMessages: api.messages }));
vi.mock("@/api/client", () => ({ buildApiHeaders: () => ({}), getToken: () => who.token, getSelectedProfileId: () => who.profile }));
const saved = { id: "learn-100-saved", title: "已保存的学习", status: "paused" as const, createdAt: 100, updatedAt: 100 };
describe("historical learning titles", () => {
  beforeEach(() => {
    localStorage.clear(); vi.unstubAllGlobals(); vi.resetAllMocks();
    api.list.mockResolvedValue([{ id: saved.id, title: "[[LEARNING_SESSION]]" }]);
    api.files.mockResolvedValue([{ filename: "one.octos-lesson.json", path: "/lesson.json" }]);
    api.messages.mockResolvedValue([]);
    Object.assign(who, { token: null, profile: null });
  });
  it("gives nothing found for one account to another that signs in meanwhile", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    for (const during of [api.list, api.files]) for (const change of [{ token: "bob" }, { profile: "bob" }]) {
      Object.assign(who, { token: "alice", profile: "alice" });
      const answer = await during();
      during.mockImplementationOnce(async () => { Object.assign(who, change); return answer; });
      await expect(discoverServerLearningSessions()).rejects.toThrow("account changed");
    }
  });
  it("waits for a known profile before starting signed-in discovery", async () => {
    who.token = "session";
    await expect(discoverServerLearningSessions()).rejects.toThrow("account changed");
    expect(api.list).not.toHaveBeenCalled();
    who.profile = "profile-a";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    expect(await discoverServerLearningSessions()).toHaveLength(1);
  });
  it("remembers a profile switch even if reversed before the first list returns", async () => {
    Object.assign(who, { token: "session", profile: "profile-a" });
    api.list.mockImplementationOnce(async () => {
      for (const profile of ["profile-b", "profile-a"]) {
        who.profile = profile;
        window.dispatchEvent(new Event("octos:identity-changed"));
      }
      return [saved];
    });
    await expect(discoverServerLearningSessions()).rejects.toThrow("account changed");
    expect(api.files).not.toHaveBeenCalled();
  });
  it("recovers a real lesson title and repairs an already cached fallback without changing content", async () => {
    adoptLearningSession(saved);
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ lesson: { title: "认识等高线" } })));
    vi.stubGlobal("fetch", fetcher);
    const [found] = await discoverServerLearningSessions();
    adoptLearningSession(found);
    expect(getLearningSession(saved.id)?.title).toBe("认识等高线");
    expect(api.messages).not.toHaveBeenCalled();
    expect(fetcher.mock.calls).toHaveLength(1);
  });
  it("reads a workspace-relative lesson through the session-scoped file URL", async () => {
    adoptLearningSession(saved);
    api.files.mockResolvedValue([{ filename: "one.octos-lesson.json", path: "skill-output/study/oll/one.octos-lesson.json" }]);
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ lesson: { title: "认识等高线" } })));
    vi.stubGlobal("fetch", fetcher);
    await discoverServerLearningSessions();
    expect(String((fetcher.mock.calls[0] as unknown[])[0]))
      .toBe(`/api/files?path=${encodeURIComponent("skill-output/study/oll/one.octos-lesson.json")}&session=${saved.id}`);
  });
  it("retains a user-renamed local title without rereading the lesson", async () => {
    adoptLearningSession({ ...saved, title: "我的复习课" });
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const [found] = await discoverServerLearningSessions(); adoptLearningSession(found);
    expect(getLearningSession(saved.id)?.title).toBe("我的复习课");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("falls back to a substantive user message, excluding internal markers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    api.messages.mockResolvedValue([{ role: "user", content: "[[LEARNING_SESSION]]" }, { role: "user", content: "如何求导数？" }]);
    expect((await discoverServerLearningSessions())[0].title).toBe("如何求导数？");
  });
  it("does not download historical titles on the critical board-entry path", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    expect(await discoverServerLearningSessions({ recoverTitles: false })).toHaveLength(1);
    expect(fetcher).not.toHaveBeenCalled();
    expect(api.messages).not.toHaveBeenCalled();
  });
  it("limits file discovery to six requests even when skipping titles", async () => {
    api.list.mockResolvedValue(Array.from({ length: 50 }, (_, i) => ({ id: `learn-${i}` })));
    let active = 0, peak = 0;
    api.files.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return [];
    });
    await discoverServerLearningSessions({ recoverTitles: false });
    expect(api.files).toHaveBeenCalledTimes(50);
    expect(peak).toBe(6);
  });
  it("shares six file requests across entry and drawer discovery", async () => {
    api.list.mockResolvedValue(Array.from({ length: 6 }, (_, i) => ({ id: `learn-${i}` })));
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let active = 0, peak = 0;
    api.files.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      try {
        await pending;
        return [];
      } finally { active--; }
    });
    const entry = discoverServerLearningSessions({ recoverTitles: false });
    const drawer = discoverServerLearningSessions();
    await Promise.resolve();
    release();
    await Promise.all([entry, drawer]);
    expect(api.files).toHaveBeenCalledTimes(12);
    expect(peak).toBe(6);
  });
  it("does not restore a board deleted while its file list is in flight", async () => {
    const id = "learn-400-deleted";
    api.list.mockResolvedValue([{ id }]);
    api.files.mockImplementationOnce(async () => {
      markBoardDeleted("anonymous", id);
      return [{ filename: "one.octos-lesson.json", path: "/lesson.json" }];
    });
    expect(await discoverServerLearningSessions({ recoverTitles: false })).toEqual([]);
  });
  it("does not convert an incomplete file listing into authoritative deletion evidence", async () => {
    api.files.mockRejectedValue(new Error("offline"));
    await expect(discoverServerLearningSessions()).rejects.toThrow("offline");
  });
});
