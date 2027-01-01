import { createHash, webcrypto } from "node:crypto";
import { renderHook, waitFor } from "@testing-library/react";
import { showcaseEntry } from "@/test/showcase-catalog";
import { getTeacher } from "../teachers/teachers";
import { useCoursePackNarration } from "./use-course-pack";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoadedCoursePack } from "octos-course-library/browser";
import type { AuthoringLesson } from "octos-lesson-language";
import { materializeOllLesson } from "../oll/oll-materialization";
import {
  coursePackNarrationBlob,
  coursePackRecording,
  loadBuiltinCoursePack,
  loadPublishedCoursePack,
  parseCoursePackId,
  parseBuiltinCoursePackId,
  resolveCoursePackRegion,
  resolveCoursePackPlaybackEvents,
} from "./course-pack-loader";
import { resetEmbeddedCoursePackCatalogCache } from "./course-pack-catalog";

const library = vi.hoisted(() => ({
  load: vi.fn(),
  blob: vi.fn(),
}));
const storage = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("octos-course-library/browser", () => ({
  loadCoursePackArchive: library.load,
  coursePackFileBlob: library.blob,
}));

vi.mock("./course-pack-store", () => ({
  readStoredCoursePack: storage.read,
  writeStoredCoursePack: storage.write,
  deleteStoredCoursePack: storage.remove,
}));

function pack(): LoadedCoursePack {
  return {
    manifest: {
      packId: "contract-smoke",
      version: "0.0.2",
      narration: {
        voiceId: "fixture",
        segments: [{
          beatId: "beat-1",
          file: "audio/intro.mp3",
          textSha256: "0".repeat(64),
          durationMs: 1000,
        }],
      },
    },
    board: { items: [] },
  } as LoadedCoursePack;
}

