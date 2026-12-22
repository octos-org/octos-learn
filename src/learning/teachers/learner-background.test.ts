import { describe, expect, it } from "vitest";

import { buildLearnerContext } from "./learner-background";

describe("the learner's background", () => {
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
