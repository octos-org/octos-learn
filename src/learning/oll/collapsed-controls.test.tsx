import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeAuthoringLesson, type AuthoringLesson } from "octos-lesson-language";
import { InfiniteBoardView } from "octos-lesson-language/web-runtime";
import { tr } from "@/i18n";
import { renderLearning } from "../../test/render-learning";
import { OllLessonBoard } from "./oll-lesson-runtime";
import { useOllLessonRuntime } from "./use-oll-lesson-runtime";

const strips = { component: "math/fraction_strips@1", args: { strips: [{ numerator: 1, denominator: 2 }, { numerator: 1, denominator: 4 }] } };
const chart = { component: "shared/bar_chart@1", args: { value_label: "本", rows: [{ label: "甲", value: 7 }, { label: "乙", value: 3 }], shown: 1 } };
const write = (as: string, content: unknown) => ({ do: "write", as, kind: "component", role: "main_visual", content, place: { relation: "new_region" } });
const source = (practice: boolean) => normalizeAuthoringLesson({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: {
    mode: "explain", language: "zh-CN", title: "两张图", goals: ["看图"],
    ...(practice ? { tasks: [{
      as: "bars", prompt: "画出两条", availability: { kind: "after_lesson" }, hints: ["往右拉"],
      allowed_operations: [{ kind: "parameter_change", node: "chart", parameter: "shown" }],
      completion: { kind: "component_target", node: "chart", parameter: "shown", value: 2 },
    }] } : {}),
  },
  steps: [{ key: "s", purpose: "看", beats: [
    { key: "a", say: "这是统计图。", actions: [write("chart", chart)] }, { key: "b", say: "这是纸条。", actions: [write("strips", strips)] },
  ] }],
  close: { summary: "完成。", focus: ["chart"] },
} as unknown as AuthoringLesson, { lessonId: "collapsed", boardId: "collapsed-board", baseRevision: 0 }).map((event) => JSON.stringify(event)).join("\n");

const plain = source(false), practised = source(true);
const live: { runtime: ReturnType<typeof useOllLessonRuntime> } = { runtime: null };
function Board({ lesson, storageKey, startAtEnd = true }: { lesson: string; storageKey: string; startAtEnd?: boolean }) {
  const runtime = useOllLessonRuntime({ source: lesson, storageKey, startAtEnd });
  useEffect(() => { live.runtime = runtime; }, [runtime]);
  return runtime ? <div style={{ width: 1200, height: 800 }}><OllLessonBoard runtime={runtime} /></div> : null;
}
const docked = () => screen.queryAllByTestId("oll-component-controls").map((panel) => panel.querySelector<HTMLElement>(".oll-component-controls")?.dataset.node?.split(":").pop());
const active = () => [...document.querySelectorAll<HTMLElement>(".learning-explore-entry.is-active")].map((entry) => entry.dataset.exploreNode?.split(":").pop());
const card = (name: string) => [...document.querySelectorAll<HTMLElement>(".board-node")].find((node) => node.dataset.id?.endsWith(`:${name}`))!;
/** jsdom has no PointerEvent: a mouse event with a pointer's own fields, at one moment however slow the machine. */
const pointer = (target: Element, type: string, init: { x?: number; pointerType?: string } = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: init.x ?? 5, clientY: 5 });
  Object.defineProperties(event, { timeStamp: { value: 1 }, pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: init.pointerType ?? "touch" } });
  fireEvent(target, event);
};
const press = (target: Element, end = 5) => { pointer(target, "pointerdown"); pointer(target, "pointerup", { x: end }); };
const buttons = () => screen.queryAllByTestId("oll-explore-button").map((button) => button.dataset.exploreNode?.split(":").pop());

