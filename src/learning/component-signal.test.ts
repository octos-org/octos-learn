import { describe, expect, it } from "vitest";
import {
  componentScoresSupport,
  componentSignalFields,
  componentSignalFromAnswer,
  componentSignalTrace,
  resolveComponentSignal,
  topComponents,
} from "./component-signal";

describe("component signal (owner, 2026-11-28: Jev picks the components)", () => {
  it("finds the lesson actions that declare both component fields", () => {
    const support = componentScoresSupport([
      { id: "learning.lesson.generate", input_schema: { properties: { learner_request: {}, component_scores: {}, component_scores_unavailable: {} } } },
      { id: "learning.lesson.generate-from-camera", input_schema: { properties: { component_scores: {} } } },
      { id: "learning.lesson.generate-from-selection", input_schema: { properties: { learner_request: {} } } },
      { id: "learning.selection.classify" },
    ] as never);
    expect([...support]).toEqual(["learning.lesson.generate"]);
  });

  it("sends a usable answer's probabilities as answered, never rounded", () => {
    const probabilities = { make_ten: 0.812345678, number_line_steps: 0.1, none: 0.087654322, function_plot: 0 };
    expect(componentSignalFromAnswer({ choice: "make_ten", probabilities, confidence: 0.7 })).toEqual({ component_scores: probabilities });
  });

  it("calls an answer without probabilities, with none, or with a value Coach refuses no component answer", () => {
    for (const answer of [
      undefined,
      { choice: "none", confidence: 0.5 },
      { choice: "none", probabilities: {}, confidence: 0.5 },
      { choice: "make_ten", probabilities: { make_ten: 1.01 }, confidence: 0.5 },
      { choice: "make_ten", probabilities: { make_ten: -0.1 }, confidence: 0.5 },
      { choice: "make_ten", probabilities: { make_ten: Number.NaN }, confidence: 0.5 },
      { choice: "make_ten", probabilities: { make_ten: "0.9" }, confidence: 0.5 },
    ]) expect(componentSignalFromAnswer(answer as never)).toEqual({ component_scores_unavailable: "jev_no_component_answer" });
  });

  it("puts exactly one field on the lesson request", () => {
    expect(componentSignalFields({ component_scores: { none: 0.6, make_ten: 0.4 } })).toEqual({ component_scores: { none: 0.6, make_ten: 0.4 } });
    expect(componentSignalFields({ component_scores_unavailable: "jev_timeout" })).toEqual({ component_scores_unavailable: "jev_timeout" });
  });

  it("says in the trace which field was sent, with the scores or the reason", () => {
    expect(componentSignalTrace({ component_scores: { make_ten: 0.9 } })).toEqual({ component_field: "component_scores", component_scores: { make_ten: 0.9 } });
    expect(componentSignalTrace({ component_scores_unavailable: "jev_failed" }))
      .toEqual({ component_field: "component_scores_unavailable", component_scores_unavailable: "jev_failed" });
  });

  it("ranks the top components for the debug window", () => {
    expect(topComponents({ none: 0.02, make_ten: 0.81, base_ten_trade: 0.04, number_line_steps: 0.09 }))
      .toEqual([{ id: "make_ten", score: 0.81 }, { id: "number_line_steps", score: 0.09 }, { id: "base_ten_trade", score: 0.04 }]);
  });

  it("resolves the field a lesson request sends from its gate's outcome", () => {
    const scores = { component_scores: { make_ten: 0.9, none: 0.1 } };
    expect(resolveComponentSignal(true, scores)).toEqual(scores);
    expect(resolveComponentSignal(true, { component_scores_unavailable: "jev_failed" })).toEqual({ component_scores_unavailable: "jev_failed" });
    // No gate ran (the one-tap "explain" on a selection): Jev gave no component answer.
    expect(resolveComponentSignal(true, undefined)).toEqual({ component_scores_unavailable: "jev_no_component_answer" });
    // The gate ran before the Coach's support was known: neither field, rather than a reason that is not true.
    expect(resolveComponentSignal(true, "not_asked")).toBeUndefined();
    // The action does not declare the fields.
    expect(resolveComponentSignal(false, scores)).toBeUndefined();
  });
});
