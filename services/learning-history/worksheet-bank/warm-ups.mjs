// Warm-ups for Grade 2, spring term (mainland China): plain arithmetic the term expects to go quickly, before the
// questions that need thought. Made like the families in families.mjs, and solved again in worksheet-bank.test.mjs.
import { build, lately } from "./questions.mjs";

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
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
const ask = sum => `算一算：${sum}`;

/** One question comes from each group. */
const GROUPS = [
  [
    {
      family_id: "warm-up-add", taxonomy_topic_id: "mt_UQnAFPs83F",
      domain: () => pairs(TWO_DIGITS, TWO_DIGITS, ({ a, b }) => a + b <= 100),
      make({ a, b }) {
        const [tensA, tensB] = [a, b].map(number => Math.floor(number / 10)), ones = a % 10 + b % 10;
        return { prompt: ask(`${a} + ${b}`), answer: a + b, explanation: ones < 10
          ? `先算个位，${a % 10} + ${b % 10} = ${ones}。再算十位，${tensA} + ${tensB} = ${tensA + tensB}。所以是 ${a + b}。`
          : `先算个位，${a % 10} + ${b % 10} = ${ones}，写 ${ones % 10} 进 1。再算十位，${tensA} + ${tensB} + 1 = ${tensA + tensB + 1}。所以是 ${a + b}。` };
      },
    },
    {
      family_id: "warm-up-subtract", taxonomy_topic_id: "mt_cChv2j_-Da",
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
      family_id: "warm-up-times", taxonomy_topic_id: "mt_wQ89AEXhz3",
      domain: () => pairs(TABLE, TABLE),
      make: ({ a, b }) => ({ prompt: ask(`${a} × ${b}`), answer: a * b, explanation: `想口诀：${rhyme(a, b)}。所以 ${a} × ${b} = ${a * b}。` }),
    },
    {
      family_id: "warm-up-divide", taxonomy_topic_id: "mt_WX30dzi4dt",
      domain: () => pairs(TABLE, TABLE),
      make: ({ a, b }) => ({ prompt: ask(`${a * b} ÷ ${a}`), answer: b, explanation: `想口诀：${rhyme(a, b)}。所以 ${a * b} ÷ ${a} = ${b}。` }),
    },
  ],
  [
    {
      family_id: "warm-up-times-then-add", taxonomy_topic_id: "mt_WX30dzi4dt",
      domain: () => triples(range(2, 19), ({ a, b, c }) => a * b >= 10 && a * b + c <= 100),
      make: ({ a, b, c }) => ({ prompt: ask(`${a} × ${b} + ${c}`), answer: a * b + c,
        explanation: `先算乘法，${a} × ${b} = ${a * b}。再算加法，${a * b} + ${c} = ${a * b + c}。` }),
    },
    {
      family_id: "warm-up-subtract-times", taxonomy_topic_id: "mt_WX30dzi4dt",
      domain: () => triples(range(30, 99), ({ a, b, c }) => a * b >= 10 && c - a * b >= 2 && c - a * b <= 40),
      make: ({ a, b, c }) => ({ prompt: ask(`${c} - ${a} × ${b}`), answer: c - a * b,
        explanation: `先算乘法，${a} × ${b} = ${a * b}。再算减法，${c} - ${a * b} = ${c - a * b}。` }),
    },
    {
      family_id: "warm-up-divide-then-add", taxonomy_topic_id: "mt_WX30dzi4dt",
      domain: () => triples(range(11, 49), ({ a, b }) => a * b >= 10),
      make: ({ a, b, c }) => ({ prompt: ask(`${a * b} ÷ ${a} + ${c}`), answer: b + c,
        explanation: `先算除法，${a * b} ÷ ${a} = ${b}。再算加法，${b} + ${c} = ${b + c}。` }),
    },
  ],
].map(group => group.map(family => ({ kind: "calculation", level: 1, topic: "arithmetic", ...family })));
export const WARM_UPS = Object.freeze(GROUPS.flat());

/** Three to begin with: adding or subtracting, the tables, and two steps in one. Nothing from the last seven days while there is more. */
export function pickWarmUps({ history = [], now = Date.now(), random = Math.random }) {
  const { fresh, oldest } = lately(history, now), any = list => list[Math.floor(random() * list.length)];
  return GROUPS.map(group => {
    const left = group.filter(family => fresh(family).length);
    if (!left.length) return build(...oldest(group));
    const family = any(left);
    return build(family, any(fresh(family)));
  });
}
