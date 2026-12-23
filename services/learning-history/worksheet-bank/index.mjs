import { CURATED } from "./curated.mjs";
import { FAMILIES } from "./families.mjs";
import { build, instanceId, instances, lately } from "./questions.mjs";
import { WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_STYLES } from "../worksheet-request.mjs";
export { pickWarmUps } from "./warm-ups.mjs";
export { build, instanceId, instances };

/** The question bank for Grade 2, spring term, mainland China. Private to this service: the page gets built questions only. */
export const BANK_ID = WORKSHEET_BANK_ID;
export const BANK_VERSION = "1.2.0";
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

const isChoice = family => Boolean(family.make(instances(family)[0].params).options);

/**
 * Picks the questions of one sheet, plainest first. No question appears twice, and a family comes back with other
 * numbers only once every family of the topic is there.
 *
 * `history`: this learner's earlier questions, newest first, as { family_id, instance_id, created_at, status }.
 * A question of the last seven days is not asked again while there is any other left: first in its topic, also of a
 * family that is on the sheet already, then in the others. Families last answered wrong come back first, with other numbers. A reading that was never settled says
 * nothing about the learner and is not counted.
 */
export function pickQuestions({ size, style, topic, history = [], now = Date.now(), random = Math.random }) {
  const { recent, fresh, oldest } = lately(history, now);
  const asked = new Map(), missed = [], judged = new Set();
  for (const entry of history) {
    if (Date.parse(entry.created_at) > recent) asked.set(entry.family_id, (asked.get(entry.family_id) ?? 0) + 1);
    if (judged.has(entry.family_id) || !["correct", "incorrect"].includes(entry.status)) continue;
    judged.add(entry.family_id);
    if (entry.status === "incorrect") missed.push(entry.family_id);
  }
  const any = list => list[Math.floor(random() * list.length)];
  const picked = [];
  const levels = Array.from({ length: size }, (_, index) => LEVELS[style][index % LEVELS[style].length]);
  const take = (family, instance) => {
    picked.push({ family, question: build(family, instance) });
    // The sheet wanted some question of about this level: the nearest one is now had.
    const nearest = levels.reduce((best, level, index) => Math.abs(level - family.level) < Math.abs(levels[best] - family.level) ? index : best, 0);
    levels.splice(nearest, 1);
  };
  const uses = family => picked.filter(entry => entry.family === family).length;
  const open = pool => pool.filter(family => !uses(family));
  const taken = ({ instance_id }) => picked.some(entry => entry.question.instance_id === instance_id);
  const left = family => uses(family) ? fresh(family).filter(instance => !taken(instance)) : fresh(family);
  const choices = () => picked.filter(entry => entry.question.kind === "choice").length;
  const chosen = topic === MIXED ? QUESTIONS : QUESTIONS.filter(family => family.topic === topic);

  for (const familyId of missed) {
    if (picked.length >= Math.floor(size * RETURNING)) break;
    const family = open(chosen).find(candidate => candidate.family_id === familyId);
    if (family && left(family).length) take(family, any(left(family)));
  }
  while (picked.length < size) {
    const full = choices() >= Math.floor(size * CHOICES);
    // The topic's own questions first, new families before those on the sheet, written ones once there are enough choices.
    const pools = [chosen, QUESTIONS].flatMap(all => [open(all), all.filter(uses)]).flatMap(all => full ? [all.filter(family => !isChoice(family)), all] : [all]);
    let pool = pools.map(all => all.filter(family => left(family).length)).find(all => all.length);
    if (!pool) {
      // Everything there is was asked this week: what was asked longest ago comes round again.
      take(...oldest(pools.find(all => all.some(family => instances(family).some(instance => !taken(instance)))), taken));
      continue;
    }
    const least = Math.min(...pool.map(uses));
    pool = pool.filter(family => uses(family) === least);
    if (topic === MIXED) {
      const inTopic = name => picked.filter(entry => entry.family.topic === name).length;
      const fewest = Math.min(...pool.map(family => inTopic(family.topic)));
      pool = pool.filter(family => inTopic(family.topic) === fewest);
    }
    // Near the wanted level first, then what this learner has seen least of this week, then chance.
    const wanted = levels[0];
    const cost = new Map(pool.map(family => [family, Math.abs(family.level - wanted) * 2 + Math.min(asked.get(family.family_id) ?? 0, 3) + random()]));
    const family = pool.reduce((best, candidate) => cost.get(candidate) < cost.get(best) ? candidate : best);
    take(family, any(left(family)));
  }
  return picked.map((entry, index) => ({ ...entry, index })).sort((a, b) => a.family.level - b.family.level || a.index - b.index).map(entry => entry.question);
}
