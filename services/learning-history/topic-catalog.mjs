import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { suggestionParts } from "./topic-ids.mjs";

export const TOPIC_RULES_VERSION = "separate-question-beat-and-task-units-v3";
export const TOPIC_TAXONOMY = Object.freeze(JSON.parse(readFileSync(new URL("./taxonomy/metadata.json", import.meta.url), "utf8")));
// Both previous v1 catalogs used the same topic IDs (before and after
// separating course packs). Curriculum revisions keep those IDs stable.
// Always pin fresh analysis inputs and integrity checks to the current catalog.
export const CN_K12_CATALOG_HASHES = Object.freeze([
  TOPIC_TAXONOMY.catalog_sha256,
  "8eb349d45c8ce901f53027cb04a407c09bd0f4dfb718964412477be660f095a6",
  "1ff60d445425bf60ab0e5b4cafaef499b596bf1ca010168c25034ff864a4cd5e",
]);
export const CN_K12_HASH_PARAMS = CN_K12_CATALOG_HASHES.map(() => "?").join(",");
export const LEGACY_MARBLE_CATALOG_SHA256 = "2c4803c89d0601978503e14b05bc51e278f3b846cf85efe91f69f3a875c1f270";
export { TOPIC_ID_SOURCE, isValidTopicId, isValidSuggestionId } from "./topic-ids.mjs";

export function resolveSuggestionId(id) {
  const match = suggestionParts(id);
  if (!match) return id;
  const [, type, source, target] = match, { resolveId } = topicCatalog();
  return [type, resolveId(source), resolveId(target)].join(":");
}

let catalog, structure;
function load(file, fingerprint) {
  const bytes = readFileSync(new URL("./taxonomy/" + file, import.meta.url));
  if (createHash("sha256").update(bytes).digest("hex") !== fingerprint) throw new Error("Taxonomy " + file + " fingerprint mismatch");
  return JSON.parse(bytes);
}

// Keep search ranking in sync with learning-coach/src/topic-analysis.ts.
/** Index lowercased Latin words, whole Han runs and their overlapping bigrams. */
function words(text) {
  const tokens = new Set(text.match(/[a-z0-9]+/g) ?? []);
  for (const run of text.match(/\p{Script=Han}+/gu) ?? []) {
    tokens.add(run);
    const chars = [...run];
    for (let i = 1; i < chars.length; i++) tokens.add(chars[i - 1] + chars[i]);
  }
  return tokens;
}

function indexField(value) {
  const text = value.toLowerCase();
  return { text, tokens: words(text) };
}

function indexTopic(topic) {
  // Keep historical IDs in the full catalog. Search and analysis use only
  // the skills taught here, excluding references to another teaching unit.
  if (topic.subskills?.some(skill => skill.focusTopicId)) {
    topic = Object.freeze({ ...topic, subskills: Object.freeze(topic.subskills.filter(skill => !skill.focusTopicId)) });
  }
  const names = [topic.name, topic.nameEn ?? ""].map((name) => name.toLowerCase());
  const keywords = (topic.keywords ?? []).map((keyword) => keyword.toLowerCase());
  return {
    topic, names, keywords, nameTokens: words(names.join(" ")),
    title: indexField([...names, ...keywords, topic.domain, topic.subject].join(" ")),
    subskills: indexField((topic.subskills ?? []).map((s) => `${s.name} ${s.nameEn ?? ""}`).join(" ")),
    body: indexField([topic.description, ...topic.evidence].join(" ")),
  };
}

function scoreTopic(row, query, terms, minMatches) {
  const { names, keywords, nameTokens, title, subskills, body } = row;
  let score = names.some((name) => name.includes(query)) ? 20 : 0;
  if (names.some((name) => name.startsWith(query))) score += 6;
  if (keywords.includes(query)) score += 12;
  else if (!score && keywords.some((keyword) => keyword.includes(query))) score += 8;
  // For single-word searches, favor whole words and regular plurals
  // ("ratio", "ratios") over partial matches ("rational").
  if (/^[a-z]+$/.test(query) && (title.tokens.has(query) || title.tokens.has(`${query}s`))) score += 8;

  let matches = 0;
  for (const term of terms) {
    // Prefer explicit curriculum keywords in the name. Avoid counting an
    // exact title token twice just because it recurs in a subskill.
    const exactTitle = title.tokens.has(term);
    const keyword = keywords.includes(term);
    let points = exactTitle ? 6 : title.text.includes(term) ? 3 : 0;
    if (keyword && nameTokens.has(term)) points += 6;
    if (!exactTitle && (subskills.tokens.has(term) || subskills.text.includes(term))) points += 4;
    if (body.tokens.has(term) || body.text.includes(term)) {
      points++;
      if (keyword) matches++;
    }
    if (points) matches++;
    score += points;
  }
  return matches >= minMatches ? score : 0;
}

