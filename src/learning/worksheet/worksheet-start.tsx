import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ClipboardPenLine, RotateCw } from "lucide-react";
import { getToken } from "@/api/client";
import { getLocale, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { QUESTION_COUNT, WARM_UP_COUNT, WORKSHEET_MIXED, WORKSHEET_STYLES, WORKSHEET_TOPICS } from "../../../services/learning-history/worksheet-request.mjs";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { holdAwards } from "../academy/award-events";
import { openHistoryApi } from "../history/history-api";
import { useSignedInToken } from "../history/use-signed-in-token";
import { countsProblem, styleLabel } from "../learner-profile/learner-profile-labels";
import { useLearnerProfilePrompt } from "../learner-profile/use-learner-profile-prompt";
import { rememberChoice, rememberedChoice } from "./worksheet-choice";
import { countOf, type QuizChoice, type SpecialSheet } from "./worksheet-entry";
import "./worksheet-start.css";

const topicLabel = (id: QuizChoice["topic"]): string => ({
  mixed: tr("综合"), intervals: tr("间隔与植树"), queues: tr("排队与重叠"), equalizing: tr("移多补少"),
  patterns: tr("找规律"), substitution: tr("代换与倒推"), reasoning: tr("巧算与推理"),
})[id];

/** The questions there are now are for one grade; anyone else is told so instead of finding out from the questions. */
const writtenFor = (profile: LearnerProfileFields | null) => !profile || (profile.region_curriculum === "cn_mainland" && profile.grade_term.startsWith("primary_2"));

function StartPanel({ first, profile, onStart, onClose }: { first: QuizChoice; profile: LearnerProfileFields | null; onStart: (choice: QuizChoice) => void; onClose: () => void }) {
  useLocale();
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
        <header><h2 id={titleId}>{tr("出张试卷")}</h2></header>
        {group(tr("题目风格"), "style", WORKSHEET_STYLES, styleLabel)}
        {group(tr("专题"), "topic", [WORKSHEET_MIXED, ...WORKSHEET_TOPICS], topicLabel)}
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

/**
 * The way into a new worksheet: a button for the bar over the composer, and what it opens. A learner without a profile
 * is asked for it first and goes straight on, also after skipping it. Everything open closes when another account signs
 * in, and nothing starts any more once the learner has left the page.
 */
export function useWorksheetStart(onStart: ((sheet: QuizChoice | SpecialSheet) => void) | undefined): { button: ReactNode; panel: ReactNode; again: WorksheetAgain | undefined } {
  const { ask, dialog } = useLearnerProfilePrompt();
  const token = useSignedInToken();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<{ token: string; owner: string | null; profile: LearnerProfileFields | null; first: QuizChoice } | null>(null);
  const [failed, setFailed] = useState(false);
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; holdAwards("worksheet-start", false); }; }, []);
  const start = useCallback(async (again: boolean) => {
    const asked = getToken();
    if (!asked || asking) return;
    const still = () => here.current && getToken() === asked;
    setAsking(true);
    setFailed(false);
    // No medal comes up between the press and the next board.
    holdAwards("worksheet-start", true);
    try {
      const api = await openHistoryApi(asked).catch(() => null);
      if (!still()) return;
      // Without the account its last choice is not known, and nothing on the screen would say that another one was made.
      if (again && !api) { setFailed(true); return; }
      const answer = await ask(api);
      if (!still()) return;
      // Dismissing the form is no wish for a worksheet. The panel comes with a choice of its own, so it still opens.
      if (again && answer === undefined) return;
      const owner = api?.owner ?? null, profile = answer ?? null, first = rememberedChoice(owner, profile);
      if (again) onStart?.(first); else setOpen({ token: asked, owner, profile, first });
    } finally { holdAwards("worksheet-start", false); setAsking(false); }
  }, [ask, asking, onStart]);
  if (!onStart) return { button: null, panel: null, again: undefined };
  return {
    button: <button type="button" className="worksheet-start-button" data-testid="worksheet-start-button" data-air-command="start-worksheet" disabled={asking} onClick={() => void start(false)}>
      <ClipboardPenLine size={16} aria-hidden="true" />{tr("出张试卷")}</button>,
    panel: <>{dialog}{open && open.token === token ? <StartPanel first={open.first} profile={open.profile} onClose={() => setOpen(null)}
      onStart={(choice) => { rememberChoice(open.owner, open.profile, choice); onStart(choice); }} /> : null}</>,
    again: { start: () => void start(true), busy: asking, failed },
  };
}
