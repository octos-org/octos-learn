import { tr } from "@/i18n";
import type { SemanticBoardState } from "octos-lesson-language";
import type { ReflectionSnapshot } from "octos-lesson-language/web-runtime";

import { clip, cutText } from "./clip-text";
import { buildLessonDetail, cardWriting, type LessonDetailSources } from "./lesson-context-detail";
import { visibleReflections } from "./oll/visible-reflections";

const MAX_TOPICS = 3;
const MAX_CHARS = 1800;

export interface CurrentLessonSources extends LessonDetailSources {
  reflections: readonly ReflectionSnapshot[];
  /** Whether the newest lesson has finished arriving. */
  settled: boolean;
}

/** The thinking question a learner asked about from its card: the lesson that posed it, and the question itself. */
export interface ReflectionFocus {
  topicId: string;
  reflectionId: string;
  prompt: string;
}

// The focused lesson's share of the budget; the rest goes to the latest lessons, as for any request.
const MAX_FOCUS_CHARS = 1100;
const MAX_CARD_CHARS = 600;
const MAX_STEPS_CHARS = 240;

/** What a lesson wrote on the board and still shows: its formulas and notes, in board order. */
function boardWriting(board: SemanticBoardState | null | undefined, nodeIds: readonly string[] | undefined): string[] {
  return (nodeIds ?? []).map((id) => cardWriting(board, id)).filter(Boolean);
}

/** What this board has just taught, as the learner saw it: the latest lessons
 * (newest first) with their sections, the thinking questions already shown and
 * their practice. Sent as `current_lesson` and to the admission gate so that
 * "the reflection question" or "that problem" can be resolved; long-term memory
 * never holds lesson content. Whole lessons are left out, oldest first, to stay
 * within the limit. Asked from a thinking question's card (`focus`), the lesson
 * that posed it comes first, whatever its age. `boardFollows`: that lesson's
 * board is sent after this text, so it is not repeated here. */
export function buildCurrentLessonContext({ outline, reflections, studentTasks, cursor, settled, board }: CurrentLessonSources, focus?: ReflectionFocus, boardFollows = false): string | undefined {
  // Only what has played so far: a lesson still arriving lists the steps seen.
  const seen = outline.flatMap((topic) => {
    const steps = topic.steps.filter((step) => step.start_cursor < cursor);
    return steps.length ? [{ ...topic, steps }] : [];
  });
  // Asked from a card, the question is always sent, even with no lesson left to tie it to.
  if (!seen.length && !focus) return undefined;
  const shown = visibleReflections(reflections, outline, cursor, settled);
  const header = tr("本白板刚讲过的内容（学生看得到）：");
  let text = header;
  // Asked from a thinking question's card: the lesson that posed it comes first, however old, with what it taught and
  // wrote; then the latest other lessons. Its source not found, the question stands alone, tied to no other lesson.
  let recent = seen;
  if (focus) {
    const selected = shown.find((reflection) => reflection.id === focus.reflectionId && reflection.topic.id === focus.topicId);
    const source = selected ? seen.find((topic) => topic.id === focus.topicId) : undefined;
    const question = clip(selected?.prompt ?? focus.prompt, 240);
    const lines = source ? [
      tr("学生问的是这节课的思考题：{{v0}}", { v0: clip(source.title, 80) }),
      selected?.answer === undefined
        ? tr("这道思考题：{{v0}}（没有参考答案）", { v0: question })
        : tr("这道思考题：{{v0}}（参考答案：{{v1}}）", { v0: question, v1: clip(selected.answer, 240) }),
      ...(() => {
        const steps = source.steps.map((step) => clip(step.title, 40)).filter(Boolean);
        return steps.length ? [tr("这节课讲过：{{v0}}", { v0: clip(steps.join("；"), MAX_STEPS_CHARS) })] : [];
      })(),
      ...(() => {
        const cards = boardFollows ? [] : boardWriting(board, source.nodeIds);
        return cards.length ? [tr("这节课的板书：{{v0}}", { v0: clip(cards.join("；"), MAX_CARD_CHARS) })] : [];
      })(),
    ] : [tr("学生问的思考题：{{v0}}（找不到它出自哪节课，没有那节课的内容）", { v0: question })];
    const block = `\n${lines.join("\n")}`;
    text += block.length > MAX_FOCUS_CHARS ? `${cutText(block, MAX_FOCUS_CHARS - 1)}…` : block;
    if (source) recent = seen.filter((topic) => topic.id !== source.id);
  }
  const othersHeader = focus && recent.length ? `\n\n${tr("白板上其他最近的课：")}` : "";
  const beforeOthers = text.length;
  text += othersHeader;
  for (const [index, topic] of recent.slice(-MAX_TOPICS).reverse().entries()) {
    const lines = [`${index === 0 ? tr("最近一节课") : tr("更早的课")}：${clip(topic.title, 80)}`];
    // Thinking questions and practice first, so a long step list cannot push them out.
    const own = shown.filter((reflection) => reflection.topic.id === topic.id);
    // A question with no reference answer is listed as such: no answer is supplied for it.
    own.forEach((reflection, n) => lines.push(reflection.answer === undefined
      ? tr("课后思考题{{v0}}：{{v1}}（没有参考答案）", { v0: own.length > 1 ? ` ${n + 1}` : "", v1: clip(reflection.prompt, 240) })
      : tr("课后思考题{{v0}}：{{v1}}（参考答案：{{v2}}）", { v0: own.length > 1 ? ` ${n + 1}` : "", v1: clip(reflection.prompt, 240), v2: clip(reflection.answer, 240) })));
    // A board with one lesson owns every task; otherwise a task belongs to the
    // lesson that declared it. Practice already begun stays listed.
    const tasks = studentTasks.filter((task) => (task.available || task.status !== "not_started") && task.prompt.trim()
      && (outline.length === 1 || topic.taskAliases?.includes(task.task_id)));
    if (tasks.length) lines.push(tr("练习：{{v0}}", { v0: tasks.map((task) => `${clip(task.prompt, 120)}（${task.status === "succeeded" ? tr("已做对") : tr("未完成")}）`).join("；") }));
    const steps = topic.steps.map((step) => clip(step.title, 40)).filter(Boolean);
    if (steps.length) lines.push(tr("讲过：{{v0}}", { v0: steps.join("；") }));
    const block = `\n${index === 0 ? "" : "\n"}${lines.join("\n")}`;
    if ((index > 0 || focus) && text.length + block.length > MAX_CHARS) break;
    text += block;
  }
  // No other lesson fitted: no heading for them.
  if (othersHeader && text.length === beforeOthers + othersHeader.length) text = text.slice(0, beforeOthers);
  return text.length > MAX_CHARS ? `${cutText(text, MAX_CHARS - 1)}…` : text;
}

/** What the lesson request receives as `current_lesson`: the list above, unchanged, then the lesson the learner is asking
 * about in detail (`buildLessonDetail`): the one that drew what they selected, or posed the thinking question, else the
 * latest. The detail has its own limit, so it never pushes a listed lesson out. */
export function buildFollowUpLessonContext(sources: CurrentLessonSources, focus?: ReflectionFocus, nodeIds?: readonly string[]): string | undefined {
  const detail = buildLessonDetail(sources, { topicId: focus?.topicId, nodeIds });
  const listed = buildCurrentLessonContext(sources, focus, Boolean(detail));
  return [listed, detail].filter(Boolean).join("\n\n") || undefined;
}
