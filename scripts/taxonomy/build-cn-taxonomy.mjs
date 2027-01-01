#!/usr/bin/env node
// --check validates the same in-memory build as --write. Add --require-all-packs
// for a complete release, and --sync-coach <dir> to mirror the release subset.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "../..");
const source = join(root, "data/cn-k12-taxonomy");
const version = "cn-k12-v1";
const math = "Mathematics";
const codes = {
  Mathematics: "math", Chinese: "zh", English: "en", Science: "sci", Physics: "phys",
  Chemistry: "chem", Biology: "bio", History: "hist", Geography: "geo", InformationTech: "it",
};
const stages = ["primary", "middle", "high"];
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const topicId = /^cn:(math|zh|en|sci|phys|chem|bio|hist|geo|it):g([1-9]|1[0-2]):[a-z0-9]+(?:-[a-z0-9]+)*$/;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const filled = value => typeof value === "string" && value.trim().length > 0;
const json = value => JSON.stringify(value, null, 2) + "\n";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function read(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

function unique(set, value, context) {
  check(!set.has(value), `${context}: duplicate ${value}`);
  set.add(value);
}

function labels(item, context) {
  check(filled(item?.nameZh) && filled(item.nameEn), `${context}: missing bilingual labels`);
}

function validateConfig(config) {
  check(config?.taxonomy_id === version && config.taxonomy_version === version &&
    config.repository === "https://github.com/octos-org/octos-learn", "Invalid taxonomy identity");
  const { subjects, enabled_subjects: enabled } = config;
  check(record(config.stages) && Object.keys(config.stages).length === stages.length, "Invalid stages");
  const coveredGrades = new Set();
  for (const [ring, key] of stages.entries()) {
    const stage = config.stages[key];
    check(stage?.ring === ring && filled(stage.zh) && filled(stage.en) &&
      filled(stage.ringNameZh) && filled(stage.ringNameEn) && Array.isArray(stage.grades), `Invalid stage: ${key}`);
    for (const grade of stage.grades) {
      check(Number.isInteger(grade) && grade >= 1 && grade <= 12 &&
        ring === (grade <= 6 ? 0 : grade <= 9 ? 1 : 2), `Invalid grade in ${key}: ${grade}`);
      unique(coveredGrades, grade, key);
    }
  }
  check(coveredGrades.size === 12, "Stages must cover grades 1–12");
  check(record(subjects) && Object.keys(subjects).length === Object.keys(codes).length, "Invalid subjects");
  for (const [key, code] of Object.entries(codes)) {
    const subject = subjects[key];
    labels(subject, key);
    const { grades, domains } = subject;
    check(subject.code === code && Array.isArray(grades) && grades.length > 0 &&
      grades.every(g => coveredGrades.has(g)) && new Set(grades).size === grades.length, `Invalid subject: ${key}`);
    check(Array.isArray(domains) && domains.length > 0 && (key !== math || domains.length === 6),
      `Invalid domains: ${key}`);
    const keys = new Set();
    for (const domain of domains) {
      labels(domain, key);
      check(filled(domain.key) && /^[A-Z][A-Za-z0-9]*$/.test(domain.key), `Invalid domain key in ${key}`);
      unique(keys, domain.key, key);
    }
  }
  check(Array.isArray(enabled) && enabled.length > 0 && new Set(enabled).size === enabled.length &&
    enabled.every(key => filled(key) && Object.hasOwn(subjects, key)), "Invalid enabled_subjects");
}

function readTopics() {
  const dir = join(source, "subjects");
  const topics = [];
  for (const file of readdirSync(dir).filter(name => name.endsWith(".json")).sort()) {
    const input = read(join(dir, file));
    const rows = Array.isArray(input) ? input : input?.topics;
    check(Array.isArray(rows) && rows.length, `${file}: expected a nonempty topic array`);
    rows.forEach((topic, i) => {
      check(record(topic) && filled(topic.id) && topicId.test(topic.id), `${file}[${i}]: invalid id ${topic?.id}`);
      check(!("subject" in input) || input.subject === topic.subject, `${file}[${i}]: inconsistent subject`);
      topics.push(topic);
    });
  }
  check(topics.length, "No topics found");
  return topics.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function validatePrompts(topic, lang, limit) {
  const key = "starterPrompts" + lang;
  const prompts = topic[key];
  check(Array.isArray(prompts) && prompts.length === 3, `${topic.id}: expected three ${key}`);
  prompts.forEach((value, i) => {
    const prompt = filled(value) ? value.trim() : "";
    const size = [...prompt].length;
    const generic = lang === "Zh" && (/^[^，。？]{1,12}是什么？$/.test(prompt) || /^(这个|上面|刚才)/.test(prompt));
    check(size >= 10 && size <= limit && !generic, `${topic.id}: invalid ${key}[${i}]`);
  });
}

function validateTopics(config, topics, requireAll) {
  const byId = new Map(), names = new Set(), english = new Set(), linked = new Map();
  // Published IDs also key worksheets and historical events. Only these
  // reviewed moves may differ from the grade in the original primary ID.
  const moves = new Map(Object.entries(read(join(source, "primary-grade-changes.json"))));
  const syllabus = read(join(root, "scripts/k12-flagship/syllabus.json"));
  const packs = new Map(syllabus.map(pack => [pack.packId, pack]));
  check(packs.size > 0 && packs.size === syllabus.length && [...packs.keys()].every(filled), "Invalid flagship syllabus");
  for (const t of topics) {
    const { id, grade, stage, subject, subskills } = t;
    check(!byId.has(id), `Topic id: duplicate ${id}`);
    byId.set(id, t);
    const [, code, level] = topicId.exec(id);
    const spec = config.subjects[subject];
    if (moves.has(id)) {
      check(subject === math && stage === "primary" && Number(level) <= 6 &&
        grade !== Number(level) && grade === moves.get(id), `${id}: invalid primary grade change`);
      moves.delete(id);
    } else check(grade === Number(level), `${id}: inconsistent grade`);
    check(filled(subject) && spec?.code === code && spec.grades.includes(grade) &&
      stages.includes(stage) && config.stages[stage].grades.includes(grade) &&
      spec.domains.some(d => d.key === t.domain), `${id}: inconsistent subject, grade, stage or domain`);
    check(["CONCEPTUAL", "PROCEDURAL", "STRATEGIC"].includes(t.type) && [1, 2].includes(t.semester) &&
      ["core", "extension"].includes(t.track), `${id}: invalid type, semester or track`);
    check(Number.isInteger(t.ageRangeStart) && Number.isInteger(t.ageRangeEnd) &&
      t.ageRangeStart < t.ageRangeEnd, `${id}: invalid age range`);
    if (subject === math && stage === "primary") {
      check(t.ageRangeStart === grade + 5 && t.ageRangeEnd === grade + 6 && filled(t.curriculumStandard),
        `${id}: invalid primary age range or missing curriculum standard`);
    }
    for (const key of ["name", "nameEn", "description", "textbookRef"]) {
      check(filled(t[key]), `${id}: missing ${key}`);
    }
    unique(names, t.name.trim(), id);
    unique(english, t.nameEn.trim().toLowerCase(), id);
    for (const [key, min] of [["keywords", 3], ["evidence", 2]]) {
      check(Array.isArray(t[key]) && t[key].length >= min && t[key].every(filled), `${id}: invalid ${key}`);
    }
    check(Array.isArray(subskills) && subskills.length >= 3 && subskills.length <= 6, `${id}: expected 3–6 subskills`);
    const skills = new Set();
    for (const skill of subskills) {
      check(filled(skill?.id) && skill.id.startsWith(id + "#") && slug.test(skill.id.slice(id.length + 1)) &&
        filled(skill.name) && filled(skill.nameEn), `${id}: invalid subskill ${skill?.id}`);
      unique(skills, skill.id, id);
    }
    if ("coursePackId" in t) {
      const pack = packs.get(t.coursePackId);
      check(pack, `${id}: unknown coursePackId ${t.coursePackId}`);
      check(!linked.has(pack.packId), `${id}: duplicate coursePackId ${pack.packId} already linked to ${linked.get(pack.packId)}`);
      check(filled(pack.grade) && /^grade-([1-9]|1[0-2])$/.test(pack.grade) &&
        grade === Number(pack.grade.replace("grade-", "")) && stage === pack.gradeStage,
        `${id}: grade-${grade}/${stage} does not match ${pack.packId} (${pack.grade}/${pack.gradeStage})`);
      linked.set(pack.packId, id);
    }
    if (config.enabled_subjects.includes(subject)) {
      validatePrompts(t, "Zh", 80);
      validatePrompts(t, "En", 160);
    }
  }
  check(!moves.size, "Missing relocated topics: " + [...moves.keys()].join(", "));
  for (const t of topics) {
    if ("reviewTopicId" in t) {
      const main = byId.get(t.reviewTopicId);
      check(!t.coursePackId && main?.coursePackId && t.subject === main.subject &&
        main.grade * 2 + main.semester <= t.grade * 2 + t.semester, `${t.id}: invalid course review link`);
    }
    for (const skill of t.subskills) {
      if ("track" in skill) check(["core", "extension"].includes(skill.track), `${skill.id}: invalid track`);
      if ("focusTopicId" in skill) {
        const focus = byId.get(skill.focusTopicId);
        check(focus && focus !== t && focus.subject === t.subject && focus.stage === t.stage,
          `${skill.id}: invalid teaching topic`);
      }
    }
  }
  const missing = [...packs.keys()].filter(pack => !linked.has(pack));
  if (missing.length) {
    const message = "Unlinked flagship packs: " + missing.join(", ");
    check(!requireAll, message);
    const grades = new Set(topics.filter(t => t.subject === math).map(t => t.grade));
    if (config.subjects[math].grades.every(g => grades.has(g))) console.warn(message);
  }
  return { byId, packCount: linked.size };
}

// Kahn's algorithm includes soft links. On failure, every remaining node has
// a remaining parent. Follow parents until a repeat and cut off the tail.
function dependenciesFor(topics, byId) {
  const edges = [];
  const parents = new Map(topics.map(t => [t.id, new Set()]));
  const children = new Map(topics.map(t => [t.id, []]));
  for (const { id, grade, semester, prerequisites } of topics) {
    check(Array.isArray(prerequisites), `${id}: missing prerequisites`);
    for (const p of prerequisites) {
      const prereq = byId.get(p?.id);
      check(prereq && p.id !== id, `${id}: invalid prerequisite ${p?.id}`);
      check(prereq.grade * 2 + prereq.semester <= grade * 2 + semester,
        `Reversed prerequisite: ${p.id} (semester ${prereq.semester}) -> ${id} (semester ${semester})`);
      check(["hard", "soft"].includes(p.strength) && filled(p.reason), `${id}: invalid edge from ${p.id}`);
      unique(parents.get(id), p.id, id);
      children.get(p.id).push(id);
      edges.push({ topicId: id, prerequisiteId: p.id, strength: p.strength, reason: p.reason });
    }
  }
  const ready = [...byId.keys()].filter(id => !parents.get(id).size);
  for (const id of ready) {
    parents.delete(id);
    for (const child of children.get(id)) {
      const pending = parents.get(child);
      pending.delete(id);
      if (!pending.size) ready.push(child);
    }
  }
  if (parents.size) {
    const path = [], seen = new Map();
    let id = parents.keys().next().value;
    while (!seen.has(id)) {
      seen.set(id, path.length);
      path.push(id);
      id = parents.get(id).values().next().value;
    }
    throw new Error("Prerequisite cycle: " + [...path.slice(seen.get(id)), id].reverse().join(" -> "));
  }
  return edges;
}

function clustersFor(config, topics) {
  const clusters = [];
  for (const [subject, spec] of Object.entries(config.subjects)) {
    for (const domain of spec.domains) {
      for (const stage of stages) {
        const group = topics.filter(t => t.subject === subject && t.domain === domain.key && t.stage === stage)
          .sort((a, b) => a.grade - b.grade || a.semester - b.semester);
        if (!group.length) continue;
        const examples = [...new Set([group[0], group[Math.floor(group.length / 2)], group.at(-1)])];
        const titles = examples.map(t => `“${t.name}”`).join("、");
        const stageName = config.stages[stage].zh;
        const subjectName = spec.nameZh.startsWith(stageName) ? spec.nameZh : stageName + spec.nameZh;
        clusters.push({
          subject, domain: domain.key, stage,
          ageRangeStart: Math.min(...group.map(t => t.ageRangeStart)),
          ageRangeEnd: Math.max(...group.map(t => t.ageRangeEnd)),
          summary: `${subjectName}的「${domain.nameZh}」涵盖${titles}${group.length > examples.length ? "等" : ""}内容。`,
        });
      }
    }
  }
  return clusters;
}

// Fill a sector with concentric rows, leaving half a slot at each boundary.
// A chord of 16 still clears 14 units after integer rounding on both axes.
function sector(count, inner, outer, start, angle) {
  for (let step = 44; step >= 16; step--) {
    const slots = [];
    const rows = Math.floor((outer - inner) / step) + 1;
    for (let row = 0; row < rows; row++) {
      const radius = (inner + outer + (2 * row - rows + 1) * step) / 2;
      const n = Math.floor(angle / (2 * Math.asin(step / (2 * radius))));
      for (let i = 0; i < n; i++) {
        const a = start + angle * (i + 0.5) / n;
        slots.push([Math.round(radius * Math.cos(a)), Math.round(radius * Math.sin(a))]);
      }
    }
    if (slots.length >= count) {
      return Array.from({ length: count }, (_, i) => slots[Math.floor((i + 0.5) * slots.length / count)]);
    }
  }
  throw new Error(`Cannot fit ${count} stars in sector`);
}

function atlasFor(config, topics, dependencies, catalogHash) {
  const rings = [230, 470, 640];
  const domains = config.subjects[math].domains.map(d => d.key);
  const angle = 2 * Math.PI / domains.length;
  const stars = [];
  for (const stage of stages) {
    const ring = config.stages[stage].ring;
    for (const [d, domain] of domains.entries()) {
      const group = topics.filter(t => t.subject === math && t.stage === stage && t.domain === domain)
        .sort((a, b) => a.grade - b.grade || a.semester - b.semester);
      if (!group.length) continue;
      const points = sector(group.length, [76, 304, 510][ring], rings[ring] - 2, d * angle - Math.PI / 2, angle);
      group.forEach((t, i) => stars.push([t.id, d, ring, ...points[i]]));
    }
  }
  for (const [i, [id, , , x, y]] of stars.entries()) {
    for (let j = 0; j < i; j++) {
      const [other, , , u, v] = stars[j];
      check(Math.hypot(x - u, y - v) >= 14, `Atlas overlap: ${id} and ${other}`);
    }
  }
  const index = new Map(stars.map(([id], i) => [id, i]));
  const edges = dependencies.filter(e => e.strength === "hard" && index.has(e.topicId) && index.has(e.prerequisiteId))
    .map(e => [index.get(e.prerequisiteId), index.get(e.topicId)]);
  return { catalog_sha256: catalogHash, subject: math, rings, domains, topics: stars, edges };
}

function compile(requireAll) {
  const config = read(join(source, "config.json"));
  validateConfig(config);
  const topics = readTopics();
  const { byId, packCount } = validateTopics(config, topics, requireAll);
  const dependencies = dependenciesFor(topics, byId);
  const clusters = clustersFor(config, topics);
  const legacyFile = join(source, "legacy-marble-map.json");
  const legacy = existsSync(legacyFile) ? read(legacyFile) : {};
  check(record(legacy), "Expected a legacy ID to topic ID map");
  check(!requireAll || Object.keys(legacy).length > 0, "--require-all-packs requires a nonempty legacy-marble-map.json");
  for (const [old, target] of Object.entries(legacy)) {
    check(/^mt_[A-Za-z0-9_-]+$/.test(old) && byId.get(target)?.subject === math,
      `Invalid legacy mapping: ${old} -> ${target}`);
  }

  const enabled = topics.filter(t => config.enabled_subjects.includes(t.subject));
  const catalog = topics.map(topic => {
    const entry = { ...topic };
    delete entry.prerequisites;
    delete entry.starterPromptsZh;
    delete entry.starterPromptsEn;
    delete entry.coursePackId; // Learn-only links must not change Coach's catalog hash.
    delete entry.reviewTopicId;
    return entry;
  });
  const files = {
    "catalog.json": json({ topics: catalog }),
    "dependencies.json": json({ dependencies }),
    "clusters.json": json({ clusters }),
    "legacy-marble-map.json": json(legacy),
  };
  const counts = keys => Object.fromEntries(keys.map(key => [key, topics.filter(t => t.subject === key).length]));
  const metadata = {
    taxonomy_id: config.taxonomy_id, taxonomy_version: config.taxonomy_version,
    repository: config.repository, commit: version, enabled_subjects: config.enabled_subjects,
    catalog_sha256: hash(files["catalog.json"]),
    dependency_catalog_sha256: hash(files["dependencies.json"]),
    cluster_catalog_sha256: hash(files["clusters.json"]),
    legacy_map_sha256: hash(files["legacy-marble-map.json"]),
    topic_count: topics.length, enabled_topic_count: enabled.length,
    subskill_count: topics.reduce((total, t) => total + t.subskills.length, 0),
    dependency_count: dependencies.length, cluster_count: clusters.length,
    subjects: counts(Object.keys(config.subjects)), enabled_subjects_counts: counts(config.enabled_subjects),
    projection: "All subjects with bilingual topic details and subskills. Separate prerequisites, stage-domain summaries and legacy ID mappings. Learner names and prompts for enabled subjects only.",
    license: "Octos Learn Native Curriculum Taxonomy (cn-k12-v1)",
  };
  files["NOTICE.txt"] = [
    "Octos Learn Native China K-12 Taxonomy", metadata.license, metadata.repository, "",
    "Original curriculum topics, learning evidence, subskills and prerequisite relationships by Octos Learn.",
    "Textbook references identify curriculum units. Legacy identifiers support migration only.", "",
  ].join("\n");

  const atlas = atlasFor(config, topics, dependencies, metadata.catalog_sha256);
  const maps = { "star-atlas/atlas.json": JSON.stringify(atlas) + "\n" };
  metadata.atlas_sha256 = hash(maps["star-atlas/atlas.json"]);
  for (const [lang, suffix] of [["zh", "Zh"], ["en", "En"]]) {
    for (const [kind, key] of [["names", lang === "zh" ? "name" : "nameEn"], ["prompts", "starterPrompts" + suffix]]) {
      const name = `topic-${kind}-${lang}.json`;
      maps[name] = json({
        catalog_commit: version, [kind]: Object.fromEntries(enabled.map(t => [t.id, t[key]])),
      });
      metadata[`topic_${kind}_${lang}_sha256`] = hash(maps[name]);
    }
  }
  files["metadata.json"] = json(metadata);
  // Learn-only lookup tables stay outside the shared Coach metadata.
  maps["topic-course-packs.json"] = json({
    catalog_commit: version,
    packs: Object.fromEntries(enabled.filter(t => t.coursePackId).map(t => [t.id, t.coursePackId])),
    reviews: Object.fromEntries(enabled.filter(t => t.reviewTopicId).map(t => [t.id, t.reviewTopicId])),
  });
  const keywords = Object.fromEntries(enabled.map(t => [t.id, t.keywords.filter(k => /\p{Script=Han}/u.test(k)).join(" ")]));
  maps["topic-keywords-zh.json"] = JSON.stringify(keywords) + "\n";
  return { files, maps, metadata, packCount };
}

function writeFiles(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

function main() {
  const { values: args } = parseArgs({ options: {
    check: { type: "boolean" }, write: { type: "boolean" },
    "require-all-packs": { type: "boolean" }, "sync-coach": { type: "string" },
  } });
  const sync = args["sync-coach"];
  check(Boolean(args.check) !== Boolean(args.write) && (sync === undefined || (args.write && filled(sync))),
    "Usage: build-cn-taxonomy.mjs (--check | --write [--sync-coach <dir>]) [--require-all-packs]");
  const { files, maps, metadata, packCount } = compile(args["require-all-packs"]);
  if (args.write) {
    writeFiles(join(root, "services/learning-history/taxonomy"), files);
    writeFiles(join(root, "src/learning/map"), maps);
    if (sync) {
      const names = ["catalog.json", "metadata.json", "NOTICE.txt"];
      writeFiles(sync, Object.fromEntries(names.map(name => [name, files[name]])));
    }
  }
  console.log(`${args.write ? "Wrote" : "Checked"} ${version}: ${metadata.topic_count} topics, ` +
    `${metadata.subskill_count} subskills, ${metadata.dependency_count} edges, ${packCount} flagship packs`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
