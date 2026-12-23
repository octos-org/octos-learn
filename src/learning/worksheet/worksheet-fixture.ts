import { isSettled, type Worksheet, type WorksheetInk, type WorksheetItemResult, type WorksheetRegion, type WorksheetState } from "./worksheet-contract";

/** For tests: a two-question worksheet, one chosen and one written. */
export const worksheetFixture = (): Worksheet => ({
  format: "octos.worksheet", version: 1, worksheet_id: "sheet-1", session_id: "learn-sheet", pack_id: "pack", pack_version: "1", language: "zh-CN",
  title: "小练习", created_at: "2026-12-01T00:00:00.000Z",
  frame: { x: 0, y: 0, width: 1000, height: 1050 }, header: { x: 20, y: 20, width: 960, height: 80 }, footer: { x: 20, y: 940, width: 960, height: 80 },
  items: [
    { item_id: "a", label: "1", kind: "choice", prompt: "选一个", item_bbox: { x: 20, y: 120, width: 960, height: 200 }, choices: [{ choice_id: "x", text: "7" }, { choice_id: "y", text: "9" }] },
    { item_id: "b", label: "2", kind: "calculation", prompt: "50 − 8", answer_format: "number", item_bbox: { x: 20, y: 340, width: 960, height: 568 },
      answer_bbox: { x: 40, y: 420, width: 300, height: 200 }, scratch_bbox: { x: 400, y: 420, width: 540, height: 300 } },
  ],
});
export const inkFixture = (...strokes: [string, string, WorksheetRegion][]): WorksheetInk => ({
  format: "octos.worksheet-ink", version: 1,
  strokes: strokes.map(([stroke_id, item_id, region]) => ({ stroke_id, item_id, region, paths: [{ d: "M50,430L90,470", fill: "none", stroke: "#000", stroke_width: 4 }] })),
});
export const submittedFixture = (given: (Omit<WorksheetItemResult, "revision"> & { revision?: number })[], submission_id = "sub-1", results = given.map((result) => ({ revision: 1, ...result }))): WorksheetState => ({
  worksheet: worksheetFixture(),
  submission: { submission_id, submitted_at: "2026-12-01T00:01:00.000Z", choices: { a: "x" }, ink: inkFixture(["s1", "b", "answer"]), results, grading: results.every(isSettled) ? "complete" : "open" },
});
