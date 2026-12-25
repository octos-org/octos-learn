import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { getSelectedProfileId, getToken } from "@/api/client";
import { openHistoryApi, type EarnedAchievement } from "../history/history-api";
import {
  AWARDS_EARNED_EVENT, AWARDS_PROGRESS_EVENT, AWARDS_SYNC_EVENT, awardsHeld, hasProgressBaseline,
  resetProgressBaselines, subscribeAwardHold,
  type AchievementProgressBatch,
} from "./award-events";
import { AwardProgressToast } from "./award-progress-toast";

const loadCeremony = () => import("./award-ceremony");
const AwardCeremony = lazy(loadCeremony);

/** Plays one ceremony per batch of newly earned achievements, in order. A
 * batch earned during a lesson waits until the lesson has finished; a ceremony
 * never interrupts a lesson or its narration. */
export function AwardHost() {
  useEffect(() => {
    const preload = () => { void loadCeremony().catch(() => undefined); };
    if (window.requestIdleCallback) {
      const idle = window.requestIdleCallback(preload, { timeout: 1500 });
      return () => window.cancelIdleCallback(idle);
    }
    const timer = window.setTimeout(preload, 500);
    return () => window.clearTimeout(timer);
  }, []);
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
    };
    const onSync = (event: Event) => {
      const items = (event as CustomEvent<EarnedAchievement[]>).detail;
      const earned = new Set(items.map(item => item.achievement_id));
      setProgress(current => current.map(entry => ({
        ...entry, items: entry.items.filter(item => !earned.has(item.achievement_id)),
      })).filter(entry => entry.items.length));
    };
    const onProgress = (event: Event) => {
      const batch = { ...(event as CustomEvent<AchievementProgressBatch>).detail, id: next++ };
      setProgress(current => [...current, batch]);
    };

    let token = getToken(), profile = getSelectedProfileId();
    let priming: { controller: AbortController; owner?: string } | undefined;
    const prime = () => {
      const login = token;
      if (!login || (profile && hasProgressBaseline(profile))) return;
      priming = { controller: new AbortController() };
      const request = priming;
      const { signal } = request.controller;
      // Defer until mount settles so Strict Mode also makes just one read.
      queueMicrotask(() => {
        if (signal.aborted) return;
        void openHistoryApi(login).then(api => {
          if (signal.aborted) return;
          const selected = getSelectedProfileId();
          if (getToken() !== login || (selected && selected !== api.owner) || hasProgressBaseline(api.owner)) return;
          request.owner = api.owner;
          return api.achievements({ signal });
        }).catch(() => undefined).finally(() => { if (priming === request) priming = undefined; });
      });
    };
    const changed = (event: Event) => {
      const current = getToken(), selected = getSelectedProfileId();
      const sameLogin = current === token && event.type !== "crew:token_cleared";
      if (sameLogin && profile === selected && (current || event.type === "storage")) return;
      const resolved = sameLogin && !profile && selected;
      token = current;
      profile = selected;
      if (resolved && (resolved === priming?.owner || hasProgressBaseline(resolved))) return;
      resetProgressBaselines();
      setProgress([]);
      setQueue([]);
      setShowing(null);
      // A pending identity lookup will check the resolved owner before reading.
      if (resolved && priming && !priming.owner) return;
      priming?.controller.abort();
      priming = undefined;
      if (event.type !== "crew:token_cleared") prime();
    };
    const changes = ["crew:token_cleared", "octos:identity-changed", "storage"];
    for (const name of changes) window.addEventListener(name, changed);
    window.addEventListener(AWARDS_EARNED_EVENT, onEarned);
    window.addEventListener(AWARDS_SYNC_EVENT, onSync);
    window.addEventListener(AWARDS_PROGRESS_EVENT, onProgress);
    prime();
    return () => {
      priming?.controller.abort();
      for (const name of changes) window.removeEventListener(name, changed);
      window.removeEventListener(AWARDS_EARNED_EVENT, onEarned);
      window.removeEventListener(AWARDS_SYNC_EVENT, onSync);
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
