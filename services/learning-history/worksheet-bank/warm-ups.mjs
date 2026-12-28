// Warm-ups for Grade 2, spring term (mainland China): plain arithmetic the term expects to go quickly, before the
// questions that need thought. Made like the families in families.mjs, and solved again in worksheet-bank.test.mjs.
import { build, grid, lately, range } from "./questions.mjs";

const TWO_DIGITS = range(11, 89).filter(number => number % 10), TABLE = range(2, 9);
const pairs = (as, bs, keep = () => true) => as.flatMap(a => bs.map(b => ({ a, b }))).filter(keep);
/** Two numbers from the tables with a third one. */
const triples = (cs, keep) => pairs(TABLE, TABLE).flatMap(({ a, b }) => cs.map(c => ({ a, b, c }))).filter(keep);

const DIGITS = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
/** The line of the multiplication table as it is learnt by heart, the smaller number first: 六七四十二. */
function rhyme(a, b) {
  const [low, high] = a < b ? [a, b] : [b, a], product = a * b, tens = Math.floor(product / 10), ones = product % 10;
  const said = tens === 0 ? `得${DIGITS[ones]}` : `${tens > 1 || ones === 0 ? DIGITS[tens] : ""}十${DIGITS[ones]}`;
  return `${DIGITS[low]}${DIGITS[high]}${said}`;
}
const ask = sum => `${sum} = ?`;
/** The line of the table a question needs: 6 × 7, 7 × 6, 42 ÷ 6 and 42 ÷ 7 all need the same one. */
const fact = ({ a, b }) => [a, b].sort().join();

/** Questions come from the groups in turn. */
const foundation = [
  [
    {
      family_id: "warm-up-add", taxonomy_topic_id: "cn:math:g2:column-sums",
      domain: () => pairs(TWO_DIGITS, TWO_DIGITS, ({ a, b }) => a + b <= 100),
      make({ a, b }) {
        const [tensA, tensB] = [a, b].map(number => Math.floor(number / 10)), ones = a % 10 + b % 10;
        return { prompt: ask(`${a} + ${b}`), answer: a + b, explanation: ones < 10
          ? `先算个位，${a % 10} + ${b % 10} = ${ones}。再算十位，${tensA} + ${tensB} = ${tensA + tensB}。所以是 ${a + b}。`
          : `先算个位，${a % 10} + ${b % 10} = ${ones}，写 ${ones % 10} 进 1。再算十位，${tensA} + ${tensB} + 1 = ${tensA + tensB + 1}。所以是 ${a + b}。` };
      },
    },
    {
      family_id: "warm-up-subtract", taxonomy_topic_id: "cn:math:g2:column-sums",
      domain: () => pairs(range(31, 99).filter(number => number % 10), TWO_DIGITS, ({ a, b }) => a - b >= 10),
      make({ a, b }) {
        const [tensA, tensB] = [a, b].map(number => Math.floor(number / 10)), [onesA, onesB] = [a % 10, b % 10];
        return { prompt: ask(`${a} - ${b}`), answer: a - b, explanation: onesA >= onesB
          ? `先算个位，${onesA} - ${onesB} = ${onesA - onesB}。再算十位，${tensA} - ${tensB} = ${tensA - tensB}。所以是 ${a - b}。`
          : `个位 ${onesA} 不够减 ${onesB}，从十位借 1，${onesA + 10} - ${onesB} = ${onesA + 10 - onesB}。十位是 ${tensA} - 1 - ${tensB} = ${tensA - 1 - tensB}。所以是 ${a - b}。` };
      },
    },
  ],
  [
    {
      family_id: "warm-up-times", taxonomy_topic_id: "cn:math:g2:tables-seven-to-nine", fact,
      domain: () => pairs(TABLE, TABLE),
      make: ({ a, b }) => ({
        taxonomy_topic_id: Math.max(a, b) <= 6 ? "cn:math:g2:tables-six" : "cn:math:g2:tables-seven-to-nine",
        prompt: ask(`${a} × ${b}`), answer: a * b, explanation: `想口诀：${rhyme(a, b)}。所以 ${a} × ${b} = ${a * b}。` }),
    },
    {
      family_id: "warm-up-divide", taxonomy_topic_id: "cn:math:g2:quotient", fact,
      domain: () => pairs(TABLE, TABLE),
      make: ({ a, b }) => ({ prompt: ask(`${a * b} ÷ ${a}`), answer: b, explanation: `想口诀：${rhyme(a, b)}。所以 ${a * b} ÷ ${a} = ${b}。` }),
    },
  ],
  [
    {
      family_id: "warm-up-times-then-add", taxonomy_topic_id: "cn:math:g2:mixed-operations",
      domain: () => triples(range(2, 19), ({ a, b, c }) => a * b >= 10 && a * b + c <= 100),
      make: ({ a, b, c }) => ({ prompt: ask(`${a} × ${b} + ${c}`), answer: a * b + c,
        explanation: `先算乘法，${a} × ${b} = ${a * b}。再算加法，${a * b} + ${c} = ${a * b + c}。` }),
    },
    {
      family_id: "warm-up-subtract-times", taxonomy_topic_id: "cn:math:g2:mixed-operations",
      domain: () => triples(range(30, 99), ({ a, b, c }) => a * b >= 10 && c - a * b >= 2 && c - a * b <= 40),
      make: ({ a, b, c }) => ({ prompt: ask(`${c} - ${a} × ${b}`), answer: c - a * b,
        explanation: `先算乘法，${a} × ${b} = ${a * b}。再算减法，${c} - ${a * b} = ${c - a * b}。` }),
    },
    {
      family_id: "warm-up-divide-then-add", taxonomy_topic_id: "cn:math:g2:mixed-operations",
      domain: () => triples(range(11, 49), ({ a, b }) => a * b >= 10),
      make: ({ a, b, c }) => ({ prompt: ask(`${a * b} ÷ ${a} + ${c}`), answer: b + c,
        explanation: `先算除法，${a * b} ÷ ${a} = ${b}。再算加法，${b} + ${c} = ${b + c}。` }),
    },
  ],
].map(group => group.map(family => ({ kind: "calculation", level: 1, topic: "arithmetic", ...family })));
const round = "cn:math:g2:round-sums", mixed = "cn:math:g2:mixed-operations", inverse = "cn:math:g3:working-backward";
const family = (id, taxonomy_topic_id, domain, make) => ({
  family_id: `warm-up-${id}`, topic: "arithmetic", level: taxonomy_topic_id === mixed ? 2 : 3,
  kind: "calculation", taxonomy_topic_id, domain, make,
});

