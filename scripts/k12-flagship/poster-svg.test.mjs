import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { posterSvg } from "./poster-svg.mjs";

const courses = JSON.parse(readFileSync("scripts/k12-flagship/syllabus.json", "utf8"));

it("draws a different self-contained XML diagram for each of the 26 lessons", () => {
  const diagrams = new Set();
  expect(courses).toHaveLength(26);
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
