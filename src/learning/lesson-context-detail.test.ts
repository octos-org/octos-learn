import type { CanonicalEvent } from "octos-lesson-language";
import type { InkSelectionSnapshot } from "octos-lesson-language/ink-runtime";
import { BrowserLessonSession, describeBoardTarget, parseCanonicalJsonl, type BoardTargetCandidate, type StudentTaskSnapshot } from "octos-lesson-language/web-runtime";
import { describe, expect, it } from "vitest";
import { withLocale } from "@/i18n";

import tradingMatSource from "../../tests/fixtures/trading-mat.canonical.jsonl?raw";
import tradingMatSliderSource from "../../tests/fixtures/trading-mat-slider.canonical.jsonl?raw";
import { cutText } from "./clip-text";
import { buildComposerBoardReferenceContext } from "./composer-board-references";
import { buildCurrentLessonContext, buildFollowUpLessonContext, type CurrentLessonSources } from "./current-lesson-context";
import { buildLessonDetail, withoutPracticeAnswers } from "./lesson-context-detail";
import { buildOllLessonTopics, composeOllClassroomEvents } from "./oll/oll-artifacts";
import { materializeOllLesson } from "./oll/oll-materialization";
import { buildSelectionClassificationActionArguments, buildSelectionEnhancementActionArguments, buildSelectionEnhancementTurnContext, formatSelectionLessonRequest } from "./selection-enhancements";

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
  return playEvents(lessons.map((lesson, i) => materializeOllLesson(structuredClone(lesson) as never,
    { lessonId: `lesson-${i}`, boardId: "board", baseRevision: 0, regionIntent: "new_topic", regionId: `topic-${i}` })));
}

