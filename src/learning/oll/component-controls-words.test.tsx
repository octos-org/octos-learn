import { act, cleanup, render } from "@testing-library/react";
import { normalizeAuthoringLesson, reduceCanonicalEvents, type SemanticBoardState } from "octos-lesson-language";
import { componentControlModels } from "octos-lesson-language/web-runtime";
import { afterEach, describe, expect, it } from "vitest";

import { getLocale, setLocale } from "@/i18n";
import { OllComponentControls } from "./component-controls";

function dotPlotBoard(): SemanticBoardState {
  const content = { component: "shared/dot_plot@1", args: { value_label: "Score", values: [{ value: 4 }, { value: 7 }, { value: 9 }] } };
  const lesson = {
    dsl: "octos.lesson", version: "0.1", profile: "authoring",
    lesson: { mode: "explain", language: "en-US", title: "Scores", goals: ["Look"] },
    steps: [{ key: "s", purpose: "Look", beats: [{
      key: "b", say: "Here it is.",
      actions: [{ do: "write", as: "card", kind: "component", role: "main_visual", content, place: { relation: "new_region" } }],
    }] }],
    close: { summary: "Done.", focus: ["card"] },
  };
  return reduceCanonicalEvents(normalizeAuthoringLesson(lesson as never, { lessonId: "l", boardId: "b", baseRevision: 0, regionIntent: "new_topic" }));
}

/** The third value row's label and its slider's accessible name, and the main switches' words. */
function words(container: HTMLElement) {
  const third = container.querySelector<HTMLElement>(".oll-component-control[data-key$='|values.r3.value']")!;
  return {
    label: third.querySelector(".oll-component-control-label")!.textContent,
    aria: third.querySelector("input")!.getAttribute("aria-label"),
    table: container.querySelector(".oll-component-control[data-key$='|show_table'] .oll-component-control-label")!.textContent,
    section: container.querySelector(".oll-component-controls-rows > summary")!.textContent,
  };
}

describe("a component card's control words", () => {
  const initial = getLocale();
  afterEach(() => {
    cleanup();
    act(() => setLocale(initial, false));
  });

  it("are OLL's, with each value row's place filled in, in the learner's language, and follow a change of language", () => {
    act(() => setLocale("zh-CN", false));
    const models = componentControlModels(dotPlotBoard());
    const { container } = render(<OllComponentControls models={models} onChange={() => undefined} />);
    expect(words(container)).toEqual({ label: "第 3 个数", aria: "第 3 个数", table: "显示表格", section: "每个数" });

    act(() => setLocale("en-US", false));
    expect(words(container)).toEqual({ label: "3rd value", aria: "3rd value", table: "Show table", section: "Values" });

    act(() => setLocale("zh-CN", false));
    expect(words(container)).toEqual({ label: "第 3 个数", aria: "第 3 个数", table: "显示表格", section: "每个数" });
  });
});
