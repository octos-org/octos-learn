import type { LearningMapTaught, LearningMapTopic, MapState } from "../../history/history-api";
import atlasJson from "./atlas.json";
import legacyAliases from "./legacy-topic-aliases.json";
import galaxy from "./galaxy.json";

/** One star per catalog topic. The catalog decides which stars exist; scripts/taxonomy/build-galaxy.mjs decides where they shine. */
export interface AtlasStar { id: string; domain: number; ring: number; x: number; y: number }
export interface Atlas {
  rings: number[];
  domains: string[];
  stars: AtlasStar[];
  edges: [number, number][];
  prerequisites: number[][];
  leadsTo: number[][];
  byId: Map<string, number>;
  domainCenters: { x: number; y: number; size: number }[];
  /** The celestial chart this atlas is drawn on: where each domain's name stands beside each ring. A chart built from bare topics has none. */
  disc?: { arms: number[][]; sectors?: number[][][] };
  curriculum?: {
    id: "cn" | "marble";
    nodes: CurriculumNode[];
    links: Map<string, { strength: "hard" | "soft"; reason: string }>;
  };
}

export interface CurriculumNode {
  name: string; stage: string; field: string; task: string; order: number;
  standard?: string; basis?: string; book?: string; locator?: string; source?: string; unit?: string;
}

export function curriculumDraft(id: "cn" | "marble", node: CurriculumNode): string {
  return id === "cn"
    ? `老师，请给我讲讲「${node.name}」，带我一步步完成这个任务：${node.task}。`
    : `Please teach me about ${node.name}. Walk me through this task step by step: ${node.task}.`;
}

export function readCurriculum(raw: string): Atlas {
  const data = JSON.parse(raw) as {
    id: "cn" | "marble"; nodes: CurriculumNode[]; topics: AtlasSource["topics"]; domains: string[];
    disc: Atlas["disc"]; rings: number[]; edges: [number, number, "hard" | "soft", string][];
  };
  const atlas = chart({ ...data, edges: data.edges.map(([a,b]) => [a,b]) });
  atlas.disc = data.disc;
  atlas.curriculum = { id: data.id, nodes: data.nodes,
    links: new Map(data.edges.map(([a,b,strength,reason]) => [a + "/" + b, { strength, reason }])) };
  return atlas;
}

/** Traverse incoming edges only. Shared foundations count once, even in a diamond. */
export function traceRoots(atlas: Atlas, selected: number) {
  const ancestors = new Set<number>(), roots = new Set<number>();
  const pending = [selected];
  while (pending.length) {
    const i = pending.pop()!;
    if (!atlas.prerequisites[i].length) roots.add(i);
    for (const parent of atlas.prerequisites[i]) {
      if (parent === selected || ancestors.has(parent)) continue;
      ancestors.add(parent);
      pending.push(parent);
    }
  }
  const next = new Set(atlas.leadsTo[selected]);
  return { selected, ancestors, roots, next, active: new Set([selected, ...ancestors, ...next]) };
}

// Follow each direction independently. Siblings with a common prerequisite are not successors.
export function studyPath(atlas: Atlas, i: number) {
  const before = new Set(atlas.prerequisites[i]), after = new Set(atlas.leadsTo[i]);
  const direct = new Set([i, ...before, ...after]);
  const earlier = new Set([...before].flatMap(n => atlas.prerequisites[n]));
  const later = new Set([...after].flatMap(n => atlas.leadsTo[n]));
  return { before, after, direct, earlier, later };
}

type AtlasSource = { rings: number[]; domains: string[]; topics: (string | number)[][]; edges: number[][] };

function chart(source: AtlasSource): Atlas {
  const stars = source.topics.map(([id, domain, ring, x, y]) => ({ id: String(id), domain: Number(domain), ring: Number(ring), x: Number(x), y: Number(y) }));
  const edges = source.edges.map(([a, b]) => [a, b] as [number, number]);
  const prerequisites = stars.map(() => [] as number[]), leadsTo = stars.map(() => [] as number[]);
  for (const [a, b] of edges) { prerequisites[b].push(a); leadsTo[a].push(b); }
  const domainCenters = source.domains.map((_, d) => {
    const members = stars.filter(star => star.domain === d);
    return { x: members.reduce((sum, s) => sum + s.x, 0) / members.length, y: members.reduce((sum, s) => sum + s.y, 0) / members.length, size: members.length };
  });
  return { rings: source.rings, domains: source.domains, stars, edges, prerequisites, leadsTo, byId: new Map(stars.map((s, i) => [s.id, i])), domainCenters };
}

