import { afterEach, describe, expect, it, vi } from "vitest";
import { learningDocument } from "./learning-document-store";
import { createInkReplay, isCurrentInkMergeCompletion } from "./ink-replay";

describe("ink replay", () => {
  afterEach(() => localStorage.clear());

  it("resumes only unmerged generations after a partial save and reload", async () => {
    const replay = createInkReplay("partial");
    await learningDocument.save("octos-learning-ink:v1:partial", { strokes: 1 });
    const first = replay.begin();
    const second = replay.begin();
    await learningDocument.save("octos-learning-ink:v1:" + first.target, { strokes: 2 });
    const merge = vi.fn(async (source: string) => {
      if (source === "partial") throw new Error("read failed");
    });
    await expect(replay.mergeSources(second.target, merge)).rejects.toThrow("read failed");
    expect(merge.mock.calls).toEqual([[first.target], ["partial"]]);
    expect(localStorage.getItem("octos-learning-ink-cumulative-run:v2:partial")).toBeNull();

    const reopened = createInkReplay("partial");
    const retry = vi.fn(async () => {});
    await reopened.mergeSources(second.target, retry);
    expect(retry.mock.calls).toEqual([["partial"]]);
    expect(createInkReplay("partial").snapshot().source).toBeNull();
  });

  it("carries a merge that committed during close into the next run exactly once", async () => {
    const replay = createInkReplay("closing");
    const first = replay.begin();
    const draining = replay.mergeSources(first.target, async () => {
      await learningDocument.save("octos-learning-ink:v1:" + first.target, { strokes: 3 });
    });
    const next = replay.begin();
    await draining;
    expect(localStorage.getItem("octos-learning-ink-cumulative-run:v2:closing")).toBeNull();
    const merge = vi.fn(async () => {});
    await replay.mergeSources(next.target, merge);
    expect(merge.mock.calls).toEqual([[first.target]]);
    expect(replay.snapshot().source).toBeNull();
  });

  it("does not let an older merge complete a newer replay", () => {
    expect(isCurrentInkMergeCompletion(
      "lesson",
      "lesson:replay:1",
      "lesson:replay:1",
      "lesson:replay:2",
    )).toBe(false);
    expect(isCurrentInkMergeCompletion(
      "lesson:replay:1",
      "lesson:replay:2",
      "lesson:replay:1",
      "lesson:replay:2",
    )).toBe(true);
  });
});
