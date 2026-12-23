import { CURATED } from "./curated.mjs";
import { FAMILIES } from "./families.mjs";
import { WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_STYLES } from "../worksheet-request.mjs";

/** The question bank for Grade 2, spring term, mainland China. Private to this service: the page gets built questions only. */
export const BANK_ID = WORKSHEET_BANK_ID;
export const BANK_VERSION = "1.0.0";
/** How an answer is judged. Kept with every question, so that a result can be told apart from one judged by later rules. */
export const RUBRIC_VERSION = "1";
export const TOPICS = Object.freeze({
  intervals: "间隔与植树", queues: "排队与重叠", equalizing: "移多补少", patterns: "找规律", substitution: "代换与倒推", reasoning: "巧算与推理",
});
export const MIXED = WORKSHEET_MIXED;
export const QUESTIONS = Object.freeze([...FAMILIES, ...CURATED]);

/** The level wanted for each question, 1 (plain) to 3 (a real puzzle). Repeated for a longer sheet. */
const LEVELS = { foundation: [1, 1, 1, 2, 2], thinking: [1, 2, 2, 3, 3] };
export const STYLES = WORKSHEET_STYLES;
/** Writing is the point of a sheet: at most this share of it is choices. */
const CHOICES = .4;
/** At most this share comes back from what went wrong before, so that a sheet is not all old trouble. */
const RETURNING = .4;

/** One question as its numbers name it: the same family with the same numbers is the same question. */
export const instanceId = (familyId, params) => [familyId, ...Object.keys(params).sort().map(name => `${name}=${params[name]}`)].join(":");

const known = new Map();
/** Every question a family can ask. Listed once and kept. */
export function instances(family) {
  if (!known.has(family)) known.set(family, family.domain().map(params => ({ params, instance_id: instanceId(family.family_id, params) })));
  return known.get(family);
}

/** A question with all of its private parts. `kind` is choice when it offers options. */
export function build(family, { params, instance_id }) {
  const made = family.make(params);
  return {
    family_id: family.family_id, instance_id, params, topic: family.topic, level: family.level, taxonomy_topic_id: family.taxonomy_topic_id, rubric_version: RUBRIC_VERSION,
    kind: made.options ? "choice" : family.kind, prompt: made.prompt, explanation: made.explanation, ...(made.unit ? { unit: made.unit } : {}),
    ...(made.options ? { options: made.options, answer: made.answer }
      : made.row ? { answer_format: "row", blanks: made.blanks, accepted: [made.row.map(String)] }
        : { answer_format: "number", accepted: (made.accepted ?? [made.answer]).map(answer => [String(answer)]) }),
  };
}
const isChoice = family => Boolean(family.make(instances(family)[0].params).options);

/**
 * Picks the questions of one sheet, plainest first. No family appears twice.
 *
 * `history`: this learner's earlier questions, newest first, as { family_id, instance_id, created_at, status }.
 * A question of the last seven days is not asked again while its topic has another. Families last answered wrong come
 * back first, with other numbers. A reading that was never settled says nothing about the learner and is not counted.
 */
export function pickQuestions({ size, style, topic, history = [], now = Date.now(), random = Math.random }) {
  const recent = now - 7 * 24 * 60 * 60 * 1000;
  const lastAsked = new Map(), asked = new Map(), missed = [], judged = new Set();
  for (const entry of history) {
    const at = Date.parse(entry.created_at);
    if (!lastAsked.has(entry.instance_id)) lastAsked.set(entry.instance_id, at);
    if (at > recent) asked.set(entry.family_id, (asked.get(entry.family_id) ?? 0) + 1);
    if (judged.has(entry.family_id) || !["correct", "incorrect"].includes(entry.status)) continue;
    judged.add(entry.family_id);
    if (entry.status === "incorrect") missed.push(entry.family_id);
  }
  const fresh = family => instances(family).filter(({ instance_id }) => !(lastAsked.get(instance_id) > recent));
  const any = list => list[Math.floor(random() * list.length)];
  const picked = [];
  const levels = Array.from({ length: size }, (_, index) => LEVELS[style][index % LEVELS[style].length]);
  const take = (family, instance) => {
    picked.push({ family, question: build(family, instance) });
    // The sheet wanted some question of about this level: the nearest one is now had.
    const nearest = levels.reduce((best, level, index) => Math.abs(level - family.level) < Math.abs(levels[best] - family.level) ? index : best, 0);
    levels.splice(nearest, 1);
  };
  const open = pool => pool.filter(family => !picked.some(entry => entry.family === family));
  const choices = () => picked.filter(entry => entry.question.kind === "choice").length;
  const chosen = topic === MIXED ? QUESTIONS : QUESTIONS.filter(family => family.topic === topic);

  for (const familyId of missed) {
    if (picked.length >= Math.floor(size * RETURNING)) break;
    const family = open(chosen).find(candidate => candidate.family_id === familyId);
    const left = family ? fresh(family) : [];
    if (left.length) take(family, any(left));
  }
  while (picked.length < size) {
    // A topic with nothing left to ask for a long sheet is filled up from the others.
    let pool = open(chosen);
    if (!pool.length) pool = open(QUESTIONS);
    const written = pool.filter(family => !isChoice(family));
    if (choices() >= Math.floor(size * CHOICES) && written.length) pool = written;
    const unasked = pool.filter(family => fresh(family).length);
    if (!unasked.length) {
      // Everything was asked this week: the one asked longest ago comes round again.
      const [family, instance] = pool.flatMap(candidate => instances(candidate).map(one => [candidate, one]))
        .reduce((oldest, entry) => lastAsked.get(entry[1].instance_id) < lastAsked.get(oldest[1].instance_id) ? entry : oldest);
      take(family, instance);
      continue;
    }
    if (topic === MIXED) {
      const inTopic = name => picked.filter(entry => entry.family.topic === name).length;
      const fewest = Math.min(...unasked.map(family => inTopic(family.topic)));
      pool = unasked.filter(family => inTopic(family.topic) === fewest);
    } else pool = unasked;
    // Near the wanted level first, then what this learner has seen least of this week, then chance.
    const wanted = levels[0];
    const cost = new Map(pool.map(family => [family, Math.abs(family.level - wanted) * 2 + Math.min(asked.get(family.family_id) ?? 0, 3) + random()]));
    const family = pool.reduce((best, candidate) => cost.get(candidate) < cost.get(best) ? candidate : best);
    take(family, any(fresh(family)));
  }
  return picked.map((entry, index) => ({ ...entry, index })).sort((a, b) => a.family.level - b.family.level || a.index - b.index).map(entry => entry.question);
}
