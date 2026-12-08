import { readFileSync } from "node:fs";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { OllComponentControls } from "./component-controls";

// Owner, 2026-12-07: a component card's values opened as a list floating over the card (upward when the screen had no
// room below), covering its chart, its table and the panel's own switches (Show table could not be clicked). The values
// now open inside the panel, which grows downward; the board lays out again around the taller panel.
const styles = readFileSync("src/learning/learning-workspace.css", "utf8");

/** The declarations of every rule whose selector list names a selector containing `part`. */
function rulesNaming(css: string, part: string): { selector: string; body: string }[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => selectors.split(",").map((selector) => selector.trim())
      .filter((selector) => selector.includes(part)).map((selector) => ({ selector, body })));
}

describe("a component card's values", () => {
  afterEach(cleanup);

  it("open inside the panel, never as a list floating over the card", () => {
    const list = rulesNaming(styles, ".oll-component-controls-row-list");
    expect(list.length).toBeGreaterThan(0);
    for (const rule of list) expect(rule.body, rule.selector).not.toMatch(/(?:^|[;\s])position:\s*(?:absolute|fixed)/);
    // No placement above the panel and no raised panel while the values are open: nothing floats to be stacked.
    expect(rulesNaming(styles, ".opens-up")).toEqual([]);
    expect(rulesNaming(styles, "is-rows-open")).toEqual([]);
    expect(rulesNaming(styles, ":has(.oll-component-controls-rows[open])")).toEqual([]);
  });

  it("set no placement on the panel or the section when they open", () => {
    const { container } = render(
      <div className="learning-variable-controls is-world learning-component-controls">
        <OllComponentControls models={[]} onChange={() => undefined} />
      </div>,
    );
    const panel = container.querySelector(".learning-component-controls")!;
    const host = container.querySelector(".learning-component-controls-body")!;
    const rows = document.createElement("details");
    rows.className = "oll-component-controls-rows";
    rows.append(Object.assign(document.createElement("div"), { className: "oll-component-controls-row-list" }));
    host.append(rows);
    act(() => {
      rows.open = true;
      rows.dispatchEvent(new Event("toggle"));
    });
    expect(panel.className).toBe("learning-variable-controls is-world learning-component-controls");
    expect(rows.className).toBe("oll-component-controls-rows");
  });
});
