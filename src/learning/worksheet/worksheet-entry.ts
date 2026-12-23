import { WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_SIZES, WORKSHEET_STYLES, WORKSHEET_TOPICS, type WorksheetSize, type WorksheetStyle, type WorksheetTopic } from "../../../services/learning-history/worksheet-request.mjs";

/**
 * Worksheets are opened on purpose only: on a development server, or in a build made with
 * VITE_ENABLE_WORKSHEET_PROTOTYPE=true. Without either there is no button, and nothing of it runs or asks the server.
 */
export const worksheetPrototypeEnabled = (): boolean =>
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_WORKSHEET_PROTOTYPE === "true";

export interface QuizChoice { size: WorksheetSize; style: WorksheetStyle; topic: WorksheetTopic | typeof WORKSHEET_MIXED;
  /** With a few warm-ups before the questions. Which ones, and how many, is up to the service. */
  warm_up: boolean }
/** What a worksheet is made from: a fixed one by name, or a quiz from the question bank. */
export type WorksheetRequest = { pack_id: "prototype-three" } | ({ pack_id: typeof WORKSHEET_BANK_ID } & QuizChoice);

const one = <T,>(list: readonly T[], value: unknown): T | undefined => list.find((candidate) => String(candidate) === value);
/** The choice, if every part of it is one that can be asked for. Warm-ups are left out only when that is said. */
export function quizChoice(value: { size?: unknown; style?: unknown; topic?: unknown; warm_up?: unknown }): QuizChoice | undefined {
  const size = one(WORKSHEET_SIZES, String(value.size)), style = one(WORKSHEET_STYLES, value.style), topic = one([WORKSHEET_MIXED, ...WORKSHEET_TOPICS], value.topic);
  return size && style && topic ? { size, style, topic, warm_up: String(value.warm_up) !== "false" } : undefined;
}

/** The worksheet this address asks for, if any. */
export function requestedWorksheet(search: string): WorksheetRequest | undefined {
  if (!worksheetPrototypeEnabled()) return undefined;
  const query = new URLSearchParams(search);
  if (query.get("worksheet") === "prototype") return { pack_id: "prototype-three" };
  const choice = query.get("worksheet") === "quiz" ? quizChoice(Object.fromEntries(query)) : undefined;
  return choice && { pack_id: WORKSHEET_BANK_ID, ...choice };
}
export const WORKSHEET_PARAMETERS = ["worksheet", "size", "style", "topic", "warm_up"] as const;
/** A new board with a quiz on it. */
export const quizHref = ({ size, style, topic, warm_up }: QuizChoice): string => `/board?${new URLSearchParams({ worksheet: "quiz", size: String(size), style, topic, warm_up: String(warm_up) })}`;
