import { readFileSync } from "node:fs";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OllComponentControls } from "./component-controls";

// Owner, 2026-12-06: a component card's open bar values were covered by the student tasks (z-index 15) and by the
// next card's controls (14), because the panel itself sits at 14. While its list is open the panel stands above every
// floating card of the lesson and below the app's top bar and every dialog and menu.
const styles = readFileSync("src/learning/learning-workspace.css", "utf8");
const appStyles = readFileSync("src/index.css", "utf8");

/** The highest z-index of the rules whose selector list names `selector` itself (a compound such as `.x.is-world` too). */
function zIndexOf(css: string, selector: string): number {
  const values: number[] = [];
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const names = selectors.split(",").map((name) => name.trim());
    if (!names.some((name) => name === selector || (name.startsWith(selector) && /^[.:[]/.test(name.slice(selector.length))))) continue;
    const z = body.match(/(?:^|[;\s])z-index:\s*(-?\d+)/);
    if (z) values.push(Number(z[1]));
  }
  if (!values.length) throw new Error(`no z-index for ${selector}`);
  return Math.max(...values);
}

describe("an open component controls panel", () => {
  afterEach(cleanup);

  it("stands above the lesson's floating cards and below the top bar and dialogs, with and without :has()", () => {
    const openWithHas = zIndexOf(styles, ".learning-component-controls:has(.oll-component-controls-rows[open])");
    const openWithClass = zIndexOf(styles, ".learning-component-controls.is-rows-open");
    expect(openWithClass).toBe(openWithHas);
    for (const card of [".learning-student-tasks", ".learning-variable-controls", ".oll-course-outline", ".learning-degraded-visuals"]) {
      expect(openWithHas, card).toBeGreaterThan(zIndexOf(styles, card));
    }
    expect(openWithHas).toBeLessThan(zIndexOf(appStyles, ".workbench-topbar"));
    for (const layer of [".oll-course-outline-panel", ".learning-voice-startup", ".learning-selection-question", ".learning-ink-width-menu",
      ".learning-camera-dialog-backdrop", ".learning-trace-inspector", ".learning-question-image-preview-backdrop"]) {
      expect(openWithHas, layer).toBeLessThan(zIndexOf(styles, layer));
    }
    // Two rules, never one list: a browser without :has() would drop the class rule with it.
    expect(styles).not.toMatch(/:has\(\.oll-component-controls-rows\[open\]\)\s*,/);
  });

  it("marks its panel while the bar values are open (the fallback for a browser without :has())", () => {
    const { container } = render(
      <div className="learning-variable-controls is-world learning-component-controls">
        <OllComponentControls models={[]} onChange={() => undefined} />
      </div>,
    );
    const panel = container.querySelector(".learning-component-controls")!;
    const host = container.querySelector(".learning-component-controls-body")!;
    const rows = document.createElement("details");
    rows.className = "oll-component-controls-rows";
    host.append(rows);
    act(() => {
      rows.open = true;
      rows.dispatchEvent(new Event("toggle"));
    });
    expect(panel.classList.contains("is-rows-open")).toBe(true);
    act(() => {
      rows.open = false;
      rows.dispatchEvent(new Event("toggle"));
    });
    expect(panel.classList.contains("is-rows-open")).toBe(false);
  });
});
