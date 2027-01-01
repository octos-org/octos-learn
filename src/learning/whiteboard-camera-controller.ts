import type { WhiteboardRect } from "./whiteboard-placement";

export type WhiteboardCameraRequestSource =
  | "question-loading"
  | "course-end"
  | "course-restore"
  | "student-task"
  /**
   * A card the learner works at its natural size (the place-value trade card, OLL 0026), framed when its task
   * opens. It follows the course frame instead of competing with it: the course frame still records the course's
   * footprint, then the card is brought up close.
   */
  | "card-task"
  /** The learner went back to the worksheet beside the lessons (`returnToWorksheet`). */
  | "worksheet"
  /** The learner brought a picture up close to change it after the lesson, or put it away again (`explore`). */
  | "explore";

export interface WhiteboardCameraRequest {
  key: string;
  source: WhiteboardCameraRequestSource;
  courseId: string;
  rect: WhiteboardRect;
  /** Cards inside `rect`; floating UI beside its empty corners is ignored. */
  parts?: WhiteboardRect[];
  /** A card frame's card and what sits under it (its answer box), framed against the viewport when applied. */
  card?: { rect: WhiteboardRect; below: WhiteboardRect[]; align: "top" | "bottom" };
  /** A worksheet's page: exactly `rect`, at the scale that fits it or this one, whatever floats over the board. */
  exact?: { scale?: number };
}

export interface WhiteboardCameraDecision {
  action: "queued" | "replaced" | "ignored" | "applied";
  request: WhiteboardCameraRequest;
  reason?: "duplicate" | "course-settled" | "inactive-course" | "lower-priority" | "card-held" | "learner-hold" | "on-worksheet";
}

type ScheduleFrame = (callback: () => void) => number;
type CancelFrame = (frame: number) => void;

const requestPriority: Record<WhiteboardCameraRequestSource, number> = {
  "worksheet": 6,
  "explore": 6,
  "question-loading": 5,
  "course-end": 4,
  "course-restore": 4,
  // Above the task panel's framing: both answer the same task opening, and the card's is the closer one.
  "card-task": 3,
  "student-task": 2,
};

const isCourseFrame = (request: WhiteboardCameraRequest) =>
  request.source === "course-end" || request.source === "course-restore";

/**
 * Moves the learner asked for (a new question, a card task they opened) take the camera even while the learner holds
 * it (North Star M1b, owner 2026-12-16), and end the hold. The others wait for "back to the lesson".
 */
const learnerInitiated = (request: WhiteboardCameraRequest) =>
  request.source === "question-loading" || request.source === "card-task";

