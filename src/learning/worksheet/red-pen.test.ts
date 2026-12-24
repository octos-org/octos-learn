import { describe, expect, it } from "vitest";
import { TEACHERS } from "../teachers/teachers";
import { checkStrokes, crossStrokes, loopStrokes, questionStrokes, redPenOf, revealGeometry, sampleStroke, SCORE_BOX, scoreStrokes, strokeLine, strokeShape, strokeTimes, writeText } from "./red-pen";

describe("the red pen", () => {
  it("reuses centerlines, mask bounds and timings without sharing the start offset", () => {
    const strokes = crossStrokes(5.4);
    const cached = revealGeometry(strokes);
    expect(revealGeometry(strokes)).toBe(cached);
    expect(cached.lines).toEqual(strokes.map(({ points }) => strokeLine(points)));
    expect(cached.times.map(({ begin }) => begin + 170)).toEqual(strokeTimes(strokes, 170).map(({ begin }) => begin));
  });

  it("is each teacher's own, and the first teacher's for one nobody knows", () => {
    expect(["alan", "doudou", "sufei"].map((id) => [redPenOf(id).tip, redPenOf(id).seal])).toEqual([["brush", "star"], ["crayon", "bird"], ["fountain", "survey"]]);
    for (const { id } of TEACHERS) expect(redPenOf(id).teacherId).toBe(id);
    expect(new Set(TEACHERS.map(({ id }) => redPenOf(id).color)).size).toBe(TEACHERS.length);
    for (const unknown of [undefined, null, "", "someone", "constructor"]) expect(redPenOf(unknown)).toBe(redPenOf("alan"));
  });
  it("writes every mark from 0 to 100 inside its place, with the seal beside it and two slanted lines under it", () => {
    for (let percent = 0; percent <= 100; percent += 1) for (const sign of ["分", "%"]) {
      const { strokes, seal } = scoreStrokes(percent, sign), points = strokes.flatMap((stroke) => stroke.points);
      expect(Math.min(...points.map(([x]) => x))).toBeGreaterThanOrEqual(seal.x + seal.size);
      expect(seal.x).toBeGreaterThanOrEqual(0);
      expect(Math.max(...points.map(([x]) => x))).toBeLessThanOrEqual(SCORE_BOX.width);
      expect(Math.min(...points.map(([, y]) => y))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...points.map(([, y]) => y))).toBeLessThanOrEqual(SCORE_BOX.height);
      const lines = strokes.slice(-2).map(({ points: line }) => ({ from: line[0]!, to: line.at(-1)! }));
      for (const { from, to } of lines) expect(from[1] - to[1]).toBeGreaterThan(5);
      expect(lines[1]!.from[1]).toBeGreaterThan(lines[0]!.from[1]);
    }
  });
  it("draws the same mark the same way every time, in shapes of plain numbers", () => {
    for (const tip of ["brush", "crayon", "fountain"] as const) for (const stroke of [...checkStrokes(6), ...crossStrokes(5), ...questionStrokes(5), ...loopStrokes({ width: 170, height: 107 }, 4), ...scoreStrokes(100, "分").strokes]) {
      expect(strokeShape(stroke, tip)).toBe(strokeShape(stroke, tip));
      expect(strokeShape(stroke, tip)).not.toMatch(/NaN|Infinity|undefined/u);
      // One line without a gap: it uncovers the shape from one end to the other.
      expect(strokeLine(stroke.points).match(/M/gu)).toHaveLength(1);
    }
  });
  it("goes all the way round what is wrong, and a little further", () => {
    const [{ points }] = loopStrokes({ width: 200, height: 120 }, 4) as [{ points: [number, number][] }];
    const angles = points.map(([x, y]) => Math.atan2((y - 60) / 60, (x - 100) / 100));
    const turned = angles.slice(1).reduce((sum, angle, index) => { const step = angles[index]! - angle; return sum + ((step + Math.PI * 3) % (Math.PI * 2)) - Math.PI; }, 0);
    expect(turned).toBeGreaterThan(Math.PI * 2);
    expect(Math.min(...points.map(([x]) => x))).toBeLessThan(6);
    expect(Math.max(...points.map(([x]) => x))).toBeGreaterThan(194);
  });
  it("writes numbers as they are typed, and says when it cannot", () => {
    const at = { x: 0, y: 0, height: 90, width: 4 };
    expect(writeText("15", at)!.strokes).toHaveLength(3);
    expect(writeText("１５", at)).toEqual(writeText("15", at));
    expect(writeText("−3.5", at)).toEqual(writeText("-3.5", at));
    expect(writeText("1/2", at)).not.toBeNull();
    expect(writeText("3 只", at)).toBeNull();
    // The gap of a mixed number is wider than what is between two digits.
    const gap = (text: string, before: number) => { const { strokes } = writeText(text, at)!; return Math.min(...strokes[before]!.points.map(([x]) => x)) - Math.max(...strokes[before - 1]!.points.map(([x]) => x)); };
    expect(gap("1 1/2", 1)).toBeGreaterThan(gap("11/2", 1) + 25);
    expect(writeText("1½", at)).toEqual(writeText("1 1/2", at));
  });
  it("draws one stroke after the other", () => {
    const { strokes } = scoreStrokes(100, "分"), times = strokeTimes(strokes, 200);
    expect(times[0]!.begin).toBe(200);
    for (let index = 1; index < times.length; index += 1) expect(times[index]!.begin).toBeGreaterThan(times[index - 1]!.begin + times[index - 1]!.duration);
    expect(times.at(-1)!.begin + times.at(-1)!.duration).toBeLessThan(4500);
    expect(sampleStroke([[0, 0], [10, 0], [10, 0], [10, 10]]).runs).toHaveLength(2);
  });
});
