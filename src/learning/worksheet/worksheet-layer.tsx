import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, Check, Dumbbell, Lightbulb, Pencil, RotateCcw } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { answerLine, isPaged, isSettled, isWrittenItem, worksheetPercent, type WorksheetItem, type WorksheetItemResult } from "./worksheet-contract";
import { WorksheetDiagram } from "./worksheet-diagram";
import { rowDividers } from "./worksheet-composite";
import { footerBox, hasNext, placeIn, promptHeight, resultCovers, resultHeight, sheetHeight, shownSheet } from "./worksheet-geometry";
import { WorksheetPager, WorksheetPages } from "./worksheet-pages";
import { AnswerToggle, ANSWER_BORDER, LABEL_HEIGHT, Confirmation, CorrectedParts, FrozenInk, Score } from "./worksheet-parts";
import { useSelectedTeacher } from "../teachers/teachers";
import { redPenOf, type RedPen } from "./red-pen";
import { RedPenMark, RedPenScore } from "./red-pen-drawing";
import { markKind, markLabel, useGradingShow, type GradingShow } from "./use-grading-show";
import { correctedAnswers } from "./worksheet-corrections";
import { WorksheetCheer } from "./worksheet-cheer";
import { OnwardButtons, type WorksheetOnward } from "./worksheet-onward";
import { useClimb } from "./use-climb";
import type { SpecialSheet } from "./worksheet-entry";
import type { WorksheetAgain } from "./worksheet-start";
import { useWorksheetAwards } from "./use-worksheet-awards";
import { useArrival, type WorksheetCamera } from "./use-arrival";
import { useConfirmation } from "./use-confirmation";
import { useHandIn, type WorksheetHandIn } from "./use-hand-in";
import type { WorksheetController } from "./use-worksheet";
import "./worksheet.css";

/** The lesson explaining a question: being prepared, or on the board. */
export type WorksheetLessonState = "asking" | "ready";

function ItemResult({ item, result, controller, lesson, explainDisabled, onExplain, onViewLesson, onDrill }: {
  item: WorksheetItem; result: WorksheetItemResult; controller: WorksheetController;
  lesson?: WorksheetLessonState; explainDisabled: boolean; onExplain: () => void; onViewLesson: () => void; onDrill?: () => void;
}) {
  /** The result the learner said was misread; it is over as soon as that result changes. */
  const [misread, setMisread] = useState<number | null>(null);
  const { sending, confirm } = useConfirmation(controller, item.item_id);
  if (controller.readingItems.includes(item.item_id)) return <p className="learning-worksheet-status" role="status">{tr("正在看你写的答案…")}</p>;
  const retry = controller.readerUnavailable ? null : (
    <button type="button" onClick={() => void controller.retry(item.item_id)}><RotateCcw size={18} aria-hidden="true" />{tr("再看一次")}</button>
  );
  const confirmation = (focus = false) => isWrittenItem(item) ? (
    <Confirmation key={`${result.revision}:${focus}`} item={item} result={result} focus={focus} unreadable={controller.unreadableItemId === item.item_id}
      unsaved={controller.problem === "confirm"} readerUnavailable={controller.readerUnavailable}
      sending={sending} onConfirm={confirm} />
  ) : null;
  if (!isSettled(result)) return (
    <div className="learning-worksheet-status is-open" data-status={result.status}>
      {confirmation()}{result.status === "unclear" ? null : retry}
    </div>
  );
  // Read with confidence and marked wrong: what was read is shown, and one press puts it right.
  const readAs = result.status === "incorrect" && result.source === "recognition";
  if (readAs && misread === result.revision) return (
    <div className="learning-worksheet-status is-open" data-status={result.status}>
      {confirmation(true)}<button type="button" onClick={() => setMisread(null)}>{tr("不改了")}</button>
    </div>
  );
  return (<>
    <div className="learning-worksheet-status" data-status={result.status}>
      <strong>{result.status === "correct" ? tr("答对了") : result.status === "unanswered" ? tr("还没有作答") : tr("还不对")}</strong>
      {readAs ? (<>
        <span>{tr("我看到的是：{{v0}}", { v0: answerLine(item, result) })}</span>
        <button type="button" data-testid={`worksheet-misread-${item.item_id}`} onClick={() => setMisread(result.revision)}><Pencil size={18} aria-hidden="true" />{tr("我写的不是这个")}</button>
      </>) : null}
      {lesson === "asking" ? <button type="button" disabled aria-busy="true"><span role="status">{tr("正在准备讲解…")}</span></button> : (
        <button type="button" data-testid={`worksheet-explain-${item.item_id}`} disabled={!lesson && explainDisabled} onClick={lesson ? onViewLesson : onExplain}>
          <Lightbulb size={18} aria-hidden="true" />{lesson ? tr("看这道题的讲解") : tr("讲解这道题")}
        </button>
      )}
      <AnswerToggle key={result.revision} result={result} />
      {result.status !== "correct" && onDrill ? <button type="button" data-testid={`worksheet-drill-${item.item_id}`} onClick={onDrill}><Dumbbell size={18} aria-hidden="true" />{tr("更多此类练习")}</button> : null}
    </div>
    {result.explanation ? <p className="learning-worksheet-explanation" data-testid={`worksheet-explanation-${item.item_id}`}>{result.explanation}</p> : null}
  </>);
}

