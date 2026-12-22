import { tr } from "@/i18n";
import {
  checkComponentAnswer, checkNumericAnswer, componentTargetMet, evaluateMathExpression, numericRowBlankCompletion, numericRowBlanks,
  type AuthoringStudentTask, type ComponentCardState, type SemanticBoardState,
} from "octos-lesson-language";
import type { StudentTaskSnapshot } from "octos-lesson-language/web-runtime";

import { clip, cutText } from "./clip-text";
import type { OllLessonOutlineTopic } from "./oll/use-oll-lesson-runtime";

const MAX_DETAIL_CHARS = 1800;
const MAX_QUESTION_CHARS = 240;
const MAX_SELECTED_CHARS = 400;
const MAX_TAKEAWAY_CHARS = 240;
const MAX_FIGURES_CHARS = 480;
const MAX_BOARD_CHARS = 900;
const MAX_TASKS = 3;
const MAX_WRONG_ANSWERS = 4;
const MAX_POINTS = 6;

type Content = Record<string, unknown>;
type BoardNode = { kind?: unknown; hidden?: unknown; content?: Content };

export interface LessonDetailSources {
  outline: readonly OllLessonOutlineTopic[];
  studentTasks: readonly StudentTaskSnapshot[];
  cursor: number;
  board?: SemanticBoardState | null;
  /** The practice as authored: which slider or card control a task asks the learner to work. */
  taskDefinitions?: readonly AuthoringStudentTask[];
  /** What the learner asked for each lesson, by the lesson's `questionId`. */
  questions?: ReadonlyMap<string, string>;
}

const words = (value: unknown) => typeof value === "string" ? value.trim() : "";
const records = (value: unknown): Content[] =>
  Array.isArray(value) ? value.filter((item): item is Content => Boolean(item) && typeof item === "object") : [];
const round = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? String(Number(value.toFixed(3))) : "";

function visibleNode(board: SemanticBoardState | null | undefined, id: string): { kind: string; content: Content } | undefined {
  const node = board?.nodes[id] as BoardNode | undefined;
  return node && node.hidden !== true && node.content ? { kind: String(node.kind ?? ""), content: node.content } : undefined;
}

/** What one card says in writing: a formula, or a note's title, text and items (a figure, only its title). */
export function cardWriting(board: SemanticBoardState | null | undefined, id: string): string {
  const node = visibleNode(board, id);
  if (!node) return "";
  const { latex, text, title, items } = node.content;
  if (node.kind === "math" && typeof latex === "string") return latex;
  return [title, text, ...(Array.isArray(items) ? items : [])].map(words).filter(Boolean).join(" ");
}

const FIGURES = new Set(["plot", "geometry", "component", "scene3d", "diagram", "image"]);

const written = (board: SemanticBoardState | null | undefined, id: string) =>
  FIGURES.has(visibleNode(board, id)?.kind ?? "") ? "" : cardWriting(board, id);

/** The sliders and cards that show a practice question's answer as they stand: their values are never written down. */
interface Solved { variables: ReadonlySet<string>; cards: ReadonlySet<string> }

/** Whether the board now shows what the task asks for; one that cannot be checked counts as shown. */
function shows(check: () => boolean): boolean {
  try { return check(); } catch { return true; }
}

function solvedOnBoard(board: SemanticBoardState | null | undefined, definitions: readonly AuthoringStudentTask[]): Solved {
  const variables = new Set<string>(), cards = new Set<string>();
  const values = Object.fromEntries(Object.entries(board?.variables ?? {}).map(([alias, variable]) => [alias, variable.value]));
  for (const { completion, allowed_operations } of definitions) {
    if (completion.kind === "expression_target") {
      if (shows(() => Math.abs(evaluateMathExpression(completion.expression, values) - completion.value) <= completion.tolerance)) {
        for (const operation of allowed_operations) if (operation.kind === "variable_change") variables.add(operation.variable);
      }
    } else if (completion.kind === "component_answer") {
      // Held back while its question is open, and written on the card again once it is answered.
      cards.add(completion.node);
    } else if (completion.kind === "component_target") {
      const card = visibleNode(board, completion.node)?.content;
      if (card && shows(() => componentTargetMet(card as unknown as ComponentCardState, completion.parameter, completion.value))) cards.add(completion.node);
    }
  }
  return { variables, cards };
}

/** Whether a figure's numbers are worked out from a slider that stands at a practice question's answer. */
const followsSolved = (content: Content, solved: Solved) => records(content.bindings).some((binding) =>
  (words(binding.expression).match(/[A-Za-z_]\w*/g) ?? []).some((name) => solved.variables.has(name)));

/** What a figure shows now: its curves and points, or a component card's parameters with the learner's values in them.
 * One that shows a practice question's answer is described without its numbers. */
