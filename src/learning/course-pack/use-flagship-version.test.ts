import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import syllabus from "../../../scripts/k12-flagship/syllabus.json";
import { showcaseEntry } from "@/test/showcase-catalog";
import { courseLink, resetEmbeddedCoursePackCatalogCache } from "./course-pack-catalog";
import { useFlagshipVersion } from "./use-flagship-version";

afterEach(() => {
  cleanup();
  resetEmbeddedCoursePackCatalogCache();
  vi.unstubAllGlobals();
});

function webViewQuery(search: string) {
  const query = new URLSearchParams(search);
  Object.defineProperty(query, "size", { value: undefined });
  return query;
}

it("resolves all 46 patched Atlas releases without URLSearchParams.size on WebView 101", async () => {
  const patched = syllabus.filter(pack => pack.version !== "1.0.0");
  expect(patched).toHaveLength(46);
  const packs = syllabus.map(({ packId, version }) => showcaseEntry(packId, version));
  vi.stubGlobal("fetch", async (url: string) => Response.json({
    schemaVersion: 1, generatedAt: "fixture", packs: url.includes("/embedded/") ? [] : packs,
  }));
  const views = patched.map(({ packId }) => {
    const link = new URL(courseLink({ packId, version: "1.0.0" }), location.origin);
    const query = webViewQuery(link.search);
    return renderHook(() => useFlagshipVersion(packId, query));
  });
  await waitFor(() => expect(views.map(view => view.result.current)).toEqual(patched.map(pack => pack.version)));
});

it.each(["version=1.0.1", "version=1.0.0&instance=learn-1", "version=1.0.0&mode=learn", "version=1.0.0&version=1.0.2"])(
  "keeps explicit pins and qualified links unchanged on WebView 101 (%s)", search => {
    const query = webViewQuery(search);
    vi.stubGlobal("fetch", vi.fn());
    const { result } = renderHook(() => useFlagshipVersion("g4-chicken-rabbit", query));
    expect(result.current).toBe(query.get("version"));
    expect(fetch).not.toHaveBeenCalled();
  },
);
