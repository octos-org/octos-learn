import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";
import { tr } from "@/i18n";
import { openHistoryApi, type HistoryApi } from "../history/history-api";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { LearnerProfileDialog } from "./learner-profile-dialog";
import { learnerProfileOnDevice, syncLearnerProfile } from "./learner-profile-sync";

/** How long the account is waited for when this device has a copy already. */
const LONGEST_WAIT = 1500;
/** The account's profile, which another device may have changed. When it does not answer soon, the copy here will do. */
async function currentProfile(api: HistoryApi): Promise<LearnerProfileFields | null> {
  const known = learnerProfileOnDevice(api.owner).fields, latest = syncLearnerProfile(api).then((view) => view.fields);
  if (!known) return latest;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<LearnerProfileFields>((resolve) => { timer = setTimeout(() => resolve(known), LONGEST_WAIT); });
  return Promise.race([latest.catch(() => known), waited]).finally(() => clearTimeout(timer));
}

/** The profile; null when the learner chose to go on without one; undefined when nobody answered: do not go on for them. */
export type ProfileAnswer = LearnerProfileFields | null | undefined;

/**
 * For something that works better with a profile: `ask()` gives it when it is filled in, and otherwise shows
 * the form first. It gives null when the learner skips it, and undefined when they dismiss it or leave the page, when
 * nobody is signed in, or when another account signs in before it is done. `opened`: the account's service, when it is
 * open already; null when it could not be opened. Render `dialog` where it is used.
 */
export function useLearnerProfilePrompt(): { ask: (opened?: HistoryApi | null) => Promise<ProfileAnswer>; dialog: ReactNode } {
  const [waiting, setWaiting] = useState<{ done: (profile: ProfileAnswer) => void } | null>(null);
  const pending = useRef<((profile: ProfileAnswer) => void) | null>(null);
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; pending.current?.(undefined); pending.current = null; }; }, []);
  const ask = useCallback(async (opened?: HistoryApi | null): Promise<ProfileAnswer> => {
    const token = getToken(), profileId = getSelectedProfileId();
    const current = () => here.current && getToken() === token && getSelectedProfileId() === profileId;
    if (!token) return undefined;
    const api = opened === undefined ? await openHistoryApi(token).catch(() => null) : opened;
    if (!current() || (api && profileId && api.owner !== profileId)) return undefined;
    const known = api ? await currentProfile(api).catch(() => null) : null;
    if (!current()) return undefined;
    if (known) return known;
    pending.current?.(undefined);
    return new Promise<ProfileAnswer>((resolve) => {
      // The page may not have heard yet that another account signed in elsewhere: these are not its answers.
      const done = (profile: ProfileAnswer) => { pending.current = null; setWaiting(null); resolve(current() ? profile : undefined); };
      pending.current = resolve;
      setWaiting({ done });
    });
  }, []);
  return { ask, dialog: waiting ? <LearnerProfileDialog title={tr("先认识一下你")} intro={tr("填好这些，题目会更适合你。")} onDone={waiting.done} onDismiss={() => waiting.done(undefined)} /> : null };
}
