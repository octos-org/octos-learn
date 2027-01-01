import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeAuthoringLesson } from "octos-lesson-language";
import { BrowserLessonSession, type TeachingStep } from "octos-lesson-language/web-runtime";
import { componentControlPlans } from "./component-control-plans";
import { plannedControlHeights, stepPlanningEnabled, useInkLayout, usePlanningScreen, withComparisons, type PlanningScreen } from "./step-planning";

const stored = vi.hoisted(() => new Set<string>());
vi.mock("../learning-document-store", () => ({ hasStoredInk: (key: string) => stored.has(key) }));

const wide: PlanningScreen = { width: 1280, height: 720, insets: { top: 92, bottom: 120, left: 28, right: 28 }, readingScale: .9 };
const narrow: PlanningScreen = { ...wide, width: 960, height: 800 };
const base = { enabled: true, sessionId: "s", mergeSourceId: undefined, hasInk: false, screen: wide };
const layout = (props: Partial<Parameters<typeof useInkLayout>[0]> = {}) => renderHook((next) => useInkLayout(next), { initialProps: { ...base, ...props } });
const saved = (id = "s") => JSON.parse(localStorage.getItem(`octos-learning-ink-layout:v1:${id}`) ?? "null") as unknown;

describe("whole-Step planning in Learn", () => {
  beforeEach(() => { stored.clear(); localStorage.clear(); });
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless the build turns it on", () => {
    vi.stubEnv("VITE_STEP_LAYOUT_PLANNING", undefined);
    expect(stepPlanningEnabled()).toBe(false);
    vi.stubEnv("VITE_STEP_LAYOUT_PLANNING", "false");
    expect(stepPlanningEnabled()).toBe(false);
    vi.stubEnv("VITE_STEP_LAYOUT_PLANNING", "true");
    expect(stepPlanningEnabled()).toBe(true);
    expect(layout({ enabled: false }).result.current.planned).toBe(false);
    expect(saved()).toBeNull();
  });

  it("leaves a board with earlier handwriting on the layout it was written on", () => {
    stored.add("octos-learning-ink:v1:s");
    expect(layout({ hasInk: true }).result.current.planned).toBe(false);
    expect(saved()).toBeNull();
    stored.clear();
    stored.add("octos-learning-ink:v1:first");
    expect(layout({ sessionId: "replay", mergeSourceId: "first" }).result.current.planned).toBe(false);
  });

  it("keeps the screen of the first stroke through a resize, a reload, a replay and the switch turned off", () => {
    const board = layout();
    board.rerender({ ...base, screen: narrow });
    expect(board.result.current).toEqual({ planned: true, screen: narrow });
    board.rerender({ ...base, hasInk: true });
    expect(saved()).toEqual(wide);
    board.rerender({ ...base, hasInk: true, screen: narrow });
    expect(board.result.current.screen).toEqual(wide);
    stored.add("octos-learning-ink:v1:s");
    expect(layout({ screen: narrow, enabled: false }).result.current).toEqual({ planned: true, screen: wide });
    expect(layout({ screen: narrow, sessionId: "replay", mergeSourceId: "s" }).result.current).toEqual({ planned: true, screen: wide });
    expect(layout({ screen: narrow, sessionId: "other" }).result.current).toEqual({ planned: true, screen: narrow });
  });

  it("ignores a damaged record", () => {
    localStorage.setItem("octos-learning-ink-layout:v1:s", "{");
    expect(layout().result.current).toEqual({ planned: true, screen: wide });
  });

  it("places for the screen the first Steps arrived on until the board has another size", () => {
    const later = { ...wide, insets: { ...wide.insets, bottom: 300 } };
    const screen = renderHook(({ viewport, ready }) => usePlanningScreen(viewport, ready), { initialProps: { viewport: wide as PlanningScreen | null, ready: false } });
    expect(screen.result.current).toBeNull();
    screen.rerender({ viewport: wide, ready: true });
    screen.rerender({ viewport: later, ready: true });
    expect(screen.result.current).toEqual(wide);
    screen.rerender({ viewport: narrow, ready: true });
    expect(screen.result.current).toEqual(narrow);
  });

  it("keeps room for a card's controls from the Step that writes it, as tall as they will be", () => {
    const write = (as: string, kind: string, content: unknown) => ({ do: "write", as, kind, role: "main_visual", content, place: { relation: "new_region" } });
    const chart = { component: "shared/bar_chart@1", args: { value_label: "Votes", rows: [{ label: "apples", value: 7 }, { label: "pears", value: 3 }], shown: 1 } };
    const lesson = {
      dsl: "octos.lesson", version: "0.1", profile: "authoring", lesson: { mode: "explain", language: "en-US", title: "Controls", goals: ["Look"] },
      steps: ["one", "two"].map((key) => ({ key, purpose: "Look", beats: [{ key: "a", say: "Look.", actions: [key === "one" ? write("chart", "component", chart) : write("note", "text", { text: "Then." })] }] })),
      close: { summary: "Done.", focus: ["chart"] },
    };
    const steps = new BrowserLessonSession(normalizeAuthoringLesson(lesson as never, { lessonId: "l", boardId: "b", baseRevision: 0, regionIntent: "new_topic" }),
      { load: () => undefined, save: () => undefined, remove: () => undefined }, "l").teachingSteps;
    if (!Array.isArray(steps)) throw new Error(steps);
    const regionId = steps[0].regionId, topic = { id: "t", nodeIds: steps.flatMap((step) => step.created) };
    const [plan] = componentControlPlans(steps[0].end, topic, regionId, () => false);
    expect(plan.height).toBeGreaterThan(0);
    expect(plannedControlHeights(steps, [topic], () => regionId)).toEqual({ [regionId]: { [plan.nodeId]: plan.height } });
    // Put away, they take no room in the plan either, unless practice will be done with them.
    const room = (docked: (nodeId: string) => boolean) => plannedControlHeights(steps, [topic], () => regionId, docked);
    expect(room(() => false)).toEqual({ [regionId]: {} });
    expect(room((nodeId) => nodeId === plan.nodeId)).toEqual({ [regionId]: { [plan.nodeId]: plan.height } });
  });

  it("asks for the picture a new one is compared with, as context, and changes nothing else", () => {
    const node = (component?: string) => ({ content: component ? { component } : {} });
    const step = (types: Record<string, string | undefined>, beats: TeachingStep["beats"]) => ({
      id: "s", regionId: "r", created: Object.keys(types), beats, states: [],
      end: { nodes: Object.fromEntries(Object.entries(types).map(([id, type]) => [id, node(type)])) },
    } as unknown as TeachingStep);
    const beat = (id: string, visuals: string[], cards: string[] = []) => ({ id, visuals, cards });
    const bars = "shared/bar_chart@1";
    const charts = step({ week: bars, fortnight: bars, note: undefined },
      [beat("1", ["week"]), beat("2", ["fortnight"]), beat("3", ["fortnight"], ["note"])]);
    const shaped = withComparisons([charts]);
    expect(shaped[0]!.beats).toEqual([charts.beats[0], charts.beats[1],
      { id: "3", visuals: ["week", "fortnight"], cards: ["fortnight", "note"], implied: true }]);
    expect(withComparisons([charts])[0]).toBe(shaped[0]);
    // Another type of picture, one already written about, and a picture on its own are no comparison.
    for (const other of [
      step({ dots: "math/equal_groups@1", line: "math/number_line_steps@1", eq: undefined }, [beat("1", ["dots"]), beat("2", ["line"], ["eq"])]),
      step({ a: bars, b: bars, x: undefined, y: undefined }, [beat("1", ["a"], ["x"]), beat("2", ["b"], ["y"])]),
      step({ a: bars, x: undefined }, [beat("1", ["a"]), beat("2", ["a"], ["x"])]),
      step({ a: undefined, b: undefined, x: undefined }, [beat("1", ["a"]), beat("2", ["b"], ["x"])]),
    ]) expect(withComparisons([other])[0]).toBe(other);
  });
});
