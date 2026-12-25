import { scoreOf, WORKSHEET_HIGH_SCORE, type WorksheetMode } from "../../../services/learning-history/worksheet-request.mjs";
import type { WhiteboardRect } from "../whiteboard-placement";

/**
 * What the page knows about a worksheet. Reference answers are not part of it: they stay in the product service
 * (services/learning-history/worksheets.mjs), which does the grading.
 */
export type WorksheetRegion = "answer" | "scratch";

/** Only givens. Labels, colours, coordinates and SVG elements are chosen by the renderer. */
export type WorksheetDiagramData =
  | { kind: "segments"; gaps: number[] }
  | { kind: "triangles_fan"; rays: number; bars: number }
  // Shaded cells use zero-based row-major indices.
  | { kind: "grid"; rows: number; cols: number; shaded?: number[]; axis?: "vertical" }
  // Row and column increase towards the viewer from the back corner.
  | { kind: "unit_cubes"; heights: number[][] }
  | ({ kind: "rectilinear_perimeter"; width: number; height: number }
    & ({ steps: number; cuts?: never } | { cuts: number; steps?: never }))
  | { kind: "joined_squares"; count: number; side: number }
  | { kind: "clock"; hour: number; minute: number }
  | { kind: "matchsticks"; shape: "triangles" | "squares" };

interface WorksheetItemBase {
  item_id: string;
  /** As printed beside the question: "3", or "热身 1". */
  label: string;
  /** The part of the worksheet it is in, when that is divided. */
  section_id?: string;
  prompt: string;
  diagram?: WorksheetDiagramData;
  /** A short question, one of two side by side. No room is kept for its result: see `shownSheet`. */
  compact?: true;
  item_bbox: WhiteboardRect;
  /** On a page: where the prompt is, and the one line its result has. */
  prompt_bbox?: WhiteboardRect;
  result_bbox?: WhiteboardRect;
}
export interface WorksheetChoiceItem extends WorksheetItemBase {
  kind: "choice";
  choices: { choice_id: string; text: string }[];
  choices_bbox?: WhiteboardRect;
  /** Room to work it out. Worksheets from before there were pages have none. */
  scratch_bbox?: WhiteboardRect;
}
export interface WorksheetWrittenItem extends WorksheetItemBase {
  kind: "fill_blank" | "calculation";
  /** `row`: one answer in several parts, such as a quotient and what is left over. Its box is divided evenly. */
  answer_format: "number" | "fraction" | "row";
  /** The names of a row's parts, left to right. */
  blanks?: string[];
  answer_bbox: WhiteboardRect;
  scratch_bbox: WhiteboardRect;
}
export type WorksheetItem = WorksheetChoiceItem | WorksheetWrittenItem;

/** A named part of a worksheet: the warm-ups, or the questions proper. Each is counted for itself. */
export interface WorksheetSection { section_id: string; title: string; bbox: WhiteboardRect }

/** One screen of a worksheet, all of one size. */
export interface WorksheetPage { page_id: string; section_id?: string; bbox: WhiteboardRect }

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
  /** Missing on an ordinary one, and on all from before there were others. */
  mode?: WorksheetMode;
  /** Practice on one question: of which sheet, and what it was about. */
  source_worksheet_id?: string;
  focus_family_id?: string;
  focus_topic?: string;
  /** Which floor of the tower this is, from 1. */
  tower_floor?: number;
  frame: WhiteboardRect;
  header: WhiteboardRect;
  footer: WhiteboardRect;
  sections?: WorksheetSection[];
  /** Missing on worksheets from before there were pages: those are one long strip. */
  pages?: WorksheetPage[];
  /** With pages: every question at a glance, on the last one. */
  overview?: WhiteboardRect;
  items: WorksheetItem[];
}
export type PagedWorksheet = Worksheet & { pages: WorksheetPage[] };
export const isPaged = (worksheet: Worksheet | null | undefined): worksheet is PagedWorksheet => Boolean(worksheet?.pages?.length);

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
  /** What was read or confirmed; for a row, one text for each blank. */
  recognized_text?: string;
  recognized_texts?: string[];
  /** Counted up by the service with every change of this result. */
  revision: number;
  /** How the question is solved. Sent only once the question is settled. */
  explanation?: string;
  expected_answer?: string;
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
  /** The highest floor of the tower this account has cleared, 0 before the first. */
  tower_cleared?: number;
  /** Counted up by the service with every change of the account's record: which of two `tower_cleared` is the later one. */
  tower_revision?: number;
}
export interface WorksheetState { worksheet: Worksheet | null; submission: WorksheetSubmission | null }
export interface WorksheetSubmissionRequest { submission_id: string; choices: Record<string, string>; ink: WorksheetInk }

/** How the reader tells questions apart: by their place on the sheet. What is printed beside them can be any text. */
export const readerLabel = (worksheet: Worksheet, item: WorksheetItem): string => String(worksheet.items.indexOf(item) + 1);
export const isWrittenItem = (item: WorksheetItem): item is WorksheetWrittenItem => item.kind !== "choice";

/** Every box the learner writes in. */
const collectBoxes = (worksheet: Worksheet): { item_id: string; region: WorksheetRegion; box: WhiteboardRect }[] => worksheet.items.flatMap((item) => [
  ...(isWrittenItem(item) ? [{ item_id: item.item_id, region: "answer" as const, box: item.answer_bbox }] : []),
  ...(item.scratch_bbox ? [{ item_id: item.item_id, region: "scratch" as const, box: item.scratch_bbox }] : []),
]);

