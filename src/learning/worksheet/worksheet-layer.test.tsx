import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { awardsHeld } from "../academy/award-events";
import { useWorksheet, type WorksheetController } from "./use-worksheet";
import type { WorksheetCamera } from "./use-arrival";
import type { WorksheetApi } from "./worksheet-api";
import { inkFixture, pagedFixture, submittedFixture, worksheetFixture } from "./worksheet-fixture";
import type { WorksheetItemResult, WorksheetState } from "./worksheet-contract";
import { partitionInk, visiblePages } from "./worksheet-window";
import { WorksheetView } from "./worksheet-layer";

const controller = (change: Partial<WorksheetController> = {}): WorksheetController => ({
  owner: "alice", worksheet: worksheetFixture(), submission: null, frozenInk: null, phase: "answering", choices: { a: "x" }, activeItemId: "a", readingItems: [], problem: null, readerUnavailable: false, unreadableItemId: null, startedElsewhere: false, corrections: {}, opening: false, refresh: async () => null,
  confirmingItems: [], choose: vi.fn(), activate: vi.fn(), submit: vi.fn(), retry: vi.fn(), confirm: vi.fn(), linkLesson: vi.fn(), latestSubmission: () => change.submission ?? null, ...change,
});
function show(ink: "restoring" | "ready" | "failed", change?: Partial<WorksheetController>, props: Partial<Parameters<typeof WorksheetView>[0]> = {}) {
  const calls = { onSubmit: vi.fn(async () => undefined), onRetryInk: vi.fn(), onTurn: vi.fn(), onShowItem: vi.fn(), onNext: vi.fn(), onExplain: vi.fn(), onViewLesson: vi.fn(), onSheet: vi.fn() };
  const host = document.body.appendChild(document.createElement("div"));
  const { unmount } = render(<WorksheetView host={host} page={0} isAtPage={() => true} shown controller={controller(change)} ink={ink} answered={["b"]} lessons={{}} explainDisabled={false} {...calls} {...props} />);
  return { ...calls, unmount };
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
  it.each(["incorrect", "unanswered"])("reveals the %s answer locally and hides it again", status => {
    marked({ status, expected_answer: "每人：6，还剩：2", revision: 2 }, {}, true);
    const answer = "正确答案：每人：6，还剩：2";
    expect(screen.queryByText(answer)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "查看答案" }));
    expect(screen.getByText(answer)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "收起答案" }));
    expect(screen.queryByText(answer)).toBeNull();
  });
  it.each(["correct", "pending", "unclear", "service_error"])("never offers the answer for %s", status => {
    marked({ status, expected_answer: "42" });
    expect(screen.queryByRole("button", { name: "查看答案" })).toBeNull();
  });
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
  it("has the marks, the mark out of 100 and what was put right on a worksheet without pages as well", () => {
    const start = vi.fn();
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "correct", source: "learner", recognized_text: "42" }]);
    show("ready", { worksheet, submission, phase: "submitted", frozenInk: submission!.ink, corrections: { b: [0] } }, { again: { start, busy: false } });
    expect(screen.getByTestId("worksheet-percent").textContent).toBe("100分");
    expect(document.querySelectorAll(".learning-worksheet-mark[data-mark='right']")).toHaveLength(2);
    expect(screen.getByTestId("worksheet-corrected-b-0").querySelector("svg")!.getAttribute("aria-label")).toBe("42");
    expect(document.querySelector(".learning-worksheet-ink > g > g")!.hasAttribute("data-corrected")).toBe(true);
    fireEvent.click(screen.getByTestId("worksheet-again"));
    expect(start).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("worksheet-cheer")).toBeNull();
  });
  it("circles a mistake below the label of an answer put right, without pages as well", () => {
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "incorrect", source: "learner", recognized_text: "42" }]);
    show("ready", { worksheet, submission, phase: "submitted", corrections: { b: [0] } });
    expect(document.querySelector("[data-testid='worksheet-item-b'] [data-mark='wrong'] [data-loop]")!.getAttribute("transform")).toBe("translate(0 27)");
  });
  it("circles the choices of a question nobody answered, without pages as well", () => {
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "unanswered" }, { item_id: "b", status: "correct" }]);
    show("ready", { worksheet, submission, phase: "submitted", choices: {} });
    const mark = document.querySelector<SVGElement>("[data-testid='worksheet-item-a'] .learning-worksheet-choices > .learning-worksheet-mark")!;
    expect([mark.dataset.mark, mark.getAttribute("aria-label"), mark.style.width, mark.style.left]).toEqual(["wrong", "还没有作答", "912px", "24px"]);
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

