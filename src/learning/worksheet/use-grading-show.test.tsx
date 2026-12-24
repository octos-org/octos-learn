import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGradingShow } from "./use-grading-show";
import { pagedFixture } from "./worksheet-fixture";
import type { WorksheetController } from "./use-worksheet";
import type { WorksheetItemStatus, WorksheetSubmission } from "./worksheet-contract";

type Part = Pick<WorksheetController, "worksheet" | "submission" | "phase" | "readingItems" | "corrections">;
const worksheet = pagedFixture();
const submitted = (results: Record<string, WorksheetItemStatus>): WorksheetSubmission => ({ submission_id: "sub-1", submitted_at: "", choices: {}, ink: { format: "octos.worksheet-ink", version: 1, strokes: [] }, grading: "open",
  results: Object.entries(results).map(([item_id, status]) => ({ item_id, status, revision: 1 })) });
const at = (phase: Part["phase"], submission: WorksheetSubmission | null = null, readingItems: string[] = [], corrections: Part["corrections"] = {}): Part => ({ worksheet, submission, phase, readingItems, corrections });
const watch = (first: Part, page = 0) => {
  const hook = renderHook(({ part, page, shown }: { part: Part; page: number; shown: boolean }) => useGradingShow(part, page, shown), { initialProps: { part: first, page, shown: true } });
  return { hook, to: (part: Part, where = page, shown = true) => hook.rerender({ part, page: where, shown }), states: () => Object.fromEntries(["w1", "w2", "q1", "q2"].map((id) => [id, hook.result.current.mark(id).state])), now: () => hook.result.current };
};
const ALL = { w1: "correct", w2: "incorrect", q1: "correct", q2: "correct" } as const;