const boxes = new WeakMap<Worksheet, ReturnType<typeof collectBoxes>>();
export function writingBoxes(worksheet: Worksheet) {
  let result = boxes.get(worksheet);
  if (!result) {
    result = collectBoxes(worksheet);
    boxes.set(worksheet, result);
  }
  return result;
}

const contains = (rect: WhiteboardRect, point: { x: number; y: number }) => point.x >= rect.x && point.y >= rect.y
  && point.x <= rect.x + rect.width && point.y <= rect.y + rect.height;

/** The box a point is in, or null. There is no nearest-box fallback: ink outside every box belongs to no question. */
export function worksheetRegionAt(worksheet: Worksheet, point: { x: number; y: number }): { item_id: string; region: WorksheetRegion } | null {
  for (const { item_id, region, box } of writingBoxes(worksheet)) if (contains(box, point)) return { item_id, region };
  return null;
}

/** The questions with no answer yet: scratch work alone is not an answer. */
export function unansweredItems(worksheet: Worksheet, choices: Record<string, string>, answered: readonly string[]): string[] {
  return worksheet.items.filter((item) => item.kind === "choice" ? !choices[item.item_id] : !answered.includes(item.item_id))
    .map((item) => item.item_id);
}

const OPEN: readonly WorksheetItemStatus[] = ["pending", "unclear", "service_error"];
export const isSettled = (result: Pick<WorksheetItemResult, "status">): boolean => !OPEN.includes(result.status);
/** The parts of a written answer, for reading and for confirming: one, or one for each blank of a row. */
export const answerParts = (item: WorksheetWrittenItem): number => item.blanks?.length ?? 1;
export const recognizedTexts = (result: WorksheetItemResult): string[] => result.recognized_texts ?? (result.recognized_text === undefined ? [] : [result.recognized_text]);
/** What the learner answered, as one line: "每人 6，还剩 1". Empty when nothing was: a row's names are no answer. */
export function answerLine(item: WorksheetItem, result: WorksheetItemResult): string {
  const texts = recognizedTexts(result);
  if (!texts.some((text) => text.trim())) return "";
  return item.kind !== "choice" && item.blanks ? item.blanks.map((blank, index) => `${blank} ${texts[index] ?? ""}`.trim()).join("，") : texts.join("");
}

/** How many questions are right, for each part of the worksheet that has a name, or for the whole of it. */
export function worksheetScores(worksheet: Worksheet, results: readonly WorksheetItemResult[]): { title?: string; right: number; total: number }[] {
  const correct = new Set(results.filter((result) => result.status === "correct").map((result) => result.item_id));
  const parts: { section_id?: string; title?: string }[] = worksheet.sections ?? [{}];
  return parts.map(({ section_id, title }) => {
    const items = worksheet.items.filter((item) => item.section_id === section_id);
    return { title, total: items.length, right: items.filter((item) => correct.has(item.item_id)).length };
  });
}

/** The mark out of 100 for the whole paper, warm-ups included. Null until every question is settled. */
export function worksheetPercent(worksheet: Worksheet, results: readonly WorksheetItemResult[]): number | null {
  const settled = new Set(results.filter(isSettled).map((result) => result.item_id));
  if (!worksheet.items.length || !worksheet.items.every((item) => settled.has(item.item_id))) return null;
  return scoreOf(results.filter((result) => result.status === "correct").length, worksheet.items.length);
}

/**
 * The floor of the tower that is next. `first`: no floor cleared yet. `next`: after an ordinary sheet, where the learner
 * left off. `on`: this floor is cleared. `retry`: it is not, and is asked again with new questions. Never a floor that is
 * not open: when a board further down was deleted, the way on starts from what is still cleared.
 */
export interface Climb { floor: number; from: "first" | "next" | "on" | "retry" }
export function climbOf(worksheet: Worksheet, submission: WorksheetSubmission): Climb | null {
  const percent = worksheetPercent(worksheet, submission.results), { mode, tower_floor } = worksheet;
  if (percent === null) return null;
  const high = percent >= WORKSHEET_HIGH_SCORE;
  const cleared = submission.tower_cleared;
  if (mode === "tower" && tower_floor !== undefined) {
    const climb: Climb = high ? { floor: tower_floor + 1, from: "on" } : { floor: tower_floor, from: "retry" };
    return cleared !== undefined && climb.floor > cleared + 1 ? { floor: cleared + 1, from: "next" } : climb;
  }
  if (mode !== undefined || !high || cleared === undefined) return null;
  return { floor: cleared + 1, from: cleared ? "next" : "first" };
}

/**
 * What the page knows of a submission together with one more answer from the service. Each request about one item is
 * answered with all of them as they were then, and answers can arrive out of order, so every item keeps its latest
 * revision. A lesson the page has linked is newer than one in an answer. How far the tower is cleared is taken from the
 * later answer as well, also when that is less than before.
 */
export function mergeSubmission(current: WorksheetSubmission | null, incoming: WorksheetSubmission): WorksheetSubmission {
  if (current?.submission_id !== incoming.submission_id) return incoming;
  const results = incoming.results.map((result) => {
    const known = current.results.find((candidate) => candidate.item_id === result.item_id);
    if (!known) return result;
    const latest = known.revision > result.revision ? known : result;
    const lesson = known.lesson_turn_id ?? result.lesson_turn_id;
    return lesson === undefined ? latest : { ...latest, lesson_turn_id: lesson };
  });
  const { tower_cleared, tower_revision } = incoming.tower_cleared === undefined || (current.tower_revision ?? 0) > (incoming.tower_revision ?? 0) ? current : incoming;
  return { ...incoming, results, grading: results.every(isSettled) ? "complete" : "open",
    ...(tower_cleared === undefined ? {} : { tower_cleared }), ...(tower_revision === undefined ? {} : { tower_revision }) };
}
