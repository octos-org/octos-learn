import { tr } from "@/i18n";
import { beatSpeechActionsPlayed } from "./stage-spotlight";
import { PlaybackHistoryCapture, type PlaybackHistoryBinding } from "../history/playback-recorder";
import { createIndexedPlaybackStore } from "../learning-document-store";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type {
  AuthoringStudentTask,
  CanonicalEvent,
  SemanticBoardState,
} from "octos-lesson-language";
import type {
  PlaybackAppendResult,
  PlaybackOutlineStep,
  PlaybackOperation,
  PlaybackProjection,
  PlaybackStatus,
  PlaybackVariableAnimation,
} from "octos-lesson-language/player";
import {
  BrowserLessonSession,
  type PlaybackStore,
  parseCanonicalJsonl,
  type StudentOperation,
  type StudentInkSelectionOperation,
  type StudentInkSelectionSource,
  type StudentInputMethod,
  type ComponentParameterInputPhase,
  type CardTap,
  type Scene3dViewInputEvent,
  type Scene3dViewState,
  type StudentScene3dViewOperation,
  type ReflectionSnapshot,
  type StudentTaskSnapshot,
  type StudentVariableInputEvent,
  type PlaybackFailure,
  type PhaseTransition,
  type StageMediaClock,
  type TeachingProjection,
} from "octos-lesson-language/web-runtime";

export interface OllLessonTopicDefinition {
  language?: string;
  id: string;
  title: string;
  stepIds: string[];
  nodeIds?: string[];
  closeFocus?: string[];
  nodeSections?: Record<string, string>;
  plannedSteps?: Record<string, { visual?: number; math?: number; text?: number }>;
  variableAliases?: string[];
  taskAliases?: string[];
  taskTargets?: Record<string, {
    variableAliases: string[];
    nodeIds: string[];
  }>;
  questionId?: string;
}

export interface OllLessonOutlineTopic {
  language?: string;
  id: string;
  title: string;
  steps: PlaybackOutlineStep[];
  nodeIds?: string[];
  /** The cards the lesson's close names: its takeaway (B1). */
  closeFocus?: string[];
  nodeSections?: Record<string, string>;
  plannedSteps?: Record<string, { visual?: number; math?: number; text?: number }>;
  variableAliases?: string[];
  taskAliases?: string[];
  taskTargets?: Record<string, {
    variableAliases: string[];
    nodeIds: string[];
  }>;
  questionId?: string;
}

export interface OllLessonNarration {
  language?: string;
  beatId: string;
  text: string;
}

