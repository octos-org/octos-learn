import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepPanFromSelecting } from "./board-text-selection";

describe("keepPanFromSelecting", () => {
  let viewport: HTMLElement;
  let card: HTMLElement;
  let panning = false;
  let release: () => void;
  beforeEach(() => {
    viewport = document.createElement("div");
    viewport.innerHTML = "<p>216 ÷ 2 = 108</p><textarea></textarea>";
    document.body.append(viewport);
    card = viewport.querySelector("p")!;
    release = keepPanFromSelecting(viewport, () => panning);
  });
  afterEach(() => { release(); viewport.remove(); panning = false; getSelection()?.removeAllRanges(); });

  const press = (detail = 1, target: Element = card) => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail, clientX: 100, clientY: 100 }));
  };
  const move = (clientX: number) => viewport.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX, clientY: 100 }));
  /** Whether the browser may start a selection from this element now. */
  const starts = (target: Element = card) => target.dispatchEvent(new Event("selectstart", { bubbles: true, cancelable: true }));
  const selectCard = () => getSelection()!.selectAllChildren(card);

  it("refuses the selection of a press that pans the board, and clears an earlier one as a press does", () => {
    selectCard();
    panning = true;
    press();
    expect(getSelection()!.toString()).toBe("");
    expect(starts()).toBe(false);
  });

  it("leaves selection alone where the board does not pan: fields, panels, the keyboard", () => {
    const field = viewport.querySelector("textarea")!;
    press(1, field);
    expect(starts(field)).toBe(true);
    selectCard();
    press(1, field);
    move(300);
    expect(getSelection()!.toString()).toBe("216 ÷ 2 = 108");
  });

  it("a double press selects its word, until it drags the board", () => {
    panning = true;
    press(2);
    expect(starts()).toBe(true);
    selectCard();
    move(102);
    expect(getSelection()!.toString()).toBe("216 ÷ 2 = 108");
    move(140);
    expect(getSelection()!.toString()).toBe("");
    // The browser goes on selecting from the same drag: still refused.
    expect(starts()).toBe(false);
  });

  it("a finger after a double click is a press of its own: holding it selects nothing", () => {
    panning = true;
    press(2);
    card.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(starts()).toBe(false);
  });

  it("stops with the board", () => {
    panning = true;
    release();
    press();
    expect(starts()).toBe(true);
  });
});
