/**
 * What a learner can ask a worksheet for. The page and the service read the same lists; the questions themselves are
 * the service's alone (worksheet-bank/). Identifiers are stored: never rename or reuse one, only add.
 */
export const WORKSHEET_BANK_ID = "cn-g2-spring-math";
/** The page offers five for now; ten is served, and waits for more use of the short one. */
export const WORKSHEET_SIZES = Object.freeze([5, 10]);
export const WORKSHEET_STYLES = Object.freeze(["foundation", "thinking"]);
export const WORKSHEET_MIXED = "mixed";
export const WORKSHEET_TOPICS = Object.freeze(["intervals", "queues", "equalizing", "patterns", "substitution", "reasoning"]);
