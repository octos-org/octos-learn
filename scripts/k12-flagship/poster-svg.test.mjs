import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { posterSvg } from "./poster-svg.mjs";

const courses = JSON.parse(readFileSync("scripts/k12-flagship/syllabus.json", "utf8"));

it("draws a different self-contained XML diagram for each of the 66 lessons", () => {
  const diagrams = new Set();
  expect(courses).toHaveLength(66);
  for (const course of courses) {
    const svg = posterSvg(course);
    expect(svg).toContain('viewBox="0 0 1200 675"');
    expect(svg).not.toContain(course.title);
    expect(svg.replace('xmlns="http://www.w3.org/2000/svg"', ""))
      .not.toMatch(/(?:https?:|\/\/|href=|url\(|@import|<!DOCTYPE|NaN|Infinity|undefined)/iu);
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(doc.querySelector("parsererror, script, foreignObject, image, input")).toBeNull();
    expect(doc.documentElement.localName).toBe("svg");
    expect(doc.documentElement.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(doc.querySelector("#diagram path, #diagram circle")).toBeTruthy();
    diagrams.add(doc.getElementById("diagram").innerHTML);
  }
  expect(diagrams.size).toBe(courses.length);
});

function cover(packId) {
  const course = courses.find(course => course.packId === packId);
  return new DOMParser().parseFromString(posterSvg(course), "image/svg+xml");
}

it.each([
  ["g4-chicken-rabbit", ["各抬两只脚", "8 个头", "22 只脚"]],
  ["g4-inclusion-exclusion-venn", ["画画组 28 人", "音乐组 24 人", "10 人", "两张名单", "一共几人？"]],
  ["g5-train-bridge", ["100 m", "300 m", "车尾离桥时", "车头走了多远？"]],
  ["g11-derivative-zeros", ["a", "x³ − 3x + a", "不同零点有几个？"]],
])("shows only the starting clues on the %s cover", (packId, clues) => {
  const labels = Array.from(cover(packId).querySelectorAll("text"), node => node.textContent);
  expect(labels.sort()).toEqual([...clues].sort());
});

it("leaves the species and the grouping of feet hidden behind the fence", () => {
  const doc = cover("g4-chicken-rabbit");
  for (const [id, count] of [["heads", 8], ["feet", 22]]) {
    const row = [...doc.getElementById(id).children];
    expect(row).toHaveLength(count);
    expect(new Set(row.map(item => item.innerHTML)).size).toBe(1);
    const positions = row.map(item => Number(item.getAttribute("transform").match(/^translate\((\d+) /)[1]));
    const spacing = positions.slice(1).map((x, i) => x - positions[i]);
    expect(new Set(spacing).size).toBe(1);
    expect(spacing[0]).toBeGreaterThan(0);
  }
});
