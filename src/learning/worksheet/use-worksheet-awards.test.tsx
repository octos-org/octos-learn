import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { awardsHeld } from "../academy/award-events";
import { useWorksheetAwards } from "./use-worksheet-awards";
import type { GradingShow } from "./use-grading-show";
import { useGradingShow } from "./use-grading-show";
import type { WorksheetController } from "./use-worksheet";
import { pagedFixture } from "./worksheet-fixture";
import type { WorksheetItemStatus, WorksheetSubmission } from "./worksheet-contract";

const { achievements } = vi.hoisted(() => ({ achievements: vi.fn(async () => undefined) }));
vi.mock("../history/history-api", () => ({ openHistoryApi: async () => ({ achievements }) }));

type Part = Pick<WorksheetController, "worksheet" | "submission" | "phase" | "readingItems" | "corrections">;
const worksheet = pagedFixture();
const at = (phase: Part["phase"], q2?: WorksheetItemStatus): Part => ({ worksheet, phase, readingItems: [], corrections: {}, submission: !q2 ? null : { submission_id: "sub-1", submitted_at: "", choices: {}, ink: { format: "octos.worksheet-ink", version: 1, strokes: [] }, grading: "open",
  results: ["w1", "w2", "q1", "q2"].map((item_id) => ({ item_id, status: item_id === "q2" ? q2 : "correct", revision: 1 })) } satisfies WorksheetSubmission });
const watch = (first: Part) => {
  let show!: GradingShow;
  const hook = renderHook(({ part, shown }: { part: Part; shown: boolean }) => { show = useGradingShow(part, 2, shown); useWorksheetAwards(part, show, shown); }, { initialProps: { part: first, shown: true } });
  return { hook, to: async (part: Part, shown = true) => { hook.rerender({ part, shown }); await act(async () => { await vi.advanceTimersByTimeAsync(0); }); }, show: () => show };
};

describe("awards for a worksheet", () => {
  beforeEach(() => { vi.useFakeTimers(); localStorage.setItem("octos_session_token", "token"); achievements.mockClear(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); });

  it("are asked for as soon as the mark is known, and shown once the marks and the teacher's word have had their turn", async () => {
    const { hook, to, show } = watch(at("answering"));
    expect(awardsHeld()).toBe(true);
    await to(at("submitting"));
    await to(at("submitted", "pending"));
    expect([awardsHeld(), achievements.mock.calls.length]).toEqual([true, 0]);
    await to(at("submitted", "correct"));
    expect([awardsHeld(), achievements.mock.calls.length]).toEqual([true, 1]);
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect([show().settled, awardsHeld()]).toEqual([100, true]);
    act(() => show().onSettledShown());
    expect([awardsHeld(), achievements.mock.calls.length]).toEqual([false, 1]);
    hook.unmount();
  });
  it("wait for a question that was put right, and are asked for again when the mark is better", async () => {
    const { to, show } = watch(at("restoring"));
    await to(at("submitted", "incorrect"));
    // Marked before the board was opened: nothing new, nothing to wait for.
    expect([awardsHeld(), achievements.mock.calls.length]).toEqual([false, 0]);
    await to(at("submitted", "correct"));
    expect([awardsHeld(), achievements.mock.calls.length]).toEqual([true, 1]);
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    act(() => show().onSettledShown());
    expect(awardsHeld()).toBe(false);
  });
  it("keeps the new visit's hold when the previous view of the same worksheet closes", () => {
    const previous = watch(at("answering"));
    const current = watch(at("answering"));
    previous.hook.unmount();
    expect(awardsHeld()).toBe(true);
    current.hook.unmount();
    expect(awardsHeld()).toBe(false);
  });
  it("are not held up by a worksheet the learner has left", async () => {
    const { hook, to } = watch(at("answering"));
    await to(at("answering"), false);
    expect(awardsHeld()).toBe(false);
    await to(at("answering"));
    expect(awardsHeld()).toBe(true);
    hook.unmount();
    expect(awardsHeld()).toBe(false);
  });
});
