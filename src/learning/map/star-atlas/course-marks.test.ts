import { expect, it } from "vitest";
import catalog from "../../../../services/learning-history/taxonomy/catalog.json";
import type { LearningMapTopic } from "../../history/history-api";
import { buildAtlas, fitView, placeTopics } from "./atlas-model";
import { courseStars, topicGrade } from "./course-marks";
import { courseRay, starReach, starScale, toScreen } from "./paint-atlas";

const atlas = buildAtlas();
const marks = courseStars(atlas);
const index = atlas.byId.get("cn:math:g3:tree-planting")!;
const review = atlas.byId.get("cn:math:g5:loop-trees")!;

it("uses the current year for all topics, including IDs from earlier grades", () => {
  const grades = new Map(catalog.topics.map(topic => [topic.id, topic.grade]));
  for (const { id } of atlas.stars) expect(topicGrade(id), id).toBe(grades.get(id));
  expect(topicGrade("cn:math:g3:seconds")).toBe(2);
});

it("maps 66 distinct lessons and two review links without adding new stars", () => {
  const direct = [...marks].filter(([, mark]) => mark.kind === "direct");
  expect(direct).toHaveLength(66);
  expect(new Set(direct.map(([, mark]) => mark.packId)).size).toBe(66);
  expect(direct.filter(([i]) => atlas.stars[i].ring === 0)).toHaveLength(50);
  expect([...marks.values()].filter(mark => mark.kind === "review")).toHaveLength(2);
  expect(marks.get(index)).toEqual({ kind: "direct", packId: "g3-tree-planting" });
  expect(marks.get(review)).toEqual({ kind: "review", packId: "g3-tree-planting" });
});

it("gives direct and review stars an upright flare at all scales, reserving ordinary points for other topics", () => {
  const other = atlas.stars.findIndex((_, i) => !marks.has(i));
  for (const k of [.28, .8, 1, 2.3, 5]) {
    const empty = { ...placeTopics(atlas, []), view: { x: 0, y: 0, k }, courseMarks: marks };
    const ray = courseRay(empty, index);
    expect(ray).toBeGreaterThan(4.5);
    expect(courseRay(empty, review)).toBeGreaterThan(4.5);
    expect(courseRay(empty, other)).toBe(0);
    expect(courseRay({ ...empty, findCourses: true }, index)).toBeGreaterThan(ray);
    expect(starReach(empty, index)).toBeGreaterThanOrEqual(ray);
  }
});

it("keeps lesson light inside earned frames, practice seals and teaching rings", () => {
  const topic: LearningMapTopic = {
    topic_id: atlas.stars[index].id, name: "Tree planting", subject: "Mathematics", domain: "Algebra", state: "did-it",
    evidence: { played_beats: 1, runs: 1, task_attempts: 1, assisted_successes: 0, unassisted_successes: 1,
      days: ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"], first_at: null, last_at: null },
  };
  const lesson = { topic_id: topic.topic_id, name: topic.name, lessons: 1, first_at: "2026-01-01", last_at: "2026-01-01" };
  for (const k of [0.3, 1, 2.3]) {
    const base = { view: { x: 0, y: 0, k }, courseMarks: marks, findCourses: true };
    const active = { ...base, ...placeTopics(atlas, [topic]) };
    if (k > 1.12) expect(courseRay(active, index)).toBeLessThan(10 * starScale(k));
    const practice = { ...base, ...placeTopics(atlas, [{ ...topic, state: "practising" }]) };
    expect(courseRay(practice, index)).toBeLessThan(6.6 * starScale(k));
    const taught = { ...base, ...placeTopics(atlas, [], [lesson]) };
    expect(courseRay(taught, index)).toBeLessThan(starReach(taught, index));
    expect(active.lit.has(review)).toBe(false);
  }
});

it("gives every topic its own place on a round chart, inside the ring of its stage", () => {
  expect(atlas.stars).toHaveLength(252);
  atlas.stars.forEach((star, i) => {
    for (const other of atlas.stars.slice(i + 1)) expect(Math.hypot(star.x - other.x, star.y - other.y)).toBeGreaterThan(24);
    const r = Math.hypot(star.x, star.y);
    expect(r).toBeLessThan(atlas.rings[star.ring]); expect(r).toBeGreaterThan(star.ring ? atlas.rings[star.ring - 1] : 42);
  });
  // As wide as it is high: nothing is seen from an angle.
  atlas.rings.forEach((_, ring) => {
    const stage = atlas.stars.filter(star => star.ring === ring), span = (values: number[]) => Math.max(...values) - Math.min(...values);
    expect(span(stage.map(star => star.x)) / span(stage.map(star => star.y))).toBeCloseTo(1, 1);
  });
});

it("fits the outer stars on a narrow screen", () => {
  const width = 288, height = 350;
  const view = fitView(atlas, [], width, height, 150);
  for (const star of atlas.stars) {
    const [x, y] = toScreen({ view, width, height }, star.x, star.y);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(width);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(height);
  }
});