describe("which marks are drawn, and when", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("holds a fresh batch and its score until the camera reaches its target", () => {
    const hook = renderHook(({ part, arrived }) => useGradingShow(part, 0, true, arrived),
      { initialProps: { part: at("answering"), arrived: true } });
    const part = at("submitted", submitted(ALL));
    hook.rerender({ part, arrived: false });
    act(() => vi.advanceTimersByTime(3000));
    expect(hook.result.current.mark("w1").state).toBe("waiting");
    expect(hook.result.current.score.state).toBe("waiting");
    expect(hook.result.current.busy).toBe(true);
    hook.rerender({ part, arrived: true });
    expect(hook.result.current.mark("w1")).toEqual({ state: "drawing", start: 0 });
  });
  it("has everything on the paper at once when a marked worksheet is opened again", () => {
    const { to, states, now } = watch(at("restoring"));
    to(at("submitted", submitted(ALL)));
    expect(new Set(Object.values(states()))).toEqual(new Set(["still"]));
    expect(now().score.state).toBe("still");
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(now().settled).toBeNull();
  });
  it("keeps a learner correction and the score visible even with lesson focus", () => {
    const { to, now } = watch(at("submitted", submitted(ALL)));
    const corrected = submitted({ ...ALL, w2: "correct" });
    corrected.results[1]!.source = "learner";
    to(at("submitted", corrected), 1, false);
    expect(now().mark("w2").state).toBe("drawing");
    expect(now().score.state).toBe("drawing");
    act(() => vi.advanceTimersByTime(1200));
    expect(now().score.state).not.toBe("waiting");
    act(() => vi.advanceTimersByTime(8000));
    to(at("submitted", corrected));
    expect([now().mark("w2").state, now().score.state, now().settled]).toEqual(["still", "still", null]);
  });

  it("reveals every visible page at reduced zoom without waiting for page navigation", () => {
    const hook = renderHook((part: Part) => useGradingShow(part, 0, false, true, [0, 1]), { initialProps: at("answering") });
    hook.rerender(at("submitted", submitted(ALL)));
    for (const id of Object.keys(ALL)) expect(hook.result.current.mark(id).state).toBe("drawing");
    expect(hook.result.current.score.state).toBe("drawing");
  });

  it("draws a page's marks once, in turn, when the learner is there, and then the mark out of 100", () => {
    const { to, states, now } = watch(at("answering"));
    to(at("submitting"));
    to(at("submitted", submitted(ALL)));
    expect(states()).toEqual({ w1: "drawing", w2: "drawing", q1: "waiting", q2: "waiting" });
    expect(now().mark("w2").start).toBeGreaterThan(now().mark("w1").start);
    expect(now().score.state).toBe("drawing");
    expect(now().settled).toBeNull();
    act(() => { vi.advanceTimersByTime(8000); });
    expect(states()).toEqual({ w1: "still", w2: "still", q1: "waiting", q2: "waiting" });
    expect(now().score.state).toBe("still");
    expect(now().settled).toBe(75);
    act(() => now().onSettledShown());
    expect(now().settled).toBeNull();
    to(at("submitted", submitted(ALL)), 1);
    expect(states()).toEqual({ w1: "still", w2: "still", q1: "drawing", q2: "drawing" });
    act(() => { vi.advanceTimersByTime(8000); });
    to(at("submitted", submitted(ALL)), 0);
    expect(new Set(Object.values(states()))).toEqual(new Set(["still"]));
    expect(now().settled).toBeNull();
  });
  it("waits with the mark out of 100 for the last question, also on a worksheet opened again", () => {
    const { to, states, now } = watch(at("restoring"), 1);
    to(at("submitted", submitted({ ...ALL, w2: "correct", q2: "unclear" })));
    expect(states().q2).toBe("still");
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBeNull();
    to(at("submitted", submitted({ ...ALL, w2: "correct" })));
    expect(states()).toEqual({ w1: "still", w2: "still", q1: "still", q2: "drawing" });
    expect(now().mark("q2").start).toBe(0);
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBe(100);
  });
  it("draws what was still being read when the worksheet was opened again", () => {
    const { to, states, now } = watch(at("restoring"));
    to(at("submitted", submitted({ ...ALL, w1: "pending" }), ["w1"]));
    expect(states().w2).toBe("still");
    to(at("submitted", submitted(ALL)));
    expect(states()).toEqual({ w1: "drawing", w2: "still", q1: "still", q2: "still" });
    expect(now().score.state).toBe("drawing");
  });
  it("keeps the moment for when the learner is at the worksheet, and does not bring it back once they have left", () => {
    const { to, states, now } = watch(at("answering"));
    to(at("submitted", submitted(ALL)), 0, false);
    expect(states().w1).toBe("waiting");
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(now().settled).toBeNull();
    to(at("submitted", submitted(ALL)));
    expect(states().w1).toBe("drawing");
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBe(75);
    to(at("submitted", submitted(ALL)), 0, false);
    to(at("submitted", submitted(ALL)));
    expect(now().settled).toBeNull();
    expect(now().score.state).toBe("still");
  });
  it("keeps each finished mark when the pages are turned quickly, and draws only what is left", () => {
    const { to, states } = watch(at("answering"));
    const all = at("submitted", submitted(ALL));
    to(all);
    // The first is done, the second is not.
    act(() => { vi.advanceTimersByTime(1150); });
    expect(states()).toMatchObject({ w1: "still", w2: "drawing" });
    to(all, 1);
    expect(states()).toMatchObject({ w1: "still", w2: "waiting", q1: "drawing", q2: "drawing" });
    to(all, 0);
    expect(states()).toMatchObject({ w1: "still", w2: "drawing", q1: "waiting" });
    act(() => { vi.advanceTimersByTime(1200); });
    expect(states()).toMatchObject({ w1: "still", w2: "still" });
  });
  it("goes on writing the mark out of 100 where it is, however often a page is turned", () => {
    const { to, now } = watch(at("answering"));
    const all = at("submitted", submitted(ALL));
    to(all);
    const { start, since } = now().score;
    let turned = 0;
    for (; now().settled === null && turned < 40; turned += 1) { act(() => { vi.advanceTimersByTime(300); }); to(all, turned % 3); if (now().settled === null) expect(now().score).toEqual({ state: "drawing", start, since }); }
    expect(turned * 300).toBeGreaterThan(1500);
    expect(turned * 300).toBeLessThan(6000);
    expect(now().settled).toBe(75);
  });
  it("speaks once of a mark that is not full, and once more should it become full", () => {
    const { to, now } = watch(at("answering"));
    const step = (change: Partial<Record<keyof typeof ALL, WorksheetItemStatus>>) => to(at("submitted", submitted({ ...ALL, ...change })));
    step({ q2: "incorrect" });
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBe(50);
    // Better, but not full: what was said of the old mark goes, and is not said again.
    step({});
    expect(now().settled).toBeNull();
    expect(now().score.state).toBe("drawing");
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().score.state).toBe("still");
    expect(now().settled).toBeNull();
    step({ w2: "correct" });
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBe(100);
    act(() => now().onSettledShown());
    step({ w2: "correct" });
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBeNull();
  });
  it("says nothing of a marked worksheet that is opened again and gets better, until it is full", () => {
    const { to, now } = watch(at("restoring"));
    to(at("submitted", submitted({ ...ALL, q2: "incorrect" })));
    to(at("submitted", submitted(ALL)));
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBeNull();
    to(at("submitted", submitted({ ...ALL, w2: "correct" })));
    act(() => { vi.advanceTimersByTime(8000); });
    expect(now().settled).toBe(100);
  });
  it("tells what was put right just now from what had been before", () => {
    const { to, now } = watch(at("restoring"));
    to(at("submitted", submitted(ALL), [], { w1: [0] }));
    to(at("submitted", submitted(ALL), [], { w1: [0], w2: [0] }));
    expect([now().justCorrected("w1"), now().justCorrected("w2")]).toEqual([false, true]);
    act(() => now().onCorrectionShown("w2"));
    expect(now().justCorrected("w2")).toBe(false);
  });
});
