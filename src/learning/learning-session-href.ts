import type { LearningSessionRecord } from "./learning-session-store";

export function learningSessionHref(session: LearningSessionRecord): string {
  if (session.source) {
    const q = new URLSearchParams({ version: session.source.version, title: session.title, mode: "learn", instance: session.id });
    return `/course/${encodeURIComponent(session.source.packId)}?${q}`;
  }
  return `/board?session=${encodeURIComponent(session.id)}`;
}
