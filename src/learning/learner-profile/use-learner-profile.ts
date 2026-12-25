import { useCallback, useEffect, useState } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";
import { openHistoryApi } from "../history/history-api";
import { useSelectedProfile, useSignedInToken } from "../history/use-signed-in-token";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { LEARNER_PROFILE_CHANGE_EVENT, learnerProfileOnDevice, saveLearnerProfile, sendWaitingLearnerProfile, syncLearnerProfile, type LearnerProfileSaved, type LearnerProfileView, type OpenLearnerProfile } from "./learner-profile-sync";

interface Loaded { account: string | null; phase: "loading" | "ready" | "unavailable"; view: LearnerProfileView | null }

/** The signed-in account's profile, from this device at once and then from the account. `account` changes with either login or profile. */
export function useLearnerProfile(open: OpenLearnerProfile = openHistoryApi) {
  const token = useSignedInToken(), profileId = useSelectedProfile();
  const account = token && JSON.stringify([token, profileId]);
  const [loaded, setLoaded] = useState<Loaded>({ account, phase: "loading", view: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    let active = true, owner: string | null = null;
    const current = () => active && getToken() === token && getSelectedProfileId() === profileId;
    const show = (phase: Loaded["phase"], view: LearnerProfileView | null) => { if (current()) setLoaded({ account, phase, view }); };
    const load = async () => {
      const api = await open(token);
      if (!current()) return;
      if (profileId && api.owner !== profileId) return show("unavailable", null);
      owner = api.owner;
      const onDevice = learnerProfileOnDevice(owner);
      if (onDevice.fields) show("ready", onDevice);
      await syncLearnerProfile(api).then((view) => show("ready", view), () => { if (!onDevice.fields) show("unavailable", null); });
    };
    const start = () => void load().catch(() => { if (owner === null) show("unavailable", null); });
    const changed = (event: Event) => { if (event instanceof CustomEvent && owner !== null && event.detail === owner) show("ready", learnerProfileOnDevice(owner)); };
    window.addEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed);
    window.addEventListener("online", start);
    start();
    return () => { active = false; window.removeEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed); window.removeEventListener("online", start); };
  }, [account, attempt, open, profileId, token]);
  const save = useCallback(async (fields: LearnerProfileFields, revision: number): Promise<LearnerProfileSaved> => {
    if (!token) throw new Error("Not signed in");
    const current = () => getToken() === token && getSelectedProfileId() === profileId;
    if (!current()) throw new Error("The account changed");
    const api = await open(token);
    if (!current() || (profileId && api.owner !== profileId)) throw new Error("The account changed");
    const saved = await saveLearnerProfile(api, fields, revision);
    if (!current()) throw new Error("The account changed");
    return saved;
  }, [open, profileId, token]);
  const reload = useCallback(() => { setLoaded({ account, phase: "loading", view: null }); setAttempt((count) => count + 1); }, [account]);
  const current: Loaded = !token ? { account, phase: "unavailable", view: null } : loaded.account === account ? loaded : { account, phase: "loading", view: null };
  return { account, phase: current.phase, view: current.view, save, reload };
}

/** Anywhere in the app: a profile filled in without a connection is sent once there is one. */
export function LearnerProfileSender() {
  const token = useSignedInToken(), profileId = useSelectedProfile();
  useEffect(() => {
    if (!token) return;
    const send = () => void sendWaitingLearnerProfile(token).catch(() => undefined);
    send();
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
  }, [profileId, token]);
  return null;
}
