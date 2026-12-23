import { tr } from "@/i18n";
import { clip } from "../clip-text";
import { answerLine, type WorksheetItem, type WorksheetItemResult } from "./worksheet-contract";

/** What a question is called in a sentence: 第 3 题, or by its label when that is more than a number. */
export const questionName = (item: WorksheetItem): string => /^\d+$/u.test(item.label) ? tr("第 {{v0}} 题", { v0: item.label }) : `“${item.label}”`;
/** The request as the learner would say it, shown on the board as their question. It never carries an answer. */
export const worksheetLessonRequest = (item: WorksheetItem): string => tr("请讲解练习{{v0}}：{{v1}}", { v0: questionName(item), v1: clip(item.prompt, 240) });

/**
 * What the lesson is told besides the request: the question, what this learner answered and how it was marked. The
 * written explanation, which names the answer, is not passed on; the lesson works the question out itself.
 */
export function worksheetLessonContext(item: WorksheetItem, result: WorksheetItemResult, choices: Readonly<Record<string, string>>): string {
  const chosen = item.kind === "choice" ? item.choices.find((choice) => choice.choice_id === choices[item.item_id])?.text : answerLine(item, result);
  return [
    tr("学生刚做完一份练习，现在问的是其中一题。"),
    tr("题目：{{v0}}", { v0: clip(item.prompt, 400) }),
    ...(item.kind === "choice" ? [tr("选项：{{v0}}", { v0: item.choices.map((choice) => choice.text).join("；") })] : []),
    chosen ? tr("学生的答案：{{v0}}", { v0: clip(chosen, 64) }) : tr("学生没有作答。"),
    ...(result.status === "correct" ? [tr("批改结果：正确。")] : result.status === "incorrect" ? [tr("批改结果：不正确。请从学生的答案入手，讲清楚哪里想错了。")] : []),
  ].join("\n");
}
