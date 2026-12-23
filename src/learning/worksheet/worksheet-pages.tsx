import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, Lightbulb, Pencil, RotateCcw } from "lucide-react";
import { tr } from "@/i18n";
import { answerLine, isSettled, isWrittenItem, recognizedTexts, worksheetPercent, type PagedWorksheet, type WorksheetItem, type WorksheetItemResult } from "./worksheet-contract";
import { rowDividers } from "./worksheet-composite";
import { itemsOnPage, placeIn } from "./worksheet-geometry";
import { questionName } from "./worksheet-lesson";
import { Confirmation, FrozenInk, Score } from "./worksheet-parts";
import { useConfirmation } from "./use-confirmation";
import type { WorksheetHandIn } from "./use-hand-in";
import type { WorksheetController } from "./use-worksheet";
import type { WorksheetLessonState, WorksheetViewProps } from "./worksheet-layer";

/** Prompts longer than this are set smaller, to stay in the five lines there are. */
const LONG_PROMPT = 50;
/** On a page of its own part a question needs only its number: "热身 3" is 3. */
const shortLabel = (item: WorksheetItem) => /\d+$/u.exec(item.label)?.[0] ?? item.label;

const MARKS = {
  correct: { label: () => tr("答对了"), sign: "✓", path: "M5 25 L17 37 L43 8" },
  incorrect: { label: () => tr("还不对"), sign: "✗", path: "M9 9 L39 39 M39 9 L9 39" },
  unanswered: { label: () => tr("还没有作答"), sign: "✗", path: "M9 9 L39 39 M39 9 L9 39" },
  open: { label: () => tr("还要你确认"), sign: "?", path: "M14 16 C14 4 34 4 34 16 C34 24 24 24 24 32 M24 41 L24 42" },
} as const;
const markOf = (result: WorksheetItemResult) => MARKS[isSettled(result) ? result.status as "correct" | "incorrect" | "unanswered" : "open"];

/** The learner's own work is under it, so a mark is a few thin strokes in the corner of the answer. */
function Mark({ result }: { result: WorksheetItemResult }) {
  const mark = markOf(result);
  return <svg className="learning-worksheet-tick" data-status={result.status} viewBox="0 0 48 48" role="img" aria-label={mark.label()}><path d={mark.path} /></svg>;
}