/** The mathematics chart, seen face on, or a bare chart of the given topics. */
export function buildAtlas(source?: AtlasSource): Atlas {
  if (source) return chart(source);
  const topics = atlasJson.topics.map(([id, domain, ring], i) => [id, domain, ring, ...galaxy.positions[i]]);
  return { ...chart({ ...atlasJson, rings: galaxy.rings, topics }), disc: { arms: galaxy.arms } };
}

/** A point on the chart, in map units. */
export const onDisc = (radius: number, angle: number): [number, number] => [Math.cos(angle) * radius, Math.sin(angle) * radius];

export const STAR_LEVEL: Record<MapState, 1 | 2 | 3> = { explored: 1, practising: 2, "did-it": 3 };

const aliases = new Map(Object.entries(legacyAliases));

/** Only the China chart translates history IDs. Marble IDs are already canonical. */
export function starIndex(atlas: Atlas, id: string) {
  return atlas.byId.get(atlas.curriculum?.id === "cn" ? aliases.get(id) ?? id : id);
}

/** The learner's stars on this atlas, and the ones they taught. Topics
 * outside it (other subjects) are returned separately so the page can still list them. */
export function placeTopics(atlas: Atlas, topics: LearningMapTopic[], taughtTopics: LearningMapTaught[] = []) {
  const lit = new Map<number, LearningMapTopic>();
  const records = new Map<number, LearningMapTopic[]>();
  const elsewhere: LearningMapTopic[] = [];
  for (const topic of topics) {
    const index = starIndex(atlas, topic.topic_id);
    if (index === undefined) {
      elsewhere.push(topic);
      continue;
    }
    // Multiple lessons may share a star. Keep each record addressable and
    // never dim a completed star when another lesson has just been started.
    records.set(index, [...records.get(index) ?? [], topic]);
    const previous = lit.get(index);
    if (!previous || STAR_LEVEL[topic.state] > STAR_LEVEL[previous.state]
      || (topic.state === previous.state && frameLevel(topic) > frameLevel(previous))) lit.set(index, topic);
  }
  const taught = new Map<number, LearningMapTaught>();
  for (const topic of taughtTopics) {
    const index = starIndex(atlas, topic.topic_id);
    if (index === undefined) continue;
    const previous = taught.get(index);
    taught.set(index, previous ? { ...topic, lessons: previous.lessons + topic.lessons } : topic);
  }
  // The mist thins only next to a star the learner has been to or taught.
  const near = new Set<number>();
  for (const index of new Set([...lit.keys(), ...taught.keys()])) {
    for (const other of [...atlas.prerequisites[index], ...atlas.leadsTo[index]]) if (!lit.has(other) && !taught.has(other)) near.add(other);
  }
  return { lit, taught, near, elsewhere, records };
}

/** A star's frame grows with the number of different days it was practised:
 * one ring from two days, a turning ring from three, a full frame from five. */
export function frameLevel(topic: LearningMapTopic | undefined): 0 | 1 | 2 | 3 {
  if (!topic || topic.state !== "did-it") return 0;
  const days = topic.evidence.days.length;
  return days >= 5 ? 3 : days >= 3 ? 2 : days >= 2 ? 1 : 0;
}

export interface View { x: number; y: number; k: number }

/** The view that shows a whole circle around the centre of the chart, as large as a w×h box allows. */
export const fitCircle = (radius: number, w: number, h: number): View => ({ x: 0, y: 0, k: Math.max(0.12, Math.min(w, h) / (radius * 2)) });
/** The view that frames the given stars (all of them when empty) in a w×h box. */
export function fitView(atlas: Atlas, indices: number[], w: number, h: number, pad = 140): View {
  const stars = indices.length ? indices.map(i => atlas.stars[i]) : atlas.stars;
  const xs = stars.map(s => s.x), ys = stars.map(s => s.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // A narrow phone needs a scale below 0.3 to show both outer edges.
  const k = Math.max(0.12, Math.min(2.4, Math.min(w / (maxX - minX + pad * 2), h / (maxY - minY + pad * 2))));
  return { x: -(minX + maxX) / 2, y: -(minY + maxY) / 2, k };
}
