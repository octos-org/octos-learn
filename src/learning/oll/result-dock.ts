import type { SemanticBoardState } from "octos-lesson-language";

/**
 * A lesson's final result is written just below its last card, and the practice, thinking and answer cards a lesson
 * docks under that same card would otherwise sit between the two. Where the cards dock is only layout: each still
 * belongs to the card it names. So when one of the lesson's takeaway cards (its close focus) is placed directly below
 * the card a docked card names, the docked card is laid out under the takeaway instead, and the result reads above
 * the practice. Nothing changes until the takeaway is on the board.
 */

/** The card a docked card is laid out under: its own anchor, or the takeaway written directly below it. */
export function dockAnchor(board: Pick<SemanticBoardState, "nodes"> | null | undefined, takeaways: ReadonlyArray<string> | undefined, anchor: string): string {
  if (!board || !takeaways?.length) return anchor;
  const below = takeaways.find((id) => {
    const placement = board.nodes[id]?.placement as { relation?: unknown; anchor?: unknown } | null | undefined;
    return id !== anchor && placement?.relation === "below" && placement.anchor === anchor;
  });
  return below ?? anchor;
}
