import { describe, expect, it } from "vitest";
import { tr } from "@/i18n";

import { buildCurrentLessonContext } from "./current-lesson-context";

const topic = (id: string, title: string, nodeIds: string[], steps: string[], start: number, taskAliases: string[] = []) => ({
  id, title, nodeIds, taskAliases,
  steps: steps.map((stepTitle, index) => ({ id: `${id}-${index}`, title: stepTitle, event_index: index, start_cursor: start + index, end_cursor: start + index + 1, focus_targets: [], beats: [] })),
});
const task = (task_id: string, prompt: string, succeeded = false) => ({ task_id, status: succeeded ? "succeeded" as const : "in_progress" as const, hints_revealed: 0, attempts: [], available: true, prompt, hints: [] });
const outline = [topic("a", "三位数除以两位数", ["n1"], ["试商"], 0, ["ta"]), topic("b", "用整百数估算商", ["n2"], ["把除数看作整百数", "估算再调整"], 1, ["tb"])];

it("describes the latest lessons on the board, newest first, with the thinking questions shown and each lesson's own practice", () => {
  const text = buildCurrentLessonContext({
    outline,
    reflections: [
      { id: "r1", prompt: "如果除数是23，不方便看作整百数，怎样估算商？", answer: "把23看作20来估", anchor: "n2", available: true },
      { id: "r0", prompt: "试商时商太大怎么办？", answer: "调小一", anchor: "n1", available: false },
    ],
    studentTasks: [task("tb", "估算 612 ÷ 98", true), task("ta", "计算 756 ÷ 27")],
    cursor: 3,
    settled: true,
  })!;
  expect(text.indexOf("最近一节课：用整百数估算商")).toBeLessThan(text.indexOf("更早的课：三位数除以两位数"));
  expect(text).toContain("讲过：把除数看作整百数；估算再调整");
  expect(text).toContain("课后思考题：如果除数是23，不方便看作整百数，怎样估算商？（参考答案：把23看作20来估）");
  const [latest, earlier] = text.split("更早的课");
  expect(latest).toContain("练习：估算 612 ÷ 98（已做对）");
  expect(earlier).toContain("练习：计算 756 ÷ 27（未完成）");
  // The earlier lesson has played to its end, so its question is open too.
  expect(earlier).toContain("试商时商太大怎么办？");
});

it("leaves out a thinking question the learner has not been shown yet", () => {
  const text = buildCurrentLessonContext({
    outline,
    reflections: [{ id: "r1", prompt: "如果除数是23，怎样估算商？", answer: "把23看作20", anchor: "n2", available: false }],
    studentTasks: [],
    cursor: 3,
    // The newest lesson is still arriving, so it has not ended yet.
    settled: false,
  })!;
  expect(text).not.toContain("除数是23");
});

it("lists only the steps already played, and nothing before the first one starts", () => {
  const playing = buildCurrentLessonContext({ outline, reflections: [], studentTasks: [], cursor: 2, settled: false })!;
  expect(playing).toContain("讲过：把除数看作整百数");
  expect(playing).not.toContain("估算再调整");
  expect(buildCurrentLessonContext({ outline, reflections: [], studentTasks: [], cursor: 0, settled: false })).toBeUndefined();
});

it("sends nothing for an empty board, and drops whole older lessons to stay short", () => {
  expect(buildCurrentLessonContext({ outline: [], reflections: [], studentTasks: [], cursor: 0, settled: true })).toBeUndefined();
  const long = (id: string) => topic(id, `课${id}`, [id], Array.from({ length: 90 }, (_, i) => `第${i}步的标题`), 0);
  // All three lessons have played to the end.
  const text = buildCurrentLessonContext({ outline: [long("x"), long("y"), long("z")], reflections: [], studentTasks: [], cursor: 1000, settled: true })!;
  expect(text.length).toBeLessThanOrEqual(1800);
  expect(text).toContain("最近一节课：课z");
  expect(text).not.toContain("课x");
});

it("lists a thinking question with no reference answer as having none, and supplies no answer for it", () => {
  const text = buildCurrentLessonContext({
    outline,
    reflections: [
      { id: "open", prompt: "为什么把除数看作整百数，商会偏大还是偏小？说说你的理由。", anchor: "n2", available: true },
      { id: "answered", prompt: "如果除数是23，怎样估算商？", answer: "把23看作20", anchor: "n2", available: true },
    ],
    studentTasks: [],
    cursor: 3,
    settled: true,
  })!;
  expect(text).toContain("课后思考题 1：为什么把除数看作整百数，商会偏大还是偏小？说说你的理由。（没有参考答案）");
  expect(text).toContain("课后思考题 2：如果除数是23，怎样估算商？（参考答案：把23看作20）");
  expect(text).not.toContain("undefined");
  expect(text.match(/参考答案：/g)).toHaveLength(1);
});

