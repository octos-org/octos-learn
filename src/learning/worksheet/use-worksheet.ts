import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getLocale } from "@/i18n";
import { WorksheetApi, WorksheetRequestError } from "./worksheet-api";
import { answerCrops, planComposite, renderComposite } from "./worksheet-composite";
import type { Worksheet, WorksheetInk, WorksheetState, WorksheetSubmission, WorksheetSubmissionRequest } from "./worksheet-contract";
import { loadWorksheetDraft, saveWorksheetDraft, worksheetOutbox } from "./worksheet-draft";
import { worksheetPrototypeEnabled } from "./worksheet-entry";
import { failedTranscription, parseTranscription, stubTranscriber, transcriptionRequest, unreadItems, type WorksheetTranscriber } from "./worksheet-transcription";

export type WorksheetProblem = "open" | "submit" | "read" | "confirm";

export interface WorksheetController {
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
  choose(itemId: string, choiceId: string): void;
  activate(itemId: string): void;
  submit(ink: WorksheetInk): Promise<void>;
  /** Tries again whatever failed: opening, sending the same submission, or reading. */
  retry(itemId?: string): Promise<void>;
  confirm(itemId: string, text: string): Promise<void>;
  linkLesson(itemId: string, turnId: string): void;
}

const NO_CHOICES: Record<string, string> = {};

/**
 * One board's worksheet. The product service holds the worksheet, the submission and every result; this device holds
 * the unfinished answers. Nothing is asked of the service unless this board has a worksheet or one was asked for.
 */
