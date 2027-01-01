import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentControlModel } from "octos-lesson-language/web-runtime";
import { ComponentExplorer } from "./component-explorer";
import type { ExploreCamera } from "./explore-framing";

const overview: ExploreCamera = { panX: 300, panY: 120, scale: .3 };
const rects = { a: { x: 0, y: 0, width: 560, height: 300 }, b: { x: 0, y: 900, width: 560, height: 300 } };
const control = (nodeId: string): ComponentControlModel => ({
  key: `${nodeId}|value`, nodeId, path: "value", component: "math/unit_bars@1", type: "integer", label: { text: "值" },
  value: 3, min: 0, max: 9, step: 1, section: "main", disabled: false, hidden: false,
} as unknown as ComponentControlModel);

function setup(navigating = true) {
  const board = document.createElement("div"), layer = document.createElement("div"), world = document.createElement("div");
  for (const id of ["a", "b"]) {
    const card = document.createElement("article");
    card.className = "board-node";
    card.dataset.id = id;
    card.innerHTML = `<svg aria-label="线段图${id}"></svg><button>自己的按钮</button>`;
    world.append(card);
  }
  board.append(world, layer);
  document.body.append(board);
  let camera = overview;
  const settled = new Set<(snapshot: { camera: ExploreCamera }) => void>();
  const arrive = (next: ExploreCamera) => { camera = next; act(() => settled.forEach((listener) => listener({ camera }))); };
  const view = { getCameraState: () => camera, subscribeCamera: (listener: (now: ExploreCamera) => void) => { listener(camera); return () => undefined; },
    subscribeCameraSettled: (listener: (snapshot: { camera: ExploreCamera }) => void) => { settled.add(listener); return () => settled.delete(listener); } };
  const moves: ExploreCamera[] = [], opened = vi.fn();
  const viewport = () => board, free = () => ({ area: { x: 36, y: 100, width: 1208, height: 492 }, chrome: [], maxScale: 1.1 });
  const onMove = (next: ExploreCamera) => { moves.push(next); }, onChange = vi.fn();
  const ui = (nav: boolean) => <ComponentExplorer cards={["a", "b"].map((id) => ({ nodeId: id, models: [control(id)], rect: rects[id as "a" | "b"] }))}
    neighbours={Object.values(rects)} view={view as never} viewport={viewport} screen={free} layer={layer} navigating={nav} onMove={onMove} onOpenChange={opened} onChange={onChange} />;
  const host = render(ui(navigating), { container: document.body.appendChild(document.createElement("div")) });
  const card = (id: string) => board.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  const entry = (id: string) => board.querySelector<HTMLElement>(`[data-explore-node="${id}"]`)!;
  return { board, card, entry, moves, opened, arrive, rerender: (nav: boolean) => host.rerender(ui(nav)), active: () => [...board.querySelectorAll<HTMLElement>(".is-active")].map((item) => item.dataset.exploreNode) };
}
/** jsdom has no PointerEvent: a mouse event with a pointer's own fields, at one moment however slow the machine. */
const pointer = (target: Element, type: string, init: { x?: number; pointerType?: string } = {}) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: init.x ?? 5, clientY: 5 });
  Object.defineProperties(event, { timeStamp: { value: 1 }, pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: init.pointerType ?? "touch" } });
  fireEvent(target, event);
};
const tap = (target: Element) => { pointer(target, "pointerdown"); pointer(target, "pointerup"); };