/** The one line under a question that is wrong or was not read for sure; a right one needs none. */
function ResultLine({ item, result, controller, lesson, explainDisabled, onExplain, onViewLesson }: {
  item: WorksheetItem; result: WorksheetItemResult; controller: WorksheetController;
  lesson?: WorksheetLessonState; explainDisabled: boolean; onExplain: () => void; onViewLesson: () => void;
}) {
  /** The result being put right; that is over as soon as it changes. */
  const [correcting, setCorrecting] = useState<number | null>(null);
  const { sending, confirm } = useConfirmation(controller, item.item_id);
  if (controller.readingItems.includes(item.item_id)) return <p className="learning-worksheet-line" role="status" style={placeIn(item.result_bbox!, item.item_bbox)}><span>{tr("正在看你写的答案…")}</span></p>;
  const open = !isSettled(result), read = answerLine(item, result), texts = recognizedTexts(result);
  const mayCorrect = isWrittenItem(item) && (open || result.status === "incorrect" && result.source === "recognition");
  const editing = mayCorrect && correcting === result.revision;
  // Until it is known what the learner wrote there is nothing to explain, and the service takes no lesson for it.
  const explain = open && !lesson ? null : lesson === "asking" ? <span role="status">{tr("正在准备讲解…")}</span> : (
    <button type="button" data-testid={`worksheet-explain-${item.item_id}`} disabled={!lesson && explainDisabled} onClick={lesson ? onViewLesson : onExplain}>
      <Lightbulb size={14} aria-hidden="true" />{lesson ? tr("看讲解") : tr("讲解这道题")}</button>
  );
  if (result.status === "correct") return lesson ? <div className="learning-worksheet-line" style={placeIn(item.result_bbox!, item.item_bbox)}><span />{explain}</div> : null;
  const { x, y, width } = item.scratch_bbox ?? item.item_bbox;
  return (<>
    <div className="learning-worksheet-line" data-status={result.status} data-testid={`worksheet-result-${item.item_id}`} style={placeIn(item.result_bbox!, item.item_bbox)}>
      <span>{!isWrittenItem(item) || result.status === "unanswered" ? markOf(result).label()
        : read ? <><small>{result.source === "learner" ? tr("你写的是") : tr("老师看到的是")}</small><b title={read}>{read}</b></>
          : controller.readerUnavailable ? tr("老师看不了手写") : result.status === "unclear" ? tr("老师没看清") : tr("还没有批改")}</span>
      {open && read && texts.every((text) => text.trim()) ? (
        // Not beside the box where the reading is being put right, which has a button of this name for what is typed.
        editing ? null : <button type="button" data-testid={`worksheet-accept-${item.item_id}`} disabled={sending} onClick={() => confirm(texts)}>{tr("就是它")}</button>
      ) : open && result.status !== "unclear" && !controller.readerUnavailable ? (
        <button type="button" aria-label={tr("再看一次")} onClick={() => void controller.retry(item.item_id)}><RotateCcw size={14} aria-hidden="true" /></button>
      ) : null}
      {mayCorrect ? <button type="button" data-testid={`worksheet-misread-${item.item_id}`} aria-expanded={editing}
        onClick={() => setCorrecting((current) => current === result.revision ? null : result.revision)}><Pencil size={13} aria-hidden="true" />{tr("改一下")}</button> : null}
      {explain}
    </div>
    {editing ? (
      // Over the scratch box, so that what the learner wrote as their answer stays in sight.
      <div className="learning-worksheet-popover" data-worksheet-editing={item.item_id} role="dialog" aria-label={tr("{{v0}}我写的数", { v0: questionName(item) })}
        onKeyDown={(event) => { if (event.key === "Escape") setCorrecting(null); }}
        style={placeIn({ x, y, width, height: item.item_bbox.y + item.item_bbox.height - 4 - y }, item.item_bbox)}>
        <Confirmation item={item} result={result} focus unreadable={controller.unreadableItemId === item.item_id} unsaved={controller.problem === "confirm"}
          readerUnavailable={controller.readerUnavailable} sending={sending} onConfirm={confirm} onCancel={() => setCorrecting(null)} />
      </div>
    ) : null}
  </>);
}

function Question({ item, controller, answering, children }: { item: WorksheetItem; controller: WorksheetController; answering: boolean; children: ReactNode }) {
  const { choices } = controller, result = controller.submission?.results.find((candidate) => candidate.item_id === item.item_id);
  const mark = result && !controller.readingItems.includes(item.item_id) ? <Mark result={result} /> : null;
  const { width } = item.item_bbox;
  return (
    <article className={width > 600 ? "is-wide" : width < 400 ? "is-narrow" : undefined} data-testid={`worksheet-item-${item.item_id}`} aria-label={item.label} data-active={controller.activeItemId === item.item_id ? "" : undefined}>
      <div className={`learning-worksheet-prompt${item.prompt.length > LONG_PROMPT ? " is-long" : ""}`} style={placeIn(item.prompt_bbox!, item.item_bbox)}><b>{shortLabel(item)}</b><span>{item.prompt}</span></div>
      {isWrittenItem(item) ? (
        <div className="learning-worksheet-box is-answer" data-testid={`worksheet-answer-${item.item_id}`} style={placeIn(item.answer_bbox, item.item_bbox)}>
          {item.blanks ? item.blanks.map((blank, index) => <small key={blank} style={{ left: `calc(${index * 100 / item.blanks!.length}% + 8px)` }}>{blank}</small>) : <small>{tr("答案")}</small>}
          {rowDividers(item).map((x) => <i key={x} style={{ left: x - item.answer_bbox.x }} />)}
          {mark}
        </div>
      ) : (
        <div className="learning-worksheet-choices" role="radiogroup" aria-label={item.prompt} style={placeIn(item.choices_bbox!, item.item_bbox)}>
          {item.choices.map((choice) => (
            <button key={choice.choice_id} type="button" role="radio" aria-checked={choices[item.item_id] === choice.choice_id} disabled={!answering}
              onClick={() => controller.choose(item.item_id, choice.choice_id)}>{choice.text}{choices[item.item_id] === choice.choice_id ? mark : null}</button>
          ))}
          {choices[item.item_id] ? null : mark}
        </div>
      )}
      {item.scratch_bbox ? <div className="learning-worksheet-box is-scratch" data-testid={`worksheet-scratch-${item.item_id}`} style={placeIn(item.scratch_bbox, item.item_bbox)}><small>{tr("草稿")}</small></div> : null}
      {children}
    </article>
  );
}

