import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getToken } from "@/api/client";
import { getLocale } from "@/i18n";
import { getLearningSession } from "../learning-session-store";
import { useSignedInToken } from "../history/use-signed-in-token";
import { isWorksheetRefusal, openWorksheetApi, WorksheetRequestError, type WorksheetApi } from "./worksheet-api";
import { answerCrops, planComposite, renderComposite } from "./worksheet-composite";
import { mergeSubmission, type Worksheet, type WorksheetInk, type WorksheetSubmission, type WorksheetSubmissionRequest } from "./worksheet-contract";
import { hasWorksheetDraft, loadWorksheetDraft, saveWorksheetDraft, worksheetOutbox } from "./worksheet-draft";
import { worksheetPrototypeEnabled } from "./worksheet-entry";
import { failedTranscription, parseTranscription, stubTranscriber, transcriptionRequest, unreadItems, type WorksheetTranscriber } from "./worksheet-transcription";

/** `submit`: it may or may not have arrived. `refused`, `too_large`: it was not taken, and can be changed and handed in again. */
export type WorksheetProblem = "open" | "submit" | "refused" | "too_large" | "read" | "confirm";

export interface WorksheetController {
  /** The account the worksheet is of, once known. */
  owner: string | null;
  worksheet: Worksheet | null;
  submission: WorksheetSubmission | null;
  /** The strokes to show as they were at submission, from the moment the learner submits. */
  frozenInk: WorksheetInk | null;
  /** `restoring`: a saved worksheet whose state is not known yet, so nothing can be written over it. */
  phase: "none" | "restoring" | "answering" | "submitting" | "submitted";
  choices: Record<string, string>;
  activeItemId: string | undefined;
  /** Questions being read now. */
  readingItems: readonly string[];
  problem: WorksheetProblem | null;
  /** A question whose confirmation was not a number. */
  unreadableItemId: string | null;
  /** Started on another device: what was written there is not here. */
  startedElsewhere: boolean;
  choose(itemId: string, choiceId: string): void;
  activate(itemId: string): void;
  submit(ink: WorksheetInk): Promise<void>;
  /** Tries again whatever failed: opening, sending the same submission, or reading. */
  retry(itemId?: string): Promise<void>;
  confirm(itemId: string, text: string): Promise<void>;
  linkLesson(itemId: string, turnId: string): void;
}

