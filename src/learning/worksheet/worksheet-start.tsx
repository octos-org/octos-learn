import { useEffect, useId, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import { getLocale, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { QUESTION_COUNT, WARM_UP_COUNT, WORKSHEET_MIXED, WORKSHEET_STYLES, WORKSHEET_TOPICS } from "../../../services/learning-history/worksheet-request.mjs";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { countsProblem, styleLabel } from "../learner-profile/learner-profile-labels";
import { countOf, type QuizChoice, type SpecialSheet } from "./worksheet-entry";
import { useMistakeBook, worksheetTopicLabel } from "./use-mistake-book";
import "./worksheet-start.css";

/** The questions there are now are for one grade; anyone else is told so instead of finding out from the questions. */
const writtenFor = (profile: LearnerProfileFields | null) => !profile || (profile.region_curriculum === "cn_mainland" && profile.grade_term.startsWith("primary_2"));

export function StartPanel({ first, profile, onStart, onClose }: { first: QuizChoice; profile: LearnerProfileFields | null; onStart: (choice: QuizChoice | SpecialSheet) => void; onClose: () => void }) {
  useLocale();
  const { data: book } = useMistakeBook();
  const [choice, setChoice] = useState(first);
  const [counts, setCounts] = useState({ warmup_count: String(first.warmup_count), question_count: String(first.question_count) });
  const [checked, setChecked] = useState(false);
  const [starting, setStarting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId(), name = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal === "function") element.showModal(); else element.setAttribute("open", "");
    element.querySelector<HTMLButtonElement>("[data-testid='worksheet-start']")?.focus();
  }, []);
  const group = <T extends string>(title: string, field: "style" | "topic", values: readonly T[], label: (value: T) => string) => (
    <fieldset><legend>{title}</legend><div>{values.map((value) => (
      <label key={value}><input type="radio" name={`${name}-${field}`} value={value} checked={choice[field] === value} onChange={() => setChoice((current) => ({ ...current, [field]: value }))} /><span>{label(value)}</span></label>
    ))}</div></fieldset>
  );
  const warmUps = countOf(WARM_UP_COUNT, counts.warmup_count), questions = countOf(QUESTION_COUNT, counts.question_count);
  const wrong = checked && (warmUps === undefined || questions === undefined);
  const start = () => {
    setChecked(true);
    if (warmUps === undefined || questions === undefined) {
      dialog.current?.querySelector<HTMLInputElement>(`[data-testid='worksheet-start-${warmUps === undefined ? "warm-ups" : "questions"}']`)?.focus();
      return;
    }
    setStarting(true);
    onStart({ ...choice, warmup_count: warmUps, question_count: questions });
  };
  const count = (field: keyof typeof counts, label: string, valid: boolean, testId: string) => (
    <label><span>{label}</span><input value={counts[field]} inputMode="numeric" autoComplete="off" aria-invalid={checked && !valid} aria-describedby={wrong ? `${name}-wrong` : undefined} data-testid={testId}
      onFocus={(event) => event.target.select()} onChange={(event) => { const text = event.target.value; setCounts((current) => ({ ...current, [field]: text })); }}
      onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && !starting) start(); }} /></label>
  );
  // The dialog covers the board, so that a pen on it never draws behind the panel.
  return (
    <dialog ref={dialog} className="worksheet-start" aria-labelledby={titleId} data-testid="worksheet-start-panel" data-oll-ink-input="ignore"
      onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section>
        <header>
          <h2 id={titleId}>{tr("出张试卷")}</h2>
          {book && book.open_count > 0 && <button type="button" className="worksheet-review-start" disabled={starting}
            onClick={() => { setStarting(true); onStart({ mode: "review" }); }}>
            <RotateCw size={17} aria-hidden="true" />{tr("错题回炉卷（待消 {{v0}} 类错题）", { v0: book.open_count })}
          </button>}
        </header>
        {group(tr("题目风格"), "style", WORKSHEET_STYLES, styleLabel)}
        {group(tr("专题"), "topic", [WORKSHEET_MIXED, ...WORKSHEET_TOPICS], worksheetTopicLabel)}
        <div className="worksheet-start-counts">
          {count("warmup_count", tr("热身题（{{v0}}–{{v1}}）", { v0: WARM_UP_COUNT.min, v1: WARM_UP_COUNT.max }), warmUps !== undefined, "worksheet-start-warm-ups")}
          {count("question_count", tr("正卷题（{{v0}}–{{v1}}）", { v0: QUESTION_COUNT.min, v1: QUESTION_COUNT.max }), questions !== undefined, "worksheet-start-questions")}
        </div>
        {writtenFor(profile) && getLocale() === "zh-CN" ? null : <p className="worksheet-start-note">{tr("现在的题目是中文的，按小学二年级下学期准备。")}</p>}
        <footer>
          {wrong ? <p id={`${name}-wrong`} role="alert">{countsProblem()}</p> : null}
          <button type="button" onClick={onClose}>{tr("取消")}</button>
          <button type="button" className="is-primary" data-testid="worksheet-start" disabled={starting} onClick={start}>{tr("开始")}</button>
        </footer>
      </section>
    </dialog>
  );
}

/** Another worksheet like the ones before, without a question asked. */
export interface WorksheetAgain { start: () => void; busy: boolean;
  /** The last press led nowhere, for want of a connection. */
  failed: boolean }
export const AgainButton = ({ again, testId }: { again: WorksheetAgain; testId: string }) => (
  <button type="button" className="worksheet-again" data-testid={testId} disabled={again.busy} onClick={again.start}><RotateCw size={18} aria-hidden="true" /><span role="status">{again.failed ? tr("没连上，再点一次") : tr("再来一套练习")}</span></button>
);
