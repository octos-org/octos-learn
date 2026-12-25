import type { CanonicalEvent } from "octos-lesson-language";
import { HeadlessLessonPlayer } from "octos-lesson-language/player";

// The composed classroom recreates event objects, and can revise lesson.open
// when a new lesson contributes variables. Compare the whole accepted prefix.
export function createLessonProjection() {
  let cached: {
    revisions: string[];
    player: HeadlessLessonPlayer;
    board: ReturnType<HeadlessLessonPlayer["projectRemaining"]>;
  } | undefined;

  return (events: CanonicalEvent[] | null) => {
    if (!events?.length) return null;
    try {
      const revisions = events.map(event => JSON.stringify(event));
      const prefix = cached && cached.revisions.every((value, i) => value === revisions[i])
        ? cached : undefined;
      if (prefix && prefix.revisions.length === events.length) return prefix.board;
      const player = prefix?.player ?? new HeadlessLessonPlayer(events, { allowIncomplete: true });
      if (prefix) player.appendEvents(events.slice(prefix.revisions.length));
      const board = player.projectRemaining();
      cached = { revisions, player, board };
      return board;
    } catch {
      // appendEvents may have accepted a batch that failed during projection.
      // Recover from canonical events on the next revision.
      cached = undefined;
      return null;
    }
  };
}
