import { useId, useState, type FormEvent, type ReactNode } from "react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { cutText } from "../clip-text";
import { AGE_RANGE, CHALLENGE_STYLES, CURRICULA, DEFAULT_CHALLENGE_STYLE, DEFAULT_CURRICULUM, GRADES, NOTES_LIMIT, SKILLS, TERMS,
  type ChallengeStyle, type Curriculum, type Grade, type LearnerProfileFields, type SkillId, type Term } from "../../../services/learning-history/learner-profile-contract.mjs";
import { cleanNotes, curriculumLabel, gradeLabel, skillLabel, splitGradeTerm, styleHint, styleLabel, termLabel } from "./learner-profile-labels";
import type { LearnerProfileSaved, LearnerProfileView } from "./learner-profile-sync";
import "./learner-profile.css";

interface Draft { curriculum: Curriculum; grade: Grade | ""; term: Term; age: string; excluded: SkillId[]; style: ChallengeStyle; notes: string }
/** August to January is the first half of a school year in most places. */
const termNow = (month = new Date().getMonth()): Term => month >= 7 || month === 0 ? "autumn" : "spring";
const draftOf = (fields: LearnerProfileFields | null | undefined): Draft => fields
  ? { curriculum: fields.region_curriculum, ...splitGradeTerm(fields.grade_term), age: fields.age === undefined ? "" : String(fields.age), excluded: fields.excluded_skills, style: fields.challenge_style, notes: fields.notes ?? "" }
  : { curriculum: DEFAULT_CURRICULUM, grade: "", term: termNow(), age: "", excluded: [], style: DEFAULT_CHALLENGE_STYLE, notes: "" };

type Notice = "grade" | "age" | "failed" | LearnerProfileSaved["status"];
const noticeText = (notice: Notice): string => ({
  grade: tr("请先选年级"), age: tr("年龄请填 {{v0}} 到 {{v1}} 之间的数", { v0: AGE_RANGE.min, v1: AGE_RANGE.max }),
  failed: tr("没能保存，填的内容还在。请再试一次。"), saved: tr("保存好了，下一节课开始使用。"),
  queued: tr("先存在这台设备上了，联网后会自动保存到账号。"), conflict: tr("档案刚在别的设备上改过，现在显示的是最新内容。需要的话改好再保存一次。"),
})[notice];

/**
 * The whole profile on one page. `view` may still be loading, or change under it: what the learner has already touched
 * is never replaced, and saving it then asks the account, which knows if another device was first.
 */
