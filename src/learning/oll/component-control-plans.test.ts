import { describe, expect, it } from "vitest";
import { normalizeAuthoringLesson, reduceCanonicalEvents, type SemanticBoardState } from "octos-lesson-language";
import { componentControlPlans } from "./component-control-plans";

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
  it("gives each component card its own panel, its row values behind one closed line", () => {
    const board = boardWith(chart, ray);
    const ids = Object.keys(board.nodes);
    const plans = componentControlPlans(board, { nodeIds: ids }, "unused", () => false);
    expect(plans.map((plan) => plan.nodeId)).toEqual(ids);
    const [bar, line] = plans;
    expect(bar!.models.map((model) => model.path)).toEqual(["rows.r1.value", "rows.r2.value", "shown", "show_values", "show_mean", "show_median"]);
    // Four direct controls and the closed "bar values" line: five rows of 24 px, four gaps of 4, 12 of padding.
    expect(bar!.height).toBe(12 + 5 * 24 + 4 * 4);
    // A one-bound form: the form and a; b has no control now.
    expect(line!.models.filter((model) => !model.hidden).map((model) => model.path)).toEqual(["relation", "a"]);
    expect(line!.height).toBe(12 + 2 * 24 + 4);
    expect(plans.every((plan) => plan.shown)).toBe(true);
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