/** Every question at a glance: before handing in what is still open, afterwards how each came out. A press goes there. */
function Overview({ worksheet, controller, handIn, answering, onShowItem }: { worksheet: PagedWorksheet; controller: WorksheetController; handIn: WorksheetHandIn; answering: boolean; onShowItem: (itemId: string) => void }) {
  const parts: { section_id?: string; title?: string }[] = worksheet.sections ?? [{}];
  return (
    <section className="learning-worksheet-overview" data-testid="worksheet-overview" aria-label={tr("所有题目")}>
      <p role={handIn.warned && answering ? "status" : undefined} className={handIn.warned && answering ? "is-warning" : undefined}>{!answering ? tr("点一下就到那道题")
        : handIn.warned ? tr("还有 {{v0}} 题没有答案。再点一次就交卷，交卷后不能改。", { v0: handIn.missing.length }) : tr("交卷前看一看：绿色的写好了，点一下就到那道题")}</p>
      {parts.map(({ section_id, title }) => (
        <div key={section_id ?? ""}>
          {title ? <span>{title}</span> : null}
          <ol>{worksheet.items.filter((item) => item.section_id === section_id).map((item) => {
            const result = controller.submission?.results.find((candidate) => candidate.item_id === item.item_id), done = !handIn.missing.includes(item.item_id);
            const state = result ? markOf(result).label() : done ? tr("写好了") : tr("还没有答案");
            return <li key={item.item_id}><button type="button" data-testid={`worksheet-go-${item.item_id}`} data-state={result?.status ?? (done ? "done" : "missing")} aria-label={`${questionName(item)} ${state}`} onClick={() => onShowItem(item.item_id)}>
              {shortLabel(item)}<i aria-hidden="true">{result ? markOf(result).sign : done ? "✓" : "○"}</i></button></li>;
          })}</ol>
        </div>
      ))}
    </section>
  );
}

/** Something the learner has to know, on whichever page they are. Null when all is well. */
function trouble({ controller, answering, ink, onRetryInk }: { controller: WorksheetController; answering: boolean; ink: WorksheetViewProps["ink"]; onRetryInk: () => void }): ReactNode {
  const { problem } = controller;
  const retry = (again: () => void) => <button type="button" onClick={again}><RotateCcw size={14} aria-hidden="true" />{tr("重试")}</button>;
  if (problem === "open") return <p role="alert">{tr("暂时打不开这份练习，写过的都还在。")}{retry(() => void controller.retry())}</p>;
  if (problem === "submit") return <p role="alert">{tr("还没交上去，写的都还在。")}{retry(() => void controller.retry())}</p>;
  if (problem === "read") return <p role="alert">{tr("暂时没能批改，写的都还在。")}{retry(() => void controller.retry())}</p>;
  if (problem === "confirm") return <p role="alert">{tr("暂时没能记下来，请再点一次“就是它”。")}</p>;
  if (problem === "too_large") return <p role="alert">{tr("写得太多，这次没能交上去。擦掉一些草稿，再交一次。")}</p>;
  if (problem === "refused") return <p role="alert">{tr("这次没能交上去，写的都还在。检查一下，再交一次。")}</p>;
  if (answering && ink === "failed") return <p role="alert">{tr("写过的笔迹还没能打开，先不要交卷。")}{retry(onRetryInk)}</p>;
  if (answering && ink === "restoring") return <p role="status">{tr("正在找回写过的笔迹…")}</p>;
  return null;
}

/**
 * The worksheet on the board, page under page. While it is answered the learner's ink lies over it; after submission it
 * shows the strokes as they were and takes no more.
 */
