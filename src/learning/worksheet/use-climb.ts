import { useEffect, useState } from "react";
import { useAwardTransition } from "../academy/use-award-transition";
import type { WorksheetController } from "./use-worksheet";
import { climbOf } from "./worksheet-contract";
import type { SpecialSheet } from "./worksheet-entry";
import type { WorksheetOnward } from "./worksheet-onward";

/**
 * The way up the tower from a marked worksheet. How far the account is can have changed since: a board may have been
 * deleted on another device or in another tab. So it is asked again when the learner comes back to the page, and before
 * going there; when another floor is next by then, the button says so and waits for another press.
 */
export function useClimb({ worksheet, submission, refresh }: Pick<WorksheetController, "worksheet" | "submission" | "refresh">, onSheet: ((sheet: SpecialSheet) => void) | undefined): Pick<WorksheetOnward, "climb" | "checking" | "onClimb"> {
  const [checking, setChecking] = useState(false);
  const climb = worksheet && submission ? climbOf(worksheet, submission) : null, offered = climb !== null;
  useEffect(() => {
    if (!offered) return;
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [offered, refresh]);
  const begin = useAwardTransition();
  const onClimb = async () => {
    if (!worksheet || !climb || !onSheet || checking) return;
    setChecking(true);
    // No medal comes up between the press and the next board.
    const transition = begin();
    try {
      const latestSubmission = await refresh();
      const now = latestSubmission?.();
      if (transition.active() && now && climbOf(worksheet, now)?.floor === climb.floor) onSheet({ mode: "tower", tower_floor: climb.floor });
    } finally { transition.finish(); setChecking(false); }
  };
  return { climb, checking, onClimb: () => void onClimb() };
}
