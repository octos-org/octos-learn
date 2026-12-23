import { describe, expect, it } from "vitest";
import { withLocale } from "@/i18n";
import { SKILLS, type LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { cleanNotes, learnerProfileHeader } from "../learner-profile/learner-profile-labels";

import { buildLearnerContext } from "./learner-background";

describe("the learner's background", () => {
  const profile: LearnerProfileFields = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", age: 8, excluded_skills: ["division", "parentheses"], challenge_style: "thinking" };
  it("starts with the learner profile, and is unchanged without one", () => {
    const memory = { long_term: "喜欢画图" }, at = new Date(0);
    const without = buildLearnerContext({ memory }, at)!;
    for (const absent of [null, undefined]) {
      expect(buildLearnerContext({ profile: absent }, at)).toBeUndefined();
      expect(buildLearnerContext({ memory, profile: absent }, at)).toBe(without);
    }
    const header = learnerProfileHeader(profile);
    expect(header).toBe("【学生档案】小学二年级下学期，中国大陆课程，8 岁。还没学：除法、带括号的算式；除非学生主动问，讲解不要用到。题目风格：思维进阶。");
    expect(buildLearnerContext({ memory, profile }, at)).toBe(without.replace("【Octos 长期记忆】", `${header}\n【Octos 长期记忆】`));
  });
  it("keeps the profile short, in the lesson's language, with the notes as examples only", () => {
    const bare = { ...profile, age: undefined };
    expect(learnerProfileHeader({ ...bare, excluded_skills: [] }).length).toBeLessThan(45);
    expect(learnerProfileHeader({ ...profile, excluded_skills: [...SKILLS] }).length).toBeLessThanOrEqual(110);
    expect(learnerProfileHeader({ ...profile, notes: "喜欢火车" })).toMatch(/兴趣（只用来举例）：喜欢火车$/u);
    const english = withLocale("en-US", () => learnerProfileHeader({ ...profile, region_curriculum: "us_ccss" }));
    expect(english).toContain("Grade 2, Second half of the year");
    expect(english).not.toMatch(/\p{Script=Han}/u);
  });
  it("keeps notes to one line and 120 characters, never half of one", () => {
    expect(cleanNotes("  a\n\tb  ")).toBe("a b");
    expect(cleanNotes(" \n ")).toBeUndefined();
    const cut = cleanNotes(`${"x".repeat(119)}😀`)!;
    expect(cut).toBe("x".repeat(119));
  });
  it("cuts a long memory and a long question between characters, never inside one", () => {
    // An unpaired surrogate has the server's JSON parser refuse the whole request. Both parities, so one cut falls inside.
    for (const lead of ["", "x"]) {
      const text = lead + "😀".repeat(1000);
      const said = buildLearnerContext({
        memory: { long_term: text },
        runs: [{ first_occurred_at: "2026-12-22T00:00:00Z", question_preview: text, question_count: 1, completed_beats: 1, task_attempts: 0 }] as never,
      }, new Date(0))!;
      expect(said).toContain("（已截断）");
      expect(said).toContain("“" + lead + "😀".repeat(39));
      expect(said).not.toMatch(/[\ud800-\udfff]/u);
    }
  });
});