export function WorksheetPages({ worksheet, controller, page: current, handIn, ink, onRetryInk, lessons, explainDisabled, onShowItem, onExplain, onViewLesson }: WorksheetViewProps & {
  worksheet: PagedWorksheet; page: number; handIn: WorksheetHandIn; onShowItem: (itemId: string) => void;
}) {
  const { submission, frozenInk, phase } = controller, { frame, pages, overview } = worksheet;
  const answering = phase === "answering";
  const percent = submission ? worksheetPercent(worksheet, submission.results) : null;
  // Said once, where the learner is.
  const notice = trouble({ controller, answering, ink, onRetryInk });
  return (
    <section className={`learning-worksheet is-paged is-${phase}`} data-testid="learning-worksheet" aria-label={worksheet.title} style={placeIn(frame, { ...frame, x: 0, y: 0 })}>
      {pages.map((page, index) => {
        const last = index === pages.length - 1;
        return (
          <section key={page.page_id} className="learning-worksheet-page" data-testid={`worksheet-page-${index + 1}`} aria-label={tr("第 {{v0}} / {{v1}} 页", { v0: index + 1, v1: pages.length })} style={placeIn(page.bbox, frame)}>
            <header>
              <h2>{worksheet.sections?.find((part) => part.section_id === page.section_id)?.title ?? (page.section_id || !worksheet.sections ? worksheet.title : tr("最后看一看"))}</h2>
              {(index === current && notice) || <p data-testid={index === 0 ? "worksheet-score" : undefined}>{submission ? <Score worksheet={worksheet} submission={submission} reading={controller.readingItems.length > 0} />
                : phase === "restoring" ? tr("正在打开练习…") : phase === "submitting" ? tr("正在交卷…")
                  : index > 0 ? null : controller.startedElsewhere ? tr("这张试卷是在别的设备上开始的，那边写的内容不会出现在这里。") : tr("答案写在实线框里，草稿写在虚线框里。")}</p>}
            </header>
            {percent === null ? null : <div className="learning-worksheet-percent" data-testid={index === 0 ? "worksheet-percent" : undefined} aria-hidden={index > 0 || undefined}>{percent}<small>{tr("分")}</small></div>}
            {itemsOnPage(worksheet, index).map((item) => {
              const result = submission?.results.find((candidate) => candidate.item_id === item.item_id);
              return <div key={item.item_id} className="learning-worksheet-cell" style={placeIn(item.item_bbox, page.bbox)}>
                <Question item={item} controller={controller} answering={answering}>
                  {result ? <ResultLine item={item} result={result} controller={controller} lesson={lessons[item.item_id]} explainDisabled={explainDisabled}
                    onExplain={() => onExplain(item.item_id)} onViewLesson={() => onViewLesson(item.item_id)} /> : null}
                </Question>
              </div>;
            })}
            {last && overview ? <div className="learning-worksheet-cell" style={placeIn(overview, page.bbox)}>
              <Overview worksheet={worksheet} controller={controller} handIn={handIn} answering={answering} onShowItem={onShowItem} /></div> : null}
          </section>
        );
      })}
      {frozenInk ? <FrozenInk worksheet={worksheet} submitted={phase === "submitted"} ink={frozenInk} /> : null}
    </section>
  );
}

/** Turns the pages, and hands in on the last one. It lies over the strip every page leaves free at the bottom. */
export function WorksheetPager({ page, pages, phase, ready, handIn, endAction, onTurn }: {
  page: number; pages: number; phase: WorksheetController["phase"];
  /** It can be handed in: the saved ink is back, and the board rests on this page. The next page's button was in the same place a moment ago. */
  ready: boolean; handIn: WorksheetHandIn; endAction?: ReactNode; onTurn: (page: number) => void;
}) {
  return (
    <nav className="learning-worksheet-pager" data-testid="worksheet-pager" data-oll-ink-input="ignore" aria-label={tr("翻页")}>
      <button type="button" data-testid="worksheet-previous-page" disabled={page === 0} onClick={() => onTurn(page - 1)}><ChevronUp size={18} aria-hidden="true" />{tr("上一屏")}</button>
      <span data-testid="worksheet-page" aria-live="polite">{tr("第 {{v0}} / {{v1}} 页", { v0: page + 1, v1: pages })}</span>
      {page < pages - 1 ? <button key="next" type="button" className="is-go" data-testid="worksheet-next-page" onClick={() => onTurn(page + 1)}>{tr("下一屏")}<ChevronDown size={18} aria-hidden="true" /></button>
        : phase === "submitted" ? endAction ?? null
          // A double press is one wish: it does not also answer the warning about what is still open.
          : <button key="submit" type="button" className="is-go" data-testid="worksheet-submit" disabled={phase !== "answering" || !ready || handIn.submitting} onClick={(event) => { if (event.detail < 2) handIn.press(); }}>
            <Check size={18} aria-hidden="true" />{phase === "submitting" ? tr("正在交卷…") : handIn.warned ? tr("仍要交卷") : tr("交卷")}</button>}
    </nav>
  );
}
