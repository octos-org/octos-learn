import { describe, expect, it } from "vitest";
import type { CanonicalEvent, SemanticBoardState } from "octos-lesson-language";
import { BrowserLessonSession, parseCanonicalJsonl, type PlaybackStore } from "octos-lesson-language/web-runtime";
import geometryLessonSource from "./fixtures/geometry-auxiliary-line-v2.canonical.jsonl?raw";
import { lessonOwnerOf } from "./lesson-zones";
import { stageSpotlight } from "./stage-spotlight";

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
    narrating: Boolean(lesson.projection.current_narration?.text.trim()),
  });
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

  it("suspends dimming while a Beat speaks with the camera on a shown card the spotlight does not hold", () => {
    const lesson = session(geometryEvents);
    let suspended = 0;
    let keptBeforeSpeech = 0;
    const suspendedBeats = new Set<string>();
    let guard = 0;
    while (lesson.projection.status !== "completed" && lesson.projection.cursor < lesson.operations.length && guard++ < 5000) {
      lesson.step();
      const result = spotlightOf(lesson, { deliverySettled: false });
      const narrating = Boolean(lesson.projection.current_narration?.text.trim());
      if (!narrating) {
        // Outside speech (a Beat's opening actions, the pause between Steps) the spotlight is never suspended.
        expect(result).toEqual(lesson.spotlightTargets);
        if (lesson.projection.current_beat_id && lesson.spotlightTargets.length) keptBeforeSpeech += 1;
        continue;
      }
      if (result.length === 0 && lesson.spotlightTargets.length) {
        suspended += 1;
        suspendedBeats.add(lesson.projection.current_beat_id!);
        // Suspended only while the camera is on a card already on the board and none of it is spotlit.
        const shown = Object.keys(lesson.projection.board!.nodes);
        expect(lesson.compositionTargets.some((id) => shown.includes(id))).toBe(true);
        expect(lesson.compositionTargets.some((id) => lesson.spotlightTargets.includes(id))).toBe(false);
      } else {
        expect(result).toEqual(lesson.spotlightTargets);
      }
    }
    // This lesson's "conclude SSS" Beat speaks over the SSS table while the spotlight is still on the diagram.
    expect([...suspendedBeats].some((id) => id.endsWith(":beat:conclude-sss"))).toBe(true);
    expect(suspended).toBeGreaterThan(0);
    expect(keptBeforeSpeech).toBeGreaterThan(0);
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
      composition: [], board, cursor: 10, deliverySettled: false, waiting: false, completed: false, narrating: true, ownerOf,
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
