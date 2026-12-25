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
export const WORKSHEET_TOPICS = Object.freeze(["intervals", "queues", "equalizing", "patterns", "substitution", "reasoning", "geometry"]);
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

/** The wire format has no markup, arbitrary labels, styles or answer fields. Bound drawing work on both ends. */
export function isWorksheetDiagram(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  const only = (...names) => Object.keys(d).every(key => key === "kind" || names.includes(key));
  const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const list = (values, min, max) => Array.isArray(values) && int(values.length, min, max);
  switch (d.kind) {
    case "segments":
      return only("gaps") && list(d.gaps, 1, 9) && d.gaps.every(n => int(n, 1, 2));
    case "triangles_fan":
      return only("rays", "bars") && int(d.rays, 2, 9) && int(d.bars, 0, 3);
    case "grid":
      return only("rows", "cols", "shaded", "axis") && int(d.rows, 1, 8) && int(d.cols, 1, 8)
        && (d.axis === undefined || (d.axis === "vertical" && d.cols % 2 === 0 && d.shaded !== undefined))
        && (d.shaded === undefined || (list(d.shaded, 1, d.rows * d.cols)
          && d.shaded.every(i => int(i, 0, d.rows * d.cols - 1)) && new Set(d.shaded).size === d.shaded.length));
    case "unit_cubes":
      return only("heights") && list(d.heights, 1, 5) && list(d.heights[0], 1, 5)
        && d.heights.every(row => Array.isArray(row) && row.length === d.heights[0].length && row.every(h => int(h, 0, 5)))
        && d.heights.some(row => row.some(Boolean));
    case "rectilinear_perimeter":
      return int(d.width, 8, 15) && int(d.height, 5, 8)
        && ((only("width", "height", "steps") && int(d.steps, 2, 4)) || (only("width", "height", "cuts") && int(d.cuts, 1, 5)));
    case "joined_squares":
      return only("count", "side") && int(d.count, 2, 8) && int(d.side, 1, 9);
    case "clock":
      return only("hour", "minute") && int(d.hour, 1, 12) && int(d.minute, 0, 59);
    case "matchsticks":
      return only("shape") && (d.shape === "triangles" || d.shape === "squares");
    default:
      return false;
  }
}

/** Text equivalent of the printed givens for screen readers, lesson context and sample papers.
 * Like the questions themselves, these descriptions stay in the language of the bank. */
export function describeWorksheetDiagram(d) {
  if (!isWorksheetDiagram(d)) return "";
  switch (d.kind) {
    case "segments": return `一条线段上从左到右标出${d.gaps.length + 1}个点，包括两端。`;
    case "triangles_fan": return `从顶点到底边共画${d.rays}条线段（含两侧），另有${d.bars}条平行于底边的横线贯穿三角形。`;
    case "grid": {
      const pattern = d.shaded && Array.from({ length: d.rows }, (_, r) =>
        Array.from({ length: d.cols }, (_, c) => d.shaded.includes(r * d.cols + c) ? "■" : "□").join("")).join("、");
      return `${d.rows}行${d.cols}列方格。${d.axis ? "竖直虚线在正中间。" : ""}${pattern ? `从上到下各行（■为涂色格）：${pattern}。` : ""}`;
    }
    case "unit_cubes": return `每列从底到顶都铺实，各排高度依次是${d.heights.map(row => row.join("、")).join("；")}。`;
    case "rectilinear_perimeter": return d.steps
      ? `底边长${d.width}厘米，左边高${d.height}厘米，从左上到右下有${d.steps}级台阶。`
      : `长方形宽${d.width}厘米，高${d.height}厘米，有${d.cuts}条从上到下的竖直虚线。`;
    case "joined_squares": return `${d.count}个边长${d.side}厘米的正方形紧挨着排成一行。`;
    case "clock": return `钟面显示${d.hour}时${d.minute}分。`;
    case "matchsticks": return `依次摆出1、2、3个${d.shape === "triangles" ? "三角形" : "正方形"}，相邻图形共用一条边，每条边用一根火柴。`;
  }
}