describe("a worksheet of pages", () => {
  afterEach(cleanup);
  const answering = (props: Partial<Parameters<typeof WorksheetView>[0]> = {}, change: Partial<WorksheetController> = {}) => show("ready", { worksheet: pagedFixture(), choices: {}, activeItemId: "w1", ...change }, { answered: ["w1", "w2", "q2"], ...props });
  const marked = (results: Omit<WorksheetItemResult, "revision">[], change: Partial<WorksheetController> = {}, props: Partial<Parameters<typeof WorksheetView>[0]> = {}, sheet: object = {}, tower_cleared?: number) => {
    const submission: WorksheetState["submission"] = { submission_id: "sub-1", submitted_at: "2026-12-01T00:01:00.000Z", choices: { q1: "x" }, ink: inkFixture(["s1", "w1", "answer"]), results: results.map((result) => ({ revision: 2, ...result })), grading: "open", ...(tower_cleared === undefined ? {} : { tower_cleared }) };
    const confirm = vi.fn(async () => undefined);
    return { confirm, ...show("ready", { worksheet: { ...pagedFixture(), ...sheet }, submission, refresh: async () => () => submission, phase: "submitted", choices: submission.choices, confirm, ...change }, props) };
  };
  const right = (...ids: string[]) => ids.map((item_id) => ({ item_id, status: "correct" as const }));
  const line = (id: string) => screen.queryByTestId(`worksheet-result-${id}`);

  it("opens a paged answer without launching a lesson or moving the board", () => {
    const actions = marked([{ item_id: "w1", status: "incorrect", expected_answer: "42" }, ...right("w2", "q1", "q2")]);
    fireEvent.click(screen.getByRole("button", { name: "查看答案" }));
    expect(screen.getByText("正确答案：42")).toBeTruthy();
    for (const callback of [actions.onExplain, actions.onViewLesson, actions.onShowItem, actions.onTurn]) {
      expect(callback).not.toHaveBeenCalled();
    }
  });

  it("never prints a malformed numeric diagram as part of the prompt", () => {
    for (const worksheet of [pagedFixture(), worksheetFixture()]) {
      const item = worksheet.items.at(-1)!;
      Object.assign(item, { diagram: 0 });
      const { unmount } = show("ready", { worksheet }, { page: worksheet.pages ? 1 : 0 });
      const prompt = screen.getByTestId(`worksheet-item-${item.item_id}`).querySelector(".learning-worksheet-prompt")!;
      expect(prompt.textContent).toBe(item.label + item.prompt);
      expect(prompt.classList.contains("has-diagram")).toBe(false);
      unmount();
    }
  });

  it("keeps diagrams inside the prompt and out of writing areas on both kinds of sheet", () => {
    for (const worksheet of [pagedFixture(), worksheetFixture()]) {
      const item = worksheet.items.at(-1)!;
      item.diagram = { kind: "clock", hour: 7, minute: 40 };
      const { unmount } = show("ready", { worksheet }, { page: worksheet.pages ? 1 : 0 });
      const article = screen.getByTestId(`worksheet-item-${item.item_id}`);
      const prompt = article.querySelector<HTMLElement>(".learning-worksheet-prompt")!;
      expect(prompt.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 120 120");
      expect(article.querySelector(".learning-worksheet-box svg")).toBeNull();
      expect(document.querySelectorAll(".learning-worksheet-diagram")).toHaveLength(1);
      if (worksheet.pages) {
        expect(prompt.classList.contains("has-diagram")).toBe(true);
        expect([prompt.style.width, prompt.style.height]).toEqual(["322px", "146px"]);
      }
      unmount();
    }
  });

  it("is turned from its bar, and handed in on the last page, after a warning when something is open", () => {
    const first = answering();
    expect(screen.getByTestId("worksheet-page").textContent).toBe("第 1 / 3 页");
    expect(screen.getByTestId("worksheet-previous-page")).toHaveProperty("disabled", true);
    expect(screen.queryByTestId("worksheet-submit")).toBeNull();
    fireEvent.click(screen.getByTestId("worksheet-next-page"));
    expect(first.onTurn).toHaveBeenCalledWith(1);
    cleanup();
    const last = answering({ page: 2 });
    fireEvent.click(screen.getByTestId("worksheet-previous-page"));
    expect(last.onTurn).toHaveBeenCalledWith(1);
    // The second press of a double press on "next", which was in the same place.
    fireEvent.click(screen.getByTestId("worksheet-submit"), { detail: 2 });
    expect(screen.getByTestId("worksheet-overview").textContent).toContain("交卷前看一看");
    fireEvent.click(screen.getByTestId("worksheet-submit"), { detail: 1 });
    expect(screen.getByTestId("worksheet-overview").textContent).toContain("还有 1 题没有答案");
    expect(last.onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("worksheet-submit"), { detail: 1 });
    expect(last.onSubmit).toHaveBeenCalledTimes(1);
  });
  it("is not handed in by a quick second tap on the button that led to the last page", () => {
    vi.useFakeTimers();
    try {
      const host = document.body.appendChild(document.createElement("div")), onSubmit = vi.fn(async () => undefined), onTurn = vi.fn();
      let there = false;
      const frame: import("octos-lesson-language/web-runtime").CameraSnapshot = { camera: { panX: 0, panY: 0, scale: 1 }, viewport: new DOMRect(0, 0, 960, 540), settled: true };
      let settle = () => {};
      const camera = {
        getCameraSnapshot: () => frame,
        subscribeCamera: () => () => {},
        subscribeCameraSettled: (listener: (snapshot: typeof frame) => void) => {
          settle = () => listener(frame);
          return () => {};
        },
      };
      const isAtPage = () => there;
      const reads = vi.spyOn(host, "getBoundingClientRect");
      const view = (page: number) => <WorksheetView host={host} camera={camera} page={page} isAtPage={isAtPage} shown controller={controller({ worksheet: pagedFixture(), choices: { q1: "x" } })} ink="ready" answered={["w1", "w2", "q2"]} lessons={{}} explainDisabled={false}
        onSubmit={onSubmit} onRetryInk={vi.fn()} onTurn={onTurn} onShowItem={vi.fn()} onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
      const { rerender } = render(view(1)), submit = () => fireEvent.click(screen.getByTestId("worksheet-submit"), { detail: 1 });
      fireEvent.click(screen.getByTestId("worksheet-next-page"), { detail: 1 });
      expect(onTurn).toHaveBeenCalledWith(2);
      rerender(view(2));
      submit();
      act(() => { vi.advanceTimersByTime(400); });
      submit();
      // Still moving after the usual time.
      act(() => { vi.advanceTimersByTime(1200); });
      submit();
      expect(onSubmit).not.toHaveBeenCalled();
      // Stopped on the way, by a finger that lies on the board.
      act(() => { vi.advanceTimersByTime(3000); });
      submit();
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.getByTestId("worksheet-submit")).toHaveProperty("disabled", true);
      expect(reads).not.toHaveBeenCalled();
      there = true;
      act(() => settle());
      submit();
      expect(onSubmit).toHaveBeenCalledTimes(1);
      // There and back again: once more it waits.
      rerender(view(1)); rerender(view(2));
      expect(screen.getByTestId("worksheet-submit")).toHaveProperty("disabled", true);
    } finally { vi.useRealTimers(); }
  });
  it("resumes hand-in and grading on a stationary release outside a box without a movement callback", async () => {
    vi.useFakeTimers();
    try {
      const host = document.body.appendChild(document.createElement("div"));
      const worksheet = pagedFixture(), onSubmit = vi.fn(async () => undefined);
      const listeners = new Set<Parameters<WorksheetCamera["subscribeCamera"]>[0]>();
      const snapshot = (settled: boolean, panX = 0) => ({
        camera: { panX, panY: 0, scale: 1 }, viewport: new DOMRect(0, 0, 960, 540), settled,
      });
      let frame = snapshot(true);
      const camera: WorksheetCamera = {
        getCameraSnapshot: () => frame,
        subscribeCamera(listener) {
          listeners.add(listener);
          listener(frame.camera, frame);
          return () => listeners.delete(listener);
        },
        subscribeCameraSettled: () => () => {},
      };
      const press = (settled: boolean, panX = 0) => act(() => {
        frame = snapshot(settled, panX);
        listeners.forEach((listener) => listener(frame.camera, frame));
      });
      const view = (page: number, change: Partial<WorksheetController> = {}) =>
        <WorksheetView host={host} camera={camera} page={page} isAtPage={(_, f) => f.camera.panX === 0}
          shown controller={controller({ worksheet, choices: { q1: "x" }, ...change })} ink="ready" answered={["w1", "w2", "q2"]}
          lessons={{}} explainDisabled={false} onSubmit={onSubmit} onRetryInk={vi.fn()} onTurn={vi.fn()} onShowItem={vi.fn()}
          onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
      const { rerender } = render(view(1));
      rerender(view(2));
      const submit = screen.getByTestId("worksheet-submit");
      press(false); press(true);
      act(() => vi.advanceTimersByTime(699));
      expect(submit).toHaveProperty("disabled", true);
      act(() => vi.advanceTimersByTime(1));
      expect(submit).toHaveProperty("disabled", false);
      press(false); press(true, 20);
      expect(submit).toHaveProperty("disabled", true);
      press(false); press(true);
      await act(async () => { fireEvent.click(submit); });
      expect(onSubmit).toHaveBeenCalledOnce();

      const { submission } = submittedFixture(right("w1", "w2", "q1", "q2"));
      rerender(view(0, { phase: "submitted", submission }));
      const mark = () => screen.getByTestId("worksheet-item-w1").querySelector("[data-pen-state]")?.getAttribute("data-pen-state");
      expect(mark()).toBe("drawing");
      press(false);
      expect(mark()).toBe("waiting");
      press(true);
      expect(mark()).toBe("drawing");
      act(() => vi.advanceTimersByTime(1500));
      expect(mark()).toBe("still");
    } finally { vi.useRealTimers(); }
  });
  it("has no bar at a lesson, and cannot be handed in before the saved ink is back", () => {
    answering({ shown: false });
    expect(screen.queryByTestId("worksheet-pager")).toBeNull();
    cleanup();
    const { onRetryInk } = show("failed", { worksheet: pagedFixture() }, { page: 2 });
    expect(screen.getByTestId("worksheet-submit")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getAllByRole("button", { name: "重试" })[0]!);
    expect(onRetryInk).toHaveBeenCalledTimes(1);
  });
  it("shows at a glance what is answered, and leads to any question", () => {
    const { onShowItem } = answering({ page: 2 });
    expect(["w1", "w2", "q1", "q2"].map((id) => screen.getByTestId(`worksheet-go-${id}`).dataset.state)).toEqual(["done", "done", "missing", "done"]);
    fireEvent.click(screen.getByRole("button", { name: "第 1 题 还没有答案" }));
    expect(onShowItem).toHaveBeenCalledWith("q1");
  });
  it("has a scratch box beside a choice", () => {
    answering();
    expect(screen.getByTestId("worksheet-scratch-q1")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "选一个" })).toBeTruthy();
  });
  it("offers explanations for right and wrong answers and waits for uncertain readings", () => {
    const { onExplain } = marked([...right("w1", "q1"), { item_id: "w2", status: "incorrect", source: "recognition", recognized_text: "90" }, { item_id: "q2", status: "unclear" }]);
    fireEvent.click(screen.getByTestId("worksheet-explain-w1"));
    expect(onExplain).toHaveBeenCalledWith("w1");
    expect(line("w2")!.textContent).toBe("老师看到的是90改一下讲解这道题更多此类练习");
    // Nothing to explain before the learner has said what it is.
    expect(line("q2")!.textContent).toBe("老师没看清改一下");
    expect(screen.getAllByRole("img", { name: "答对了" })).toHaveLength(2);
    expect(screen.getByRole("radio", { checked: true }).querySelector("svg")).toBeTruthy();
    fireEvent.click(screen.getByTestId("worksheet-explain-w2"));
    expect(onExplain).toHaveBeenCalledWith("w2");
    expect(screen.getAllByText("还有 1 题要你确认")).toHaveLength(3);
    expect(screen.queryByTestId("worksheet-percent")).toBeNull();
    expect(screen.getByTestId("worksheet-go-w2").dataset.state).toBe("incorrect");
  });
  it("opens the correction over the scratch box, away from the answer, and closes it again", () => {
    const { confirm } = marked([...right("w1", "q1", "q2"), { item_id: "w2", status: "incorrect", source: "recognition", recognized_text: "90" }]);
    fireEvent.click(screen.getByTestId("worksheet-misread-w2"));
    const popover = screen.getByRole("dialog"), scratch = screen.getByTestId("worksheet-scratch-w2"), answer = screen.getByTestId("worksheet-answer-w2");
    expect([popover.style.left, popover.style.top, popover.style.width]).toEqual([scratch.style.left, scratch.style.top, scratch.style.width]);
    expect(parseFloat(answer.style.left) + parseFloat(answer.style.width)).toBeLessThanOrEqual(parseFloat(popover.style.left));
    fireEvent.click(screen.getByRole("button", { name: "不改了" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("worksheet-misread-w2"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "56" } });
    fireEvent.click(screen.getByRole("button", { name: "就是它" }));
    expect(confirm).toHaveBeenCalledWith("w2", ["56"]);
  });
  it("takes a reading that was not sure with one press, for a row as well", () => {
    const { confirm } = marked([...right("w1", "w2", "q1"), { item_id: "q2", status: "unclear", recognized_texts: ["6", "1"], confidence: "medium" }]);
    expect(line("q2")!.textContent).toContain("每人 6，还剩 1");
    fireEvent.click(screen.getByTestId("worksheet-accept-q2"));
    expect(confirm).toHaveBeenCalledWith("q2", ["6", "1"]);
  });
  it("lets the learner type when nothing can read it, and look again when that merely failed", () => {
    const retry = vi.fn(async () => undefined);
    marked([...right("w1", "w2", "q1"), { item_id: "q2", status: "service_error" }], { retry });
    fireEvent.click(screen.getByRole("button", { name: "再看一次" }));
    expect(retry).toHaveBeenCalledWith("q2");
    cleanup();
    marked([...right("w1", "w2", "q1"), { item_id: "q2", status: "service_error" }], { readerUnavailable: true });
    expect(line("q2")!.textContent).toContain("老师看不了手写");
    expect(screen.queryByRole("button", { name: "再看一次" })).toBeNull();
    fireEvent.click(screen.getByTestId("worksheet-misread-q2"));
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
  });
  it("gives the mark out of 100 with how each part went, and what comes next on the last page", () => {
    marked([...right("w1", "w2", "q1"), { item_id: "q2", status: "incorrect", source: "learner", recognized_texts: ["1", "1"] }], {}, { page: 2, again: { start: vi.fn(), busy: false }, endAction: <button type="button">再来</button> });
    expect(screen.getByTestId("worksheet-percent").textContent).toBe("75分");
    expect(screen.getByTestId("worksheet-score").textContent).toBe("热身 2/2 · 正卷 1/2");
    expect(line("q2")!.textContent).toBe("你写的是每人 1，还剩 1讲解这道题更多此类练习");
    expect(screen.getByRole("button", { name: "再来" })).toBeTruthy();
    expect(screen.queryByTestId("worksheet-submit")).toBeNull();
  });
  it("offers another worksheet on every page once it is marked, and not before", () => {
    const start = vi.fn(), again = { start, busy: false };
    marked([...right("w1", "w2", "q1"), { item_id: "q2", status: "unclear" }], {}, { page: 2, again });
    expect(screen.queryByTestId("worksheet-again")).toBeNull();
    expect(screen.queryByTestId("worksheet-again-overview")).toBeNull();
    for (const page of [0, 1, 2]) {
      cleanup();
      marked(right("w1", "w2", "q1", "q2"), {}, { page, again });
      fireEvent.click(screen.getByTestId("worksheet-again"));
      // The buttons that turn the page keep their places, so a quick second press does something else nowhere.
      expect(screen.getByTestId("worksheet-next-page")).toHaveProperty("disabled", page === 2);
    }
    fireEvent.click(screen.getByTestId("worksheet-again-overview"));
    expect(start).toHaveBeenCalledTimes(4);
    cleanup();
    marked(right("w1", "w2", "q1", "q2"), {}, { page: 0, again: { start, busy: true } });
    expect(screen.getByTestId("worksheet-again")).toHaveProperty("disabled", true);
  });
  it("offers more like it beside every wrong question, and beside no other", () => {
    const { onSheet } = marked([...right("w1"), { item_id: "w2", status: "incorrect", source: "recognition", recognized_text: "7" }, { item_id: "q1", status: "unanswered" }, { item_id: "q2", status: "unclear" }]);
    expect(["w1", "w2", "q1", "q2"].filter((id) => screen.queryByTestId(`worksheet-drill-${id}`))).toEqual(["w2", "q1"]);
    fireEvent.click(screen.getByTestId("worksheet-drill-w2"));
    expect(onSheet).toHaveBeenCalledExactlyOnceWith({ mode: "drill", source_worksheet_id: pagedFixture().worksheet_id, source_item_id: "w2" });
  });
  it("leads up the tower after a high mark, one floor at a time, and asks a floor again that was not cleared", async () => {
    const again = { start: vi.fn(), busy: false }, all = ["w1", "w2", "q1", "q2"], wrong = [...right("w1", "w2", "q1"), { item_id: "q2", status: "incorrect" as const }];
    const climb = async (results: Parameters<typeof marked>[0], sheet: object, tower_cleared: number | undefined) => {
      cleanup();
      const { onSheet } = marked(results, {}, { page: 2, again }, sheet, tower_cleared), button = screen.queryByTestId("worksheet-climb");
      expect(screen.queryByTestId("worksheet-climb-overview")?.textContent).toBe(button?.textContent);
      expect(screen.getByTestId("worksheet-again")).toBeTruthy();
      if (button) await act(async () => { fireEvent.click(button); });
      return [button?.textContent, onSheet.mock.calls[0]?.[0]];
    };
    expect(await climb(right(...all), {}, 0)).toEqual(["挑战更难一层", { mode: "tower", tower_floor: 1 }]);
    expect(await climb(right(...all), {}, 4)).toEqual(["挑战第 5 层", { mode: "tower", tower_floor: 5 }]);
    expect(await climb(wrong, {}, 4)).toEqual([undefined, undefined]);
    expect(await climb(right(...all), { mode: "tower", tower_floor: 2 }, 2)).toEqual(["继续挑战第 3 层", { mode: "tower", tower_floor: 3 }]);
    expect(await climb(wrong, { mode: "tower", tower_floor: 2 }, 1)).toEqual(["再闯第 2 层", { mode: "tower", tower_floor: 2 }]);
    // Practice on a mistake leads back to ordinary sheets; a service from before the tower offers none.
    expect(await climb(right(...all), { mode: "drill" }, 0)).toEqual([undefined, undefined]);
    expect(await climb(right(...all), {}, undefined)).toEqual([undefined, undefined]);
    // A board further down was deleted: the way on starts from what is still cleared.
    expect(await climb(wrong, { mode: "tower", tower_floor: 3 }, 1)).toEqual(["挑战第 2 层", { mode: "tower", tower_floor: 2 }]);
    expect(await climb(wrong, { mode: "tower", tower_floor: 3 }, 0)).toEqual(["挑战第 1 层", { mode: "tower", tower_floor: 1 }]);
    expect(await climb(right(...all), { mode: "tower", tower_floor: 3 }, 3)).toEqual(["继续挑战第 4 层", { mode: "tower", tower_floor: 4 }]);
  });
  it("asks how far the account is before it goes up, and when the page is seen again", async () => {
    const again = { start: vi.fn(), busy: false, failed: false }, all = ["w1", "w2", "q1", "q2"], sheet = { mode: "tower", tower_floor: 3 };
    let answer!: (now: WorksheetState["submission"]) => void;
    const refresh = vi.fn(() => new Promise<() => WorksheetState["submission"]>((resolve) => { answer = (now) => resolve(() => now); }));
    const results = [...right("w1", "w2", "q1"), { item_id: "q2", status: "incorrect" as const }];
    const { onSheet } = marked(results, { refresh }, { page: 2, again }, sheet, 2), button = screen.getByTestId<HTMLButtonElement>("worksheet-climb");
    const now = (tower_cleared: number) => ({ ...submittedFixture([]).submission!, results: all.map((item_id) => ({ item_id, status: item_id === "q2" ? "incorrect" : "correct", revision: 1 })), tower_cleared }) as NonNullable<WorksheetState["submission"]>;
    fireEvent.click(button);
    expect([button.disabled, awardsHeld()]).toEqual([true, true]);
    // The second floor is no longer cleared: the third one is not gone to.
    await act(async () => answer(now(1)));
    expect(onSheet).not.toHaveBeenCalled();
    expect([button.disabled, awardsHeld()]).toEqual([false, false]);
    fireEvent.click(button);
    await act(async () => answer(now(2)));
    expect(onSheet).toHaveBeenCalledExactlyOnceWith({ mode: "tower", tower_floor: 3 });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).toHaveBeenCalledTimes(3);
  });
  it("says on every page which floor of the tower it is", () => {
    show("ready", { worksheet: { ...pagedFixture(), mode: "tower", tower_floor: 2 } });
    expect(screen.getAllByRole("heading", { level: 2 }).map((title) => title.textContent)).toEqual(Array(3).fill("爬塔 · 第 2 层"));
    expect(screen.getByTestId("worksheet-score").textContent).toBe("答对 4 题就闯过这一层。");
  });
  it("marks with the pen of the teacher chosen, a mistake circled and an open question in no red", () => {
    const tips = { alan: "brush", doudou: "crayon", sufei: "fountain", someone: "brush" };
    for (const [teacher, tip] of Object.entries(tips)) {
      localStorage.setItem("octos-learn-teacher", teacher);
      marked([...right("w1"), { item_id: "w2", status: "incorrect" }, { item_id: "q1", status: "unanswered" }, { item_id: "q2", status: "unclear" }]);
      const marks = [...document.querySelectorAll<SVGElement>(".learning-worksheet-mark")];
      expect(marks.map((mark) => [mark.dataset.mark, mark.getAttribute("aria-label"), mark.dataset.pen])).toEqual([["right", "答对了", tip], ["wrong", "还不对", tip], ["wrong", "还没有作答", tip], ["open", "还要你确认", tip]]);
      expect(marks[3]!.style.color).not.toBe(marks[0]!.style.color);
      expect(document.querySelector("[data-pen-state='drawing']")).toBeNull();
      cleanup();
    }
    localStorage.removeItem("octos-learn-teacher");
  });
  it("shows what the learner put right over their own strokes, only in the blanks they put right", () => {
    const at = (part: number) => screen.queryByTestId(`worksheet-corrected-q2-${part}`);
    const results = [{ item_id: "w1", status: "correct" as const, source: "learner" as const, recognized_text: "56" }, ...right("w2", "q1"), { item_id: "q2", status: "correct" as const, source: "learner" as const, recognized_texts: ["3", "15"] }];
    const strokes = inkFixture(["s1", "w1", "answer"], ["s2", "w1", "scratch"], ["over", "q2", "answer"]);
    marked(results, { corrections: { w1: [0], q2: [1] }, frozenInk: strokes });
    expect(at(0)).toBeNull();
    expect(at(1)!.textContent).toBe("已更正");
    expect(at(1)!.querySelector("svg")!.getAttribute("aria-label")).toBe("15");
    expect([at(1)!.style.left, at(1)!.style.width]).toEqual(["117px", "120px"]);
    const pale = () => [...document.querySelectorAll(".learning-worksheet-ink > g")].map((stroke) => stroke.querySelectorAll("[data-corrected]").length);
    expect(pale()).toEqual([1, 0, 1]);
    // A stroke of the row is drawn on both sides of the line at 470, and is pale only on the right one.
    const halves = [...document.querySelectorAll(".learning-worksheet-ink > g")][2]!.children;
    const area = (half: Element) => { const rect = document.getElementById(/#([^)]+)/u.exec(half.getAttribute("clip-path")!)![1]!)!.firstElementChild!, x = Number(rect.getAttribute("x")); return [x, x + Number(rect.getAttribute("width")), half.querySelector("[data-corrected]") !== null]; };
    expect([...halves].map(area)).toEqual([[0, 470, false], [470, 960, true]]);
    // It had been put right before: nothing moves.
    expect(document.querySelector("[data-fresh]")).toBeNull();
    cleanup();
    // Taken as it was read, or settled on another device, where it is not known what had been read.
    for (const corrections of [{ w1: [], q2: [] }, {}]) {
      marked(results, { corrections, frozenInk: strokes });
      expect(document.querySelector(".learning-worksheet-corrected")).toBeNull();
      expect(pale()).toEqual([0, 0, 0]);
      cleanup();
    }
  });
  it("keeps the label clear of the circle where the answer put right is still wrong, and long answers readable", () => {
    const texts = ["1 1/2", "12345", "123456789012", "123456789012345678901234", "3 只"];
    for (const text of texts) for (const [width, height] of [[128, 107], [170, 107], [240, 181]] as const) {
      const worksheet = pagedFixture(), item = worksheet.items[0]!;
      if (!("answer_bbox" in item)) throw new Error("not written");
      Object.assign(item.answer_bbox, { width, height });
      marked([{ item_id: "w1", status: "incorrect", source: "learner", recognized_text: text }, ...right("w2", "q1", "q2")], { worksheet, corrections: { w1: [0] } });
      const loop = document.querySelector("[data-mark='wrong'] [data-loop]")!, down = Number(/translate\(0 ([\d.]+)/u.exec(loop.getAttribute("transform")!)![1]);
      const top = Math.min(...loop.querySelector("path")!.getAttribute("d")!.match(/-?[\d.]+ -?[\d.]+/gu)!.map((pair) => Number(pair.split(" ")[1])));
      expect(down + top, `${text} in ${width}`).toBeGreaterThan(3 + 3 + 15); // Border, distance and height of the label.
      const over = screen.getByTestId("worksheet-corrected-w1-0").querySelector<HTMLElement>("[role='img']")!;
      expect(over.getAttribute("aria-label")).toBe(text);
      if (over.tagName === "SPAN" || over.tagName === "span") expect(parseFloat(over.style.fontSize)).toBeGreaterThanOrEqual(12);
      else expect(parseFloat(over.querySelector("path")!.getAttribute("stroke-width")!)).toBeGreaterThan(1.8);
      cleanup();
    }
  });
  it("leads to a lesson that is there, also from a right answer", () => {
    const { onViewLesson } = marked(right("w1", "w2", "q1", "q2"), {}, { lessons: { w1: "ready", w2: "asking" } });
    fireEvent.click(screen.getByRole("button", { name: "看讲解" }));
    expect(onViewLesson).toHaveBeenCalledWith("w1");
    expect(screen.getByText("正在准备讲解…")).toBeTruthy();
  });
});

describe("Android page window", () => {
  afterEach(() => { cleanup(); delete document.documentElement.dataset.runtimePlatform; });
  const longSheet = () => {
    const sheet = pagedFixture();
    sheet.pages = Array.from({ length: 10 }, (_, i) => ({ page_id: String(i), bbox: { x: 0, y: 600 * i, width: 960, height: 540 } }));
    sheet.frame.height = 5940;
    return sheet;
  };

  it("hints only the whole submitted sheet during manual Android browsing", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const { container } = render(<>
      <style>{readFileSync(new NodeURL("./worksheet.css", import.meta.url), "utf8")}</style>
      <div className="is-at-worksheet-page">
        <div className="learning-oll-board" data-android-ink-mode="navigate">
          <div className="world"><div className="learning-worksheet-layer" /></div>
        </div>
      </div>
    </>);
    const page = container.querySelector<HTMLElement>(".is-at-worksheet-page")!;
    const board = page.querySelector<HTMLElement>(".learning-oll-board")!;
    const host = board.querySelector<HTMLElement>(".learning-worksheet-layer")!;
    const { submission } = submittedFixture([{ item_id: "w1", status: "correct" }]);
    const submitted = show("ready", { worksheet: longSheet(), submission, phase: "submitted", frozenInk: inkFixture(["s", "w1", "answer"]) }, { host });
    const hint = () => getComputedStyle(screen.getByTestId("learning-worksheet")).willChange;
    expect(hint()).not.toBe("transform");
    board.classList.add("manual-navigation");
    expect(hint()).toBe("transform");
    expect(getComputedStyle(screen.getByTestId("worksheet-page-1")).willChange).not.toBe("transform");
    expect(getComputedStyle(screen.getByTestId("worksheet-frozen-ink")).willChange).not.toBe("transform");
    board.classList.remove("manual-navigation");
    expect(hint()).not.toBe("transform");
    board.classList.add("manual-navigation");
    expect(hint()).toBe("transform");
    page.classList.remove("is-at-worksheet-page");
    expect(hint()).not.toBe("transform");
    page.classList.add("is-at-worksheet-page");
    expect(hint()).toBe("transform");
    board.dataset.androidInkMode = "draw";
    expect(hint()).not.toBe("transform");
    board.dataset.androidInkMode = "navigate";
    expect(hint()).toBe("transform");
    delete document.documentElement.dataset.runtimePlatform;
    expect(hint()).not.toBe("transform");
    document.documentElement.dataset.runtimePlatform = "android";
    expect(hint()).toBe("transform");

    submitted.unmount();
    const answering = show("ready", { worksheet: longSheet(), phase: "answering" }, { host });
    expect(hint()).not.toBe("transform");
    answering.unmount();
    show("ready", { ...submittedFixture([{ item_id: "a", status: "correct" }]), phase: "submitted" }, { host });
    expect(hint()).not.toBe("transform");
  });

  it("expands the adjacent pages with the viewport and retains original stroke order across overruns", () => {
    const sheet = longSheet();
    const windowAt = (scale: number) => visiblePages(sheet, {
      camera: { panX: 0, panY: -1200 * scale, scale }, viewport: new DOMRect(0, 0, 960, 540), settled: true,
    });
    expect(windowAt(1)).toEqual([1, 2, 3]);
    expect(windowAt(.25)).toEqual([1, 2, 3, 4, 5, 6]);
    const ink = inkFixture(["a", "w1", "answer"], ["b", "w1", "scratch"], ["c", "q2", "answer"]);
    ink.strokes[0]!.paths[0]!.d = "M50 120 q10 1400 40 1300";
    ink.strokes[2]!.paths[0]!.d = "M50 950 L80 1199";
    const visible = partitionInk(sheet, ink);
    expect(visible(new Set([2])).strokes.map((s) => s.stroke_id)).toEqual(["a", "c"]);
    expect(visible(new Set([0, 1, 2])).strokes).toEqual(ink.strokes);
  });
  it("offers retry on every mounted page after a failed restore", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const retry = vi.fn();
    show("ready", { worksheet: longSheet(), phase: "restoring", problem: "open", retry }, { page: 1 });
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(3);
    fireEvent.click(alerts[0]!.querySelector("button")!);
    expect(retry).toHaveBeenCalledOnce();
  });

  it.each([true, false])("restores still grades and updates every zoomed-out header through two corrections (worksheet focused: %s)", async (shown) => {
    document.documentElement.dataset.runtimePlatform = "android";
    const worksheet = pagedFixture();
    const wrong = { status: "incorrect", source: "recognition" } as const;
    const initial = submittedFixture([{ item_id: "w1", ...wrong, recognized_text: "55" },
      { item_id: "w2", status: "correct" }, { item_id: "q1", status: "correct" },
      { item_id: "q2", ...wrong, recognized_texts: ["6", "1"] }]).submission!;
    const corrected = (both: boolean) => ({ worksheet, submission: submittedFixture([
      both ? { item_id: "w1", status: "correct", source: "learner", recognized_text: "56", revision: 2 } : initial.results[0]!,
      ...initial.results.slice(1, 3), { item_id: "q2", status: "correct", source: "learner", recognized_texts: ["6", "2"], revision: 2 },
    ]).submission });
    const confirm = vi.fn().mockResolvedValueOnce(corrected(false)).mockResolvedValueOnce(corrected(true));
    const connect = async () => ({ owner: "student", forSession: async () => ({ worksheet, submission: initial }), confirm }) as unknown as WorksheetApi;
    const request = { pack_id: "prototype-three" } as const;
    const host = document.body.appendChild(document.createElement("div"));
    const frame = { camera: { panX: 30, panY: -20, scale: .55 }, viewport: new DOMRect(0, 0, 960, 540), settled: false };
    let settle = () => {};
    const camera: WorksheetCamera = {
      getCameraSnapshot: () => frame,
      subscribeCamera: (listener) => { listener(frame.camera, frame); return () => {}; },
      subscribeCameraSettled: (listener) => { settle = () => { frame.settled = true; listener(frame); }; return () => {}; },
    };
    function Paper({ page }: { page: number }) {
      const state = useWorksheet({ sessionId: worksheet.session_id, request, connect });
      return <WorksheetView host={host} camera={camera} page={page} isAtPage={() => false} shown={shown} controller={state}
        ink="ready" answered={[]} lessons={{}} explainDisabled={false} onSubmit={vi.fn()} onRetryInk={vi.fn()}
        onTurn={vi.fn()} onShowItem={vi.fn()} onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
    }
    const { rerender } = render(<Paper page={1} />);
    await screen.findByTestId("worksheet-percent");
    const headers = (summary: string, score: string) => {
      const pages = host.querySelectorAll(".learning-worksheet-page");
      expect(pages).toHaveLength(3);
      for (const page of pages) {
        expect(page.querySelector("header strong")?.textContent).toBe(summary);
        expect(page.querySelector("[data-score-state]")?.textContent).toBe(score);
        expect(page.querySelector("[data-pen-state=waiting], [data-score-state=waiting]")).toBeNull();
      }
    };
    headers("热身 1/2 · 正卷 1/2", "50分");
    expect(host.querySelectorAll(".learning-worksheet-mark")).toHaveLength(4);
    expect(host.querySelectorAll("[data-score-state=still]")).toHaveLength(3);
    expect(host.querySelector("[data-pen-state]:not([data-pen-state=still])")).toBeNull();
    act(() => settle());
    const drawing = () => host.querySelector("[data-score-state=drawing]")!;
    const correct = async (id: string, value: string) => {
      fireEvent.click(screen.getByTestId("worksheet-misread-" + id));
      fireEvent.change(screen.getAllByRole("textbox").at(-1)!, { target: { value } });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "就是它" })); });
    };
    vi.useFakeTimers();
    try {
      await correct("q2", "2");
      headers("热身 1/2 · 正卷 2/2", "75分");
      const firstMask = drawing().querySelector("mask")!;
      expect(drawing().querySelector("[mask]")?.getAttribute("mask")).toBe(`url(#${firstMask.id})`);
      await correct("w1", "56");
      headers("热身 2/2 · 正卷 2/2", "100分");
      expect(firstMask.isConnected).toBe(false);
      expect(drawing().querySelector("mask")!.id).not.toBe(firstMask.id);
      const digit = drawing().querySelector("g[mask] path")!.getAttribute("d");
      rerender(<Paper page={0} />);
      headers("热身 2/2 · 正卷 2/2", "100分");
      expect(screen.getByTestId("worksheet-percent")).toBe(drawing());
      act(() => vi.advanceTimersByTime(8000));
      expect(host.querySelectorAll("[data-score-state=still]")).toHaveLength(3);
      expect(host.querySelector("mask, [mask], [data-pen-state=waiting]")).toBeNull();
      expect(screen.getByTestId("worksheet-percent").querySelector("path")!.getAttribute("d")).toBe(digit);
    } finally { vi.useRealTimers(); }
  });

  it("pins a pending correction and rejects the stale reading even after a forced remount", async () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const worksheet = longSheet();
    const { submission } = submittedFixture([{ item_id: "q2", status: "unclear", recognized_texts: ["6", "1"], confidence: "medium" }]);
    let finish!: () => void;
    const confirm = vi.fn(() => new Promise<WorksheetState>((resolve) => { finish = () => resolve({ worksheet, submission }); }));
    const connect = async () => ({ owner: "student", forSession: async () => ({ worksheet, submission }), confirm }) as unknown as WorksheetApi;
    const request = { pack_id: "prototype-three" } as const;
    const host = document.body.appendChild(document.createElement("div"));
    function Paper({ page, version }: { page: number; version: number }) {
      const state = useWorksheet({ sessionId: worksheet.session_id, request, connect });
      return state.worksheet && <WorksheetView key={version} host={host} page={page} isAtPage={() => true} shown controller={state}
        ink="ready" answered={[]} lessons={{}} explainDisabled={false} onSubmit={vi.fn()} onRetryInk={vi.fn()}
        onTurn={vi.fn()} onShowItem={vi.fn()} onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
    }
    const { rerender } = render(<Paper page={1} version={0} />);
    fireEvent.click(await screen.findByTestId("worksheet-misread-q2"));
    expect(screen.queryByTestId("worksheet-accept-q2")).toBeNull();
    expect(screen.getAllByRole("button", { name: "就是它" })).toHaveLength(1);
    expect(screen.queryByTestId("worksheet-explain-q2")).toBeNull();
    fireEvent.change(screen.getAllByRole("textbox")[1]!, { target: { value: "2" } });
    const form = screen.getByTestId("worksheet-confirm-q2");
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    // Closed meanwhile, the old reading is back in sight, but cannot overtake what was typed.
    fireEvent.click(screen.getByRole("button", { name: "不改了" }));
    const original = screen.getByTestId("worksheet-accept-q2");
    expect(original).toHaveProperty("disabled", true);
    rerender(<Paper page={9} version={0} />);
    expect(original.isConnected).toBe(true);
    rerender(<Paper page={1} version={1} />);
    expect(original.isConnected).toBe(false);
    expect(screen.getByTestId("worksheet-accept-q2")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByTestId("worksheet-accept-q2"));
    expect(confirm).toHaveBeenCalledExactlyOnceWith(worksheet.worksheet_id, "sub-1", { item_id: "q2", revision: 1, texts: ["6", "2"] });
    await act(async () => finish());
    expect(screen.getByTestId("worksheet-accept-q2")).toHaveProperty("disabled", false);
    rerender(<Paper page={9} version={1} />);
    expect(screen.queryByTestId("worksheet-item-q2")).toBeNull();
  });

  it("keeps both halves of a partially corrected overrun visible far below its owner", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const worksheet = longSheet(), frozenInk = inkFixture(["long", "q2", "answer"]);
    frozenInk.strokes[0]!.paths[0]!.d = "M410 940 L530 3800";
    const { submission } = submittedFixture([{ item_id: "q2", status: "correct", source: "learner", recognized_texts: ["6", "2"] }]);
    show("ready", { worksheet, submission, phase: "submitted", frozenInk, corrections: { q2: [1] } }, { page: 6 });
    expect(screen.queryByTestId("worksheet-item-q2")).toBeNull();
    const ink = screen.getByTestId("worksheet-frozen-ink");
    expect(ink.querySelectorAll("g[clip-path] path")).toHaveLength(2);
    const bounds = [...ink.querySelectorAll("clipPath rect")].map((rect) => {
      const x = Number(rect.getAttribute("x")), y = Number(rect.getAttribute("y"));
      return [x, x + Number(rect.getAttribute("width")), y, y + Number(rect.getAttribute("height"))];
    });
    expect(bounds).toEqual([[470, 960, 0, 5940], [0, 470, 0, 5940]]);
  });

  it("reveals the correction and fading ink just once across page windows", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const host = document.body.appendChild(document.createElement("div"));
    const worksheet = longSheet(), frozenInk = inkFixture(["answer", "w1", "answer"]);
    const { submission } = submittedFixture([{ item_id: "w1", status: "correct", source: "learner", recognized_text: "56" }]);
    const view = (page: number, corrections: WorksheetController["corrections"]) =>
      <WorksheetView host={host} page={page} isAtPage={() => true} shown
        controller={controller({ worksheet, submission, phase: "submitted", frozenInk, corrections })}
        ink="ready" answered={[]} lessons={{}} explainDisabled={false} onSubmit={vi.fn()} onRetryInk={vi.fn()}
        onTurn={vi.fn()} onShowItem={vi.fn()} onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
    const { rerender } = render(view(0, {}));
    const corrected = { w1: [0] };
    rerender(view(0, corrected));
    expect(host.querySelectorAll("[data-fresh]")).toHaveLength(2);
    rerender(view(9, corrected));
    expect(host.querySelector(".learning-worksheet-corrected, [data-corrected]")).toBeNull();
    rerender(view(0, corrected));
    expect(host.querySelectorAll(".learning-worksheet-corrected, [data-corrected]")).toHaveLength(2);
    expect(host.querySelector("[data-fresh]")).toBeNull();
  });

  it("keeps shells, prewarms the destination and pins an open correction until closed", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const worksheet = longSheet();
    const { submission } = submittedFixture([{ item_id: "w1", status: "incorrect", source: "recognition", recognized_text: "1" }]);
    const host = document.body.appendChild(document.createElement("div"));
    const props = controller({ worksheet, submission, phase: "submitted" });
    const view = (page: number) => <WorksheetView host={host} page={page} isAtPage={() => true} shown controller={props}
      ink="ready" answered={[]} lessons={{}} explainDisabled={false} onSubmit={vi.fn()} onRetryInk={vi.fn()}
      onTurn={vi.fn()} onShowItem={vi.fn()} onNext={vi.fn()} onExplain={vi.fn()} onViewLesson={vi.fn()} />;
    const { rerender } = render(view(0));
    expect(host.querySelectorAll(".learning-worksheet-page")).toHaveLength(10);
    expect(host.querySelectorAll("header")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("worksheet-misread-w1"));
    const editor = host.querySelector("[data-worksheet-editing]")!;
    act(() => (document.activeElement as HTMLElement).blur());
    rerender(view(9));
    expect(screen.getByTestId("worksheet-overview")).toBeTruthy();
    expect(editor.isConnected).toBe(true);
    fireEvent.keyDown(editor, { key: "Escape" });
    expect(host.querySelector("[data-worksheet-editing]")).toBeNull();
    expect(screen.queryByTestId("worksheet-item-w1")).toBeNull();
  });
});
