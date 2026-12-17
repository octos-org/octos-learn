/**
 * North Star M1b (owner 2026-12-16): on a stage board, while the spotlight dims something, the cards Learn docks
 * beside other lessons' cards (question cards, task panels, thinking and answer cards) recede with those lessons.
 * Paint only: their size, place, hit targets and controls are unchanged. A card the learner is using stays at full
 * strength: one holding focus (typing, a pressed control), an expanded one (an open answer or question text), a
 * question still waiting for its lesson, a task in progress, and one holding an answer typed but not submitted. A
 * loading block is never dimmed. Cards asked from a
 * selection on the board (`.learning-selection-enhancement`) are not docked to a lesson and are left as they are:
 * nothing on them marks a question still waiting or a card being dragged, so dimming them could fade one in use.
 */

export type SpotlightState = "lit" | "dimmed" | "receded" | undefined;

/** The attributes Learn's docked cards carry, each naming the course (question id, else topic id) they belong to. */
export const DOCKED_CARD_ATTRIBUTES = ["data-question-id", "data-course-tasks-id", "data-course-reflection-id"] as const;

/** Inside a docked card, what marks it in use. */
const IN_USE = [
  ".is-expanded",
  "[aria-expanded=\"true\"]",
  ".is-pending",
  ".learning-student-task.is-in_progress",
  ".learning-student-task.is-needs_hint",
  // An answer typed and not yet submitted (an answered field is disabled; an empty one shows its placeholder).
  "input[placeholder]:not(:disabled):not(:placeholder-shown)",
].join(", ");

/**
 * The course whose docked cards stay lit, when other courses' docked cards are dimmed; null when none is. Follows
 * what the board draws (`getSpotlightStates`): nothing dims while the spotlight dims nothing (a suspension, a finished
 * lesson, the card presentation).
 */
export function dockedCardsKeptCourse(input: {
  presentation: string;
  spotlightStates: Readonly<Record<string, SpotlightState>> | undefined;
  teachingCourseId: string | undefined;
}): string | null {
  if (input.presentation !== "stage" || !input.teachingCourseId || !input.spotlightStates) return null;
  const dims = Object.values(input.spotlightStates).some((state) => state === "dimmed" || state === "receded");
  return dims ? input.teachingCourseId : null;
}

/** A CSS string literal for an attribute value. */
function cssString(value: string): string {
  return `"${value.replace(/\\/gu, "\\\\").replace(/"/gu, "\\\"").replace(/\n/gu, "\\a ")}"`;
}

/** Cards that carry a docked card's attribute but are not docked to a lesson. */
const NOT_DOCKED = ".learning-selection-enhancement";

/** Other courses' docked cards inside `scope` that are not in use: the ones `dockedDimmingCss` dims. */
export function dockedDimmedSelector(scope: string, courseId: string): string {
  const value = cssString(courseId);
  return DOCKED_CARD_ATTRIBUTES
    .map((attribute) =>
      `${scope} [${attribute}]:not([${attribute}=${value}]):not(${NOT_DOCKED}):not(:focus-within):not(:has(${IN_USE}))`)
    .join(", ");
}

/** The style rule that dims other courses' docked cards inside `scope`, as far as the board recedes other lessons. */
export function dockedDimmingCss(scope: string, courseId: string): string {
  return `${dockedDimmedSelector(scope, courseId)} { opacity: 0.2; }`;
}
