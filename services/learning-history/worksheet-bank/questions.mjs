/** How an answer is judged. Kept with every question, so that a result can be told apart from one judged by later rules. */
export const RUBRIC_VERSION = "1";
export const recentCutoff = now => now - 7 * 24 * 60 * 60 * 1000;

export const isTextOnly = family => family.topic !== "geometry" && !family.diagram;

export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
/** Every combination of the listed values that `keep` accepts. */
export function grid(lists, keep = () => true) {
  return Object.entries(lists).reduce((sets, [name, values]) => sets.flatMap(set => values.map(value => ({ ...set, [name]: value }))), [{}]).filter(keep);
}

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
    family_id: family.family_id, instance_id, params, topic: family.topic, level: family.level, taxonomy_topic_id: made.taxonomy_topic_id ?? family.taxonomy_topic_id, rubric_version: RUBRIC_VERSION,
    kind: made.options ? "choice" : family.kind, prompt: made.prompt, explanation: made.explanation, ...(made.unit ? { unit: made.unit } : {}),
    ...(made.diagram ? { diagram: made.diagram } : {}),
    ...(made.options ? { options: made.options, answer: made.answer }
      : made.row ? { answer_format: "row", blanks: made.blanks, ...(made.units ? { units: made.units } : {}), accepted: [made.row.map(String)] }
        : { answer_format: "number", accepted: (made.accepted ?? [made.answer]).map(answer => [String(answer)]) }),
  };
}

/**
 * What a learner was asked lately. `fresh`: a family's questions not asked in the last seven days. `oldest`: of several
 * families, with its family, the question asked longest ago that is not `taken` already.
 */
export function lately(history, now) {
  const recent = recentCutoff(now), lastAsked = new Map(), left = new Map();
  for (const { instance_id, created_at } of history) lastAsked.set(instance_id, Math.max(Date.parse(created_at), lastAsked.get(instance_id) ?? 0));
  const at = ({ instance_id }) => lastAsked.get(instance_id) ?? 0;
  return {
    recent,
    fresh(family) {
      if (!left.has(family)) left.set(family, instances(family).filter(instance => at(instance) <= recent));
      return left.get(family);
    },
    oldest: (families, taken = () => false) => families.flatMap(family => instances(family).filter(instance => !taken(instance)).map(instance => [family, instance])).reduce((oldest, entry) => at(entry[1]) < at(oldest[1]) ? entry : oldest),
  };
}
