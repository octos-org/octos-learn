// Skills, facts and the forms they are asked in (plan §4.1, §4.2).
// Every answer is computed here, never by a model.

import { createRng, type Rng } from "./rng";

export type Operation = "add" | "sub" | "mul" | "div";

/**
 * The third number of a three-number fact (plan §4.1, 2026-12-02): the fact
 * reads `left op right tail.op tail.number`.
 */
export interface FactTail {
  op: Operation;
  number: number;
  /**
   * Which pair is worked first: `left` (left op right) or `right`
   * (right tail.op number). Brackets are written when this is not the usual
   * order (× and ÷ before + and −, otherwise left to right).
   */
  first: "left" | "right";
}

export interface Fact {
  /** Canonical id: add:3:4, sub:7:4, mul:6:7, div:42:7. */
  id: string;
  op: Operation;
  /** The two operands as written: a + b, c − b, a × b, c ÷ d. */
  left: number;
  right: number;
  answer: number;
  /**
   * Facts that share a number triple, for display and later analysis. The
   * operation group is part of the id, because 2 + 2 and 2 × 2 share numbers.
   */
  family: string;
  /** Three-number facts only. */
  tail?: FactTail;
}

/**
 * - `result`: a + b = □
 * - `missing-left`: □ + b = c
 * - `missing-right`: a + □ = c
 */
export type FactForm = "result" | "missing-left" | "missing-right";

export type SkillId =
  | "add-sub-5" | "add-sub-10" | "add-sub-20" | "add-sub-100" | "add-sub-chain-100"
  | "mul-2-5-10" | "mul-3-4-8" | "mul-div-100" | "mixed-ops-100" | "brackets-100";

export interface Skill {
  id: SkillId;
  /** Chinese source text for `tr()`. */
  name: string;
  /** Who the skill suits, in plain words (Chinese source text for `tr()`). */
  ages: string;
  standard: string;
  /** Star map topic, used from M5. */
  topicId: string;
  facts: readonly Fact[];
  /** Missing-addend forms appear in about 20% of addition items. */
  missingAddend: boolean;
}

export const OPERATION_GLYPH: Record<Operation, string> = { add: "+", sub: "−", mul: "×", div: "÷" };

const INTERNED = new Map<string, Fact>();

/** One object per fact id, shared by every skill that contains it. */
export function makeFact(op: Operation, left: number, right: number): Fact {
  const id = `${op}:${left}:${right}`;
  const known = INTERNED.get(id);
  if (known) return known;
  const fact = buildFact(op, left, right);
  INTERNED.set(id, fact);
  return fact;
}

function apply(op: Operation, x: number, y: number): number {
  return op === "add" ? x + y : op === "sub" ? x - y : op === "mul" ? x * y : x / y;
}

const inRange = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;

/** The usual order: × and ÷ before + and −, otherwise left to right. */
export function usualFirst(op: Operation, then: Operation): "left" | "right" {
  const strong = (o: Operation) => o === "mul" || o === "div";
  return strong(then) && !strong(op) ? "right" : "left";
}

/** A three-number expression's value, or null unless every step is a whole number 0–100. */
export function evaluateThree(op: Operation, a: number, b: number, then: Operation, c: number, first: "left" | "right"): number | null {
  // Dividing by 0 gives Infinity or NaN, which are not in range either.
  if (![a, b, c].every(inRange)) return null;
  const middle = first === "left" ? apply(op, a, b) : apply(then, b, c);
  if (!inRange(middle)) return null;
  const answer = first === "left" ? apply(then, middle, c) : apply(op, a, middle);
  return inRange(answer) ? answer : null;
}

/** Whether a three-number fact writes brackets. */
export function hasBrackets(fact: Fact): boolean {
  return !!fact.tail && fact.tail.first !== usualFirst(fact.op, fact.tail.op);
}

/**
 * One object per three-number fact id, or null when a step is not a whole
 * number 0–100. Ids read `x3:l:23:add:15:sub:8` (l or r: the pair worked first).
 */