function figureNow(board: SemanticBoardState | null | undefined, id: string, solved: Solved): string {
  const node = visibleNode(board, id);
  if (!node || !FIGURES.has(node.kind)) return "";
  const { content } = node;
  const name = words(content.title) || words(content.label) || words(content.caption);
  if (node.kind === "component") {
    // While a card holds back the value it asks for, its parameters would give that value away.
    const args = content.answering || !content.args || solved.cards.has(id) || followsSolved(content, solved) ? "" : JSON.stringify(content.args);
    return [name, words(content.component), args && clip(args, 240)].filter(Boolean).join(" ");
  }
  const curves = records(content.curves).map((curve) => words(curve.label) || words(curve.expression));
  if (followsSolved(content, solved)) return `${name || node.kind}：${curves.join("，")}`.replace(/：$/u, "");
  const points = records(content.points).slice(0, MAX_POINTS).flatMap((point) => {
    const x = round(point.x), y = round(point.y);
    return x && y && words(point.label) ? [`${words(point.label)} = (${x}, ${y})`] : [];
  });
  // A circle's label usually writes its equation or radius already.
  const circles = records(content.circles).map((circle) => words(circle.label).includes("=") ? words(circle.label) : `r = ${round(circle.radius)}`);
  return `${name || node.kind}：${[...curves, ...points, ...circles].join("，")}`.replace(/：$/u, "");
}

/** What was wrong in one failed attempt, judged as OLL judges it: only the blanks that were wrong, never one that was
 * right, or right but not in the form asked for ("14/20" for 7/10). What cannot be judged is left out. */
function wrongAnswer(attempt: StudentTaskSnapshot["attempts"][number], completion: AuthoringStudentTask["completion"] | undefined): { text?: string; form?: boolean } {
  try {
    if (completion?.kind === "numeric_row" && attempt.answers) {
      const blanks = numericRowBlanks(completion).map(numericRowBlankCompletion);
      const typed = numericRowBlanks(completion).map((blank) => attempt.answers![blank.as] ?? "");
      // Also left out: a blank's right answer typed into another blank.
      const isAnswer = (answer: string) => blanks.some((blank) => { const check = checkNumericAnswer(blank, answer); return check.readable && (check.succeeded || check.reason === "form"); });
      const checks = blanks.map((blank, index) => checkNumericAnswer(blank, typed[index]!));
      return {
        text: typed.filter((answer) => answer.trim() && !isAnswer(answer)).map((answer) => clip(answer, 40)).join(" / "),
        form: checks.every((check) => check.readable && (check.succeeded || check.reason === "form")),
      };
    }
    if (attempt.answer === undefined) return {};
    const check = completion?.kind === "numeric_answer" ? checkNumericAnswer(completion, attempt.answer)
      : completion?.kind === "component_answer" && completion.answer !== undefined ? checkComponentAnswer({ answer: completion.answer, form: completion.form ?? "number" }, attempt.answer)
        : undefined;
    if (!check?.readable || check.succeeded) return {};
    return check.reason === "form" ? { form: true } : { text: clip(attempt.answer, 40) };
  } catch { return {}; }
}

/** What the learner did on one task: what they got wrong or set, and the hints they opened. Never the right answer. */
function practiceDone(task: StudentTaskSnapshot, definition: AuthoringStudentTask | undefined, board: SemanticBoardState | null | undefined, solved: Solved): string {
  const failed = task.attempts.filter((attempt) => !attempt.succeeded).map((attempt) => wrongAnswer(attempt, definition?.completion));
  const wrong = [...new Set(failed.flatMap(({ text }) => text ? [text] : []))].slice(-MAX_WRONG_ANSWERS).join("、");
  const parts: string[] = [];
  if (wrong) parts.push(definition?.completion.kind === "numeric_row" ? tr("填错的空填过 {{v0}}", { v0: wrong }) : tr("填过 {{v0}}，不对", { v0: wrong }));
  else if (task.attempts.length) parts.push(tr("试过 {{v0}} 次", { v0: task.attempts.length }));
  if (failed.some(({ form }) => form)) parts.push(tr("有一次数值对，写法不合要求"));
  if (task.status !== "succeeded" && task.attempts.length) {
    const now = (definition?.allowed_operations ?? []).flatMap((operation) => {
      if (operation.kind === "variable_change") {
        const variable = board?.variables?.[operation.variable];
        return variable && !solved.variables.has(operation.variable) ? [`${variable.label ?? operation.variable} = ${round(variable.value)}${variable.unit ?? ""}`] : [];
      }
      if (operation.kind === "parameter_change") {
        const args = solved.cards.has(operation.node) ? undefined : visibleNode(board, operation.node)?.content.args as Content | undefined;
        const value = args?.[operation.parameter];
        return ["number", "string", "boolean"].includes(typeof value) ? [`${operation.parameter} = ${String(value)}`] : [];
      }
      return [];
    });
    if (now.length) parts.push(tr("现在调到 {{v0}}", { v0: now.join("，") }));
  }
  if (task.status === "succeeded") parts.push(tr("已做对"));
  else if (!wrong) parts.push(tr("还没做对"));
  const hint = task.hints_revealed ? task.hints[Math.min(task.hints_revealed, task.hints.length) - 1] : undefined;
  if (hint) parts.push(tr("看过 {{v0}} 条提示，最近一条：{{v1}}", { v0: task.hints_revealed, v1: clip(hint, 100) }));
  return `- ${clip(task.prompt, 120)}：${parts.join("；")}`;
}

