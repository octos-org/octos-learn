import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";
import { getLocale } from "@/i18n";
import { getLearningSession, onLearningSessionAdopted, sessionStoreKey, type LearningSessionRecord } from "../learning-session-store";
import { useSelectedProfile, useSignedInToken } from "../history/use-signed-in-token";
import { NoOpenMistakes, isWorksheetRefusal, openWorksheetApi, WorksheetRequestError, type WorksheetApi } from "./worksheet-api";
import { answerCrops, planComposite, renderComposite } from "./worksheet-composite";
import { answerParts, isWrittenItem, mergeSubmission, type Worksheet, type WorksheetInk, type WorksheetSubmission, type WorksheetSubmissionRequest } from "./worksheet-contract";
import { partsPutRight, type WorksheetCorrections } from "./worksheet-corrections";
import { hasWorksheetDraft, loadWorksheetDraft, saveWorksheetDraft, worksheetOutbox } from "./worksheet-draft";
import { worksheetPrototypeEnabled, type WorksheetRequest } from "./worksheet-entry";
import { coachReader } from "./worksheet-reader";
import { failedTranscription, parseTranscription, ReaderUnavailable, transcriptionRequest, unreadItems, type WorksheetTranscriber } from "./worksheet-transcription";

/** `submit`: it may or may not have arrived. `refused`, `too_large`: it was not taken, and can be changed and handed in again. */
export type WorksheetProblem = "empty_review" | "open" | "submit" | "refused" | "too_large" | "read" | "confirm";

export interface WorksheetController {
  /** The account the worksheet is of, once known. */
  owner: string | null;
  worksheet: Worksheet | null;
  submission: WorksheetSubmission | null;
  /** The strokes to show as they were at submission, from the moment the learner submits. */
  frozenInk: WorksheetInk | null;
  /** `restoring`: a saved worksheet whose state is not known yet, so nothing can be written over it. */
  phase: "none" | "restoring" | "answering" | "submitting" | "submitted";
  /** The board is being opened: whether it holds a worksheet, or how that one stands, is still being asked. */
  opening: boolean;
  choices: Record<string, string>;
  activeItemId: string | undefined;
  /** Questions being read now. */
  readingItems: readonly string[];
  confirmingItems: readonly string[];
  problem: WorksheetProblem | null;
  /** The configured model cannot read the handwriting, so the learner types what they wrote. */
  readerUnavailable: boolean;
  /** A question whose confirmation was not a number. */
  unreadableItemId: string | null;
  /** Started on another device: what was written there is not here. */
  startedElsewhere: boolean;
  corrections: WorksheetCorrections;
  choose(itemId: string, choiceId: string): void;
  activate(itemId: string): void;
  submit(ink: WorksheetInk): Promise<void>;
  /** Tries again whatever failed: opening, sending the same submission, or reading. */
  retry(itemId?: string): Promise<void>;
  /** What the learner says they wrote: one text, or one for each blank of a row. */
  confirm(itemId: string, texts: readonly string[]): Promise<void>;
  linkLesson(itemId: string, turnId: string): void;
  /** Includes replies already merged in this session but not yet rendered. */
  latestSubmission(): WorksheetSubmission | null;
  /** Returns a reader for this session's latest merged submission, or null if progress could not be verified. */
  refresh(): Promise<(() => WorksheetSubmission | null) | null>;
}

interface View {
  discovery: "idle" | "background" | "listed";
  /** The account everything here is of, once known. */
  owner: string | null;
  worksheet: Worksheet | null;
  submission: WorksheetSubmission | null;
  sentInk: WorksheetInk | null;
  choices: Record<string, string>;
  activeItemId: string | undefined;
  phase: WorksheetController["phase"];
  opening: boolean;
  readingItems: readonly string[];
  confirmingItems: readonly string[];
  problem: WorksheetProblem | null;
  readerUnavailable: boolean;
  unreadableItemId: string | null;
  startedElsewhere: boolean;
  corrections: WorksheetCorrections;
}
const blankView = (wanted: boolean, opening = wanted): View => ({
  discovery: wanted ? "listed" : opening ? "background" : "idle",
  owner: null, worksheet: null, submission: null, sentInk: null, choices: {}, activeItemId: undefined,
  phase: wanted ? "restoring" : "none", opening, readingItems: [], confirmingItems: [], problem: null, readerUnavailable: false, unreadableItemId: null, startedElsewhere: false, corrections: {},
});

