import { useEffect, useState } from "react";
import { adoptLearningSession, listLearningSessions, type LearningSessionRecord } from "../learning-session-store";
import { discoverServerLearningSessions } from "../learning-session-sync";
import { findWorksheetBoards } from "../worksheet/worksheet-boards";
import { useSelectedProfile, useSignedInToken } from "./use-signed-in-token";

/** Course previews are not lessons and stay out. */
const saved = () => listLearningSessions().filter((session) => session.source?.mode !== "preview");

interface Shown { token: string | null; profile: string | null; sessions: LearningSessionRecord[]; search: "running" | "done" | "failed"; unsure: boolean }

/**
 * Every saved board and course lesson, newest first, after picking up the ones another device saved (`find`). Another
 * login changes the list at once. Until this device knows which account that is, the list may still be the last one's,
 * so its worksheet boards are left out.
 */
export function useSavedSessions(find = true) {
  const token = useSignedInToken(), profile = useSelectedProfile();
  const [shown, setShown] = useState<Shown>(() => ({ token, profile, unsure: false, sessions: saved(), search: "running" }));
  const changed = shown.token !== token || shown.profile !== profile;
  const current: Shown = changed ? { token, profile, unsure: shown.profile === profile, sessions: saved(), search: "running" } : shown;
  if (changed) setShown(current);
  useEffect(() => {
    if (!find) return;
    let active = true;
    const show = (change: Partial<Shown>) => { if (active) setShown((before) => ({ ...before, sessions: saved(), ...change })); };
    void discoverServerLearningSessions().then((found) => {
      if (!active) return;
      found.forEach(adoptLearningSession);
      show({ search: "done" });
    }).catch(() => show({ search: "failed" }));
    void findWorksheetBoards().then(() => show({ unsure: false })).catch(() => { /* The rest of the list does not depend on it. */ });
    return () => { active = false; };
  }, [find, profile, token]);
  return {
    sessions: current.unsure ? current.sessions.filter((session) => !session.worksheet) : current.sessions,
    search: current.search,
    refresh: () => setShown((before) => ({ ...before, sessions: saved() })),
  };
}
