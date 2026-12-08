import { describe, expect, it } from "vitest";
import { keepBoardUnscrolled } from "./board-scroll-lock";

describe("keepBoardUnscrolled", () => {
  it("puts a native scroll of the board viewport back, so the board never shifts under its camera", () => {
    const viewport = document.createElement("div");
    const list = document.createElement("div");
    viewport.append(list);
    viewport.scrollTop = 120;
    const release = keepBoardUnscrolled(viewport);
    // Already scrolled when mounted.
    expect(viewport.scrollTop).toBe(0);

    // A focus or scroll-into-view of a covered control (the browser's own scroll).
    viewport.scrollTop = 439;
    viewport.scrollLeft = 30;
    viewport.dispatchEvent(new Event("scroll"));
    expect(viewport.scrollTop).toBe(0);
    expect(viewport.scrollLeft).toBe(0);

    // A list scrolling inside the board keeps its own scroll.
    list.scrollTop = 80;
    list.dispatchEvent(new Event("scroll"));
    expect(list.scrollTop).toBe(80);

    release();
    viewport.scrollTop = 50;
    viewport.dispatchEvent(new Event("scroll"));
    expect(viewport.scrollTop).toBe(50);
  });
});
