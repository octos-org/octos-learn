import { tr } from "@/i18n";

/**
 * What the learner sends when they ask the teacher about a thinking question
 * from its card: the question itself, in the learner's voice. It goes through
 * the composer's own path, so the teacher also gets the current lesson
 * (`current_lesson`) and answers on the same board. Nothing more is asked: the
 * teacher decides whether to give a hint, discuss or work it through.
 */
export function reflectionQuestionRequest(prompt: string): string {
  return tr("请老师讲讲这道思考题：{{v0}}", { v0: prompt.trim() });
}
