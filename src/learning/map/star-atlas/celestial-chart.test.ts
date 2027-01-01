// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildAtlas } from "./atlas-model";
import { gemsAt, paintChart } from "./celestial-chart";
import chart from "./chart.json";
import type { PaintState } from "./paint-atlas";

class Path { marks = 0; moveTo() {} lineTo() { this.marks++; } arc() {} closePath() {} }
beforeEach(() => { vi.stubGlobal("Path2D", Path); });
afterEach(() => vi.unstubAllGlobals());

const sky = (over: Partial<PaintState> = {}): PaintState => ({ view: { x: 0, y: 0, k: 1 }, width: 1440, height: 836, time: 0, reduceMotion: true, lit: new Map(), near: new Set(), unveil: true, selected: null, hover: null, igniteFrom: null, ...over });
/** How many graduations were engraved in each colour. */
function engraved(atlas: ReturnType<typeof buildAtlas>, state: PaintState) {
  const marks: Record<string, number> = {};
  const ctx = { save() {}, restore() {}, translate() {}, scale() {}, setLineDash() {}, fill() {}, strokeStyle: "", lineWidth: 1, globalAlpha: 1, fillStyle: "",
    stroke(path: Path) { marks[this.strokeStyle] = (marks[this.strokeStyle] ?? 0) + path.marks; } };
  paintChart(ctx as unknown as CanvasRenderingContext2D, atlas, state, 1);
  return marks;
}

it("has one graduation for every topic, gold for exactly those the learner did", () => {
  const atlas = buildAtlas(), states = ["did-it", "did-it", "did-it", "practising", "practising", "explored"] as const;
  expect(engraved(atlas, sky())).toMatchObject({ "#ead2a0": atlas.stars.length, "#ffd98c": 0, "#ffa668": 0, "#cfdcff": 0 });
  const lit = new Map(states.map((state, n) => [n * 40, { state }])) as unknown as PaintState["lit"];
  expect(engraved(atlas, sky({ lit }))).toMatchObject({ "#ead2a0": atlas.stars.length - 6, "#ffd98c": 3, "#ffa668": 2, "#cfdcff": 1 });
});

it("gives every domain its own share of every ring", () => {
  const atlas = buildAtlas();
  expect(chart.sectors).toHaveLength(atlas.rings.length);
  chart.sectors.forEach((sectors, stage) => {
    expect(sectors).toHaveLength(atlas.domains.length); expect(gemsAt(atlas, stage)).toHaveLength(atlas.domains.length);
    const spans = sectors.map(([a, b]) => { expect(b).toBeGreaterThan(a); return [a, b]; }).sort((p, q) => p[0] - q[0]);
    spans.forEach(([, end], n) => expect(end).toBeLessThan(n + 1 < spans.length ? spans[n + 1][0] : spans[0][0] + Math.PI * 2));
  });
});

it("draws the compass rose with the same reach in all four directions", () => {
  const tips: [number, number][] = [];
  vi.stubGlobal("Path2D", class extends Path { lineTo(...at: number[]) { super.lineTo(); tips.push([at[0], at[1]]); } });
  engraved(buildAtlas(), sky());
  const reach = tips.filter(([x, y]) => Math.hypot(x, y) < 45);
  const far = [Math.max(...reach.map(([x]) => x)), -Math.min(...reach.map(([x]) => x)), Math.max(...reach.map(([, y]) => y)), -Math.min(...reach.map(([, y]) => y))];
  for (const side of far) expect(side).toBeCloseTo(42);
});