/**
 * The worksheet opened for one account. It ends when the board closes or the account changes: a request still on its
 * way then changes nothing on the page.
 */
interface Session {
  api: WorksheetApi;
  transcriber: WorksheetTranscriber;
  live(): boolean;
  update(change: Partial<View> | ((view: View) => Partial<View>)): void;
  latest: WorksheetSubmission | null;
  reading: Set<string>;
  confirming: Map<string, Set<string>>;
  submitting: boolean;
  /** The submission being sent, should this device be unable to store it. */
  waiting: WorksheetSubmissionRequest | null;
}

// Network replies can arrive in the same render batch. Navigation needs the same revisions as the
// next render, including any replies that React has not committed yet.
function mergeReply(session: Session, incoming: WorksheetSubmission) {
  session.latest = mergeSubmission(session.latest, incoming);
  session.update({ submission: session.latest, choices: session.latest.choices,
    confirmingItems: [...(session.confirming.get(session.latest.submission_id) ?? [])] });
}

/**
 * One reading for all questions asked about; each is settled by the service, or stays to be tried again. `again`: the
 * learner asked for another look. Handwriting goes out only while the profile selected here is the worksheet's own
 * account: one login can have several profiles, and requests are sent for the selected one.
 */
async function read(session: Session, sheet: Worksheet, sent: WorksheetSubmission, itemIds: readonly string[], again = false) {
  const wanted = itemIds.filter((itemId) => !session.reading.has(itemId));
  if (!wanted.length || !session.live()) return;
  wanted.forEach((itemId) => session.reading.add(itemId));
  session.update({ readingItems: [...session.reading], problem: null });
  const request = transcriptionRequest(sheet, sent, wanted), { owner } = session.api;
  const live = () => session.live() && [null, owner].includes(getSelectedProfileId());
  try {
    const image = () => renderComposite(planComposite(answerCrops(sheet, sent.ink, wanted)), sent.submission_id);
    const reading = await (async () => parseTranscription(await session.transcriber.read(request, { owner, image, live, again }), request))().catch((error: unknown) => {
      // The board was closed or the account changed meanwhile: that is no failure to read, and is taken up again later.
      if (!live()) return null;
      if (error instanceof ReaderUnavailable) session.update({ readerUnavailable: true });
      return failedTranscription(request);
    });
    if (!reading) return;
    // Recorded even if the board was closed meanwhile, so the same ink need not be read twice. It is still the same
    // account's: the service interface refuses anything else.
    const state = await session.api.transcription(reading);
    if (state.submission) mergeReply(session, state.submission);
  } catch {
    // Not recorded: the questions stay unread and the learner can try again.
    session.update({ problem: "read" });
  } finally {
    wanted.forEach((itemId) => session.reading.delete(itemId));
    session.update({ readingItems: [...session.reading] });
  }
}

function applySubmission(session: Session, sheet: Worksheet, sent: WorksheetSubmission) {
  session.waiting = null;
  mergeReply(session, sent);
  session.update({ phase: "submitted", problem: null });
  void worksheetOutbox.clear(session.api.owner, sheet).catch(() => undefined);
  void read(session, sheet, sent, unreadItems(sent.results));
}

async function send(session: Session, sheet: Worksheet, request: WorksheetSubmissionRequest) {
  session.update({ sentInk: request.ink, choices: request.choices, phase: "submitting", problem: null });
  try {
    const state = await session.api.submit(sheet.worksheet_id, request).catch((error: unknown) => {
      // Already submitted, from here or another device: what the service recorded is what counts.
      if (!(error instanceof WorksheetRequestError && error.status === 409)) throw error;
      return session.api.forSession(sheet.session_id);
    });
    if (!state.submission) throw new Error("The submission was not recorded");
    if (session.live()) applySubmission(session, sheet, state.submission);
  } catch (error) {
    if (!session.live()) return;
    if (!isWorksheetRefusal(error)) { session.update({ problem: "submit" }); return; }
    // Refused for good: this one is not sent again. The ink is still in its own document, to be changed and handed in anew.
    session.waiting = null;
    await worksheetOutbox.clear(session.api.owner, sheet).catch(() => undefined);
    session.update({ phase: "answering", sentInk: null, problem: error.status === 413 ? "too_large" : "refused" });
  }
}