export interface OllLessonRuntimeController {
  title: string;
  language: string;
  status: PlaybackStatus;
  failure?: PlaybackFailure;
  activePhaseTransition?: PhaseTransition;
  cursor: number;
  totalOperations: number;
  beatIndex: number;
  beatCount: number;
  outline: OllLessonOutlineTopic[];
  activeTopic?: OllLessonTopicDefinition;
  currentStepId?: string;
  currentBeatId?: string;
  attentionTargets: string[];
  compositionTargets: string[];
  /** The cards a stage board spotlights now (OLL's `spotlightTargets`; North Star M1a). */
  spotlightTargets: string[];
  /** Cards the current Step wrote before the current Beat (camera context). */
  stepContextTargets: string[];
  /**
   * The delivered Steps projected ahead of playback, for the board's layout only (OLL decision 0050); the same array
   * until another Step arrives. Read when planning is on: nothing is projected otherwise.
   */
  readTeachingSteps(): TeachingProjection;
  activeSpeech: string;
  /** Whether the current Beat speaks and has played every action timed with its speech, until the Beat ends. */
  beatSpeechActionsPlayed: boolean;
  nextNarration?: OllLessonNarration;
  playing: boolean;
  completed: boolean;
  waiting: boolean;
  deliverySettled: boolean;
  board: SemanticBoardState | null;
  activeVariableAnimation?: PlaybackVariableAnimation;
  /** Component cards the lesson is changing now; their controls are locked until the change ends (OLL decision 0032). */
  lockedComponentCards: string[];
  studentOperations: StudentOperation[];
  studentTasks: StudentTaskSnapshot[];
  /** Thinking questions; available once the after-lesson window opens. */
  reflections: ReflectionSnapshot[];
  studentTaskDefinitions: AuthoringStudentTask[];
  scene3dViews: Record<string, Scene3dViewState>;
  currentOperation?: PlaybackOperation;
  /**
   * The session's playback speed, including course playback and fast start. The board's view takes the same value
   * (`InfiniteBoardView.setPlaybackSpeed`, OLL #129): a tap card's demonstration step animates as long as the
   * session gives it.
   */
  playbackSpeed: number;
  play(): void;
  pause(): void;
  restart(): void;
  nextBeat(): void;
  viewStep(stepId: string): void;
  playStep(stepId: string): void;
  viewBeat(beatId: string): void;
  playBeat(beatId: string): void;
  /**
   * The narration's clip started (external timing). `generation` is the stage's `seekGeneration` the clip was
   * started for (a clip of an earlier request is refused); `offsetMs`, where it actually started: less than asked
   * (a clip that cannot start part way) starts the speech phase again with it (North Star M2).
   */
  startNarration(beatId: string, start?: { generation?: number; offsetMs?: number }): void;
  completeNarration(beatId: string, generation?: number): void;
  /** The stage clock's playback request: changes on every seek, so a clip started for an earlier one is stale. */
  seekGeneration: number;
  /** The current Beat's narration has ended: nothing is left to say, so no clip is played again on resume. */
  speechDone: boolean;
  /** Where the narration's clip should start now (read when a clip starts; not a reactive value). */
  readSpeechOffsetMs(): number;
  /** The clip's read-only clock while it plays: its position drives the stage (null detaches it). */
  attachMediaClock(beatId: string, generation: number, clock: StageMediaClock | null): void;
  recordNarrationEnd(beatId: string, reason: "ended" | "disabled" | "failed" | "cancelled"): void;
  setVariable(alias: string, value: number): void;
  onBeforeSeek?(cancel: () => void): () => void;
  isVariableOperationActive?(id: string): boolean;
  handleStudentVariableInput(
    alias: string,
    value: number,
    event: StudentVariableInputEvent,
  ): string | void;
  /**
   * The learner moves a component card's control (OLL decision 0032): each update sets the parameter, the gesture
   * is logged once as it ends; refused while the lesson is changing that card, and a value outside the control's
   * limits is left alone.
   */
  handleStudentParameterInput(
    nodeId: string,
    path: string,
    value: number | boolean | string,
    event: { phase: ComponentParameterInputPhase; input: StudentInputMethod },
  ): void;
  requestStudentTaskHint(taskId: string): void;
  retryStudentTask(taskId: string): void;
  /** A typed answer to the open numeric answer task; `false` when the text is not a number. */
  submitStudentAnswer(taskId: string, text: string): boolean;
  /**
   * A row of blanks to the open row task (decision 0023 amendment 1); the names of blanks left empty or
   * not readable as numbers, or an empty list when the row was checked.
   */
  submitStudentRow(taskId: string, answers: Record<string, string>): string[];
  /** Whether the open task lets the learner tap this card now (decision 0023). */
  studentCardLive(nodeId: string): boolean;
  /** Whether the learner may move this slider now: a card's count slider only while its task is open (0023 amendment 4). */
  studentVariableLive(alias: string): boolean;
  /** The trades a card's slider made since last asked, for the board to animate one after another (0023 amendment 4). */
  takeStudentCardSteps(nodeId: string): ReturnType<BrowserLessonSession["takeStudentCardSteps"]>;
  /** One tap on a card; the card's own reason when it refuses, or `undefined` when the tap was made. */
  tapStudentCard(nodeId: string, tap: CardTap, input: StudentInputMethod): { operation: unknown } | { refused: string; message: string };
  /** The learner says "done" on the open card task. */
  submitStudentCard(taskId: string): void;
  recordStudentInkSelection(
    source: StudentInkSelectionSource,
    input: StudentInputMethod,
  ): StudentInkSelectionOperation | undefined;
  handleStudentScene3dInput(
    nodeId: string,
    view: Scene3dViewState,
    event: Scene3dViewInputEvent,
  ): string | StudentScene3dViewOperation | void;
  setDeliverySettled(settled: boolean): void;
  appendEvents(events: CanonicalEvent[]): PlaybackAppendResult;
}

interface OllLessonRuntimeOptions {
  history?: PlaybackHistoryBinding;
  source: string | null;
  storageKey: string;
  transient?: boolean;
  autoPlay?: boolean;
  incremental?: boolean;
  narrationTiming?: "estimated" | "external";
  /**
   * Temporarily accelerate the non-narrated operations before the first
   * requested narration begins. The narration id lets an incremental classroom
   * apply the same fast start to every newly appended course, not only the
   * first course in the BrowserLessonSession.
   */
  startupSpeed?: number;
  courseSpeed?: number;
  startupNarrationId?: string;
  startAtEnd?: boolean;
  topics?: OllLessonTopicDefinition[];
  deliveredProgram?: CanonicalEvent[] | null;
}