export function topicCatalog() {
  if (catalog) return catalog;
  const { topics } = load("catalog.json", TOPIC_TAXONOMY.catalog_sha256);
  const legacyMap = new Map(Object.entries(load("legacy-marble-map.json", TOPIC_TAXONOMY.legacy_map_sha256)));
  if (!Array.isArray(topics) || topics.length !== TOPIC_TAXONOMY.topic_count || new Set(topics.map(t => t.id)).size !== topics.length) throw new Error("Invalid taxonomy catalog");
  const byId = new Map(topics.map(topic => [topic.id, Object.freeze({ ...topic,
    keywords: Object.freeze(topic.keywords), evidence: Object.freeze(topic.evidence),
    subskills: Object.freeze(topic.subskills.map(Object.freeze)),
  })]));
  const aliases = new Map();
  for (const [oldId, id] of legacyMap) {
    if (!byId.has(id)) throw new Error("Invalid legacy topic mapping");
    if (!aliases.has(id)) aliases.set(id, []);
    aliases.get(id).push(oldId);
  }
  const resolveId = id => byId.has(id) ? id : legacyMap.get(id) ?? id;
  const { enabled_subjects, enabled_topic_count, taxonomy_id, taxonomy_version, repository, commit, catalog_sha256 } = TOPIC_TAXONOMY;
  const subjects = new Set(topics.map(topic => topic.subject));
  if (!Array.isArray(enabled_subjects) || !enabled_subjects.length
    || enabled_subjects.some(subject => typeof subject !== "string" || !subject.trim() || !subjects.has(subject))) {
    throw new Error("Invalid enabled subjects in taxonomy catalog");
  }
  const enabledSubjects = new Set(enabled_subjects);
  const isSubjectEnabled = subject => enabledSubjects.has(subject);
  const hasEnabled = id => byId.has(id) && isSubjectEnabled(byId.get(id).subject);
  const all = [...byId.values()];
  const enabled = all.filter(topic => isSubjectEnabled(topic.subject));
  if (enabled_topic_count !== undefined && enabled_topic_count !== enabled.length) throw new Error("Invalid enabled topic count in taxonomy catalog");
  const counts = Object.freeze(Object.fromEntries([...enabledSubjects].map(subject => [subject, enabled.filter(t => t.subject === subject).length])));
  let indexed, enabledIndex;
  catalog = {
    metadata: TOPIC_TAXONOMY,
    learnerMetadata: Object.freeze({ taxonomy_id, taxonomy_version, repository, commit, catalog_sha256,
      enabled_subjects: Object.freeze([...enabledSubjects]), subjects: counts, enabled_subjects_counts: counts,
      topic_count: enabled.length, enabled_topic_count: enabled.length }),
    get enabledSubjects() { return new Set(enabledSubjects); },
    resolveId, isSubjectEnabled, hasEnabled,
    isEnabled: id => hasEnabled(resolveId(id)),
    has: id => byId.has(id),
    idsFor(id) {
      const canonical = resolveId(id);
      return [canonical, ...(aliases.get(canonical) ?? [])];
    },
    list: ({ includeDisabled = true } = {}) => includeDisabled ? [...all] : [...enabled],
    read: (ids, { resolveLegacy = false } = {}) => (resolveLegacy ? [...new Set(ids.map(resolveId))] : ids).map(id => byId.get(id)).filter(Boolean),
    search(query, limit = 8, { includeDisabled = false } = {}) {
      if (typeof query !== "string" || query.length > 256 || !Number.isInteger(limit) || limit < 1 || limit > 12) throw new Error("Invalid topic search");
      const phrase = query.slice(0, 256).toLowerCase().replace(/[\p{P}\s]+/gu, " ").trim();
      const terms = words(phrase);
      for (const word of ["a", "an", "the", "of"]) terms.delete(word);
      if (!terms.size) return [];
      // A lone bigram like 定律 in 欧姆定律 is weak evidence for a longer
      // phrase unless it is a standalone keyword confirmed by the body.
      const minMatches = /^\p{Script=Han}{4,}$/u.test(phrase) ? 2 : 1;
      indexed ??= all.map(indexTopic);
      enabledIndex ??= indexed.filter(({ topic }) => isSubjectEnabled(topic.subject));
      return (includeDisabled ? indexed : enabledIndex)
        .map((row) => ({ topic: row.topic, score: scoreTopic(row, phrase, terms, minMatches) }))
        .filter((row) => row.score > 0)
        .sort((a, b) => b.score - a.score || (a.topic.grade ?? Infinity) - (b.topic.grade ?? Infinity) || a.topic.id.localeCompare(b.topic.id))
        .slice(0, limit).map((row) => row.topic);
    },
  };
  return catalog;
}

/** Prerequisite edges and domain clusters of the same pinned version. They
 * describe the curriculum, never a learner: a missing prerequisite record does
 * not mean the learner lacks it. */
export function topicStructure() {
  if (structure) return structure;
  const { dependencies } = load("dependencies.json", TOPIC_TAXONOMY.dependency_catalog_sha256);
  const { clusters } = load("clusters.json", TOPIC_TAXONOMY.cluster_catalog_sha256);
  const catalog = topicCatalog();
  if (dependencies.length !== TOPIC_TAXONOMY.dependency_count || clusters.length !== TOPIC_TAXONOMY.cluster_count
    || dependencies.some(edge => !catalog.has(edge.topicId) || !catalog.has(edge.prerequisiteId))) throw new Error("Invalid taxonomy structure");
  structure = Object.freeze({
    prerequisitesOf: id => dependencies.filter(edge => edge.topicId === id),
    dependentsOf: id => dependencies.filter(edge => edge.prerequisiteId === id),
    clustersOf: (subject, domain) => clusters.filter(cluster => cluster.subject === subject && cluster.domain === domain),
  });
  return structure;
}

