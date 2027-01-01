import { expect, it } from 'vitest';
import type { LearningMapTopic } from '../../history/history-api';
import { buildAtlas, fitView, frameLevel, traceRoots, placeTopics } from './atlas-model';
import atlasJson from './atlas.json';
import catalog from '../../../../services/learning-history/taxonomy/catalog.json';
import metadata from '../../../../services/learning-history/taxonomy/metadata.json';

const atlas = buildAtlas();
const topic = (topic_id: string, state: LearningMapTopic['state'], days = 1): LearningMapTopic => ({ topic_id, subject: 'Mathematics', domain: 'EquationsAndFunctions', name: topic_id, state,
  evidence: { played_beats: 3, runs: 1, task_attempts: 1, unassisted_successes: state === 'did-it' ? 1 : 0, assisted_successes: 0, days: Array.from({ length: days }, (_, d) => `2026-10-${10 + d}`), first_at: null, last_at: null } });

it('is laid out from the pinned catalog: every mathematics topic once, prerequisites inside the atlas', () => {
  expect(atlasJson.catalog_sha256).toBe(metadata.catalog_sha256);
  expect(atlas.stars).toHaveLength(metadata.subjects.Mathematics);
  const grades = new Map(catalog.topics.map(topic => [topic.id, topic.grade]));
  for (const star of atlas.stars) {
    const grade = grades.get(star.id)!;
    expect(grade).toBeGreaterThan(0);
    expect(star.ring).toBe(grade <= 6 ? 0 : grade <= 9 ? 1 : 2);
  }
  expect(new Set(atlas.stars.map(star => star.id)).size).toBe(atlas.stars.length);
  expect(atlas.edges.every(([a, b]) => atlas.stars[a] && atlas.stars[b] && a !== b)).toBe(true);
  expect(atlas.stars.every(star => [0, 1, 2].includes(star.ring) && Number.isFinite(star.x) && Number.isFinite(star.y))).toBe(true);
});

it('places lit topics, thins the mist only next to them, and keeps other subjects for the list', () => {
  const slope = atlas.stars.findIndex(star => star.id === 'cn:math:g8:linear-functions');
  const placed = placeTopics(atlas, [topic('cn:math:g8:linear-functions', 'did-it'), topic('sc_not_mathematics', 'explored')]);
  expect([...placed.lit.keys()]).toEqual([slope]);
  expect(placed.elsewhere.map(t => t.topic_id)).toEqual(['sc_not_mathematics']);
  expect([...placed.near].sort()).toEqual([...new Set([...atlas.prerequisites[slope], ...atlas.leadsTo[slope]])].sort());
  expect(placed.near.has(slope)).toBe(false);
});

it('grows a star frame only for a did-it star practised on different days', () => {
  expect(frameLevel(undefined)).toBe(0);
  expect(frameLevel(topic('a', 'practising', 6))).toBe(0);
  expect([1, 2, 3, 4, 5].map(days => frameLevel(topic('a', 'did-it', days)))).toEqual([0, 1, 2, 2, 3]);
});

it('frames the learner stars, or the whole sky when there are none', () => {
  const all = fitView(atlas, [], 1200, 800);
  const one = fitView(atlas, [0], 1200, 800);
  expect(one.k).toBeGreaterThan(all.k);
  expect(one.x).toBe(-atlas.stars[0].x); expect(one.y).toBe(-atlas.stars[0].y);
});

it("counts shared prerequisites once, ignores siblings and stops at direct unlocks", () => {
  const chart = buildAtlas({ domains: ["A"], rings: [100],
    topics: Array.from({length:8},(_,i) => [String(i),0,0,i,i]),
    edges: [[0,1],[1,2],[1,3],[2,4],[3,4],[4,5],[5,6],[1,7]] });
  const path = traceRoots(chart,4);
  expect(path.ancestors).toEqual(new Set([0,1,2,3]));
  expect(path.active).toEqual(new Set([0,1,2,3,4,5]));
  expect(path.roots).toEqual(new Set([0]));
  expect(traceRoots(chart,0).ancestors.size).toBe(0);
  chart.prerequisites[1].push(4);
  expect(traceRoots(chart,4).ancestors).toEqual(path.ancestors);
});
