/**
 * What a learner can ask a worksheet for. The page and the service read the same lists; the questions themselves are
 * the service's alone (worksheet-bank/). Identifiers are stored: never rename or reuse one, only add.
 */
export const WORKSHEET_BANK_ID = "cn-g2-spring-math";
/** How many warm-ups and how many questions a sheet can have, and has unless the learner's profile or the request says otherwise. */
export const WARM_UP_COUNT = Object.freeze({ min: 0, max: 20, usual: 3 });
export const QUESTION_COUNT = Object.freeze({ min: 1, max: 20, usual: 5 });
export const isCount = (range, value) => Number.isSafeInteger(value) && value >= range.min && value <= range.max;
export const WORKSHEET_STYLES = Object.freeze(["foundation", "thinking"]);
export const WORKSHEET_MIXED = "mixed";
export const WORKSHEET_TOPICS = Object.freeze(["intervals", "queues", "equalizing", "patterns", "substitution", "reasoning"]);
