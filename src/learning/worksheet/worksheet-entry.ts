import { isCount, isFloor, QUESTION_COUNT, WARM_UP_COUNT, WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_STYLES, WORKSHEET_TOPICS, type CountRange, type WorksheetStyle, type WorksheetTopic } from "../../../services/learning-history/worksheet-request.mjs";

/**
 * Worksheets are opened on purpose only: on a development server, or in a build made with
 * VITE_ENABLE_WORKSHEET_PROTOTYPE=true. Without either there is no button, and nothing of it runs or asks the server.
 */
export const worksheetPrototypeEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_WORKSHEET_PROTOTYPE === "true";

export interface QuizChoice { style: WorksheetStyle; topic: WorksheetTopic | typeof WORKSHEET_MIXED; question_count: number;
  /** So many warm-ups before the questions, or none. Which ones is up to the service. */
  warmup_count: number }
/** More questions like one that went wrong, a floor of the tower, or a review. The service decides what is on them. */
export type SpecialSheet = { mode: "drill"; source_worksheet_id: string; source_item_id: string } | { mode: "tower"; tower_floor: number }
  | { mode: "review"; question_count?: number };
/** What a worksheet is made from: a fixed one by name, or questions from the bank. */
export type WorksheetRequest = { pack_id: "prototype-three" } | ({ pack_id: typeof WORKSHEET_BANK_ID } & (QuizChoice | SpecialSheet));

const one = <T,>(list: readonly T[], value: unknown): T | undefined => list.find((candidate) => String(candidate) === value);
/** The digits a Chinese input method types, as plain ones. */
const plainDigits = (text: string) => text.replace(/[０-９]/gu, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0));
/**
 * The count a text stands for, if it is one that can be asked for. The whole text has to be that number: nothing is left
 * out of it to make it fit, so "-1", "1.5" and "100" are no counts.
 */
export const countOf = (range: CountRange, text: unknown): number | undefined => {
  const digits = typeof text === "string" ? plainDigits(text).trim() : "";
  const count = /^[0-9]+$/u.test(digits) ? Number(digits) : undefined;
  return isCount(range, count) ? count : undefined;
};
export const styleAndTopic = (value: { style?: unknown; topic?: unknown }): Pick<QuizChoice, "style" | "topic"> | undefined => {
  const style = one(WORKSHEET_STYLES, value.style), topic = one([WORKSHEET_MIXED, ...WORKSHEET_TOPICS], value.topic);
  return style && topic ? { style, topic } : undefined;
};
/** The choice, if every part of it is one that can be asked for. */
function quizChoice(value: { [name: string]: unknown }): QuizChoice | undefined {
  const kind = styleAndTopic(value), question_count = countOf(QUESTION_COUNT, value.question_count), warmup_count = countOf(WARM_UP_COUNT, value.warmup_count);
  return kind && question_count !== undefined && warmup_count !== undefined ? { ...kind, question_count, warmup_count } : undefined;
}

const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
function specialSheet(query: URLSearchParams): SpecialSheet | undefined {
  if (query.get("worksheet") === "review") {
    if (!query.has("question_count")) return { mode: "review" };
    const count = query.get("question_count")!;
    return /^-?[0-9]+$/u.test(count) && Number.isSafeInteger(Number(count)) ? { mode: "review", question_count: Number(count) } : undefined;
  }
  const source = query.get("source") ?? "", item = query.get("item") ?? "", floor = query.get("floor") ?? "";
  if (query.get("worksheet") === "drill") return IDENTIFIER.test(source) && IDENTIFIER.test(item) ? { mode: "drill", source_worksheet_id: source, source_item_id: item } : undefined;
  return query.get("worksheet") === "tower" && /^[1-9][0-9]*$/u.test(floor) && isFloor(Number(floor)) ? { mode: "tower", tower_floor: Number(floor) } : undefined;
}

/** The worksheet this address asks for, if any. */
export function requestedWorksheet(search: string): WorksheetRequest | undefined {
  if (!worksheetPrototypeEnabled()) return undefined;
  const query = new URLSearchParams(search);
  if (query.get("worksheet") === "prototype") return { pack_id: "prototype-three" };
  const choice = query.get("worksheet") === "quiz" ? quizChoice(Object.fromEntries(query)) : specialSheet(query);
  return choice && { pack_id: WORKSHEET_BANK_ID, ...choice };
}
export const WORKSHEET_PARAMETERS = ["worksheet", "style", "topic", "question_count", "warmup_count", "source", "item", "floor"] as const;
/** A new board with this worksheet on it. */
export function worksheetHref(sheet: QuizChoice | SpecialSheet): string {
  const query: Record<string, string> = !("mode" in sheet) ? { worksheet: "quiz", style: sheet.style, topic: sheet.topic, question_count: String(sheet.question_count), warmup_count: String(sheet.warmup_count) }
    : sheet.mode === "review" ? { worksheet: "review", ...(sheet.question_count === undefined ? {} : { question_count: String(sheet.question_count) }) }
    : sheet.mode === "drill" ? { worksheet: "drill", source: sheet.source_worksheet_id, item: sheet.source_item_id } : { worksheet: "tower", floor: String(sheet.tower_floor) };
  return `/board?${new URLSearchParams(query)}`;
}