function beatIds(operations: PlaybackOperation[]): string[] {
  return operations
    .filter((operation) => operation.type === "beat.end" && operation.beat_id)
    .map((operation) => operation.beat_id as string);
}

function advanceToAvailableEnd(session: BrowserLessonSession): void {
  session.pause();
  let remaining = session.operations.length + 1;
  while (
    remaining > 0 &&
    session.status !== "completed" &&
    session.status !== "waiting"
  ) {
    if (!session.advance()) break;
    remaining -= 1;
  }
  if (session.activePhaseTransition?.kind === "practice") {
    session.advance();
  }
}

function guardedStudentInput<T>(session: BrowserLessonSession | null, apply: () => T): T | undefined {
  if (!session || session.failure || session.activePhaseTransition) return undefined;
  try { return apply(); }
  catch (error) { session.reportFailure("input", error); return undefined; }
}

/**
 * Input to one student task. A known task that is not available now (its window closed, a practice not yet started,
 * a card that moved on) is refused here and the session goes on; an unknown task still reaches the session and fails it.
 */
function guardedStudentTaskInput<T>(session: BrowserLessonSession | null, taskId: string, apply: () => T): T | undefined {
  const task = session?.studentTasks.find((candidate) => candidate.task_id === taskId);
  if (task && !task.available) return undefined;
  return guardedStudentInput(session, apply);
}

const EMPTY_TOPICS: OllLessonTopicDefinition[] = [];

// OLL does not notify its subscribers when setSpeed changes the clock.
// Mirror that external value so the view can follow it without a second state update.
function createPlaybackClock() {
  let speed = 1;
  const listeners = new Set<() => void>();
  return {
    getSpeed: () => speed,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setSessionSpeed(session: BrowserLessonSession, next: number) {
      session.setSpeed(next);
      if (speed === next) return;
      speed = next;
      listeners.forEach(listener => listener());
    },
  };
}

function installAdvance(session: BrowserLessonSession, advance: BrowserLessonSession["advance"]) {
  const original = session.advance;
  session.advance = advance;
  return () => { session.advance = original; };
}

// Session-local operation IDs can repeat after reconstruction. Only opaque
// handles cross the board boundary, including on a delayed pointer release.
let nextVariableHandle = 0;