export function makeThreeFact(op: Operation, a: number, b: number, then: Operation, c: number, first: "left" | "right"): Fact | null {
  const id = `x3:${first[0]}:${a}:${op}:${b}:${then}:${c}`;
  const known = INTERNED.get(id);
  if (known) return known;
  const answer = evaluateThree(op, a, b, then, c, first);
  if (answer === null) return null;
  const fact: Fact = { id, op, left: a, right: b, answer, family: `fam:x3:${[a, b, c].sort((x, y) => x - y).join(":")}:${answer}`, tail: { op: then, number: c, first } };
  INTERNED.set(id, fact);
  return fact;
}

function buildFact(op: Operation, left: number, right: number): Fact {
  const answer = op === "add" ? left + right : op === "sub" ? left - right : op === "mul" ? left * right : left / right;
  if (!Number.isInteger(answer) || answer < 0) throw new Error(`Not a whole-number fact: ${op}:${left}:${right}`);
  const group = op === "add" || op === "sub" ? "as" : "md";
  // The family is named by its two parts and their total or product.
  const [x, y, whole] = op === "add" || op === "mul" ? [left, right, answer] : [answer, right, left];
  return { id: `${op}:${left}:${right}`, op, left, right, answer, family: `fam:${group}:${Math.min(x, y)}:${Math.max(x, y)}:${whole}` };
}

function addSubWithin(n: number): Fact[] {
  const facts: Fact[] = [];
  for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) facts.push(makeFact("add", a, b));
  for (let c = 0; c <= n; c++) for (let b = 0; b <= c; b++) facts.push(makeFact("sub", c, b));
  return facts;
}

function addSubOneDigit(): Fact[] {
  const facts: Fact[] = [];
  for (let a = 0; a <= 9; a++) for (let b = 0; b <= 9; b++) facts.push(makeFact("add", a, b));
  for (let a = 0; a <= 9; a++) for (let b = 0; b <= 9; b++) facts.push(makeFact("sub", a + b, b));
  return facts;
}

/** Products of 0–10 by 0–10 where a factor is in `tables` (all when omitted), and their divisions. */
function mulDiv(tables?: readonly number[]): Fact[] {
  const products: Fact[] = [];
  for (let a = 0; a <= 10; a++) {
    for (let b = 0; b <= 10; b++) {
      if (!tables || tables.includes(a) || tables.includes(b)) products.push(makeFact("mul", a, b));
    }
  }
  const divisions = products.filter(fact => fact.right !== 0).map(fact => makeFact("div", fact.answer, fact.right));
  return [...products, ...divisions];
}

/**
 * A fixed pool of `size` facts drawn by `make` from a fixed seed: the same
 * facts every time, so each keeps its own progress. Changing a generator or
 * its seed changes the pool (answers to facts no longer in it are kept, but
 * no longer asked).
 */
function pool(size: number, seed: number, make: (rng: Rng) => Fact | null): Fact[] {
  const rng = createRng(seed);
  const facts = new Map<string, Fact>();
  for (let tries = 0; facts.size < size && tries < size * 500; tries++) {
    const fact = make(rng);
    if (fact && !facts.has(fact.id)) facts.set(fact.id, fact);
  }
  if (facts.size < size) throw new Error(`Pool ${seed} has only ${facts.size} of ${size} facts`);
  return [...facts.values()];
}

/** A two-digit number, or now and then (`small` of the time) a one-digit one. */
const twoDigit = (rng: Rng, small = 0.3, max = 89) => (rng.next() < small ? rng.range(2, 9) : rng.range(11, max));

/** Mental add/sub within 100 (2.NBT.B.5): two-digit and one- or two-digit numbers, with and without regrouping. */
function addWithin100(rng: Rng): Fact | null {
  const a = rng.range(11, 89);
  const b = twoDigit(rng, 0.35);
  return a + b > 20 && a + b <= 100 ? makeFact("add", a, b) : null;
}

function subWithin100(rng: Rng): Fact | null {
  const whole = rng.range(21, 100);
  const b = twoDigit(rng, 0.35, whole - 1);
  return b < whole ? makeFact("sub", whole, b) : null;
}

/** Three numbers, + and − only (2.NBT.B.6): at least two of them two-digit. */
function chainAddSub(rng: Rng): Fact | null {
  const op = rng.pick<Operation>(["add", "sub"]);
  const then = rng.pick<Operation>(["add", "sub"]);
  const a = op === "sub" ? rng.range(30, 100) : twoDigit(rng, 0.2, 69);
  const b = twoDigit(rng, 0.3, 59);
  const c = twoDigit(rng, 0.3, 59);
  // No step through 0 (50 − 50 + 17).
  if ([a, b, c].filter(n => n >= 10).length < 2 || (op === "sub" && a === b)) return null;
  return makeThreeFact(op, a, b, then, c, "left");
}