describe("component controls put away while a lesson teaches", () => {
  beforeEach(() => { localStorage.clear(); live.runtime = null; vi.stubEnv("VITE_COLLAPSED_COMPONENT_CONTROLS", undefined); });
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("docks every card's controls when the build explicitly opts out", async () => {
    vi.stubEnv("VITE_COLLAPSED_COMPONENT_CONTROLS", "false");
    await renderLearning(<Board lesson={plain} storageKey="off" />);
    await waitFor(() => expect(docked().sort()).toEqual(["chart", "strips"]));
    expect(buttons()).toEqual([]);
  });

  it("shows neither a panel nor an entry before the lesson is over, and gives the layout nothing to hold room for", async () => {
    const layouts = vi.spyOn(InfiniteBoardView.prototype, "setRegionLayouts");
    await renderLearning(<Board lesson={plain} storageKey="teaching" startAtEnd={false} />);
    await waitFor(() => expect(live.runtime).not.toBeNull());
    await act(async () => { live.runtime!.nextBeat(); });
    await waitFor(() => expect(Object.keys(live.runtime!.board.nodes).length).toBeGreaterThan(0));
    expect(live.runtime!.status).not.toBe("completed");
    expect(docked()).toEqual([]);
    expect(buttons()).toEqual([]);
    const attachments = layouts.mock.calls.flatMap(([regions]) => Object.values(regions ?? {}).flatMap((region) => region.attachments ?? []));
    expect(attachments).toEqual([]);
  });

  it("offers each card its own controls after the lesson, one at a time", async () => {
    await renderLearning(<Board lesson={plain} storageKey="explore" />);
    await waitFor(() => expect(buttons().sort()).toEqual(["chart", "strips"]));
    expect(docked()).toEqual([]);
    expect(screen.queryByTestId("oll-explore-panel")).toBeNull();
    const button = (name: string) => screen.getAllByTestId("oll-explore-button").find((item) => item.dataset.exploreNode?.endsWith(`:${name}`))!;
    fireEvent.click(button("chart"));
    const panel = screen.getByTestId("oll-explore-panel");
    expect(panel.querySelector<HTMLElement>(".oll-component-controls")?.dataset.node).toMatch(/:chart$/u);
    expect(button("chart").getAttribute("aria-expanded")).toBe("true");
    const shown = panel.querySelector<HTMLInputElement>('.oll-component-control[data-key$="|shown"] input')!;
    fireEvent.input(shown, { target: { value: "2" } });
    fireEvent.change(shown, { target: { value: "2" } });
    fireEvent.click(button("strips"));
    expect(screen.getAllByTestId("oll-explore-panel")).toHaveLength(1);
    expect(screen.getByTestId("oll-explore-panel").querySelector<HTMLElement>(".oll-component-controls")?.dataset.node).toMatch(/:strips$/u);
    fireEvent.keyDown(screen.getByTestId("oll-explore-panel"), { key: "Escape" });
    expect(screen.queryByTestId("oll-explore-panel")).toBeNull();
    expect(document.activeElement).toBe(button("strips"));
    fireEvent.click(button("strips"));
    const close = screen.getByTestId("oll-explore-panel").querySelector<HTMLElement>("header button")!;
    expect(close.getAttribute("aria-label")).toBe(tr("关闭"));
    fireEvent.click(close);
    expect(screen.queryByTestId("oll-explore-panel")).toBeNull();
  });

  it("changes only a copy: closing or going to the next picture brings back the lesson's own, and nothing is recorded or saved", async () => {
    await renderLearning(<Board lesson={plain} storageKey="copy" />);
    await waitFor(() => expect(buttons().sort()).toEqual(["chart", "strips"]));
    const button = (name: string) => screen.getAllByTestId("oll-explore-button").find((item) => item.dataset.exploreNode?.endsWith(`:${name}`))!;
    const drawn = () => ["chart", "strips"].map((name) => card(name).querySelector(".component-view, svg")?.outerHTML ?? card(name).innerHTML);
    const saved = () => JSON.stringify(Object.entries(localStorage).sort());
    const lesson = JSON.stringify(live.runtime!.board), before = drawn(), stored = saved();
    const slide = (path: string, value: string) => {
      const input = screen.getByTestId("oll-explore-panel").querySelector<HTMLInputElement>(`.oll-component-control[data-key$="|${path}"] input`)!;
      fireEvent.input(input, { target: { value } });
      fireEvent.change(input, { target: { value } });
      return input;
    };
    fireEvent.click(button("chart"));
    expect(drawn()).toEqual(before);
    const input = slide("shown", "2");
    await waitFor(() => expect(drawn()[0]).not.toBe(before[0]));
    expect(input.value).toBe("2");
    // A second change is on top of the first; one the control does not allow is left alone.
    slide("shown", "0");
    slide("shown", "2");
    const adjusted = drawn();
    fireEvent.click(button("strips"));
    await waitFor(() => expect(drawn()).toEqual(before));
    fireEvent.click(button("chart"));
    expect(screen.getByTestId("oll-explore-panel").querySelector<HTMLInputElement>('[data-key$="|shown"] input')!.value).toBe("1");
    slide("shown", "2");
    await waitFor(() => expect(drawn()).toEqual(adjusted));
    fireEvent.keyDown(screen.getByTestId("oll-explore-panel"), { key: "Escape" });
    await waitFor(() => expect(drawn()).toEqual(before));
    expect(JSON.stringify(live.runtime!.board)).toBe(lesson);
    expect(live.runtime!.studentOperations).toEqual([]);
    expect(saved()).toBe(stored);
  });

  it("starts the lesson again from its own pictures while one is being tried out", async () => {
    await renderLearning(<Board lesson={plain} storageKey="replay" />);
    await waitFor(() => expect(buttons().sort()).toEqual(["chart", "strips"]));
    fireEvent.click(screen.getAllByTestId("oll-explore-button").find((item) => item.dataset.exploreNode?.endsWith(":chart"))!);
    fireEvent.input(screen.getByTestId("oll-explore-panel").querySelector('[data-key$="|shown"] input')!, { target: { value: "2" } });
    await act(async () => { live.runtime!.restart(); });
    await waitFor(() => expect(screen.queryByTestId("oll-explore-panel")).toBeNull());
    await act(async () => { live.runtime!.nextBeat(); });
    await waitFor(() => expect(live.runtime!.board.nodes).not.toEqual({}));
    expect(live.runtime!.studentOperations).toEqual([]);
    expect(document.querySelector("[data-exploring]")).toBeNull();
  });

  it("leaves the finished board clean and offers only the picture a tap or the pointer picks", async () => {
    await renderLearning(<Board lesson={plain} storageKey="pick" />);
    await waitFor(() => expect(buttons().sort()).toEqual(["chart", "strips"]));
    expect(active()).toEqual([]);
    expect(document.querySelector(".learning-explore-ring")).toBeNull();
    press(card("chart"));
    expect(active()).toEqual(["chart"]);
    press(card("strips"));
    expect(active()).toEqual(["strips"]);
    // A drag moves the board and picks nothing; a tap beside the pictures lets go.
    press(card("chart"), 60);
    expect(active()).toEqual(["strips"]);
    press(card("chart").closest(".world")!);
    expect(active()).toEqual([]);
    pointer(card("chart"), "pointermove", { pointerType: "mouse" });
    expect(active()).toEqual(["chart"]);
    expect(docked()).toEqual([]);
    expect(screen.queryByTestId("oll-explore-panel")).toBeNull();
  });

  it("docks and marks the control a practice task needs, keeps it once the task is met, and no other", async () => {
    await renderLearning(<Board lesson={practised} storageKey="practice" />);
    await waitFor(() => expect(docked()).toEqual(["chart"]));
    await waitFor(() => expect(buttons()).toEqual(["strips"]));
    const panel = screen.getByTestId("oll-component-controls");
    await waitFor(() => expect(panel.querySelector(".oll-component-control[data-target]")?.getAttribute("data-key")).toMatch(/\|shown$/u));
    const shown = panel.querySelector<HTMLInputElement>(".oll-component-control[data-target] input")!;
    expect(shown.disabled).toBe(false);
    fireEvent.input(shown, { target: { value: "2" } });
    fireEvent.change(shown, { target: { value: "2" } });
    await waitFor(() => expect(live.runtime!.studentTasks[0]?.status).toBe("succeeded"));
    expect(docked()).toEqual(["chart"]);
  });
});