export interface WorksheetViewProps {
  controller: WorksheetController;
  /** The learner's saved ink: until it is back, the worksheet cannot be handed in. */
  ink: "restoring" | "ready" | "failed";
  onRetryInk: () => void;
  answered: readonly string[];
  lessons: Readonly<Record<string, WorksheetLessonState>>;
  explainDisabled: boolean;
  onExplain: (itemId: string) => void;
  onViewLesson: (itemId: string) => void;
}

/** The worksheet: on the board at its own coordinates, and with pages also the bar that turns them, over the board. */
export function WorksheetView({ host, camera, page, isAtPage, shown, endAction, again, onSheet, onTurn, onShowItem, onNext, onSubmit, ...view }: WorksheetViewProps & {
  /** The board's layer it is drawn on. */
  host: HTMLElement;
  camera?: WorksheetCamera;
  /** The page the learner is at. */
  page: number;
  /** Whether the board shows a page where turning to it leads, or the learner has moved the board themselves. */
  isAtPage: Parameters<typeof useArrival>[2];
  /** The learner is at the worksheet, not at a lesson beside it. */
  shown: boolean;
  /** What the bar offers at the end once the worksheet is handed in. */
  endAction?: ReactNode;
  /** Starts another worksheet at once: offered on every page as soon as this one is marked. */
  again?: WorksheetAgain;
  /** Starts practice on one question, or a floor of the tower. */
  onSheet?: (sheet: SpecialSheet) => void;
  onTurn: (page: number) => void;
  /** Goes back to the worksheet, to a question. */
  onShowItem: (itemId: string) => void;
  /** On a worksheet without pages: moves the board on from a question. */
  onNext: (itemId: string) => void;
  onSubmit: () => Promise<void>;
}) {
  useLocale();
  const { controller, ink, answered } = view, { worksheet } = controller;
  const handIn = useHandIn({ controller, ready: ink === "ready", answered, onSubmit });
  const { arrived, settled, visible } = useArrival(camera, page, isAtPage, controller.submission ? worksheet : null);
  const { teacher } = useSelectedTeacher(), pen = redPenOf(teacher.id);
  const show = useGradingShow(controller, page, shown, settled, visible);
  useWorksheetAwards(controller, show, shown);
  const marked = worksheet && controller.submission && worksheetPercent(worksheet, controller.submission.results) !== null;
  const climb = useClimb(controller, onSheet), onward = marked && again && onSheet ? { again, ...climb } : undefined;
  const onDrill = onSheet && worksheet ? (itemId: string) => onSheet({ mode: "drill", source_worksheet_id: worksheet.worksheet_id, source_item_id: itemId }) : undefined;
  const cheer = show.settled === null ? null : <WorksheetCheer key={`${controller.submission?.submission_id}:${show.settled}`} percent={show.settled} pen={pen} onDone={show.onSettledShown} />;
  if (!isPaged(worksheet)) return <>{createPortal(<WorksheetLayer {...view} handIn={handIn} pen={pen} show={show} onward={onward} onDrill={onDrill} onNext={onNext} />, host)}{cheer}</>;
  return <>
    {cheer}
    {createPortal(<WorksheetPages camera={camera} {...view} worksheet={worksheet} page={page} handIn={handIn} pen={pen} show={show} onward={onward} onDrill={onDrill} endAction={endAction} onShowItem={onShowItem} />, host)}
    {shown ? <WorksheetPager page={page} pages={worksheet.pages.length} phase={controller.phase} ready={ink === "ready" && arrived} handIn={handIn} endAction={endAction} onward={onward} onTurn={onTurn} /> : null}
  </>;
}

