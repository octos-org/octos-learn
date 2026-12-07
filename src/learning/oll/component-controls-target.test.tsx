import { cleanup, render } from "@testing-library/react";
import type { ComponentControlModel } from "octos-lesson-language/web-runtime";
import { afterEach, describe, expect, it } from "vitest";

import { OllComponentControls } from "./component-controls";

// OLL decision 0032 amendment 3 (owner, 2026-12-06): when a practice task targets a bar's value, its slider is in
// sight as the task opens; the task names a parameter, never a control.
const model = (path: string, section: "main" | "rows", value: number): ComponentControlModel => ({
  key: `chart|${path}`, nodeId: "chart", path, component: "shared/bar_chart@1", type: section === "rows" ? "number" : "integer",
  label: { text: path }, value, min: 0, max: 10, step: 1, section, disabled: false, hidden: false,
});
const models = [model("shown", "main", 3), model("rows.r1.value", "rows", 7), model("rows.r2.value", "rows", 9)];

describe("a component card's controls with an open practice target", () => {
  afterEach(cleanup);

  it("open the bar values once when the task targets a bar's value, and leave them as the learner sets them", () => {
    const view = (target?: { taskId: string; nodeId: string; parameter: string; fresh?: boolean }) => (
      <div className="learning-variable-controls is-world learning-component-controls">
        <OllComponentControls models={models} onChange={() => undefined} target={target} />
      </div>
    );
    const { container, rerender } = render(view());
    const rows = () => container.querySelector<HTMLDetailsElement>(".oll-component-controls-rows")!;
    expect(rows().open).toBe(false);
    const target = { taskId: "t1", nodeId: "chart", parameter: "rows.r2.value" };
    rerender(view(target));
    expect(rows().open).toBe(true);
    // The learner closes them: the same task does not open them again.
    rows().open = false;
    rerender(view(target));
    expect(rows().open).toBe(false);
    // A task on a control in the main row opens nothing.
    rerender(view({ taskId: "t2", nodeId: "chart", parameter: "shown" }));
    expect(rows().open).toBe(false);
    // The next task on a bar's value opens them again.
    rerender(view({ taskId: "t3", nodeId: "chart", parameter: "rows.r1.value", fresh: true }));
    expect(rows().open).toBe(true);
    // A wrong attempt keeps them as the learner left them; a retry (not started again) opens them again (review of #292).
    rows().open = false;
    rerender(view({ taskId: "t3", nodeId: "chart", parameter: "rows.r1.value", fresh: false }));
    expect(rows().open).toBe(false);
    rerender(view({ taskId: "t3", nodeId: "chart", parameter: "rows.r1.value", fresh: true }));
    expect(rows().open).toBe(true);
  });
});
