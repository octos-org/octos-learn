import { useCallback, useEffect, useRef } from "react";
import { acquireAwardHold } from "./award-events";

/** A pending board action ends on cancellation, replacement or unmount, even if its request never returns. */
export function useAwardTransition() {
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    pending.current?.();
    pending.current = null;
  }, []);
  return useCallback(() => {
    const release = acquireAwardHold();
    pending.current?.();
    pending.current = release;
    return {
      active: () => pending.current === release,
      finish: () => {
        if (pending.current === release) pending.current = null;
        release();
      },
    };
  }, []);
}
