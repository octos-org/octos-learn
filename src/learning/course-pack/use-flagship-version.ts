import { useEffect, useState } from "react";
import courses from "../map/star-atlas/cn-math-course-packs.json";
import { fetchCoursePackCatalog, getEmbeddedCoursePackCatalog, selectLatestCoursePacks } from "./course-pack-catalog";

const flagships = new Set(Object.values(courses).flat());

// Atlas bookmarks use 1.0.0. Prefer that exact release, but some flagship
// archives have been replaced by a corrected patch in the same release line.
// Resolve before either access check so the board, archive and history agree.
async function resolveRelease(id: string, signal: AbortSignal) {
  const [embedded, published] = await Promise.all([
    getEmbeddedCoursePackCatalog(signal),
    fetchCoursePackCatalog(signal).catch(() => null),
  ]);
  const entries = [...embedded?.packs ?? [], ...published?.packs ?? []].filter(pack => pack.packId === id);
  if (entries.some(pack => pack.version === "1.0.0")) return "1.0.0";
  const patches = (published ? published.packs : entries).filter(pack =>
    pack.packId === id && pack.recommended && /^1\.0\.\d+$/u.test(pack.version));
  return selectLatestCoursePacks(patches)[0]?.version ?? "1.0.0";
}

export function useFlagshipVersion(packId: string | undefined, query: URLSearchParams) {
  const version = query.get("version");
  // Never reinterpret a saved instance, an explicit mode, or other version pins.
  // Horion WebView 101 supports iteration but lacks URLSearchParams.size.
  const id = packId && flagships.has(packId) && version === "1.0.0" && Array.from(query).length === 1 ? packId : null;
  const [resolved, setResolved] = useState<{ id: string; version: string }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void resolveRelease(id, controller.signal).then(version => {
      if (!controller.signal.aborted) setResolved({ id, version });
    });
    return () => controller.abort();
  }, [id]);
  return !id ? version : resolved?.id === id ? resolved.version : undefined;
}
