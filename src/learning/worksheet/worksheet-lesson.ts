import { describeWorksheetDiagram } from "../../../services/learning-history/worksheet-request.mjs";
import { tr } from "@/i18n";
import { clip } from "../clip-text";
import { answerLine, type WorksheetItem, type WorksheetItemResult } from "./worksheet-contract";

export const SELECTION_LESSON_ACTION = "learning.lesson.generate-from-selection";

/** Octos rejects these during action lookup or binding, before any job can start.
 * The bridge preserves the RPC prefix in the translated error message. */
export function scratchActionUnavailable(error: Error): boolean {
  const message = error.message.replace(/^rpc-error\[-32602\] /u, "");
  const action = `skill action '${SELECTION_LESSON_ACTION}' is `;
  return message === action + "not available in this session"
    || message === action + "no longer bound to its declaring plugin tool"
    || message.startsWith(action + "bound to unavailable tool '")
    || error.message === "rpc-error[-32004] method not supported by this server: skill/action/invoke";
}

/** What a question is called in a sentence: 第 3 题, or by its label when that is more than a number. */
export const questionName = (item: WorksheetItem): string => /^\d+$/u.test(item.label) ? tr("第 {{v0}} 题", { v0: item.label }) : `“${item.label}”`;
/** The request as the learner would say it, shown on the board as their question. It never carries an answer. */
export const worksheetLessonRequest = (item: WorksheetItem): string => tr("请讲解练习{{v0}}：{{v1}}", { v0: questionName(item), v1: clip(item.prompt, 240) });

/**
 * What the lesson is told besides the request: the question, what this learner answered and how it was marked. The
 * written explanation, which names the answer, is not passed on; the lesson works the question out itself.
 */
export function worksheetLessonContext(item: WorksheetItem, result: WorksheetItemResult, choices: Readonly<Record<string, string>>,
  options?: { hasScratchImage?: boolean }): string {
  const chosen = item.kind === "choice" ? item.choices.find((choice) => choice.choice_id === choices[item.item_id])?.text : answerLine(item, result);
  const grade = result.status === "correct" ? tr("批改结果：正确。")
    : result.status !== "incorrect" ? undefined
    : options?.hasScratchImage ? tr("批改结果：不正确。") : tr("批改结果：不正确。请从学生的答案入手，讲清楚哪里想错了。");
  const guidance = !options?.hasScratchImage ? undefined
    : result.status === "incorrect" ? tr("附图是学生的草稿，若有作答区，其中写的是最终答案。请先看草稿中的步骤和图示，肯定做对的部分，再指出具体哪一步算错了或推理有误，并讲清原因。")
    : result.status === "correct" ? tr("附图是学生的草稿。请结合草稿肯定学生做对的具体步骤，也可以介绍更简便的验算方法或解题技巧。")
    : tr("请先看附图中学生的草稿，再结合学生的思路一步步讲解这道题。");
  return [
    tr("学生刚做完一份练习，现在问的是其中一题。"),
    tr("题目：{{v0}}", { v0: clip(item.prompt, 400) }),
    ...(item.diagram ? [tr("题图数据：{{v0}}", { v0: describeWorksheetDiagram(item.diagram) })] : []),
    ...(item.kind === "choice" ? [tr("选项：{{v0}}", { v0: item.choices.map((choice) => choice.text).join("；") })] : []),
    chosen ? tr("学生的答案：{{v0}}", { v0: clip(chosen, 64) }) : tr("学生没有作答。"),
    ...(grade ? [grade] : []),
    ...(guidance ? [guidance] : []),
  ].join("\n");
}