function validRect(rect: WhiteboardRect): boolean {
  return [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    && rect.width > 0
    && rect.height > 0;
}

/**
 * The one owner of host-requested whiteboard camera moves.
 *
 * Lesson playback still supplies its normal teaching focus to the OLL view.
 * Everything added by the /learn host (questions, loading cards, course-end
 * framing, and student-task panels) must come through this controller so two
 * React effects cannot move the camera in an undefined order.
 */
export class WhiteboardCameraController {
  private pending: WhiteboardCameraRequest | null = null;
  /** A card frame to ask for once the pending course frame is applied. */
  private followUp: WhiteboardCameraRequest | null = null;
  /**
   * The course whose card the camera holds up close since its card frame was applied: the course overview does
   * not pull back to the whole course (on every change of the task panels' size) while the learner works the card
   * and types its answer. Released by the host when that work is done.
   */
  private cardHeldCourseId: string | null = null;
  private frame: number | null = null;
  private settledCourseId: string | null = null;
  private activeCourseId: string | null = null;
  private loadingCourseId: string | null = null;
  private readonly appliedKeys = new Set<string>();
  private readonly apply: (request: WhiteboardCameraRequest) => void;
  private readonly scheduleFrame: ScheduleFrame;
  private readonly cancelFrame: CancelFrame;
  private readonly report?: (decision: WhiteboardCameraDecision) => void;
  private readonly learnerHold?: LearnerHoldPort;
  /** The latest automatic frame held back while the learner held the camera; "back to the lesson" asks for it. */
  private heldBack: WhiteboardCameraRequest | null = null;
  private heldBackAt: number | null = null;
  /** The learner is back at the worksheet: no lesson moves the camera until they return to one (`leaveWorksheet`). */
  private onWorksheet = false;

  constructor(
    apply: (request: WhiteboardCameraRequest) => void,
    scheduleFrame: ScheduleFrame,
    cancelFrame: CancelFrame,
    report?: (decision: WhiteboardCameraDecision) => void,
    learnerHold?: LearnerHoldPort,
  ) {
    this.apply = apply;
    this.scheduleFrame = scheduleFrame;
    this.cancelFrame = cancelFrame;
    this.report = report;
    this.learnerHold = learnerHold;
  }

  private held(): boolean {
    return this.learnerHold?.isHeld() ?? false;
  }

  private holdBack(request: WhiteboardCameraRequest): void {
    // The highest priority wins, as it would have when asked for: the course overview over the task panel after it.
    if (!this.heldBack || requestPriority[request.source] >= requestPriority[this.heldBack.source]) {
      this.heldBack = request;
      this.heldBackAt = performance.now();
    }
  }

  /** A held-back frame "back to the lesson" may show: a course overview, or one the learner asked for, of the course playing. */
  private replayable(request: WhiteboardCameraRequest | null): request is WhiteboardCameraRequest {
    return request !== null
      && (isCourseFrame(request) || learnerInitiated(request))
      && (this.activeCourseId === null || request.courseId === this.activeCourseId);
  }

  /**
   * When (`performance.now()`) a frame "back to the lesson" may replay was held back, or null when none is: it is
   * replayed only when newer than the latest framing the board itself held back.
   */
  heldBackFrameTime(): number | null {
    return this.replayable(this.heldBack) ? this.heldBackAt : null;
  }

  /**
   * The learner took the camera: a frame of the host's own waiting for the next animation frame is held back, so it
   * cannot move the camera after the learner did.
   */
  learnerTookCamera(): void {
    // Whatever its source: one the learner asked for before moving the board is older than that move. Only a request
    // made after it ends the hold (`request`).
    // The worksheet's is kept: the learner pressed for it, and a palm still on the board is no answer to that.
    if (this.pending && this.pending.source !== "worksheet") {
      if (this.pending.source !== "explore") this.holdBack(this.pending);
      this.pending = null;
    }
    if (this.followUp) this.holdBack(this.followUp);
    this.followUp = null;
  }

  /**
   * The learner's hold ended. From "back to the lesson" (`replay`), a course overview held back meanwhile (the course
   * ended while the learner looked elsewhere) is asked for again: it is what the lesson shows now. A task panel's frame
   * is not: by then the lesson may have moved on, and the control frames the lesson's current target. From a seek or a
   * new question, everything held back is dropped.
   */
  learnerHoldReleased(replay: boolean): void {
    const heldBack = this.heldBack;
    const replayable = this.replayable(heldBack);
    this.heldBack = null;
    this.heldBackAt = null;
    // Never another course's: once a newer course is active, an older overview would hold the camera from it.
    if (!replay || !replayable) return;
    // A course frame held back when applied had already settled its course; asked again, it must not refuse itself.
    if (isCourseFrame(heldBack) && this.settledCourseId === heldBack.courseId) this.settledCourseId = null;
    this.request(heldBack);
  }

  /**
   * The learner asked to go back to the worksheet: it is framed, and every lesson frame waiting or asked for later is
   * dropped, so a lesson still arriving cannot take the camera. A frame dropped here is not replayed: returning to the
   * lesson frames what the lesson shows then. With `stay` false (a worksheet just opened) lessons are not kept away.
   */
  returnToWorksheet(request: Pick<WhiteboardCameraRequest, "key" | "rect" | "parts" | "exact">, stay = true): boolean {
    if (!validRect(request.rect) || this.appliedKeys.has(request.key)) return false;
    for (const dropped of [this.pending, this.followUp, this.heldBack]) {
      if (dropped) this.report?.({ action: "ignored", request: dropped, reason: "on-worksheet" });
    }
    this.pending = null;
    this.followUp = null;
    this.heldBack = null;
    this.heldBackAt = null;
    this.cardHeldCourseId = null;
    this.onWorksheet = stay;
    if (this.held()) this.learnerHold?.release();
    return this.enqueue({ ...request, source: "worksheet", courseId: "" });
  }

  /** The learner returns to a lesson, or starts one: lessons frame the camera again. False when not at the worksheet. */
  leaveWorksheet(): boolean {
    // The initial arrival can still be queued even when it did not lock out lessons.
    if (!this.onWorksheet && this.pending?.source !== "worksheet") return false;
    this.onWorksheet = false;
    if (this.pending?.source === "worksheet") this.pending = null;
    return true;
  }

  isOnWorksheet(): boolean {
    return this.onWorksheet;
  }

  /**
   * Shows a picture the learner changes after the lesson, or the board as it was before: exactly this part of the
   * board. A lesson frame still waiting is dropped, so nothing moves the camera after it. A hold of the learner's stays.
   */
  explore(request: Pick<WhiteboardCameraRequest, "key" | "rect" | "exact">): boolean {
    if (!validRect(request.rect)) return false;
    this.pending = null;
    this.followUp = null;
    return this.enqueue({ ...request, source: "explore", courseId: this.activeCourseId ?? "" });
  }

  markCourseActive(courseId: string, force = false): boolean {
    // Only a lesson the learner chose to play ends the stay at the worksheet.
    if (force) this.leaveWorksheet();
    else if (this.onWorksheet) return false;
    if (
      !force
      && this.loadingCourseId !== null
      && this.loadingCourseId !== courseId
    ) return false;
    const enteredLoadingCourse = this.loadingCourseId === courseId;
    // A newer course: a frame held back for another one is discarded, never replayed (owner ruling, M1b review).
    if (this.heldBack && this.heldBack.courseId !== courseId) {
      this.heldBack = null;
      this.heldBackAt = null;
    }
    // So is one of another course still waiting for the next animation frame: it would take the camera from this one.
    for (const stale of [this.pending, this.followUp]) {
      if (stale && stale.courseId !== courseId) this.report?.({ action: "ignored", request: stale, reason: "inactive-course" });
    }
    if (this.pending && this.pending.courseId !== courseId) this.pending = null;
    if (this.followUp && this.followUp.courseId !== courseId) this.followUp = null;
    this.activeCourseId = courseId;
    if (enteredLoadingCourse || force) this.loadingCourseId = null;
    if (this.settledCourseId === courseId) this.settledCourseId = null;
    return enteredLoadingCourse;
  }

  canActivateCourse(courseId: string): boolean {
    return !this.onWorksheet && (this.loadingCourseId === null || this.loadingCourseId === courseId);
  }

  allowsTeachingFocus(courseId?: string): boolean {
    return !this.onWorksheet && (this.loadingCourseId === null || this.loadingCourseId === courseId);
  }

  request(request: WhiteboardCameraRequest): boolean {
    if (!validRect(request.rect) || this.appliedKeys.has(request.key)) {
      this.report?.({ action: "ignored", request, reason: "duplicate" });
      return false;
    }

    // A question's own frame too: it may have been asked before the learner went back and only now got its place. Asking
    // one from the worksheet ends the stay there first (`leaveWorksheet`), so its frame is taken.
    if (this.onWorksheet) {
      this.report?.({ action: "ignored", request, reason: "on-worksheet" });
      return false;
    }

    if (request.source === "question-loading") {
      this.activeCourseId = request.courseId;
      this.loadingCourseId = request.courseId;
    } else if (
      this.activeCourseId !== null
      && request.courseId !== this.activeCourseId
    ) {
      this.report?.({ action: "ignored", request, reason: "inactive-course" });
      return false;
    }

    // Checked before anything below records the request, so a held-back frame leaves no trace and is asked for whole.
    if (!learnerInitiated(request) && this.held()) {
      this.holdBack(request);
      this.report?.({ action: "ignored", request, reason: "learner-hold" });
      return false;
    }
    if (learnerInitiated(request) && this.held()) {
      this.heldBack = null;
      this.learnerHold?.release();
    }

    if ((request.source === "student-task" || request.source === "course-restore")
      && this.settledCourseId === request.courseId) {
      this.report?.({ action: "ignored", request, reason: "course-settled" });
      return false;
    }

    if (request.source === "course-end" && this.cardHeldCourseId === request.courseId) {
      this.report?.({ action: "ignored", request, reason: "card-held" });
      return false;
    }

    if (request.source === "course-end" || request.source === "course-restore") {
      // Lock immediately, not after the animation frame. A task panel often
      // appears in the same React commit as course completion.
      this.settledCourseId = request.courseId;
    }

    // A new question starts another course: a card frame waiting on the old one, or holding it, is dropped.
    if (request.source === "question-loading") {
      this.followUp = null;
      this.cardHeldCourseId = null;
    }

    const previous = this.pending;
    if (previous) {
      // A card frame comes after a course frame, whichever is asked for first: the course frame keeps its job
      // (recording the course's footprint), and the card is not lost to it.
      if (request.source === "card-task" && isCourseFrame(previous)) {
        this.followUp = request;
        this.report?.({ action: "queued", request });
        return true;
      }
      if (previous.source === "card-task" && isCourseFrame(request)) this.followUp = previous;
      const previousPriority = requestPriority[previous.source];
      const nextPriority = requestPriority[request.source];
      if (nextPriority < previousPriority) {
        this.report?.({ action: "ignored", request, reason: "lower-priority" });
        return false;
      }
      this.pending = request;
      this.report?.({ action: "replaced", request });
      return true;
    }

    return this.enqueue(request);
  }

  private enqueue(request: WhiteboardCameraRequest): boolean {
    this.pending = request;
    this.report?.({ action: "queued", request });
    // A frame may already be scheduled for a request that was dropped since; it applies what is pending then.
    if (this.frame !== null) return true;
    this.frame = this.scheduleFrame(() => {
      this.frame = null;
      const next = this.pending;
      this.pending = null;
      const followUp = this.followUp;
      this.followUp = null;
      // Checked again when applied: the learner may have taken the camera since it was asked for (a request the learner
      // made after that ended the hold when it was made, so a hold now is a newer move of theirs).
      if (next && next.source !== "worksheet" && this.activeCourseId !== null && next.courseId !== this.activeCourseId) {
        // Another course became active after it was asked for (a replay of "back to the lesson" among them).
        this.report?.({ action: "ignored", request: next, reason: "inactive-course" });
      } else if (next && next.source !== "worksheet" && next.source !== "explore" && this.held()) {
        this.holdBack(next);
        this.report?.({ action: "ignored", request: next, reason: "learner-hold" });
      } else if (next && !this.appliedKeys.has(next.key)) {
        this.appliedKeys.add(next.key);
        if (next.source === "worksheet" && this.held()) this.learnerHold?.release();
        this.apply(next);
        if (next.source === "card-task") this.cardHeldCourseId = next.courseId;
        this.report?.({ action: "applied", request: next });
      }
      // Asked again, so it passes the same checks (still the active course, not applied yet) on the next frame. While
      // held it is held back: asked again, a card frame would read as a new request of the learner's and end the hold.
      if (followUp && this.held()) this.holdBack(followUp);
      else if (followUp) this.request(followUp);
    });
    return true;
  }

  /** Whether the camera holds this course's card up close (its overview need not be measured). */
  holdsCardFrame(courseId: string): boolean {
    return this.cardHeldCourseId === courseId;
  }

  /** The learner is done with the card held up close: the course overview may frame the course again. */
  releaseCardFrame(): void {
    this.cardHeldCourseId = null;
    // A card frame still waiting would take the hold again with nothing left to release it.
    if (this.pending?.source === "card-task") this.pending = null;
    if (this.followUp?.source === "card-task") this.followUp = null;
    if (this.heldBack?.source === "card-task") this.heldBack = null;
  }

  destroy(): void {
    if (this.frame !== null) this.cancelFrame(this.frame);
    this.frame = null;
    this.pending = null;
    this.followUp = null;
    this.heldBack = null;
  }
}

/** The board's learner hold (OLL `setLearnerHold`, North Star M1b), as the controller sees it. */
export interface LearnerHoldPort {
  isHeld(): boolean;
  /** Ends the hold for a move the learner asked for; the controller then applies it. */
  release(): void;
}
