import { useEffect, useState } from "react";
import type { CameraSnapshot, MountedInfiniteBoard } from "octos-lesson-language/web-runtime";
import { isPaged, type Worksheet } from "./worksheet-contract";
import { shownSheet } from "./worksheet-geometry";
import { visiblePages } from "./worksheet-window";

export type WorksheetCamera = Pick<MountedInfiniteBoard["view"], "getCameraSnapshot" | "subscribeCamera" | "subscribeCameraSettled">;
const SAFETY_MS = 700;

/** Grading waits for the actual glide. Submission also waits out a second
 * tap, even on a reduced-motion board where the move can be immediate. */
export function useArrival(board: WorksheetCamera | undefined, page: number, isAt: (page: number, snapshot: CameraSnapshot) => boolean, worksheet: Worksheet | null) {
  const [visible, setVisible] = useState<number[]>([]);
  const [at, setAt] = useState({ page, settled: !board, onPage: !board, safe: true });
  if (at.page !== page) setAt({ page, settled: !board, onPage: !board, safe: false });
  useEffect(() => {
    if (!board) return;
    const paper = worksheet && !isPaged(worksheet) ? shownSheet(worksheet, true) : worksheet;
    let moving = false;
    const check = (snapshot: CameraSnapshot) => {
      if (moving && !snapshot.settled) return;
      moving = !snapshot.settled;
      const { settled } = snapshot;
      const onPage = settled && isAt(page, snapshot);
      if (settled && paper) {
        const pages = visiblePages(paper, snapshot, false);
        setVisible((old) => old.length === pages.length && old.every((p, i) => pages[i] === p) ? old : pages);
      }
      setAt((old) => old.page !== page || (old.settled === settled && old.onPage === onPage) ? old : { ...old, settled, onPage });
    };
    check(board.getCameraSnapshot());
    const unsubscribe = board.subscribeCameraSettled(check);
    // A stationary press outside an ink box changes settled twice but
    // never starts a camera move, so only the ordinary frames report it.
    const stop = board.subscribeCamera((_, frame) => check(frame));
    return () => { stop(); unsubscribe(); };
  }, [board, page, isAt, worksheet]);
  useEffect(() => {
    if (at.safe) return;
    const timer = window.setTimeout(() => {
      const frame = board?.getCameraSnapshot();
      setAt({ page, safe: true, settled: !frame || frame.settled, onPage: !frame || frame.settled && isAt(page, frame) });
    }, SAFETY_MS);
    return () => window.clearTimeout(timer);
  }, [board, page, isAt, at.safe]);
  return { visible: board && worksheet && at.settled ? visible : [], settled: at.page === page && at.settled, arrived: at.page === page && at.safe && at.onPage };
}
