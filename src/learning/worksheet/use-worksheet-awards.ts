import { useEffect } from "react";
import { getToken } from "@/api/client";
import { holdAwards } from "../academy/award-events";
import { openHistoryApi } from "../history/history-api";
import type { GradingShow } from "./use-grading-show";
import type { WorksheetController } from "./use-worksheet";
import { worksheetPercent } from "./worksheet-contract";

/**
 * Awards for a worksheet. The service has recorded the mark by the time the page knows it; reading the achievements then
 * brings the new ones to the ceremony host. The ceremony waits until the learner is done writing, and until the marks,
 * the mark out of 100, the teacher's word and the confetti have had their turn.
 */
export function useWorksheetAwards({ worksheet, submission, phase }: Pick<WorksheetController, "worksheet" | "submission" | "phase">, show: GradingShow, shown: boolean): void {
  const percent = worksheet && submission ? worksheetPercent(worksheet, submission.results) : null;
  const marked = submission && percent !== null && show.scored ? `${submission.submission_id}:${percent}` : null;
  useEffect(() => {
    const token = marked && getToken();
    // Not reached: the award is still new the next time anything reads the achievements.
    if (token) void openHistoryApi(token).then((api) => api.achievements()).catch(() => undefined);
  }, [marked]);
  const holder = worksheet ? `worksheet:${worksheet.worksheet_id}` : null;
  const busy = shown && (phase === "answering" || phase === "submitting" || phase === "submitted" && (percent === null || show.busy));
  useEffect(() => {
    if (!holder) return;
    holdAwards(holder, busy);
    return () => holdAwards(holder, false);
  }, [holder, busy]);
}
