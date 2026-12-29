import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compareCoursePackVersions,
  fetchCoursePackCatalog,
  fetchEmbeddedCoursePackCatalog,
  findEmbeddedCoursePackEntry,
  loadSavedCoursePackCatalog,
  parseCoursePackCatalog,
  resetEmbeddedCoursePackCatalogCache,
  saveCoursePackCatalog,
  selectLatestCoursePacks,
  supportsCoursePackPlayer,
} from "./course-pack-catalog";

export function sampleCatalog() {
  return {
    schemaVersion: 1,
    generatedAt: "2026-09-15T00:00:00.000Z",
    packs: [{
      packId: "grade-3-math",
      version: "1.0.0",
      title: "三年级数学",
      description: "已经审核的互动数学课。",
      locale: "zh-CN",
      subject: "mathematics",
      grade: "三年级",
      durationSeconds: 420,
      minimumPlayerVersion: "0.1.0",
      capabilities: {
        offlinePlayback: true,
        offlineNarration: true,
        interactiveWhiteboard: true,
        liveAi: "optional",
      },
      archiveSha256: "a".repeat(64),
      archiveBytes: 1000,
      recommended: true,
      archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
      manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
      thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
    }],
  };
}

describe("CoursePack public catalog", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it("parses a pinned same-origin release", () => {
    expect(parseCoursePackCatalog(sampleCatalog()).packs[0]?.packId).toBe("grade-3-math");
    expect(supportsCoursePackPlayer("0.1.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.2.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.3.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.4.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.5.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.6.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.7.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.8.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.9.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.10.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.11.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.12.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.13.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.14.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.15.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.16.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.17.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.18.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.19.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.20.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.21.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.22.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.23.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.24.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.25.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.26.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.27.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.28.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.29.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.30.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.31.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.32.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.33.0")).toBe(true);
    expect(supportsCoursePackPlayer("0.34.0")).toBe(false);
  });

  it("rejects URL injection and duplicate versions", () => {
    const remote = sampleCatalog();
    remote.packs[0]!.archiveUrl = "https://elsewhere.example/pack.ocpack";
    expect(() => parseCoursePackCatalog(remote)).toThrow(/元数据/u);
    const duplicate = sampleCatalog();
    duplicate.packs.push({ ...duplicate.packs[0]! });
    expect(() => parseCoursePackCatalog(duplicate)).toThrow(/重复版本/u);
  });

  it("keeps only a validated last-known directory for degraded display", () => {
    saveCoursePackCatalog(parseCoursePackCatalog(sampleCatalog()));
    expect(loadSavedCoursePackCatalog()?.packs[0]?.title).toBe("三年级数学");
    localStorage.setItem("octos:course-pack-catalog:v1", "{broken");
    expect(loadSavedCoursePackCatalog()).toBeNull();
  });

  it("fetches the public same-origin catalog without credentials", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(sampleCatalog()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchCoursePackCatalog();
    expect(result.packs).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/learn/course-packs",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("loads a locked embedded catalog and rewrites only its thumbnail locally", async () => {
    resetEmbeddedCoursePackCatalogCache();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(sampleCatalog()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchEmbeddedCoursePackCatalog();

    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/embedded/catalog.json",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(result.packs[0]?.thumbnailUrl).toBe(
      "/course-packs/embedded/grade-3-math/1.0.0/files/thumbnail.webp",
    );
    expect(result.packs[0]?.archiveUrl).toBe(
      "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
    );
  });

  it("evicts failed shared lookups without requiring a manual reset", async () => {
    resetEmbeddedCoursePackCatalogCache();
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(sampleCatalog()));
    vi.stubGlobal("fetch", fetchMock);
    const find = () => findEmbeddedCoursePackEntry("grade-3-math", "1.0.0");
    expect(await Promise.all([find(), find()])).toEqual([null, null]);
    expect((await find())?.version).toBe("1.0.0");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("finds embedded course entries using cached catalog lookup", async () => {
    resetEmbeddedCoursePackCatalogCache();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(sampleCatalog()), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const hit = await findEmbeddedCoursePackEntry("grade-3-math", "1.0.0");
    expect(hit?.packId).toBe("grade-3-math");
    expect(hit?.version).toBe("1.0.0");

    // Second call should hit the in-memory cache without refetching
    const hit2 = await findEmbeddedCoursePackEntry("grade-3-math");
    expect(hit2?.packId).toBe("grade-3-math");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const miss = await findEmbeddedCoursePackEntry("unknown");
    expect(miss).toBeNull();
  });

  it("compares course pack semver versions accurately", () => {
    expect(compareCoursePackVersions("0.1.6", "0.1.5")).toBeGreaterThan(0);
    expect(compareCoursePackVersions("0.1.5", "0.1.6")).toBeLessThan(0);
    expect(compareCoursePackVersions("0.1.5", "0.1.5")).toBe(0);
    expect(compareCoursePackVersions("1.0.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareCoursePackVersions("0.2.0", "0.1.9")).toBeGreaterThan(0);
    expect(compareCoursePackVersions("0.1.5-beta", "0.1.5")).toBeLessThan(0);
  });

  it("orders prerelease identifiers numerically and uses ASCII precedence for text", () => {
    const versions = ["alpha", "alpha.1", "alpha.beta", "rc.2", "rc.10", "rc.9007199254740993", "rc.A", "rc.a"];
    for (let i = 1; i < versions.length; i++) {
      const earlier = "1.0.0-" + versions[i - 1];
      const later = "1.0.0-" + versions[i];
      expect(compareCoursePackVersions(later, earlier)).toBeGreaterThan(0);
      expect(compareCoursePackVersions(earlier, later)).toBeLessThan(0);
    }
  });

  it("selects only the latest version per course pack", () => {
    const baseEntry = sampleCatalog().packs[0]!;
    const v1 = { ...baseEntry, version: "0.1.4", title: "v0.1.4" };
    const v2 = { ...baseEntry, version: "0.1.5", title: "v0.1.5" };
    const v3 = { ...baseEntry, version: "0.1.6", title: "v0.1.6" };
    const other = { ...baseEntry, packId: "other-pack", version: "1.0.0", title: "Other" };

    const selected = selectLatestCoursePacks([v1, v3, v2, other]);
    expect(selected).toHaveLength(2);
    expect(selected.find((p) => p.packId === "grade-3-math")?.version).toBe("0.1.6");
    expect(selected.find((p) => p.packId === "other-pack")?.version).toBe("1.0.0");
  });

  it("prefers embedded entry when versions tie in selectLatestCoursePacks", () => {
    const remote = { ...sampleCatalog().packs[0]!, version: "0.1.6", description: "remote" };
    const embedded = { ...sampleCatalog().packs[0]!, version: "0.1.6", description: "embedded" };

    const selected = selectLatestCoursePacks([remote, embedded], {
      isEmbedded: (entry) => entry.description === "embedded",
    });
    expect(selected).toHaveLength(1);
    expect(selected[0]?.description).toBe("embedded");
  });
});

it("accepts only same-pack voice manifests for the declared teacher", () => {
  const catalog = sampleCatalog();
  const url = "/course-packs/embedded/grade-3-math/1.0.0/voices/sufei/manifest.json";
  const parse = (manifestUrl: string) => parseCoursePackCatalog({
    ...catalog, packs: [{ ...catalog.packs[0], defaultTeacher: "alan", voiceTracks: { sufei: { manifestUrl, manifestSha256: "a".repeat(64) } } }],
  });
  expect(parse(url).packs[0].voiceTracks?.sufei?.manifestUrl).toBe(url);
  for (const invalid of ["https://example.test" + url, url.replace("sufei", "doudou"), url.replace("1.0.0", "1.0.1")]) {
    expect(() => parse(invalid)).toThrow();
  }
});

it.each([undefined, "invalid"])("discards an alternate without a valid manifest digest (%s) and keeps the archive", manifestSha256 => {
  const catalog = sampleCatalog();
  const manifestUrl = "/course-packs/embedded/grade-3-math/1.0.0/voices/sufei/manifest.json";
  const [entry] = parseCoursePackCatalog({
    ...catalog, packs: [{ ...catalog.packs[0], voiceTracks: { sufei: { manifestUrl, manifestSha256 } } }],
  }).packs;
  expect(entry.voiceTracks?.sufei).toBeUndefined();
  expect(entry.archiveSha256).toBe(catalog.packs[0].archiveSha256);
});