/**
 * Three numbers, the four operations without brackets (3.OA.D.8): a table
 * fact (2–9 × 2–9, or its division) with a number added or taken away
 * before or after it, or two × ÷ steps worked left to right.
 */
function mixedOps(rng: Rng): Fact | null {
  const x = rng.range(2, 9);
  const y = rng.range(2, 9);
  const product = x * y;
  const plusMinus = rng.pick<Operation>(["add", "sub"]);
  switch (rng.int(6)) {
    case 0: return makeThreeFact("mul", x, y, plusMinus, twoDigit(rng, 0.3, 60), "left");
    case 1: return makeThreeFact(plusMinus, plusMinus === "sub" ? rng.range(product + 1, 100) : twoDigit(rng, 0.3, 60), x, "mul", y, "right");
    case 2: return makeThreeFact("div", product, x, plusMinus, twoDigit(rng, 0.3, 60), "left");
    case 3: return makeThreeFact(plusMinus, plusMinus === "sub" ? rng.range(y + 1, 100) : twoDigit(rng, 0.3, 80), product, "div", x, "right");
    case 4: return makeThreeFact("mul", x, y, "div", rng.range(2, 9), "left");
    default: return makeThreeFact("div", product, x, "mul", rng.range(2, 9), "left");
  }
}

/** Two numbers that make `whole` with + or −, for a bracket. */
function makeWith(rng: Rng, whole: number): { op: Operation; a: number; b: number } | null {
  if (rng.next() < 0.5) {
    if (whole < 4) return null;
    const a = rng.range(2, whole - 2);
    return { op: "add", a, b: whole - a };
  }
  const b = rng.range(2, Math.min(60, 100 - whole));
  return { op: "sub", a: whole + b, b };
}

/** Three numbers with brackets that change the order (5.OA.A.1): the bracket holds a + or −. */
function bracketed(rng: Rng): Fact | null {
  const small = rng.range(2, 9);
  const times = rng.range(2, 9);
  switch (rng.int(5)) {
    case 0: {
      // (a ± b) × c
      const pair = makeWith(rng, small);
      return pair && makeThreeFact(pair.op, pair.a, pair.b, "mul", times, "left");
    }
    case 1: {
      // c × (a ± b), c ÷ (a ± b)
      const pair = makeWith(rng, small);
      const op = rng.pick<Operation>(["mul", "div"]);
      return pair && makeThreeFact(op, op === "mul" ? times : small * times, pair.a, pair.op, pair.b, "right");
    }
    case 2: {
      // (a ± b) ÷ c
      const pair = makeWith(rng, small * times);
      return pair && makeThreeFact(pair.op, pair.a, pair.b, "div", times, "left");
    }
    default: {
      // a − (b ± c)
      const whole = rng.range(30, 100);
      const pair = makeWith(rng, rng.range(5, whole - 2));
      return pair && makeThreeFact("sub", whole, pair.a, pair.op, pair.b, "right");
    }
  }
}

