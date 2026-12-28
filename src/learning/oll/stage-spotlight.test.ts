import { describe, expect, it } from "vitest";
import type { CanonicalEvent, SemanticBoardState } from "octos-lesson-language";
import type { PlaybackOperation } from "octos-lesson-language/player";
import { BrowserLessonSession, InfiniteBoardView, parseCanonicalJsonl, spotlightTargets, type PlaybackStore } from "octos-lesson-language/web-runtime";
import geometryLessonSource from "./fixtures/geometry-auxiliary-line-v2.canonical.jsonl?raw";
import { lessonOwnerOf } from "./lesson-zones";
import { beatSpeechActionsPlayed, framedStageVisuals, stageSpotlight, withFramedStageWidgets } from "./stage-spotlight";

const memoryStore = {
  load: () => undefined,
  save: () => undefined,
  remove: () => undefined,
  loadStudentOperations: () => undefined,
  saveStudentOperations: () => undefined,
  removeStudentOperations: () => undefined,
  loadStudentTaskProgress: () => undefined,
  saveStudentTaskProgress: () => undefined,
  removeStudentTaskProgress: () => undefined,
} as unknown as PlaybackStore;

const geometryEvents = parseCanonicalJsonl(geometryLessonSource);
const session = (events: CanonicalEvent[], incremental = false) =>
  new BrowserLessonSession(events, memoryStore, `stage-spotlight-${Math.random()}`, { incremental, reducedMotion: true });

/** The stage spotlight for a session as Learn's board would compute it, with the host's delivery state. */
const spotlightOf = (
  lesson: BrowserLessonSession,
  host: { deliverySettled: boolean; topics?: Array<{ id: string; stepIds?: string[] }> },
) => {
  const outline = (host.topics ?? [{ id: "lesson" }]).map((topic) => ({
    id: topic.id,
    steps: lesson.outline.filter((step) => !topic.stepIds || topic.stepIds.includes(step.id)),
  }));
  const stepId = lesson.projection.current_step_id ?? lesson.currentOperation?.step_id ?? lesson.outline.at(-1)?.id;
  const teachingTopicId = outline.find((topic) => topic.steps.some((step) => step.id === stepId))?.id;
  return stageSpotlight({
    spotlight: lesson.spotlightTargets,
    composition: lesson.compositionTargets,
    board: lesson.projection.board,
    cursor: lesson.projection.cursor,
    outline,
    ...(teachingTopicId ? { teachingTopicId } : {}),
    deliverySettled: host.deliverySettled,
    waiting: lesson.projection.status === "waiting",
    completed: lesson.projection.status === "completed",
    speechActionsPlayed: beatSpeechActionsPlayed(lesson.operations, lesson.projection.cursor, lesson.projection.current_beat_id),
  });
};
const disjointFromCamera = (lesson: BrowserLessonSession) => {
  const shown = Object.keys(lesson.projection.board?.nodes ?? {});
  return lesson.compositionTargets.some((id) => shown.includes(id))
    && !lesson.compositionTargets.some((id) => lesson.spotlightTargets.includes(id));
};

