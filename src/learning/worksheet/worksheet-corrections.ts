import { answerParts, isSettled, isWrittenItem, recognizedTexts, type Worksheet, type WorksheetItemResult, type WorksheetSubmission } from "./worksheet-contract";

/**
 * What the learner said about a reading: for a question they settled, which parts of its answer they put right; none
 * when the reading was as they had written it. The service keeps only what they said, not what had been read, so this
 * device remembers it with the worksheet.
 */
export type WorksheetCorrections = Readonly<Record<string, readonly number[]>>;

const plain = (text: string | undefined) => (text ?? "").normalize("NFKC").replace(/\s+/gu, "");

/** Which parts now differ from what was read. A question nobody had tried to read has nothing to put right. */
export function partsPutRight(before: WorksheetItemResult, after: WorksheetItemResult): number[] {
  const read = recognizedTexts(before);
  if (!read.length && before.status !== "unclear") return [];
  return recognizedTexts(after).flatMap((text, index) => plain(text) === plain(read[index]) ? [] : [index]);
}

export interface CorrectedAnswer { parts: readonly number[];
  /** Put right here. Otherwise all that is known is that the learner said what it is, on another device. */
  corrected: boolean }
/** The answers shown as the learner gave them instead of as they were read, by question. */
export function correctedAnswers(worksheet: Worksheet, submission: WorksheetSubmission | null, corrections: WorksheetCorrections): Readonly<Record<string, CorrectedAnswer>> {
  return Object.fromEntries((submission?.results ?? []).flatMap((result) => {
    const item = worksheet.items.find((candidate) => candidate.item_id === result.item_id);
    if (!item || !isWrittenItem(item) || result.source !== "learner" || !isSettled(result)) return [];
    const known = Object.hasOwn(corrections, item.item_id) ? corrections[item.item_id] : undefined;
    const parts = (known ?? Array.from({ length: answerParts(item) }, (_, index) => index)).filter((part) => recognizedTexts(result)[part]);
    return parts.length ? [[item.item_id, { parts, corrected: known !== undefined }]] : [];
  }));
}
