import { isSettled, isWrittenItem, recognizedTexts, type Worksheet, type WorksheetItemResult, type WorksheetSubmission } from "./worksheet-contract";
import { sameAnswer } from "./answer-text";

/**
 * What the learner said about a reading: for a question they settled, which parts of its answer they put right; none
 * when the reading was as they had written it. The service keeps only what they said, not what had been read, so this
 * device remembers it with the worksheet.
 */
export type WorksheetCorrections = Readonly<Record<string, readonly number[]>>;

/** Which parts now differ from what was read. A question nobody had tried to read has nothing to put right. */
export function partsPutRight(before: WorksheetItemResult, after: WorksheetItemResult): number[] {
  const read = recognizedTexts(before);
  if (!read.length && before.status !== "unclear") return [];
  return recognizedTexts(after).flatMap((text, index) => sameAnswer(text, read[index]) ? [] : [index]);
}

/**
 * The blanks shown as the learner gave them instead of as they were read, by question. Only what is known here to have
 * been put right: that the learner settled a question, perhaps on another device, does not say that any of it was misread.
 */
export function correctedAnswers(worksheet: Worksheet, submission: WorksheetSubmission | null, corrections: WorksheetCorrections): Readonly<Record<string, readonly number[]>> {
  const items = new Map(worksheet.items.map((item) => [item.item_id, item]));
  return Object.fromEntries((submission?.results ?? []).flatMap((result) => {
    const item = items.get(result.item_id);
    if (!item || !isWrittenItem(item) || result.source !== "learner" || !isSettled(result) || !Object.hasOwn(corrections, item.item_id)) return [];
    const parts = corrections[item.item_id]!.filter((part) => recognizedTexts(result)[part]);
    return parts.length ? [[item.item_id, parts]] : [];
  }));
}
