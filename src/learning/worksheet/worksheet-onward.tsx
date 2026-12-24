import { Castle } from "lucide-react";
import { tr } from "@/i18n";
import type { Climb } from "./worksheet-contract";
import type { SpecialSheet } from "./worksheet-entry";
import { AgainButton, type WorksheetAgain } from "./worksheet-start";

/** Where a marked worksheet leads to: another one like it, and a floor of the tower when it went well. */
export interface WorksheetOnward { again: WorksheetAgain; climb: Climb | null; onSheet: (sheet: SpecialSheet) => void }

const climbLabel = ({ floor, from }: Climb): string => ({
  first: () => tr("挑战更难一层"), next: () => tr("挑战第 {{v0}} 层", { v0: floor }), on: () => tr("继续挑战第 {{v0}} 层", { v0: floor }), retry: () => tr("再闯第 {{v0}} 层", { v0: floor }),
})[from]();

export const OnwardButtons = ({ onward: { again, climb, onSheet }, place = "" }: { onward: WorksheetOnward; place?: string }) => (<>
  {climb ? <button type="button" className="worksheet-climb" data-testid={`worksheet-climb${place}`} data-floor={climb.floor} onClick={() => onSheet({ mode: "tower", tower_floor: climb.floor })}>
    <Castle size={18} aria-hidden="true" />{climbLabel(climb)}</button> : null}
  <AgainButton again={again} testId={`worksheet-again${place}`} />
</>);
