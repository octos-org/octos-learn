import { teacherArtUsesStaticPreview } from "@/components/model-preview";
import { tr } from "@/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OctosTeacher } from "./octos-teacher";

vi.mock("@/hooks/use-teacher-skin", () => ({
  useTeacherSkin: () => ({ skin: "ocean" }),
}));

vi.mock("@/components/octos-skin-art", () => ({
  OctosSkinArt: ({ activity, teacherId, approving }: { activity: string; teacherId?: string; approving?: boolean }) => (
    <span data-testid="teacher-art" data-activity={activity} data-teacher={teacherId} data-approving={String(Boolean(approving))} />
  ),
}));

afterEach(cleanup);

describe("OctosTeacher", () => {
  it("keeps WebGL teacher art off the Android display", () => {
    expect(teacherArtUsesStaticPreview("android")).toBe(true);
    expect(teacherArtUsesStaticPreview("production")).toBe(false);
  });

  it("renders inline LaTeX in lesson narration instead of exposing delimiters", () => {
    const rendered = render(
      <OctosTeacher
        state="speaking"
        speech={"当圆心角 $n$ 增大到 $120^\\circ$ 时，弧长会变化。"}
        onClick={vi.fn()}
      />,
    );

    const caption = document.querySelector(".octos-teacher-caption");
    expect(caption?.querySelectorAll(".katex").length).toBe(2);
    expect(caption?.textContent).not.toContain("$");
    expect(caption?.textContent).toContain("当圆心角");
    rendered.unmount();
  });

  it("is docked at a worksheet as the same button, for which the board makes no room", () => {
    const onClick = vi.fn(), rendered = render(<OctosTeacher docked state="idle" speech="做完了就交卷。" teacherId="sufei" onClick={onClick} />);
    const button = screen.getByRole("button", { name: tr("和 Octos 说话") });
    expect(rendered.container.firstElementChild!.classList.contains("is-docked")).toBe(true);
    expect(button.hasAttribute("data-learning-board-occlusion")).toBe(false);
    expect(button.getAttribute("data-oll-ink-input")).toBe("ignore");
    expect(screen.getByTestId("teacher-art").dataset.teacher).toBe("sufei");
    expect(screen.getByText("做完了就交卷。")).toBeTruthy();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    rendered.rerender(<OctosTeacher state="idle" speech="" onClick={onClick} />);
    expect(rendered.container.firstElementChild!.classList.contains("is-docked")).toBe(false);
    expect(screen.getByRole("button").hasAttribute("data-learning-board-occlusion")).toBe(true);
  });

  it("labels a course pack's recorded narration as the course's own voice", () => {
    const { rerender } = render(<OctosTeacher state="speaking" speech="先看这条直线。" onClick={vi.fn()} recordedVoice />);
    expect(screen.getByText(tr("课程原声")).getAttribute("title")).toContain("不是老师的声音");
    rerender(<OctosTeacher state="speaking" speech="先看这条直线。" onClick={vi.fn()} />);
    expect(screen.queryByText(tr("课程原声"))).toBeNull();
  });

  it("keeps completion captions out of camera occlusions while retaining the avatar", () => {
    const { container, rerender } = render(
      <OctosTeacher state="idle" stateLabel="课程完成" speech="这节课讲完了" onClick={vi.fn()} />,
    );
    expect(container.querySelector(".octos-teacher-caption")?.hasAttribute("data-learning-board-occlusion")).toBe(false);
    const avatar = container.querySelector("[data-learning-board-occlusion]");
    expect(avatar?.classList.contains("octos-teacher-avatar")).toBe(true);
    rerender(<OctosTeacher state="idle" stateLabel="课程完成" speech="" onClick={vi.fn()} />);
    expect(container.querySelector(".octos-teacher-caption")).toBeNull();
    expect(container.querySelectorAll("[data-learning-board-occlusion]")).toHaveLength(1);
    expect(container.querySelector("[data-learning-board-occlusion]")).toBe(avatar);
  });

  it("shows a generic preparation animation without exposing TTS details", () => {
    const onClick = vi.fn();
    render(
      <OctosTeacher
        state="idle"
        speech="下一步马上开始。"
        preparing
        onClick={onClick}
      />,
    );

    const avatar = screen.getByRole("button", {
      name: tr("Octos 正在准备下一步"),
    });
    expect(avatar.getAttribute("aria-busy")).toBe("true");
    expect(avatar.getAttribute("data-preparing")).toBe("true");
    expect(screen.getByText(tr("稍等一下"))).toBeTruthy();
    expect(screen.queryByText(/TTS|语音生成/i)).toBeNull();
    expect(screen.getByTestId("teacher-art").getAttribute("data-activity"))
      .toBe("thinking");

    fireEvent.click(avatar);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("allows the lesson Runtime to describe its current state", () => {
    render(
      <OctosTeacher
        state="speaking"
        stateLabel="课程播放中"
        speech="正在讲解"
        onClick={vi.fn()}
      />,
    );

    expect(screen.getByText(tr("课程播放中"))).toBeTruthy();
    expect(screen.queryByText(tr("轻触开始"))).toBeNull();
    expect(screen.getByTestId("teacher-art").getAttribute("data-activity"))
      .toBe("speaking");
  });

  it("shows the chosen teacher approving after a practice goal", async () => {
    const { announceTeacherApproval } = await import("@/learning/teachers/teacher-portrait-state");
    render(<OctosTeacher state="idle" speech="" onClick={vi.fn()} teacherId="sufei" />);
    expect(screen.getByTestId("teacher-art").dataset.approving).toBe("false");
    expect(screen.getByTestId("teacher-art").dataset.teacher).toBe("sufei");
    act(() => announceTeacherApproval());
    expect(screen.getByTestId("teacher-art").dataset.approving).toBe("true");
  });
});
