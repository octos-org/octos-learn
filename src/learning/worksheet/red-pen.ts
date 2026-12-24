import type { TeacherDefinition } from "../teachers/teachers";
import { plainAnswer } from "./answer-text";

/** A point of a stroke. The same point twice in a row is a corner; everything else is drawn as one smooth line. */
export type PenPoint = readonly [x: number, y: number];
export interface PenStroke { points: readonly PenPoint[]; width: number }
export type PenTip = "brush" | "crayon" | "fountain";
export interface RedPen { teacherId: TeacherDefinition["id"]; tip: PenTip; color: string; seal: "star" | "bird" | "survey";
  /** How thick its lines are beside the usual ones. */
  weight: number }

/** What each teacher marks with. */
const RED_PENS: Readonly<Record<TeacherDefinition["id"], RedPen>> = {
  alan: { teacherId: "alan", tip: "brush", color: "#cf2f1d", seal: "star", weight: 1.25 },
  doudou: { teacherId: "doudou", tip: "crayon", color: "#e0402f", seal: "bird", weight: 1.3 },
  sufei: { teacherId: "sufei", tip: "fountain", color: "#bf1230", seal: "survey", weight: .85 },
};
/** The pen of the teacher chosen now. A teacher this version does not know marks with the first one's. */
export const redPenOf = (teacherId: string | null | undefined): RedPen =>
  teacherId && Object.hasOwn(RED_PENS, teacherId) ? RED_PENS[teacherId as TeacherDefinition["id"]] : RED_PENS.alan;
/** For what is not settled: the same hand, but no red. */
export const OPEN_COLOR = "#c2700c";

/** A small shake of the hand between -1 and 1, the same every time it is asked for. */
const shake = (seed: number) => { const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453; return (value - Math.floor(value)) * 2 - 1; };

interface Sample { x: number; y: number; /** How far along the stroke, 0 to 1. */ t: number; angle: number }
/** The stroke as runs between its corners, each close enough together to be drawn with straight lines. */
export function sampleStroke(points: readonly PenPoint[]): { runs: Sample[][]; length: number } {
  const parts: PenPoint[][] = [[]];
  points.forEach((point, index) => {
    const last = points[index - 1];
    if (last && last[0] === point[0] && last[1] === point[1]) parts.push([]);
    parts.at(-1)!.push(point);
  });
  let length = 0;
  const runs = parts.filter((part) => part.length > 1).map((part) => {
    const run: { x: number; y: number; at: number }[] = [];
    for (let index = 0; index < part.length - 1; index += 1) {
      const from = part[index]!, to = part[index + 1]!, before = part[index - 1] ?? from, after = part[index + 2] ?? to;
      const steps = Math.max(2, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4));
      for (let step = index ? 1 : 0; step <= steps; step += 1) {
        const u = step / steps, along = (axis: 0 | 1) => .5 * (2 * from[axis] + (to[axis] - before[axis]) * u
          + (2 * before[axis] - 5 * from[axis] + 4 * to[axis] - after[axis]) * u * u + (3 * from[axis] - before[axis] - 3 * to[axis] + after[axis]) * u * u * u);
        const x = along(0), y = along(1), last = run.at(-1);
        if (last) length += Math.hypot(x - last.x, y - last.y);
        run.push({ x, y, at: length });
      }
    }
    return run;
  });
  return { length, runs: runs.map((run) => run.map(({ x, y, at }, index) => {
    const before = run[index - 1] ?? run[index]!, after = run[index + 1] ?? run[index]!;
    return { x, y, t: length ? at / length : 0, angle: Math.atan2(after.y - before.y, after.x - before.x) };
  })) };
}

/** How thick a tip draws there, beside the stroke's own width. */
const THICKNESS: Readonly<Record<PenTip, (sample: Sample, index: number) => number>> = {
  // Pressed down at the start, light at the end, which is flicked.
  brush: ({ t }, index) => (.55 + .75 * Math.sin(Math.PI * Math.min(1, t * 1.15 + .18))) * (t > .72 ? 1 - (t - .72) * 2.9 : 1) + .06 * shake(index),
  crayon: (_, index) => .96 + .17 * shake(index),
  // A cut nib: thin one way, thick the other.
  fountain: ({ t, angle }) => (.62 + .62 * Math.abs(Math.sin(angle + .7))) * (t > .9 ? 1 - (t - .9) * 5 : 1),
};
const at = (value: number) => String(Math.round(value * 10) / 10);