export function LearnerProfileForm({ view, save, onSaved, submitLabel, secondary }: {
  view: LearnerProfileView | null;
  save: (fields: LearnerProfileFields, revision: number) => Promise<LearnerProfileSaved>;
  /** Saved to the account, or kept on this device until it can be. */
  onSaved?: (fields: LearnerProfileFields) => void;
  submitLabel?: string;
  secondary?: ReactNode;
}) {
  useLocale();
  const id = useId();
  const [offered, setOffered] = useState(view);
  /** What the answers were made from. */
  const [base, setBase] = useState(view);
  const [draft, setDraft] = useState(() => draftOf(view?.fields));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  if (view !== offered && !saving) {
    setOffered(view);
    if (!touched) { setBase(view); setDraft(draftOf(view?.fields)); }
  }
  const change = (part: Partial<Draft>) => { setDraft((current) => ({ ...current, ...part })); setTouched(true); setNotice(null); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!draft.grade) { setNotice("grade"); return; }
    const age = draft.age === "" ? undefined : Number(draft.age), notes = cleanNotes(draft.notes);
    if (age !== undefined && !(age >= AGE_RANGE.min && age <= AGE_RANGE.max)) { setNotice("age"); return; }
    const fields: LearnerProfileFields = { region_curriculum: draft.curriculum, grade_term: `${draft.grade}_${draft.term}`, ...(age === undefined ? {} : { age }),
      excluded_skills: SKILLS.filter((skill) => draft.excluded.includes(skill)), challenge_style: draft.style, ...(notes === undefined ? {} : { notes }) };
    setSaving(true); setNotice(null);
    try {
      const { status, view: stored } = await save(fields, base?.revision ?? 0);
      setBase(stored); setDraft(draftOf(stored.fields)); setTouched(false); setNotice(status);
      if (status !== "conflict") onSaved?.(fields);
    } catch { setNotice("failed"); }
    finally { setSaving(false); }
  };
  const problem = notice !== null && notice !== "saved" && notice !== "queued";
  return (
    <form className="learner-profile-form" data-testid="learner-profile-form" onSubmit={(event) => void submit(event)} noValidate>
      <div className="learner-profile-fields">
        <div className="learner-profile-row">
          <label className="learner-profile-field"><span>{tr("年级")}</span>
            <select value={draft.grade} aria-invalid={notice === "grade"} data-testid="learner-profile-grade" onChange={(event) => change({ grade: event.target.value as Grade })}>
              <option value="" disabled>{tr("请选择")}</option>
              {GRADES.map((grade) => <option key={grade} value={grade}>{gradeLabel(draft.curriculum, grade)}</option>)}
            </select></label>
          <fieldset className="learner-profile-field"><legend>{tr("学期")}</legend>
            <div className="learner-profile-chips">{TERMS.map((term) => (
              <label key={term} className="learner-profile-chip"><input type="radio" name={`${id}-term`} checked={draft.term === term} onChange={() => change({ term })} /><span>{termLabel(term)}</span></label>
            ))}</div></fieldset>
          <label className="learner-profile-field is-narrow"><span>{tr("年龄（选填）")}</span>
            <input value={draft.age} inputMode="numeric" autoComplete="off" aria-invalid={notice === "age"} onChange={(event) => change({ age: event.target.value.replace(/\D/gu, "").slice(0, 2) })} /></label>
          <label className="learner-profile-field"><span>{tr("课程体系")}</span>
            <select value={draft.curriculum} onChange={(event) => change({ curriculum: event.target.value as Curriculum })}>
              {CURRICULA.map((curriculum) => <option key={curriculum} value={curriculum}>{curriculumLabel(curriculum)}</option>)}
            </select></label>
        </div>
        <fieldset className="learner-profile-field"><legend>{tr("哪些还没学过？")}</legend>
          <p>{tr("点一下选中，讲解和题目会先避开它们。都学过就不用选。")}</p>
          <div className="learner-profile-chips">{SKILLS.map((skill) => (
            <label key={skill} className="learner-profile-chip"><input type="checkbox" checked={draft.excluded.includes(skill)}
              onChange={(event) => change({ excluded: event.target.checked ? [...draft.excluded, skill] : draft.excluded.filter((other) => other !== skill) })} /><span>{skillLabel(skill)}</span></label>
          ))}</div></fieldset>
        <fieldset className="learner-profile-field"><legend>{tr("题目风格")}</legend>
          <div className="learner-profile-styles">{CHALLENGE_STYLES.map((style) => (
            <label key={style} className="learner-profile-chip is-card"><input type="radio" name={`${id}-style`} checked={draft.style === style} onChange={() => change({ style })} />
              <span><b>{styleLabel(style)}</b><small>{styleHint(style)}</small></span></label>
          ))}</div></fieldset>
        <label className="learner-profile-field"><span>{tr("喜欢什么？（选填）")}</span>
          {/* Not cut while an input method is still composing: that would break the word being typed. */}
          <input value={draft.notes} autoComplete="off" placeholder={tr("比如：喜欢火车和恐龙")} aria-describedby={`${id}-notes`}
            onChange={(event) => change({ notes: (event.nativeEvent as InputEvent).isComposing ? event.target.value : cutText(event.target.value, NOTES_LIMIT) })}
            onCompositionEnd={(event) => change({ notes: cutText(event.currentTarget.value, NOTES_LIMIT) })} />
          <small id={`${id}-notes`}>{tr("老师举例子时会用到，不影响出什么题。")}</small></label>
      </div>
      <footer className="learner-profile-actions">
        <p role={problem ? "alert" : "status"} data-notice={notice ?? undefined}>{notice ? noticeText(notice) : null}</p>
        {secondary}
        <button type="submit" className="workbench-button workbench-button-primary" disabled={saving}>{saving ? tr("正在保存…") : submitLabel ?? tr("保存")}</button>
      </footer>
    </form>
  );
}
