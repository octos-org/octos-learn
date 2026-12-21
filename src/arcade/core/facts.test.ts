import { describe, expect, it } from "vitest";
import { expectedAnswer, factById, factEase, hasBrackets, makeFact, makeThreeFact, promptText, promptTokens, SKILLS, skillById, type Fact } from "./facts";

/** The fact strip worked out by plain JavaScript arithmetic (which uses the usual order). */
function plainValue(fact: Fact): number {
  const tokens = promptTokens({ fact, form: "result" }).slice(0, -2) as string[];
  const js = tokens.join(" ").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
  return Function(`return (${js})`)() as number;
}

describe("arcade skills", () => {
  it("has the fact counts in the plan (§4.1)", () => {
    const counts = Object.fromEntries(SKILLS.filter(skill => skill.facts.every(fact => !fact.tail)).map(skill => [skill.id, [
      skill.facts.filter(fact => fact.op === "add" || fact.op === "mul").length,
      skill.facts.filter(fact => fact.op === "sub" || fact.op === "div").length,
    ]]));
    expect(counts).toEqual({
      "add-sub-5": [21, 21],
      "add-sub-10": [66, 66],
      "add-sub-20": [100, 100],
      "add-sub-100": [100, 100],
      "mul-2-5-10": [57, 54],
      "mul-3-4-8": [57, 54],
      "mul-div-100": [121, 110],
    });
  });

  it("checks every fact against plain arithmetic, within 0–100", () => {
    for (const skill of SKILLS) {
      const ids = new Set<string>();
      for (const fact of skill.facts) {
        expect(fact.answer, fact.id).toBe(plainValue(fact));
        expect(Number.isInteger(fact.answer) && fact.answer >= 0 && fact.answer <= 100, fact.id).toBe(true);
        expect(fact.left <= 100 && fact.right <= 100, fact.id).toBe(true);
        expect(fact.id).toMatch(/^[A-Za-z0-9._:-]+$/);
        expect(fact.family).toMatch(/^[A-Za-z0-9._:-]+$/);
        expect(ids.has(fact.id), fact.id).toBe(false);
        ids.add(fact.id);
      }
    }
  });

  it("keeps every step of a three-number fact a whole number 0–100", () => {
    const three = SKILLS.flatMap(skill => skill.facts).filter(fact => fact.tail);
    expect(three.length).toBe(450);
    for (const fact of three) {
      const { op, number, first } = fact.tail!;
      const apply = (o: string, x: number, y: number) => ({ add: x + y, sub: x - y, mul: x * y, div: x / y })[o]!;
      const middle = first === "left" ? apply(fact.op, fact.left, fact.right) : apply(op, fact.right, number);
      for (const value of [fact.left, fact.right, number, middle, fact.answer]) expect(Number.isInteger(value) && value >= 0 && value <= 100, fact.id).toBe(true);
    }
  });

  it("gives each new skill its own kind of three-number fact", () => {
    const facts = (id: string) => skillById(id)!.facts;
    expect(facts("add-sub-100").every(fact => (fact.op === "add" ? fact.answer : fact.left) > 20)).toBe(true);
    expect(facts("add-sub-chain-100").some(fact => fact.op === "sub" && fact.left === fact.right)).toBe(false);
    const strong = (op: string) => op === "mul" || op === "div";
    expect(facts("add-sub-chain-100")).toHaveLength(150);
    expect(facts("add-sub-chain-100").every(fact => fact.tail && !strong(fact.op) && !strong(fact.tail.op) && !hasBrackets(fact))).toBe(true);
    expect(facts("add-sub-chain-100").every(fact => [fact.left, fact.right, fact.tail!.number].filter(n => n >= 10).length >= 2)).toBe(true);
    expect(facts("mixed-ops-100")).toHaveLength(150);
    expect(facts("mixed-ops-100").every(fact => fact.tail && (strong(fact.op) || strong(fact.tail.op)) && !hasBrackets(fact))).toBe(true);
    // Both orders show up: × ÷ before + −, and left to right.
    expect(facts("mixed-ops-100").some(fact => fact.tail!.first === "right")).toBe(true);
    expect(facts("mixed-ops-100").some(fact => strong(fact.op) && strong(fact.tail!.op))).toBe(true);
    expect(facts("brackets-100")).toHaveLength(150);
    expect(facts("brackets-100").every(fact => hasBrackets(fact))).toBe(true);
    // The brackets always change the answer.
    for (const fact of facts("brackets-100")) {
      const other = makeThreeFact(fact.op, fact.left, fact.right, fact.tail!.op, fact.tail!.number, fact.tail!.first === "left" ? "right" : "left");
      expect(other?.answer, fact.id).not.toBe(fact.answer);
    }
  });

  it("writes three-number facts with brackets on their numbers", () => {
    expect(promptText({ fact: makeThreeFact("add", 23, 15, "sub", 8, "left")!, form: "result" })).toBe("23 + 15 − 8 = □");
    expect(promptText({ fact: makeThreeFact("add", 12, 6, "mul", 4, "right")!, form: "result" })).toBe("12 + 6 × 4 = □");
    expect(promptText({ fact: makeThreeFact("sub", 45, 18, "div", 3, "left")!, form: "result" })).toBe("(45 − 18) ÷ 3 = □");
    expect(promptText({ fact: makeThreeFact("sub", 60, 25, "add", 15, "right")!, form: "result" })).toBe("60 − (25 + 15) = □");
    expect(makeThreeFact("sub", 45, 18, "div", 3, "left")!.answer).toBe(9);
    expect(makeThreeFact("sub", 60, 25, "add", 15, "right")!.answer).toBe(20);
    // A step outside 0–100 or not whole: no fact.
    expect(makeThreeFact("mul", 9, 9, "add", 30, "left")).toBeNull();
    expect(makeThreeFact("div", 7, 2, "mul", 4, "left")).toBeNull();
    expect(makeThreeFact("sub", 5, 9, "add", 20, "left")).toBeNull();
    expect(makeThreeFact("add", 3, 4, "sub", 2, "left")!.id).toMatch(/^[A-Za-z0-9._:-]+$/);
  });

  it("keeps the sets as defined", () => {
    const within10 = skillById("add-sub-10")!;
    expect(within10.facts.every(fact => fact.op === "add" ? fact.answer <= 10 : fact.left <= 10)).toBe(true);
    const twos = skillById("mul-2-5-10")!;
    expect(twos.facts.filter(fact => fact.op === "mul").every(fact => [2, 5, 10].some(n => fact.left === n || fact.right === n))).toBe(true);
    expect(skillById("mul-div-100")!.facts.some(fact => fact.op === "div" && fact.right === 0)).toBe(false);
  });

  it("shares one id across skills and a family across turned-around facts", () => {
    expect(factById("mul:3:5")).toBe(skillById("mul-2-5-10")!.facts.find(fact => fact.id === "mul:3:5"));
    expect(skillById("mul-3-4-8")!.facts.some(fact => fact.id === "mul:3:5")).toBe(true);
    expect(makeFact("add", 3, 4).family).toBe(makeFact("add", 4, 3).family);
    expect(makeFact("sub", 7, 4).family).toBe(makeFact("add", 3, 4).family);
    expect(makeFact("div", 42, 7).family).toBe(makeFact("mul", 6, 7).family);
    expect(makeFact("add", 2, 2).family).not.toBe(makeFact("mul", 2, 2).family);
  });

  it("asks each form for the right number", () => {
    const fact = makeFact("add", 3, 4);
    expect(promptText({ fact, form: "result" })).toBe("3 + 4 = □");
    expect(expectedAnswer({ fact, form: "result" })).toBe(7);
    expect(promptText({ fact, form: "missing-left" })).toBe("□ + 4 = 7");
    expect(expectedAnswer({ fact, form: "missing-left" })).toBe(3);
    expect(promptText({ fact, form: "missing-right" })).toBe("3 + □ = 7");
    expect(expectedAnswer({ fact, form: "missing-right" })).toBe(4);
    expect(promptText({ fact: makeFact("div", 42, 7), form: "result" })).toBe("42 ÷ 7 = □");
  });

  it("orders easy tables before the rest", () => {
    expect(factEase(makeFact("mul", 2, 7))).toBeLessThan(factEase(makeFact("mul", 3, 7)));
    expect(factEase(makeFact("mul", 10, 9))).toBeLessThan(factEase(makeFact("mul", 6, 7)));
    expect(factEase(makeFact("add", 1, 1))).toBeLessThan(factEase(makeFact("add", 4, 5)));
    // Past 20, regrouping comes later.
    expect(factEase(makeFact("add", 34, 25))).toBeLessThan(factEase(makeFact("add", 27, 15)));
    expect(factEase(makeFact("sub", 68, 25))).toBeLessThan(factEase(makeFact("sub", 52, 17)));
  });
});
