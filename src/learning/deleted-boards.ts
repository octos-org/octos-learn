import { getSelectedProfileId } from "../api/client";

/**
 * Boards the learner deleted on this device, each with the account it was deleted from. Their handwriting may still be on
 * its way to storage, from an editor being closed or from another page, so the mark is kept, where every page reads it.
 */
const KEY = "octos-learning-deleted-boards:v2";
const KEPT = 200;
const INK_PREFIX = "octos-learning-ink:v1:";
export const SESSION_LIST_PREFIX = "octos_learning_sessions_v2:";
export const WORKSHEET_DRAFT_PREFIX = "octos-learning-worksheet:v2:";
/** The reading of a worksheet's handwriting that was begun last, by account and board. */
export const WORKSHEET_READING_PREFIX = "octos-learning-worksheet-reading:v1:";
export const WORKSHEET_SUBMISSION_PREFIX = "octos-learning-worksheet-submission:v2:";

/** "account:board"; an account has no colon in its name. */
const mark = (owner: string, sessionId: string) => `${owner}:${sessionId}`;
/** Also in memory, should the mark not fit in storage. */
const deletedHere = new Set<string>();

function storedMarks(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry !== "") : [];
  } catch { return []; }
}
const marks = () => [...deletedHere, ...storedMarks()];
const activeAccount = () => getSelectedProfileId() ?? "anonymous";

export const isDeletedBoard = (owner: string, sessionId: string): boolean => marks().includes(mark(owner, sessionId));
export function markBoardDeleted(owner: string, sessionId: string): void {
  const added = mark(owner, sessionId);
  deletedHere.add(added);
  try { localStorage.setItem(KEY, JSON.stringify([...storedMarks().filter((entry) => entry !== added), added].slice(-KEPT))); }
  catch { /* Kept in memory. */ }
}

/** Whether another account on this device has the board too: in its list, or with a worksheet on it. */
function heldByAnotherAccount(sessionId: string): boolean {
  const active = activeAccount(), own = `${SESSION_LIST_PREFIX}${encodeURIComponent(active)}`;
  return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "").some((name) =>
    name.startsWith(SESSION_LIST_PREFIX) ? name !== own && Boolean(localStorage.getItem(name)?.includes(JSON.stringify(sessionId)))
      : name.startsWith(WORKSHEET_DRAFT_PREFIX) && name.endsWith(`:${sessionId}`) && name !== `${WORKSHEET_DRAFT_PREFIX}${mark(active, sessionId)}`);
}

/**
 * Whether a stored document went with a board its account deleted: a worksheet's handwriting or submission, which name
 * the account, or the board's own handwriting, which does not. The latter goes only when the account in use deleted the
 * board and no other account on this device has it.
 */
export function belongsToDeletedBoard(key: string): boolean {
  const within = (name: string, entry: string) => name === entry || name.startsWith(`${entry}:`);
  if (key.startsWith(WORKSHEET_SUBMISSION_PREFIX)) return marks().some((entry) => within(key.slice(WORKSHEET_SUBMISSION_PREFIX.length), entry));
  if (!key.startsWith(INK_PREFIX)) return false;
  const board = key.slice(INK_PREFIX.length);
  const [, sheetBoard, sheetOwner] = /^(.+):worksheet:([^:]+):[^:]+$/u.exec(board) ?? [];
  if (sheetBoard && sheetOwner) return isDeletedBoard(sheetOwner, sheetBoard);
  const active = mark(activeAccount(), "");
  const deleted = marks().find((entry) => entry.startsWith(active) && within(board, entry.slice(active.length)));
  return deleted !== undefined && !heldByAnotherAccount(deleted.slice(active.length));
}
