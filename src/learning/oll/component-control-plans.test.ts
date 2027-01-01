import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeAuthoringLesson, reduceCanonicalEvents, type SemanticBoardState } from "octos-lesson-language";
import { COMPONENT_CONTROL_SLIDER_HEIGHT, componentControlPlans } from "./component-control-plans";

function boardWith(...contents: Array<Record<string, unknown>>): SemanticBoardState {
  const lesson = {
    dsl: "octos.lesson", version: "0.1", profile: "authoring",
    lesson: { mode: "explain", language: "en-US", title: "Components", goals: ["Look"] },
    steps: [{ key: "s", purpose: "Look", beats: contents.map((content, index) => ({
      key: `b${index}`, say: "Here it is.",
      actions: [{ do: "write", as: `card${index}`, kind: "component", role: "main_visual", content, place: { relation: "new_region" } }],
    })) }],
    close: { summary: "Done.", focus: ["card0"] },
  };
  return reduceCanonicalEvents(normalizeAuthoringLesson(lesson as never, { lessonId: "l", boardId: "b", baseRevision: 0, regionIntent: "new_topic" }));
}
const chart = { component: "shared/bar_chart@1", args: { value_label: "Votes", rows: [{ label: "apples", value: 7 }, { label: "pears", value: 3 }], shown: 1 } };
const ray = { component: "math/number_line_solution@1", args: { relation: "x>=a", a: 2 } };

