import { getSelectedProfileId, getToken } from "@/api/client";
import { HistoryAccountChanged, HistoryRequestError, openHistoryApi, type HistoryApi } from "../history/history-api";
import { learnerProfileFields, validateLearnerProfile, type LearnerProfile, type LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";

/**
 * The learner profile on this device: the account's copy as last seen, and a change not saved to the account yet. The
 * copy in the learning-history service is the source of truth; this one lets lessons and pages read it without waiting.
 */
export const LEARNER_PROFILE_CHANGE_EVENT = "octos-learn-learner-profile-change";
const PREFIX = "octos-learn-learner-profile:v1:";
const REMOVED = "octos-learn-learner-profile-removed:v1:";

export type LearnerProfileApi = Pick<HistoryApi, "owner" | "learnerProfile" | "saveLearnerProfile" | "deleteLearnerProfile">;
export type OpenLearnerProfile = (token: string) => Promise<LearnerProfileApi>;
/** What to show and use. A change is made from `revision` (0: nothing was ever saved). */
export interface LearnerProfileView { fields: LearnerProfileFields | null; revision: number; pending: boolean }
/** `queued`: kept on this device until it can be sent. `conflict`: another device changed it first; that one is shown. */
export type LearnerProfileSaved = { status: "saved" | "queued" | "conflict"; view: LearnerProfileView };

interface Stored { saved: LearnerProfileFields | null; revision: number; pending?: { fields: LearnerProfileFields; base_revision: number } }

const storageKey = (owner: string) => `${PREFIX}${owner}`;
function raw(owner: string): string | null { try { return localStorage.getItem(storageKey(owner)); } catch { return null; } }
/** The fields alone, or null when they are not a profile: what is in storage may be old, damaged or edited. */
function checkedFields(value: unknown): LearnerProfileFields | null {
  if (!value || typeof value !== "object") return null;
  try { return validateLearnerProfile(learnerProfileFields(value)); } catch { return null; }
}
const checkedRevision = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
function stored(owner: string): Stored {
  try {
    const value = JSON.parse(raw(owner) ?? "null") as Record<keyof Stored, unknown> | null;
    if (!value || typeof value !== "object") return { saved: null, revision: 0 };
    const revision = checkedRevision(value.revision), saved = revision === null ? null : checkedFields(value.saved);
    const pending = value.pending as Record<string, unknown> | undefined;
    const fields = checkedFields(pending?.fields), base = checkedRevision(pending?.base_revision);
    return { saved, revision: revision ?? 0, ...(fields && base !== null ? { pending: { fields, base_revision: base } } : {}) };
  } catch { return { saved: null, revision: 0 }; }
}
const changed = (owner: string) => window.dispatchEvent(new CustomEvent(LEARNER_PROFILE_CHANGE_EVENT, { detail: owner }));
/** False when this device could not keep it. */
function keep(owner: string, value: Stored): boolean {
  const next = JSON.stringify(value), before = raw(owner);
  const empty = !value.saved && !value.pending && !value.revision;
  if (before === next || (before === null && empty)) return true;
  try {
    if (empty) localStorage.removeItem(storageKey(owner));
    else localStorage.setItem(storageKey(owner), next);
  } catch { return false; }
  changed(owner);
  return true;
}
type Answer = Awaited<ReturnType<LearnerProfileApi["learnerProfile"]>>;
const storedOf = ({ learner_profile, revision }: { learner_profile: LearnerProfile | null; revision: number }): Stored => ({ saved: fieldsOf(learner_profile), revision });
const fieldsOf = (profile: LearnerProfile | null) => profile && learnerProfileFields(profile) as LearnerProfileFields;
const viewOf = ({ saved, revision, pending }: Stored): LearnerProfileView => pending
  ? { fields: pending.fields, revision: pending.base_revision, pending: true }
  : { fields: saved, revision, pending: false };

export const learnerProfileOnDevice = (owner: string): LearnerProfileView => viewOf(stored(owner));

/** Writes go one after another, so that each is made from what the one before it left. */
let writes: Promise<unknown> = Promise.resolve();
function inTurn<T>(write: () => Promise<T>): Promise<T> {
  const work = writes.then(write);
  writes = work.catch(() => undefined);
  return work;
}

/**
 * Sends the change waiting on this device, if there is one. Without a connection it goes on waiting; one the account
 * will never take, or that was cut short by another account signing in, is dropped.
 */
const sendPending = (api: LearnerProfileApi, token = getToken(), profileId = getSelectedProfileId()) => inTurn(async (): Promise<LearnerProfileSaved> => {
  const { pending } = stored(api.owner);
  if (!pending) return { status: "saved", view: learnerProfileOnDevice(api.owner) };
  const removed = removal(api.owner);
  const current = () => getToken() === token && getSelectedProfileId() === profileId && (!profileId || profileId === api.owner);
  const unchanged = () => JSON.stringify(stored(api.owner).pending) === JSON.stringify(pending);
  try {
    if (!current()) throw new HistoryAccountChanged();
    const answer = await api.saveLearnerProfile(pending.fields, pending.base_revision);
    if (!current()) throw new HistoryAccountChanged();
    // Removed with its account in the meantime, perhaps in another tab: the answer must not bring it back.
    if (removal(api.owner) !== removed) return { status: answer.status, view: learnerProfileOnDevice(api.owner) };
    const next: Stored = { ...storedOf(answer), ...(unchanged() ? {} : { pending: stored(api.owner).pending }) };
    keep(api.owner, next);
    return { status: answer.status, view: viewOf(next) };
  } catch (error) {
    const dropped = refused(error) || !current();
    if (dropped && unchanged()) keep(api.owner, { ...stored(api.owner), pending: undefined });
    throw dropped ? new ChangeDropped(error) : error;
  }
});
/** 409 here is a login that is no longer this account's; a newer profile is an answer, not a failure. */
const refused = (error: unknown) => error instanceof HistoryAccountChanged || (error instanceof HistoryRequestError && [400, 409, 413].includes(error.status));
/** The change is gone, and will not be sent later. */
class ChangeDropped extends Error {
  constructor(cause: unknown) { super(cause instanceof Error ? cause.message : String(cause)); }
}

/** Changes whenever the account's copy is removed from this device, in any tab, so that nothing asked for before then restores it. */
function removal(owner: string): string | null { try { return localStorage.getItem(`${REMOVED}${owner}`); } catch { return null; } }

/**
 * Brings this device and the account into agreement, for a page that shows the profile. Without a connection, what is
 * on the device stays in use.
 */
export async function syncLearnerProfile(api: LearnerProfileApi): Promise<LearnerProfileView> {
  if (stored(api.owner).pending) return (await sendPending(api)).view;
  const before = raw(api.owner), removed = removal(api.owner);
  const answer: Answer = await api.learnerProfile();
  // Something was saved or removed here while the request was out: it is newer than this answer.
  if (raw(api.owner) !== before || removal(api.owner) !== removed) return learnerProfileOnDevice(api.owner);
  // Used even when this device has no room to keep it.
  keep(api.owner, storedOf(answer));
  return viewOf(storedOf(answer));
}

/** Uses the change on this device at once, then saves it to the account. `revision` is that of the view it was made from. */
export async function saveLearnerProfile(api: LearnerProfileApi, fields: LearnerProfileFields, revision: number): Promise<LearnerProfileSaved> {
  const kept = keep(api.owner, { ...stored(api.owner), pending: { fields, base_revision: revision } });
  if (!kept) {
    const answer = await api.saveLearnerProfile(fields, revision);
    return { status: answer.status, view: viewOf(storedOf(answer)) };
  }
  try { return await sendPending(api); }
  catch (error) {
    if (error instanceof ChangeDropped) throw error;
    return { status: "queued", view: learnerProfileOnDevice(api.owner) };
  }
}

/** Sends what was filled in without a connection, if anything. Asks nothing of the service otherwise. */
export async function sendWaitingLearnerProfile(token: string, open: OpenLearnerProfile = openHistoryApi): Promise<void> {
  const profileId = getSelectedProfileId();
  const waiting = Object.keys(localStorage).some((key) => key.startsWith(PREFIX) && stored(key.slice(PREFIX.length)).pending);
  if (!waiting || getToken() !== token) return;
  const api = await open(token);
  if (getToken() === token && getSelectedProfileId() === profileId && (!profileId || api.owner === profileId) && stored(api.owner).pending) await sendPending(api);
}

/**
 * For the lesson background, which only reads: nothing is sent, and nothing is stored on the device. `show` gets what
 * the device has at once, and then what the account has. A change still waiting here is newer than both.
 */
export async function readLearnerProfile(api: LearnerProfileApi, show: (profile: LearnerProfileFields | null) => void): Promise<void> {
  const before = raw(api.owner);
  show(learnerProfileOnDevice(api.owner).fields);
  if (stored(api.owner).pending) return;
  const { learner_profile: saved } = await api.learnerProfile();
  if (raw(api.owner) === before) show(fieldsOf(saved));
}

/** Removes an account's copy from this device, with any change still waiting to be sent. */
export function forgetLearnerProfile(owner: string): void {
  const had = raw(owner) !== null;
  localStorage.removeItem(storageKey(owner));
  try { localStorage.setItem(`${REMOVED}${owner}`, `${Date.now()}-${Math.random()}`); } catch { /* Only an answer on its way right now could still be kept. */ }
  if (had) changed(owner);
}

/**
 * The account is about to be deleted: its profile goes first, while the login still works, from the service and from
 * this device. Nothing written earlier can bring it back. Should the account not be deleted after all, `putBack()`.
 */
export const deleteLearnerProfile = (api: LearnerProfileApi) => inTurn(async (): Promise<{ putBack: () => Promise<void> }> => {
  let putBack = async () => {};
  const found = await api.learnerProfile().catch((error: unknown) => {
    // A service without learner profiles has none to delete.
    if (error instanceof HistoryRequestError && error.status === 404) return null;
    throw error;
  });
  if (found) {
    const fields = fieldsOf(found.learner_profile);
    const { revision } = await api.deleteLearnerProfile();
    if (fields) putBack = () => api.saveLearnerProfile(fields, revision).then(() => undefined, () => undefined);
  }
  forgetLearnerProfile(api.owner);
  return { putBack };
});