// Pair non-adjacent terms to make a multiple of ten. The other pairing should not also make ten.
const grouping = [
  family("group-add", round,
    () => grid({ a: range(21, 39), b: range(21, 39), c: range(11, 19) },
      ({ a, b, c }) => (a + c) % 10 === 0 && (a + b) % 10 && (b + c) % 10),
    ({ a, b, c }) => ({ prompt: ask(`${a} + ${b} + ${c}`), answer: a + b + c,
      explanation: `先把首尾凑整，${a} + ${c} = ${a + c}。再算 ${a + c} + ${b} = ${a + b + c}。` })),
  family("group-subtract", round,
    () => grid({ a: range(71, 89), b: range(21, 29), c: range(21, 29) },
      ({ a, b, c }) => (b + c) % 10 === 0 && (a - b) % 10),
    ({ a, b, c }) => ({ prompt: ask(`${a} - ${b} - ${c}`), answer: a - b - c,
      explanation: `先算一共减去多少，${b} + ${c} = ${b + c}。再算 ${a} - ${b + c} = ${a - b - c}。` })),
  family("group-difference", round,
    () => grid({ a: range(41, 59), b: range(11, 29), c: range(11, 19) },
      ({ a, b, c }) => (a - c) % 10 === 0 && (a + b) % 10 && b !== c),
    ({ a, b, c }) => ({ prompt: ask(`${a} + ${b} - ${c}`), answer: a + b - c,
      explanation: `先减到整十，${a} - ${c} = ${a - c}。再算 ${a - c} + ${b} = ${a + b - c}。` })),
];

// Build division backwards from a table fact so every quotient is exact.
const large = range(5, 9);
const difference = () => grid({ a: large, b: large, c: range(5, 9) }, ({ b, c }) => b + c > 10);
const brackets = [
  family("sum-divide", mixed,
    () => grid({ a: large, b: large, c: range(12, 29) }, ({ a, b, c }) => a * b - c >= 11 && c % 10 > a * b % 10),
    ({ a, b, c }) => ({ prompt: ask(`(${c} + ${a * b - c}) ÷ ${a}`), answer: b,
      explanation: `先算括号，${c} + ${a * b - c} = ${a * b}。再算 ${a * b} ÷ ${a} = ${b}。` })),
  family("times-difference", mixed, difference,
    ({ a, b, c }) => ({ prompt: ask(`${a} × (${b + c} - ${c})`), answer: a * b,
      explanation: `先算括号，${b + c} - ${c} = ${b}。再算 ${a} × ${b} = ${a * b}。` })),
  family("divide-difference", mixed, difference,
    ({ a, b, c }) => ({ prompt: ask(`${a * b} ÷ (${b + c} - ${c})`), answer: a,
      explanation: `先算括号，${b + c} - ${c} = ${b}。再算 ${a * b} ÷ ${b} = ${a}。` })),
];

