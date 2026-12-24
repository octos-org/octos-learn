import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGradingShow } from "./use-grading-show";
import { pagedFixture } from "./worksheet-fixture";
import type { WorksheetController } from "./use-worksheet";
import type { WorksheetItemStatus, WorksheetSubmission } from "./worksheet-contract";

type Part = Pick<WorksheetController, "worksheet" | "submission" | "phase" | "readingItems">;
const worksheet = pagedFixture();
const submitted = (results: Record<string, WorksheetItemStatus>): WorksheetSubmission => ({ submission_id: "sub-1", submitted_at: "", choices: {}, ink: { format: "octos.worksheet-ink", version: 1, strokes: [] }, grading: "open",
  results: Object.entries(results).map(([item_id, status]) => ({ item_id, status, revision: 1 })) });
const at = (phase: Part["phase"], submission: WorksheetSubmission | null = null, readingItems: string[] = []): Part => ({ worksheet, submission, phase, readingItems });
const watch = (first: Part, page = 0) => {
  const hook = renderHook(({ part, page, shown }: { part: Part; page: number; shown: boolean }) => useGradingShow(part, page, shown), { initialProps: { part: first, page, shown: true } });
  return { hook, to: (part: Part, where = page, shown = true) => hook.rerender({ part, page: where, shown }), states: () => Object.fromEntries(["w1", "w2", "q1", "q2"].map((id) => [id, hook.result.current.mark(id).state])), now: () => hook.result.current };
};
const ALL = { w1: "correct", w2: "incorrect", q1: "correct", q2: "correct" } as const;

describe("which marks are drawn, and when", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("has everything on the paper at once when a marked worksheet is opened again", () => {
    const { to, states, now } = watch(at("restoring"));
    to(at("submitted", submitted(ALL)));
    expect(new Set(Object.values(states()))).toEqual(new Set(["still"]));
    expect(now().score.state).toBe("still");
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(now().settled).toBeNull();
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
});
