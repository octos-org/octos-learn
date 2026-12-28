import type { SemanticBoardState } from "octos-lesson-language";
import type { PlaybackOperation } from "octos-lesson-language/player";
import { resolveShownNodes, type BoardLayout, type CameraState, type Rect } from "octos-lesson-language/web-runtime";

/**
 * The cards a stage board spotlights now (North Star M1a): OLL's `spotlightTargets`, settled for Learn's classroom.
 * An empty list dims nothing.
 *
 * - **A finished lesson dims nothing.** The playing lesson is finished once its last Step has committed and that Step
 *   is really its last: delivery has settled, or a later lesson is already in the outline. While a live lesson is
 *   still streaming, the last Step that has arrived is not the lesson's last, so the spotlight holds through its commit
 *   until the next Step arrives. A settled session that is waiting or complete dims nothing either.
 * - **Only the playing lesson's cards light.** On a board where two lessons share no region (legacy boards), OLL's
 *   spotlight can walk back into the previous lesson while a new lesson opens with speech only. A card that does not
 *   belong to the playing lesson is never lit; with none left, nothing is dimmed.
 * - **The camera's cards are never left dimmed while the lesson speaks about them.** The camera frames the Beat's
 *   declared cards (`compositionTargets`) as soon as it begins, while the spotlight takes a card only once the lesson
 *   acts on it. When a Beat speaks before it focuses a card already on the board, the camera is on that card and the
 *   spotlight elsewhere. Once the actions timed with the speech have all played (the end of its `during_speech`
 *   phase) and the two still share no card, nothing is dimmed until they do or the Beat ends: through the rest of the
 *   speech and the moment before an `after_speech` focus lands. Before that the spotlight is kept, so a focus that
 *   lands early in the speech switches the spotlight directly, with no undimmed moment.
 */
export function stageSpotlight(input: {
  /** OLL's spotlight (`spotlightTargets`). */
  spotlight: readonly string[];
  /** The cards the camera frames for the Beat (`compositionTargets`). */
  composition: readonly string[];
  board: SemanticBoardState | null | undefined;
  /** Operations applied. */
  cursor: number;
  outline: ReadonlyArray<{ id: string; steps: ReadonlyArray<{ end_cursor: number }> }>;
  /** The lesson the current Step belongs to. */
  teachingTopicId?: string;
  deliverySettled: boolean;
  waiting: boolean;
  completed: boolean;
  /** Whether the current Beat has spoken and played every action timed with its speech (`beatSpeechActionsPlayed`). */
  speechActionsPlayed: boolean;
  /** The lesson each card belongs to (`lessonOwnerOf`). */
  ownerOf?: (nodeId: string) => string | undefined;
}): string[] {
  const topicIndex = input.teachingTopicId === undefined
    ? -1
    : input.outline.findIndex((topic) => topic.id === input.teachingTopicId);
  const topicEnd = topicIndex >= 0 ? input.outline[topicIndex]!.steps.at(-1)?.end_cursor : undefined;
  const lastStepArrived = input.deliverySettled || (topicIndex >= 0 && topicIndex < input.outline.length - 1);
  const lessonFinished = (typeof topicEnd === "number" && input.cursor >= topicEnd && lastStepArrived)
    || (input.deliverySettled && (input.waiting || input.completed));
  if (lessonFinished) return [];
  const lit = topicIndex >= 0 && input.ownerOf
    ? input.spotlight.filter((nodeId) => input.ownerOf!(nodeId) === input.teachingTopicId)
    : [...input.spotlight];
  if (!lit.length || !input.speechActionsPlayed || !input.board) return lit;
  const framed = resolveShownNodes(input.board, [...input.composition]);
  return framed.length && !framed.some((nodeId) => lit.includes(nodeId)) ? [] : lit;
}

/**
 * Whether the Beat playing at `cursor` speaks and has played every action timed with its speech: its `during_speech`
 * phase has ended (true until the Beat ends). Read from the operations, so seek and play agree.
 */
export function beatSpeechActionsPlayed(operations: readonly PlaybackOperation[], cursor: number, beatId: string | undefined): boolean {
  if (!beatId) return false;
  let phaseEnded = false;
  for (let index = Math.min(cursor, operations.length) - 1; index >= 0; index -= 1) {
    const operation = operations[index]!;
    if (operation.beat_id !== beatId || operation.type === "beat.begin") return false;
    if (operation.type === "phase.end" && operation.phase === "during_speech") phaseEnded = true;
    if (operation.type === "narration.begin" && operation.narration?.text.trim()) return phaseEnded;
  }
  return false;
}

export interface StageCameraView {
  getFramedStageVisuals?: () => string[];
  layout?: BoardLayout;
  wholeWidgetFrame?: (rects: Rect[], camera: CameraState) => boolean;
}

/** OLL checks the entire request. A long marked formula can miss the safe frame while its widget fits. */
export function framedStageVisuals(view: StageCameraView, camera: CameraState, lit: readonly string[]): string[] {
  const framed = view.getFramedStageVisuals?.() ?? [];
  const { layout } = view;
  const stages = layout?.teachingStages;
  if (framed.length || !layout || !stages || !lit.length) return framed;
  const stage = stages.stageOfNode[lit[0]!];
  if (!stage || !lit.every(id => stages.stageOfNode[id] === stage)) return framed;
  return (stages.stageVisuals[stage] ?? []).filter(id =>
    layout.nodes[id] && view.wholeWidgetFrame?.([layout.nodes[id]], camera));
}

/** Camera support is additive. An empty spotlight must still leave the entire lesson lit. */
export function withFramedStageWidgets(
  lit: string[], framed: readonly string[], board: SemanticBoardState | null | undefined,
  ownerOf?: (id: string) => string | undefined, topicId?: string,
): string[] {
  if (!lit.length || !framed.length) return lit;
  const widgets = framed.filter(id => board?.nodes[id]?.kind === "sandbox_widget"
    && (!topicId || !ownerOf || ownerOf(id) === topicId));
  return [...new Set([...lit, ...widgets])];
}
