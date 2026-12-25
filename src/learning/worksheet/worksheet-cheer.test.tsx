import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/i18n";
import { redPenOf } from "./red-pen";
import { inkFixture, submittedFixture } from "./worksheet-fixture";
import type { WorksheetController } from "./use-worksheet";
import type { WorksheetItemStatus } from "./worksheet-contract";
import { WorksheetCheer } from "./worksheet-cheer";
import { WorksheetView } from "./worksheet-layer";

const cheer = () => screen.queryByTestId("worksheet-cheer");
describe("the word from the teacher", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("gives a full mark all of its time, also when it comes while an earlier word is still there", () => {
    const host = document.body.appendChild(document.createElement("div")), nothing = () => undefined;
    const at = (phase: WorksheetController["phase"], b?: WorksheetItemStatus): WorksheetController => {
      const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: b ?? "pending" }]);
      return { owner: "alice", worksheet, submission: b ? submission : null, frozenInk: inkFixture(), phase, choices: { a: "x" }, activeItemId: "a", readingItems: [], problem: null, readerUnavailable: false, unreadableItemId: null, startedElsewhere: false, corrections: {}, opening: false, refresh: async () => null,
        confirmingItems: [], choose: vi.fn(), activate: vi.fn(), submit: vi.fn(), retry: vi.fn(), confirm: vi.fn(), linkLesson: vi.fn(), latestSubmission: () => b ? submission : null };
    };
    const view = (controller: WorksheetController) => <WorksheetView host={host} page={0} isAtPage={() => true} shown controller={controller} ink="ready" answered={["b"]} lessons={{}} explainDisabled={false}
      onSubmit={async () => undefined} onRetryInk={nothing} onTurn={nothing} onShowItem={nothing} onNext={nothing} onExplain={nothing} onViewLesson={nothing} />;
    const { rerender } = render(view(at("answering")));
    rerender(view(at("submitted", "incorrect")));
    const until = (percent: string) => { for (let waited = 0; waited < 10_000; waited += 50) { if (cheer()?.dataset.percent === percent) return; act(() => { vi.advanceTimersByTime(50); }); } throw new Error(`no word on ${percent}`); };
    until("50");
    // Nearly over when the answer is put right, so that its end falls into the time of the next one.
    act(() => { vi.advanceTimersByTime(3000); });
    expect(cheer()).not.toBeNull();
    rerender(view(at("submitted", "correct")));
    expect(cheer()).toBeNull();
    until("100");
    act(() => { vi.advanceTimersByTime(5100); });
    expect(cheer()!.className).toBe("worksheet-cheer is-full");
    expect(screen.getByTestId("worksheet-confetti")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(200); });
    expect(cheer()!.className).toContain("is-leaving");
    act(() => { vi.advanceTimersByTime(400); });
    expect(cheer()).toBeNull();
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(cheer()).toBeNull();
    host.remove();
  });
  it("gives the mark as this language writes it", () => {
    const heading = () => screen.getByTestId("worksheet-cheer").querySelector("b")!.textContent;
    render(<WorksheetCheer percent={100} pen={redPenOf("alan")} onDone={vi.fn()} />);
    expect(heading()).toMatch(/ · 100分$/u);
    cleanup();
    setLocale("en-US");
    try {
      render(<WorksheetCheer percent={100} pen={redPenOf("alan")} onDone={vi.fn()} />);
      expect(heading()).toMatch(/ · 100%$/u);
      expect(cheer()!.textContent).not.toMatch(/\p{Script=Han}/u);
    } finally { setLocale("zh-CN"); }
  });
});
