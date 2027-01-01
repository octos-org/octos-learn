import gradeChanges from "../../../../data/cn-k12-taxonomy/primary-grade-changes.json";
import topicCourses from "../topic-course-packs.json";
import { topicLabel } from "../taxonomy-labels";
import cnCourses from "./cn-math-course-packs.json";
import type { Atlas } from "./atlas-model";

const byStar: Readonly<Record<string, readonly string[]>> = cnCourses;
const topicByPack = new Map(Object.entries(topicCourses.packs).map(([id, pack]) => [pack, id]));

export function flagshipPacks(starId: string): readonly string[] {
  return byStar[starId] ?? [];
}

export function flagshipTitle(pack: string, locale: "zh-CN" | "en-US") {
  return topicLabel(topicByPack.get(pack) ?? "", pack, locale);
}

export type StarCourse = { kind: "direct" | "review"; packId: string };

// The curriculum keeps historical topic IDs when a lesson moves to another year.
const moved: Readonly<Record<string, number>> = gradeChanges;
export const topicGrade = (id: string) => moved[id] ?? Number(/^cn:math:g(\d+):/u.exec(id)?.[1]);

/** A review points at the original lesson. It never copies progress between stars. */
export function courseStars(atlas: Atlas) {
  const marks = new Map<number, StarCourse>();
  if (atlas.curriculum) {
    // The canvas needs just one flare per star. Its card lists every lesson.
    if (atlas.curriculum.id === "cn") atlas.stars.forEach(({ id }, index) => {
      const [packId] = flagshipPacks(id);
      if (packId) marks.set(index, { kind: "direct", packId });
    });
    return marks;
  }
  const packs: Readonly<Record<string, string>> = topicCourses.packs;
  const reviews: Readonly<Record<string, string>> = topicCourses.reviews;
  atlas.stars.forEach(({ id }, index) => {
    const review = reviews[id];
    const packId = packs[review ?? id];
    if (packId) marks.set(index, { kind: review ? "review" : "direct", packId });
  });
  return marks;
}