describe("changing a picture up close after the lesson", () => {
  // jsdom lays nothing out: a panel needs a parent to be placed in.
  beforeEach(() => { vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body); });
  afterEach(() => { cleanup(); document.body.replaceChildren(); vi.restoreAllMocks(); });

  it("brings the picture up large, names it, and goes back to where the learner was", () => {
    const { card, entry, moves, opened, arrive, board } = setup();
    tap(card("a"));
    expect(moves).toEqual([]);
    fireEvent.click(entry("a"));
    expect(moves).toHaveLength(1);
    expect(moves[0]!.scale).toBeGreaterThan(1);
    arrive(moves[0]!);
    expect(screen.getByTestId("oll-explore-panel").getAttribute("aria-label")).toContain("线段图a");
    expect(card("a").hasAttribute("data-explored")).toBe(true);
    expect(opened).toHaveBeenLastCalledWith("a");
    fireEvent.keyDown(screen.getByTestId("oll-explore-panel"), { key: "Escape" });
    expect(moves.at(-1)).toEqual(overview);
    expect(document.activeElement).toBe(entry("a"));
    expect(board.hasAttribute("data-exploring")).toBe(false);
    expect(opened).toHaveBeenLastCalledWith(null);
  });

  it("goes back to the first place after several pictures", () => {
    const { card, entry, moves, arrive } = setup();
    tap(card("a"));
    fireEvent.click(entry("a"));
    arrive(moves.at(-1)!);
    fireEvent.click(entry("b"));
    arrive(moves.at(-1)!);
    expect(screen.getAllByTestId("oll-explore-panel")).toHaveLength(1);
    fireEvent.keyDown(screen.getByTestId("oll-explore-panel"), { key: "Escape" });
    expect(moves).toHaveLength(3);
    expect(moves.at(-1)).toEqual(overview);
  });

  it("leaves a learner who moved the board themselves where they went, but not one whose picture only grew", () => {
    const { board, card, entry, moves, arrive } = setup();
    tap(card("a"));
    fireEvent.click(entry("a"));
    arrive(moves.at(-1)!);
    fireEvent.wheel(board);
    arrive({ panX: -50, panY: 40, scale: 1.1 });
    fireEvent.keyDown(screen.getByTestId("oll-explore-panel"), { key: "Escape" });
    expect(moves).toHaveLength(1);

    arrive(overview);
    fireEvent.click(entry("a"));
    arrive(moves.at(-1)!);
    const input = screen.getByTestId("oll-explore-panel").querySelector("input")!;
    fireEvent.pointerDown(input);
    arrive({ ...moves.at(-1)!, scale: 1 });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(moves.at(-1)).toEqual(overview);
  });

  it("closes on Escape from the bare board, and leaves the key to every other control", () => {
    const { card, entry, moves, arrive } = setup();
    const elsewhere = document.body.appendChild(document.createElement("input"));
    tap(card("a"));
    fireEvent.click(entry("a"));
    arrive(moves.at(-1)!);
    fireEvent.keyDown(elsewhere, { key: "Escape" });
    expect(screen.queryByTestId("oll-explore-panel")).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByTestId("oll-explore-panel")).toBeNull();
    expect(moves.at(-1)).toEqual(overview);
  });

  it("lets go of a picture the mouse has left, also while the mouse keeps moving", () => {
    vi.useFakeTimers();
    try {
      const { board, card, active } = setup();
      pointer(card("a"), "pointermove", { pointerType: "mouse", x: 1 });
      expect(active()).toEqual(["a"]);
      for (let x = 2; x < 40; x += 1) {
        pointer(board, "pointermove", { pointerType: "mouse", x });
        act(() => { vi.advanceTimersByTime(50); });
      }
      expect(active()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it("leaves a picture's own buttons, and every press while the learner writes, alone", () => {
    const { card, entry, active, rerender } = setup();
    tap(card("a").querySelector("button")!);
    expect(active()).toEqual([]);
    tap(card("a"));
    expect(active()).toEqual(["a"]);
    // The latest hand wins over a picture still focused from the keyboard.
    act(() => entry("a").focus());
    pointer(card("b"), "pointermove", { pointerType: "mouse", x: 8 });
    expect(active()).toEqual(["b"]);
    // The board slid under a mouse nobody moved: the focus keeps its picture.
    act(() => { entry("a").blur(); entry("a").focus(); });
    pointer(card("b"), "pointermove", { pointerType: "mouse", x: 8 });
    expect(active()).toEqual(["a"]);
    act(() => entry("a").blur());
    rerender(false);
    expect(active()).toEqual([]);
    tap(card("b"));
    pointer(card("b"), "pointermove", { pointerType: "mouse" });
    expect(active()).toEqual([]);
  });
});
