// Copied unchanged from the pinned octos-lesson-language package (core/numeric-answer), because this service is deployed
// without node_modules. worksheets.test.mjs fails when the copy and the pinned package differ.
const FULL_WIDTH = {
    "－": "-", "−": "-", "–": "-", "／": "/", "÷": "/", "．": ".", "。": ".", "，": ",", "　": " ",
};
function normalize(text) {
    return text
        .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
        .replace(/[－−–／÷．。，　]/g, (char) => FULL_WIDTH[char])
        .trim()
        .replace(/\s+/g, " ")
        .replace(/\s*\/\s*/g, "/")
        .replace(/^-\s+/, "-");
}
const INTEGER = /^(-?)(\d{1,3}(?:,\d{3})+|\d+)$/;
const DECIMAL = /^(-?)(\d{1,3}(?:,\d{3})+|\d*)\.(\d+)$/;
const FRACTION = /^(-?)(\d+)\/(\d+)$/;
const MIXED = /^(-?)(\d+) (\d+)\/(\d+)$/;
function safe(...values) {
    return values.every(Number.isSafeInteger);
}
export function parseNumericAnswer(text) {
    if (typeof text !== "string" || text.length > 64)
        return undefined;
    const written = normalize(text);
    let match = INTEGER.exec(written);
    if (match) {
        const value = Number(match[2].replace(/,/g, ""));
        if (!safe(value))
            return undefined;
        return { value: match[1] && value !== 0 ? -value : value, form: "integer" };
    }
    match = DECIMAL.exec(written);
    if (match) {
        const value = Number(`${match[2].replace(/,/g, "") || "0"}.${match[3]}`);
        if (!Number.isFinite(value))
            return undefined;
        return { value: match[1] && value !== 0 ? -value : value, form: "decimal" };
    }
    match = FRACTION.exec(written);
    if (match) {
        const numerator = Number(match[2]), denominator = Number(match[3]);
        if (!safe(numerator, denominator) || denominator === 0)
            return undefined;
        const value = numerator / denominator;
        return { value: match[1] && value !== 0 ? -value : value, form: "fraction", numerator, denominator };
    }
    match = MIXED.exec(written);
    if (match) {
        const whole = Number(match[2]), numerator = Number(match[3]), denominator = Number(match[4]);
        // A mixed number's fraction part is proper; "2 5/4" is not a way to write 3 1/4.
        if (!safe(whole, numerator, denominator) || denominator === 0
            || numerator === 0 || numerator >= denominator || !safe(whole * denominator + numerator))
            return undefined;
        const value = (whole * denominator + numerator) / denominator;
        return { value: match[1] ? -value : value, form: "mixed", numerator, denominator };
    }
    return undefined;
}
function greatestCommonDivisor(left, right) {
    while (right)
        [left, right] = [right, left % right];
    return left;
}
/** A whole number, or a fraction / mixed number whose fraction is in lowest terms. */
export function isSimplestFraction(answer) {
    if (answer.form === "integer")
        return true;
    if (answer.form === "decimal")
        return false;
    if (answer.form === "fraction" && answer.denominator === 1)
        return false;
    return greatestCommonDivisor(answer.numerator, answer.denominator) === 1;
}
export function checkNumericAnswer(completion, text) {
    const parsed = parseNumericAnswer(text);
    if (!parsed)
        return { readable: false };
    const expected = parseNumericAnswer(completion.answer);
    if (!expected)
        throw new Error("Numeric answer task has an unreadable expected answer");
    const tolerance = completion.tolerance ?? 0;
    if (Math.abs(parsed.value - expected.value) > tolerance) {
        return { readable: true, value: parsed.value, succeeded: false, reason: "value" };
    }
    if (completion.form === "simplest_fraction" && !isSimplestFraction(parsed)) {
        return { readable: true, value: parsed.value, succeeded: false, reason: "form" };
    }
    return { readable: true, value: parsed.value, succeeded: true };
}
export const NUMERIC_ROW_LIMITS = { parts: 12, blanks: 6, text: 80, label: 24 };
export function numericRowBlanks(completion) {
    return completion.parts.flatMap((part) => ("blank" in part ? [part.blank] : []));
}
const blankCompletion = (blank) => ({
    kind: "numeric_answer", answer: blank.answer,
    ...(blank.tolerance !== undefined ? { tolerance: blank.tolerance } : {}),
    ...(blank.unit !== undefined ? { unit: blank.unit } : {}),
    ...(blank.form !== undefined ? { form: blank.form } : {}),
});
/** Checks a whole row. A blank left empty or not readable as a number makes the row unreadable: not an attempt. */
export function checkNumericRow(completion, answers) {
    const blanks = numericRowBlanks(completion);
    const checks = blanks.map((blank) => [blank.as, checkNumericAnswer(blankCompletion(blank), answers[blank.as] ?? "")]);
    const unreadable = checks.filter(([, check]) => !check.readable).map(([as]) => as);
    if (unreadable.length)
        return { readable: false, unreadable };
    const right = checks.filter(([, check]) => check.readable && check.succeeded).length;
    return { readable: true, right, total: blanks.length, succeeded: right === blanks.length };
}
/** The expected answers, for validation: each blank's answer must be readable and in its form. */
export function numericRowBlankCompletion(blank) {
    return blankCompletion(blank);
}
//# sourceMappingURL=numeric-answer.js.map