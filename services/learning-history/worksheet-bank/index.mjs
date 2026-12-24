import { ALIKE, CURATED } from "./curated.mjs";
import { FAMILIES } from "./families.mjs";
import { build, instanceId, instances, lately } from "./questions.mjs";
import { WORKSHEET_BANK_ID, WORKSHEET_MIXED, WORKSHEET_STYLES } from "../worksheet-request.mjs";
export { pickWarmUps, pickWarmUpsAlike } from "./warm-ups.mjs";
export { build, instanceId, instances };

/** The question bank for Grade 2, spring term, mainland China. Private to this service: the page gets built questions only. */
export const BANK_ID = WORKSHEET_BANK_ID;
export const BANK_VERSION = "1.3.0";
export const TOPICS = Object.freeze({
  intervals: "间隔与植树", queues: "排队与重叠", equalizing: "移多补少", patterns: "找规律", substitution: "代换与倒推", reasoning: "巧算与推理",
});
export const MIXED = WORKSHEET_MIXED;
export const QUESTIONS = Object.freeze([...FAMILIES, ...CURATED]);

/**
 * What a style asks: the level wanted for each question, from 1 (plain) over 3 (a real puzzle) to 4 (one with a turn to
 * be found), repeated for a longer sheet, and the levels it never leaves. Plain sums are practice, not puzzles: only
 * `foundation` has any.
 */
const PLANS = {
  foundation: { levels: [1, 1, 1, 2, 2], lowest: 1, highest: 3, sums: true },
  thinking: { levels: [2, 2, 3, 3, 3], lowest: 2, highest: 3 },
  challenge: { levels: [3, 3, 3, 4, 4], lowest: 3, highest: 4 },
};
/** The floors of the tower, from the first. Every floor above the last one here is like it. */
const FLOORS = [[2, 3, 3, 3], [3, 3, 3, 4], [3, 3, 4, 4], [4, 4, 4, 4]];
const isSum = family => family.kind === "calculation";
const asks = ({ lowest, highest, sums }) => QUESTIONS.filter(family => family.level >= lowest && family.level <= highest && (sums || !isSum(family)));
export const STYLES = WORKSHEET_STYLES;
/** Writing is the point of a sheet: at most this share of it is choices. */
const CHOICES = .4;
/** At most this share comes back from what went wrong before, so that a sheet is not all old trouble. */
const RETURNING = .4;

const isChoice = family => Boolean(family.make(instances(family)[0].params).options);

/**
 * Picks the questions of one sheet, plainest first. No question appears twice, and a family comes back with other
 * numbers only once every family of the topic is there that the style asks.
 *
 * `history`: this learner's earlier questions, newest first, as { family_id, instance_id, created_at, status }.
 * A question of the last seven days is not asked again while there is any other left: first in its topic, also of a
 * family that is on the sheet already, then in the others. Families last answered wrong come back first, with other
 * numbers, if the style asks them. A reading that was never settled says nothing about the learner and is not counted.
 */
export const pickQuestions = ({ style, ...rest }) => pick({ plan: PLANS[style], ...rest });
/**
 * One floor of the tower: puzzles from every topic, of exactly the levels the floor has. When all of a level were asked
 * this week, the one asked longest ago comes round again before one of another level is taken.
 */
export function pickFloor({ floor, ...rest }) {
  const levels = FLOORS[Math.min(floor, FLOORS.length) - 1];
  return pick({ plan: { exact: true, levels, lowest: Math.min(...levels), highest: Math.max(...levels) }, size: levels.length, topic: MIXED, ...rest });
}

