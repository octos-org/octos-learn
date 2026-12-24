import { useEffect, useState } from "react";
import { adoptLearningSession, listLearningSessions, type LearningSessionRecord } from "../learning-session-store";
import { discoverServerLearningSessions } from "../learning-session-sync";
import { findWorksheetBoards } from "../worksheet/worksheet-boards";
import { signedInAccount } from "./signed-in-account";
import { useSelectedProfile, useSignedInToken } from "./use-signed-in-token";

/** Course previews are not lessons and stay out. */
const saved = () => listLearningSessions().filter((session) => session.source?.mode !== "preview");

interface Shown { token: string | null; profile: string | null; sessions: LearningSessionRecord[]; search: "running" | "done" | "failed"; unsure: boolean }

/**
 * Every saved board and course lesson, newest first, after picking up the ones another device saved (`find`). Another
 * login changes the list at once. Until this device knows which account that is, the list may still be the last one's,
 * so its worksheet boards are left out.
 */
export function useSavedSessions(find = true, currentId?: string, entryId?: string) {
  const token = useSignedInToken(), profile = useSelectedProfile();
  const [shown, setShown] = useState<Shown>(() => ({ token, profile, unsure: false, sessions: saved(), search: "running" }));
  const changed = shown.token !== token || shown.profile !== profile;
  const current: Shown = changed ? { token, profile, unsure: shown.profile === profile, sessions: saved(), search: "running" } : shown;
  if (changed) setShown(current);
  useEffect(() => {
    if (!find) return;
    let active = true;
    const account = signedInAccount();
    const protectedId = (id: string) => !active || id === currentId || id === entryId;
    const show = (change: Partial<Shown>) => { if (active && !account.changed()) setShown((before) => ({ ...before, sessions: saved(), ...change })); };
    void discoverServerLearningSessions({ account }).then((found) => {
      if (!active) return;
      const owner = account.check() ?? "anonymous";
      for (const session of found) if (!protectedId(session.id)) adoptLearningSession(session, owner);
      show({ search: "done" });
    }).catch(() => show({ search: "failed" }));
    void findWorksheetBoards(undefined, protectedId).then(() => show({ unsure: false })).catch(() => { /* The rest of the list does not depend on it. */ });
    return () => { active = false; };
  }, [find, profile, token, currentId, entryId]);
  return {
    sessions: current.unsure ? current.sessions.filter((session) => !session.worksheet) : current.sessions,
    search: current.search,
    refresh: () => setShown((before) => ({ ...before, sessions: saved() })),
  };
}
