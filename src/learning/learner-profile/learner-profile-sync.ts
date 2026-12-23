import { HistoryRequestError, type HistoryApi } from "../history/history-api";
import type { LearnerProfile, LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";

/**
 * The learner profile on this device: the account's copy as last seen, and a change not saved to the account yet. The
 * copy in the learning-history service is the source of truth; this one lets lessons and pages read it without waiting.
 */
export const LEARNER_PROFILE_CHANGE_EVENT = "octos-learn-learner-profile-change";
const PREFIX = "octos-learn-learner-profile:v1:";

export type LearnerProfileApi = Pick<HistoryApi, "owner" | "learnerProfile" | "saveLearnerProfile">;
/** What to show and use. A change is made from `revision` (0: nothing saved yet). */
export interface LearnerProfileView { fields: LearnerProfileFields | null; revision: number; pending: boolean }
/** `queued`: kept on this device until it can be sent. `conflict`: another device changed it first; that one is shown. */
export type LearnerProfileSaved = { status: "saved" | "queued" | "conflict"; view: LearnerProfileView };

interface Stored { saved: LearnerProfile | null; pending?: { fields: LearnerProfileFields; base_revision: number } }

const storageKey = (owner: string) => `${PREFIX}${owner}`;
function raw(owner: string): string | null { try { return localStorage.getItem(storageKey(owner)); } catch { return null; } }
function stored(owner: string): Stored {
  try {
    const value = JSON.parse(raw(owner) ?? "null") as Stored | null;
    return value && typeof value === "object" ? value : { saved: null };
  } catch { return { saved: null }; }
}
/** False when this device could not keep it. */
function keep(owner: string, value: Stored): boolean {
  const next = JSON.stringify(value);
  if (raw(owner) === next) return true;
  try { localStorage.setItem(storageKey(owner), next); } catch { return false; }
  window.dispatchEvent(new CustomEvent(LEARNER_PROFILE_CHANGE_EVENT, { detail: owner }));
  return true;
}
function fieldsOf(profile: LearnerProfile): LearnerProfileFields {
  const { region_curriculum, grade_term, age, excluded_skills, challenge_style, notes } = profile;
  return { region_curriculum, grade_term, ...(age === undefined ? {} : { age }), excluded_skills, challenge_style, ...(notes === undefined ? {} : { notes }) };
}
const viewOf = ({ saved, pending }: Stored): LearnerProfileView => pending
  ? { fields: pending.fields, revision: pending.base_revision, pending: true }
  : { fields: saved ? fieldsOf(saved) : null, revision: saved?.revision ?? 0, pending: false };

export const learnerProfileOnDevice = (owner: string): LearnerProfileView => viewOf(stored(owner));

/** Writes go one after another, so that each is made from what the one before it left. */
let writes: Promise<unknown> = Promise.resolve();

/** Sends the change waiting on this device, if there is one. A failure leaves it waiting. */
function sendPending(api: LearnerProfileApi): Promise<LearnerProfileSaved> {
  const work = writes.then(async (): Promise<LearnerProfileSaved> => {
    const { pending } = stored(api.owner);
    if (!pending) return { status: "saved", view: learnerProfileOnDevice(api.owner) };
    const unchanged = () => JSON.stringify(stored(api.owner).pending) === JSON.stringify(pending);
    try {
      const { status, learner_profile: saved } = await api.saveLearnerProfile(pending.fields, pending.base_revision);
      const next: Stored = unchanged() ? { saved } : { ...stored(api.owner), saved };
      keep(api.owner, next);
      return { status, view: viewOf(next) };
    } catch (error) {
      // It will never be taken as it is, so it must not be sent again and again.
      if (refused(error) && unchanged()) keep(api.owner, { saved: stored(api.owner).saved });
      throw error;
    }
  });
  writes = work.catch(() => undefined);
  return work;
}
const refused = (error: unknown) => error instanceof HistoryRequestError && [400, 413].includes(error.status);

/** Brings this device and the account into agreement. Without a connection, what is on the device stays in use. */
export async function syncLearnerProfile(api: LearnerProfileApi): Promise<LearnerProfileView> {
  if (stored(api.owner).pending) return (await sendPending(api)).view;
  const before = raw(api.owner);
  const { learner_profile: saved } = await api.learnerProfile();
  // Something was saved here while the request was out: it is newer than this answer.
  if (raw(api.owner) === before) keep(api.owner, { saved });
  return learnerProfileOnDevice(api.owner);
}

/** Uses the change on this device at once, then saves it to the account. `revision` is that of the view it was made from. */
export async function saveLearnerProfile(api: LearnerProfileApi, fields: LearnerProfileFields, revision: number): Promise<LearnerProfileSaved> {
  const kept = keep(api.owner, { ...stored(api.owner), pending: { fields, base_revision: revision } });
  if (!kept) {
    const { status, learner_profile: saved } = await api.saveLearnerProfile(fields, revision);
    return { status, view: viewOf({ saved }) };
  }
  try { return await sendPending(api); }
  catch (error) {
    if (refused(error)) throw error;
    return { status: "queued", view: learnerProfileOnDevice(api.owner) };
  }
}

/** For the lesson background: the latest there is, and never a failure. */
export const readLearnerProfile = (api: LearnerProfileApi): Promise<LearnerProfileFields | null> =>
  syncLearnerProfile(api).catch(() => learnerProfileOnDevice(api.owner)).then(({ fields }) => fields);