function playEvents(events: CanonicalEvent[][]) {
  const classroom: CanonicalEvent[] = composeOllClassroomEvents(events, "s");
  const topics = buildOllLessonTopics(events, events.map((_, i) => `turn-${i}`));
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

  const LONE_SURROGATE = /[\ud800-\udfff]/u;
  /** `fractions` with its question replaced: several blanks, or an answer that must be in lowest terms. */
  const asking = (task: object) => ({ ...fractions, lesson: { ...fractions.lesson, tasks: [{ ...fractions.lesson.tasks[0], ...task }] } });

  it("of a row of blanks, tells only the ones that were wrong", () => {
    const { session, topics, sources } = play([asking({ prompt: "37 = ? + ?", allowed_operations: [{ kind: "row_entry" }],
      completion: { kind: "numeric_row", parts: [{ text: "37 =" }, { blank: { as: "tens", answer: "30" } }, { text: "+" }, { blank: { as: "ones", answer: "7" } }] } })]);
    const task = topics[0]!.taskAliases![0]!;
    session.submitStudentRow(task, { tens: "30", ones: "8" }, "keyboard");
    session.submitStudentRow(task, { tens: "3", ones: "7" }, "keyboard");
    const text = buildLessonDetail(sources())!;
    expect(text).toContain("- 37 = ? + ?：填错的空填过 8、3");
    expect(text).not.toMatch(/填过[^\n]*(30|7)/u);
    // The right numbers in each other's blanks are still the right numbers.
    session.submitStudentRow(task, { tens: "7", ones: "30" }, "keyboard");
    expect(buildLessonDetail(sources())).toContain("填错的空填过 8、3");
    expect(buildLessonDetail(sources())).not.toMatch(/填过[^\n]*(30|7)/u);
  });

  it("does not tell an answer that was right and only not in the form asked for", () => {
    const { session, topics, sources } = play([asking({ completion: { kind: "numeric_answer", answer: "7/10", form: "simplest_fraction" } })]);
    const task = topics[0]!.taskAliases![0]!;
    session.submitStudentAnswer(task, "14/20", "keyboard");
    const text = buildLessonDetail(sources())!;
    expect(text).toContain("试过 1 次；有一次数值对，写法不合要求；还没做对");
    expect(text).not.toMatch(/14|7\/10/u);
    session.submitStudentAnswer(task, "2/7", "keyboard");
    expect(buildLessonDetail(sources())).toContain("填过 2/7，不对；有一次数值对，写法不合要求");
    expect(buildLessonDetail(sources())).not.toContain("14/20");
  });

  it("does not tell an answer it cannot judge", () => {
    const { session, topics, sources } = play([fractions]);
    session.submitStudentAnswer(topics[0]!.taskAliases![0]!, "2/7", "keyboard");
    expect(buildLessonDetail({ ...sources(), taskDefinitions: undefined })).toContain("试过 1 次；还没做对");
    expect(buildLessonDetail({ ...sources(), taskDefinitions: undefined })).not.toContain("2/7");
  });

  it("does not tell where a slider ended when that is the answer, nor the points it moves", () => {
    const { session, topics, sources } = play([parabola]);
    const plot = topics[0]!.nodeIds!.find((id) => sources().board!.nodes[id]!.kind === "plot")!;
    session.changeStudentVariable(topics[0]!.variableAliases![0]!, 3, { control: "slider", input: "touch" });
    const text = buildLessonDetail(sources(), { nodeIds: [plot] })!;
    expect(text).toContain("- 把点拖到最低处：试过 1 次；已做对");
    expect(text).toContain("学生选中的内容：抛物线：y = (x-3)^2+1\n");
    expect(text).toContain("画面此刻：抛物线：y = (x-3)^2+1\n");
    expect(text).not.toMatch(/点的横坐标 = |P = /u);
    // Moved off again, it is no longer the answer.
    session.changeStudentVariable(topics[0]!.variableAliases![0]!, 4, { control: "slider", input: "touch" });
    expect(buildLessonDetail(sources())).toContain("画面此刻：点的横坐标 = 4；");
  });

  it("does not write a card's parameters when they give a practice answer", () => {
    const { sources } = play([parabola]);
    const full = sources();
    const [id] = full.outline[0]!.nodeIds!;
    const detail = (completion: object, content: object = {}) => buildLessonDetail({ ...full,
      board: { ...full.board!, nodes: { [id!]: { id: id!, kind: "component", content: { component: "math/fraction_bar@1", title: "分数条", args: { parts: 4, shaded: 3 }, ...content } } } },
      taskDefinitions: [{ as: "q", prompt: "涂了几分之几？", availability: { kind: "after_lesson" }, allowed_operations: [], completion }] } as never, { nodeIds: [id!] });
    // Answered: the card writes its value again.
    expect(detail({ kind: "component_answer", node: id, fact: "fraction", answer: "3/4", form: "as_drawn" })).not.toMatch(/shaded|3\/4/u);
    expect(detail({ kind: "component_answer", node: "another", fact: "fraction", answer: "3/4" })).toContain('"shaded":3');
    // A target on a card this build does not know cannot be checked: its parameters stay out.
    expect(detail({ kind: "component_target", node: id, parameter: "shaded", value: 3 }, { component: "math/not_a_card@1" })).not.toContain("shaded");
  });

  it("does not write a real card's value once it stands at the target", () => {
    const ten = (filled: number) => ({ dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "zh-CN", title: "凑十", goals: ["g"], tasks: [{ as: "fill", prompt: "摆出 8", availability: { kind: "after_lesson" }, hints: ["数一数"],
        allowed_operations: [{ kind: "parameter_change", node: "t", parameter: "first" }], completion: { kind: "component_target", node: "t", parameter: "first", value: 8 } }] },
      steps: [{ key: "s", purpose: "看十格", beats: [{ key: "b", say: "看。", actions: [write("t", "component", { component: "math/ten_frame@1", args: { first: filled } })] }] }], close: { summary: "完成", focus: ["t"] } });
    const { session, topics, sources } = play([ten(5)]);
    const card = topics[0]!.nodeIds![0]!;
    expect(buildLessonDetail(sources())).toContain('"first":5');
    session.changeStudentParameter(card, "first", 7, "touch");
    expect(buildLessonDetail(sources())).toContain("现在调到 first = 7");
    session.changeStudentParameter(card, "first", 8, "touch");
    expect(buildLessonDetail(sources())).toContain("已做对");
    expect(buildLessonDetail(sources())).not.toMatch(/first/u);
  });

  it("lists only the practice of the lesson being asked about", () => {
    const { session, topics, sources } = play([parabola, fractions]);
    session.submitStudentAnswer(topics[1]!.taskAliases![0]!, "2/7", "keyboard");
    expect(buildLessonDetail(sources())).toContain("填过 2/7，不对");
    for (const asked of [{ topicId: topics[0]!.id }, { nodeIds: [topics[0]!.nodeIds![0]!] }]) {
      const text = buildLessonDetail(sources(), asked)!;
      expect(text).toContain("学生接着问的这节课：抛物线的最低点");
      expect(text).not.toMatch(/2\/7|学生的练习作答/u);
    }
  });

  it("never cuts a character in half", () => {
    const { sources } = play([parabola]);
    const full = sources();
    // Every place a cut can fall, at both parities.
    for (const lead of ["", "x"]) {
      const text = lead + "𝑥😀".repeat(600);
      const nodes = Object.fromEntries(Object.entries(full.board!.nodes).map(([id, node]) => [id, { ...node, kind: "math", content: { latex: text } }]));
      const said = buildFollowUpLessonContext({ ...full, outline: full.outline.map((topic) => ({ ...topic, title: text, questionId: "q" })), questions: new Map([["q", text]]), board: { ...full.board!, nodes } as never },
        { topicId: full.outline[0]!.id, reflectionId: "r", prompt: text }, [full.outline[0]!.nodeIds![0]!])!;
      expect(said).toContain("…");
      expect(said).not.toMatch(LONE_SURROGATE);
      expect(JSON.stringify(said)).not.toMatch(/\\ud[89a-f]/iu);
      for (let max = 1; max < 8; max += 1) expect(cutText(text, max)).not.toMatch(LONE_SURROGATE);
    }
  });

  it("puts unfinished practice first, so a done task never takes its place", () => {
    const { sources } = play([parabola]);
    const task = (id: string, status: string, answer: string, hints_revealed = 0) => ({ task_id: id, status, hints_revealed, hints: ["先看图"], prompt: `题 ${id}`, available: true,
      attempts: [{ sequence: 0, operation_id: id, actual: 0, target: 1, succeeded: status === "succeeded", answer }] });
    const text = buildLessonDetail({ ...sources(), studentTasks: [task("a", "succeeded", "1"), task("b", "succeeded", "1"), task("c", "succeeded", "1"), task("d", "needs_hint", "5", 1)] as never,
      taskDefinitions: ["a", "b", "c", "d"].map((as) => ({ as, anchor: "none", completion: { kind: "numeric_answer", answer: "1" }, allowed_operations: [{ kind: "answer_entry" }] })) as never })!;
    expect(text.match(/^- 题 .*$/gmu)).toEqual(["- 题 d：填过 5，不对；看过 1 条提示，最近一条：先看图", "- 题 a：试过 1 次；已做对", "- 题 b：试过 1 次；已做对"]);
  });

  /** Every request that can carry a selection, as it is sent: the whole of each, for these parts of the board. */
  function outgoing(sources: CurrentLessonSources, parts: Array<{ node: string; element?: string; drawn?: string }>) {
    const box = { x: 1000, y: 1000, width: 1000, height: 1000 };
    const raw = parts.map(({ node, element, drawn }): BoardTargetCandidate => ({ target_id: element ?? node, node_id: node, ...(element ? { element_id: element } : {}),
      ...describeBoardTarget(sources.board!.nodes[node] as never, element, drawn), world_bounds: box, overlap: 1, distance: 0, z_index: 0 }));
    const targets = withoutPracticeAnswers(raw, sources);
    const source = { source_id: "s", document_id: "d", document_version: 1, bounds: box, checksum: { algorithm: "sha-256", value: "c" } } as InkSelectionSnapshot;
    const boardContext = { boardId: "board", boardRevision: 1, targets };
    const base = { sessionId: "s", turnId: "t", mediaPath: "m", source, contentKind: "geometry" as const, boardContext };
    const boardSummary = buildFollowUpLessonContext(sources, undefined, parts.map(({ node }) => node))!;
    return { targets, raw: JSON.stringify(raw), all: [
      JSON.stringify(buildSelectionClassificationActionArguments(base)),
      JSON.stringify(buildSelectionEnhancementActionArguments({ ...base, learnerRequest: "为什么？", boardSummary })),
      buildSelectionEnhancementTurnContext({ ...base, boardSummary }),
      formatSelectionLessonRequest("请结合这部分内容讲讲", targets),
      buildComposerBoardReferenceContext([{ mediaPath: "m", reference: { id: "r", label: targets[0]!.label ?? "", snapshot: source, contentKind: "geometry", boardContext, contextImage: undefined as never } }]),
      boardSummary,
    ].join("\n") };
  }

  it.each([["tapped", tradingMatSource], ["worked with its slider", tradingMatSliderSource]])("sends no count of a trading mat %s, in any part of any request", (how, source) => {
    const { session, topics, sources } = playEvents([parseCanonicalJsonl(source)]);
    const mat = Object.values(sources().board!.nodes).find((node) => node.kind === "base_ten_trade")!.id;
    if (how === "tapped") {
      for (let i = 0; i < 10; i += 1) expect(session.tapStudentCard(mat, { kind: "gather", place: 0 })).toHaveProperty("operation");
      expect(session.tapStudentCard(mat, { kind: "make", place: 0 })).toHaveProperty("operation");
      session.submitStudentCard(topics[0]!.taskAliases![0]!);
    } else session.changeStudentVariable(topics[0]!.variableAliases![0]!, 7, { control: "slider", input: "touch" });
    expect(session.studentTasks[0]!.status).toBe("succeeded");
    session.submitStudentAnswer(topics[0]!.taskAliases![1]!, "27", "keyboard");
    const values = Object.values(sources().board!.variables!).map((variable) => variable.value);
    expect(values).toEqual([7, 0, 3]);
    const { all, raw, targets } = outgoing(sources(), [{ node: mat, drawn: "tens 3 ones 7" }, { node: mat, element: `${mat}:fragment:ones`, drawn: "7" }]);
    expect(raw).toContain("ones 7");
    expect(all).toContain("How many marbles does Leo have?");
    expect(all).toContain("填过 27，不对");
    expect(targets.map((target) => target.node_id)).toEqual([mat, mat]);
    expect(all).not.toMatch(/ones = |tens = |画面此刻|value_json|ones 7|tens 3|\b37\b|"label":"7"/u);
  });

  it("sends no part of a fraction card that keeps its fraction back, before and after an answer in the wrong form", () => {
    const card = (reveal: boolean, tasks: object[]) => ({ dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "zh-CN", title: "几分之几", goals: ["g"], ...(tasks.length ? { tasks } : {}) },
      steps: [{ key: "s", purpose: "看涂色", beats: [{ key: "b", say: "看。", actions: [write("f", "component", { component: "math/fraction_parts@1", args: { numerator: 7, denominator: 10, reveal } })] }] }], close: { summary: "完成", focus: ["f"] } });
    const ask = { as: "q", anchor: "f", prompt: "涂了几分之几？", availability: { kind: "after_lesson" }, hints: ["数一数"], allowed_operations: [{ kind: "answer_entry" }], completion: { kind: "numeric_answer", answer: "7/10", form: "simplest_fraction" } };
    const { session, topics, sources } = play([card(false, [ask])]);
    const node = topics[0]!.nodeIds![0]!;
    const sent = () => outgoing(sources(), [{ node, drawn: "7/10" }]).all;
    expect(sent()).not.toMatch(/numerator|denominator|7\/10/u);
    session.submitStudentAnswer(topics[0]!.taskAliases![0]!, "14/20", "keyboard");
    expect(sent()).toContain("有一次数值对，写法不合要求");
    expect(sent()).toContain("math/fraction_parts@1");
    expect(sent()).not.toMatch(/numerator|denominator|7\/10|14/u);
    // With no question on it, the switch alone decides: "?" on the card, nothing in the request.
    expect(outgoing(play([card(false, [])]).sources(), [{ node }]).all).not.toMatch(/numerator/u);
    expect(outgoing(play([card(true, [])]).sources(), [{ node }]).all).toContain('numerator\\":7');
  });

  it("keeps an unrevealed fraction card's numbers out of the practice history, by its parameter or the lesson number behind it", () => {
    const lesson = (reveal: boolean) => ({ dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language: "zh-CN", title: "几分之几", goals: ["g"],
        variables: [{ as: "n", initial: 7, min: 0, max: 10, label: "涂色的份数", control: { kind: "slider", step: 1 } }],
        tasks: [
          { as: "drag", prompt: "涂到一半", availability: { kind: "after_lesson" }, hints: ["数一数"], allowed_operations: [{ kind: "variable_change", variable: "n", controls: ["slider"] }], completion: { kind: "expression_target", expression: "n", value: 5, tolerance: 0.1 } },
        ] },
      steps: [{ key: "s", purpose: "看涂色", beats: [{ key: "b", say: "看。", actions: [write("f", "component", { component: "math/fraction_parts@1", args: { numerator: 7, denominator: 10, reveal } })] }] }], close: { summary: "完成", focus: ["f"] } });
    for (const reveal of [false, true]) {
      const { session, topics, sources } = play([lesson(reveal)]);
      const node = topics[0]!.nodeIds![0]!;
      session.changeStudentVariable(topics[0]!.variableAliases![0]!, 8, { control: "slider", input: "touch" });
      // The same practice, worked through the lesson number and through the card's own control.
      const now = sources(), board = structuredClone(now.board!), done = now.studentTasks[0]!, definition = now.taskDefinitions![0]!;
      board.nodes[node]!.content!.bindings = [{ target: "numerator", expression: topics[0]!.variableAliases![0]! }];
      const worked = (allowed_operations: object[]) => outgoing({ ...now, board, studentTasks: [{ ...done, status: "needs_hint", attempts: [{ succeeded: false }] } as never],
        taskDefinitions: [{ ...definition, allowed_operations } as never] }, [{ node }]).all;
      for (const text of [worked(definition.allowed_operations), worked([{ kind: "parameter_change", node, parameter: "numerator" }])]) {
        expect(text).toContain("试过 1 次");
        expect(/现在调到/u.test(text)).toBe(reveal);
        expect(/涂色的份数 = |numerator/u.test(text)).toBe(reveal);
      }
    }
  });

  it("reads lesson numbers in any letter case, and never sends a solved point's place as a selected part", () => {
    const upper = structuredClone(parabola);
    upper.lesson.tasks[0]!.completion.expression = "A";
    Object.assign(upper.steps[1]!.beats[0]!.actions[0]!.content, { bindings: [{ target: "m.x", expression: "A" }, { target: "m.y", expression: "(A-3)^2+1" }] });
    const { session, topics, sources } = play([upper]);
    const plot = Object.values(sources().board!.nodes).find((node) => node.kind === "plot")! as unknown as { id: string; content: { points: Array<{ id: string }>; curves: Array<{ id: string }> } };
    const sent = () => outgoing(sources(), [{ node: plot.id }, { node: plot.id, element: plot.content.points[0]!.id }, { node: plot.id, element: plot.content.curves[0]!.id }]);
    const slide = (value: number) => session.changeStudentVariable(topics[0]!.variableAliases![0]!, value, { control: "slider", input: "touch" });
    slide(2);
    expect(sent().targets[1]!.value).toEqual({ x: 2, y: 2 });
    slide(3);
    expect(sent().raw).toContain('"x":3,"y":1');
    expect(sent().all).toContain("已做对");
    expect(sent().all).not.toMatch(/\\"x\\":|"x":3|P = \(|点的横坐标 = /u);
    // It still says which part was selected, and the curve's formula, which the lesson wrote.
    expect(sent().targets.map(({ label, value }) => ({ label, value }))).toEqual([{ label: "抛物线", value: undefined }, { label: "P", value: undefined }, { label: "y = (x-3)^2+1", value: { expression: "(x-3)^2+1" } }]);
  });

  it("does not send a number a binding wrote as a part's label", () => {
    const { sources } = play([parabola]);
    const full = sources();
    const [alias] = full.outline[0]!.variableAliases!;
    const id = full.outline[0]!.nodeIds![0]!;
    const node = { id, kind: "geometry", content: { title: "圆", circles: [{ id: "c", center: [0, 0], radius: 3, label: "r = 3" }, { id: "d", center: [0, 0], radius: 5, label: "大圆" }],
      bindings: [{ target: "c.radius", expression: alias, label: { prefix: "r = ", precision: 0 } }] } };
    const board = { ...full.board!, nodes: { [id]: node }, variables: { [alias!]: { ...full.board!.variables![alias!]!, value: 3 } } };
    const { targets, all } = outgoing({ ...full, board } as never, [{ node: id }, { node: id, element: "c" }, { node: id, element: "d" }]);
    expect(targets.map(({ label }) => label)).toEqual(["圆", undefined, "大圆"]);
    expect(all).not.toMatch(/r = |radius/u);
  });

  it("adds nothing for an empty board", () => {
    expect(buildFollowUpLessonContext({ outline: [], reflections: [], studentTasks: [], cursor: 0, settled: true })).toBeUndefined();
  });
});
