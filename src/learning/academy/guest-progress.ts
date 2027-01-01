import { useMemo, useSyncExternalStore } from "react";
import { getToken } from "@/api/client";
import { isCoursePackIdentity } from "../course-pack/course-pack-catalog";
import type { EarnedAchievement, LearningMapTopic } from "../history/history-api";
import type { PlaybackHistoryBinding } from "../history/playback-recorder";
import type { HistoryDraft } from "../history/recorder";
import atlas from "../map/star-atlas/atlas.json";
import courseMap from "../map/topic-course-packs.json";
import { topicLabel } from "../map/taxonomy-labels";
import { localToday } from "./achievement-display";

// Only public course identifiers, display titles and aggregate counters live in
// the current tab. Never retain input, strokes, documents or account history.
const slot = "octos:guest-courses:v1";
const listeners = new Set<() => void>();
const topicsByPack = new Map(Object.entries(courseMap.packs).map(([topic, pack]) => [pack, topic]));
const domains = new Map(atlas.topics.map(([topic, domain]) => [String(topic), atlas.domains[Number(domain)]]));
type Pack = { packId: string; version: string; title: string };
type Visit = Pack & {
  at: string; completed: boolean; evidence: LearningMapTopic["evidence"];
  firstBeat?: string; firstSuccess?: string;
};
const empty: Visit[] = [];
let current: Visit[] | undefined;

function valid(value: Visit) {
  const e = value?.evidence;
  return value && typeof value.packId === "string" && typeof value.version === "string"
    && isCoursePackIdentity(value.packId, value.version) && typeof value.title === "string"
    && typeof value.completed === "boolean" && Number.isFinite(Date.parse(value.at))
    && e && Array.isArray(e.days) && e.days.every(d => typeof d === "string")
    && [e.runs, e.played_beats, e.task_attempts, e.assisted_successes, e.unassisted_successes]
      .every(n => Number.isSafeInteger(n) && n >= 0)
    && [value.firstBeat, value.firstSuccess].every(t => t === undefined || Number.isFinite(Date.parse(t)));
}
function snapshot() {
  if (!current) {
    try {
      const rows = JSON.parse(sessionStorage.getItem(slot) ?? "[]") as Visit[];
      current = Array.isArray(rows) ? rows.filter(valid).slice(0, 200) : empty;
    } catch { current = empty; }
  }
  return current;
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
function replace(rows: Visit[]) {
  current = rows;
  try {
    if (rows.length) sessionStorage.setItem(slot, JSON.stringify(rows));
    else sessionStorage.removeItem(slot);
  } catch { /* The in-memory session still works in private browsing. */ }
  for (const notify of listeners) notify();
}
export function clearGuestProgress() { replace(empty); }

function update(pack: Pack, change: (visit: Visit, now: string) => void) {
  if (getToken() || !isCoursePackIdentity(pack.packId, pack.version)) return;
  const rows = snapshot();
  const old = rows.find(item => item.packId === pack.packId && item.version === pack.version);
  const at = new Date().toISOString();
  const visit: Visit = old ? { ...old, at, evidence: { ...old.evidence } } : {
    packId: pack.packId, version: pack.version, title: pack.title.slice(0, 160), at, completed: false,
    evidence: { runs: 0, played_beats: 0, task_attempts: 0, unassisted_successes: 0, assisted_successes: 0,
      days: [], first_at: null, last_at: null },
  };
  change(visit, at);
  replace([visit, ...rows.filter(item => item.packId !== pack.packId)].slice(0, 200));
}

export function noteGuestCourse(pack: Pack & { completed: boolean }) {
  update(pack, visit => { visit.completed ||= pack.completed; });
}

// PlaybackHistoryCapture already rejects seeks/restores, deduplicates task
// operations and distinguishes a failed answer from an unassisted success.
export function guestPlaybackBinding(pack: Pack, onBeatCompleted?: (beatId: string) => void): PlaybackHistoryBinding {
  const { packId: id, version } = pack;
  const context = () => ({ runKey: `pack:${id}@${version}`, course: { kind: "course-pack" as const, id, version } });
  let first = true;
  const record = (draft: HistoryDraft) => {
    if (draft.kind !== "beat_completed" && draft.kind !== "task_attempt") return;
    update(pack, (visit, now) => {
      const e = visit.evidence;
      if (first) { e.runs++; first = false; }
      const day = localToday(new Date(now));
      if (!e.days.includes(day)) e.days = [...e.days, day];
      e.first_at ??= now;
      e.last_at = now;
      if (draft.kind === "beat_completed") {
        e.played_beats++;
        visit.firstBeat ??= now;
      } else {
        e.task_attempts++;
        if (draft.data.result === "succeeded") {
          if (draft.data.hints_used === 0) {
            e.unassisted_successes++;
            visit.firstSuccess ??= now;
          } else e.assisted_successes++;
        }
      }
    });
    if (draft.kind === "beat_completed" && typeof draft.data.beat_id === "string") onBeatCompleted?.(draft.data.beat_id);
  };
  return { recorder: { record, stage: (_, drafts) => drafts?.forEach(record) }, forStep: context, forTask: context };
}

function summarize(visits: Visit[]) {
  const topics: LearningMapTopic[] = [];
  const awards = new Map<string, string>();
  const award = (id: string, at: string) => {
    if (!awards.has(id) || at < awards.get(id)!) awards.set(id, at);
  };
  for (const visit of visits) {
    if (visit.firstBeat) award("first-footprint", visit.firstBeat);
    if (visit.firstSuccess) award("did-it-alone", visit.firstSuccess);
    // A related review link is not evidence for a second, unstudied topic.
    const topic_id = topicsByPack.get(visit.packId);
    const evidence = visit.evidence;
    if (!topic_id || (!evidence.played_beats && !evidence.task_attempts)) continue;
    if (visit.firstSuccess) award("first-star", visit.firstSuccess);
    topics.push({ topic_id, subject: atlas.subject, domain: domains.get(topic_id) ?? "",
      name: topicLabel(topic_id, visit.title), evidence,
      state: evidence.unassisted_successes ? "did-it" : evidence.task_attempts ? "practising" : "explored" });
  }
  const achievements: EarnedAchievement[] = [...awards].map(([achievement_id, earned_at]) => ({
    achievement_id, scope: "", topic_name: null, teacher_id: null, earned_at, awarded_at: earned_at,
    evidence_event_id: `guest:${achievement_id}`, new: false,
  }));
  return { visits, topics, achievements };
}

export function useGuestProgress() {
  const rows = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => summarize(rows), [rows]);
}