const boxes = [
  family("missing-factor", inverse,
    () => grid({ a: large, b: large, c: range(6, 18) }),
    ({ a, b, c }) => ({ prompt: `□ × ${a} + ${c} = ${a * b + c}`, answer: b,
      explanation: `倒推乘积，${a * b + c} - ${c} = ${a * b}。再求因数，${a * b} ÷ ${a} = ${b}。` })),
  family("missing-divisor", inverse,
    () => grid({ a: large, b: large, c: range(11, 29) }),
    ({ a, b, c }) => ({ prompt: `${a * b} ÷ □ + ${c} = ${a + c}`, answer: b,
      explanation: `先求商，${a + c} - ${c} = ${a}。再求除数，${a * b} ÷ ${a} = ${b}。` })),
  family("missing-product", inverse,
    () => grid({ a: large, b: large, c: range(61, 99) }, ({ a, b, c }) => c - a * b >= 11),
    ({ a, b, c }) => ({ prompt: `${c} - □ × ${a} = ${c - a * b}`, answer: b,
      explanation: `先求减去的数，${c} - ${c - a * b} = ${a * b}。再算 ${a * b} ÷ ${a} = ${b}。` })),
];

// Narrow an existing family without giving the same sum a new identity in the history.
const restrict = (source, keep) => ({ ...source, domain: () => source.domain().filter(keep) });
const [columns, tables, operations] = foundation;
const carrying = [
  restrict(columns[0], ({ a, b }) => a % 10 + b % 10 >= 10),
  restrict(columns[1], ({ a, b }) => a % 10 < b % 10),
];
const factors = (group, min) => group.map(source => restrict(source, ({ a, b }) => a >= min && b >= min));
const thinking = [carrying, factors(operations, 4), brackets, factors(tables, 4)];
const challenge = [grouping, brackets, factors(operations, 6), boxes];
const groups = [...foundation, grouping, brackets, boxes];
export const WARM_UPS = Object.freeze(groups.flat());

/**
 * Cycle through the groups for the requested difficulty, beginning with mental arithmetic. None
 * appears twice, a line of the table comes once while there are others, and nothing comes back within seven days while
 * there is more.
 */
export function pickWarmUps({ count, style = "foundation", history = [], now = Date.now(), random = Math.random }) {
  const tier = style === "challenge" ? challenge : style === "thinking" ? thinking : foundation;
  const { fresh, oldest } = lately(history, now), any = list => list[Math.floor(random() * list.length)], picked = [];
  const uses = family => picked.filter(entry => entry.family === family).length;
  const taken = ({ instance_id }) => picked.some(entry => entry.instance.instance_id === instance_id);
  const known = (family, { params }) => family.fact && picked.some(entry => entry.family.fact && entry.family.fact(entry.instance.params) === family.fact(params));
  for (let at = 0; at < count; at += 1) {
    const which = at % tier.length, group = tier[which];
    const left = new Map(group.map(family => [family, fresh(family).filter(instance => !taken(instance))]));
    const other = new Map(group.map(family => [family, left.get(family).filter(instance => !known(family, instance))]));
    const open = [other, left].find(some => group.some(family => some.get(family).length));
    if (!open) { const [family, instance] = oldest(group, taken); picked.push({ which, family, instance }); continue; }
    const families = group.filter(family => open.get(family).length), least = Math.min(...families.map(uses));
    const family = any(families.filter(candidate => uses(candidate) === least));
    picked.push({ which, family, instance: any(open.get(family)) });
  }
  return picked.sort((a, b) => a.which - b.which).map(({ family, instance }) => build(family, instance));
}

/** Practice on one warm-up that went wrong (`instance_id`: never that very sum): the same kind of sum, not asked this week while there is one, else one of its group. Null when it is no warm-up. */
export function pickWarmUpsAlike({ family_id, instance_id: wrong, size, history = [], now = Date.now(), random = Math.random }) {
  const focus = WARM_UPS.find(family => family.family_id === family_id);
  if (!focus) return null;
  const { fresh, oldest } = lately(history, now), group = groups.find(families => families.includes(focus)), order = [focus, ...group.filter(family => family !== focus)], picked = [];
  const taken = ({ instance_id }) => instance_id === wrong || picked.some(entry => entry.instance.instance_id === instance_id);
  while (picked.length < size) {
    const [family, left] = order.map(one => [one, fresh(one).filter(instance => !taken(instance))]).find(([, some]) => some.length) ?? [];
    if (family) picked.push({ family, instance: left[Math.floor(random() * left.length)] });
    else { const [old, instance] = oldest(order, taken); picked.push({ family: old, instance }); }
  }
  return picked.map(({ family, instance }) => build(family, instance));
}
