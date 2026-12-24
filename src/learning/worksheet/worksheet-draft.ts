import { WORKSHEET_DRAFT_PREFIX as PREFIX, WORKSHEET_READING_PREFIX, WORKSHEET_SUBMISSION_PREFIX, isDeletedBoard } from "../deleted-boards";
import { learningDocument } from "../learning-document-store";
import type { Worksheet, WorksheetSubmissionRequest } from "./worksheet-contract";
import type { WorksheetCorrections } from "./worksheet-corrections";

/** What this device keeps of a board's worksheet while it is being answered. The ink has its own document. */
export interface WorksheetDraft {
  version: 1;
  worksheet: Worksheet;
  choices: Record<string, string>;
  active_item_id?: string;
  /** Started on another device, whose ink and choices are not here. */
  started_elsewhere?: true;
  corrected?: WorksheetCorrections;
}
const isCorrections = (value: unknown): value is WorksheetCorrections => typeof value === "object" && value !== null
  && Object.values(value).every((parts) => Array.isArray(parts) && parts.every(Number.isSafeInteger));
/** `owner` is the signed-in account as the server names it, which has no colon in it. */
const key = (owner: string, sessionId: string) => `${PREFIX}${owner}:${sessionId}`;

export function loadWorksheetDraft(owner: string, sessionId: string, storage: Storage = localStorage): WorksheetDraft | null {
  try {
    const value = JSON.parse(storage.getItem(key(owner, sessionId)) ?? "null") as WorksheetDraft | null;
    if (value?.corrected !== undefined && !isCorrections(value.corrected)) delete value.corrected;
    return value?.version === 1 && value.worksheet?.format === "octos.worksheet" && value.worksheet.session_id === sessionId
      && Array.isArray(value.worksheet.items) && typeof value.choices === "object" && value.choices ? value : null;
  } catch { return null; }
}
export function saveWorksheetDraft(owner: string, draft: WorksheetDraft, storage: Storage = localStorage): void {
  if (isDeletedBoard(owner, draft.worksheet.session_id)) return;
  try { storage.setItem(key(owner, draft.worksheet.session_id), JSON.stringify(draft)); } catch { /* Kept in memory; the service still has the worksheet. */ }
}
/**
 * The job that reads a submission, kept from the moment it is known to have started: after a reload it is asked for by
 * name, and is not begun and paid for a second time.
 */
const readingKey = (owner: string, sessionId: string) => `${WORKSHEET_READING_PREFIX}${owner}:${sessionId}`;
export const worksheetReadingJob = {
  load(owner: string, sessionId: string, submissionId: string, storage: Storage = localStorage): string | undefined {
    try {
      const value = JSON.parse(storage.getItem(readingKey(owner, sessionId)) ?? "null") as { submission_id?: unknown; job_id?: unknown } | null;
      return value?.submission_id === submissionId && typeof value.job_id === "string" ? value.job_id : undefined;
    } catch { return undefined; }
  },
  save(owner: string, sessionId: string, submissionId: string, jobId: string, storage: Storage = localStorage): void {
    if (isDeletedBoard(owner, sessionId)) return;
    try { storage.setItem(readingKey(owner, sessionId), JSON.stringify({ submission_id: submissionId, job_id: jobId })); } catch { /* The board's list of jobs has it too. */ }
  },
};
/** The drafts of a board, whichever account they are of. */
const draftKeys = (sessionId: string, storage: Storage) => Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? "")
  .filter((name) => name.startsWith(PREFIX) && name.slice(name.indexOf(":", PREFIX.length) + 1) === sessionId);
export function removeWorksheetDraft(owner: string, sessionId: string, storage: Storage = localStorage): void {
  storage.removeItem(key(owner, sessionId));
  storage.removeItem(readingKey(owner, sessionId));
  storage.removeItem(`octos-learning-worksheet:v1:${sessionId}`); // From before drafts named their account; nothing reads it.
}
/** A board with a worksheet is kept like one with handwriting, even before the server lists it. */
export const hasWorksheetDraft = (sessionId: string, storage: Storage = localStorage): boolean => draftKeys(sessionId, storage).length > 0;

/**
 * A submission on its way: saved before it is first sent, so that a reload or a lost reply sends exactly the same one
 * again, and the service records it once.
 */
const outboxKey = (owner: string, worksheet: Worksheet) => `${WORKSHEET_SUBMISSION_PREFIX}${owner}:${worksheet.session_id}:${worksheet.worksheet_id}`;
export const worksheetOutbox = {
  load: (owner: string, worksheet: Worksheet) => learningDocument.load<WorksheetSubmissionRequest>(outboxKey(owner, worksheet)),
  save: (owner: string, worksheet: Worksheet, request: WorksheetSubmissionRequest) => learningDocument.save(outboxKey(owner, worksheet), request),
  clear: (owner: string, worksheet: Worksheet) => learningDocument.save(outboxKey(owner, worksheet), undefined),
};