export function useWorksheet({ sessionId, packId, onStarted, api: suppliedApi, transcriber: suppliedTranscriber }: {
  sessionId: string;
  packId?: string;
  /** The board now holds a worksheet and must be kept. */
  onStarted?: () => void;
  api?: WorksheetApi;
  transcriber?: WorksheetTranscriber;
}): WorksheetController {
  const api = useMemo(() => suppliedApi ?? new WorksheetApi(), [suppliedApi]);
  const transcriber = useMemo(() => suppliedTranscriber ?? stubTranscriber(), [suppliedTranscriber]);
  const [draft] = useState(() => worksheetPrototypeEnabled() ? loadWorksheetDraft(sessionId) : null);
  const [worksheet, setWorksheet] = useState<Worksheet | null>(draft?.worksheet ?? null);
  const [submission, setSubmission] = useState<WorksheetSubmission | null>(null);
  const [sentInk, setSentInk] = useState<WorksheetInk | null>(null);
  const [choices, setChoices] = useState(draft?.choices ?? NO_CHOICES);
  const [activeItemId, setActiveItemId] = useState(draft?.active_item_id ?? draft?.worksheet.items[0]?.item_id);
  const [phase, setPhase] = useState<WorksheetController["phase"]>(draft || packId ? "restoring" : "none");
  const [readingItems, setReadingItems] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<WorksheetProblem | null>(null);
  const [unreadableItemId, setUnreadableItemId] = useState<string | null>(null);
  const readingRef = useRef(new Set<string>());
  const submittingRef = useRef(false);
  /** The submission being sent, should this device be unable to store it. */
  const waitingRef = useRef<WorksheetSubmissionRequest | null>(null);
  const aliveRef = useRef(false);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);
  const onStartedRef = useRef(onStarted);
  useEffect(() => { onStartedRef.current = onStarted; }, [onStarted]);

  useEffect(() => {
    if (worksheet) saveWorksheetDraft({ version: 1, worksheet, choices, ...(activeItemId ? { active_item_id: activeItemId } : {}) });
  }, [worksheet, choices, activeItemId]);

  /** One image for all questions asked about; each is settled by the service, or stays to be tried again. */
  const read = useCallback(async (sheet: Worksheet, sent: WorksheetSubmission, itemIds: readonly string[]) => {
    const wanted = itemIds.filter((itemId) => !readingRef.current.has(itemId));
    if (!wanted.length) return;
    wanted.forEach((itemId) => readingRef.current.add(itemId));
    setReadingItems([...readingRef.current]);
    setProblem(null);
    const request = transcriptionRequest(sheet, sent, wanted);
    try {
      const reading = await (async () => {
        const image = await renderComposite(planComposite(answerCrops(sheet, sent.ink, wanted)), sent.submission_id);
        return parseTranscription(await transcriber.transcribe(request, image), request);
      })().catch(() => failedTranscription(request));
      const state = await api.transcription(reading);
      if (aliveRef.current && state.submission) setSubmission(state.submission);
    } catch {
      // Not recorded: the questions stay unread and the learner can try again.
      if (aliveRef.current) setProblem("read");
    } finally {
      wanted.forEach((itemId) => readingRef.current.delete(itemId));
      if (aliveRef.current) setReadingItems([...readingRef.current]);
    }
  }, [api, transcriber]);

  const applySubmission = useCallback((sheet: Worksheet, sent: WorksheetSubmission) => {
    setSubmission(sent);
    setChoices(sent.choices);
    setPhase("submitted");
    void worksheetOutbox.clear(sheet.worksheet_id).catch(() => undefined);
    void read(sheet, sent, unreadItems(sent.results));
  }, [read]);

  const send = useCallback(async (sheet: Worksheet, request: WorksheetSubmissionRequest) => {
    setSentInk(request.ink);
    setChoices(request.choices);
    setPhase("submitting");
    setProblem(null);
    try {
      let state: WorksheetState;
      try { state = await api.submit(sheet.worksheet_id, request); }
      catch (error) {
        // Already submitted, from here or another device: what the service recorded is what counts.
        if (!(error instanceof WorksheetRequestError && error.status === 409)) throw error;
        state = await api.forSession(sheet.session_id);
      }
      if (!state.submission) throw new Error("The submission was not recorded");
      if (aliveRef.current) applySubmission(sheet, state.submission);
    } catch {
      if (aliveRef.current) setProblem("submit");
    }
  }, [api, applySubmission]);

  const open = useCallback(async () => {
    setPhase("restoring");
    setProblem(null);
    try {
      let state = await api.forSession(sessionId);
      if (!state.worksheet && packId) state = await api.create(sessionId, packId, getLocale());
      if (!aliveRef.current) return;
      const sheet = state.worksheet;
      if (!sheet) { setWorksheet(null); setPhase("none"); return; }
      setWorksheet(sheet);
      setActiveItemId((current) => sheet.items.some((item) => item.item_id === current) ? current : sheet.items[0]?.item_id);
      onStartedRef.current?.();
      if (state.submission) { applySubmission(sheet, state.submission); return; }
      const waiting = await worksheetOutbox.load(sheet.worksheet_id).catch(() => undefined);
      if (!aliveRef.current) return;
      if (waiting) await send(sheet, waiting);
      else setPhase("answering");
    } catch {
      if (aliveRef.current) setProblem("open");
    }
  }, [api, applySubmission, packId, send, sessionId]);
  const wantedRef = useRef(Boolean(draft || packId));
  useEffect(() => { if (wantedRef.current) void open(); }, [open]);

  const submit = useCallback(async (ink: WorksheetInk) => {
    if (!worksheet || phase !== "answering" || submittingRef.current) return;
    submittingRef.current = true;
    try {
      const request = { submission_id: crypto.randomUUID(), choices, ink };
      waitingRef.current = request;
      await worksheetOutbox.save(worksheet.worksheet_id, request).catch(() => undefined);
      await send(worksheet, request);
    } finally { submittingRef.current = false; }
  }, [choices, phase, send, worksheet]);

  const retry = useCallback(async (itemId?: string) => {
    if (phase === "restoring") return open();
    if (!worksheet) return;
    if (phase === "submitting") {
      const waiting = waitingRef.current ?? await worksheetOutbox.load(worksheet.worksheet_id).catch(() => undefined);
      if (waiting) await send(worksheet, waiting);
    } else if (submission) await read(worksheet, submission, itemId ? [itemId] : unreadItems(submission.results));
  }, [open, phase, read, send, submission, worksheet]);

  const confirm = useCallback(async (itemId: string, text: string) => {
    if (!worksheet || !submission) return;
    setUnreadableItemId(null);
    setProblem(null);
    try {
      const state = await api.confirm(worksheet.worksheet_id, submission.submission_id, itemId, text);
      if (!aliveRef.current) return;
      if (state.unreadable) setUnreadableItemId(itemId);
      else if (state.submission) setSubmission(state.submission);
    } catch { if (aliveRef.current) setProblem("confirm"); }
  }, [api, submission, worksheet]);

  const linkLesson = useCallback((itemId: string, turnId: string) => {
    if (!worksheet || !submission) return;
    const link = (sent: WorksheetSubmission): WorksheetSubmission => ({ ...sent,
      results: sent.results.map((result) => result.item_id === itemId ? { ...result, lesson_turn_id: turnId } : result) });
    setSubmission((current) => current && link(current));
    // The board's own question record names the item too, so a link lost here is sent again when the board is opened.
    void api.linkLesson(worksheet.worksheet_id, submission.submission_id, itemId, turnId).catch(() => undefined);
  }, [api, submission, worksheet]);

  const choose = useCallback((itemId: string, choiceId: string) => {
    if (phase !== "answering") return;
    setChoices((current) => ({ ...current, [itemId]: choiceId }));
    setActiveItemId(itemId);
  }, [phase]);

  return useMemo(() => ({
    worksheet, submission, frozenInk: submission?.ink ?? sentInk, phase, choices, activeItemId, readingItems, problem, unreadableItemId,
    choose, activate: setActiveItemId, submit, retry, confirm, linkLesson,
  }), [worksheet, submission, sentInk, phase, choices, activeItemId, readingItems, problem, unreadableItemId, choose, submit, retry, confirm, linkLesson]);
}
