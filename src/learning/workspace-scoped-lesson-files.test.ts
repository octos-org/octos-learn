import { afterEach, describe, expect, it, vi } from "vitest";
import { loadOllLessonArtifact } from "./oll/oll-artifacts";
import { loadSelectionEnhancementArtifact } from "./selection-enhancements";

// session/files.list returns workspace-relative paths (skill-output/study/oll/...). The server resolves such a path
// only inside the session's workspace, so every loader must ask for /api/files?path=...&session=...; the path form
// /api/files/<path> carries no session and is refused with 403.
const SESSION = "learn-1796800000000-abc";
const RELATIVE = "skill-output/study/oll/m2-1796800000000.octos-lesson.json";
const ABSOLUTE = "/Users/learner/.octos/profiles/p/data/users/learn-1/workspace/skill-output/study/oll/a.octos-lesson.json";
const scoped = (path: string) =>
  `/api/files?path=${encodeURIComponent(path)}&session=${encodeURIComponent(SESSION)}`;

function stubFetch() {
  const fetcher = vi.fn(async () => new Response("", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const fetchedUrl = (fetcher: ReturnType<typeof stubFetch>) => String((fetcher.mock.calls[0] as unknown[])[0]);

afterEach(() => vi.unstubAllGlobals());

describe("lesson files read from a session workspace", () => {
  for (const path of [RELATIVE, ABSOLUTE]) {
    it(`loads an OLL lesson through the session-scoped URL (${path.startsWith("/") ? "absolute" : "relative"} path)`, async () => {
      const fetcher = stubFetch();
      await expect(loadOllLessonArtifact(
        { id: "a", filename: "a.octos-lesson.json", path, threadId: "th", turnId: "t" },
        SESSION,
      )).rejects.toThrow();
      expect(fetchedUrl(fetcher)).toBe(scoped(path));
    });

    it(`loads a selection enhancement through the session-scoped URL (${path.startsWith("/") ? "absolute" : "relative"} path)`, async () => {
      const fetcher = stubFetch();
      await expect(loadSelectionEnhancementArtifact(
        { id: "s", filename: "s.selection-enhancement.json", path, turnId: "t" },
        SESSION,
      )).rejects.toThrow();
      expect(fetchedUrl(fetcher)).toBe(scoped(path));
    });
  }
});
