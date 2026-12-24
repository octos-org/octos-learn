import { describe, expect, it } from "vitest";
import { correctedAnswers, partsPutRight } from "./worksheet-corrections";
import { plainAnswer, sameAnswer } from "./answer-text";
import { parseNumericAnswer } from "../../../services/learning-history/numeric-answer.mjs";
import { loadWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import { submittedFixture, worksheetFixture } from "./worksheet-fixture";
import type { WorksheetItemResult } from "./worksheet-contract";

const result = (change: Partial<WorksheetItemResult>): WorksheetItemResult => ({ item_id: "b", status: "incorrect", revision: 1, ...change });

describe("what the learner put right", () => {
  it("is each part that differs from what was read", () => {
    const said = (...texts: string[]) => result(texts.length > 1 ? { recognized_texts: texts } : { recognized_text: texts[0]! });
    expect(partsPutRight(result({ recognized_text: "90" }), said("15"))).toEqual([0]);
    expect(partsPutRight(result({ status: "unclear", recognized_text: "15" }), said("１５ "))).toEqual([]);
    expect(partsPutRight(result({ recognized_texts: ["18", "95"] }), said("18", "15"))).toEqual([1]);
    expect(partsPutRight(result({ status: "unclear" }), said("18", "15"))).toEqual([0, 1]);
    // Nobody looked at it, so there is no mistake in reading it.
    expect(partsPutRight(result({ status: "service_error" }), said("15"))).toEqual([]);
  });
  it("knows a mixed number from a fraction, and other ways to type the same from another answer", () => {
    const said = (text: string) => result({ recognized_text: text });
    expect(partsPutRight(said("11/2"), said("1 1/2"))).toEqual([0]);
    expect(partsPutRight(said("1  1 / 2 "), said("1 1/2"))).toEqual([]);
    expect(partsPutRight(said("1½"), said("１　１／２"))).toEqual([]);
    expect([sameAnswer("1,000", "1000"), sameAnswer("− 3", "-3"), sameAnswer("0.5", "1/2"), sameAnswer("1 5", "15")]).toEqual([true, true, false, false]);
    // The service reads what is left of it as the very same number.
    for (const text of ["1 1/2", "-  2 3 / 4", " 12 ", "１２／５", "3÷4", "0。5", "−1.5", "1,234"]) expect(parseNumericAnswer(plainAnswer(text))).toEqual(parseNumericAnswer(text));
  });
  it("is nothing where it is not known what had been read", () => {
    const { worksheet, submission } = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "correct", source: "learner", recognized_text: "42" }]);
    expect(correctedAnswers(worksheet!, submission, {})).toEqual({});
    expect(correctedAnswers(worksheet!, submission, { b: [] })).toEqual({});
    expect(correctedAnswers(worksheet!, submission, { b: [0] })).toEqual({ b: [0] });
  });
  it("is kept with the worksheet on this device, and dropped alone when damaged", () => {
    const worksheet = worksheetFixture(), draft = { version: 1 as const, worksheet, choices: { a: "x" } };
    saveWorksheetDraft("alice", { ...draft, corrected: { b: [0] } });
    expect(loadWorksheetDraft("alice", worksheet.session_id)?.corrected).toEqual({ b: [0] });
    for (const damaged of [null, 3, { b: 1 }, { b: ["x"] }]) {
      saveWorksheetDraft("alice", { ...draft, corrected: damaged as never });
      expect(loadWorksheetDraft("alice", worksheet.session_id)).toEqual(draft);
    }
  });
});
