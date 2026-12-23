import { useState, type CSSProperties } from "react";
import { ArrowDown, Check, Lightbulb, RotateCcw } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import type { WhiteboardRect } from "../whiteboard-placement";
import { isWrittenItem, unansweredItems, type Worksheet, type WorksheetInk, type WorksheetItem, type WorksheetItemResult } from "./worksheet-contract";
import type { WorksheetController } from "./use-worksheet";
import "./worksheet.css";

/** The lesson explaining a question: being prepared, or on the board. */
export type WorksheetLessonState = "asking" | "ready";

const place = (rect: WhiteboardRect, frame: WhiteboardRect): CSSProperties =>
  ({ left: rect.x - frame.x, top: rect.y - frame.y, width: rect.width, height: rect.height });

/** The strokes as they were at submission: plain paths, no editor behind them. */
function FrozenInk({ worksheet, ink }: { worksheet: Worksheet; ink: WorksheetInk }) {
  const { frame } = worksheet;
  return (
    <svg className="learning-worksheet-ink" data-testid="worksheet-frozen-ink" aria-label={tr("交卷时的笔迹")} role="img"
      width={frame.width} height={frame.height} viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}>
      {ink.strokes.map((stroke) => (
        <g key={stroke.stroke_id} data-worksheet-item={stroke.item_id} data-worksheet-ink-region={stroke.region}>
          {stroke.paths.map((path, index) => (
            <path key={index} d={path.d} fill={path.fill} stroke={path.stroke} strokeWidth={path.stroke_width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>
      ))}
    </svg>
  );
}

function Confirmation({ item, result, unreadable, onConfirm }: {
  item: WorksheetItem; result: WorksheetItemResult; unreadable: boolean; onConfirm: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(result.recognized_text ?? "");
  const [sending, setSending] = useState(false);
  return (
    <form className="learning-worksheet-confirm" data-testid={`worksheet-confirm-${item.item_id}`} onSubmit={(event) => {
      event.preventDefault();
      if (!text.trim() || sending) return;
      setSending(true);
      void onConfirm(text).finally(() => setSending(false));
    }}>
      <label>
        <span>{unreadable ? tr("请只写一个数") : result.recognized_text ? tr("我看到的是这个数，对吗？") : tr("我没看清，你写的是几？")}</span>
        <input value={text} inputMode="decimal" autoComplete="off" maxLength={24} onChange={(event) => setText(event.target.value)} aria-label={tr("第 {{v0}} 题我写的数", { v0: item.label })} />
      </label>
      <button type="submit" disabled={!text.trim() || sending}>{tr("就是它")}</button>
    </form>
  );
}

function ItemResult({ item, result, controller, lesson, explainDisabled, onExplain, onViewLesson }: {
  item: WorksheetItem; result: WorksheetItemResult; controller: WorksheetController;
  lesson?: WorksheetLessonState; explainDisabled: boolean; onExplain: () => void; onViewLesson: () => void;
}) {
  const reading = controller.readingItems.includes(item.item_id);
  if (reading) return <p className="learning-worksheet-status" role="status">{tr("正在看你写的答案…")}</p>;
  const retry = (
    <button type="button" onClick={() => void controller.retry(item.item_id)}><RotateCcw size={18} aria-hidden="true" />{tr("再看一次")}</button>
  );
  if (result.status === "pending") return <div className="learning-worksheet-status">{retry}</div>;
  if (result.status === "unclear" || result.status === "service_error") return (
    <div className="learning-worksheet-status is-open" data-status={result.status}>
      <Confirmation key={result.recognized_text ?? ""} item={item} result={result} unreadable={controller.unreadableItemId === item.item_id}
        onConfirm={(text) => controller.confirm(item.item_id, text)} />
      {result.status === "service_error" ? retry : null}
    </div>
  );
  return (
    <div className="learning-worksheet-status" data-status={result.status}>
      <strong>{result.status === "correct" ? tr("答对了") : result.status === "unanswered" ? tr("还没有作答") : tr("还不对")}</strong>
      {lesson === "asking" ? <span role="status">{tr("正在准备讲解…")}</span> : (
        <button type="button" data-testid={`worksheet-explain-${item.item_id}`} disabled={!lesson && explainDisabled} onClick={lesson ? onViewLesson : onExplain}>
          <Lightbulb size={18} aria-hidden="true" />{lesson ? tr("看这道题的讲解") : tr("讲解这道题")}
        </button>
      )}
    </div>
  );
}

/**
 * The worksheet on the board: a dashed frame at fixed world coordinates. While it is answered the learner's ink lies
 * over it; after submission it shows the strokes as they were and takes no more ink.
 */
export function WorksheetLayer({ controller, writing, ink, onRetryInk, answered, refused, lessons, explainDisabled, onShowItem, onSubmit, onExplain, onViewLesson }: {
  controller: WorksheetController;
  /** A writing tool is on: the printed parts then refuse ink, and with no tool they let the board be moved. */
  writing: boolean;
  /** The learner's saved ink: until it is back, the worksheet cannot be handed in. */
  ink: "restoring" | "ready" | "failed";
  onRetryInk: () => void;
  answered: readonly string[];
  /** The learner just tried to write outside every box. */
  refused: boolean;
  lessons: Readonly<Record<string, WorksheetLessonState>>;
  explainDisabled: boolean;
  /** Moves the board to a question: with a pen in hand, dragging writes. */
  onShowItem: (itemId: string) => void;
  onSubmit: () => Promise<void>;
  onExplain: (itemId: string) => void;
  onViewLesson: (itemId: string) => void;
}) {
  useLocale();
  const { worksheet, submission, frozenInk, phase, choices, problem } = controller;
  const [warnedFor, setWarnedFor] = useState("");
  const [submitting, setSubmitting] = useState(false);
  if (!worksheet) return null;
  const { frame } = worksheet;
  const answering = phase === "answering";
  const printed = writing ? { "data-oll-ink-input": "ignore" } : {};
  const missing = unansweredItems(worksheet, choices, answered);
  const warned = missing.length > 0 && warnedFor === missing.join();
  const submit = () => {
    if (ink !== "ready") return;
    if (missing.length && !warned) { setWarnedFor(missing.join()); return; }
    setSubmitting(true);
    void onSubmit().finally(() => setSubmitting(false));
  };
  return (
    <section className={`learning-worksheet is-${phase}`} data-testid="learning-worksheet" aria-label={worksheet.title}
      style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }} {...(answering ? {} : printed)}>
      <header style={place(worksheet.header, frame)} {...printed}>
        <h2>{worksheet.title}</h2>
        <p>{!answering ? null : refused ? <span role="status">{tr("请写在答案框或草稿框里")}</span>
          : controller.startedElsewhere ? tr("这张试卷是在别的设备上开始的，那边写的内容不会出现在这里。") : tr("答案写在左边的框里，草稿写在右边。")}</p>
      </header>
      {worksheet.items.map((item, index) => {
        const next = worksheet.items[index + 1];
        const result = submission?.results.find((candidate) => candidate.item_id === item.item_id);
        const written = isWrittenItem(item);
        return (
          <article key={item.item_id} data-testid={`worksheet-item-${item.item_id}`} data-active={controller.activeItemId === item.item_id ? "" : undefined} style={place(item.item_bbox, frame)}>
            <div className="learning-worksheet-prompt" {...printed}><b>{item.label}</b><span>{item.prompt}</span>
              {answering && next ? <button type="button" data-testid={`worksheet-next-${item.item_id}`} onClick={() => onShowItem(next.item_id)}>{tr("下一题")}<ArrowDown size={18} aria-hidden="true" /></button> : null}</div>
            {written ? (<>
              <div className="learning-worksheet-box is-answer" data-testid={`worksheet-answer-${item.item_id}`} style={place(item.answer_bbox, item.item_bbox)}><small>{tr("答案")}</small></div>
              <div className="learning-worksheet-box is-scratch" data-testid={`worksheet-scratch-${item.item_id}`} style={place(item.scratch_bbox, item.item_bbox)}><small>{tr("草稿")}</small></div>
            </>) : (
              <div className="learning-worksheet-choices" role="radiogroup" aria-label={item.prompt} {...printed}>
                {item.choices.map((choice) => (
                  <button key={choice.choice_id} type="button" role="radio" aria-checked={choices[item.item_id] === choice.choice_id} disabled={!answering}
                    onClick={() => controller.choose(item.item_id, choice.choice_id)}>{choice.text}</button>
                ))}
              </div>
            )}
            {result ? (
              <div className="learning-worksheet-result" style={written
                ? { left: item.answer_bbox.x - item.item_bbox.x, top: item.answer_bbox.y + item.answer_bbox.height - item.item_bbox.y + 8, width: item.answer_bbox.width } : { left: 24, bottom: 4, right: 24 }}>
                <ItemResult item={item} result={result} controller={controller} lesson={lessons[item.item_id]} explainDisabled={explainDisabled}
                  onExplain={() => onExplain(item.item_id)} onViewLesson={() => onViewLesson(item.item_id)} />
              </div>
            ) : null}
          </article>
        );
      })}
      <footer style={place(worksheet.footer, frame)} {...printed}>
        {problem === "open" || problem === "submit" || problem === "read" ? (
          <p role="alert">{problem === "open" ? tr("暂时打不开这份练习，写过的都还在。") : problem === "submit" ? tr("还没交上去，写的都还在。") : tr("暂时没能批改，写的都还在。")}
            <button type="button" onClick={() => void controller.retry()}><RotateCcw size={18} aria-hidden="true" />{tr("重试")}</button></p>
        ) : problem === "confirm" ? <p role="alert">{tr("暂时没能记下来，请再点一次“就是它”。")}</p>
          : answering && ink !== "ready" ? (
            <p role="status">{ink === "failed" ? tr("写过的笔迹还没能打开，先不要交卷。") : tr("正在找回写过的笔迹…")}
              {ink === "failed" ? <button type="button" onClick={onRetryInk}><RotateCcw size={18} aria-hidden="true" />{tr("重试")}</button> : null}</p>
          ) : answering ? (<>
            <span role="status">{problem === "too_large" ? tr("写得太多，这次没能交上去。擦掉一些草稿，再交一次。") : problem === "refused" ? tr("这次没能交上去，写的都还在。检查一下，再交一次。") : warned ? tr("还有 {{v0}} 题没有答案。再点一次就交卷，交卷后不能改。", { v0: missing.length }) : ""}</span>
            <button type="button" className="is-primary" data-testid="worksheet-submit" disabled={submitting} onClick={submit}><Check size={20} aria-hidden="true" />{warned ? tr("仍要交卷") : tr("交卷")}</button>
          </>) : phase === "submitting" ? <span role="status">{tr("正在交卷…")}</span>
            : phase === "restoring" ? <span role="status">{tr("正在打开练习…")}</span> : null}
      </footer>
      {frozenInk ? <FrozenInk worksheet={worksheet} ink={frozenInk} /> : null}
    </section>
  );
}
