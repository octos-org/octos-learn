import type { CanonicalEvent } from "octos-lesson-language";
import { BrowserLessonSession, type StudentTaskSnapshot } from "octos-lesson-language/web-runtime";
import { describe, expect, it } from "vitest";
import { withLocale } from "@/i18n";

import { buildCurrentLessonContext, buildFollowUpLessonContext, type CurrentLessonSources } from "./current-lesson-context";
import { buildLessonDetail } from "./lesson-context-detail";
import { buildOllLessonTopics, composeOllClassroomEvents } from "./oll/oll-artifacts";
import { materializeOllLesson } from "./oll/oll-materialization";

// Real lessons on a real composed board, played to the end as the workspace plays them.
const write = (as: string, kind: string, content: Record<string, unknown>, anchor?: string) => ({ do: "write", as, kind, role: "derivation", content,
  place: anchor ? { relation: "below", anchor } : { relation: "new_region", region_role: "lesson_origin" } });
const parabola = {
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title: "抛物线的最低点", goals: ["g"],
    variables: [{ as: "a", initial: 1, min: 0, max: 5, label: "点的横坐标", control: { kind: "slider", step: 1 } }],
    tasks: [
      { as: "drag", prompt: "把点拖到最低处", availability: { kind: "after_lesson" }, hints: ["看图像哪里不再下降"], allowed_operations: [{ kind: "variable_change", variable: "a", controls: ["slider"] }], completion: { kind: "expression_target", expression: "a", value: 3, tolerance: 0.1 } },
    ] },
  steps: [
    { key: "s1", purpose: "配方", beats: [{ key: "b1", say: "配方。", actions: [write("q", "math", { latex: "y = x^2 - 6x + 10" }), write("sq", "math", { latex: "y = (x-3)^2 + 1" }, "q")] }] },
    { key: "s2", purpose: "读出最低点", beats: [{ key: "b2", say: "读图。", actions: [
      write("p", "plot", { title: "抛物线", axes: { x: { min: 0, max: 6 }, y: { min: 0, max: 10 } }, curves: [{ as: "c", expression: "(x-3)^2+1", label: "y = (x-3)^2+1" }], points: [{ as: "m", x: 1, y: 5, label: "P" }], bindings: [{ target: "m.x", expression: "a" }, { target: "m.y", expression: "(a-3)^2+1" }] }, "sq"),
      write("end", "math", { latex: "(3, 1)" }, "p")] }] },
  ],
  close: { summary: "完成", focus: ["end"] },
};
const fractions = {
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title: "异分母相加", goals: ["g"],
    tasks: [{ as: "sum", anchor: "f", prompt: "1/2 + 1/5 = ？", availability: { kind: "after_lesson" }, hints: ["先通分", "分母都化成 10"], allowed_operations: [{ kind: "answer_entry" }], completion: { kind: "numeric_answer", answer: "7/10" } }] },
  steps: [{ key: "s1", purpose: "先通分再相加", beats: [{ key: "b1", say: "通分。", actions: [write("f", "math", { latex: "\\frac{1}{2}+\\frac{1}{3}=\\frac{5}{6}" })] }] }],
  close: { summary: "完成", focus: ["f"] },
};

function play(lessons: unknown[]) {
  const events = lessons.map((lesson, i) => materializeOllLesson(structuredClone(lesson) as never,
    { lessonId: `lesson-${i}`, boardId: "board", baseRevision: 0, regionIntent: "new_topic", regionId: `topic-${i}` }));
  const classroom: CanonicalEvent[] = composeOllClassroomEvents(events, "s");
  const topics = buildOllLessonTopics(events, lessons.map((_, i) => `turn-${i}`));
  const session = new BrowserLessonSession([structuredClone(classroom[0]!)], { load: () => undefined, save() {}, remove() {} } as never, "detail",
    { incremental: true, deliveredProgram: structuredClone(classroom), reducedMotion: true });
  session.appendEvents(structuredClone(classroom.slice(1)));
  session.setDeliverySettled(true);
  while (session.advance()) { /* to the end */ }
  const sources = (): CurrentLessonSources => ({
    outline: topics.map((topic) => ({ ...topic, steps: session.outline.filter((step) => topic.stepIds.includes(step.id)) })),
    reflections: session.reflections, studentTasks: session.studentTasks, cursor: session.projection.cursor, settled: true,
    board: session.projection.board, taskDefinitions: classroom[0]!.lesson!.tasks,
    questions: new Map([["turn-0", "x^2 - 6x + 10 最小是多少？"], ["turn-1", "1/2 + 1/3 等于几？"]]),
  });
  return { session, topics, sources };
}

