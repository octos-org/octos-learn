export interface HostTeachingFocusInput {
  teachingFocusAllowed: boolean;
  attentionTargets: string[];
  attentionChanged: boolean;
  compositionTargets: string[];
  compositionChanged: boolean;
  compositionOperationChanged: boolean;
  atPlaybackBoundary: boolean;
  boardFocus: string[];
  focusChanged: boolean;
  variableAnimationActive: boolean;
  /** A variable animation was running on the previous render and has now finished. */
  variableAnimationEnded?: boolean;
}

export interface HostTeachingFocusDecision {
  source: "attention" | "composition" | "boundary";
  targets: string[];
}

/**
 * Decides whether the Learn host needs to supplement OLL's camera decision.
 * During a variable animation OLL can derive every visual driven by that
 * variable; Beat composition usually names only the current narrative target
 * and must not narrow the complete animated scene. When the animation ends,
 * the camera returns to the current Beat's own targets.
 */
export function planHostTeachingFocus(
  input: HostTeachingFocusInput,
): HostTeachingFocusDecision | null {
  if (!input.teachingFocusAllowed) return null;
  if (input.attentionTargets.length > 0 && input.attentionChanged) {
    return { source: "attention", targets: input.attentionTargets };
  }
  if (input.variableAnimationActive) return null;
  if (input.variableAnimationEnded && input.compositionTargets.length > 0) {
    return { source: "composition", targets: input.compositionTargets };
  }
  if (
    input.compositionTargets.length > 0
    && (input.compositionChanged || input.compositionOperationChanged)
  ) {
    return { source: "composition", targets: input.compositionTargets };
  }
  if (input.atPlaybackBoundary && input.focusChanged) {
    return { source: "boundary", targets: input.boardFocus };
  }
  return null;
}

/** Whether any Beat composition target already exists on the board. */
export function compositionTargetsRendered(
  board: { nodes?: Record<string, unknown>; groups?: Record<string, unknown>; connections?: Record<string, unknown> } | null | undefined,
  targets: readonly string[],
): boolean {
  return targets.some((id) => Boolean(board?.nodes?.[id] ?? board?.groups?.[id] ?? board?.connections?.[id]));
}

export interface CourseOverviewInput {
  /** The lesson has ended (its last course is complete). */
  completed: boolean;
  /** This course was seen playing since the board was mounted. */
  observedInProgress: boolean;
  /** The overview has already framed this course since the board was mounted. */
  framedByOverview: boolean;
  /** A restored board's last course has already been framed once. */
  restored: boolean;
  /** A new question is being prepared. */
  pendingCourse: boolean;
}

/**
 * Which frame the course overview asks for, or none. A finished course is framed again whenever its cards change
 * size (a component's table opening inside its card): once the overview has framed the course, that is a course-end
 * frame, never a restore. A restore is only for a lesson opened already finished, and the camera controller ignores a
 * restore of a settled course, so asking for one here would drop the first change of size after the course ends.
 */
export function courseOverviewSource(input: CourseOverviewInput): "course-end" | "course-restore" | null {
  const restoring = input.completed
    && !input.observedInProgress
    && !input.framedByOverview
    && !input.restored
    && !input.pendingCourse;
  if (restoring) return "course-restore";
  return input.observedInProgress || input.framedByOverview ? "course-end" : null;
}
