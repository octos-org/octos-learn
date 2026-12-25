/**
 * What a learner can ask a worksheet for. The page and the service read the same lists; the questions themselves are
 * the service's alone (worksheet-bank/). Identifiers are stored: never rename or reuse one, only add.
 */
export const WORKSHEET_BANK_ID = "cn-g2-spring-math";
/** How many warm-ups and how many questions a sheet can have, and has unless the learner's profile or the request says otherwise. */
export const WARM_UP_COUNT = Object.freeze({ min: 0, max: 20, usual: 3 });
export const QUESTION_COUNT = Object.freeze({ min: 1, max: 20, usual: 5 });
export const isCount = (range, value) => Number.isSafeInteger(value) && value >= range.min && value <= range.max;
export const WORKSHEET_STYLES = Object.freeze(["foundation", "thinking", "challenge"]);
export const WORKSHEET_MIXED = "mixed";
export const WORKSHEET_TOPICS = Object.freeze(["intervals", "queues", "equalizing", "patterns", "substitution", "reasoning"]);
/** What a sheet is for, when it is not an ordinary one: practice on one question that went wrong, a floor of the tower, or a review of open mistakes. */
export const WORKSHEET_MODES = Object.freeze(["drill", "tower", "review"]);
/** Only the name itself: a list with one name in it would pass for that name as a key of an object. */
export const isMode = value => typeof value === "string" && WORKSHEET_MODES.includes(value);
/** From this score on a sheet went well: a floor of the tower is cleared with it, and the next one is offered. */
export const WORKSHEET_HIGH_SCORE = 80;
/** The part of a sheet that was right, 0 to 100. Every question counts the same, warm-ups too. */
export const scoreOf = (right, total) => Math.round(right * 100 / total);
/** How many questions practice on one question has. */
export const DRILL_COUNT = 4;
export const isFloor = value => Number.isSafeInteger(value) && value >= 1 && value <= 9999;
