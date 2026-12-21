import { describe, expect, it } from "vitest";
import { choicesFor, correctSides, distractorCandidates } from "./choices";
import { expectedAnswer, makeFact, makeThreeFact, SKILLS } from "./facts";
import { createRng } from "./rng";

describe("two-choice items", () => {
  it("never offers the answer twice and stays within 0–100", () => {
    const rng = createRng(1);
    for (const skill of SKILLS) {
      for (const fact of skill.facts) {
        for (const form of ["result", "missing-left", "missing-right"] as const) {
          if (form !== "result" && (fact.op !== "add" || fact.tail)) continue;
          const item = { fact, form };
          const [left, right] = choicesFor(item, "left", rng);
          expect(left).toBe(expectedAnswer(item));
          expect(right, fact.id).not.toBe(left);
          expect(right >= 0 && right <= 100 && Number.isInteger(right), fact.id).toBe(true);
        }
      }
    }
  });

  it("includes the telling mistakes from the plan", () => {
    expect(distractorCandidates({ fact: makeFact("sub", 9, 8), form: "result" })).toContain(17);
    const table = distractorCandidates({ fact: makeFact("mul", 6, 7), form: "result" });
    expect(table).toEqual(expect.arrayContaining([36, 48]));
    expect(distractorCandidates({ fact: makeFact("add", 9, 3), form: "result" })).toContain(21);
  });

  it("offers the telling mistakes of bigger and three-number facts", () => {
    // A ten lost in regrouping.
    expect(distractorCandidates({ fact: makeFact("add", 47, 38), form: "result" })).toEqual(expect.arrayContaining([75, 95]));
    // 63 − 18 − 5: the second sign turned round (63 − 18 + 5).
    expect(distractorCandidates({ fact: makeThreeFact("sub", 63, 18, "sub", 5, "left")!, form: "result" })).toContain(50);
    // 12 + 6 × 4: worked left to right.
    expect(distractorCandidates({ fact: makeThreeFact("add", 12, 6, "mul", 4, "right")!, form: "result" })).toContain(72);
    // (45 − 18) ÷ 3: the brackets ignored.
    expect(distractorCandidates({ fact: makeThreeFact("sub", 45, 18, "div", 3, "left")!, form: "result" })).toContain(39);
  });

  it("balances sides with at most three in a row", () => {
    for (let seed = 0; seed < 50; seed++) {
      const sides = correctSides(20, createRng(seed));
      expect(sides.filter(side => side === "left")).toHaveLength(10);
      let run = 1;
      for (let i = 1; i < sides.length; i++) {
        run = sides[i] === sides[i - 1] ? run + 1 : 1;
        expect(run).toBeLessThanOrEqual(3);
      }
    }
  });
});
