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

  it("mark the open task's target control while the task is open, and nothing once no task on the card is open", () => {
    // OLL decision 0032 amendment 5 (owner, 2026-12-08): a card task has no hints; the program marks the control it changes.
    const view = (target?: { taskId: string; nodeId: string; parameter: string; fresh?: boolean }) => (
      <div className="learning-variable-controls is-world learning-component-controls">
        <OllComponentControls models={models} onChange={() => undefined} target={target} />
      </div>
    );
    const marked = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".oll-component-control[data-target]")]
      .map((control) => control.querySelector("input")?.getAttribute("aria-label") ?? control.textContent ?? "");
    const { container, rerender } = render(view());
    expect(marked(container)).toEqual([]);
    rerender(view({ taskId: "t1", nodeId: "chart", parameter: "rows.r2.value", fresh: true }));
    expect(marked(container)).toHaveLength(1);
    expect(container.querySelector(".oll-component-control[data-target] input")).toBe(
      [...container.querySelectorAll<HTMLElement>(".oll-component-controls-row-list .oll-component-control")][1]!.querySelector("input"));
    // Every render keeps it (the view marks again after it draws).
    rerender(view({ taskId: "t1", nodeId: "chart", parameter: "rows.r2.value", fresh: false }));
    expect(marked(container)).toHaveLength(1);
    // The next task moves it; no task clears it.
    rerender(view({ taskId: "t2", nodeId: "chart", parameter: "shown", fresh: true }));
    expect(container.querySelectorAll(".oll-component-control[data-target]")).toHaveLength(1);
    expect(container.querySelector(".oll-component-controls-row-list .oll-component-control[data-target]")).toBeNull();
    rerender(view());
    expect(marked(container)).toEqual([]);
  });

  it("mark each lesson's open target on its own card, two cards at once (OLL decision 0038)", () => {
    // Each lesson's practice opens on its own, so two cards can each have an open task; each marks only its own control.
    const second = models.map((item) => ({ ...item, key: item.key.replace("chart|", "chart-2|"), nodeId: "chart-2" }));
    const { container } = render(<>
      <div className="learning-variable-controls is-world learning-component-controls" data-card="chart">
        <OllComponentControls models={models} onChange={() => undefined} target={{ taskId: "t1", nodeId: "chart", parameter: "shown", fresh: true }} />
      </div>
      <div className="learning-variable-controls is-world learning-component-controls" data-card="chart-2">
        <OllComponentControls models={second} onChange={() => undefined} target={{ taskId: "v1_t1", nodeId: "chart-2", parameter: "rows.r1.value", fresh: true }} />
      </div>
    </>);
    const card = (id: string) => container.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
    expect(card("chart").querySelectorAll(".oll-component-control[data-target]")).toHaveLength(1);
    expect(card("chart").querySelector(".oll-component-controls-row-list .oll-component-control[data-target]")).toBeNull();
    expect(card("chart-2").querySelectorAll(".oll-component-control[data-target]")).toHaveLength(1);
    expect(card("chart-2").querySelector(".oll-component-control[data-target] input")).toBe(
      [...card("chart-2").querySelectorAll<HTMLElement>(".oll-component-controls-row-list .oll-component-control")][0]!.querySelector("input"));
  });
});
