import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID } from "./achievement-catalog";
import type { AchievementList, AchievementProgress, EarnedAchievement } from "../history/history-api";

/** Fired with the achievements a history read has just awarded. Whoever read
 * them (the classroom after an upload, the hall, the achievement hall) only
 * announces; the ceremony host decides when to play. */
export const AWARDS_EARNED_EVENT = "octos:achievements-earned";

export const AWARDS_SYNC_EVENT = "octos:achievements-sync";
export const AWARDS_PROGRESS_EVENT = "octos:achievements-progress";
export interface AchievementProgressDelta extends AchievementProgress { previous: number }
export interface AchievementProgressBatch { items: AchievementProgressDelta[] }

const baselines = new Map<string, { through: number; counts: Map<string, number> }>();
export const hasProgressBaseline = (owner: string) => baselines.has(owner);
const catalogOrder = new Map(ACHIEVEMENTS.map((item, index) => [item.id, index]));

export function resetProgressBaselines() {
  baselines.clear();
}

if (typeof window !== "undefined") {
  window.addEventListener("crew:token_cleared", resetProgressBaselines);
}

/** The first read establishes a quiet baseline. Replacing it also tracks
 * resets, withdrawals and disappearing rows without announcing a decrease. */
export function announceProgressChanges(owner: string, list: AchievementList) {
  const baseline = baselines.get(owner);
  if (baseline && list.through < baseline.through) return false;
  const earned = new Set(list.achievements.map(item => item.achievement_id));
  const snapshot = new Map<string, number>();
  const deltas: AchievementProgressDelta[] = [];
  for (const { achievement_id, current, target } of list.progress ?? []) {
    snapshot.set(achievement_id, current);
    const definition = ACHIEVEMENT_BY_ID.get(achievement_id);
    if (!baseline || !definition || definition.hidden || earned.has(achievement_id)) continue;
    const previous = baseline.counts.get(achievement_id) ?? 0;
    if (current > previous && current < target) deltas.push({ achievement_id, previous, current, target });
  }
  for (const id of earned) snapshot.set(id, ACHIEVEMENT_BY_ID.get(id)?.target ?? 1);
  baselines.set(owner, { through: list.through, counts: snapshot });
  if (!deltas.length) return true;
  deltas.sort((a, b) => b.current / b.target - a.current / a.target
    || (b.current - b.previous) - (a.current - a.previous)
    || catalogOrder.get(a.achievement_id)! - catalogOrder.get(b.achievement_id)!);
  window.dispatchEvent(new CustomEvent<AchievementProgressBatch>(AWARDS_PROGRESS_EVENT, {
    detail: { items: deltas },
  }));
  return true;
}

// Only a current snapshot can retire progress held for awards earned elsewhere.
export function syncEarnedAwards(items: readonly EarnedAchievement[]) {
  if (items.length) window.dispatchEvent(new CustomEvent(AWARDS_SYNC_EVENT, { detail: items }));
}

// Only the read that recorded an award carries `new`, even if it arrives last.
const celebrated = new Set<string>();

export function announceNewAwards(items: readonly EarnedAchievement[]) {
  const fresh = items.filter((item) => {
    const key = `${item.achievement_id}\u0000${item.scope}\u0000${item.evidence_event_id}`;
    if (!item.new || celebrated.has(key)) return false;
    celebrated.add(key);
    return true;
  });
  if (fresh.length) window.dispatchEvent(new CustomEvent<EarnedAchievement[]>(AWARDS_EARNED_EVENT, { detail: fresh }));
}

// Pages hold ceremonies while a lesson is in progress; they play once every
// hold is released. Kept outside React so a hold set before the host mounts
// still counts.
const holders = new Set<string | symbol>();
const holdListeners = new Set<() => void>();

export function holdAwards(holder: string | symbol, held: boolean) {
  if (held === holders.has(holder)) return;
  if (held) holders.add(holder); else holders.delete(holder);
  for (const listener of holdListeners) listener();
}

/** Only the owner of this particular operation can release its hold. */
export function acquireAwardHold() {
  const key = Symbol();
  holdAwards(key, true);
  return () => holdAwards(key, false);
}

export function awardsHeld(): boolean { return holders.size > 0; }
export function subscribeAwardHold(listener: () => void): () => void {
  holdListeners.add(listener);
  return () => { holdListeners.delete(listener); };
}

// A page where the learner muted the teacher keeps award lines silent too.
const muters = new Set<string>();
export function muteAwardVoice(holder: string, muted: boolean) {
  if (muted === muters.has(holder)) return;
  if (muted) muters.add(holder); else muters.delete(holder);
  for (const listener of holdListeners) listener();
}
export function awardVoiceMuted(): boolean { return muters.size > 0; }
