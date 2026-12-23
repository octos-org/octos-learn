import { readerLabel, type Worksheet, type WorksheetItemResult, type WorksheetSubmission } from "./worksheet-contract";

/**
 * Reading handwritten answers, as one request with one image. The reader is told which questions are in the image and
 * what kind of answer to expect, never the answer: it copies what was written and says how sure it is. Grading is done
 * by the product service.
 */
export const WORKSHEET_TRANSCRIPTION_ACTION = "learning.worksheet.transcribe";

export interface WorksheetTranscriptionRequest {
  format: "octos.worksheet-transcription-request";
  version: 1;
  worksheet_id: string;
  submission_id: string;
  /** In the order the labelled boxes appear in the image. */
  items: { item_id: string; label: string; answer_format: "number" | "fraction" | "row"; blanks?: number }[];
}
export interface WorksheetReading {
  item_id: string;
  status: "read" | "unclear" | "service_error";
  /** For a row, `texts`: one for each part of its box. */
  text?: string;
  texts?: string[];
  confidence?: "high" | "medium" | "low";
}
export interface WorksheetTranscription {
  format: "octos.worksheet-transcription";
  version: 1;
  worksheet_id: string;
  submission_id: string;
  items: WorksheetReading[];
}
/** Reading cannot work with what is installed: the model takes no images, or Learning Coach cannot read worksheets yet. */
export class ReaderUnavailable extends Error {}
export interface WorksheetReadingOptions {
  /** The account the handwriting is of. It is sent as this account's, whichever one is selected by then. */
  owner: string;
  /** Makes the only image, with a name of its own every time. Asked for only when a new reading is needed. */
  image: () => Promise<File>;
  /** Whether the board is still open for this very account. Once it is not, nothing more is sent. */
  live: () => boolean;
  /** The learner asked for another look: a question an earlier reading failed at is then read anew. */
  again: boolean;
}
export interface WorksheetTranscriber {
  /**
   * What is written in the boxes asked about. A reading of this submission that was begun before is used, or waited
   * for; a new one is begun only when it is certain that there is none. It ends in any case, within a fixed time, by
   * failing if need be. The reply is checked by the caller.
   */
  read(request: WorksheetTranscriptionRequest, options: WorksheetReadingOptions): Promise<unknown>;
}

export function transcriptionRequest(worksheet: Worksheet, submission: WorksheetSubmission, itemIds: readonly string[]): WorksheetTranscriptionRequest {
  return {
    format: "octos.worksheet-transcription-request", version: 1,
    worksheet_id: worksheet.worksheet_id, submission_id: submission.submission_id,
    items: worksheet.items.flatMap((item) => item.kind !== "choice" && itemIds.includes(item.item_id)
      ? [{ item_id: item.item_id, label: readerLabel(worksheet, item), answer_format: item.answer_format, ...(item.blanks ? { blanks: item.blanks.length } : {}) }] : []),
  };
}

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * The reply, if it answers this request: the same worksheet and submission, and one reading for each question asked
 * about. Fields the contract does not name are dropped.
 */
export function parseTranscription(value: unknown, request: WorksheetTranscriptionRequest): WorksheetTranscription {
  const refuse = (): never => { throw new Error("The reading does not answer this worksheet request"); };
  if (!object(value) || value.format !== "octos.worksheet-transcription" || value.version !== 1
    || value.worksheet_id !== request.worksheet_id || value.submission_id !== request.submission_id || !Array.isArray(value.items)) return refuse();
  const items = (value.items as unknown[]).map((item): WorksheetReading => {
    const asked = object(item) ? request.items.find((candidate) => candidate.item_id === item.item_id) : undefined;
    if (!object(item) || !asked) return refuse();
    const { item_id } = asked, { status, text, texts, confidence } = item;
    const usable = (one: unknown): one is string => typeof one === "string" && Boolean(one.trim()) && one.length <= 64;
    const read = asked.blanks === undefined ? (usable(text) ? { text: text.trim() } : undefined)
      : Array.isArray(texts) && texts.length === asked.blanks && texts.every(usable) ? { texts: texts.map((one) => one.trim()) } : undefined;
    const sure = confidence === "high" || confidence === "medium" || confidence === "low" ? { confidence } as const : undefined;
    if (status === "read" && read && sure) return { item_id, status, ...read, ...sure };
    if (status === "unclear") return { item_id, status, ...read, ...sure };
    if (status === "service_error") return { item_id, status };
    return refuse();
  });
  if (items.length !== request.items.length || new Set(items.map((item) => item.item_id)).size !== items.length) return refuse();
  return { format: "octos.worksheet-transcription", version: 1, worksheet_id: request.worksheet_id, submission_id: request.submission_id, items };
}

/** The reading when the reader itself failed: the ink stays and each question can be tried again. */
export function failedTranscription(request: WorksheetTranscriptionRequest): WorksheetTranscription {
  return { format: "octos.worksheet-transcription", version: 1, worksheet_id: request.worksheet_id, submission_id: request.submission_id,
    items: request.items.map(({ item_id }) => ({ item_id, status: "service_error" })) };
}

/** The written questions still to be read. */
export const unreadItems = (results: readonly WorksheetItemResult[]): string[] =>
  results.filter((result) => result.status === "pending").map((result) => result.item_id);
