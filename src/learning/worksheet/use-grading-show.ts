import { useEffect, useState } from "react";
import { tr } from "@/i18n";
import { isPaged, isSettled, worksheetPercent, type WorksheetItemResult } from "./worksheet-contract";
import { pageOfItem } from "./worksheet-geometry";
import { scoreDuration, type PenState } from "./red-pen-drawing";
import type { MarkKind } from "./red-pen";
import type { WorksheetController } from "./use-worksheet";

/** From one mark on a page to the next, and how long the last of them takes. */
const NEXT_MARK_MS = 170;
const MARK_MS = 1100;
/** Turning the page takes this long. */
const TURN_MS = 450;

export const markKind = (result: WorksheetItemResult): MarkKind => !isSettled(result) ? "open" : result.status === "correct" ? "right" : "wrong";
export const markLabel = (result: WorksheetItemResult): string => !isSettled(result) ? tr("还要你确认") : result.status === "correct" ? tr("答对了") : result.status === "incorrect" ? tr("还不对") : tr("还没有作答");
export interface GradingShow {
  mark(itemId: string): { state: PenState; start: number };
  score: { state: PenState; start: number };
  /** The mark out of 100 has just been written, before the learner's eyes. */
  settled: number | null;
  onSettledShown(): void;
}
interface Drawn { submissionId: string; marks: Readonly<Record<string, MarkKind>>; percent: number | null }

/**
 * Which marks are still to be drawn. What was marked before this board was opened is on the paper from the start; what
 * is marked from then on is drawn once, when the learner is there to see it: a page's marks as they turn to it, and the
 * mark out of 100 once the last question is settled.
 */
export function useGradingShow({ worksheet, submission, phase, readingItems }: Pick<WorksheetController, "worksheet" | "submission" | "phase" | "readingItems">, page: number, shown: boolean): GradingShow {
  /** Handed in here and now: then nothing of it has been marked before. */
  const [handedIn, setHandedIn] = useState(false);
  const handing = phase === "answering" || phase === "submitting" || handedIn && phase === "submitted";
  if (handedIn !== handing) setHandedIn(handing);
  const marks: Record<string, MarkKind> = Object.fromEntries((submission?.results ?? []).filter((result) => !readingItems.includes(result.item_id)).map((result) => [result.item_id, markKind(result)]));
  const percent = worksheet && submission ? worksheetPercent(worksheet, submission.results) : null;
  const [known, setKnown] = useState<Drawn | null>(null);
  const [settled, setSettled] = useState<number | null>(null);
  let drawn = known;
  if (submission && known?.submissionId !== submission.submission_id) {
    drawn = { submissionId: submission.submission_id, ...(handing ? { marks: {}, percent: null } : { marks, percent }) };
    setKnown(drawn);
  }
  // The learner went elsewhere: the moment is over.
  if (!shown && settled !== null) setSettled(null);
  const pageOf = (itemId: string) => isPaged(worksheet) ? pageOfItem(worksheet, itemId) : 0, here = isPaged(worksheet) ? page : 0;
  const fresh = Object.keys(marks).filter((itemId) => drawn && drawn.marks[itemId] !== marks[itemId]);
  const inSight = shown ? fresh.filter((itemId) => pageOf(itemId) === here) : [];
  const drawing = inSight.map((itemId) => `${itemId}:${marks[itemId]}`).join();
  const freshPercent = drawn && percent !== null && drawn.percent !== percent;
  const scoring = shown && freshPercent ? percent : null;
  const scoreStart = inSight.length ? TURN_MS + Math.min(inSight.length, 5) * NEXT_MARK_MS : 150;

  useEffect(() => {
    if (!drawing) return;
    const now = drawing.split(",").map((entry) => entry.split(":") as [string, MarkKind]);
    const timer = setTimeout(() => setKnown((current) => current && { ...current, marks: { ...current.marks, ...Object.fromEntries(now) } }), TURN_MS + now.length * NEXT_MARK_MS + MARK_MS);
    return () => clearTimeout(timer);
  }, [drawing]);
  const [startedAt, setStartedAt] = useState<{ percent: number; start: number } | null>(null);
  if (scoring === null ? startedAt !== null : startedAt?.percent !== scoring) setStartedAt(scoring === null ? null : { percent: scoring, start: scoreStart });
  const start = startedAt && startedAt.percent === scoring ? startedAt.start : scoreStart;
  useEffect(() => {
    if (scoring === null) return;
    const timer = setTimeout(() => { setKnown((current) => current && { ...current, percent: scoring }); setSettled(scoring); }, start + scoreDuration(scoring));
    return () => clearTimeout(timer);
  }, [scoring, start]);

  return {
    mark(itemId) {
      const turn = inSight.indexOf(itemId);
      // A single one is what the learner has just settled: at once. Several are what a page brings.
      return { state: turn >= 0 ? "drawing" : fresh.includes(itemId) ? "waiting" : "still", start: turn < 0 || inSight.length === 1 ? 0 : TURN_MS + turn * NEXT_MARK_MS };
    },
    score: { state: scoring !== null ? "drawing" : freshPercent ? "waiting" : "still", start },
    settled,
    onSettledShown: () => setSettled(null),
  };
}