describe("CoursePack loader", () => {
  afterEach(() => {
    resetEmbeddedCoursePackCatalogCache();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    library.load.mockReset();
    library.blob.mockReset();
    storage.read.mockReset().mockResolvedValue(null);
    storage.write.mockReset().mockResolvedValue(true);
    storage.remove.mockReset().mockResolvedValue(undefined);
  });

  it("loads the pinned local fixture and checks its identity", async () => {
    const archive = new ArrayBuffer(8);
    const loaded = pack();
    library.load.mockResolvedValue(loaded);
    const fetchMock = vi.fn(async () => new Response(archive, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const source = await loadBuiltinCoursePack("contract-smoke");

    expect(source.pack).toBe(loaded);
    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/contract-smoke-0.0.2.ocpack",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(library.load).toHaveBeenCalledWith(expect.any(ArrayBuffer));
  });

  it("resolves narration from verified pack bytes", () => {
    const audio = new Blob(["audio"], { type: "audio/mpeg" });
    library.blob.mockReturnValue(audio);
    const source = { id: "contract-smoke" as const, pack: pack() };

    expect(coursePackNarrationBlob(source, "beat-1")).toBe(audio);
    expect(library.blob).toHaveBeenCalledWith(source.pack, "audio/intro.mp3");
    expect(coursePackNarrationBlob(source, "unknown")).toBeNull();
  });

  it("accepts an embedded Authoring lesson only when it matches live materialization", () => {
    const authoring: AuthoringLesson = {
      dsl: "octos.lesson",
      version: "0.1",
      profile: "authoring",
      lesson: {
        mode: "explain",
        language: "zh-CN",
        title: "课程包一致性",
        goals: ["验证课程"],
      },
      steps: [{
        key: "show",
        purpose: "展示",
        beats: [{
          key: "result",
          say: "这是结论。",
          actions: [{
            do: "write",
            as: "result",
            kind: "note",
            role: "conclusion",
            content: { text: "结论" },
            place: { relation: "new_region", region_role: "lesson_origin" },
          }],
        }],
      }],
      close: { summary: "完成", focus: ["result"] },
    };
    const events = materializeOllLesson(authoring, {
      lessonId: "pack-lesson",
      boardId: "pack-board",
      baseRevision: 0,
      regionIntent: "new_topic",
      regionId: "pack-region",
    });
    const bytes = new TextEncoder().encode(JSON.stringify(authoring));
    const loaded = {
      manifest: {
        files: [{ path: "course.authoring.json", role: "asset" }],
      },
      files: new Map([["course.authoring.json", bytes]]),
      events,
    } as unknown as LoadedCoursePack;

    expect(resolveCoursePackPlaybackEvents(loaded)).toEqual(events);
    const changed = structuredClone(events);
    changed[0]!.lesson!.title = "被单独修改";
    expect(() => resolveCoursePackPlaybackEvents({
      ...loaded,
      events: changed,
    })).toThrow("differs from the live materialization pipeline");
  });

  it("reads the portable course region used by the shared board layout", () => {
    const loaded = pack();
    loaded.board.items = [{
      id: "course-region",
      kind: "playback.course-region",
      x: 20,
      y: 20,
      reservedWidth: 1300,
    }];
    expect(resolveCoursePackRegion(loaded)).toEqual({
      x: 20,
      y: 20,
      reservedWidth: 1300,
    });
  });

  it("ignores unregistered pack identifiers", () => {
    expect(parseBuiltinCoursePackId("contract-smoke")).toBe("contract-smoke");
    expect(parseBuiltinCoursePackId("untrusted-pack")).toBeUndefined();
  });

  it("loads a published archive only when its catalog digest matches", async () => {
    const expectedDigest = "a".repeat(64);
    const release = {
      packId: "grade-3-math",
      version: "1.0.0",
      title: "数学",
      description: "互动课",
      locale: "zh-CN",
      subject: "mathematics",
      grade: "3",
      durationSeconds: 60,
      minimumPlayerVersion: "0.1.0",
      capabilities: {
        offlinePlayback: true,
        offlineNarration: true,
        interactiveWhiteboard: true,
        liveAi: "optional",
      },
      archiveSha256: expectedDigest,
      archiveBytes: 8,
      recommended: true,
      archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
      manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
      thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(null, { status: 404 });
      }
      if (url.includes("/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack")) {
        return new Response(new ArrayBuffer(8), { status: 200 });
      }
      if (url.includes("/api/learn/course-packs")) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          generatedAt: "2026-09-15T00:00:00Z",
          packs: [release],
        }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    library.load.mockResolvedValue({
      manifest: { packId: "grade-3-math", version: "1.0.0", minimumPlayerVersion: "0.1.0" },
      archiveSha256: expectedDigest,
    });

    expect((await loadPublishedCoursePack("grade-3-math", "1.0.0")).id).toBe("grade-3-math");
    expect(fetchMock).toHaveBeenCalledWith(
      release.archiveUrl,
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(storage.write).toHaveBeenCalledWith(expect.objectContaining({
      identity: "grade-3-math@1.0.0",
      archiveSha256: expectedDigest,
      archiveBytes: 8,
    }));
    library.load.mockResolvedValueOnce({
      manifest: { packId: "grade-3-math", version: "1.0.0", minimumPlayerVersion: "0.1.0" },
      archiveSha256: "b".repeat(64),
    });
    await expect(loadPublishedCoursePack("grade-3-math", "1.0.0")).rejects.toThrow(/摘要/u);
  });

  describe("server-hosted guest preview", () => {
    const entry = showcaseEntry("g3-seconds", "1.0.0");
    const release = { ...entry, capabilities: { ...entry.capabilities, liveAi: "none" } };
    const open = () => loadPublishedCoursePack(entry.packId, entry.version, undefined, undefined, true);
    function host(packs: unknown[], assets = new Map<string, string>()) {
      const request = vi.fn(async (url: string) => {
        if (url === "/api/learn/course-packs") return Response.json({ schemaVersion: 1, generatedAt: "fixture", packs });
        if (url === entry.archiveUrl) return new Response(new ArrayBuffer(entry.archiveBytes));
        if (assets.has(url)) return new Response(assets.get(url));
        return new Response(null, { status: 404 });
      });
      vi.stubGlobal("fetch", request);
      library.load.mockResolvedValue({ ...pack(), archiveSha256: entry.archiveSha256,
        manifest: { ...pack().manifest, ...release } });
      return request;
    }

    afterEach(() => {
      expect(storage.read).not.toHaveBeenCalled();
      expect(storage.write).not.toHaveBeenCalled();
      expect(storage.remove).not.toHaveBeenCalled();
    });

    it.each(["doudou", "sufei"] as const)("plays the verified archive and the hosted %s recording", async teacherId => {
      vi.stubGlobal("crypto", webcrypto);
      const hash = (data: string) => createHash("sha256").update(data).digest("hex");
      const base = `/api/learn/course-packs/${entry.packId}/${entry.version}/voices/${teacherId}/`;
      const manifestUrl = base + "manifest.json";
      const audio = "clip-" + teacherId;
      const body = JSON.stringify({
        schemaVersion: 1, teacherId, voiceId: getTeacher(teacherId).voices["seed-tts-2.0"]!.id,
        segments: [{ beatId: "beat-1", textSha256: "0".repeat(64), file: "segments/1.mp3",
          durationMs: 1789, bytes: audio.length, sha256: hash(audio) }],
      });
      const voiceTracks = { [teacherId]: { manifestUrl, manifestSha256: hash(body) } };
      const request = host([{ ...release, defaultTeacher: "alan", voiceTracks }],
        new Map([[manifestUrl, body], [base + "segments/1.mp3", audio]]));
      const source = await open();
      expect(source.isEmbedded).toBeFalsy();
      expect(source.pack.archiveSha256).toBe(entry.archiveSha256);
      expect(request).toHaveBeenCalledWith(entry.archiveUrl, expect.objectContaining({ cache: "no-store" }));
      const recording = await coursePackRecording(source, teacherId, "beat-1", new AbortController().signal);
      expect(recording).toMatchObject({ teacherId, durationMs: 1789, audio: { size: audio.length } });
    });

    it.each([
      ["missing", []],
      ["unrecommended", [{ ...release, recommended: false }]],
      ["unsupported player", [{ ...release, minimumPlayerVersion: "999.0.0" }]],
      ["optional AI", [entry]],
      ["required AI", [{ ...release, capabilities: { ...release.capabilities, liveAi: "required" } }]],
      ["no offline playback", [{ ...release, capabilities: { ...release.capabilities, offlinePlayback: false } }]],
      ["no offline narration", [{ ...release, capabilities: { ...release.capabilities, offlineNarration: false } }]],
    ] as const)("rejects %s before downloading the archive", async (_reason, packs) => {
      const request = host([...packs]);
      await expect(open()).rejects.toThrow();
      expect(request.mock.calls.map(([url]) => url)).toEqual(["/course-packs/embedded/catalog.json", "/api/learn/course-packs"]);
      expect(library.load).not.toHaveBeenCalled();
    });

    it.each([
      { liveAi: "optional" },
      { liveAi: "required" },
      { offlinePlayback: false },
      { offlineNarration: false },
    ])("rejects a decoded manifest contradicting the eligible catalog with %o", async mismatch => {
      host([release]);
      library.load.mockResolvedValueOnce({
        archiveSha256: release.archiveSha256,
        manifest: { ...release, capabilities: { ...release.capabilities, ...mismatch } },
      });

      await expect(open()).rejects.toThrow("这节课暂时无法打开");
      expect(library.load).toHaveBeenCalledOnce();
    });

    it.each([{ archiveBytes: 1 }, { archiveSha256: "b".repeat(64) }])("rejects a mismatched archive pin %o", async pin => {
      const request = host([{ ...release, ...pin }]);
      await expect(open()).rejects.toThrow();
      expect(request).toHaveBeenCalledWith(entry.archiveUrl, expect.anything());
    });
  });

  it("loads an embedded archive from APK assets without persisting a duplicate", async () => {
    vi.stubEnv("MODE", "android");
    const expectedDigest = "a".repeat(64);
    const release = {
      packId: "grade-3-math",
      version: "1.0.0",
      title: "数学",
      description: "互动课",
      locale: "zh-CN",
      subject: "mathematics",
      grade: "3",
      durationSeconds: 60,
      minimumPlayerVersion: "0.1.0",
      capabilities: {
        offlinePlayback: true,
        offlineNarration: true,
        interactiveWhiteboard: true,
        liveAi: "optional",
      },
      archiveSha256: expectedDigest,
      archiveBytes: 8,
      recommended: true,
      archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
      manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
      thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(JSON.stringify({
          schemaVersion: 1,
          generatedAt: "2026-09-17T00:00:00Z",
          packs: [release],
        }), { status: 200 });
      }
      if (url.includes("/course-packs/embedded/grade-3-math/1.0.0/archive.ocpack")) {
        return new Response(new ArrayBuffer(8), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    storage.read.mockResolvedValue({
      identity: "grade-3-math@1.0.0",
      packId: "grade-3-math",
      version: "1.0.0",
      archiveSha256: "b".repeat(64),
      archiveBytes: 8,
      minimumPlayerVersion: "0.1.0",
      installedAt: 1,
      lastOpenedAt: 1,
      archive: new ArrayBuffer(8),
      thumbnail: null,
    });
    library.load.mockResolvedValue({
      manifest: {
        packId: "grade-3-math",
        version: "1.0.0",
        minimumPlayerVersion: "0.1.0",
      },
      archiveSha256: expectedDigest,
    });

    const source = await loadPublishedCoursePack("grade-3-math", "1.0.0");

    expect(source.isEmbedded).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/embedded/grade-3-math/1.0.0/archive.ocpack",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(storage.read).not.toHaveBeenCalled();
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("plays a verified installed version without requesting the network", async () => {
    const expectedDigest = "a".repeat(64);
    const archive = new ArrayBuffer(8);
    storage.read.mockResolvedValue({
      identity: "grade-3-math@1.0.0",
      packId: "grade-3-math",
      version: "1.0.0",
      archiveSha256: expectedDigest,
      archiveBytes: 8,
      minimumPlayerVersion: "0.1.0",
      installedAt: 1,
      lastOpenedAt: 1,
      archive,
      thumbnail: null,
    });
    library.load.mockResolvedValue({
      manifest: { packId: "grade-3-math", version: "1.0.0", minimumPlayerVersion: "0.1.0" },
      archiveSha256: expectedDigest,
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(null, { status: 404 });
      }
      throw new Error(`Unexpected network request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    expect((await loadPublishedCoursePack("grade-3-math", "1.0.0")).id).toBe("grade-3-math");
    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/embedded/catalog.json",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("refuses to silently move a learning instance to different archive bytes", async () => {
    const catalogDigest = "a".repeat(64);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(null, { status: 404 });
      }
      return new Response(JSON.stringify({
        schemaVersion: 1,
        generatedAt: "2026-09-15T00:00:00Z",
        packs: [{
          packId: "grade-3-math", version: "1.0.0", title: "数学", description: "互动课",
          locale: "zh-CN", subject: "mathematics", grade: "3", durationSeconds: 60,
          minimumPlayerVersion: "0.1.0", archiveSha256: catalogDigest, archiveBytes: 8,
          recommended: true,
          capabilities: { offlinePlayback: true, offlineNarration: true, interactiveWhiteboard: true, liveAi: "optional" },
          archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
          manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
          thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
        }],
      }), { status: 200 });
    }));

    await expect(loadPublishedCoursePack(
      "grade-3-math",
      "1.0.0",
      undefined,
      "b".repeat(64),
    )).rejects.toThrow(/锁定的版本/u);
  });

  it("discards a corrupt installed archive and downloads the locked release", async () => {
    const expectedDigest = "a".repeat(64);
    storage.read.mockResolvedValue({
      identity: "grade-3-math@1.0.0",
      packId: "grade-3-math",
      version: "1.0.0",
      archiveSha256: expectedDigest,
      archiveBytes: 8,
      minimumPlayerVersion: "0.1.0",
      installedAt: 1,
      lastOpenedAt: 1,
      archive: new ArrayBuffer(8),
      thumbnail: null,
    });
    library.load
      .mockRejectedValueOnce(new Error("corrupt zip"))
      .mockResolvedValueOnce({
        manifest: {
          packId: "grade-3-math",
          version: "1.0.0",
          minimumPlayerVersion: "0.1.0",
          thumbnail: "thumbnail.webp",
        },
        archiveSha256: expectedDigest,
      });
    const release = {
      packId: "grade-3-math", version: "1.0.0", title: "数学", description: "互动课",
      locale: "zh-CN", subject: "mathematics", grade: "3", durationSeconds: 60,
      minimumPlayerVersion: "0.1.0", archiveSha256: expectedDigest, archiveBytes: 8,
      recommended: true,
      capabilities: { offlinePlayback: true, offlineNarration: true, interactiveWhiteboard: true, liveAi: "optional" },
      archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
      manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
      thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(null, { status: 404 });
      }
      if (url.includes("/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack")) {
        return new Response(new ArrayBuffer(8), { status: 200 });
      }
      if (url.includes("/api/learn/course-packs")) {
        return new Response(JSON.stringify({
          schemaVersion: 1, generatedAt: "2026-09-15T00:00:00Z", packs: [release],
        }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await loadPublishedCoursePack("grade-3-math", "1.0.0");
    expect(storage.remove).toHaveBeenCalledWith("grade-3-math", "1.0.0");
    expect(storage.write).toHaveBeenCalled();
  });

  it("accepts only normalized catalog pack IDs", () => {
    expect(parseCoursePackId("grade-3-math")).toBe("grade-3-math");
    expect(parseCoursePackId("../elsewhere")).toBeUndefined();
  });
});

describe("CoursePack voice tracks", () => {
  const sha = (data: string) => createHash("sha256").update(data).digest("hex");
  const original = new Blob(["default"]);
  const audio = "alternate";
  const manifest = {
    schemaVersion: 1, teacherId: "doudou", voiceId: "zh_female_xiaohe_uranus_bigtts",
    segments: [{ beatId: "beat-1", textSha256: "0".repeat(64), file: "segments/1.mp3",
      durationMs: 1837, bytes: audio.length, sha256: sha(audio) }],
  };
  function setup(id: string, track = manifest, data = audio) {
    const base = `/course-packs/embedded/${id}/1.0.0/voices/doudou/`;
    const manifestUrl = base + "manifest.json";
    const body = JSON.stringify(track);
    const source = { id, pack: pack(), defaultTeacher: "alan" as const,
      voiceTracks: { doudou: { manifestUrl, manifestSha256: sha(body) } } };
    const request = vi.fn(async (url: string) => new Response(url === manifestUrl ? body : data));
    vi.stubGlobal("fetch", request);
    vi.stubGlobal("crypto", webcrypto);
    library.blob.mockReturnValue(original);
    const play = (signal = new AbortController().signal) => coursePackRecording(source, "doudou", "beat-1", signal);
    return { request, play, source, base };
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    library.blob.mockReset();
  });

  it("reuses the verified manifest while requesting individual MP3s with their exact durations", async () => {
    const { request, play, base } = setup("verified");
    const first = await play();
    expect(first).toMatchObject({ teacherId: "doudou", durationMs: 1837 });
    expect(first?.audio?.size).toBe(audio.length);
    expect(first?.audio?.type).toBe("audio/mpeg");
    await play();
    expect(request.mock.calls.map(([url]) => url)).toEqual(["manifest.json", "segments/1.mp3", "segments/1.mp3"].map(file => base + file));
    expect(library.blob).not.toHaveBeenCalled();
  });

  it("passes the correct clip and timing through the hook when switching teachers", async () => {
    const { source, request } = setup("switch");
    const view = renderHook(({ id, active }: { id: "doudou" | "alan"; active: boolean }) =>
      useCoursePackNarration(source, id, "beat-1", active), { initialProps: { id: "doudou" as const, active: false } });
    expect(request).not.toHaveBeenCalled();
    view.rerender({ id: "doudou", active: true });
    expect(view.result.current.pending).toBe(true);
    await waitFor(() => expect(view.result.current.pending).toBe(false));
    expect(view.result.current.recordingDurationMs).toBe(1837);
    expect(view.result.current.resolveAudio("beat-1")?.size).toBe(audio.length);
    view.rerender({ id: "alan", active: true });
    expect(view.result.current.recordingDurationMs).toBe(1000);
    expect(view.result.current.resolveAudio("beat-1")).toBe(original);
    view.unmount();
  });

  it("never requests a default, missing or legacy track", async () => {
    const { request, source } = setup("absent");
    const signal = new AbortController().signal;
    for (const teacher of ["alan", "sufei"] as const) {
      expect(await coursePackRecording(source, teacher, "beat-1", signal)).toMatchObject({ audio: original, durationMs: 1000 });
    }
    expect((await coursePackRecording({ id: "legacy", pack: pack() }, "doudou", "beat-1", signal))?.audio).toBe(original);
    expect(request).not.toHaveBeenCalled();
  });

  it.each(["offline", "manifest", "missing segment digest", "beat", "digest", "bytes", "path"])("never substitutes the archive teacher on %s failure", async problem => {
    const track = structuredClone(manifest);
    if (problem === "missing segment digest") Reflect.deleteProperty(track.segments[0], "sha256");
    if (problem === "beat") track.segments[0].textSha256 = "a".repeat(64);
    if (problem === "path") track.segments[0].file = "../segments/1.mp3";
    if (problem === "bytes") track.segments[0].bytes++;
    const { play, request, source } = setup(problem, track, problem === "digest" ? "corrupted" : audio);
    if (problem === "manifest") source.voiceTracks.doudou.manifestSha256 = "b".repeat(64);
    if (problem === "offline") request.mockRejectedValue(new Error("offline"));
    const durationMs = ["bytes", "digest"].includes(problem) ? 1837 : 1000;
    expect(await play()).toEqual({ teacherId: "doudou", durationMs, audio: null });
    expect(library.blob).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(durationMs === 1837 ? 3 : ["manifest", "offline"].includes(problem) ? 2 : 1);
  });

  it("bypasses a stale immutable cache once and still validates the selected voice", async () => {
    const { request, play, base } = setup("stale");
    request.mockResolvedValueOnce(new Response("stale manifest"))
      .mockResolvedValueOnce(new Response(JSON.stringify(manifest)))
      .mockResolvedValueOnce(new Response("stale MP3"));
    expect(await play()).toMatchObject({ teacherId: "doudou", durationMs: 1837, audio: expect.any(Blob) });
    expect(request).toHaveBeenNthCalledWith(2, base + "manifest.json", expect.objectContaining({ cache: "reload" }));
    expect(request).toHaveBeenNthCalledWith(4, base + "segments/1.mp3", expect.objectContaining({ cache: "reload" }));
    expect(library.blob).not.toHaveBeenCalled();
  });

  it("retries a missing beat on replay and keeps the caption on the selected teacher's timeline", async () => {
    const { source, request } = setup("recover");
    request.mockResolvedValueOnce(new Response(JSON.stringify(manifest)))
      .mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    const view = renderHook((key: number) => useCoursePackNarration(source, "doudou", "beat-1", true, key),
      { initialProps: 1 });
    expect(view.result.current.resolveAudio("beat-1")).toBeNull();
    await waitFor(() => expect(view.result.current.missingRecording).toBe(true));
    expect(view.result.current).toMatchObject({ recordingDurationMs: 1837, recordedTeacher: "doudou" });
    expect(view.result.current.resolveAudio("beat-1")).toBeNull();
    view.rerender(2);
    expect(view.result.current.pending).toBe(true);
    await waitFor(() => expect(view.result.current.pending).toBe(false));
    expect(view.result.current.resolveAudio("beat-1")?.size).toBe(audio.length);
    expect(view.result.current.resolveAudio("another")).toBeNull();
    expect(library.blob).not.toHaveBeenCalled();
    view.unmount();
  });

  it("cancels a stale request without playing fallback or caching a failed lookup", async () => {
    const { play, request } = setup("aborted");
    const controller = new AbortController();
    const cancelled = play(controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    expect(library.blob).not.toHaveBeenCalled();
    expect((await play())?.durationMs).toBe(1837);
    expect(request).toHaveBeenCalledTimes(3);
  });
});