describe("the lesson a follow-up is about", () => {
  it("says what the learner asked, the takeaway, and what each step wrote, so “the second step” can be found", () => {
    const { sources } = play([parabola]);
    const text = buildFollowUpLessonContext(sources())!;
    expect(text).toContain("学生当时问的：x^2 - 6x + 10 最小是多少？");
    expect(text).toContain("这节课的结论：(3, 1)");
    expect(text).toContain("第 1 步（配方）：y = x^2 - 6x + 10；y = (x-3)^2 + 1");
    expect(text).toContain("第 2 步（读出最低点）：(3, 1)");
  });

  it("reads the figure and its slider as the learner left them, not as the lesson drew them", () => {
    const { session, topics, sources } = play([parabola]);
    expect(buildLessonDetail(sources())).toContain("画面此刻：点的横坐标 = 1；抛物线：y = (x-3)^2+1，P = (1, 5)");
    session.changeStudentVariable(topics[0]!.variableAliases![0]!, 2, { control: "slider", input: "touch" });
    const text = buildLessonDetail(sources())!;
    expect(text).toContain("画面此刻：点的横坐标 = 2；抛物线：y = (x-3)^2+1，P = (2, 2)");
    expect(text).toContain("- 把点拖到最低处：试过 1 次；现在调到 点的横坐标 = 2；还没做对");
  });

  it("says what was typed and the hints opened, and never the right answer", () => {
    const { session, topics, sources } = play([parabola, fractions]);
    const task = topics[1]!.taskAliases![0]!;
    session.submitStudentAnswer(task, "2/7", "keyboard");
    session.submitStudentAnswer(task, "2/7", "keyboard");
    session.requestStudentTaskHint(task);
    const text = buildFollowUpLessonContext(sources())!;
    expect(text).toContain("- 1/2 + 1/5 = ？：填过 2/7，不对；看过 1 条提示，最近一条：先通分");
    expect(text).not.toContain("7/10");
    expect(text).not.toContain("0.7");
    session.submitStudentAnswer(task, "7/10", "keyboard");
    expect(buildLessonDetail(sources())).toContain("- 1/2 + 1/5 = ？：填过 2/7，不对；已做对");
  });

  it("follows what was selected to the lesson that drew it, however old, and keeps every listed lesson", () => {
    const { topics, sources } = play([parabola, fractions]);
    expect(buildLessonDetail(sources())).toContain("学生接着问的这节课：异分母相加");
    const formula = topics[0]!.nodeIds!.at(-1)!;
    const text = buildFollowUpLessonContext(sources(), undefined, [formula])!;
    expect(text).toContain("学生接着问的这节课：抛物线的最低点");
    expect(text).toContain("学生选中的内容：(3, 1)");
    // A selected figure is described too: its card has no text of its own.
    const plot = topics[0]!.nodeIds!.find((id) => sources().board!.nodes[id]!.kind === "plot")!;
    expect(buildLessonDetail(sources(), { nodeIds: [plot] })).toContain("学生选中的内容：抛物线：y = (x-3)^2+1，P = (1, 5)");
    expect(text.startsWith(buildCurrentLessonContext(sources())!)).toBe(true);
  });

  it("tells the lesson nothing not yet shown: no later step, no takeaway", () => {
    const { sources } = play([parabola]);
    const full = sources();
    const second = full.outline[0]!.steps[1]!;
    const text = buildLessonDetail({ ...full, cursor: second.start_cursor })!;
    expect(text).toContain("第 1 步（配方）");
    expect(text).not.toContain("第 2 步");
    expect(text).not.toContain("这节课的结论");
  });

  it("does not give away the value a card holds back while its question is open", () => {
    const { sources } = play([parabola]);
    const full = sources();
    const [id] = full.outline[0]!.nodeIds!;
    const card = (extra: object) => ({ ...full, board: { ...full.board!, nodes: { [id!]: { id: id!, kind: "component", content: { component: "math/ten_frame@1", args: { filled: 8, crossed: 3 }, ...extra } } } } }) as never;
    expect(buildLessonDetail(card({}))).toContain('math/ten_frame@1 {"filled":8,"crossed":3}');
    expect(buildLessonDetail(card({ answering: { fact: "left", hides: [], masks: [] } }))).not.toContain("crossed");
  });

  it("stays within its limit, with a line for every step, when the board says a lot", () => {
    const { sources } = play([parabola]);
    const full = sources();
    const nodes = Object.fromEntries(Object.entries(full.board!.nodes).map(([id, node]) => [id, { ...node, kind: "math", content: { latex: "x^2 + ".repeat(400) } }]));
    const prompt = "很长的题目".repeat(80);
    const studentTasks = Array.from({ length: 6 }, (_, i) => ({ task_id: `t${i}`, status: "needs_hint", hints_revealed: 1, hints: ["提示".repeat(200)], prompt, available: true,
      attempts: Array.from({ length: 9 }, (_, n) => ({ sequence: n, operation_id: `${i}-${n}`, actual: n, target: 99, succeeded: false, answer: `${n}`.repeat(90) })) })) as StudentTaskSnapshot[];
    const plain = buildLessonDetail({ ...full, board: { ...full.board!, nodes } as never })!;
    expect(plain.length).toBeLessThanOrEqual(1800);
    expect(plain).toContain("第 2 步（读出最低点）：x^2 +");
    expect(buildLessonDetail({ ...full, studentTasks, board: { ...full.board!, nodes } as never })!.length).toBeLessThanOrEqual(1800);
  });

  it("is in the lesson's language, the practice status too", () => {
    const { session, topics, sources } = play([fractions]);
    session.submitStudentAnswer(topics[0]!.taskAliases![0]!, "2/7", "keyboard");
    const text = withLocale("en-US", () => buildFollowUpLessonContext(sources()))!;
    expect(text).toContain("Practice: 1/2 + 1/5 = ？（Unfinished）");
    expect(text).toContain("Entered 2/7: not correct");
    expect(text).not.toMatch(/未完成|学生|板书/u);
  });

  it("adds nothing for an empty board", () => {
    expect(buildFollowUpLessonContext({ outline: [], reflections: [], studentTasks: [], cursor: 0, settled: true })).toBeUndefined();
  });
});
