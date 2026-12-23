import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getToken } from "@/api/client";
import { tr } from "@/i18n";
import { openHistoryApi } from "../history/history-api";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { LearnerProfileDialog } from "./learner-profile-dialog";
import { learnerProfileOnDevice, readLearnerProfile } from "./learner-profile-sync";

/**
 * For something that works better with a profile: `ask()` gives it at once when it is filled in, and otherwise shows
 * the form first. It gives null when the learner skips it, or when nobody is signed in. Render `dialog` where it is used.
 */
export function useLearnerProfilePrompt(): { ask: () => Promise<LearnerProfileFields | null>; dialog: ReactNode } {
  const [waiting, setWaiting] = useState<{ done: (profile: LearnerProfileFields | null) => void } | null>(null);
  const pending = useRef<((profile: LearnerProfileFields | null) => void) | null>(null);
  useEffect(() => () => { pending.current?.(null); }, []);
  const ask = useCallback(async () => {
    const token = getToken();
    if (!token) return null;
    const known = await openHistoryApi(token).then((api) => learnerProfileOnDevice(api.owner).fields ?? readLearnerProfile(api)).catch(() => null);
    if (known) return known;
    pending.current?.(null);
    return new Promise<LearnerProfileFields | null>((resolve) => {
      const done = (profile: LearnerProfileFields | null) => { pending.current = null; setWaiting(null); resolve(profile); };
      pending.current = resolve;
      setWaiting({ done });
    });
  }, []);
  return { ask, dialog: waiting ? <LearnerProfileDialog title={tr("先认识一下你")} intro={tr("填好这些，题目会更适合你。")} onDone={waiting.done} /> : null };
}
