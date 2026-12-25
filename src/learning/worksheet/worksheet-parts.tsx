import { Eye, EyeOff } from "lucide-react";
import { Fragment, memo, useEffect, useId, useMemo, useState } from "react";
import { useLocale } from "@/i18n/use-locale";
import { tr } from "@/i18n";
import { WORKSHEET_HIGH_SCORE } from "../../../services/learning-history/worksheet-request.mjs";
import { answerParts, isSettled, isWrittenItem, recognizedTexts, worksheetScores, type Worksheet, type WorksheetInk, type WorksheetInkStroke, type WorksheetItemResult, type WorksheetSubmission, type WorksheetWrittenItem } from "./worksheet-contract";
import { questionName } from "./worksheet-lesson";
import { itemLift, shownSheet } from "./worksheet-geometry";
import type { GradingShow } from "./use-grading-show";
import { HandwrittenText } from "./red-pen-drawing";

/** Local to a single result revision. Revealing it never selects an item or moves the board. */
export function AnswerToggle({ result }: { result: WorksheetItemResult }) {
  const [shown, setShown] = useState(false);
  if (!result.expected_answer || (result.status !== "incorrect" && result.status !== "unanswered")) return null;
  const Icon = shown ? EyeOff : Eye;
  return <>
    <button type="button" className="worksheet-answer-toggle" aria-expanded={shown} title={shown ? tr("收起答案") : tr("查看答案")}
      onClick={() => setShown(current => !current)}>
      <Icon size={16} aria-hidden="true" /><span>{shown ? tr("收起答案") : tr("查看答案")}</span>
    </button>
    {shown && <output className="worksheet-expected">{tr("正确答案：{{v0}}", { v0: result.expected_answer })}</output>}
  </>;
}

/** What a learner's own strokes turn into where they have said what they are. */
const FADED = "#667085";

const StrokePaths = ({ stroke, faded = false }: { stroke: WorksheetInkStroke; faded?: boolean }) => stroke.paths.map((path, index) => {
  const paint = (color: string) => faded && color !== "none" ? FADED : color;
  return <path key={index} d={path.d} fill={paint(path.fill)} stroke={paint(path.stroke)} strokeWidth={path.stroke_width} strokeLinecap="round" strokeLinejoin="round" />;
});

// All parts mounted together get the same first reveal. Keep their CSS
// animation running on this mount, but consume it above the page window.
function useCorrectionReveal(show: GradingShow, id: string) {
  const [animate] = useState(() => show.justCorrected(id));
  const { onCorrectionShown } = show;
  useEffect(() => {
    if (animate) onCorrectionShown(id);
  }, [animate, id, onCorrectionShown]);
  return animate;
}

function PaleStroke({ stroke, show }: { stroke: WorksheetInkStroke; show: GradingShow }) {
  const animate = useCorrectionReveal(show, stroke.item_id);
  return <g data-corrected="" data-fresh={animate || undefined}><StrokePaths stroke={stroke} faded /></g>;
}

/** Blanks of a row as areas to draw in. Those at the ends go on outwards, and all of them up and down, as strokes may leave the box. */
function BlankAreas({ item, parts, frame }: { frame: Worksheet["frame"]; item: WorksheetWrittenItem; parts: readonly number[] }) {
  const { x, width } = item.answer_bbox, count = answerParts(item), each = width / count;
  return parts.map((part) => {
    const left = part === 0 ? frame.x : x + part * each, right = part === count - 1 ? frame.x + frame.width : x + (part + 1) * each;
    return <rect key={part} x={left} y={frame.y} width={right - left} height={frame.height} />;
  });
}

/**
 * The strokes as they were at submission: plain paths, no editor behind them. They go with their question's boxes.
 * They are pale where the learner has put the answer right, and in a row only within the blanks it is about: a stroke
 * that runs over the line between two blanks is pale on one side of it.
 */
