import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OllCourseOutline } from "./oll-course-outline";
import type { OllLessonRuntimeController } from "./use-oll-lesson-runtime";

afterEach(cleanup);

it("hides future narration from the expanded outline until playback reaches it", () => {
  const beats = [
    { id: "past", title: "抬起两只脚", end_cursor: 2 },
    { id: "now", title: "还剩几只脚？", end_cursor: 4 },
    { id: "next", title: "有三只兔子", end_cursor: 6 },
  ];
  const step = { id: "count", title: "数一数", end_cursor: 6, beats };
  const runtime = {
    outline: [{ id: "animals", title: "鸡兔同笼", steps: [step] }],
    cursor: 2, currentStepId: step.id, currentBeatId: "now", viewBeat: vi.fn(),
  } as unknown as OllLessonRuntimeController;
  const { rerender } = render(<OllCourseOutline runtime={runtime} />);
  fireEvent.click(screen.getByRole("button", { name: "打开本课目录" }));
  fireEvent.click(screen.getByRole("button", { name: "展开数一数的讲解片段" }));

  const panel = screen.getByRole("dialog");
  expect(panel.textContent).toContain("抬起两只脚");
  expect(panel.textContent).toContain("还剩几只脚？");
  expect(panel.textContent).toContain("未播放片段");
  expect(panel.innerHTML).not.toContain("有三只兔子");

  rerender(<OllCourseOutline runtime={{ ...runtime, cursor: 4, currentBeatId: "next" }} />);
  fireEvent.click(screen.getByRole("button", { name: "查看讲解片段：有三只兔子" }));
  expect(runtime.viewBeat).toHaveBeenCalledWith("next");
});