export const SKILLS: readonly Skill[] = [
  { id: "add-sub-5", name: "5 以内加减", ages: "幼儿园", standard: "K.OA.A.5", topicId: "mt_ghF3Vv6taM", facts: addSubWithin(5), missingAddend: false },
  { id: "add-sub-10", name: "10 以内加减", ages: "一年级", standard: "1.OA.C.6", topicId: "mt__we2TDqnJx", facts: addSubWithin(10), missingAddend: true },
  { id: "add-sub-20", name: "20 以内加减", ages: "一、二年级", standard: "2.OA.B.2", topicId: "mt__t4afSyZRm", facts: addSubOneDigit(), missingAddend: true },
  { id: "add-sub-100", name: "100 以内加减", ages: "二年级", standard: "2.NBT.B.5", topicId: "mt_cChv2j_-Da", facts: [...pool(100, 1001, addWithin100), ...pool(100, 1002, subWithin100)], missingAddend: true },
  { id: "add-sub-chain-100", name: "100 以内连加连减", ages: "二年级", standard: "2.NBT.B.6", topicId: "mt_CDa5AVakLE", facts: pool(150, 1003, chainAddSub), missingAddend: false },
  { id: "mul-2-5-10", name: "2、5、10 的乘除", ages: "三年级", standard: "3.OA.C.7", topicId: "mt_HhuSDxwDNM", facts: mulDiv([2, 5, 10]), missingAddend: false },
  { id: "mul-3-4-8", name: "3、4、8 的乘除", ages: "三年级", standard: "3.OA.C.7", topicId: "mt_wQ89AEXhz3", facts: mulDiv([3, 4, 8]), missingAddend: false },
  { id: "mul-div-100", name: "10×10 以内乘除", ages: "三、四年级", standard: "3.OA.C.7", topicId: "mt_K5jM7vlVhA", facts: mulDiv(), missingAddend: false },
  { id: "mixed-ops-100", name: "100 以内四则混合运算", ages: "三年级", standard: "3.OA.D.8", topicId: "mt_jHgRQ4hR0g", facts: pool(150, 1004, mixedOps), missingAddend: false },
  { id: "brackets-100", name: "带括号的混合运算", ages: "三至五年级", standard: "5.OA.A.1", topicId: "mt_jHgRQ4hR0g", facts: pool(150, 1005, bracketed), missingAddend: false },
];

export function skillById(id: string): Skill | undefined {
  return SKILLS.find(skill => skill.id === id);
}

const FACTS_BY_ID = new Map(SKILLS.flatMap(skill => skill.facts).map(fact => [fact.id, fact]));
export function factById(id: string): Fact | undefined {
  return FACTS_BY_ID.get(id);
}

export interface Item {
  fact: Fact;
  form: FactForm;
}

/** What the child must give for this item. */
export function expectedAnswer(item: Item): number {
  if (item.form === "missing-left") return item.fact.left;
  if (item.form === "missing-right") return item.fact.right;
  return item.fact.answer;
}

/** The fact strip as tokens; `null` is the blank the child fills. Brackets stick to their numbers. */
export function promptTokens(item: Item): (string | null)[] {
  const { fact, form } = item;
  const glyph = OPERATION_GLYPH[fact.op];
  if (fact.tail) {
    const brackets = hasBrackets(fact);
    const [a, b, c] = [String(fact.left), String(fact.right), String(fact.tail.number)];
    const opened = brackets && fact.tail.first === "left";
    const closed = brackets && fact.tail.first === "right";
    return [opened ? `(${a}` : a, glyph, opened ? `${b})` : closed ? `(${b}` : b, OPERATION_GLYPH[fact.tail.op], closed ? `${c})` : c, "=", null];
  }
  if (form === "missing-left") return [null, glyph, String(fact.right), "=", String(fact.answer)];
  if (form === "missing-right") return [String(fact.left), glyph, null, "=", String(fact.answer)];
  return [String(fact.left), glyph, String(fact.right), "=", null];
}

export function promptText(item: Item, blank = "□"): string {
  return promptTokens(item).map(token => token ?? blank).join(" ");
}

/**
 * Rough ease, for introducing new facts easiest first (plan §4.5): smaller
 * numbers first; for tables, ×0, ×1, ×2, ×5 and ×10 before the others.
 */
export function factEase(fact: Fact): number {
  if (fact.tail) {
    // Three numbers: smaller numbers first, brackets last.
    return fact.left + fact.right + fact.tail.number + fact.answer + (hasBrackets(fact) ? 100 : 0);
  }
  if (fact.op === "add" || fact.op === "sub") {
    const whole = fact.op === "add" ? fact.answer : fact.left;
    // Past 20, regrouping comes after the facts without it.
    const regroup = whole > 20 && (fact.op === "add" ? (fact.left % 10) + (fact.right % 10) >= 10 : fact.left % 10 < fact.right % 10);
    return whole * 2 + (fact.op === "sub" ? 1 : 0) + (regroup ? 200 : 0);
  }
  const easyTables = [0, 1, 2, 10, 5];
  const factors = fact.op === "mul" ? [fact.left, fact.right] : [fact.answer, fact.right];
  const rank = (n: number) => (easyTables.includes(n) ? easyTables.indexOf(n) : 10 + n);
  return Math.min(...factors.map(rank)) * 200 + Math.max(...factors.map(rank)) * 2 + (fact.op === "div" ? 1 : 0);
}
