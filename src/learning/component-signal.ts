import type { ChoiceAnswer } from "@/api/typesafe-client";
import type { SkillActionDefinition } from "@/api/skill-actions";
import { COMPONENT_QUESTION_NAME, componentQuestion } from "octos-lesson-language/plugin-subjects";

export { COMPONENT_QUESTION_NAME, componentQuestion };

/**
 * Why a lesson request carries no component scores (owner, 2026-11-28: the
 * lesson is then plain board writing, with no component). Coach's
 * `component_scores_unavailable` takes exactly these values.
 */
export type ComponentScoresUnavailable =
  | "jev_not_configured"
  | "jev_failed"
  | "jev_timeout"
  | "jev_no_component_answer";

/**
 * The component signal sent with a lesson request: Jev's component answer as
 * answered (Coach picks from it: `none` first offers no component, otherwise
 * the top 3), or why there is none. Exactly one of the two fields is sent.
 */
export type ComponentSignal =
  | { component_scores: Record<string, number> }
  | { component_scores_unavailable: ComponentScoresUnavailable };

/**
 * The lesson actions that declare both component fields. An action without
 * them gets neither: lesson actions reject undeclared fields, and a Coach
 * without learning-coach #213 does not know them.
 */
export function componentScoresSupport(actions: readonly SkillActionDefinition[]): Set<string> {
  const support = new Set<string>();
  for (const action of actions) {
    const properties = (action.input_schema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
    if ("component_scores" in properties && "component_scores_unavailable" in properties) support.add(action.id);
  }
  return support;
}

/**
 * The signal for Jev's `component` answer. Its probabilities are sent as they
 * came. An answer without probabilities, with none, or with a value Coach
 * would refuse (not a number from 0 to 1) is no usable answer: an empty map
 * would tell Coach that nothing scored.
 */
export function componentSignalFromAnswer(answer: ChoiceAnswer | undefined): ComponentSignal {
  const probabilities = answer?.probabilities;
  const entries = probabilities && typeof probabilities === "object" ? Object.entries(probabilities) : [];
  const usable = entries.length > 0 && entries.every(([, value]) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1);
  return usable
    ? { component_scores: Object.fromEntries(entries) as Record<string, number> }
    : { component_scores_unavailable: "jev_no_component_answer" };
}

/** The lesson request fields for a signal. */
export function componentSignalFields(signal: ComponentSignal): Record<string, unknown> {
  return "component_scores" in signal
    ? { component_scores: signal.component_scores }
    : { component_scores_unavailable: signal.component_scores_unavailable };
}

/** The component answer's highest choices, highest first, for the debug window and the trace. */
export function topComponents(scores: Readonly<Record<string, number>>, count = 3): Array<{ id: string; score: number }> {
  return Object.entries(scores)
    .sort(([, a], [, b]) => b - a)
    .slice(0, count)
    .map(([id, score]) => ({ id, score }));
}

/** What a signal says in the trace: the field sent, and the scores or the reason. */
export function componentSignalTrace(signal: ComponentSignal): Record<string, unknown> {
  return "component_scores" in signal
    ? { component_field: "component_scores", component_scores: signal.component_scores }
    : { component_field: "component_scores_unavailable", component_scores_unavailable: signal.component_scores_unavailable };
}

/**
 * A turn's component signal from its gate: the signal when the gate asked
 * Jev, `"not_asked"` when the gate ran before the installed Coach's support
 * was known, or undefined when no gate ran for the turn.
 */
export type GateComponentOutcome = ComponentSignal | "not_asked" | undefined;

/**
 * The signal a lesson request sends, when its action declares the fields:
 * the gate's signal; none for a turn whose gate ran without asking (the
 * Coach's support arrived in between, so the request stays as before rather
 * than claim a reason that is not true); and for a request no gate ran for,
 * no component answer. Every lesson path runs the gate today, the one-tap
 * "explain" included (owner, 2026-11-29).
 */
export function resolveComponentSignal(declared: boolean, gate: GateComponentOutcome): ComponentSignal | undefined {
  if (!declared || gate === "not_asked") return undefined;
  return gate ?? { component_scores_unavailable: "jev_no_component_answer" };
}