describe("the stage spotlight in Learn's classroom", () => {
  it("holds through a streamed Step's commit until the next Step arrives, and clears once the lesson is delivered", () => {
    const open = geometryEvents.filter((event) => event.event === "lesson.open");
    const steps = geometryEvents.filter((event) => event.event === "lesson.step");
    expect(steps.length).toBeGreaterThan(1);
    const live = session([...open, steps[0]!], true);
    const stepOneEnd = live.outline[0]!.end_cursor;
    while (live.projection.cursor < stepOneEnd) live.step();
    // The precondition: Step 1 has committed, it is the last Step that has arrived, and delivery has not settled.
    expect(live.outline).toHaveLength(1);
    expect(live.projection.cursor).toBe(stepOneEnd);
    expect(live.spotlightTargets.length).toBeGreaterThan(0);
    // The last arrived Step is not the lesson's last: the board keeps the last Beat's spotlight, never flashes undimmed.
    expect(spotlightOf(live, { deliverySettled: false })).toEqual(live.spotlightTargets);
    live.appendEvents([steps[1]!]);
    expect(live.outline).toHaveLength(2);
    expect(live.projection.cursor).toBe(stepOneEnd);
    expect(spotlightOf(live, { deliverySettled: false })).toEqual(live.spotlightTargets);
    // Had delivery settled there, Step 1 would be the lesson's last: finished, nothing dimmed.
    const settled = session([...open, steps[0]!], true);
    while (settled.projection.cursor < stepOneEnd) settled.step();
    expect(spotlightOf(settled, { deliverySettled: true })).toEqual([]);
  });

  it("clears at a lesson's end when a later lesson is in the outline, even while delivery is unsettled", () => {
    const lesson = session(geometryEvents);
    const [first, ...rest] = lesson.outline;
    while (lesson.projection.cursor < first!.end_cursor) lesson.step();
    const topics = [{ id: "one", stepIds: [first!.id] }, { id: "two", stepIds: rest.map((step) => step.id) }];
    expect(lesson.spotlightTargets.length).toBeGreaterThan(0);
    expect(spotlightOf(lesson, { deliverySettled: false, topics })).toEqual([]);
    // The same point inside one lesson (a Step boundary) keeps the spotlight.
    expect(spotlightOf(lesson, { deliverySettled: false })).toEqual(lesson.spotlightTargets);
  });

  it("suspends dimming only once a Beat's speech actions have played, with the camera on a shown card not spotlit", () => {
    const lesson = session(geometryEvents);
    let keptBeforeSpeech = 0;
    let guard = 0;
    while (lesson.projection.status !== "completed" && lesson.projection.cursor < lesson.operations.length && guard++ < 5000) {
      lesson.step();
      const result = spotlightOf(lesson, { deliverySettled: false });
      const spoken = beatSpeechActionsPlayed(lesson.operations, lesson.projection.cursor, lesson.projection.current_beat_id);
      if (!spoken) {
        // Before a Beat's speech actions have all played, and between Beats, the spotlight is never suspended.
        expect(result).toEqual(lesson.spotlightTargets);
        if (lesson.projection.current_beat_id && lesson.spotlightTargets.length) keptBeforeSpeech += 1;
      } else if (lesson.spotlightTargets.length && disjointFromCamera(lesson)) {
        expect(result).toEqual([]);
      } else {
        expect(result).toEqual(lesson.spotlightTargets);
      }
    }
    expect(keptBeforeSpeech).toBeGreaterThan(0);
  });

  it("switches the spotlight directly when a focus lands early in the speech, never undimming the board", () => {
    // "Conclude SSS" focusing the SSS table early in its speech: until that focus the camera is on the table and the
    // spotlight on the diagram. The board keeps that spotlight until the focus lands.
    const events = structuredClone(geometryEvents);
    const beat = events.flatMap((event) => event.event === "lesson.step" ? event.step!.beats : [])
      .find((candidate) => candidate.id.endsWith(":beat:conclude-sss"))!;
    const focus = structuredClone(beat.stage.after_speech[0]!);
    focus.action_id = `${focus.action_id}:early`;
    if (focus.op !== "board.focus" || !focus.focus) throw new Error("Expected a board focus in the SSS fixture");
    focus.focus.targets = ["lesson-geometry-v2-001:node:sss-table"];
    // After the speech's first action (which spotlights the diagram), before the rest.
    beat.stage.during_speech = [beat.stage.during_speech[0]!, focus, ...beat.stage.during_speech.slice(1)];
    const lesson = session(events);
    let disjointInSpeech = 0;
    let guard = 0;
    while (lesson.projection.status !== "completed" && lesson.projection.cursor < lesson.operations.length && guard++ < 5000) {
      lesson.step();
      if (lesson.projection.current_beat_id !== beat.id || !lesson.projection.current_narration) continue;
      if (lesson.projection.current_phase !== "during_speech" && lesson.currentOperation?.type !== "narration.begin") continue;
      if (lesson.spotlightTargets.length && disjointFromCamera(lesson)) disjointInSpeech += 1;
      expect(spotlightOf(lesson, { deliverySettled: false })).toEqual(lesson.spotlightTargets);
    }
    expect(disjointInSpeech).toBeGreaterThan(0);
  });

  it("suspends dimming through the rest of the speech and after it, until the focus that follows lands", () => {
    // The same lesson with "conclude SSS" writing and focusing only after its speech: through the rest of the speech and
    // until its focus, the camera's card (the SSS table) is not spotlit. Nothing dims in that time.
    const events = structuredClone(geometryEvents);
    const beat = events.flatMap((event) => event.event === "lesson.step" ? event.step!.beats : [])
      .find((candidate) => candidate.id.endsWith(":beat:conclude-sss"))!;
    // Its speech only emphasises the diagram's auxiliary line; it writes the result and focuses after the speech.
    beat.stage.after_speech = [...beat.stage.during_speech.slice(1), ...beat.stage.after_speech];
    beat.stage.during_speech = beat.stage.during_speech.slice(0, 1);
    const lesson = session(events);
    let restOfSpeech = 0;
    let afterSpeech = 0;
    let guard = 0;
    while (lesson.projection.status !== "completed" && lesson.projection.cursor < lesson.operations.length && guard++ < 5000) {
      lesson.step();
      if (lesson.projection.current_beat_id !== beat.id) continue;
      if (!beatSpeechActionsPlayed(lesson.operations, lesson.projection.cursor, beat.id) || !disjointFromCamera(lesson)) continue;
      // The rest of the speech (its actions played, the voice still on) and the moment after it, before the focus.
      if (lesson.projection.current_narration) restOfSpeech += 1;
      else afterSpeech += 1;
      expect(spotlightOf(lesson, { deliverySettled: false })).toEqual([]);
    }
    expect(restOfSpeech).toBeGreaterThan(0);
    expect(afterSpeech).toBeGreaterThan(0);
  });

  it("never lights another lesson's cards: a new lesson opening with speech only dims nothing", () => {
    const node = (id: string) => ({ id, kind: "text", content: id });
    const board = { nodes: { a1: node("a1"), a2: node("a2"), b1: node("b1") } } as unknown as SemanticBoardState;
    const lessons = [
      { id: "one", regionId: "__legacy__", nodeIds: ["a1", "a2"] },
      { id: "two", regionId: "__legacy__", nodeIds: ["b1"] },
    ];
    const ownerOf = lessonOwnerOf({ nodes: board.nodes, lessons });
    const base = {
      composition: [], board, cursor: 10, deliverySettled: false, waiting: false, completed: false, speechActionsPlayed: true, ownerOf,
      outline: [{ id: "one", steps: [{ end_cursor: 5 }] }, { id: "two", steps: [{ end_cursor: 20 }] }],
    };
    // Lesson two speaks before writing; OLL's spotlight has walked back to lesson one's last Beat.
    expect(stageSpotlight({ ...base, spotlight: ["a1", "a2"], teachingTopicId: "two" })).toEqual([]);
    expect(stageSpotlight({ ...base, spotlight: ["a2", "b1"], teachingTopicId: "two" })).toEqual(["b1"]);
    expect(stageSpotlight({ ...base, spotlight: ["a1"], teachingTopicId: "one", cursor: 3 })).toEqual(["a1"]);
    // Where ownership cannot be told (several lessons without a region and none listing the card), nothing is lit,
    // so such a board never dims.
    const unlisted = lessonOwnerOf({ nodes: board.nodes, lessons: lessons.map(({ id, regionId }) => ({ id, regionId })) });
    expect(stageSpotlight({ ...base, ownerOf: unlisted, spotlight: ["b1"], teachingTopicId: "two" })).toEqual([]);
  });
});

