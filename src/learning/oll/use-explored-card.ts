import { startTransition, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyLearnerSet, componentDefinition, learnerCanSet, type ComponentCardState, type JsonObject } from "octos-lesson-language";
import type { ComponentParameterInputHandler } from "octos-lesson-language/web-runtime";
import type { OllLessonRuntimeController } from "./use-oll-lesson-runtime";

/** The card being explored: the lesson's own state it was opened at, and the learner's copy of it. */
interface ExploredCard {
  nodeId: string;
  opened: string;
  card: ComponentCardState;
  /** A drag across the picture shows this until it ends, as the lesson runtime does. */
  preview?: ComponentCardState;
}

/** The card with one value set as its control may set it now; null when it may not. */
function withValue(card: ComponentCardState, path: string, value: unknown): ComponentCardState | null {
  const definition = componentDefinition(card.component);
  return learnerCanSet(definition, card, path, value) ? applyLearnerSet(definition, card, path, value) : null;
}

/**
 * Trying a picture out after the lesson. The notes around it were written for the values it was taught with, so what the
 * learner changes is a copy that only the board shows: the lesson's state, its saved copy and the record of the learner's
 * work never see it, and closing (or a reload) leaves the picture as it was, with nothing to undo.
 */
export function useExploredCard(lesson: OllLessonRuntimeController | null | undefined) {
  const [explored, setExplored] = useState<ExploredCard | null>(null);
  // Several inputs can arrive between two renders, each on top of the last.
  const current = useRef<ExploredCard | null>(null);
  const latest = useRef(lesson);
  useLayoutEffect(() => { latest.current = lesson; });
  const put = useCallback((next: ExploredCard | null) => { current.current = next; setExplored(next); }, []);

  const explore = useCallback((nodeId: string | null) => {
    const content = nodeId ? latest.current?.board?.nodes[nodeId]?.content : undefined;
    put(nodeId && content ? { nodeId, opened: JSON.stringify(content), card: structuredClone(content) as unknown as ComponentCardState } : null);
  }, [put]);

  const change = useCallback<ComponentParameterInputHandler>((nodeId, path, value, event) => {
    const now = current.current;
    if (now?.nodeId !== nodeId || event.phase === "start") return;
    // Put again also when refused: the control is drawn at the card's value.
    const next = { ...now, card: withValue(now.card, path, value) ?? now.card, preview: undefined };
    // A repeated key sends both input and change. Keep the copy current immediately, but let React
    // combine its redraws when keys arrive faster than the board can paint.
    if (event.input === "keyboard") startTransition(() => put(next));
    else put(next);
  }, [put]);

  const tap = useCallback<OllLessonRuntimeController["tapStudentCard"]>((nodeId, touch, input) => {
    const now = current.current, inert = { refused: "inert", message: "" };
    if (now?.nodeId !== nodeId) return latest.current?.tapStudentCard(nodeId, touch, input) ?? inert;
    const definition = componentDefinition(now.card.component);
    const wanted = touch.phase !== "cancel" && latest.current?.studentCardLive(nodeId) ? definition.tap?.(now.card.args, now.card.frame, touch) : undefined;
    const next = wanted && withValue(now.card, wanted.path, wanted.value);
    if (!next) { if (now.preview) put({ ...now, preview: undefined }); return inert; }
    put(touch.phase === "move" ? { ...now, preview: next } : { ...now, card: next, preview: undefined });
    return inert;
  }, [put]);

  const board = lesson?.board, playing = lesson?.playing;
  const shown = useMemo((): OllLessonRuntimeController["board"] => {
    const node = explored && !playing ? board?.nodes[explored.nodeId] : undefined;
    // The lesson's own change of the card wins over the copy.
    if (!explored || !board || !node || JSON.stringify(node.content) !== explored.opened) return null;
    return { ...board, nodes: { ...board.nodes, [node.id]: { ...node, content: (explored.preview ?? explored.card) as unknown as JsonObject } } };
  }, [board, explored, playing]);
  const runtime = useMemo(() => lesson && shown ? { ...lesson, board: shown, tapStudentCard: tap } : lesson, [lesson, shown, tap]);
  return { runtime, explore, change };
}
