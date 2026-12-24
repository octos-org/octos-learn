import { isSettled, type PagedWorksheet, type Worksheet, type WorksheetInk, type WorksheetItemResult, type WorksheetRegion, type WorksheetState } from "./worksheet-contract";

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
/** One of three pages: two warm-ups, a question with choices and one with a row to fill, then a look over all of it. */
export const pagedFixture = (): PagedWorksheet => {
  const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
  const card = (index: number) => ({ item_id: `w${index + 1}`, label: `热身 ${index + 1}`, section_id: "warm_up", kind: "calculation" as const, prompt: "7 × 8 = ?", answer_format: "number" as const,
    item_bbox: box(12 + index * 473, 88, 463, 193), prompt_bbox: box(20 + index * 473, 92, 447, 36), answer_bbox: box(20 + index * 473, 128, 170, 107), scratch_bbox: box(198 + index * 473, 128, 269, 107), result_bbox: box(20 + index * 473, 240, 447, 36) });
  const row = (y: number) => ({ item_bbox: box(12, y, 936, 193), prompt_bbox: box(20, y + 4, 322, 146), scratch_bbox: box(598, y + 6, 342, 181), result_bbox: box(20, y + 153, 322, 36) });
  return {
    ...worksheetFixture(), frame: box(0, 0, 960, 1740), header: box(328, 49, 440, 34), footer: box(12, 1684, 936, 56),
    pages: [{ page_id: "p1", section_id: "warm_up", bbox: box(0, 0, 960, 540) }, { page_id: "p2", section_id: "main", bbox: box(0, 600, 960, 540) }, { page_id: "p3", bbox: box(0, 1200, 960, 540) }], overview: box(12, 1288, 936, 396),
    sections: [{ section_id: "warm_up", title: "热身", bbox: box(328, 49, 440, 34) }, { section_id: "main", title: "正卷", bbox: box(328, 649, 440, 34) }],
    items: [card(0), card(1),
      { item_id: "q1", label: "1", section_id: "main", kind: "choice", prompt: "选一个", choices: [{ choice_id: "x", text: "7" }, { choice_id: "y", text: "9" }], choices_bbox: box(350, 694, 200, 181), ...row(688) },
      { item_id: "q2", label: "2", section_id: "main", kind: "fill_blank", prompt: "分一分", answer_format: "row", blanks: ["每人", "还剩"], answer_bbox: box(350, 897, 240, 181), ...row(891) }],
  };
};
export const inkFixture = (...strokes: [string, string, WorksheetRegion][]): WorksheetInk => ({
  format: "octos.worksheet-ink", version: 1,
  strokes: strokes.map(([stroke_id, item_id, region]) => ({ stroke_id, item_id, region, paths: [{ d: "M50,430L90,470", fill: "none", stroke: "#000", stroke_width: 4 }] })),
});
export const submittedFixture = (given: (Omit<WorksheetItemResult, "revision"> & { revision?: number })[], submission_id = "sub-1", results = given.map((result) => ({ revision: 1, ...result }))): WorksheetState => ({
  worksheet: worksheetFixture(),
  submission: { submission_id, submitted_at: "2026-12-01T00:01:00.000Z", choices: { a: "x" }, ink: inkFixture(["s1", "b", "answer"]), results, grading: results.every(isSettled) ? "complete" : "open" },
});
