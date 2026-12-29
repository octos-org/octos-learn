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
  expect(catalog.topics.some(topic => "coursePackId" in topic)).toBe(false);
});

it("covers every Grade 3 math topic with its corresponding pack", () => {
  const grade3 = catalog.topics.filter(topic => topic.subject === "Mathematics" && topic.grade === 3);
  expect(grade3).toHaveLength(22);
  for (const { id } of grade3) {
    expect(courses.packs).toHaveProperty(id, id.replace("cn:math:g3:", "g3-"));
  }
});
