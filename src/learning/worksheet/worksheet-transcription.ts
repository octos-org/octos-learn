import type { Worksheet, WorksheetItemResult, WorksheetSubmission } from "./worksheet-contract";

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
  items: { item_id: string; label: string; answer_format: "number" }[];
}
export interface WorksheetReading {
  item_id: string;
  status: "read" | "unclear" | "service_error";
  text?: string;
  confidence?: "high" | "medium" | "low";
}
export interface WorksheetTranscription {
  format: "octos.worksheet-transcription";
  version: 1;
  worksheet_id: string;
  submission_id: string;
  items: WorksheetReading[];
}
export interface WorksheetTranscriber {
  /** `image` is the only image, with a name of its own on every attempt. The reply is checked by the caller. */
  transcribe(request: WorksheetTranscriptionRequest, image: File): Promise<unknown>;
}

export function transcriptionRequest(worksheet: Worksheet, submission: WorksheetSubmission, itemIds: readonly string[]): WorksheetTranscriptionRequest {
  return {
    format: "octos.worksheet-transcription-request", version: 1,
    worksheet_id: worksheet.worksheet_id, submission_id: submission.submission_id,
    items: worksheet.items.flatMap((item) => item.kind !== "choice" && itemIds.includes(item.item_id)
      ? [{ item_id: item.item_id, label: item.label, answer_format: item.answer_format }] : []),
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
    if (!object(item) || !request.items.some((asked) => asked.item_id === item.item_id)) return refuse();
    const { item_id, status, text, confidence } = item;
    const read = typeof text === "string" && text.trim() && text.length <= 64 ? { text: text.trim() } : {};
    const sure = confidence === "high" || confidence === "medium" || confidence === "low" ? { confidence } : {};
    if (status === "read" && read.text && sure.confidence) return { item_id: item_id as string, status, ...read, ...sure } as WorksheetReading;
    if (status === "unclear") return { item_id: item_id as string, status, ...read, ...sure } as WorksheetReading;
    if (status === "service_error") return { item_id: item_id as string, status };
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

declare global {
  interface Window {
    /** Development and tests only: what the stub reads for each question. */
    __worksheetReadings?: Record<string, Omit<WorksheetReading, "item_id">>;
    /** Development and tests only: the requests and images the stub was given. */
    __worksheetTranscriptions?: { request: WorksheetTranscriptionRequest; image: File }[];
  }
}

/**
 * Stands in for the reader until its service exists. It recognizes nothing: a question is "unclear", so the learner
 * confirms what they wrote, unless a development page or a test says what to read.
 */
export function stubTranscriber(): WorksheetTranscriber {
  return {
    async transcribe(request, image) {
      if (import.meta.env.DEV) (window.__worksheetTranscriptions ??= []).push({ request, image });
      const readings = import.meta.env.DEV ? window.__worksheetReadings : undefined;
      return { format: "octos.worksheet-transcription", version: 1, worksheet_id: request.worksheet_id, submission_id: request.submission_id,
        items: request.items.map(({ item_id }) => ({ item_id, ...(readings?.[item_id] ?? { status: "unclear" }) })) };
    },
  };
}
