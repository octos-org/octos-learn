import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync("src/learning/learning-workspace.css", "utf8");
/** The bodies of every rule whose selector (or last selector of a list) is exactly this one, joined. */
const rule = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&");
  return [...styles.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))].map((match) => match[1]).join("\n");
};

// The practice card under a narrow card (the 2B-3 confirming run's TB-03, "Work it out" with a USD unit): nothing in it
// reaches past its right edge. A grid column takes its children's smallest widths, and an input's smallest width is
// its own (about 20 characters), so both are bounded here; measured in the browser at 1366 and 1920 on 7 lessons.
describe("the practice card keeps everything inside its edges", () => {
  it("gives the card and each task one column no wider than the card", () => {
    expect(rule(".learning-student-tasks")).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(rule(".learning-student-task")).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
  it("lets the answer box shrink to the room the unit and Submit leave, which never shrink", () => {
    const input = rule(".learning-answer-entry > input");
    expect(input).toMatch(/(?:^|[\s;])width:\s*0;/);
    expect(input).toMatch(/min-width:\s*0/);
    expect(input).toMatch(/flex:\s*1/);
    expect(rule(".learning-answer-unit")).toMatch(/flex:\s*none/);
    expect(rule(".learning-answer-entry > button")).toMatch(/flex:\s*none/);
  });
  it("wraps the header's note inside the card", () => {
    const note = rule(".learning-student-tasks > header > small");
    expect(note).toMatch(/min-width:\s*0/);
    expect(note).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