describe("asked from a thinking question's card", () => {
  // Four finished lessons on one board, each with its own cards; the first and the fourth ask the same question.
  const same = "如果把这个条件去掉，结论还成立吗？";
  const four = [
    topic("t1", "等腰三角形两底角相等", ["c1"], ["已知 AB = AC", "作底边上的中线 AD", "证明 △ABD ≌ △ACD"], 0),
    topic("t2", "一次函数的图像", ["c2"], ["列表描点", "连线"], 3),
    topic("t3", "分数的加法", ["c3"], ["通分"], 5),
    topic("t4", "平行四边形的对角线", ["c4"], ["已知 ABCD 是平行四边形", "证明对角线互相平分"], 6),
  ];
  const board = { board_id: "b", revision: 9, connections: {}, groups: {}, nodes: {
    c1: { id: "c1", kind: "math", content: { latex: "AB = AC \\Rightarrow \\angle B = \\angle C" } },
    c2: { id: "c2", kind: "math", content: { latex: "y = 2x + 1" } },
    c3: { id: "c3", kind: "note", content: { title: "通分", items: ["1/2 + 1/3 = 3/6 + 2/6"] } },
    c4: { id: "c4", kind: "math", content: { latex: "AO = OC,\\ BO = OD" } },
  } } as never;
  const reflections = [
    { id: "r1", prompt: same, anchor: "c1", available: true },
    { id: "r4", prompt: same, anchor: "c4", available: true },
    { id: "r2", prompt: "斜率变成负数，图像会怎样？", anchor: "c2", available: true },
  ];
  const sources = { outline: four, reflections, studentTasks: [], cursor: 99, settled: true, board };

  it("puts the earliest lesson first, with the question, what it taught and its cards, and keeps recent lessons after it", () => {
    const text = buildCurrentLessonContext(sources, { topicId: "t1", reflectionId: "r1", prompt: same })!;
    const head = text.slice(0, text.indexOf(tr("白板上其他最近的课：")));
    expect(head).toContain("学生问的是这节课的思考题：等腰三角形两底角相等");
    expect(head).toContain(`这道思考题：${same}（没有参考答案）`);
    expect(head).toContain("这节课讲过：已知 AB = AC；作底边上的中线 AD；证明 △ABD ≌ △ACD");
    expect(head).toContain("这节课的板书：AB = AC \\Rightarrow \\angle B = \\angle C");
    expect(head).not.toContain("平行四边形");
    // Without the card, the same board lists only the latest three lessons: the first one is not there at all.
    expect(buildCurrentLessonContext(sources)).not.toContain("等腰三角形两底角相等");
    expect(text).toContain("平行四边形的对角线");
    expect(text.length).toBeLessThanOrEqual(1800);
  });

  it("tells two cards with the same words apart by their lesson", () => {
    const first = buildCurrentLessonContext(sources, { topicId: "t1", reflectionId: "r1", prompt: same })!;
    const fourth = buildCurrentLessonContext(sources, { topicId: "t4", reflectionId: "r4", prompt: same })!;
    expect(first.split("\n")[1]).toBe("学生问的是这节课的思考题：等腰三角形两底角相等");
    expect(fourth.split("\n")[1]).toBe("学生问的是这节课的思考题：平行四边形的对角线");
    expect(fourth).toContain("这节课的板书：AO = OC,\\ BO = OD");
    // The focused lesson is not listed twice.
    expect(fourth.match(/平行四边形的对角线/g)).toHaveLength(1);
  });

  it("keeps the focused lesson within its share and the whole within the limit when the board says a lot", () => {
    const long = (id: string, start: number) => topic(id, `很长的一课 ${id} ${"标题".repeat(40)}`, [`n${id}`], Array.from({ length: 30 }, (_, i) => `第 ${i + 1} 步 ${"讲解".repeat(15)}`), start);
    const many = [long("a", 0), long("b", 30), long("c", 60), long("d", 90), long("e", 120)];
    const bigBoard = { board_id: "b", revision: 1, connections: {}, groups: {}, nodes: Object.fromEntries(many.map((each) => [`n${each.id}`, { id: `n${each.id}`, kind: "math", content: { latex: "x^2 + ".repeat(200) } }])) } as never;
    const text = buildCurrentLessonContext({ outline: many, reflections: [{ id: "q", prompt: "条件改了会怎样？", anchor: "na", available: true }], studentTasks: [], cursor: 999, settled: true, board: bigBoard },
      { topicId: "a", reflectionId: "q", prompt: "条件改了会怎样？" })!;
    expect(text.length).toBeLessThanOrEqual(1800);
    expect(text).toContain("学生问的是这节课的思考题：很长的一课 a");
    expect(text).toContain("这道思考题：条件改了会怎样？（没有参考答案）");
  });

  it("keeps the question but ties it to no lesson when its lesson cannot be found", () => {
    const text = buildCurrentLessonContext(sources, { topicId: "gone", reflectionId: "r9", prompt: "这个结论还对吗？" })!;
    expect(text.split("\n")[1]).toBe("学生问的思考题：这个结论还对吗？（找不到它出自哪节课，没有那节课的内容）");
    expect(text).not.toContain("学生问的是这节课的思考题");
    // The recent lessons follow as context only, not as the question's source.
    expect(text).toContain(tr("白板上其他最近的课："));
  });
});