describe("component control plans", () => {
  it("counts a slider as the CSS draws it: two rows whose heights add up to the plan's", () => {
    const styles = readFileSync("src/learning/learning-workspace.css", "utf8");
    const rule = styles.match(/\.oll-component-controls-main > \.oll-component-control:is\(\[data-type="number"\], \[data-type="integer"\]\) \{([^}]*)\}/u)?.[1];
    expect(rule).toBeDefined();
    const rows = rule!.match(/grid-template-rows:\s*(\d+)px\s+(\d+)px/u);
    expect(Number(rows![1]) + Number(rows![2])).toBe(COMPONENT_CONTROL_SLIDER_HEIGHT);
    expect(rule).toMatch(new RegExp(`min-height:\\s*${COMPONENT_CONTROL_SLIDER_HEIGHT}px`, "u"));
    expect(rule).toMatch(/row-gap:\s*0;/u);
  });

  it("gives each component card its own panel, its row values behind one closed line", () => {
    const board = boardWith(chart, ray);
    const ids = Object.keys(board.nodes);
    const plans = componentControlPlans(board, { nodeIds: ids }, "unused", () => false);
    expect(plans.map((plan) => plan.nodeId)).toEqual(ids);
    const [bar, line] = plans;
    expect(bar!.models.map((model) => model.path)).toEqual(["rows.r1.value", "rows.r2.value", "shown", "show_values", "show_mean", "show_median", "show_table"]);
    // Five direct controls (show_table since OLL shared 0.4.0) and the closed "bar values" line: the `shown` slider on
    // two rows (38 px; owner, 2026-12-08), four switches and the line of 24 px, five gaps of 4, 12 of padding.
    expect(bar!.height).toBe(12 + 38 + 5 * 24 + 5 * 4);
    // A one-bound form: the form (one row) and a (a slider, two rows); b has no control now.
    expect(line!.models.filter((model) => !model.hidden).map((model) => model.path)).toEqual(["relation", "a"]);
    expect(line!.height).toBe(12 + 24 + 38 + 4);
    expect(plans.every((plan) => plan.shown)).toBe(true);
  });

  it("keeps no room for a panel that is put away, and measures it anew when practice docks it", () => {
    const board = boardWith(chart, ray);
    const [bar, line] = Object.keys(board.nodes);
    const plans = (docked: (nodeId: string) => boolean) => componentControlPlans(board, { nodeIds: [bar!, line!] }, "unused", () => false, docked);
    const away = plans(() => false), practised = plans((nodeId) => nodeId === line);
    expect(away.map(({ shown, height }) => [shown, height])).toEqual([[false, 0], [false, 0]]);
    // Its controls are still known: they are what the learner opens after the lesson.
    expect(away[0]!.models.map((model) => model.path)).toContain("shown");
    expect(practised.map(({ shown }) => shown)).toEqual([false, true]);
    expect(practised[1]!.height).toBe(plans(() => true)[1]!.height);
    // A size measured while the panel was docked is never used for one that is put away.
    expect(away[1]!.signature).not.toBe(practised[1]!.signature);
  });

  it("gives the data-chart family's cards (OLL decision 0034) their panels: 30 dot values behind one closed line", () => {
    const dots = { component: "shared/dot_plot@1", args: { value_label: "Score", values: Array.from({ length: 30 }, (_, index) => ({ value: (index * 7) % 101 })) } };
    const line = { component: "shared/line_graph@1", args: { value_label: "°C", points: [{ label: "Mon", value: 18 }, { label: "Tue", value: 21 }, { label: "Wed", value: 19 }] } };
    const scatter = { component: "shared/scatter_plot@1", args: { x_label: "hours", y_label: "score", pairs: [{ x: 1, y: 15 }, { x: 2, y: 47 }, { x: 3, y: 83 }] } };
    const picture = { component: "shared/picture_graph@1", args: { value_label: "Books", icon_value: 2, rows: [{ label: "Mia", value: 8 }, { label: "Leo", value: 5 }] } };
    const board = boardWith(dots, line, scatter, picture);
    const ids = Object.keys(board.nodes);
    const plans = componentControlPlans(board, { nodeIds: ids }, "unused", () => false);
    expect(plans.map((plan) => plan.nodeId)).toEqual(ids);
    const [dotPlan, linePlan, scatterPlan, picturePlan] = plans;
    expect(dotPlan!.models.filter((model) => model.path.startsWith("values.")).length).toBe(30);
    for (const plan of plans) {
      expect(plan.models.map((model) => model.path)).toContain("show_table");
      expect(plan.models.map((model) => model.path)).toContain("shown");
      expect(plan.height).toBeLessThan(400);
    }
    expect(linePlan!.models.filter((model) => model.path.startsWith("points.")).map((model) => model.path)).toEqual(["points.r1.value", "points.r2.value", "points.r3.value"]);
    expect(scatterPlan!.models.map((model) => model.path)).toEqual(expect.arrayContaining(["pairs.r1.y", "show_best_fit", "show_own_line", "own_slope", "own_height"]));
    expect(scatterPlan!.models.map((model) => model.path)).not.toContain("pairs.r1.x");
    expect(picturePlan!.models.map((model) => model.path)).toEqual(expect.arrayContaining(["rows.r1.value", "rows.r2.value"]));
  });

  it("keeps its signature while values move, and locks a card the lesson is changing", () => {
    const board = boardWith(chart);
    const id = Object.keys(board.nodes)[0]!;
    const [plan] = componentControlPlans(board, { nodeIds: [id] }, "unused", (nodeId) => nodeId === id);
    expect(plan!.models.every((model) => model.disabled)).toBe(true);
    const moved = structuredClone(board);
    (moved.nodes[id]!.content as { args: { rows: Array<{ value: number }> } }).args.rows[0]!.value = 9;
    expect(componentControlPlans(moved, { nodeIds: [id] }, "unused", () => false)[0]!.signature).toBe(plan!.signature);
  });

  it("finds a region's cards without a node list, and leaves out hidden cards and other kinds", () => {
    const board = boardWith(chart, ray);
    const [first, second] = Object.keys(board.nodes);
    const region = board.nodes[first!]!.region_id ?? "__legacy__";
    expect(componentControlPlans(board, {}, region, () => false).map((plan) => plan.nodeId)).toContain(first);
    const hidden = structuredClone(board);
    hidden.nodes[second!]!.hidden = true;
    expect(componentControlPlans(hidden, { nodeIds: [first!, second!] }, region, () => false).map((plan) => plan.nodeId)).toEqual([first]);
    expect(componentControlPlans(null, {}, region, () => false)).toEqual([]);
  });
});

describe("a component card is a picture to Learn", () => {
  it("counts as a visual in a step's planned cards, as the same chart written as a data chart does", async () => {
    const { buildOllLessonTopics } = await import("./oll-artifacts");
    const lessonOf = (action: Record<string, unknown>) => normalizeAuthoringLesson({
      dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "en-US", title: "Chart", goals: ["Look"] },
      steps: [{ key: "s", purpose: "Look", beats: [{ key: "b", say: "Here it is.", actions: [{ do: "write", as: "card", role: "main_visual", place: { relation: "new_region" }, ...action }] }] }],
      close: { summary: "Done.", focus: ["card"] },
    } as never, { lessonId: "l", boardId: "b", baseRevision: 0, regionIntent: "new_topic" });
    const component = buildOllLessonTopics([lessonOf({ kind: "component", content: chart })]);
    const dataChart = buildOllLessonTopics([lessonOf({ kind: "data_chart", content: {
      chart: "bar", categories: [{ as: "c1", label: "apples", value: 7 }, { as: "c2", label: "pears", value: 3 }], axis: { min: 0, max: 10, step: 1 },
    } })]);
    const counts = (topics: typeof component) => Object.values(topics[0]!.plannedSteps ?? {});
    expect(counts(component)).toEqual([{ visual: 1, math: 0, text: 0 }]);
    expect(counts(component)).toEqual(counts(dataChart));
  });
});
