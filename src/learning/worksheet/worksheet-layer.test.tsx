import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorksheetController } from "./use-worksheet";
import { submittedFixture, worksheetFixture } from "./worksheet-fixture";
import { WorksheetLayer } from "./worksheet-layer";

const controller = (change: Partial<WorksheetController> = {}): WorksheetController => ({
  owner: "alice", worksheet: worksheetFixture(), submission: null, frozenInk: null, phase: "answering", choices: { a: "x" }, activeItemId: "a", readingItems: [], problem: null, readerUnavailable: false, unreadableItemId: null, startedElsewhere: false,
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

describe("a marked worksheet", () => {
  afterEach(cleanup);
  const marked = (result: object, change: Partial<WorksheetController> = {}, row = false) => {
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending", ...result }]);
    if (row) Object.assign(worksheet!.items[1]!, { answer_format: "row", blanks: ["每人", "还剩"] });
    const confirm = vi.fn(async () => undefined);
    show("ready", { worksheet, submission, phase: "submitted", confirm, ...change });
    return { confirm };
  };
  it("shows what was read beside a wrong answer, and one press opens it to be put right", async () => {
    const { confirm } = marked({ status: "incorrect", source: "recognition", recognized_text: "47", revision: 2, explanation: "50 - 8 = 42。" });
    expect(screen.getByText("我看到的是：47")).toBeTruthy();
    expect(screen.getByTestId("worksheet-explanation-b").textContent).toBe("50 - 8 = 42。");
    fireEvent.click(screen.getByTestId("worksheet-misread-b"));
    const input = screen.getByRole("textbox");
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "就是它" }));
    expect(confirm).toHaveBeenCalledWith("b", ["42"]);
  });
  it("offers no correction for what the learner said themselves", () => {
    marked({ status: "incorrect", source: "learner", recognized_text: "47", revision: 3 });
    expect(screen.queryByTestId("worksheet-misread-b")).toBeNull();
  });
  it("asks for every blank of a row", () => {
    const { confirm } = marked({ status: "unclear", recognized_texts: ["3", "2"], confidence: "medium" }, {}, true);
    const [first, second] = screen.getAllByRole("textbox") as HTMLInputElement[];
    expect([first!.value, second!.value]).toEqual(["3", "2"]);
    fireEvent.change(second!, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "就是它" })).toHaveProperty("disabled", true);
    fireEvent.change(second!, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "就是它" }));
    expect(confirm).toHaveBeenCalledWith("b", ["3", "1"]);
  });
  it("lets the learner type when the model cannot read, and does not offer another look", () => {
    marked({ status: "service_error" }, { readerUnavailable: true });
    expect(screen.getByText(/看不了手写/u)).toBeTruthy();
    expect(screen.getByRole("textbox")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "再看一次" })).toBeNull();
  });
  it("says how each part went once all of it is settled, and how much is left before that", () => {
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "incorrect", source: "learner" }]);
    const mark = () => screen.getByTestId("worksheet-score").textContent;
    show("ready", { worksheet, submission, phase: "submitted" });
    expect(mark()).toBe("答对 1/2 题");
    cleanup();
    worksheet!.sections = [{ section_id: "warm_up", title: "热身", bbox: { x: 20, y: 100, width: 960, height: 44 } }, { section_id: "main", title: "正卷", bbox: { x: 20, y: 330, width: 960, height: 44 } }];
    Object.assign(worksheet!.items[0]!, { section_id: "warm_up", label: "热身 1" });
    worksheet!.items[1]!.section_id = "main";
    show("ready", { worksheet, submission, phase: "submitted" });
    expect(mark()).toBe("热身 1/1 · 正卷 0/1");
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["热身", "正卷"]);
    cleanup();
    const open = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "unclear" }]);
    show("ready", { ...open, phase: "submitted" });
    expect(mark()).toBe("还有 1 题要你确认");
  });
});
