import { useLayoutEffect, useRef } from "react";
import { renderInlineText } from "octos-lesson-language/web-runtime";

/**
 * Lesson text the host draws itself (the title, practice prompts, questions and answers). The model
 * writes it like board-card text, with inline math such as `$y = a x^2$`, so it is rendered by OLL's
 * own rule and KaTeX settings; a `$` then means the same on every card.
 */
export function LessonText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (ref.current) renderInlineText(ref.current, text);
  }, [text]);
  return <span ref={ref} className={className} data-lesson-text="" />;
}
