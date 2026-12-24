import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { getSelectedProfileId, getToken } from "@/api/client";
import { openHistoryApi, type EarnedAchievement } from "../history/history-api";
import {
  AWARDS_EARNED_EVENT, AWARDS_PROGRESS_EVENT, awardsHeld, resetProgressBaselines, subscribeAwardHold,
  type AchievementProgressBatch,
} from "./award-events";
import { AwardProgressToast } from "./award-progress-toast";

// The ceremony and its particle layer load only when something is earned.
const AwardCeremony = lazy(() => import("./award-ceremony"));

/** Plays one ceremony per batch of newly earned achievements, in order. A
 * batch earned during a lesson waits until the lesson has finished; a ceremony
 * never interrupts a lesson or its narration. */
export function AwardHost() {
  const [showing, setShowing] = useState<number | null>(null);
  const [queue, setQueue] = useState<{ id: number; items: EarnedAchievement[] }[]>([]);
  const [progress, setProgress] = useState<(AchievementProgressBatch & { id: number })[]>([]);
  const dismiss = useCallback(() => setProgress(current => current.slice(1)), []);
  useEffect(() => {
    let next = 0;
    const onEarned = (event: Event) => {
      const items = (event as CustomEvent<EarnedAchievement[]>).detail;
      const batch = { id: next++, items };
      setQueue(current => [...current, batch]);
      // A second read during a hold can finish a previously queued goal.
      const earned = new Set(items.map(item => item.achievement_id));
      setProgress(current => current.map(entry => ({
        ...entry, items: entry.items.filter(item => !earned.has(item.achievement_id)),
      })).filter(entry => entry.items.length));
    };
    const onProgress = (event: Event) => {
      const batch = { ...(event as CustomEvent<AchievementProgressBatch>).detail, id: next++ };
      setProgress(current => [...current, batch]);
    };

    let token = getToken(), profile = getSelectedProfileId(), generation = 0;
    const prime = () => {
      const login = token, request = ++generation;
      // Defer until mount settles so Strict Mode also makes just one read.
      if (login) queueMicrotask(() => {
        if (request !== generation) return;
        void openHistoryApi(login).then(api => request === generation ? api.achievements() : undefined).catch(() => undefined);
      });
    };
    const changed = (event: Event) => {
      const current = getToken(), selected = getSelectedProfileId();
      if (event.type === "storage" && token === current && profile === selected) return;
      token = current;
      profile = selected;
      resetProgressBaselines();
      setProgress([]);
      setQueue([]);
      setShowing(null);
      if (event.type === "crew:token_cleared") generation++;
      else prime();
    };
    const changes = ["crew:token_cleared", "octos:identity-changed", "storage"];
    for (const name of changes) window.addEventListener(name, changed);
    window.addEventListener(AWARDS_EARNED_EVENT, onEarned);
    window.addEventListener(AWARDS_PROGRESS_EVENT, onProgress);
    prime();
    return () => {
      generation++;
      for (const name of changes) window.removeEventListener(name, changed);
      window.removeEventListener(AWARDS_EARNED_EVENT, onEarned);
      window.removeEventListener(AWARDS_PROGRESS_EVENT, onProgress);
    };
  }, []);
  const held = useSyncExternalStore(subscribeAwardHold, awardsHeld);
  // A ceremony already on screen finishes even if a lesson starts meanwhile.
  const batch = queue[0];
  if (!batch) {
    const toast = progress[0];
    return !held && toast ? <AwardProgressToast key={toast.id} batch={toast} onDone={dismiss} /> : null;
  }
  if (held && showing !== batch.id) return null;
  return (
    <Suspense fallback={null}>
      <AwardCeremony key={batch.id} items={batch.items} onShown={() => setShowing(batch.id)}
        onDone={() => setQueue((current) => current.slice(1))} />
    </Suspense>
  );
}
