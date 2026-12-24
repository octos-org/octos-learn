import { useCallback, useEffect, useId, useRef, useState } from "react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { LearnerProfileForm } from "./learner-profile-form";
import { useLearnerProfile } from "./use-learner-profile";

/**
 * The profile form over the page. Always optional: skipping it, or Escape, gives null and goes on. So does another
 * account signing in, which was not the one asked. `onDone` is called once. With `onDismiss`, Escape and the system's
 * way back are told apart from skipping, and call that instead.
 */
export function LearnerProfileDialog({ title, intro, submitLabel, onDone, onDismiss }: {
  title: string; intro: string; submitLabel?: string; onDone: (profile: LearnerProfileFields | null) => void; onDismiss?: () => void;
}) {
  useLocale();
  const { account, view, save } = useLearnerProfile();
  const [asked] = useState(account);
  const done = useRef(false);
  const finish = useCallback((profile: LearnerProfileFields | null) => { if (!done.current) { done.current = true; onDone(profile); } }, [onDone]);
  useEffect(() => { if (account !== asked) finish(null); }, [account, asked, finish]);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current, before = document.activeElement;
    if (!element) return;
    if (typeof element.showModal === "function") element.showModal(); else element.setAttribute("open", "");
    return () => { if (before instanceof HTMLElement) before.focus(); };
  }, []);
  return (
    <dialog ref={dialog} className="learner-profile-dialog" aria-labelledby={titleId} data-testid="learner-profile-dialog" data-oll-ink-input="ignore"
      onCancel={(event) => {
        event.preventDefault();
        if (!onDismiss) finish(null); else if (!done.current) { done.current = true; onDismiss(); }
      }}>
      <header><h2 id={titleId}>{title}</h2><p>{intro}</p></header>
      <LearnerProfileForm account={account} view={view} save={save} submitLabel={submitLabel} onSaved={finish}
        secondary={<button type="button" className="workbench-button" data-testid="learner-profile-skip" onClick={() => finish(null)}>{tr("稍后再填")}</button>} />
    </dialog>
  );
}
