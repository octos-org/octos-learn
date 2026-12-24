import { useEffect, useRef, useState } from "react";
import { Castle } from "lucide-react";
import { tr } from "@/i18n";
import { holdAwards } from "../academy/award-events";
import type { WorksheetController } from "./use-worksheet";
import { climbOf, type Climb } from "./worksheet-contract";
import type { SpecialSheet } from "./worksheet-entry";
import { AgainButton, type WorksheetAgain } from "./worksheet-start";

/** Where a marked worksheet leads to: another one like it, and a floor of the tower when it went well. */
export interface WorksheetOnward { again: WorksheetAgain; climb: Climb | null; checking: boolean; onClimb: () => void }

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
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const onClimb = async () => {
    if (!worksheet || !climb || !onSheet || checking) return;
    setChecking(true);
    // No medal comes up between the press and the next board.
    holdAwards("worksheet-climb", true);
    try {
      const now = await refresh();
      if (here.current && (!now || climbOf(worksheet, now)?.floor === climb.floor)) onSheet({ mode: "tower", tower_floor: climb.floor });
    } finally { holdAwards("worksheet-climb", false); setChecking(false); }
  };
  return { climb, checking, onClimb: () => void onClimb() };
}

const climbLabel = ({ floor, from }: Climb): string => ({
  first: () => tr("挑战更难一层"), next: () => tr("挑战第 {{v0}} 层", { v0: floor }), on: () => tr("继续挑战第 {{v0}} 层", { v0: floor }), retry: () => tr("再闯第 {{v0}} 层", { v0: floor }),
})[from]();

export const OnwardButtons = ({ onward: { again, climb, checking, onClimb }, place = "" }: { onward: WorksheetOnward; place?: string }) => (<>
  {climb ? <button type="button" className="worksheet-climb" data-testid={`worksheet-climb${place}`} data-floor={climb.floor} disabled={checking} onClick={onClimb}>
    <Castle size={18} aria-hidden="true" />{climbLabel(climb)}</button> : null}
  <AgainButton again={again} testId={`worksheet-again${place}`} />
</>);
