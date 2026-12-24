/**
 * An answer as it is compared and written by hand: other signs for the same thing become one, and spaces stay only where
 * they tell something, which is between the whole number and the fraction of a mixed number ("1 1/2" is not "11/2").
 * It follows what the service takes for a number (services/learning-history/numeric-answer.mjs).
 */
export const plainAnswer = (text: string): string => text
  .replace(/(\d)\s*([\u00bc-\u00be\u2150-\u215e])/gu, "$1 $2") // "1½", before it is taken apart into "1" and "1/2".
  .normalize("NFKC")
  .replace(/[−–—]/gu, "-").replace(/[⁄∕÷]/gu, "/").replace(/。/gu, ".")
  .trim().replace(/\s+/gu, " ").replace(/\s*\/\s*/gu, "/").replace(/^-\s+/u, "-");

const GROUPED = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/u;
const ungrouped = (text: string) => { const written = plainAnswer(text); return GROUPED.test(written) ? written.replace(/,/gu, "") : written; };
/** Whether these are the same answer written the same way: "1/2" and "0.5" are not. */
export const sameAnswer = (one: string | undefined, other: string | undefined): boolean => ungrouped(one ?? "") === ungrouped(other ?? "");