/** The lesson the learner is asking about: the one that drew what they selected, or the one named, else the latest. */
function askedLesson(seen: readonly OllLessonOutlineTopic[], topicId: string | undefined, nodeIds: readonly string[]) {
  const owner = [...seen].reverse().find((topic) => nodeIds.some((id) => topic.nodeIds?.includes(id)));
  return owner ?? (topicId === undefined ? seen.at(-1) : seen.find((topic) => topic.id === topicId));
}

/**
 * The lesson a follow-up is about, closely enough to go on from it: what the learner asked, what they selected, how
 * their practice went, its takeaway, its figures as they stand now, and its board step by step ("the second step").
 * Only the lesson request gets this; the admission gate reads the shorter list (`buildCurrentLessonContext`).
 */
export function buildLessonDetail(
  { outline, studentTasks, cursor, board, taskDefinitions, questions }: LessonDetailSources,
  { topicId, nodeIds = [] }: { topicId?: string; nodeIds?: readonly string[] } = {},
): string | undefined {
  const seen = outline.filter((topic) => topic.steps.some((step) => step.start_cursor < cursor));
  const lesson = askedLesson(seen, topicId, nodeIds);
  if (!lesson) return undefined;
  const solved = solvedOnBoard(board, taskDefinitions ?? []);
  const lines: string[] = [];
  const question = lesson.questionId ? questions?.get(lesson.questionId) : undefined;
  if (question?.trim()) lines.push(tr("学生当时问的：{{v0}}", { v0: clip(question, MAX_QUESTION_CHARS) }));

  const selected = [...new Set(nodeIds)].map((id) => written(board, id) || figureNow(board, id, solved)).filter(Boolean);
  if (selected.length) lines.push(tr("学生选中的内容：{{v0}}", { v0: clip(selected.join("；"), MAX_SELECTED_CHARS) }));

  // Only this lesson's practice: a board with one lesson owns every task.
  const practice = studentTasks.filter((task) => (outline.length === 1 || lesson.taskAliases?.includes(task.task_id))
    && task.prompt.trim() && (task.attempts.length > 0 || task.hints_revealed > 0)).slice(0, MAX_TASKS)
    .map((task) => practiceDone(task, taskDefinitions?.find((definition) => definition.as === task.task_id), board, solved));
  if (practice.length) lines.push(`${tr("学生的练习作答（没有附正确答案）：")}\n${practice.join("\n")}`);

  const ended = cursor >= (lesson.steps.at(-1)?.end_cursor ?? Infinity);
  const takeaway = ended ? (lesson.closeFocus ?? []).map((id) => written(board, id)).filter(Boolean) : [];
  if (takeaway.length) lines.push(tr("这节课的结论：{{v0}}", { v0: clip(takeaway.join("；"), MAX_TAKEAWAY_CHARS) }));

  const values = (lesson.variableAliases ?? []).flatMap((alias) => {
    const variable = board?.variables?.[alias];
    return variable?.label && !solved.variables.has(alias) ? [`${variable.label} = ${round(variable.value)}${variable.unit ?? ""}`] : [];
  });
  const figures = (lesson.nodeIds ?? []).map((id) => figureNow(board, id, solved)).filter(Boolean);
  if (values.length || figures.length) lines.push(tr("画面此刻：{{v0}}", { v0: clip([...values, ...figures].join("；"), MAX_FIGURES_CHARS) }));

  // Each step gets an even share, so a long first step cannot push a later one out.
  const steps = lesson.steps.flatMap((step, index) => {
    if (step.start_cursor >= cursor) return [];
    const cards = (lesson.nodeIds ?? []).filter((id) => lesson.nodeSections?.[id] === step.id).map((id) => written(board, id)).filter(Boolean);
    return cards.length ? [{ name: tr("第 {{v0}} 步", { v0: index + 1 }), title: clip(step.title, 40), cards }] : [];
  });
  if (steps.length) {
    const share = Math.floor(MAX_BOARD_CHARS / steps.length);
    lines.push(`${tr("这节课的板书，按步骤：")}\n${steps.map((step) => `${step.name}（${step.title}）：${clip(step.cards.join("；"), share)}`).join("\n")}`);
  }
  if (!lines.length) return undefined;
  const text = `${tr("学生接着问的这节课：{{v0}}", { v0: clip(lesson.title, 80) })}\n${lines.join("\n")}`;
  return text.length > MAX_DETAIL_CHARS ? `${cutText(text, MAX_DETAIL_CHARS - 1)}…` : text;
}
