import { useEffect, useState } from "react";
import type { CameraSnapshot, MountedInfiniteBoard } from "octos-lesson-language/web-runtime";

export type WorksheetCamera = Pick<MountedInfiniteBoard["view"], "getCameraSnapshot" | "subscribeCamera" | "subscribeCameraSettled">;
const SAFETY_MS = 700;

/** Grading waits for the actual glide. Submission also waits out a second
 * tap, even on a reduced-motion board where the move can be immediate. */
export function useArrival(board: WorksheetCamera | undefined, page: number, isAt: (page: number, snapshot: CameraSnapshot) => boolean) {
  const [at, setAt] = useState({ page, settled: !board, safe: true });
  if (at.page !== page) setAt({ page, settled: false, safe: false });
  useEffect(() => {
    if (!board) return;
    let moving = false;
    const check = (snapshot: CameraSnapshot) => {
      if (moving && !snapshot.settled) return;
      moving = !snapshot.settled;
      const settled = snapshot.settled && isAt(page, snapshot);
      setAt((old) => old.page !== page || old.settled === settled ? old : { ...old, settled });
    };
    const unsubscribe = board.subscribeCameraSettled(check);
    // A transition can finish before React subscribes. A later gesture can
    // interrupt an arrival even when the chosen page has not changed.
    let replay = true;
    const stop = board.subscribeCamera((_, frame) => {
      if (replay || !frame.settled) check(frame);
      replay = false;
    });
    return () => { stop(); unsubscribe(); };
  }, [board, page, isAt]);
  useEffect(() => {
    if (at.safe) return;
    const timer = window.setTimeout(() => {
      const frame = board?.getCameraSnapshot();
      setAt({ page, safe: true, settled: !frame || frame.settled && isAt(page, frame) });
    }, SAFETY_MS);
    return () => window.clearTimeout(timer);
  }, [board, page, isAt, at.safe]);
  return { settled: at.page === page && at.settled, arrived: at.page === page && at.safe && at.settled };
}
