import { useEffect, useId, useRef } from "react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { LearnerProfileForm } from "./learner-profile-form";
import { useLearnerProfile } from "./use-learner-profile";

/** The profile form over the page. Always optional: skipping it, or Escape, gives null and goes on. */
export function LearnerProfileDialog({ title, intro, submitLabel, onDone }: {
  title: string; intro: string; submitLabel?: string; onDone: (profile: LearnerProfileFields | null) => void;
}) {
  useLocale();
  const { view, save } = useLearnerProfile();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current, before = document.activeElement;
    if (!element) return;
    if (typeof element.showModal === "function") element.showModal(); else element.setAttribute("open", "");
    return () => { if (before instanceof HTMLElement) before.focus(); };
  }, []);
  return (
    <dialog ref={dialog} className="learner-profile-dialog" aria-labelledby={titleId} data-testid="learner-profile-dialog"
      onCancel={(event) => { event.preventDefault(); onDone(null); }}>
      <header><h2 id={titleId}>{title}</h2><p>{intro}</p></header>
      <LearnerProfileForm view={view} save={save} submitLabel={submitLabel} onSaved={onDone}
        secondary={<button type="button" className="workbench-button" data-testid="learner-profile-skip" onClick={() => onDone(null)}>{tr("稍后再填")}</button>} />
    </dialog>
  );
}
