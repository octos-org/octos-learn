import { describe, expect, it } from "vitest";
import { partsPutRight } from "./worksheet-corrections";
import { loadWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import { worksheetFixture } from "./worksheet-fixture";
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
