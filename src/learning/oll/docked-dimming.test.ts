// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { dockedCardsKeptCourse, dockedDimmedSelector, dockedDimmingCss } from "./docked-dimming";

describe("docked-card dimming (North Star M1b)", () => {
  it("dims only on a stage board, only while the spotlight dims something", () => {
    const dimming = { a: "lit", b: "receded" } as const;
    expect(dockedCardsKeptCourse({ presentation: "stage", spotlightStates: dimming, teachingCourseId: "q1" })).toBe("q1");
    expect(dockedCardsKeptCourse({ presentation: "card", spotlightStates: dimming, teachingCourseId: "q1" })).toBeNull();
    // A suspension or a finished lesson: the spotlight dims nothing, so neither do docked cards.
    expect(dockedCardsKeptCourse({ presentation: "stage", spotlightStates: {}, teachingCourseId: "q1" })).toBeNull();
    expect(dockedCardsKeptCourse({ presentation: "stage", spotlightStates: { a: "lit" }, teachingCourseId: "q1" })).toBeNull();
    expect(dockedCardsKeptCourse({ presentation: "stage", spotlightStates: dimming, teachingCourseId: undefined })).toBeNull();
  });

  it("dims other lessons' docked cards, never the playing lesson's or one in use", () => {
    const style = document.createElement("style");
    style.textContent = dockedDimmingCss(".shell", "q:1");
    document.head.append(style);
    document.body.innerHTML = `
      <div class="shell">
        <article id="own" data-question-id='q:1'></article>
        <article id="other" data-question-id="q2"></article>
        <aside id="tasks" data-course-tasks-id="q2"></aside>
        <aside id="busy" data-course-tasks-id="q2"><div class="learning-student-task is-in_progress"></div></aside>
        <section id="thinking" data-course-reflection-id="q2"><button aria-expanded="false"></button></section>
        <section id="open" data-course-reflection-id="q2"><button aria-expanded="true"></button></section>
        <article id="waiting" data-question-id="q3"><span class="is-pending"></span></article>
        <div id="loading" data-loading-id="q4"></div>
        <article id="selection" class="learning-selection-enhancement" data-question-id="q5"></article>
      </div>`;
    const dimmed = [...document.querySelectorAll<HTMLElement>(".shell > *")]
      .filter((element) => element.matches(dockedDimmedSelector(".shell", 'q:1')))
      .map((element) => element.id);
    expect(dimmed).toEqual(["other", "tasks", "thinking"]);
    // A card holding focus (the learner typing, a pressed control) is kept too. jsdom has no :focus-within, so this is
    // checked in the browser (scratch/m1b); here, every docked kind carries the exemption.
    expect(dockedDimmedSelector(".shell", "q:1").match(/:not\(:focus-within\)/gu)).toHaveLength(3);
    // So is an answer typed and not submitted (jsdom has no :placeholder-shown either; checked in the browser).
    expect(dockedDimmedSelector(".shell", "q:1")).toContain("input[placeholder]:not(:disabled):not(:placeholder-shown)");
    // The rule is that selector (jsdom computes no opacity from a style sheet, so the selector is matched directly).
    expect(style.textContent).toBe(`${dockedDimmedSelector(".shell", 'q:1')} { opacity: 0.2; }`);
  });
});
