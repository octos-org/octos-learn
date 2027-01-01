import { expect, it } from "vitest";

import atlas from "./star-atlas/atlas.json";
import names from "./topic-names-zh.json";
import courses from "./topic-course-packs.json";
import syllabus from "../../../scripts/k12-flagship/syllabus.json";
import catalog from "../../../services/learning-history/taxonomy/catalog.json";
import metadata from "../../../services/learning-history/taxonomy/metadata.json";

it("names every topic on the atlas, each name its own", () => {
  const map = names.names as Record<string, string>;
  for (const [id] of atlas.topics as unknown as [string][]) expect(map[id]?.trim()).toBeTruthy();
  expect(new Set(Object.values(map)).size).toBe(Object.keys(map).length);
});

it("links exactly the flagship courses in the enabled curriculum", () => {
  const enabled = new Set(catalog.topics.filter(topic => metadata.enabled_subjects.includes(topic.subject))
    .map(topic => topic.id));
  expect(courses.catalog_commit).toBe(metadata.commit);
  for (const id of Object.keys(courses.packs)) expect(enabled.has(id), id).toBe(true);
  const packIds = Object.values(courses.packs);
  expect(new Set(packIds).size).toBe(packIds.length);
  expect(packIds.sort()).toEqual(syllabus.map(course => course.packId).sort());
  expect(catalog.topics.some(topic => "coursePackId" in topic || "reviewTopicId" in topic)).toBe(false);
});

it("matches primary entries to actual course grades while retaining historical IDs", () => {
  const topics = new Map(catalog.topics.map(topic => [topic.id, topic]));
  const packs = new Map(syllabus.map(course => [course.packId, course]));
  const counts = [0, 0, 0, 0, 0, 0];
  for (const [id, packId] of Object.entries(courses.packs)) {
    const topic = topics.get(id)!;
    const course = packs.get(packId)!;
    expect(course.grade, id).toBe(`grade-${topic.grade}`);
    expect(course.gradeStage, id).toBe(topic.stage);
    if (topic.stage === "primary") counts[topic.grade - 1]++;
  }
  expect(counts).toEqual([0, 3, 17, 21, 7, 2]);
  expect(courses.packs).toHaveProperty("cn:math:g3:seconds", "g3-seconds");
  expect(courses.packs).toHaveProperty("cn:math:g5:polygon", "g5-area-dissection");
  expect(courses.reviews).toEqual({
    "cn:math:g5:area-dissection": "cn:math:g5:polygon",
    "cn:math:g5:loop-trees": "cn:math:g3:tree-planting",
  });
  for (const [id, primary] of Object.entries(courses.reviews)) {
    expect(courses.packs).not.toHaveProperty(id);
    expect(courses.packs).toHaveProperty(primary);
  }
});
