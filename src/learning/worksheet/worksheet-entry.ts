import { isCount, QUESTION_COUNT, WARM_UP_COUNT, WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_STYLES, WORKSHEET_TOPICS, type CountRange, type WorksheetStyle, type WorksheetTopic } from "../../../services/learning-history/worksheet-request.mjs";

/**
 * Worksheets are opened on purpose only: on a development server, or in a build made with
 * VITE_ENABLE_WORKSHEET_PROTOTYPE=true. Without either there is no button, and nothing of it runs or asks the server.
 */
export const worksheetPrototypeEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_WORKSHEET_PROTOTYPE === "true";

export interface QuizChoice { style: WorksheetStyle; topic: WorksheetTopic | typeof WORKSHEET_MIXED; question_count: number;
  /** So many warm-ups before the questions, or none. Which ones is up to the service. */
  warmup_count: number }
/** What a worksheet is made from: a fixed one by name, or a quiz from the question bank. */
export type WorksheetRequest = { pack_id: "prototype-three" } | ({ pack_id: typeof WORKSHEET_BANK_ID } & QuizChoice);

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

/** The worksheet this address asks for, if any. */
export function requestedWorksheet(search: string): WorksheetRequest | undefined {
  if (!worksheetPrototypeEnabled()) return undefined;
  const query = new URLSearchParams(search);
  if (query.get("worksheet") === "prototype") return { pack_id: "prototype-three" };
  const choice = query.get("worksheet") === "quiz" ? quizChoice(Object.fromEntries(query)) : undefined;
  return choice && { pack_id: WORKSHEET_BANK_ID, ...choice };
}
export const WORKSHEET_PARAMETERS = ["worksheet", "style", "topic", "question_count", "warmup_count"] as const;
/** A new board with a quiz on it. */
export const quizHref = ({ style, topic, question_count, warmup_count }: QuizChoice): string =>
  `/board?${new URLSearchParams({ worksheet: "quiz", style, topic, question_count: String(question_count), warmup_count: String(warmup_count) })}`;