export const FrozenInk = memo(function FrozenInk({ worksheet, submitted, ink, corrected, show }: { worksheet: Worksheet; submitted: boolean; ink: WorksheetInk; corrected: Readonly<Record<string, readonly number[]>>;
  show: GradingShow }) {
  useLocale();
  const { frame } = shownSheet(worksheet, submitted), prefix = `blanks${useId().replace(/[^\w-]/gu, "")}`;
  const owners = new Set(ink.strokes.map((stroke) => stroke.item_id));
  const lifts = useMemo(() => new Map(worksheet.items.map(({ item_id }) =>
    [item_id, itemLift(worksheet, item_id, submitted)])), [worksheet, submitted]);
  /** Only the rows with visible strokes and partial corrections need clip paths. */
  const divided = worksheet.items.filter(isWrittenItem).filter((item) => owners.has(item.item_id)).flatMap((item, index) => {
    const parts = corrected[item.item_id], all = Array.from({ length: answerParts(item) }, (_, part) => part);
    // Clip in the untranslated stroke coordinates of the owning group.
    const bounds = { ...frame, y: frame.y + (lifts.get(item.item_id) ?? 0) };
    return parts && parts.length < all.length ? [{ item, index, bounds, pale: parts, kept: all.filter((part) => !parts.includes(part)) }] : [];
  });
  const rows = new Map(divided.map((row) => [row.item.item_id, row]));
  return (
    <svg className="learning-worksheet-ink" data-testid="worksheet-frozen-ink" aria-label={tr("交卷时的笔迹")} role="img"
      width={frame.width} height={frame.height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}>
      {divided.length ? <defs>{divided.map(({ item, index, bounds, pale, kept }) => <Fragment key={item.item_id}>
        <clipPath id={`${prefix}-pale-${index}`}><BlankAreas frame={bounds} item={item} parts={pale} /></clipPath>
        <clipPath id={`${prefix}-kept-${index}`}><BlankAreas frame={bounds} item={item} parts={kept} /></clipPath>
      </Fragment>)}</defs> : null}
      {ink.strokes.map((stroke) => {
        const row = rows.get(stroke.item_id);
        const pale = <PaleStroke stroke={stroke} show={show} />;
        return (
          <g key={stroke.stroke_id} data-worksheet-item={stroke.item_id} data-worksheet-ink-region={stroke.region} transform={`translate(0 ${-(lifts.get(stroke.item_id) ?? 0)})`}>
            {stroke.region !== "answer" || !corrected[stroke.item_id] ? <StrokePaths stroke={stroke} /> : !row ? pale
              : <><g clipPath={`url(#${prefix}-kept-${row.index})`}><StrokePaths stroke={stroke} /></g><g clipPath={`url(#${prefix}-pale-${row.index})`}>{pale}</g></>}
          </g>
        );
      })}
    </svg>
  );
}, (a, b) => a.worksheet === b.worksheet && a.submitted === b.submitted && a.ink === b.ink && a.corrected === b.corrected &&
  Object.keys(a.corrected).every((id) => a.show.justCorrected(id) === b.show.justCorrected(id)));

/** The border of an answer box, which its place on the board includes. */
export const ANSWER_BORDER = 3;
/** What the label of an answer put right takes at the top of its box, border included. A mistake is circled below it. */
export const LABEL_HEIGHT = 27;
/** What the learner says is in an answer box, written over what they wrote: only in the blanks they put right. */
export function CorrectedParts({ item, result, corrected, show }: { item: WorksheetWrittenItem; result: WorksheetItemResult; corrected: readonly number[]; show: GradingShow }) {
  const fresh = useCorrectionReveal(show, item.item_id);
  const { width, height } = item.answer_bbox, each = width / answerParts(item), texts = recognizedTexts(result);
  return corrected.map((part) => (
    <span key={part} className="learning-worksheet-corrected" data-fresh={fresh || undefined} data-wrong={result.status === "correct" ? undefined : ""} data-testid={`worksheet-corrected-${item.item_id}-${part}`} style={{ left: part * each - ANSWER_BORDER, width: each }}>
      <HandwrittenText text={texts[part]!} width={Math.round(each - 28)} height={Math.round(Math.min(76, height * .46))} />
      <em>{tr("已更正")}</em>
    </span>
  ));
}

/** What came of it: each part of the worksheet for itself, once every question is settled. */
export const Score = memo(function Score({ worksheet, submission, reading }: { worksheet: Worksheet; submission: WorksheetSubmission; reading: boolean }) {
  useLocale();
  const open = submission.results.filter((result) => !isSettled(result)).length;
  if (open) return <span>{reading ? tr("正在批改…") : tr("还有 {{v0}} 题要你确认", { v0: open })}</span>;
  return (
    <strong>{worksheetScores(worksheet, submission.results).map(({ title, right, total }) =>
      title ? `${title} ${right}/${total}` : tr("答对 {{v0}}/{{v1}} 题", { v0: right, v1: total })).join(" · ")}</strong>
  );
});

/** What a floor of the tower asks for, in questions: a child counts those, not hundredths. */
export const TowerGoal = ({ worksheet }: { worksheet: Worksheet }) => <>{tr("答对 {{v0}} 题就闯过这一层。", { v0: Math.ceil(worksheet.items.length * WORKSHEET_HIGH_SCORE / 100) })}</>;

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