/** The line down the middle of a stroke, which is what is drawn along. */
export const strokeLine = (points: readonly PenPoint[], aside = 0): string => sampleStroke(points).runs
  .map((run, part) => run.map(({ x, y, angle }, index) => `${index || part ? "L" : "M"}${at(x - Math.sin(angle) * aside)} ${at(y + Math.cos(angle) * aside)}`).join("")).join("");

/** The shape a stroke leaves on the paper. */
export function strokeShape({ points, width }: PenStroke, tip: PenTip): string {
  const half = (sample: Sample, index: number) => Math.max(.35, THICKNESS[tip](sample, index) * width / 2);
  return sampleStroke(points).runs.map((run) => {
    const side = (sample: Sample, index: number, sign: 1 | -1) => `${at(sample.x + Math.sin(sample.angle) * half(sample, index) * sign)} ${at(sample.y - Math.cos(sample.angle) * half(sample, index) * sign)}`;
    const first = run[0]!, last = run.at(-1)!, from = half(first, 0), to = half(last, run.length - 1);
    // Round at both ends, and so also where two runs meet in a corner.
    return `M${run.map((sample, index) => side(sample, index, 1)).join("L")}A${at(to)} ${at(to)} 0 0 1 ${side(last, run.length - 1, -1)}`
      + `L${run.map((sample, index) => side(sample, index, -1)).reverse().slice(1).join("L")}A${at(from)} ${at(from)} 0 0 1 ${side(first, 0, 1)}Z`;
  }).join("");
}

/** Glyphs as a hand writes them, in a cell 90 high. */
const GLYPHS: Readonly<Record<string, { width: number; strokes: readonly (readonly PenPoint[])[] }>> = {
  0: { width: 58, strokes: [[[35, 8], [18, 17], [9, 44], [15, 73], [31, 83], [46, 70], [51, 42], [44, 15], [31, 7], [22, 12]]] },
  1: { width: 40, strokes: [[[10, 24], [25, 8], [25, 8], [23, 44], [19, 84]]] },
  2: { width: 58, strokes: [[[11, 25], [20, 10], [38, 9], [46, 25], [35, 49], [8, 80], [8, 80], [27, 76], [53, 80]]] },
  3: { width: 56, strokes: [[[12, 16], [28, 7], [43, 17], [38, 33], [22, 42], [22, 42], [43, 48], [47, 66], [31, 83], [8, 75]]] },
  4: { width: 60, strokes: [[[33, 8], [20, 34], [6, 57], [6, 57], [28, 56], [55, 52]], [[39, 33], [38, 60], [34, 87]]] },
  5: { width: 58, strokes: [[[20, 11], [15, 39], [15, 39], [32, 36], [47, 50], [43, 72], [27, 84], [8, 76]], [[20, 11], [36, 11], [53, 6]]] },
  6: { width: 56, strokes: [[[42, 7], [22, 24], [10, 52], [16, 77], [32, 83], [46, 68], [39, 50], [24, 49], [12, 63]]] },
  7: { width: 56, strokes: [[[8, 16], [27, 14], [50, 9], [50, 9], [35, 43], [24, 87]]] },
  8: { width: 56, strokes: [[[43, 18], [28, 8], [14, 20], [24, 37], [41, 50], [45, 70], [28, 84], [11, 70], [21, 49], [38, 32], [45, 15]]] },
  9: { width: 56, strokes: [[[45, 20], [29, 8], [12, 23], [18, 42], [33, 42], [45, 23], [45, 23], [43, 54], [30, 87]]] },
  " ": { width: 34, strokes: [] },
  ".": { width: 22, strokes: [[[9, 79], [12, 83]]] },
  "/": { width: 44, strokes: [[[40, 6], [22, 44], [4, 88]]] },
  "-": { width: 44, strokes: [[[6, 47], [22, 45], [39, 46]]] },
  "%": { width: 84, strokes: [[[24, 12], [10, 22], [13, 40], [27, 42], [35, 27], [24, 12]], [[70, 10], [44, 46], [18, 86]], [[62, 52], [48, 62], [51, 81], [65, 83], [74, 67], [62, 52]]] },
  "分": { width: 80, strokes: [[[31, 12], [23, 29], [5, 46]], [[43, 9], [54, 27], [76, 43]], [[20, 53], [40, 51], [59, 50], [59, 50], [56, 72], [48, 86], [40, 79]], [[38, 53], [31, 71], [11, 88]]] },
};
/** A text written by hand from this place on; null when it has a sign nobody here has written yet. */
export function writeText(text: string, { x, y, height, width }: { x: number; y: number; height: number; width: number }): { strokes: PenStroke[]; right: number } | null {
  const scale = height / 90, strokes: PenStroke[] = [];
  let left = x;
  for (const [index, sign] of [...plainAnswer(text)].entries()) {
    const glyph = GLYPHS[sign];
    if (!glyph) return null;
    // No two of them stand quite the same.
    const lean = .035 * shake(index + left), lift = 1.6 * shake(index * 3 + 1);
    for (const points of glyph.strokes) strokes.push({ width, points: points.map(([px, py]) => [left + (px - (py - 45) * lean) * scale, y + (py + lift) * scale] as const) });
    left += (glyph.width + 3) * scale;
  }
  return { strokes, right: left - 3 * scale };
}