function pick({ plan, size, topic, history = [], now = Date.now(), random = Math.random }) {
  const { recent, fresh, oldest } = lately(history, now);
  const often = new Map(), missed = [], judged = new Set();
  for (const entry of history) {
    if (Date.parse(entry.created_at) > recent) often.set(entry.family_id, (often.get(entry.family_id) ?? 0) + 1);
    if (judged.has(entry.family_id) || !["correct", "incorrect"].includes(entry.status)) continue;
    judged.add(entry.family_id);
    if (entry.status === "incorrect") missed.push(entry.family_id);
  }
  const any = list => list[Math.floor(random() * list.length)];
  const picked = [];
  const levels = Array.from({ length: size }, (_, index) => plan.levels[index % plan.levels.length]);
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
  const asked = asks(plan), chosen = topic === MIXED ? asked : asked.filter(family => family.topic === topic);

  for (const familyId of missed) {
    if (picked.length >= Math.floor(size * RETURNING)) break;
    const family = open(chosen).find(candidate => candidate.family_id === familyId);
    if (family && left(family).length && (!plan.exact || levels.includes(family.level))) take(family, any(left(family)));
  }
  while (picked.length < size) {
    const full = choices() >= Math.floor(size * CHOICES);
    // The topic's own questions first, new families before those on the sheet, written ones once there are enough choices.
    const poolsOf = sources => sources.flatMap(all => [open(all), all.filter(uses)]).flatMap(all => full ? [all.filter(family => !isChoice(family)), all] : [all]);
    const unasked = family => instances(family).some(instance => !taken(instance)), level = plan.exact ? poolsOf([chosen.filter(family => family.level === levels[0])]) : [];
    const pools = level.some(all => all.some(unasked)) ? level : poolsOf([chosen, asked]);
    let pool = pools.map(all => all.filter(family => left(family).length)).find(all => all.length);
    if (!pool) {
      // Everything there is was asked this week: what was asked longest ago comes round again.
      take(...oldest(pools.find(all => all.some(unasked)), taken));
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
    const cost = new Map(pool.map(family => [family, Math.abs(family.level - wanted) * 2 + Math.min(often.get(family.family_id) ?? 0, 3) + random()]));
    const family = pool.reduce((best, candidate) => cost.get(candidate) < cost.get(best) ? candidate : best);
    take(family, any(left(family)));
  }
  return picked.map((entry, index) => ({ ...entry, index })).sort((a, b) => a.family.level - b.family.level || a.index - b.index).map(entry => entry.question);
}

/** The family a stored question is of, among the questions proper. */
const familyOf = familyId => QUESTIONS.find(family => family.family_id === familyId);

/**
 * Practice on one question that went wrong: the same family with other numbers, first those not asked this week. A
 * question that has only its own numbers is followed by the family that asks the same (`ALIKE`), then by the rest of its
 * topic, the nearest in level first. `instance_id`: the question itself, which is never asked. Null when it is not a question of this bank.
 */
export function pickAlike({ family_id, instance_id: wrong, size, history = [], now = Date.now(), random = Math.random }) {
  const focus = familyOf(family_id);
  if (!focus) return null;
  const { fresh, oldest } = lately(history, now), picked = [], any = list => list[Math.floor(random() * list.length)];
  const taken = ({ instance_id }) => instance_id === wrong || picked.some(entry => entry.instance.instance_id === instance_id);
  const rest = family => fresh(family).filter(instance => !taken(instance));
  const apart = new Map(QUESTIONS.map(family => [family, Math.abs(family.level - focus.level) + random() / 2]));
  const siblings = QUESTIONS.filter(family => family.topic === focus.topic && family !== focus && (!isSum(family) || isSum(focus))).sort((a, b) => apart.get(a) - apart.get(b));
  const nearest = [focus, familyOf(ALIKE[family_id])].filter(Boolean);
  while (picked.length < size) {
    // One of each sibling before a second one of any.
    const uses = family => picked.filter(entry => entry.family === family).length;
    const family = nearest.find(one => rest(one).length) ?? siblings.filter(one => rest(one).length).sort((a, b) => uses(a) - uses(b))[0];
    if (family) picked.push({ family, instance: any(rest(family)) });
    else { const [old, instance] = oldest([...nearest, ...siblings], taken); picked.push({ family: old, instance }); }
  }
  return picked.map(({ family, instance }) => build(family, instance));
}
