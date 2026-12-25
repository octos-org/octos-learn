import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { WorksheetDiagramData } from "./worksheet-contract";
import { WorksheetDiagram } from "./worksheet-diagram";

const examples: WorksheetDiagramData[] = [
  { kind: "segments", gaps: [1, 2, 1] },
  { kind: "triangles_fan", rays: 6, bars: 2 },
  { kind: "grid", rows: 3, cols: 6, shaded: [0, 3, 8], axis: "vertical" },
  { kind: "unit_cubes", heights: [[2, 2], [2, 1]] },
  { kind: "rectilinear_perimeter", width: 12, height: 6, steps: 3 },
  { kind: "rectilinear_perimeter", width: 10, height: 8, cuts: 4 },
  { kind: "joined_squares", count: 5, side: 7 },
  { kind: "clock", hour: 9, minute: 25 },
  { kind: "matchsticks", shape: "triangles" },
  { kind: "matchsticks", shape: "squares" },
];

const draw = (diagram: WorksheetDiagramData) => render(<WorksheetDiagram diagram={diagram} />).container.querySelector("svg")!;

describe("worksheet vector diagrams", () => {
  afterEach(cleanup);
  it.each(examples)("renders $kind as a bounded inline vector", (diagram) => {
    const svg = draw(diagram);
    expect(svg.getAttribute("aria-label")).toBeTruthy();
    expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
    const box = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(box).toHaveLength(4);
    expect(box.slice(0, 2)).toEqual([0, 0]);
    expect(box.slice(2).every(n => Number.isFinite(n) && n > 0)).toBe(true);
    expect(svg.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    expect(svg.querySelector("line, path, rect, circle")).toBeTruthy();
    expect(svg.outerHTML).not.toMatch(/NaN|Infinity|undefined|<image|<script|<foreignObject|<animate|filter=|href=/u);
  });

  it("never accepts element attributes, raw markup or unbounded shapes", () => {
    const source = readFileSync(new NodeURL("./worksheet-diagram.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/dangerouslySetInnerHTML|requestAnimationFrame|setInterval|<canvas/u);
    for (const bad of [0, "<svg/>", { ...examples[2], shaded: [] }, { ...examples[2], shaded: undefined }, { ...examples[0], onload: "alert(1)" }, { kind: "grid", rows: 1e9, cols: 1 },
      { kind: "unit_cubes", heights: [[null]] }, { kind: "clock", hour: 1, minute: "<script/>" }]) {
      expect(draw(bad as WorksheetDiagramData)).toBeNull();
    }
  });

  it("draws each point, ray, crossbar, shaded cell, cut and side label", () => {
    const points = draw(examples[0]);
    expect(points.querySelectorAll("circle")).toHaveLength(4);
    expect(points.textContent).toBe("ABCD");
    expect(draw(examples[1]).querySelectorAll("line")).toHaveLength(6);
    const grid = draw(examples[2]);
    expect(grid.querySelectorAll("rect")).toHaveLength(4);
    expect(grid.querySelectorAll("[stroke-dasharray]")).toHaveLength(1);
    expect(draw(examples[4]).querySelectorAll("[stroke-dasharray]")).toHaveLength(0);
    expect(draw(examples[5]).querySelectorAll("[stroke-dasharray]")).toHaveLength(4);
    expect(draw(examples[6]).textContent).toBe("7");
  });

  it("paints visible cube faces from back to front, omitting the buried support", () => {
    const cubes = draw(examples[3]).querySelectorAll("g > g");
    expect(cubes).toHaveLength(6);
    expect([...cubes].map(g => g.children.length)).toEqual([1, 1, 1, 3, 3, 3]);
    expect(new Set([...cubes[5].children].map(face => face.getAttribute("fill"))).size).toBe(3);
  });

  it("moves the short hand half a degree per minute, with twelve hour marks", () => {
    const clock = draw(examples[7]);
    expect(clock.textContent).toBe("12369");
    expect([...clock.querySelectorAll("path")].map(p => p.getAttribute("transform"))).toEqual([
      ...Array.from({ length: 12 }, (_, i) => `rotate(${i * 30})`), "rotate(282.5)", "rotate(150)",
    ]);
  });

  it("shares exactly one match with each new figure", () => {
    const sizes = (diagram: WorksheetDiagramData) => [...draw(diagram).children].map(g => g.querySelectorAll("path").length);
    expect(sizes(examples[8])).toEqual([3, 5, 7]);
    expect(sizes(examples[9])).toEqual([4, 7, 10]);
  });
});
