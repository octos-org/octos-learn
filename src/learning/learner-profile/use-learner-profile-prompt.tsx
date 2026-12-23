import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getToken } from "@/api/client";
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

/**
 * For something that works better with a profile: `ask()` gives it when it is filled in, and otherwise shows
 * the form first. It gives null when the learner skips it, when nobody is signed in, or when
 * another account signs in before it is done. Render `dialog` where it is used.
 */
export function useLearnerProfilePrompt(): { ask: () => Promise<LearnerProfileFields | null>; dialog: ReactNode } {
  const [waiting, setWaiting] = useState<{ done: (profile: LearnerProfileFields | null) => void } | null>(null);
  const pending = useRef<((profile: LearnerProfileFields | null) => void) | null>(null);
  useEffect(() => () => { pending.current?.(null); }, []);
  const ask = useCallback(async () => {
    const token = getToken();
    if (!token) return null;
    const known = await openHistoryApi(token).then(currentProfile).catch(() => null);
    if (getToken() !== token) return null;
    if (known) return known;
    pending.current?.(null);
    return new Promise<LearnerProfileFields | null>((resolve) => {
      // The page may not have heard yet that another account signed in elsewhere: these are not its answers.
      const done = (profile: LearnerProfileFields | null) => { pending.current = null; setWaiting(null); resolve(getToken() === token ? profile : null); };
      pending.current = resolve;
      setWaiting({ done });
    });
  }, []);
  return { ask, dialog: waiting ? <LearnerProfileDialog title={tr("先认识一下你")} intro={tr("填好这些，题目会更适合你。")} onDone={waiting.done} /> : null };
}
