import type { WhiteboardRect } from "../whiteboard-placement";

/**
 * What the page knows about a worksheet. Reference answers are not part of it: they stay in the product service
 * (services/learning-history/worksheets.mjs), which does the grading.
 */
export type WorksheetRegion = "answer" | "scratch";

interface WorksheetItemBase {
  item_id: string;
  label: string;
  prompt: string;
  item_bbox: WhiteboardRect;
}
export interface WorksheetChoiceItem extends WorksheetItemBase {
  kind: "choice";
  choices: { choice_id: string; text: string }[];
}
export interface WorksheetWrittenItem extends WorksheetItemBase {
  kind: "fill_blank" | "calculation";
  answer_format: "number";
  answer_bbox: WhiteboardRect;
  scratch_bbox: WhiteboardRect;
}
export type WorksheetItem = WorksheetChoiceItem | WorksheetWrittenItem;

/** All boxes are world coordinates, fixed when the worksheet was created. */
export interface Worksheet {
  format: "octos.worksheet";
  version: 1;
  worksheet_id: string;
  session_id: string;
  pack_id: string;
  pack_version: string;
  language: string;
  title: string;
  created_at: string;
  frame: WhiteboardRect;
  header: WhiteboardRect;
  footer: WhiteboardRect;
  items: WorksheetItem[];
}

export interface WorksheetInkPath { d: string; fill: string; stroke: string; stroke_width: number }
export interface WorksheetInkStroke { stroke_id: string; item_id: string; region: WorksheetRegion; paths: WorksheetInkPath[] }
/** The learner's own strokes at submission, in world coordinates. */
export interface WorksheetInk { format: "octos.worksheet-ink"; version: 1; strokes: WorksheetInkStroke[] }

/**
 * `pending`: written, not read yet. `unclear`: could not be read for certain, so the learner confirms it; it is not a
 * wrong answer. `service_error`: reading failed technically and can be tried again.
 */
export type WorksheetItemStatus = "pending" | "correct" | "incorrect" | "unanswered" | "unclear" | "service_error";
export interface WorksheetItemResult {
  item_id: string;
  status: WorksheetItemStatus;
  source?: "choice" | "recognition" | "learner";
  recognized_text?: string;
  confidence?: "high" | "medium" | "low";
  lesson_turn_id?: string;
}
export interface WorksheetSubmission {
  submission_id: string;
  submitted_at: string;
  choices: Record<string, string>;
  ink: WorksheetInk;
  results: WorksheetItemResult[];
  grading: "open" | "complete";
}
export interface WorksheetState { worksheet: Worksheet | null; submission: WorksheetSubmission | null }
export interface WorksheetSubmissionRequest { submission_id: string; choices: Record<string, string>; ink: WorksheetInk }

export const isWrittenItem = (item: WorksheetItem): item is WorksheetWrittenItem => item.kind !== "choice";

const contains = (rect: WhiteboardRect, point: { x: number; y: number }) => point.x >= rect.x && point.y >= rect.y
  && point.x <= rect.x + rect.width && point.y <= rect.y + rect.height;

/** The box a point is in, or null. There is no nearest-box fallback: ink outside every box belongs to no question. */
export function worksheetRegionAt(worksheet: Worksheet, point: { x: number; y: number }): { item_id: string; region: WorksheetRegion } | null {
  for (const item of worksheet.items) {
    if (!isWrittenItem(item)) continue;
    if (contains(item.answer_bbox, point)) return { item_id: item.item_id, region: "answer" };
    if (contains(item.scratch_bbox, point)) return { item_id: item.item_id, region: "scratch" };
  }
  return null;
}

/** The questions with no answer yet: scratch work alone is not an answer. */
export function unansweredItems(worksheet: Worksheet, choices: Record<string, string>, answered: readonly string[]): string[] {
  return worksheet.items.filter((item) => item.kind === "choice" ? !choices[item.item_id] : !answered.includes(item.item_id))
    .map((item) => item.item_id);
}
