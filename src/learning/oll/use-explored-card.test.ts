import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { callComponent } from "octos-lesson-language";
import type { OllLessonRuntimeController } from "./use-oll-lesson-runtime";
import { useExploredCard } from "./use-explored-card";

const chart = callComponent({ component: "shared/bar_chart@1", args: { value_label: "本", rows: [{ label: "甲", value: 7 }, { label: "乙", value: 3 }], shown: 1 } });
const grid = callComponent({ component: "math/hundred_grid@1", args: { shaded: 30 } });
const board = (changes: Record<string, unknown> = {}) => ({ nodes: { chart: { id: "chart", kind: "component", content: chart }, grid: { id: "grid", kind: "component", content: grid }, ...changes } });
const tapStudentCard = vi.fn(() => ({ refused: "inert", message: "" }));
const lesson = (props: object = {}) => ({ board: board(), playing: false, studentCardLive: () => true, tapStudentCard, ...props }) as unknown as OllLessonRuntimeController;
const start = (first = lesson()) => {
  const hook = renderHook((now: OllLessonRuntimeController) => useExploredCard(now), { initialProps: first });
  const args = (id: string) => (hook.result.current.runtime!.board!.nodes[id]!.content as { args: Record<string, unknown> }).args;
  return { first, hook, args, set: (path: string, value: number, phase: "start" | "update" | "commit" = "commit") => act(() => hook.result.current.change("chart", path, value, { phase, input: "mouse" } as never)) };
};

describe("trying a picture out on a copy", () => {
  it("is the lesson itself, untouched, unless a picture is open", () => {
    const { first, hook, set } = start();
    expect(hook.result.current.runtime).toBe(first);
    set("shown", 2);
    expect(hook.result.current.runtime).toBe(first);
  });

  it("changes the open card alone, within its control's limits, and lets go of the copy whole", () => {
    const { first, hook, args, set } = start();
    const before = JSON.stringify(first.board);
    act(() => hook.result.current.explore("chart"));
    set("shown", 2, "update");
    set("rows.r1.value", 5);
    expect(args("chart")).toMatchObject({ shown: 2, rows: [{ value: 5 }, { value: 3 }] });
    set("shown", 99);
    expect(args("chart").shown).toBe(2);
    expect(hook.result.current.runtime!.board!.nodes.grid).toBe(first.board!.nodes.grid);
    act(() => hook.result.current.explore("grid"));
    expect(args("chart")).toEqual(chart.args);
    act(() => hook.result.current.explore(null));
    expect(hook.result.current.runtime).toBe(first);
    expect(JSON.stringify(first.board)).toBe(before);
  });

  it("combines keyboard redraws without losing edits or reviving a dismissed copy", () => {
    const { first, hook, args } = start();
    const key = (path: string, value: number) => {
      for (const phase of ["update", "commit"] as const) {
        hook.result.current.change("chart", path, value, { phase, input: "keyboard" });
      }
    };
    act(() => hook.result.current.explore("chart"));
    act(() => {
      key("shown", 2);
      for (let i = 0; i < 42; i++) key("rows.r1.value", (i % 8) + 1);
      key("shown", 99);
    });
    expect(args("chart")).toMatchObject({ shown: 2, rows: [{ value: 2 }, { value: 3 }] });
    act(() => { key("shown", 1); hook.result.current.explore("grid"); });
    expect(args("chart")).toEqual(chart.args);
    expect(args("grid")).toEqual(grid.args);
    act(() => hook.result.current.explore("chart"));
    act(() => { key("shown", 2); hook.result.current.explore(null); });
    expect(hook.result.current.runtime).toBe(first);
    act(() => hook.result.current.explore("chart"));
    const replay = lesson({ playing: true });
    act(() => { key("shown", 2); hook.rerender(replay); });
    expect(hook.result.current.runtime).toBe(replay);
  });

  it("answers the picture's own handles on the copy, a drag shown until it ends or is let go, and leaves other cards' to the lesson", () => {
    const { hook, args } = start();
    act(() => hook.result.current.explore("grid"));
    const tap = (id: string, touch: object) => act(() => { hook.result.current.runtime!.tapStudentCard(id, touch as never, "touch"); });
    const works = { kind: "add", place: 0 };
    tap("grid", { ...works, phase: "move" });
    expect(args("grid").shaded).not.toBe(30);
    tap("grid", { ...works, phase: "cancel" });
    expect(args("grid").shaded).toBe(30);
    tap("grid", { ...works, phase: "end" });
    expect(args("grid").shaded).not.toBe(30);
    expect(tapStudentCard).not.toHaveBeenCalled();
    tap("chart", works);
    expect(tapStudentCard).toHaveBeenCalledTimes(1);
    act(() => hook.result.current.explore(null));
    expect(args("grid").shaded).toBe(30);
  });

  it("gives way to the lesson when it plays, or changes the card itself", () => {
    const { hook, args, set } = start();
    act(() => hook.result.current.explore("chart"));
    set("shown", 2);
    const playing = lesson({ playing: true });
    hook.rerender(playing);
    expect(hook.result.current.runtime).toBe(playing);
    hook.rerender(lesson({ board: board({ chart: { id: "chart", kind: "component", content: { ...chart, args: { ...chart.args, shown: 0 } } } }) }));
    expect(args("chart").shown).toBe(0);
  });
});
