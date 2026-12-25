import { useCallback, useEffect, useRef, useState } from "react";
import { tr } from "@/i18n";
import { isPaged, isSettled, worksheetPercent, type WorksheetItemResult } from "./worksheet-contract";
import { pageOfItem } from "./worksheet-geometry";
import { clock, scoreDuration } from "./score-timing";
import type { PenState } from "./red-pen-drawing";
import type { MarkKind } from "./red-pen";
import type { WorksheetController } from "./use-worksheet";

/** From one mark on a page to the next, and how long the last of them takes. */
const NEXT_MARK_MS = 170;
const MARK_MS = 1100;

export const markKind = (result: WorksheetItemResult): MarkKind => !isSettled(result) ? "open" : result.status === "correct" ? "right" : "wrong";
export const markLabel = (result: WorksheetItemResult): string => !isSettled(result) ? tr("还要你确认") : result.status === "correct" ? tr("答对了") : result.status === "incorrect" ? tr("还不对") : tr("还没有作答");
export interface GradingShow {
  mark(itemId: string): { state: PenState; start: number };
  /** `since`: when its drawing began, for a page that is turned to meanwhile. */
  score: { state: PenState; start: number; since?: number };
  /** Something in this answer was put right just now, not before the board was opened. */
  justCorrected(itemId: string): boolean;
  onCorrectionShown(itemId: string): void;
  /** The mark out of 100 has just been written, before the learner's eyes, and the teacher has something to say. */
  settled: number | null;
  onSettledShown(): void;
  /** The mark out of 100 has become known, or better, since the board was opened, and is not on the paper yet. */
  scored: boolean;
  /** Something of this is on the screen now, or about to be. */
  busy: boolean;
}
interface Shown {
  submissionId: string;
  marks: Readonly<Record<string, MarkKind>>;
  percent: number | null;
  /** What the teacher has said so far: once that it is marked, and once more should it become a full mark after that. */
  said: "nothing" | "marked" | "full";
  /** Corrections already on paper at open or revealed since. */
  corrected: readonly string[];
}

/**
 * Which marks are still to be drawn. What was marked before this board was opened is on the paper from the start; what
 * is marked from then on is drawn once, when the learner is there to see it: a page's marks as they turn to it, and the
 * mark out of 100 once the last question is settled.
 */
export function useGradingShow({ worksheet, submission, phase, readingItems, corrections }: Pick<WorksheetController, "worksheet" | "submission" | "phase" | "readingItems" | "corrections">, page: number, shown: boolean, cameraSettled = true, visible: readonly number[] = []): GradingShow {
  /** Handed in here and now: then nothing of it has been marked before. */
  const [handedIn, setHandedIn] = useState(false);
  const handing = phase === "answering" || phase === "submitting" || handedIn && phase === "submitted";
  if (handedIn !== handing) setHandedIn(handing);
  const results = (submission?.results ?? []).filter((result) => !readingItems.includes(result.item_id));
  const marks: Record<string, MarkKind> = Object.fromEntries(results.map((result) => [result.item_id, markKind(result)]));
  const percent = worksheet && submission ? worksheetPercent(worksheet, submission.results) : null;
  const [known, setKnown] = useState<Shown | null>(null);
  const [settled, setSettled] = useState<number | null>(null);
  const submissionId = submission?.submission_id;
  const onCorrectionShown = useCallback((itemId: string) => {
    setKnown((current) => !current || current.submissionId !== submissionId || current.corrected.includes(itemId)
      ? current : { ...current, corrected: [...current.corrected, itemId] });
  }, [submissionId, setKnown]);
  let drawn = known;
  if (!submission && known) setKnown(null);
  if (submission && known?.submissionId !== submission.submission_id) {
    drawn = { submissionId: submission.submission_id, corrected: Object.keys(corrections),
      ...(handing ? { marks: {}, percent: null, said: "nothing" } : { marks, percent, said: percent === null ? "nothing" : percent === 100 ? "full" : "marked" }) };
    setKnown(drawn);
  }
  // The learner went elsewhere, or what was said is no longer so: the moment is over.
  if (settled !== null && (!shown || settled !== percent)) setSettled(null);
  const pageOf = (itemId: string) => isPaged(worksheet) ? pageOfItem(worksheet, itemId) : 0, here = isPaged(worksheet) ? page : 0;
  const fresh = (id: string) => drawn && marks[id] !== undefined && drawn.marks[id] !== marks[id];
  // Focus can stay with a lesson while the learner pans back to the paper.
  // Only actually visible pages count here, never the preloaded neighbours.
  const pending = results.filter(({ item_id, source }) => fresh(item_id)
    && (source === "learner" || (shown && pageOf(item_id) === here) || visible.includes(pageOf(item_id))))
    .map(({ item_id }) => item_id);
  const inSight = cameraSettled ? pending : [];
  // A single one is what the learner has just settled: at once. Several are what a page brings.
  const startOf = (itemId: string) => inSight.length === 1 ? 0 : inSight.indexOf(itemId) * NEXT_MARK_MS;
  const freshPercent = drawn && percent !== null && drawn.percent !== percent;

  /** The marks being drawn, each with the time it is done. One that is done stays so when the page is turned. */
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const now = new Set<string>();
    for (const itemId of inSight) {
      const kind = marks[itemId]!, key = `${submission!.submission_id}:${itemId}:${kind}`;
      now.add(key);
      if (!timers.current.has(key)) timers.current.set(key, setTimeout(() => setKnown((current) => current && { ...current, marks: { ...current.marks, [itemId]: kind } }), startOf(itemId) + MARK_MS));
    }
    for (const [key, timer] of timers.current) if (!now.has(key)) { clearTimeout(timer); timers.current.delete(key); }
  });
  useEffect(() => { const all = timers.current; return () => { all.forEach(clearTimeout); all.clear(); }; }, []);

  /** The mark out of 100 being written goes on where it is while pages are turned. */
  const [writing, setWriting] = useState<{ percent: number; start: number; since: number } | null>(null);
  const scoring = freshPercent && (shown || visible.length || pending.length || writing?.percent === percent) ? percent : null;
  if (writing && writing.percent !== scoring) setWriting(null);
  else if (!writing && cameraSettled && scoring !== null) {
    setWriting({ percent: scoring, start: inSight.length ? Math.min(inSight.length, 5) * NEXT_MARK_MS : 150, since: clock() });
  }
  const said = drawn?.said;
  useEffect(() => {
    if (!writing) return;
    const full = writing.percent === 100;
    const timer = setTimeout(() => {
      setKnown((current) => current && { ...current, percent: writing.percent, said: full ? "full" : "marked" });
      // A better mark after a correction is written anew, but the teacher does not say the same again.
      if (full ? said !== "full" : said === "nothing") setSettled(writing.percent);
    }, writing.start + scoreDuration(writing.percent));
    return () => clearTimeout(timer);
  }, [writing, said]);

  return {
    mark: (itemId) => inSight.includes(itemId) ? { state: "drawing", start: startOf(itemId) } : { state: fresh(itemId) ? "waiting" : "still", start: 0 },
    score: writing && writing.percent === scoring ? { state: "drawing", start: writing.start, since: writing.since } : { state: freshPercent ? "waiting" : "still", start: 0 },
    justCorrected: (itemId) => drawn !== null && Object.hasOwn(corrections, itemId) && !drawn.corrected.includes(itemId),
    onCorrectionShown,
    settled,
    onSettledShown: () => setSettled(null),
    scored: Boolean(freshPercent),
    busy: Boolean(freshPercent) || settled !== null || pending.length > 0,
  };
}
