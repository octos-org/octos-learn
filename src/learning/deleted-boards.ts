/**
 * Boards the learner deleted on this device. Their handwriting may still be on its way to storage, from an editor being
 * closed or from another page, so the mark is kept, where every page reads it. Board identifiers are never used again.
 */
const KEY = "octos-learning-deleted-boards:v1";
const KEPT = 200;
const INK_PREFIX = "octos-learning-ink:v1:";
export const WORKSHEET_SUBMISSION_PREFIX = "octos-learning-worksheet-submission:v2:";

/** Also in memory, should the mark not fit in storage. */
const deletedHere = new Set<string>();

function deletedBoards(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && id !== "") : [];
  } catch { return []; }
}
const allDeletedBoards = () => [...deletedHere, ...deletedBoards()];
export const isDeletedBoard = (sessionId: string): boolean => allDeletedBoards().includes(sessionId);
export function markBoardDeleted(sessionId: string): void {
  deletedHere.add(sessionId);
  try { localStorage.setItem(KEY, JSON.stringify([...deletedBoards().filter((id) => id !== sessionId), sessionId].slice(-KEPT))); }
  catch { /* Kept in memory. */ }
}

/** Whether a stored document is a deleted board's handwriting (any of its ink documents) or worksheet submission. */
export function belongsToDeletedBoard(key: string): boolean {
  const board = key.startsWith(INK_PREFIX) ? key.slice(INK_PREFIX.length)
    // After the account, which has no colon in it.
    : key.startsWith(WORKSHEET_SUBMISSION_PREFIX) ? key.slice(key.indexOf(":", WORKSHEET_SUBMISSION_PREFIX.length) + 1) : null;
  return board !== null && allDeletedBoards().some((id) => board === id || board.startsWith(`${id}:`));
}
