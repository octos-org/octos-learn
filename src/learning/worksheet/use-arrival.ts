import { useEffect, useState } from "react";

/** As long as the board's own move takes. Where it does not glide, a quick second tap still finds nothing to press. */
const SETTLE_MS = 700;
const LOOK_MS = 60;

/**
 * Whether the board has come to rest at the page since it last changed. A board at rest is not enough: a finger lying
 * on it stops it on the way. `isAt` tells whether the page is where it was going.
 */
export function useArrival(board: HTMLElement, page: number, isAt: (page: number) => boolean): boolean {
  const [at, setAt] = useState({ page, arrived: true });
  if (at.page !== page) setAt({ page, arrived: false });
  const waiting = at.page !== page || !at.arrived;
  useEffect(() => {
    if (!waiting) return;
    const from = performance.now();
    let seen = "", timer = 0;
    const look = () => {
      const { left, top, width } = board.getBoundingClientRect(), now = [left, top, width].join();
      if (now === seen && performance.now() - from >= SETTLE_MS && isAt(page)) { setAt({ page, arrived: true }); return; }
      seen = now;
      timer = window.setTimeout(look, LOOK_MS);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [board, page, isAt, waiting]);
  return !waiting;
}