/** Room for all of these strokes, their thickness and round ends included. */
export function strokesBox(strokes: readonly PenStroke[]): { x: number; y: number; width: number; height: number } {
  const points = strokes.flatMap((stroke) => stroke.points), edge = Math.max(...strokes.map(({ width }) => width)) * 2 + 4;
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y), x = Math.min(...xs) - edge, y = Math.min(...ys) - edge;
  return { x, y, width: Math.max(...xs) + edge - x, height: Math.max(...ys) + edge - y };
}

export type MarkKind = "right" | "wrong" | "open";
export const checkStrokes = (width: number): PenStroke[] => [{ width, points: [[4, 33], [12, 40], [21, 54], [21, 54], [35, 30], [62, 3]] }];
export const crossStrokes = (width: number): PenStroke[] => [{ width, points: [[9, 8], [30, 30], [52, 54]] }, { width, points: [[53, 6], [31, 29], [8, 55]] }];
export const questionStrokes = (width: number): PenStroke[] => [{ width, points: [[15, 18], [21, 6], [36, 5], [44, 18], [34, 30], [29, 42]] }, { width: width * 1.25, points: [[28, 54], [29.5, 57]] }];
/** Once round something of this size and a little further, as one circles a mistake. */
export function loopStrokes(box: { width: number; height: number }, width: number): PenStroke[] {
  const steps = 13, points = Array.from({ length: steps }, (_, index): PenPoint => {
    const angle = -1.05 - index / (steps - 1.9) * Math.PI * 2, out = 1.02 - .05 * index / steps + .018 * shake(index);
    return [box.width / 2 + Math.cos(angle) * (box.width / 2) * out, box.height / 2 + Math.sin(angle) * (box.height / 2) * out];
  });
  return [{ width, points }];
}

export const SCORE_BOX = { width: 186, height: 88 };
/** The mark out of 100 with its two lines under it, and where the seal beside it goes. */
export function scoreStrokes(percent: number, sign: string): { strokes: PenStroke[]; seal: { x: number; y: number; size: number } } {
  const digits = writeText(String(percent), { x: 0, y: 4, height: 52, width: 5.2 })!, unit = writeText(sign, { x: digits.right + 5, y: 21, height: 32, width: 3.6 })!;
  const shift = SCORE_BOX.width - 6 - unit.right, moved = (stroke: PenStroke): PenStroke => ({ ...stroke, points: stroke.points.map(([x, y]) => [x + shift, y] as const) });
  const from = shift - 3, to = SCORE_BOX.width - 6, line = (y: number, left: number, right: number): PenStroke => ({ width: 4.4, points: [[left, y], [(left + right) / 2, y - 8], [right, y - 13]] });
  return { strokes: [...digits.strokes, ...unit.strokes].map(moved).concat(line(76, from, to), line(85, from + 9, to - 6)), seal: { x: shift - 42, y: 16, size: 38 } };
}

/** When each stroke begins and how long it takes: one after the other, a long one longer. */
export function strokeTimes(strokes: readonly PenStroke[], start = 0): { begin: number; duration: number }[] {
  let next = start;
  return strokes.map(({ points }) => {
    const duration = Math.round(Math.min(620, Math.max(110, sampleStroke(points).length * 1.35))), begin = Math.round(next);
    next += duration + 35;
    return { begin, duration };
  });
}

/** Reveal geometry is immutable for a given set of pen widths and points.
 * Keep the per-performance start offset out of the cache. */
const reveals = new WeakMap<readonly PenStroke[], {
  bounds: ReturnType<typeof strokesBox>;
  times: ReturnType<typeof strokeTimes>;
  lines: string[];
}>();
export function revealGeometry(strokes: readonly PenStroke[]) {
  let reveal = reveals.get(strokes);
  if (!reveal) {
    reveal = { bounds: strokesBox(strokes), times: strokeTimes(strokes), lines: strokes.map(({ points }) => strokeLine(points)) };
    reveals.set(strokes, reveal);
  }
  return reveal;
}
