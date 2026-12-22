import { learningDocument } from "../learning-document-store";
import type { Worksheet, WorksheetSubmissionRequest } from "./worksheet-contract";

/** What this device keeps of a board's worksheet while it is being answered. The ink has its own document. */
export interface WorksheetDraft {
  version: 1;
  worksheet: Worksheet;
  choices: Record<string, string>;
  active_item_id?: string;
}
const key = (sessionId: string) => `octos-learning-worksheet:v1:${sessionId}`;

export function loadWorksheetDraft(sessionId: string, storage: Storage = localStorage): WorksheetDraft | null {
  try {
    const value = JSON.parse(storage.getItem(key(sessionId)) ?? "null") as WorksheetDraft | null;
    return value?.version === 1 && value.worksheet?.format === "octos.worksheet" && value.worksheet.session_id === sessionId
      && Array.isArray(value.worksheet.items) && typeof value.choices === "object" && value.choices ? value : null;
  } catch { return null; }
}
export function saveWorksheetDraft(draft: WorksheetDraft, storage: Storage = localStorage): void {
  try { storage.setItem(key(draft.worksheet.session_id), JSON.stringify(draft)); } catch { /* Kept in memory; the service still has the worksheet. */ }
}
export function removeWorksheetDraft(sessionId: string, storage: Storage = localStorage): void { storage.removeItem(key(sessionId)); }
/** A board with a worksheet is kept like one with handwriting, even before the server lists it. */
export const hasWorksheetDraft = (sessionId: string, storage: Storage = localStorage): boolean => storage.getItem(key(sessionId)) !== null;

/**
 * A submission on its way: saved before it is first sent, so that a reload or a lost reply sends exactly the same one
 * again, and the service records it once.
 */
const outboxKey = (worksheetId: string) => `octos-learning-worksheet-submission:v1:${worksheetId}`;
export const worksheetOutbox = {
  load: (worksheetId: string) => learningDocument.load<WorksheetSubmissionRequest>(outboxKey(worksheetId)),
  save: (worksheetId: string, request: WorksheetSubmissionRequest) => learningDocument.save(outboxKey(worksheetId), request),
  clear: (worksheetId: string) => learningDocument.save(outboxKey(worksheetId), undefined),
};