export function useOllLessonRuntime({
  source,
  storageKey,
  transient = false,
  history,
  autoPlay = false,
  incremental = false,
  narrationTiming = "estimated",
  startupSpeed = 1,
  courseSpeed,
  startupNarrationId,
  startAtEnd = false,
  topics = EMPTY_TOPICS,
  deliveredProgram = null,
}: OllLessonRuntimeOptions): OllLessonRuntimeController | null {
  const events = useMemo(
    () => (source ? parseCanonicalJsonl(source) : null),
    [source],
  );
  const capture = useMemo(() => new PlaybackHistoryCapture(storageKey), [storageKey]);
  // StrictMode and interrupted renders can build a Runtime that is never
  // committed, so the capture binds only the committed one, keeping the
  // history binding from the render that built it.
  const [runtimeBindings] = useState(() => new WeakMap<BrowserLessonSession, PlaybackHistoryBinding | undefined>());
  useLayoutEffect(() => { capture.updateBinding(history); }, [capture, history]);
  const historyEnabled = Boolean(history);
  const [hydratedStore, setHydratedStore] = useState<{ key: string; store: PlaybackStore } | null>(null);
  const [storageError, setStorageError] = useState<Error | null>(null);
  useEffect(() => {
    let active = true;
    const ready = transient
      // A guest can still earn a footprint. Observe the same runtime events
      // as a signed-in learner, without hydrating or writing any documents.
      ? Promise.resolve<PlaybackStore>({
        load: () => undefined,
        save: capture.write,
        remove() {},
        saveStudentTaskProgress: (key, value) => capture.write(`${key}:student-task-progress:v1`, value),
      })
      : createIndexedPlaybackStore(storageKey, historyEnabled ? { onWrite: capture.write } : undefined);
    void ready.then(
      store => { if (active) setHydratedStore({ key: storageKey, store }); },
      error => { if (active) setStorageError(error instanceof Error ? error : new Error(String(error))); },
    );
    return () => { active = false; };
  }, [storageKey, capture, historyEnabled, transient]);
  if (storageError) throw storageError;
  const playbackStore = hydratedStore?.key === storageKey ? hydratedStore.store : null;
  const session = useMemo(
    () =>
      events && playbackStore
        ? (() => { const runtime = new BrowserLessonSession(
            events,
            playbackStore,
            storageKey,
            {
              incremental,
              narrationTiming,
              ...(deliveredProgram
                ? { deliveredProgram: structuredClone(deliveredProgram) }
                : {}),
            },
          ); runtimeBindings.set(runtime, history); return runtime; })()
        : null,
    // `deliveredProgram` is a restore-time guard. A Step-only update must be
    // appended to the existing Runtime rather than reconstructing it; when
    // lesson.open changes, `events` changes and the current guard is captured.
    // `history` likewise is read only at bind, from this same render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, incremental, narrationTiming, storageKey, playbackStore, capture],
  );
  useLayoutEffect(() => {
    if (session) capture.bind(session, runtimeBindings.get(session));
  }, [capture, runtimeBindings, session]);
  const [revision, setRevision] = useState(0);
  const [{ setSessionSpeed, subscribe, getSpeed }] = useState(createPlaybackClock);
  const playbackSpeed = useSyncExternalStore(subscribe, getSpeed);
  const checkpointedPause = useRef<BrowserLessonSession | null>(null);
  const acceleratedStartupRef = useRef<{
    session: BrowserLessonSession;
    narrationId: string;
  } | null>(null);

  useEffect(() => {
    if (!session) return;
    const unsubscribe = session.subscribe(() => {
      checkpointedPause.current = null;
      setRevision((revision) => revision + 1);
    });
    if (startAtEnd) capture.withReason("restore", () => advanceToAvailableEnd(session));
    else if (autoPlay && session.status !== "completed") session.play();
    return () => {
      unsubscribe();
      // pause() persists even if already paused. Don't enqueue a duplicate
      // after the exit flush unless playback changed in the meantime.
      if (checkpointedPause.current !== session) session.pause();
      if (acceleratedStartupRef.current?.session === session) {
        acceleratedStartupRef.current = null;
        setSessionSpeed(session, 1);
      }
    };
  }, [autoPlay, session, startAtEnd, capture, setSessionSpeed]);

  useEffect(() => {
    // Composed CoursePacks select their clock by topic and cursor below.
    if (courseSpeed !== undefined || !session || !startupNarrationId || startupSpeed <= 1 || startAtEnd) {
      return;
    }
    if (
      session.projection.current_narration
      && session.projection.current_beat_id === startupNarrationId
    ) return;
    acceleratedStartupRef.current = {
      session,
      narrationId: startupNarrationId,
    };
    setSessionSpeed(session, startupSpeed);
    return () => {
      if (
        acceleratedStartupRef.current?.session !== session
        || acceleratedStartupRef.current.narrationId !== startupNarrationId
      ) return;
      acceleratedStartupRef.current = null;
      setSessionSpeed(session, 1);
    };
  }, [session, courseSpeed, startAtEnd, startupNarrationId, startupSpeed, setSessionSpeed]);

  const activeNarrationBeatId = session?.projection.current_narration
    ? session.projection.current_beat_id
    : undefined;
  useEffect(() => {
    if (
      !session
      || !activeNarrationBeatId
      || acceleratedStartupRef.current?.session !== session
      || acceleratedStartupRef.current.narrationId !== activeNarrationBeatId
    ) return;
    acceleratedStartupRef.current = null;
    setSessionSpeed(session, 1);
  }, [activeNarrationBeatId, session, setSessionSpeed]);

  const stopCursorRef = useRef<number | null>(null);
  const outlineRef = useRef<OllLessonOutlineTopic[]>([]);
  const [deliverySettledOverride, setDeliverySettledOverride] = useState<boolean | null>(null);

  const resolveTopicStopCursor = useCallback(
    (topic: OllLessonOutlineTopic | undefined): number | null => {
      const endCursor = topic?.steps.at(-1)?.end_cursor;
      if (typeof endCursor !== "number") return null;
      if (!session) return endCursor;
      const trailing = session.operations.slice(endCursor);
      if (trailing.length > 0 && trailing.every((op) => op.type === "lesson.close")) {
        return session.operations.length;
      }
      return endCursor;
    },
    [session],
  );

  useEffect(() => {
    if (!session) return;
    const originalAdvance = session.advance.bind(session);
    const consumeTrailingLessonClose = (
      initialFrame: ReturnType<typeof originalAdvance>,
    ) => {
      let latestFrame = initialFrame;
      while (
        session.projection.cursor < session.operations.length
        && session.operations[session.projection.cursor]?.type === "lesson.close"
      ) {
        latestFrame = originalAdvance() ?? latestFrame;
      }
      return latestFrame;
    };
    const settleTopicStop = () => {
      stopCursorRef.current = null;
      if (
        session.status !== "completed"
        && session.activePhaseTransition?.kind !== "practice"
      ) {
        session.pause();
      }
      session.setDeliverySettled(true);
      setDeliverySettledOverride(true);
    };
    return installAdvance(session, () => {
      if (
        stopCursorRef.current !== null
        && session.projection.cursor >= stopCursorRef.current
      ) {
        const frame = consumeTrailingLessonClose(undefined);
        settleTopicStop();
        return frame;
      }
      let frame = originalAdvance();
      if (
        stopCursorRef.current !== null
        && session.projection.cursor >= stopCursorRef.current
      ) {
        frame = consumeTrailingLessonClose(frame);
        settleTopicStop();
      }
      return frame;
    });
  }, [session]);

  const setStopCursorForStep = useCallback((stepId: string | undefined) => {
    if (!stepId) {
      stopCursorRef.current = null;
      return;
    }
    const topic = outlineRef.current.find((candidate) =>
      candidate.steps.some((step) => step.id === stepId)
    );
    stopCursorRef.current = resolveTopicStopCursor(topic);
  }, [resolveTopicStopCursor]);

  const setStopCursorForBeat = useCallback((beatId: string | undefined) => {
    if (!beatId) {
      stopCursorRef.current = null;
      return;
    }
    const topic = outlineRef.current.find((candidate) =>
      candidate.steps.some((step) =>
        step.beats.some((beat) => beat.id === beatId)
      )
    );
    stopCursorRef.current = resolveTopicStopCursor(topic);
  }, [resolveTopicStopCursor]);

  const play = useCallback(() => {
    if (!session) return;
    if (
      stopCursorRef.current === null
      || session.projection.cursor >= stopCursorRef.current
    ) {
      const topic = outlineRef.current.find((candidate) =>
        candidate.steps.some((step) => step.id === session.projection.current_step_id)
      ) ?? outlineRef.current.at(-1);
      stopCursorRef.current = resolveTopicStopCursor(topic);
    }
    setDeliverySettledOverride(false);
    session.setDeliverySettled(false);
    session.play();
  }, [resolveTopicStopCursor, session]);
  const pause = useCallback(() => {
    if (!session) return;
    capture.withReason("play", () => session.pause());
    checkpointedPause.current = session;
  }, [session, capture]);
  // A seek discards OLL's pending variable operations synchronously. Stop
  // producers before that happens, including frames queued by the board.
  const variableOperations = useRef(new Map<string, string>());
  const beforeSeek = useRef(new Set<() => void>());
  const onBeforeSeek = useCallback((cancel: () => void) => {
    beforeSeek.current.add(cancel);
    return () => { beforeSeek.current.delete(cancel); };
  }, []);
  const isVariableOperationActive = useCallback((id: string) => variableOperations.current.has(id), []);
  const cancelVariableInput = useCallback(() => {
    variableOperations.current.clear();
    beforeSeek.current.forEach(cancel => cancel());
  }, []);
  const variableSession = useRef<BrowserLessonSession | null>(null);
  useLayoutEffect(() => {
    variableSession.current = session;
    return () => {
      variableSession.current = null;
      cancelVariableInput();
    };
  }, [session, cancelVariableInput]);
  const restart = useCallback(() => {
    if (!session) return;
    cancelVariableInput();
    const currentStepId = session.projection.current_step_id;
    const topic = (currentStepId
      ? outlineRef.current.find((cand) =>
          cand.steps.some((step) => step.id === currentStepId))
      : undefined) ?? outlineRef.current[0];
    stopCursorRef.current = resolveTopicStopCursor(topic);
    setDeliverySettledOverride(false);
    session.setDeliverySettled(false);
    capture.withReason("seek", () => session.reset());
    session.play();
  }, [resolveTopicStopCursor, session, capture, cancelVariableInput]);
  const nextBeat = useCallback(() => {
    if (!session) return;
    capture.withReason("skip", () => {
      session.advanceBeat();
      if (session.activePhaseTransition?.kind === "practice") session.advance();
    });
  }, [session, capture]);
  const viewStep = useCallback(
    (stepId: string) => {
      cancelVariableInput();
      stopCursorRef.current = null;
      capture.withReason("view", () => session?.seekToStep(stepId, "end"));
    },
    [session, capture, cancelVariableInput],
  );
  const playStep = useCallback((stepId: string) => {
    if (!session) return;
    cancelVariableInput();
    setStopCursorForStep(stepId);
    setDeliverySettledOverride(false);
    session.setDeliverySettled(false);
    capture.withReason("seek", () => session.seekToStep(stepId, "start"));
    session.play();
  }, [session, setStopCursorForStep, capture, cancelVariableInput]);
  const viewBeat = useCallback(
    (beatId: string) => {
      cancelVariableInput();
      stopCursorRef.current = null;
      capture.withReason("view", () => session?.seekToBeat(beatId, "end"));
    },
    [session, capture, cancelVariableInput],
  );
  const playBeat = useCallback((beatId: string) => {
    if (!session) return;
    cancelVariableInput();
    setStopCursorForBeat(beatId);
    setDeliverySettledOverride(false);
    session.setDeliverySettled(false);
    capture.withReason("seek", () => session.seekToBeat(beatId, "start"));
    session.play();
  }, [session, setStopCursorForBeat, capture, cancelVariableInput]);
  const playbackEpoch = session?.playbackEpoch;
  const startNarration = useCallback(
    (beatId: string, start?: { generation?: number; offsetMs?: number }) => session?.startNarration(beatId, playbackEpoch, start),
    [playbackEpoch, session],
  );
  const completeNarration = useCallback(
    (beatId: string, generation?: number) => session?.completeNarration(beatId, playbackEpoch, generation),
    [playbackEpoch, session],
  );
  const readSpeechOffsetMs = useCallback(() => session?.stagePosition.speechOffsetMs ?? 0, [session]);
  const attachMediaClock = useCallback(
    (beatId: string, generation: number, clock: StageMediaClock | null) => session?.attachMediaClock(beatId, generation, clock),
    [session],
  );
  const setVariable = useCallback(
    (alias: string, value: number) => session?.setVariable(alias, value),
    [session],
  );
  const handleStudentVariableInput = useCallback((
    alias: string,
    value: number,
    event: StudentVariableInputEvent,
  ): string | void => {
    if (!session || session !== variableSession.current || session.failure) return;
    try {
      if (event.phase === "start") {
        const id = session.beginStudentVariableOperation(alias, {
          control: event.control,
          input: event.input,
        });
        if (!id) return;
        const handle = String(++nextVariableHandle);
        variableOperations.current.set(handle, id);
        return handle;
      }
      if (!event.operation_id) return;
      const id = variableOperations.current.get(event.operation_id);
      if (!id) return;
      if (event.phase === "update") {
        session.updateStudentVariableOperation(id, value);
      } else {
        variableOperations.current.delete(event.operation_id);
        session.commitStudentVariableOperation(id, value);
      }
    } catch (error) {
      session.reportFailure("input", error);
    }
  }, [session]);
  const handleStudentParameterInput = useCallback((
    nodeId: string,
    path: string,
    value: number | boolean | string,
    event: { phase: ComponentParameterInputPhase; input: StudentInputMethod },
  ): void => {
    if (!session || session.failure) return;
    session.handleStudentParameterInput(nodeId, path, value, event);
  }, [session]);
  const requestStudentTaskHint = useCallback(
    (taskId: string) => {
      guardedStudentTaskInput(session, taskId, () => session!.requestStudentTaskHint(taskId));
    },
    [session],
  );
  const submitStudentAnswer = useCallback(
    (taskId: string, text: string) => {
      const result = guardedStudentTaskInput(session, taskId, () => session!.submitStudentAnswer(taskId, text, "keyboard"));
      return !(result && "unreadable" in result);
    },
    [session],
  );
  const submitStudentRow = useCallback(
    (taskId: string, answers: Record<string, string>) => {
      const result = guardedStudentTaskInput(session, taskId, () => session!.submitStudentRow(taskId, answers, "keyboard"));
      return result && "unreadable" in result ? result.unreadable : [];
    },
    [session],
  );
  const studentCardLive = useCallback(
    (nodeId: string) => Boolean(session && !session.failure && session.studentCardLive(nodeId)),
    [session],
  );
  const studentVariableLive = useCallback(
    (alias: string) => Boolean(session && !session.failure && session.studentVariableLive(alias)),
    [session],
  );
  const takeStudentCardSteps = useCallback(
    (nodeId: string) => (session ? session.takeStudentCardSteps(nodeId) : []),
    [session],
  );
  const tapStudentCard = useCallback(
    // Any card's tap kind, as the board marks it: a mat's (gather, make…), a chart's (add, remove…), a ten frame's
    // (empty, counter, crossed: decision 0035 §5).
    (nodeId: string, tap: CardTap, input: StudentInputMethod) =>
      guardedStudentInput(session, () => session!.tapStudentCard(nodeId, tap, input)) ?? { refused: "inert", message: "" },
    [session],
  );
  const submitStudentCard = useCallback(
    (taskId: string) => {
      guardedStudentTaskInput(session, taskId, () => session!.submitStudentCard(taskId, "unknown"));
    },
    [session],
  );
  const retryStudentTask = useCallback(
    (taskId: string) => {
      guardedStudentTaskInput(session, taskId, () => session!.retryStudentTask(taskId));
    },
    [session],
  );
  const recordStudentInkSelection = useCallback((
    source: StudentInkSelectionSource,
    input: StudentInputMethod,
  ): StudentInkSelectionOperation | undefined => {
    return guardedStudentInput(session, () => session!.recordStudentInkSelection(source, input));
  }, [session]);
  const handleStudentScene3dInput = useCallback((
    nodeId: string,
    view: Scene3dViewState,
    event: Scene3dViewInputEvent,
  ): string | StudentScene3dViewOperation | void => {
    return guardedStudentInput(session, () => session!.handleStudentScene3dInput(nodeId, view, event));
  }, [session]);
  const setDeliverySettled = useCallback(
    (settled: boolean) => {
      setDeliverySettledOverride(settled);
      session?.setDeliverySettled(settled);
    },
    [session],
  );
  const appendEvents = useCallback(
    (nextEvents: CanonicalEvent[]) => {
      if (!session) throw new Error(tr("OLL Runtime 尚未初始化"));
      const result = session.appendEvents(nextEvents);
      if (startAtEnd && result.accepted > 0) {
        capture.withReason("restore", () => advanceToAvailableEnd(session));
      }
      return result;
    },
    [session, startAtEnd, capture],
  );

  // Session getters return fresh snapshots. Read them only when the session
  // emits a change: host UI/ink updates must not trigger a full board reflow.
  const snapshot = useMemo(() => {
    if (!session) return null;
    return {
      projection: session.projection,
      steps: session.outline,
      attentionTargets: session.attentionTargets,
      compositionTargets: session.compositionTargets,
      spotlightTargets: session.spotlightTargets,
      stepContextTargets: session.stepContextTargets,
      scene3dViews: session.scene3dViews,
      studentOperations: session.studentOperations,
      studentTasks: session.studentTasks,
      reflections: session.reflections,
      lockedComponentCards: session.lockedComponentCards,
      stage: session.stagePosition,
    };
    // The session is mutable; its subscription revision is the snapshot version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, revision]);
  const steps = snapshot?.steps;
  // Thread/status refreshes may recreate identical topic definitions. Only
  // semantic ownership changes should invalidate the board region callback.
  const topicsKey = JSON.stringify(topics);
  const outline = useMemo(() => {
    if (!events || !steps) return [];
    const ungroupedSteps = new Set(steps.map((step) => step.id));
    const grouped: OllLessonOutlineTopic[] = topics.flatMap((topic) => {
      const topicSteps = topic.stepIds.flatMap((stepId) => {
        const step = steps.find((candidate) => candidate.id === stepId);
        if (!step) return [];
        ungroupedSteps.delete(step.id);
        return [step];
      });
      return topicSteps.length > 0
        ? [
            {
              id: topic.id,
              title: topic.title,
              language: topic.language,
              steps: topicSteps,
              nodeIds: topic.nodeIds,
              closeFocus: topic.closeFocus,
              nodeSections: topic.nodeSections,
              plannedSteps: topic.plannedSteps,
              variableAliases: topic.variableAliases,
              taskAliases: topic.taskAliases,
              taskTargets: topic.taskTargets,
              questionId: topic.questionId,
            },
          ]
        : [];
    });
    const remainingSteps = steps.filter((step) => ungroupedSteps.has(step.id));
    if (remainingSteps.length > 0) {
      grouped.push({
        id: events[0]?.lesson_id ?? "lesson",
        title: events[0]?.lesson?.title ?? tr("本节课程"),
        steps: remainingSteps,
        variableAliases: (events[0]?.lesson?.variables ?? []).map((variable) => variable.as),
        taskAliases: (events[0]?.lesson?.tasks ?? []).map((task) => task.as),
      });
    }
    return grouped;
    // Topic definitions are plain lesson metadata; the key covers every field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, steps, topicsKey]);

  useLayoutEffect(() => { outlineRef.current = outline; }, [outline]);

  const currentStepId =
    snapshot?.projection.current_step_id ??
    session?.currentOperation?.step_id ??
    (snapshot?.projection.cursor === 0 ? steps?.[0]?.id : steps?.at(-1)?.id);
  const activeTopic = (currentStepId ? topics.find(topic => topic.stepIds.includes(currentStepId)) : undefined)
    ?? topics.find(topic => outline.find(entry => entry.id === topic.id)?.steps.at(-1)?.end_cursor === snapshot?.projection.cursor)
    ?? topics.at(-1);
  // Only accelerate the lead-in belonging to the pending follow-up. The
  // cursor moves past narration.begin before the audio starts playing.
  let activeCourseSpeed = courseSpeed;
  if (courseSpeed !== undefined && activeTopic && activeTopic !== topics[0]) {
    const startupIndex = session && startupNarrationId && !startAtEnd
      ? session.operations.findIndex(op => op.type === "narration.begin" && op.beat_id === startupNarrationId
        && op.step_id && activeTopic.stepIds.includes(op.step_id))
      : -1;
    activeCourseSpeed = snapshot && snapshot.projection.cursor <= startupIndex ? startupSpeed : 1;
  }
  useLayoutEffect(() => {
    if (session && activeCourseSpeed !== undefined) setSessionSpeed(session, activeCourseSpeed);
  }, [session, activeCourseSpeed, setSessionSpeed]);

  if (!events || !session || !snapshot) return null;
  const projection: PlaybackProjection = snapshot.projection;
  const beats = beatIds(session.operations);
  const currentBeatId =
    projection.current_beat_id ?? session.currentOperation?.beat_id;
  const currentBeatIndex = currentBeatId ? beats.indexOf(currentBeatId) : -1;
  const nextNarrationOperation = session.operations
    .slice(projection.cursor)
    .find((operation) =>
      operation.type === "narration.begin" &&
      operation.beat_id !== currentBeatId &&
      Boolean(operation.beat_id && operation.narration?.text.trim())
    );
  const nextNarration =
    nextNarrationOperation?.beat_id && nextNarrationOperation.narration
      ? {
          beatId: nextNarrationOperation.beat_id,
          text: nextNarrationOperation.narration.text,
          language: outline.find(topic => topic.steps.some(step => step.beats.some(beat => beat.id === nextNarrationOperation.beat_id)))?.language ?? events[0]?.lesson?.language,
        }
      : undefined;

  return {
    title: events[0]?.lesson?.title ?? events[0]?.lesson_id ?? tr("OLL 课程"),
    language: outline.find(topic => topic.steps.some(step => step.beats.some(beat => beat.id === currentBeatId)))?.language ?? events[0]?.lesson?.language ?? "zh-CN",
    status: session.status,
    failure: session.failure,
    activePhaseTransition: session.activePhaseTransition,
    cursor: projection.cursor,
    totalOperations: projection.total_operations,
    beatIndex: currentBeatIndex,
    beatCount: beats.length,
    outline,
    activeTopic,
    currentStepId,
    currentBeatId,
    attentionTargets: snapshot.attentionTargets,
    compositionTargets: snapshot.compositionTargets,
    spotlightTargets: snapshot.spotlightTargets,
    stepContextTargets: snapshot.stepContextTargets,
    readTeachingSteps: () => session.teachingSteps,
    activeSpeech: session.activePhaseTransition ? "" : projection.current_narration?.text ?? "",
    beatSpeechActionsPlayed: beatSpeechActionsPlayed(session.operations, projection.cursor, projection.current_beat_id),
    nextNarration,
    playing: session.isPlaying,
    completed: projection.status === "completed",
    waiting: projection.status === "waiting",
    deliverySettled: session.activePhaseTransition
      ? false
      : deliverySettledOverride !== null
        ? deliverySettledOverride
        : session.isDeliverySettled,
    board: projection.board,
    activeVariableAnimation: session.activeVariableAnimation,
    lockedComponentCards: snapshot.lockedComponentCards,
    studentOperations: snapshot.studentOperations,
    studentTasks: snapshot.studentTasks,
    reflections: snapshot.reflections,
    studentTaskDefinitions: events[0]?.lesson?.tasks ?? [],
    scene3dViews: snapshot.scene3dViews,
    currentOperation: session.currentOperation,
    playbackSpeed: activeCourseSpeed ?? playbackSpeed,
    play,
    pause,
    restart,
    nextBeat,
    viewStep,
    playStep,
    viewBeat,
    playBeat,
    startNarration,
    completeNarration,
    seekGeneration: snapshot.stage.seekGeneration,
    speechDone: snapshot.stage.speechDone,
    readSpeechOffsetMs,
    attachMediaClock,
    recordNarrationEnd: (beatId, reason) => capture.narrationEnded(beatId, reason),
    setVariable,
    onBeforeSeek,
    isVariableOperationActive,
    handleStudentVariableInput,
    handleStudentParameterInput,
    requestStudentTaskHint,
    retryStudentTask,
    submitStudentAnswer,
    submitStudentRow,
    studentCardLive,
    studentVariableLive,
    takeStudentCardSteps,
    tapStudentCard,
    submitStudentCard,
    recordStudentInkSelection,
    handleStudentScene3dInput,
    setDeliverySettled,
    appendEvents,
  };
}