// Only the initial read is retried. A failed write can already have reached the service.
async function loadSession(api: WorksheetApi, id: string, live: () => boolean) {
  const delays = [250, 750];
  for (let attempt = 0; ; attempt++) {
    try { return await api.forSession(id); }
    catch (error) {
      const transient = error instanceof WorksheetRequestError ? error.status >= 500 && error.status < 600
        : error instanceof TypeError || error instanceof DOMException && ["TimeoutError", "NetworkError", "AbortError"].includes(error.name);
      const delay = delays[attempt];
      if (!transient || delay === undefined || !live()) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (!live()) throw error;
    }
  }
}

const mayHaveWorksheet = (record?: LearningSessionRecord | null) =>
  !!record && !record.source && (record.worksheet || record.status !== "provisional");

/**
 * One board's worksheet. The product service holds the worksheet, the submission and every result; this device holds
 * the unfinished answers. On a board not known here to have one, the service is asked once, in the background: it may
 * have been started on another device. A new board, and any board while the prototype is off, asks nothing.
 */
export function useWorksheet({ sessionId, request, initialItem, onStarted, connect = openWorksheetApi, transcriber: suppliedTranscriber }: {
  sessionId: string;
  /** The worksheet to put on this board. The same object for as long as the board is open. */
  request?: WorksheetRequest;
  initialItem?: string;
  /** The board now holds a worksheet and must be kept. */
  onStarted?: () => void;
  /** Opens the service for the account signed in with this login. */
  connect?: (token: string | null) => Promise<WorksheetApi>;
  transcriber?: WorksheetTranscriber;
}): WorksheetController {
  const transcriber = useMemo(() => suppliedTranscriber ?? coachReader(sessionId), [sessionId, suppliedTranscriber]);
  const token = useSignedInToken();
  const profile = useSelectedProfile();
  const identity = useMemo(() => ({ token, profile, sessionId }), [token, profile, sessionId]);
  const [first] = useState(identity);
  // A request belongs only to the login and profile that opened the board.
  const wanted = token === first.token && profile === first.profile && sessionId === first.sessionId ? request : undefined;
  const initial = () => {
    const enabled = worksheetPrototypeEnabled();
    const record = enabled ? getLearningSession(sessionId) : null;
    const draft = enabled && (profile ? loadWorksheetDraft(profile, sessionId) : hasWorksheetDraft(sessionId));
    const known = Boolean(wanted || (record?.worksheet && !record.source) || draft);
    return blankView(known, known || mayHaveWorksheet(record));
  };
  const [view, setView] = useState(initial);
  const { discovery } = view;
  const [viewIdentity, setViewIdentity] = useState(identity);
  if (viewIdentity !== identity) {
    setViewIdentity(identity);
    setView(initial());
  }
  useEffect(() => {
    if (discovery === "listed" || view.worksheet || !worksheetPrototypeEnabled()) return;
    // A history listing can upgrade an inconclusive background lookup, even
    // when it arrives while that lookup is still in flight.
    const check = (record?: LearningSessionRecord | null) => {
      if (!mayHaveWorksheet(record) || (discovery === "background" && !record?.worksheet)) return;
      setView(blankView(Boolean(record?.worksheet), true));
    };
    const stop = onLearningSessionAdopted((record) => { if (record.id === sessionId) check(record); });
    const storage = (event: StorageEvent) => {
      if (event.key === sessionStoreKey()) check(getLearningSession(sessionId));
    };
    window.addEventListener("storage", storage);
    check(getLearningSession(sessionId));
    return () => { stop(); window.removeEventListener("storage", storage); };
  }, [discovery, sessionId, identity, view.worksheet]);
  const [attempt, setAttempt] = useState(0);
  const sessionRef = useRef<Session | null>(null);
  const onStartedRef = useRef(onStarted);
  useEffect(() => { onStartedRef.current = onStarted; }, [onStarted]);

  const { owner, worksheet, submission, choices, activeItemId, phase, startedElsewhere, corrections } = view;
  useEffect(() => {
    if (owner && worksheet) saveWorksheetDraft(owner, { version: 1, worksheet, choices, ...(activeItemId ? { active_item_id: activeItemId } : {}), ...(startedElsewhere ? { started_elsewhere: true } : {}),
      ...(Object.keys(corrections).length ? { corrected: corrections } : {}) });
  }, [owner, worksheet, choices, activeItemId, startedElsewhere, corrections]);

  useEffect(() => {
    if (discovery === "idle") return;
    let open = true;
    const live = () => open && getToken() === token && getSelectedProfileId() === profile;
    const update: Session["update"] = (change) => {
      if (live()) setView((current) => ({ ...current, ...(typeof change === "function" ? change(current) : change) }));
    };
    void (async () => {
      const api = await connect(token);
      if (!live()) return;
      // Login can change before profile selection catches up. The service
      // scopes its initial lookup to the login. Never restore a different
      // profile's draft or results, retry its lookup, or issue any writes.
      const selected = profile === null || api.owner === profile;
      const draft = selected ? loadWorksheetDraft(api.owner, sessionId) : null;
      const selectedItem = (sheet: Worksheet, previous?: string) =>
        [initialItem, previous].find(id => sheet.items.some(item => item.item_id === id)) ?? sheet.items[0]?.item_id;
      if (draft) update({ owner: api.owner, worksheet: draft.worksheet, choices: draft.choices, activeItemId: selectedItem(draft.worksheet, draft.active_item_id), startedElsewhere: Boolean(draft.started_elsewhere), corrections: draft.corrected ?? {} });
      let state = await loadSession(api, sessionId, () => selected && live());
      if (!live()) return;
      if (!selected) { update({ phase: "none" }); return; }
      const session: Session = { api, transcriber, live, update, latest: null, reading: new Set(), confirming: new Map(), submitting: false, waiting: null };
      sessionRef.current = session;
      if (!draft && !wanted && state.worksheet && !state.submission) update({ startedElsewhere: true });
      if (!state.worksheet && wanted) state = await api.create(sessionId, wanted, getLocale());
      if (!live()) return;
      const sheet = state.worksheet;
      if (!sheet) {
        if (discovery === "listed" && getLearningSession(sessionId)?.worksheet) throw new Error("Worksheet unavailable");
        update({ worksheet: null, phase: "none" });
        return;
      }
      update((current) => ({ owner: api.owner, worksheet: sheet,
        activeItemId: selectedItem(sheet, current.activeItemId) }));
      onStartedRef.current?.();
      if (state.submission) { applySubmission(session, sheet, state.submission); return; }
      const waiting = await worksheetOutbox.load(api.owner, sheet).catch(() => undefined);
      // The board may have closed, or another account signed in, while it was read: it then stays for the next opening.
      if (!live()) return;
      if (waiting) await send(session, sheet, waiting);
      else update({ phase: "answering" });
      // On a board not known to have a worksheet, not being able to ask is no problem of the learner's.
    })().catch((error: unknown) => {
      if (!live()) return;
      if (error instanceof NoOpenMistakes) {
        update({ phase: "restoring", problem: "empty_review" });
        return;
      }
      update((current) => current.worksheet || discovery === "listed" ? { phase: "restoring", problem: "open" } : { phase: "none" });
    }).finally(() => update({ opening: false }));
    return () => { open = false; };
  }, [attempt, connect, wanted, initialItem, sessionId, token, profile, transcriber, discovery]);

  /** The open session, if it is the one these values came from. */
  const session = useCallback(() => {
    const current = sessionRef.current;
    return current?.live() && current.api.owner === owner ? current : null;
  }, [owner]);

  const submit = useCallback(async (ink: WorksheetInk) => {
    const open = session();
    if (!open || !worksheet || phase !== "answering" || open.submitting) return;
    open.submitting = true;
    try {
      const request = { submission_id: crypto.randomUUID(), choices, ink };
      open.waiting = request;
      await worksheetOutbox.save(open.api.owner, worksheet, request).catch(() => undefined);
      if (open.live()) await send(open, worksheet, request);
    } finally { open.submitting = false; }
  }, [choices, phase, session, worksheet]);

  const retry = useCallback(async (itemId?: string) => {
    if (view.problem === "empty_review") {
      setView(blankView(false));
      return;
    }
    if (phase === "restoring") {
      setView((current) => ({ ...current, problem: null, opening: true }));
      setAttempt((current) => current + 1);
      return;
    }
    const open = session();
    if (!open || !worksheet) return;
    if (phase === "submitting") {
      const waiting = open.waiting ?? await worksheetOutbox.load(open.api.owner, worksheet).catch(() => undefined);
      if (waiting && open.live()) await send(open, worksheet, waiting);
    } else if (submission) await read(open, worksheet, submission, itemId ? [itemId] : unreadItems(submission.results), Boolean(itemId));
  }, [phase, session, submission, worksheet, view.problem]);

  const confirm = useCallback(async (itemId: string, texts: readonly string[]) => {
    const open = session();
    const item = worksheet?.items.find((candidate) => candidate.item_id === itemId), known = submission?.results.find((candidate) => candidate.item_id === itemId);
    if (!open || !worksheet || !submission || !item || !isWrittenItem(item) || !known) return;
    // The session outlives windowed cards. Lock synchronously, including
    // two submit events delivered before React commits the disabled state.
    const id = submission.submission_id;
    if (open.latest?.submission_id !== id) return;
    const pending = open.confirming.get(id) ?? new Set<string>();
    if (pending.has(itemId)) return;
    pending.add(itemId);
    open.confirming.set(id, pending);
    open.update({ confirmingItems: [...pending], unreadableItemId: null, problem: null });
    try {
      const state = await open.api.confirm(worksheet.worksheet_id, submission.submission_id, { item_id: itemId, revision: known.revision,
        ...(answerParts(item) > 1 ? { texts: [...texts] } : { text: texts[0] ?? "" }) }).catch(async (error: unknown) => {
        // The result changed meanwhile, here or on another device: the learner sees how it is now.
        if (!(error instanceof WorksheetRequestError && error.status === 409)) throw error;
        return { ...await open.api.forSession(worksheet.session_id), unreadable: undefined };
      });
      if (open.latest?.submission_id !== id) return;
      const settled = state.submission?.results.find((result) => result.item_id === itemId);
      // What was read before it is known only when nothing came between.
      const putRight = settled?.source === "learner" && settled.revision === known.revision + 1 ? partsPutRight(known, settled) : null;
      if (state.submission) mergeReply(open, state.submission);
      open.update((current) => ({
        ...(putRight ? { corrections: { ...current.corrections, [itemId]: putRight } } : {}),
        ...(state.unreadable ? { unreadableItemId: itemId } : {}),
      }));
    } catch {
      if (open.latest?.submission_id === id) open.update({ problem: "confirm" });
    } finally {
      pending.delete(itemId);
      if (!pending.size) open.confirming.delete(id);
      if (open.latest?.submission_id === id) open.update({ confirmingItems: [...pending] });
    }
  }, [session, submission, worksheet]);

  const linkLesson = useCallback((itemId: string, turnId: string) => {
    const open = session();
    if (!open?.latest || !worksheet || !submission) return;
    open.latest = { ...open.latest,
      results: open.latest.results.map((result) => result.item_id === itemId ? { ...result, lesson_turn_id: turnId } : result) };
    open.update({ submission: open.latest });
    // The board's own question record names the item too, so a link lost here is sent again when the board is opened.
    void open.api.linkLesson(worksheet.worksheet_id, submission.submission_id, itemId, turnId).catch(() => undefined);
  }, [session, submission, worksheet]);

  const refresh = useCallback(async () => {
    const open = session();
    if (!open || !worksheet) return null;
    const state = await open.api.forSession(worksheet.session_id).catch(() => null);
    const now = state?.submission;
    if (!open.live() || !now || state.worksheet?.worksheet_id !== worksheet.worksheet_id
      || now.submission_id !== open.latest?.submission_id
      || !Number.isSafeInteger(now.tower_cleared) || !Number.isSafeInteger(now.tower_revision)) return null;
    mergeReply(open, now);
    // Another reply can merge before the caller resumes after awaiting refresh().
    return () => open.live() ? open.latest : null;
  }, [session, worksheet]);

  const choose = useCallback((itemId: string, choiceId: string) => {
    if (phase !== "answering") return;
    setView((current) => ({ ...current, choices: { ...current.choices, [itemId]: choiceId }, activeItemId: itemId }));
  }, [phase]);
  const activate = useCallback((itemId: string) => setView((current) => current.activeItemId === itemId ? current : { ...current, activeItemId: itemId }), []);

  return useMemo(() => {
    const { sentInk, readingItems, problem, readerUnavailable, unreadableItemId, opening } = view;
    return { owner, worksheet, submission, frozenInk: submission?.ink ?? sentInk, phase, opening, choices, activeItemId, readingItems, confirmingItems: view.confirmingItems, problem, readerUnavailable, unreadableItemId, startedElsewhere, corrections,
      choose, activate, submit, retry, confirm, linkLesson, latestSubmission: () => session()?.latest ?? null, refresh };
  }, [view, owner, worksheet, submission, phase, choices, activeItemId, startedElsewhere, corrections, choose, activate, submit, retry, confirm, linkLesson, session, refresh]);
}