/**
 * A worksheet from before there were pages: one long strip. While it is answered the learner's ink lies over it; after
 * submission it shows the strokes as they were and takes no more ink.
 */
function WorksheetLayer({ controller, ink, onRetryInk, lessons, explainDisabled, handIn, pen, show, onward, onDrill, onNext, onExplain, onViewLesson }: WorksheetViewProps & {
  handIn: WorksheetHandIn; pen: RedPen; show: GradingShow; onward?: WorksheetOnward; onDrill?: (itemId: string) => void; onNext: (itemId: string) => void;
}) {
  const { submission, frozenInk, phase, choices, problem } = controller;
  const worksheet = controller.worksheet && shownSheet(controller.worksheet, phase === "submitted");
  if (!worksheet) return null;
  const { frame } = worksheet, { missing, warned, submitting } = handIn;
  const answering = phase === "answering";
  const percent = submission ? worksheetPercent(worksheet, submission.results) : null, corrected = correctedAnswers(worksheet, submission, controller.corrections);
  return (
    <section className={`learning-worksheet is-${phase}`} data-testid="learning-worksheet" aria-label={worksheet.title}
      style={{ left: frame.x, top: frame.y, width: frame.width, height: sheetHeight(worksheet, phase === "submitted") }}>
      <header style={placeIn(worksheet.header, frame)}>
        <h2>{worksheet.title}</h2>
        <p data-testid="worksheet-score">{submission ? <Score worksheet={worksheet} submission={submission} reading={controller.readingItems.length > 0} /> : !answering ? null : controller.startedElsewhere ? tr("这张试卷是在别的设备上开始的，那边写的内容不会出现在这里。") : tr("答案写在左边的框里，草稿写在右边。")}</p>
        {percent === null ? null : <RedPenScore percent={percent} pen={pen} testId="worksheet-percent" {...show.score} />}
      </header>
      {worksheet.sections?.map((section) => <h3 key={section.section_id} data-testid={`worksheet-section-${section.section_id}`} style={placeIn(section.bbox, frame)}><span>{section.title}</span></h3>)}
      {worksheet.items.map((item) => {
        const next = answering && hasNext(worksheet, item);
        const result = submission?.results.find((candidate) => candidate.item_id === item.item_id);
        const written = isWrittenItem(item);
        const mark = (box: { width: number; height: number }, at: { x: number; y: number }) => result && !controller.readingItems.includes(item.item_id)
          ? <RedPenMark kind={markKind(result)} label={markLabel(result)} status={result.status} box={box} at={at} below={corrected[item.item_id] ? LABEL_HEIGHT : 0} pen={pen} {...show.mark(item.item_id)} /> : null;
        return (
          <article key={item.item_id} className={item.compact ? "is-compact" : undefined} data-testid={`worksheet-item-${item.item_id}`} data-active={controller.activeItemId === item.item_id ? "" : undefined} style={placeIn(item.item_bbox, frame)}>
            <div className="learning-worksheet-prompt" style={{ height: promptHeight(item) }}><b>{item.label}</b><span>{item.prompt}</span>
              {item.diagram && typeof item.diagram === "object" ? <WorksheetDiagram diagram={item.diagram} /> : null}
              {next ? <button type="button" data-testid={`worksheet-next-${item.item_id}`} aria-label={tr("下一题")} onClick={() => onNext(item.item_id)}>{item.compact ? null : tr("下一题")}<ArrowDown size={18} aria-hidden="true" /></button> : null}</div>
            {written ? (<>
              <div className="learning-worksheet-box is-answer" data-testid={`worksheet-answer-${item.item_id}`} style={placeIn(item.answer_bbox, item.item_bbox)}>
                {item.blanks ? item.blanks.map((blank, index) => <small key={blank} style={{ left: `calc(${index * 100 / item.blanks!.length}% + 12px)` }}>{blank}</small>) : <small>{tr("答案")}</small>}
                {rowDividers(item).map((x) => <i key={x} style={{ left: x - item.answer_bbox.x }} />)}
                {result && corrected[item.item_id] ? <CorrectedParts item={item} result={result} corrected={corrected[item.item_id]} show={show} /> : null}
                {mark(item.answer_bbox, { x: -ANSWER_BORDER, y: -ANSWER_BORDER })}
              </div>
              <div className="learning-worksheet-box is-scratch" data-testid={`worksheet-scratch-${item.item_id}`} style={placeIn(item.scratch_bbox, item.item_bbox)}><small>{tr("草稿")}</small></div>
            </>) : (
              <div className="learning-worksheet-choices" role="radiogroup" aria-label={item.prompt} style={{ gridTemplateColumns: `repeat(${item.choices.length}, 1fr)` }}>
                {item.choices.map((choice) => (
                  <button key={choice.choice_id} type="button" role="radio" aria-checked={choices[item.item_id] === choice.choice_id} disabled={!answering}
                    onClick={() => controller.choose(item.item_id, choice.choice_id)}>{choice.text}
                    {choices[item.item_id] === choice.choice_id ? mark({ width: (item.item_bbox.width - 48 - 20 * (item.choices.length - 1)) / item.choices.length, height: 76 }, { x: -2, y: -2 }) : null}</button>
                ))}
                {choices[item.item_id] ? null : mark({ width: item.item_bbox.width - 48, height: 76 }, { x: 24, y: 0 })}
              </div>
            )}
            {result ? (
              <div className={`learning-worksheet-result${resultCovers(item) ? " is-over" : ""}`} style={{ height: resultHeight(item) }}>
                <ItemResult item={item} result={result} controller={controller} lesson={lessons[item.item_id]} explainDisabled={explainDisabled}
                  onExplain={() => onExplain(item.item_id)} onViewLesson={() => onViewLesson(item.item_id)} onDrill={onDrill && (() => onDrill(item.item_id))} />
              </div>
            ) : null}
          </article>
        );
      })}
      <footer style={placeIn(footerBox(worksheet, phase === "submitted"), frame)}>
        {problem === "open" || problem === "submit" || problem === "read" ? (
          <p role="alert">{problem === "open" ? tr("暂时打不开这份练习，写过的都还在。") : problem === "submit" ? tr("还没交上去，写的都还在。") : tr("暂时没能批改，写的都还在。")}
            <button type="button" onClick={() => void controller.retry()}><RotateCcw size={18} aria-hidden="true" />{tr("重试")}</button></p>
        ) : answering && ink !== "ready" ? (
            <p role="status">{ink === "failed" ? tr("写过的笔迹还没能打开，先不要交卷。") : tr("正在找回写过的笔迹…")}
              {ink === "failed" ? <button type="button" onClick={onRetryInk}><RotateCcw size={18} aria-hidden="true" />{tr("重试")}</button> : null}</p>
          ) : answering ? (<>
            <span role="status">{problem === "too_large" ? tr("写得太多，这次没能交上去。擦掉一些草稿，再交一次。") : problem === "refused" ? tr("这次没能交上去，写的都还在。检查一下，再交一次。") : warned ? tr("还有 {{v0}} 题没有答案。再点一次就交卷，交卷后不能改。", { v0: missing.length }) : ""}</span>
            <button type="button" className="is-primary" data-testid="worksheet-submit" disabled={submitting} onClick={handIn.press}><Check size={20} aria-hidden="true" />{warned ? tr("仍要交卷") : tr("交卷")}</button>
          </>) : phase === "submitting" ? <span role="status">{tr("正在交卷…")}</span>
            : phase === "restoring" ? <span role="status">{tr("正在打开练习…")}</span>
              // Also here, where the learner has just handed it in.
              : submission ? <><Score worksheet={worksheet} submission={submission} reading={controller.readingItems.length > 0} />
                {onward ? <div className="learning-worksheet-actions"><OnwardButtons onward={onward} /></div> : null}</> : null}
      </footer>
      {frozenInk ? <FrozenInk worksheet={controller.worksheet!} submitted={phase === "submitted"} ink={frozenInk} corrected={corrected} show={show} /> : null}
    </section>
  );
}
