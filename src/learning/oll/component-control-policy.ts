// Where a component card's parameter controls are shown: docked under every card, or put away until the lesson is over.
// One answer for the whole board, read by the live layout and by whole-Step planning alike, for every lesson.

import { useEffect, useMemo } from "react";
import { hasStoredInk } from "../learning-document-store";

/** New boards collapse panels by default on Web and Android. */
export const collapsedControlsEnabled = (): boolean => import.meta.env.VITE_COLLAPSED_COMPONENT_CONTROLS !== "false";

const inkControlsKey = (sessionId: string) => `octos-learning-ink-controls:v1:${sessionId}`;

function writtenOnCollapsed(sessionId: string): boolean {
  try {
    return localStorage.getItem(inkControlsKey(sessionId)) === "collapsed";
  } catch {
    return false;
  }
}

/**
 * Whether this board's component controls are put away. Docked controls take room between the cards and handwriting has
 * its own place on the board, so a board with handwriting keeps the way it was written on, whatever the build asks.
 */
export function useCollapsedControls({ enabled, sessionId, mergeSourceId, hasInk }: {
  enabled: boolean;
  sessionId: string | undefined;
  mergeSourceId: string | undefined;
  /** The board shows handwriting now. */
  hasInk: boolean;
}): boolean {
  const written = useMemo(() => {
    const ids = [sessionId, mergeSourceId].filter((id) => id !== undefined);
    if (ids.some(writtenOnCollapsed)) return true;
    return ids.some((id) => hasStoredInk(`octos-learning-ink:v1:${id}`)) ? false : undefined;
  }, [sessionId, mergeSourceId]);
  const collapsed = written ?? enabled;
  useEffect(() => {
    if (!collapsed || !hasInk || !sessionId) return;
    try {
      localStorage.setItem(inkControlsKey(sessionId), "collapsed");
    } catch {
      // Without storage the ink itself is not kept either.
    }
  }, [collapsed, hasInk, sessionId]);
  return collapsed;
}
