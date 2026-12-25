import { localizedCatalog, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { lessonModelErrorMessage } from "./lesson-model-errors";
import { useState } from "react";
import type { WhiteboardQuestionRecord } from "./whiteboard-questions";
import { WhiteboardQuestionImage } from "./whiteboard-question-image";

export const WHITEBOARD_QUESTION_CARD_WIDTH = 270;

const statusCopy: Record<WhiteboardQuestionRecord["status"], string> = localizedCatalog({
  pending: "正在准备回答",
  answered: "已回答",
  failed: "没有生成成功",
});

export function WhiteboardQuestionCard({
  question,
  left,
  top,
  linked = false,
}: {
  question: WhiteboardQuestionRecord;
  left: number;
  top: number;
  linked?: boolean;
}) {
  useLocale();
  const [expanded, setExpanded] = useState(false);
  return (
    <article
      className={linked
        ? "learning-whiteboard-question-card is-linked"
        : "learning-whiteboard-question-card"}
      style={{ left, top, width: WHITEBOARD_QUESTION_CARD_WIDTH }}
      data-question-id={question.id}
      data-oll-ink-input="ignore"
    >
      <header>
        <strong>{tr("我的问题")}</strong>
        <span className={`is-${question.status}`}>
          {statusCopy[question.status]}
        </span>
      </header>
      <p className={expanded ? "is-expanded" : undefined}>{question.text}</p>
      {question.worksheet?.hasScratchImage && <small className="learning-scratch-badge">{tr("已附草稿过程")}</small>}
      <WhiteboardQuestionImage question={question} />
      {question.status === "failed" && lessonModelErrorMessage(question.errorCode) && (
        <p>{lessonModelErrorMessage(question.errorCode)} <a href="/settings?tab=llm">{tr("前往设置")}</a></p>
      )}
      {question.text.length > 72 ? (
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
        >
          {expanded ? tr("收起") : tr("展开完整问题")}
        </button>
      ) : null}
    </article>
  );
}
