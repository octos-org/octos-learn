import type { CurriculumNode } from "./atlas-model";

/** Keep editorial evidence in the taxonomy. Never promote a review reference
 * or an unconfirmed volume to the lesson's first teaching location. */
export function textbook(node: CurriculumNode) {
  const { book = "", locator = "" } = node;
  if (!book) return { book, locator };
  if (/待核|待确认|自设/.test(book)) {
    return { book: "跨册衔接（以课标学段为准）", locator: node.unit ?? node.stage };
  }
  const review = book.includes("仅复习或应用");
  const unit = (review ? locator.split("。").at(-1)! : locator)
    .replace(/^2027春预览\s*·\s*/, "").split("。")[0].split("，另见")[0]
    .replace(/^4·总复习·图形与几何·图形的认识·2 三角形$/, "总复习 · 图形与几何 · 三角形");
  return {
    book: review ? book.slice(0,2) + "（复习与应用）" : book,
    locator: /待核|待确认|首教|仅见|预览|复核/.test(unit) ? node.unit ?? node.stage : unit,
  };
}
