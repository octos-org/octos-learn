import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorksheetController } from "./use-worksheet";
import { worksheetFixture } from "./worksheet-fixture";
import { WorksheetLayer } from "./worksheet-layer";

const controller = (change: Partial<WorksheetController> = {}): WorksheetController => ({
  owner: "alice", worksheet: worksheetFixture(), submission: null, frozenInk: null, phase: "answering", choices: { a: "x" }, activeItemId: "a", readingItems: [], problem: null, unreadableItemId: null, startedElsewhere: false,
  choose: vi.fn(), activate: vi.fn(), submit: vi.fn(), retry: vi.fn(), confirm: vi.fn(), linkLesson: vi.fn(), ...change,
});
function show(ink: "restoring" | "ready" | "failed", change?: Partial<WorksheetController>) {
  const onSubmit = vi.fn(async () => undefined), onRetryInk = vi.fn();
  render(<WorksheetLayer controller={controller(change)} writing ink={ink} onRetryInk={onRetryInk} answered={["b"]} refused={false} lessons={{}} explainDisabled={false}
    onShowItem={vi.fn()} onSubmit={onSubmit} onExplain={vi.fn()} onViewLesson={vi.fn()} />);
  return { onSubmit, onRetryInk };
}

describe("handing in a worksheet", () => {
  afterEach(cleanup);
  it("is not offered until the saved ink is back", () => {
    show("restoring");
    expect(screen.queryByTestId("worksheet-submit")).toBeNull();
  });
  it("offers to open the ink again when that failed", () => {
    const { onRetryInk } = show("failed");
    expect(screen.queryByTestId("worksheet-submit")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetryInk).toHaveBeenCalledTimes(1);
  });
  it("can be done again after a refusal, with the reason shown", () => {
    const { onSubmit } = show("ready", { problem: "too_large" });
    expect(screen.getByText(/写得太多/u)).toBeTruthy();
    fireEvent.click(screen.getByTestId("worksheet-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
