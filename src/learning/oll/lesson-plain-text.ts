import { inlineMathSegments } from "octos-lesson-language/web-runtime";

/** The same text where only plain text fits (a list row, a tooltip): math keeps its source, without delimiters. */
export function lessonPlainText(text: string): string {
  return inlineMathSegments(text).map((segment) => segment.value).join("");
}