it("lights only the current row's framed widgets during later derivations", () => {
  const board = { nodes: { a: { kind: "sandbox_widget" }, b: { kind: "sandbox_widget" },
    other: { kind: "sandbox_widget" }, plot: { kind: "plot" } } } as unknown as SemanticBoardState;
  const owner = (id: string) => id === "other" ? "previous" : "lesson";
  expect(withFramedStageWidgets(["proof"], ["a", "plot", "other"], board, owner, "lesson")).toEqual(["proof", "a"]);
  expect(withFramedStageWidgets(["proof"], ["b"], board)).toEqual(["proof", "b"]);
  expect(withFramedStageWidgets(["proof", "a"], ["a", "b"], board)).toEqual(["proof", "a", "b"]);
  expect(withFramedStageWidgets([], ["b"], board)).toEqual([]);
});

it("keeps the sine widget lit through math.mark and the after_speech note when only the formula overflows", () => {
  // g10-sine-transform, beat 6. Both targets belong to the widget's row.
  const board = { nodes: { sine: { kind: "sandbox_widget" }, formula: { kind: "math" }, note: { kind: "note" } },
    groups: {}, connections: {} } as unknown as SemanticBoardState;
  const camera = { panX: 13.6, panY: 160.55, scale: 0.9 };
  const view = Object.assign(Object.create(InfiniteBoardView.prototype), {
    ...camera, board, regionLayouts: {}, readViewport: () => ({ width: 1280, height: 800 }),
    viewportInsets: { left: 28, right: 28, top: 92, bottom: 120 },
    layout: {
      nodes: {
        sine: { x: 20, y: 20, width: 520, height: 430 },
        formula: { x: 1021, y: 241, width: 377, height: 72 },
        note: { x: 568, y: 325, width: 270, height: 156 },
      },
      teachingStages: { stageOfNode: { sine: "a", formula: "a", note: "a" }, stageVisuals: { a: ["sine"] } },
    },
  });
  const operations = [
    { phase: "during_speech", action: { op: "board.create", node: { id: "formula", kind: "math" } } },
    { phase: "during_speech", action: { op: "math.mark", mark: { target: { node_id: "formula" }, style: "underline" } } },
    { phase: "after_speech", action: { op: "board.create", node: { id: "note", kind: "note" } } },
  ] as PlaybackOperation[];
  const beat = { id: "six", title: "", event_index: 0, start_cursor: 0, end_cursor: 3, focus_targets: [] };
  const outline = [{ ...beat, id: "step", beats: [beat] }];
  for (const cursor of [2, 3]) {
    const lit = spotlightTargets({ board, operations, outline, cursor });
    expect(lit).toEqual(cursor === 2 ? ["formula"] : ["formula", "note"]);
    view.lastAttentionTargets = lit;
    expect(view.getFramedStageVisuals()).toEqual([]);
    const framed = framedStageVisuals(view, camera, lit);
    expect(withFramedStageWidgets(lit, framed, board)).toEqual([...lit, "sine"]);
    expect(framedStageVisuals(view, { ...camera, panX: -100 }, lit)).toEqual([]);
  }
});