interface View {
  /** The account everything here is of, once known. */
  owner: string | null;
  worksheet: Worksheet | null;
  submission: WorksheetSubmission | null;
  sentInk: WorksheetInk | null;
  choices: Record<string, string>;
  activeItemId: string | undefined;
  phase: WorksheetController["phase"];
  readingItems: readonly string[];
  problem: WorksheetProblem | null;
  unreadableItemId: string | null;
  startedElsewhere: boolean;
}
const blankView = (wanted: boolean): View => ({
  owner: null, worksheet: null, submission: null, sentInk: null, choices: {}, activeItemId: undefined,
  phase: wanted ? "restoring" : "none", readingItems: [], problem: null, unreadableItemId: null, startedElsewhere: false,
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
  reading: Set<string>;
  submitting: boolean;
  /** The submission being sent, should this device be unable to store it. */
  waiting: WorksheetSubmissionRequest | null;
}

/** One image for all questions asked about; each is settled by the service, or stays to be tried again. */
async function read(session: Session, sheet: Worksheet, sent: WorksheetSubmission, itemIds: readonly string[]) {
  const wanted = itemIds.filter((itemId) => !session.reading.has(itemId));
  if (!wanted.length || !session.live()) return;
  wanted.forEach((itemId) => session.reading.add(itemId));
  session.update({ readingItems: [...session.reading], problem: null });
  const request = transcriptionRequest(sheet, sent, wanted);
  try {
    const reading = await (async () => {
      const image = await renderComposite(planComposite(answerCrops(sheet, sent.ink, wanted)), sent.submission_id);
      return parseTranscription(await session.transcriber.transcribe(request, image), request);
    })().catch(() => failedTranscription(request));
    // Recorded even if the board was closed meanwhile, so the same ink need not be read twice. It is still the same
    // account's: the service interface refuses anything else.
    const state = await session.api.transcription(reading);
    session.update((view) => state.submission ? { submission: mergeSubmission(view.submission, state.submission) } : {});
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
  session.update((view) => ({ submission: mergeSubmission(view.submission, sent), choices: sent.choices, phase: "submitted", problem: null }));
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

/**
 * One board's worksheet. The product service holds the worksheet, the submission and every result; this device holds
 * the unfinished answers. On a board not known here to have one, the service is asked once, in the background: it may
 * have been started on another device. A new board, and any board while the prototype is off, asks nothing.
 */
export function useWorksheet({ sessionId, packId, onStarted, connect = openWorksheetApi, transcriber: suppliedTranscriber }: {
  sessionId: string;
  packId?: string;
  /** The board now holds a worksheet and must be kept. */
  onStarted?: () => void;
  /** Opens the service for the account signed in with this login. */
  connect?: (token: string | null) => Promise<WorksheetApi>;
  transcriber?: WorksheetTranscriber;
}): WorksheetController {
  const transcriber = useMemo(() => suppliedTranscriber ?? stubTranscriber(), [suppliedTranscriber]);
  const token = useSignedInToken();
  const [firstToken] = useState(token);
  // The worksheet was asked for by the account that opened the board, not by one that signs in later.
  const pack = token === firstToken ? packId : undefined;
  const stored = () => worksheetPrototypeEnabled() && hasWorksheetDraft(sessionId);
  /** A board of this device's list that may hold a worksheet from another device. Course boards never do. */
  const mayHaveOne = () => {
    const record = worksheetPrototypeEnabled() ? getLearningSession(sessionId) : null;
    return record !== null && record.status !== "provisional" && !record.source;
  };
  const [view, setView] = useState(() => blankView(Boolean(pack) || stored()));
  const [opens, setOpens] = useState(() => Boolean(pack) || stored() || mayHaveOne());
  const [viewToken, setViewToken] = useState(token);
  if (viewToken !== token) {
    setViewToken(token);
    setView(blankView(Boolean(pack) || stored()));
    setOpens(Boolean(pack) || stored() || mayHaveOne());
  }
  const [attempt, setAttempt] = useState(0);
  const sessionRef = useRef<Session | null>(null);
  const onStartedRef = useRef(onStarted);
  useEffect(() => { onStartedRef.current = onStarted; }, [onStarted]);

  const { owner, worksheet, submission, choices, activeItemId, phase, startedElsewhere } = view;
  useEffect(() => {
    if (owner && worksheet) saveWorksheetDraft(owner, { version: 1, worksheet, choices, ...(activeItemId ? { active_item_id: activeItemId } : {}), ...(startedElsewhere ? { started_elsewhere: true } : {}) });
  }, [owner, worksheet, choices, activeItemId, startedElsewhere]);

  useEffect(() => {
    if (!opens) return;
    let open = true;
    const live = () => open && getToken() === token;
    const update: Session["update"] = (change) => {
      if (live()) setView((current) => ({ ...current, ...(typeof change === "function" ? change(current) : change) }));
    };
    void (async () => {
      const api = await connect(token);
      if (!live()) return;
      const session: Session = { api, transcriber, live, update, reading: new Set(), submitting: false, waiting: null };
      sessionRef.current = session;
      const draft = loadWorksheetDraft(api.owner, sessionId);
      if (draft) update({ owner: api.owner, worksheet: draft.worksheet, choices: draft.choices, activeItemId: draft.active_item_id ?? draft.worksheet.items[0]?.item_id, startedElsewhere: Boolean(draft.started_elsewhere) });
      let state = await api.forSession(sessionId);
      if (!draft && !pack && state.worksheet && !state.submission) update({ startedElsewhere: true });
      if (!state.worksheet && pack && live()) state = await api.create(sessionId, pack, getLocale());
      if (!live()) return;
      const sheet = state.worksheet;
      if (!sheet) { update({ worksheet: null, phase: "none" }); return; }
      update((current) => ({ owner: api.owner, worksheet: sheet,
        activeItemId: sheet.items.some((item) => item.item_id === current.activeItemId) ? current.activeItemId : sheet.items[0]?.item_id }));
      onStartedRef.current?.();
      if (state.submission) { applySubmission(session, sheet, state.submission); return; }
      const waiting = await worksheetOutbox.load(api.owner, sheet).catch(() => undefined);
      // The board may have closed, or another account signed in, while it was read: it then stays for the next opening.
      if (!live()) return;
      if (waiting) await send(session, sheet, waiting);
      else update({ phase: "answering" });
      // On a board not known to have a worksheet, not being able to ask is no problem of the learner's.
    })().catch(() => update((current) => current.worksheet || pack ? { problem: "open" } : { phase: "none" }));
    return () => { open = false; };
  }, [attempt, connect, pack, sessionId, token, transcriber, opens]);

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
    if (phase === "restoring") {
      setView((current) => ({ ...current, problem: null }));
      setAttempt((current) => current + 1);
      return;
    }
    const open = session();
    if (!open || !worksheet) return;
    if (phase === "submitting") {
      const waiting = open.waiting ?? await worksheetOutbox.load(open.api.owner, worksheet).catch(() => undefined);
      if (waiting && open.live()) await send(open, worksheet, waiting);
    } else if (submission) await read(open, worksheet, submission, itemId ? [itemId] : unreadItems(submission.results));
  }, [phase, session, submission, worksheet]);

  const confirm = useCallback(async (itemId: string, text: string) => {
    const open = session();
    if (!open || !worksheet || !submission) return;
    open.update({ unreadableItemId: null, problem: null });
    try {
      const state = await open.api.confirm(worksheet.worksheet_id, submission.submission_id, itemId, text);
      open.update((current) => ({
        ...(state.unreadable ? { unreadableItemId: itemId } : {}),
        ...(state.submission ? { submission: mergeSubmission(current.submission, state.submission) } : {}),
      }));
    } catch { open.update({ problem: "confirm" }); }
  }, [session, submission, worksheet]);

  const linkLesson = useCallback((itemId: string, turnId: string) => {
    const open = session();
    if (!open || !worksheet || !submission) return;
    open.update((current) => current.submission ? { submission: { ...current.submission,
      results: current.submission.results.map((result) => result.item_id === itemId ? { ...result, lesson_turn_id: turnId } : result) } } : {});
    // The board's own question record names the item too, so a link lost here is sent again when the board is opened.
    void open.api.linkLesson(worksheet.worksheet_id, submission.submission_id, itemId, turnId).catch(() => undefined);
  }, [session, submission, worksheet]);

  const choose = useCallback((itemId: string, choiceId: string) => {
    if (phase !== "answering") return;
    setView((current) => ({ ...current, choices: { ...current.choices, [itemId]: choiceId }, activeItemId: itemId }));
  }, [phase]);
  const activate = useCallback((itemId: string) => setView((current) => ({ ...current, activeItemId: itemId })), []);

  return useMemo(() => {
    const { sentInk, readingItems, problem, unreadableItemId } = view;
    return { owner, worksheet, submission, frozenInk: submission?.ink ?? sentInk, phase, choices, activeItemId, readingItems, problem, unreadableItemId, startedElsewhere,
      choose, activate, submit, retry, confirm, linkLesson };
  }, [view, owner, worksheet, submission, phase, choices, activeItemId, startedElsewhere, choose, activate, submit, retry, confirm, linkLesson]);
}
