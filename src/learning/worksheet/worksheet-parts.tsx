import { useState } from "react";
import { tr } from "@/i18n";
import { answerParts, isSettled, recognizedTexts, worksheetScores, type Worksheet, type WorksheetInk, type WorksheetItemResult, type WorksheetSubmission, type WorksheetWrittenItem } from "./worksheet-contract";
import { questionName } from "./worksheet-lesson";
import { itemLift, shownSheet } from "./worksheet-geometry";

/** The strokes as they were at submission: plain paths, no editor behind them. They go with their question's boxes. */
export function FrozenInk({ worksheet, submitted, ink }: { worksheet: Worksheet; submitted: boolean; ink: WorksheetInk }) {
  const { frame } = shownSheet(worksheet, submitted);
  return (
    <svg className="learning-worksheet-ink" data-testid="worksheet-frozen-ink" aria-label={tr("交卷时的笔迹")} role="img"
      width={frame.width} height={frame.height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}>
      {ink.strokes.map((stroke) => (
        <g key={stroke.stroke_id} data-worksheet-item={stroke.item_id} data-worksheet-ink-region={stroke.region} transform={`translate(0 ${-itemLift(worksheet, stroke.item_id, submitted)})`}>
          {stroke.paths.map((path, index) => (
            <path key={index} d={path.d} fill={path.fill} stroke={path.stroke} strokeWidth={path.stroke_width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** What came of it: each part of the worksheet for itself, once every question is settled. */
export function Score({ worksheet, submission, reading }: { worksheet: Worksheet; submission: WorksheetSubmission; reading: boolean }) {
  const open = submission.results.filter((result) => !isSettled(result)).length;
  if (open) return <span>{reading ? tr("正在批改…") : tr("还有 {{v0}} 题要你确认", { v0: open })}</span>;
  return (
    <strong>{worksheetScores(worksheet, submission.results).map(({ title, right, total }) =>
      title ? `${title} ${right}/${total}` : tr("答对 {{v0}}/{{v1}} 题", { v0: right, v1: total })).join(" · ")}</strong>
  );
}

/** What the learner says they wrote: one field, or one for each blank of a row. */
export function Confirmation({ item, result, unreadable, unsaved, readerUnavailable, sending, focus = false, onConfirm, onCancel }: {
  item: WorksheetWrittenItem; result: WorksheetItemResult; unreadable: boolean; unsaved: boolean; readerUnavailable: boolean; focus?: boolean;
  /** An answer to this question is on its way (`useConfirmation`), from here or from elsewhere. */
  sending: boolean;
  onConfirm: (texts: string[]) => void;
  onCancel?: () => void;
}) {
  const read = recognizedTexts(result), parts = answerParts(item);
  const [texts, setTexts] = useState(() => Array.from({ length: parts }, (_, index) => read[index] ?? ""));
  const [sent, setSent] = useState(false);
  const complete = texts.every((text) => text.trim());
  return (
    <form className="learning-worksheet-confirm" data-testid={`worksheet-confirm-${item.item_id}`} onSubmit={(event) => {
      event.preventDefault();
      if (!complete || sending) return;
      setSent(true);
      onConfirm(texts);
    }}>
      {sent && unsaved && !sending ? <p role="alert">{tr("暂时没能记下来，请再点一次“就是它”。")}</p> : <p>{unreadable ? (parts > 1 ? tr("每一格请只写一个数") : tr("请只写一个数")) : focus ? tr("你写的是几？") 
        : read.length ? tr("我看到的是这个数，对吗？") : readerUnavailable ? tr("现在用的模型看不了手写，请把你写的答案填进来。") : tr("我没看清，你写的是几？")}</p>}
      <div>
        {texts.map((text, index) => (
          <label key={index}>{item.blanks ? <span>{item.blanks[index]}</span> : null}
            <input value={text} inputMode="decimal" autoComplete="off" maxLength={24} autoFocus={focus && index === 0} onFocus={(event) => event.target.select()}
              onChange={(event) => setTexts((current) => current.map((old, at) => at === index ? event.target.value : old))}
              aria-label={item.blanks ? tr("{{v0}}“{{v1}}”我写的数", { v0: questionName(item), v1: item.blanks[index]! }) : tr("{{v0}}我写的数", { v0: questionName(item) })} />
          </label>
        ))}
        <button type="submit" disabled={!complete || sending}>{tr("就是它")}</button>
        {onCancel ? <button type="button" onClick={onCancel}>{tr("不改了")}</button> : null}
      </div>
    </form>
  );
}
