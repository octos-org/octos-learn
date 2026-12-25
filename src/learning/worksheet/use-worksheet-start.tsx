import { useCallback, useState, type ReactNode } from "react";
import { ClipboardPenLine } from "lucide-react";
import { tr } from "@/i18n";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { getSelectedProfileId, getToken } from "@/api/client";
import { useAwardTransition } from "../academy/use-award-transition";
import { openHistoryApi } from "../history/history-api";
import { useSelectedProfile, useSignedInToken } from "../history/use-signed-in-token";
import { useLearnerProfilePrompt } from "../learner-profile/use-learner-profile-prompt";
import { rememberChoice, rememberedChoice } from "./worksheet-choice";
import type { QuizChoice, SpecialSheet } from "./worksheet-entry";
import { StartPanel, type WorksheetAgain } from "./worksheet-start";

/**
 * The way into a new worksheet: a button for the bar over the composer, and what it opens. A learner without a profile
 * is asked for it first and goes straight on, also after skipping it. Everything open closes when another account signs
 * in, and nothing starts any more once the learner has left the page.
 */
export function useWorksheetStart(onStart: ((sheet: QuizChoice | SpecialSheet) => void) | undefined): { button: ReactNode; panel: ReactNode; again: WorksheetAgain | undefined } {
  const { ask, dialog } = useLearnerProfilePrompt();
  const token = useSignedInToken(), profileId = useSelectedProfile();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<{ token: string; profileId: string | null; owner: string | null; profile: LearnerProfileFields | null; first: QuizChoice } | null>(null);
  if (open && (open.token !== token || open.profileId !== profileId)) setOpen(null);
  const [failed, setFailed] = useState(false);
  const begin = useAwardTransition();
  const start = useCallback(async (again: boolean) => {
    const asked = getToken();
    if (!asked || asked !== token || getSelectedProfileId() !== profileId || asking) return;
    const transition = begin();
    const still = () => transition.active() && getToken() === asked && getSelectedProfileId() === profileId;
    setAsking(true);
    setFailed(false);
    try {
      const api = await openHistoryApi(asked).catch(() => null);
      if (!still() || (api && profileId && api.owner !== profileId)) return;
      // Without the account its last choice is not known, and nothing on the screen would say that another one was made.
      if (again && !api) { setFailed(true); return; }
      const answer = await ask(api);
      if (!still()) return;
      // Dismissing the form is no wish for a worksheet. The panel comes with a choice of its own, so it still opens.
      if (again && answer === undefined) return;
      const owner = api?.owner ?? null, profile = answer ?? null, first = rememberedChoice(owner, profile);
      if (again) onStart?.(first); else setOpen({ token: asked, profileId, owner, profile, first });
    } finally { transition.finish(); setAsking(false); }
  }, [ask, asking, begin, onStart, profileId, token]);
  if (!onStart) return { button: null, panel: null, again: undefined };
  return {
    button: <button type="button" className="worksheet-start-button" data-testid="worksheet-start-button" data-air-command="start-worksheet" disabled={asking} onClick={() => void start(false)}>
      <ClipboardPenLine size={16} aria-hidden="true" />{tr("出张试卷")}</button>,
    panel: <>{dialog}{open && open.token === token && open.profileId === profileId ? <StartPanel first={open.first} profile={open.profile} onClose={() => setOpen(null)}
      onStart={(choice) => {
        if (getToken() !== open.token || getSelectedProfileId() !== open.profileId) return;
        if (!("mode" in choice)) rememberChoice(open.owner, open.profile, choice);
        onStart(choice);
      }} /> : null}</>,
    again: { start: () => void start(true), busy: asking, failed },
  };
}
