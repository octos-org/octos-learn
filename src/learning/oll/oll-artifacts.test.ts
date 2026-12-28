import { describe, expect, it, vi } from "vitest";
import { HeadlessLessonPlayer } from "octos-lesson-language/player";
import { createLessonProjection } from "./lesson-projection";
import { reduceCanonicalEvents } from "octos-lesson-language";
import {
  BrowserLessonSession,
  parseCanonicalJsonl,
  type PlaybackStore,
} from "octos-lesson-language/web-runtime";
import type { Thread } from "@/store/thread-store";
import {
  buildOllLessonTopics,
  collectPersistedOllLessonArtifacts,
  collectOllLessonArtifacts,
  composeOllClassroomEvents,
  courseReplayStartStep,
  isOllLessonArtifact,
  loadOllLessonArtifact,
  mergeOllLessonArtifacts,
  ollArtifactIdentity,
  removeRedundantStandaloneMath,
} from "./oll-artifacts";
import { materializeOllLessonWithReport } from "./oll-materialization";
import { buildCurrentLessonContext } from "../current-lesson-context";
import { buildInteractionClusters } from "./interaction-clusters";
import mathTwoPointsSource from "./fixtures/math-two-points.canonical.jsonl?raw";

function threadWithLesson(path: string): Thread {
  return {
    id: "client-turn-1",
    turnId: "server-turn-1",
    userMsg: {
      id: "user-1",
      role: "user",
      text: "讲解这道题",
      files: [],
      toolCalls: [],
      status: "complete",
      timestamp: 1,
    },
    responses: [{
      id: "assistant-1",
      role: "assistant",
      text: "我们开始。",
      files: [{ filename: "turn.octos-lesson.json", path }],
      toolCalls: [],
      status: "complete",
      timestamp: 2,
    }],
    pendingAssistant: null,
  };
}

const authoringLesson = {
  dsl: "octos.lesson",
  version: "0.1",
  profile: "authoring",
  lesson: {
    mode: "explain",
    language: "zh-CN",
    title: "测试课程",
    goals: ["解释一个概念"],
  },
  steps: [{
    key: "explain",
    purpose: "写出结论",
    beats: [{
      key: "write",
      say: "先写出核心结论。",
      actions: [{
        do: "write",
        as: "answer",
        kind: "note",
        role: "conclusion",
        content: { text: "核心结论" },
        place: { relation: "new_region", region_role: "lesson_origin" },
      }],
    }],
  }],
  close: { summary: "完成讲解", focus: ["answer"] },
};

const threeStepAuthoringLesson = {
  ...authoringLesson,
  steps: ["first", "second", "third"].map((key) => ({
    key,
    purpose: `讲解 ${key}`,
    beats: [{
      key: `write-${key}`,
      say: `讲解 ${key}。`,
      actions: [{
        do: "write",
        as: `answer-${key}`,
        kind: "note",
        role: "conclusion",
        content: { text: `结论 ${key}` },
        place: { relation: "new_region", region_role: "lesson_origin" },
      }],
    }],
  })),
  close: { summary: "完成三步讲解", focus: ["answer-third"] },
};

it("projects only requested revisions and matches replay after appends, edits and recovery", () => {
  const project = createLessonProjection();
  const append = vi.spyOn(HeadlessLessonPlayer.prototype, "appendEvents");
  const consume = vi.spyOn(HeadlessLessonPlayer.prototype, "projectRemaining");
  const lesson = (id: number, text = "answer") => {
    const source = structuredClone(authoringLesson);
    source.steps[0]!.beats[0]!.actions[0]!.content.text = text;
    return materializeOllLessonWithReport(source as never, {
      lessonId: "lesson-" + id, boardId: "board", baseRevision: 0, regionIntent: "new_topic",
    }).events;
  };
  const lessons = [1, 2, 3, 4].map(id => lesson(id));
  try {
    expect(project(null)).toBeNull();
    expect(consume).not.toHaveBeenCalled();
    for (let count = 1; count <= 4; count++) {
      const events = composeOllClassroomEvents(lessons.slice(0, count), "board");
      const reference = new HeadlessLessonPlayer(events, { allowIncomplete: true });
      reference.playAll();
      const expected = reference.snapshot.board;
      const board = project(events);
      expect(board).toEqual(expected);
      reference.seek(1);
      reference.resume();
      reference.playAll();
      expect(reference.snapshot.board).toEqual(board);
      expect(project(null)).toBeNull();
      expect(project(structuredClone(events))).toBe(board);
      expect(consume).toHaveBeenCalledTimes(count);
    }
    expect(append.mock.calls.map(([events]) => events.length)).toEqual([1, 1, 1]);
    lessons[0] = lesson(1, "edited");
    const edited = composeOllClassroomEvents(lessons, "board");
    const reference = new HeadlessLessonPlayer(edited, { allowIncomplete: true });
    reference.playAll();
    expect(project(edited)).toEqual(reference.snapshot.board);
    expect(append).toHaveBeenCalledTimes(3);
    const truncated = edited.slice(0, 2);
    expect(project(truncated)).toEqual(createLessonProjection()(truncated));
    consume.mockImplementationOnce(() => { throw new Error("interrupted"); });
    expect(project(edited)).toBeNull();
    expect(project(edited)).toEqual(reference.snapshot.board);
  } finally {
    append.mockRestore();
    consume.mockRestore();
  }
});

describe("OLL lesson artifacts", () => {
  it("deterministically removes an unreferenced formula duplicated by a plot", () => {
    const lesson = {
      ...structuredClone(authoringLesson),
      steps: [{
        key: "graph",
        purpose: "讲解余弦函数",
        beats: [{
          key: "show",
          say: "观察图像。",
          actions: [{
            do: "write",
            as: "cosine-plot",
            kind: "plot",
            role: "diagram",
            content: {
              axes: {
                x: { min: 0, max: 6.28 },
                y: { min: -1, max: 1 },
              },
              curves: [{
                as: "curve",
                expression: "cos(x)",
                label: "y = cos(x)",
              }],
            },
            place: { relation: "new_region" },
          }, {
            do: "write",
            as: "duplicate-formula",
            kind: "math",
            role: "concept",
            content: { latex: "y = \\cos(x)" },
            place: { relation: "left_of", anchor: "cosine-plot" },
          }, {
            do: "write",
            as: "range-formula",
            kind: "math",
            role: "conclusion",
            content: { latex: "-1 \\le y \\le 1" },
            place: { relation: "below", anchor: "cosine-plot" },
          }],
        }],
      }],
      close: { summary: "完成讲解", focus: ["cosine-plot"] },
    } as unknown as typeof authoringLesson;

    const cleaned = removeRedundantStandaloneMath(lesson);
    const aliases = cleaned.steps[0]!.beats[0]!.actions.flatMap((action) =>
      action.do === "write" ? [action.as] : []);
    expect(aliases).toEqual(["cosine-plot", "range-formula"]);
  });

  it("preserves a duplicated formula when another action references it", () => {
    const lesson = {
      ...structuredClone(authoringLesson),
      steps: [{
        key: "graph",
        purpose: "讲解余弦函数",
        beats: [{
          key: "show",
          say: "观察图像。",
          actions: [{
            do: "write",
            as: "cosine-plot",
            kind: "plot",
            role: "diagram",
            content: {
              curves: [{ expression: "cos(x)", label: "y=cos(x)" }],
            },
            place: { relation: "new_region" },
          }, {
            do: "write",
            as: "formula",
            kind: "math",
            role: "concept",
            content: { latex: "y=\\cos(x)" },
            place: { relation: "below", anchor: "cosine-plot" },
          }, {
            do: "focus",
            when: "after_speech",
            targets: ["formula"],
            intent: "emphasize_formula",
          }],
        }],
      }],
      close: { summary: "完成讲解", focus: ["formula"] },
    } as unknown as typeof authoringLesson;

    const cleaned = removeRedundantStandaloneMath(lesson);
    expect(cleaned.steps[0]!.beats[0]!.actions.some((action) =>
      action.do === "write" && action.as === "formula")).toBe(true);
  });

  it("never leaves a beat with an empty action array after deterministic dedupe", () => {
    const lesson = {
      ...structuredClone(authoringLesson),
      steps: [{
        key: "sine",
        purpose: "讲解正弦函数",
        beats: [{
          key: "show-plot",
          say: "先看图像。",
          actions: [{
            do: "write",
            as: "sine-plot",
            kind: "plot",
            role: "diagram",
            content: {
              curves: [{ expression: "sin(x)", label: "y=sin(x)" }],
            },
            place: { relation: "new_region" },
          }],
        }, {
          key: "name-formula",
          say: "这个图像对应正弦函数。",
          actions: [{
            do: "write",
            as: "sine-formula",
            kind: "math",
            role: "concept",
            content: { latex: "y=\\sin(x)" },
            place: { relation: "below", anchor: "sine-plot" },
          }],
        }],
      }],
      close: { summary: "完成讲解", focus: ["sine-plot"] },
    } as unknown as typeof authoringLesson;

    const cleaned = removeRedundantStandaloneMath(lesson);

    expect(cleaned.steps[0]!.beats[1]!.actions).toHaveLength(1);
    expect(cleaned.steps[0]!.beats[1]!.actions[0]).toMatchObject({
      do: "write",
      as: "sine-formula",
    });
  });

  it("retains machine-readable task targets in lesson topics", () => {
    const events = [{
      dsl: "octos.lesson",
      version: "0.1",
      profile: "canonical",
      event: "lesson.open",
      lesson_id: "course",
      sequence: 0,
      board: {
        board_id: "board",
        base_revision: 0,
        region_intent: "new_topic",
        region_id: "course-region",
      },
      lesson: {
        mode: "explain",
        language: "zh-CN",
        title: "交互课程",
        goals: [],
        variables: [{
          as: "theta",
          initial: 0,
          min: 0,
          max: 6.28,
          control: { kind: "slider" },
        }],
        tasks: [{
          as: "rotate",
          prompt: "旋转图形",
          availability: { kind: "after_lesson" },
          allowed_operations: [{
            kind: "variable_change",
            variable: "theta",
            controls: ["slider"],
          }],
          completion: {
            kind: "expression_target",
            expression: "theta",
            value: 1,
            tolerance: 0.1,
          },
          hints: [],
        }, {
          // A card task (decision 0023) belongs to the card it taps.
          as: "trade",
          prompt: "Make tens until you can't.",
          availability: { kind: "after_lesson" },
          allowed_operations: [{ kind: "card_tap", node: "course:node:mat" }, { kind: "card_submit" }],
          completion: { kind: "card_fact", node: "course:node:mat", fact: "no_trade_left" },
          hints: [],
        }, {
          // A practice target on a component card (OLL decision 0032 amendment 3) belongs to its card.
          as: "bananas",
          prompt: "Make the bananas' bar 6.",
          availability: { kind: "after_lesson" },
          allowed_operations: [{ kind: "parameter_change", node: "course:node:chart", parameter: "rows.r2.value" }],
          completion: { kind: "component_target", node: "course:node:chart", parameter: "rows.r2.value", value: 6 },
          hints: [],
        }],
      },
    }, {
      dsl: "octos.lesson",
      version: "0.1",
      profile: "canonical",
      event: "lesson.step",
      lesson_id: "course",
      sequence: 1,
      step: {
        id: "step",
        purpose: "展示图形",
        beats: [{
          id: "beat",
          stage: {
            before_speech: [],
            during_speech: [{
              action_id: "create",
              op: "board.create",
              node: { id: "plot", kind: "plot", content: {} },
            }],
            after_speech: [],
          },
        }],
      },
    }] as Parameters<typeof buildOllLessonTopics>[0][number];

    expect(buildOllLessonTopics([events])[0]?.taskTargets).toEqual({
      rotate: { variableAliases: ["theta"], nodeIds: [] },
      trade: { variableAliases: [], nodeIds: ["course:node:mat"] },
      bananas: { variableAliases: [], nodeIds: ["course:node:chart"] },
    });
  });

  it("rebuilds artifact references from durable session files", () => {
    expect(
      collectPersistedOllLessonArtifacts([
        {
          filename: "turn-2.octos-lesson.json",
          path: "skill-output/study/oll/turn-2.octos-lesson.json",
          size_bytes: 200,
          modified_at: "2026-07-28T12:02:00.000Z",
        },
        {
          filename: "notes.txt",
          path: "notes.txt",
          size_bytes: 10,
          modified_at: "2026-07-28T12:00:00.000Z",
        },
        {
          filename: "turn-1.octos-lesson.json",
          path: "study/oll/turn-1.octos-lesson.json",
          size_bytes: 100,
          modified_at: "2026-07-28T12:01:00.000Z",
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        path: "study/oll/turn-1.octos-lesson.json",
        turnId: "turn-1",
      }),
      expect.objectContaining({
        path: "skill-output/study/oll/turn-2.octos-lesson.json",
        turnId: "turn-2",
      }),
    ]);
  });

  it("keeps only the newest playable prefix for each turn and lets the final artifact supersede it", () => {
    const file = (filename: string, modified_at: string) => ({
      filename,
      path: `study/oll/${filename}`,
      size_bytes: 100,
      modified_at,
    });

    const partials = collectPersistedOllLessonArtifacts([
      file("turn-1.part-000.octos-lesson.json", "2026-08-14T10:00:00.000Z"),
      file("turn-1.part-001.octos-lesson.json", "2026-08-14T10:00:01.000Z"),
      file("turn-2.part-000.octos-lesson.json", "2026-08-14T10:00:02.000Z"),
    ]);
    expect(partials).toEqual([
      expect.objectContaining({
        filename: "turn-1.part-001.octos-lesson.json",
        turnId: "turn-1",
      }),
      expect.objectContaining({
        filename: "turn-2.part-000.octos-lesson.json",
        turnId: "turn-2",
      }),
    ]);
    expect(ollArtifactIdentity(partials[0]!)).toBe(
      encodeURIComponent("turn-1.octos-lesson.json"),
    );

    const [finalArtifact] = collectPersistedOllLessonArtifacts([
      file("turn-1.part-001.octos-lesson.json", "2026-08-14T10:00:01.000Z"),
      file("turn-1.octos-lesson.json", "2026-08-14T10:00:03.000Z"),
    ]);
    expect(finalArtifact).toEqual(expect.objectContaining({
      filename: "turn-1.octos-lesson.json",
      turnId: "turn-1",
    }));
  });

  it("replaces a persisted prefix with the delivered final artifact without duplicating the turn", () => {
    const partial = {
      id: "partial",
      filename: "turn-1.part-002.octos-lesson.json",
      path: "study/oll/turn-1.part-002.octos-lesson.json",
      threadId: "turn-1",
      turnId: "turn-1",
    };
    const finalArtifact = {
      id: "final",
      filename: "turn-1.octos-lesson.json",
      path: "/workspace/study/oll/turn-1.octos-lesson.json",
      threadId: "client-turn",
      turnId: "server-turn",
    };

    expect(mergeOllLessonArtifacts([partial], [finalArtifact])).toEqual([
      finalArtifact,
    ]);
  });

  it("recognizes and collects delivered OLL authoring files", () => {
    expect(isOllLessonArtifact({ filename: "turn.OCTOS-LESSON.JSON" })).toBe(true);
    expect(isOllLessonArtifact({ filename: "turn.octos-board.json" })).toBe(false);
    expect(collectOllLessonArtifacts([
      threadWithLesson("study/oll/turn.octos-lesson.json"),
    ])).toEqual([
      expect.objectContaining({
        path: "study/oll/turn.octos-lesson.json",
        turnId: "server-turn-1",
      }),
    ]);
  });

  it("reports failed materialization without allowing diagnostics to replace the error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok:true, json:async()=>({}) }));
    try {
      const [artifact] = collectOllLessonArtifacts([threadWithLesson("study/oll/turn.octos-lesson.json")]);
      const timing = vi.fn(() => { throw new Error("observer failure"); });
      await expect(loadOllLessonArtifact(artifact!, "session-1", undefined, timing))
        .rejects.toThrow("OLL 课程格式无效");
      expect(timing).toHaveBeenCalledWith({elapsedMs:expect.any(Number), status:"failed"});
    } finally { vi.unstubAllGlobals(); }
  });

  it("validates and normalizes an Authoring artifact before playback", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => authoringLesson,
    }));
    const [artifact] = collectOllLessonArtifacts([
      threadWithLesson("study/oll/turn.octos-lesson.json"),
    ]);
    const timing = vi.fn();
    const events = await loadOllLessonArtifact(artifact!, "session-1", undefined, timing);
    expect(timing).toHaveBeenCalledWith({ elapsedMs: expect.any(Number), status: "completed" });
    expect(events.map((event) => event.event)).toEqual([
      "lesson.open",
      "lesson.step",
      "lesson.close",
    ]);
    expect(events[1]?.step?.beats[0]?.narration?.text).toBe("先写出核心结论。");
    const artifactIdentity = ollArtifactIdentity(artifact!);
    expect(events[0]?.board?.region_id).toBe(`topic-${artifactIdentity}`);
    const createdNode = events[1]?.step?.beats
      .flatMap((beat) => Object.values(beat.stage).flat())
      .find((action) => action.op === "board.create")?.node;
    expect(createdNode?.region_id).toBe(`topic-${artifactIdentity}`);
    vi.unstubAllGlobals();
  });

  it("keeps a CoursePack checkpoint when a generated lesson joins its classroom", async () => {
    const pack = parseCanonicalJsonl(mathTwoPointsSource);
    expect(pack.at(-1)?.event).toBe("lesson.close");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => authoringLesson,
    }));
    const [artifact] = collectOllLessonArtifacts([
      threadWithLesson("study/oll/turn.octos-lesson.json"),
    ]);
    const generated = await loadOllLessonArtifact(artifact!, "session-1");
    vi.unstubAllGlobals();
    const options = { keepFirstLessonIdentity: true };
    const packOnly = composeOllClassroomEvents([pack], "session-1", options);
    const withGenerated = composeOllClassroomEvents(
      [pack, generated],
      "session-1",
      options,
    );

    // lesson.open is the Runtime's source; it must survive the first
    // generated lesson, and no lesson.close may block the append.
    expect(withGenerated[0]).toEqual(packOnly[0]);
    expect(packOnly[0]?.lesson_id).toBe(pack[0]?.lesson_id);
    expect(packOnly[0]?.board).toEqual(pack[0]?.board);
    expect(packOnly.map((event) => event.event)).not.toContain("lesson.close");
    expect(withGenerated.slice(0, packOnly.length)).toEqual(packOnly);

    const saved = new Map<string, unknown>();
    const store: PlaybackStore = {
      load: (key) => structuredClone(saved.get(key)) as ReturnType<PlaybackStore["load"]>,
      save: (key, checkpoint) => { saved.set(key, structuredClone(checkpoint)); },
      remove: (key) => { saved.delete(key); },
    };
    const open = (program: typeof packOnly) => new BrowserLessonSession(
      [structuredClone(program[0]!)],
      store,
      "pack-session",
      { incremental: true, deliveredProgram: structuredClone(program) },
    );
    const before = open(packOnly);
    before.appendEvents(structuredClone(packOnly.slice(1)));
    while (before.advance()) { /* play the whole pack */ }
    const packEnd = before.cursor;
    expect(packEnd).toBe(before.operations.length);
    before.pause();

    const after = open(withGenerated);
    expect(after.cursor).toBe(packEnd);
    // The workspace re-submits the whole delivered prefix after a reopen.
    after.appendEvents(structuredClone(withGenerated.slice(1)));
    expect(after.cursor).toBe(packEnd);
    expect(after.operations.length).toBeGreaterThan(packEnd);
  });

  it("composes multiple teaching turns as one open incremental classroom", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => authoringLesson,
    }));
    const [artifact] = collectOllLessonArtifacts([
      threadWithLesson("study/oll/turn.octos-lesson.json"),
    ]);
    const first = await loadOllLessonArtifact(artifact!, "session-1");
    const secondArtifact = {
      ...artifact!,
      filename: "turn-2.octos-lesson.json",
      path: "study/oll/turn-2.octos-lesson.json",
      turnId: "server-turn-2",
    };
    const second = await loadOllLessonArtifact(secondArtifact, "session-1");
    const firstClassroom = composeOllClassroomEvents([first], "session-1");
    const classroom = composeOllClassroomEvents([first, second], "session-1");
    expect(classroom.map((event) => event.event)).toEqual([
      "lesson.open",
      "lesson.step",
      "lesson.step",
    ]);
    expect(classroom.map((event) => event.sequence)).toEqual([0, 1, 2]);
    expect(new Set(classroom.map((event) => event.lesson_id)).size).toBe(1);
    expect(classroom[1]?.step?.id).not.toBe(classroom[2]?.step?.id);
    expect(classroom.slice(0, firstClassroom.length)).toEqual(firstClassroom);
    expect(buildOllLessonTopics([first, second])).toEqual([
      {
        id: first[0]?.board?.region_id,
        title: first[0]?.lesson?.title,
        language: first[0]?.lesson?.language,
        stepIds: [first[1]?.step?.id],
        // B1: the cards the lesson's close names, kept though composing drops the close.
        closeFocus: [...(first.find((event) => event.event === "lesson.close")?.result?.suggested_focus ?? [])],
        nodeSections: Object.fromEntries(first[1]!.step!.beats.flatMap(beat => Object.values(beat.stage).flatMap(actions => actions.flatMap(action => action.node ? [[action.node.id, first[1]!.step!.id]] : [])))),
        nodeIds: first[1]?.step?.beats.flatMap((beat) =>
          Object.values(beat.stage).flatMap((actions) =>
            actions.flatMap((action) => action.node?.id ?? []))) ?? [],
        plannedSteps: Object.fromEntries(first[1]?.step ? [[first[1].step.id, (() => {
          const counts = { visual: 0, math: 0, text: 0 };
          for (const beat of first[1]!.step!.beats) for (const actions of Object.values(beat.stage)) for (const action of actions) {
            if (!action.node) continue;
            const kind = String(action.node.kind ?? "");
            if (["geometry", "scene3d", "plot", "image", "diagram"].includes(kind)) counts.visual += 1;
            else if (kind === "math") counts.math += 1;
            else counts.text += 1;
          }
          return counts;
        })()]] : []),
        variableAliases: [],
        taskAliases: [],
        taskTargets: {},
      },
      {
        id: second[0]?.board?.region_id,
        title: second[0]?.lesson?.title,
        language: second[0]?.lesson?.language,
        stepIds: [second[1]?.step?.id],
        // B1: the cards the lesson's close names, kept though composing drops the close.
        closeFocus: [...(second.find((event) => event.event === "lesson.close")?.result?.suggested_focus ?? [])],
        nodeSections: Object.fromEntries(second[1]!.step!.beats.flatMap(beat => Object.values(beat.stage).flatMap(actions => actions.flatMap(action => action.node ? [[action.node.id, second[1]!.step!.id]] : [])))),
        nodeIds: second[1]?.step?.beats.flatMap((beat) =>
          Object.values(beat.stage).flatMap((actions) =>
            actions.flatMap((action) => action.node?.id ?? []))) ?? [],
        plannedSteps: Object.fromEntries(second[1]?.step ? [[second[1].step.id, (() => {
          const counts = { visual: 0, math: 0, text: 0 };
          for (const beat of second[1]!.step!.beats) for (const actions of Object.values(beat.stage)) for (const action of actions) {
            if (!action.node) continue;
            const kind = String(action.node.kind ?? "");
            if (["geometry", "scene3d", "plot", "image", "diagram"].includes(kind)) counts.visual += 1;
            else if (kind === "math") counts.math += 1;
            else counts.text += 1;
          }
          return counts;
        })()]] : []),
        variableAliases: [],
        taskAliases: [],
        taskTargets: {},
      },
    ]);
    const topics = buildOllLessonTopics([first, second]);
    expect(topics[0]!.closeFocus!.length).toBeGreaterThan(0);
    expect(courseReplayStartStep(
      topics,
      second[1]?.step?.id,
    )).toBe(second[1]?.step?.id);
    expect(courseReplayStartStep(
      topics,
      first[1]?.step?.id,
    )).toBe(first[1]?.step?.id);
    const createdRegions = classroom.slice(1).map((event) =>
      event.step?.beats
        .flatMap((beat) => Object.values(beat.stage).flat())
        .find((action) => action.op === "board.create")?.node?.region_id,
    );
    expect(createdRegions).toEqual([
      `topic-${ollArtifactIdentity(artifact!)}`,
      `topic-${ollArtifactIdentity(secondArtifact)}`,
    ]);
    vi.unstubAllGlobals();
  });

  it("keeps variables from independent teaching turns isolated when composing one whiteboard", async () => {
    const lessonWithVariable = (variable: string, initial: number) => ({
      ...structuredClone(authoringLesson),
      lesson: {
        ...structuredClone(authoringLesson.lesson),
        variables: [{
          as: variable,
          initial,
          min: -10,
          max: 10,
          label: variable,
          control: { kind: "slider", step: 1 },
        }],
        tasks: [{ as: "practice", prompt: "调整变量", availability: { kind: "after_lesson" },
          start: { kind: "practice", variables: [variable] },
          allowed_operations: [{ kind: "variable_change", variable, controls: ["slider"] }],
          completion: { kind: "expression_target", expression: variable, value: initial + 3, tolerance: .1 },
          hints: ["移动滑块"],
        }],
        reflections: [{ as: "think", prompt: `${variable} 为 ${initial} 时会怎样？`, answer: "看图", anchor: "graph", availability: { kind: "after_lesson" } }],
      },
      steps: [{
        ...structuredClone(authoringLesson.steps[0]),
        beats: [{
          ...structuredClone(authoringLesson.steps[0]!.beats[0]),
          start: { kind: "replay", variables: [variable] },
          actions: [
            {
              do: "write",
              as: "graph",
              kind: "plot",
              role: "diagram",
              content: {
                axes: {
                  x: { min: -4, max: 4 },
                  y: { min: -1, max: 10 },
                },
                curves: [{
                  as: "curve",
                  expression: `(x-${variable})^2`,
                  label: "动态抛物线",
                }],
                points: [{ as: "moving", x: initial, y: initial ** 2 }],
                bindings: [
                  { target: "moving.x", expression: variable },
                  { target: "moving.y", expression: `${variable}^2` },
                ],
              },
              place: { relation: "new_region" },
            },
            { do: "animate", variable, value: initial + 1 },
          ],
        }],
      }],
      close: { summary: "完成讲解", focus: ["graph"] },
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => lessonWithVariable("offset", 0),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => lessonWithVariable("offset", 1),
      }));
    const firstArtifact = {
      id: "first",
      filename: "first-turn.octos-lesson.json",
      path: "study/oll/first-turn.octos-lesson.json",
      threadId: "first-turn",
      turnId: "first-turn",
    };
    const secondArtifact = {
      id: "second",
      filename: "second-turn.octos-lesson.json",
      path: "study/oll/second-turn.octos-lesson.json",
      threadId: "second-turn",
      turnId: "second-turn",
    };
    const first = await loadOllLessonArtifact(firstArtifact, "session-1");
    const second = await loadOllLessonArtifact(secondArtifact, "session-1");
    const classroom = composeOllClassroomEvents([first, second], "session-1");
    const variableNames = classroom[0]?.lesson?.variables?.map(({ as }) => as) ?? [];
    const animationVariables = classroom.flatMap((event) =>
      event.step?.beats.flatMap((beat) =>
        Object.values(beat.stage).flatMap((actions) =>
          actions.flatMap((action) => action.animation?.variable ?? []))) ?? []);

    expect(variableNames).toHaveLength(2);
    expect(new Set(variableNames).size).toBe(2);
    expect(variableNames).toContain("offset");
    expect(new Set(animationVariables)).toEqual(new Set(variableNames));
    const starts = classroom.flatMap(event => event.step?.beats.flatMap(beat =>
      Object.values(beat.stage).flatMap(actions => actions.flatMap(action =>
        action.transition ? Object.keys(action.transition.values) : []))) ?? []);
    expect(new Set(starts)).toEqual(new Set(variableNames));
    expect(classroom[0]!.lesson!.tasks!.map(task => task.start?.variables))
      .toEqual(variableNames.map(alias => [alias]));
    // Both lessons' thinking questions reach the board, each by its own card.
    const reflections = classroom[0]!.lesson!.reflections!;
    expect(reflections.map(reflection => reflection.prompt)).toEqual(["offset 为 0 时会怎样？", "offset 为 1 时会怎样？"]);
    expect(new Set(reflections.map(reflection => reflection.as)).size).toBe(2);
    const graphs = classroom.flatMap(event => event.step?.beats.flatMap(beat => Object.values(beat.stage).flatMap(actions =>
      actions.flatMap(action => action.op === "board.create" && action.node?.kind === "plot" ? [action.node.id] : []))) ?? []);
    expect(reflections.map(reflection => reflection.anchor)).toEqual(graphs);
    expect(new Set(graphs).size).toBe(2);
    expect(classroom[0]!.lesson!.tasks!.map(task => Object.keys(task.start?.values ?? {})))
      .toEqual(variableNames.map(alias => [alias]));
    expect(buildOllLessonTopics([first, second]).map((topic) =>
      topic.variableAliases)).toEqual([[variableNames[0]], [variableNames[1]]]);
    const plotContents = classroom.flatMap((event) =>
      event.step?.beats.flatMap((beat) =>
        Object.values(beat.stage).flatMap((actions) =>
          actions.flatMap((action) => action.node?.kind === "plot"
            ? [action.node.content]
            : []))) ?? []);
    const curveExpressions = plotContents.map((content) =>
      (content.curves as Array<{ expression: string }>).map(({ expression }) =>
        expression,
      ));
    expect(curveExpressions[0]).toEqual(["(x-offset)^2"]);
    expect(curveExpressions[1]).toEqual([`(x-${variableNames[1]})^2`]);
    const bindingExpressions = plotContents.map((content) =>
      (content.bindings as Array<{ expression: string }>).map(
        ({ expression }) => expression,
      ));
    expect(bindingExpressions[0]).toEqual(["offset", "offset^2"]);
    expect(bindingExpressions[1]?.every((expression) =>
      !["offset", "offset^2"].includes(expression))).toBe(true);
    const board = reduceCanonicalEvents(classroom);
    const secondTopic = buildOllLessonTopics([first, second])[1]!;
    const secondClusters = buildInteractionClusters(
      board,
      secondTopic,
      variableNames,
      [],
    );
    expect(secondClusters).toEqual([expect.objectContaining({
      nodeIds: [secondTopic.nodeIds[0]],
      variableAliases: [variableNames[1]],
    })]);
    vi.unstubAllGlobals();
  });

  it("resolves an explicit follow-up against a stable node from an earlier lesson", async () => {
    const firstArtifact = {
      id: "first",
      filename: "first.octos-lesson.json",
      path: "study/oll/first.octos-lesson.json",
      threadId: "first",
      turnId: "first",
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => authoringLesson,
    }));
    const first = await loadOllLessonArtifact(firstArtifact, "session-1");
    const firstClassroom = composeOllClassroomEvents([first], "session-1");
    const firstState = reduceCanonicalEvents(firstClassroom);
    const priorNodeId = Object.keys(firstState.nodes)[0]!;

    const followUp = {
      ...structuredClone(authoringLesson),
      board_context: {
        board_id: "learning-board-session-1",
        revision: firstState.revision,
        references: [{
          as: "board-ref-1-1",
          type: "node",
          target_id: priorNodeId,
          label: "之前的核心结论",
          fragments: [],
        }],
      },
      lesson: {
        ...authoringLesson.lesson,
        title: "围绕原结论继续讲解",
      },
      steps: [{
        key: "follow-up",
        purpose: "在原结论旁补充说明",
        beats: [{
          key: "write-follow-up",
          say: "现在看着刚才的结论，补充它成立的原因。",
          actions: [{
            do: "write",
            as: "follow-up-note",
            kind: "note",
            role: "explanation",
            content: { text: "这条说明保留原内容，只在旁边补充。" },
            place: { relation: "near", anchor: "board-ref-1-1" },
          }, {
            do: "focus",
            when: "after_speech",
            targets: ["board-ref-1-1", "follow-up-note"],
            intent: "compare_original_and_enhancement",
          }],
        }],
      }],
      close: { summary: "完成补充", focus: ["follow-up-note"] },
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => followUp,
    }));
    const second = await loadOllLessonArtifact({
      ...firstArtifact,
      id: "second",
      filename: "second.octos-lesson.json",
      path: "study/oll/second.octos-lesson.json",
      turnId: "second",
    }, "session-1");
    const classroom = composeOllClassroomEvents([first, second], "session-1");
    const state = reduceCanonicalEvents(classroom);
    const followUpNode = Object.values(state.nodes).find((node) =>
      node.content.text === "这条说明保留原内容，只在旁边补充。",
    );

    expect(followUpNode?.placement?.anchor).toBe(priorNodeId);
    expect(state.nodes[priorNodeId]).toBeTruthy();
    expect(state.focus).toContain(priorNodeId);
    vi.unstubAllGlobals();
  });

  it("normalizes absolute live paths and persisted handles identically", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => authoringLesson,
    }));
    const filename = "ce3a5e4c-3ae4-4c8b-9c3f-fbe8eb4fc56b.octos-lesson.json";
    const live = await loadOllLessonArtifact({
      id: `live:${filename}`,
      filename,
      path: `/Users/learner/.octos/profiles/default/data/users/session/workspace/skill-output/study/oll/${filename}`,
      threadId: "client-turn",
      turnId: "server-turn-id",
    }, "session-1");
    const restored = await loadOllLessonArtifact({
      id: `persisted:${filename}`,
      filename,
      path: `pf/cHJvZmlsZS1yZWxhdGl2ZS1wYXRo/${filename}`,
      threadId: filename,
      turnId: filename,
    }, "session-1");

    expect(restored).toEqual(live);
    vi.unstubAllGlobals();
  });

  it("deduplicates one artifact delivered through live and persisted paths", () => {
    const filename = "same-turn.octos-lesson.json";
    const persisted = {
      id: `persisted:${filename}`,
      filename,
      path: `pf/b3BhcXVl/${filename}`,
      threadId: "same-turn",
      turnId: "same-turn",
    };
    const live = {
      id: `live:${filename}`,
      filename,
      path: `/profile/session/workspace/study/oll/${filename}`,
      threadId: "client-turn",
      turnId: "server-turn",
    };

    expect(mergeOllLessonArtifacts([persisted], [live])).toEqual([persisted]);
    expect(mergeOllLessonArtifacts([], [live])).toEqual([live]);
  });

  it("keeps sequence 7 stable when the third lesson changes path source after refresh", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => threeStepAuthoringLesson,
    }));
    const ref = (
      filename: string,
      path: string,
    ) => ({
      id: `${filename}:${path}`,
      filename,
      path,
      threadId: filename,
      turnId: filename,
    });
    const firstRef = ref(
      "first.octos-lesson.json",
      "pf/first/first.octos-lesson.json",
    );
    const secondRef = ref(
      "second.octos-lesson.json",
      "pf/second/second.octos-lesson.json",
    );
    const thirdFilename = "third.octos-lesson.json";
    const thirdLiveRef = ref(
      thirdFilename,
      `/profile/session/workspace/skill-output/study/oll/${thirdFilename}`,
    );
    const thirdRestoredRef = ref(
      thirdFilename,
      `pf/third/${thirdFilename}`,
    );
    const [first, second, thirdLive, thirdRestored] = await Promise.all([
      loadOllLessonArtifact(firstRef, "session-1"),
      loadOllLessonArtifact(secondRef, "session-1"),
      loadOllLessonArtifact(thirdLiveRef, "session-1"),
      loadOllLessonArtifact(thirdRestoredRef, "session-1"),
    ]);

    const liveClassroom = composeOllClassroomEvents(
      [first, second, thirdLive],
      "session-1",
    );
    const restoredClassroom = composeOllClassroomEvents(
      [first, second, thirdRestored],
      "session-1",
    );

    expect(liveClassroom[7]?.sequence).toBe(7);
    expect(restoredClassroom[7]).toEqual(liveClassroom[7]);
    expect(restoredClassroom).toEqual(liveClassroom);
    vi.unstubAllGlobals();
  });

  it("opens each lesson's practice on its own: an unfinished first lesson never locks a later one (OLL decision 0038)", async () => {
    const lessonWith = (variable: string, initial: number) => ({
      ...structuredClone(authoringLesson),
      lesson: {
        ...structuredClone(authoringLesson.lesson),
        variables: [{ as: variable, initial, min: -10, max: 10, label: variable, control: { kind: "slider", step: 1 } }],
        tasks: [3, 5].map((step) => ({
          as: `reach-${step}`, prompt: `把 ${variable} 调到 ${initial + step}`, availability: { kind: "after_lesson" },
          allowed_operations: [{ kind: "variable_change", variable, controls: ["slider"] }],
          completion: { kind: "expression_target", expression: variable, value: initial + step, tolerance: .1 },
          hints: ["移动滑块"],
        })),
      },
      steps: [{
        ...structuredClone(authoringLesson.steps[0]),
        beats: [{
          ...structuredClone(authoringLesson.steps[0]!.beats[0]),
          actions: [...structuredClone(authoringLesson.steps[0]!.beats[0]!.actions), { do: "animate", variable, value: initial + 1 }],
        }],
      }],
    });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => lessonWith("offset", 0) })
      .mockResolvedValueOnce({ ok: true, json: async () => lessonWith("offset", 1) }));
    const ref = (id: string) => ({ id, filename: `${id}.octos-lesson.json`, path: `study/oll/${id}.octos-lesson.json`, threadId: id, turnId: id });
    const first = await loadOllLessonArtifact(ref("queue-first"), "session-1");
    const second = await loadOllLessonArtifact(ref("queue-second"), "session-1");
    vi.unstubAllGlobals();

    // A single lesson is composed exactly as before: no queue.
    expect(composeOllClassroomEvents([first], "session-1")[0]!.lesson!.tasks!.map((task) => task.availability))
      .toEqual([{ kind: "after_lesson" }, { kind: "after_lesson" }]);
    const classroom = composeOllClassroomEvents([first, second], "session-1");
    const tasks = classroom[0]!.lesson!.tasks!;
    const [, secondVariable] = classroom[0]!.lesson!.variables!.map(({ as }) => as);
    // The first lesson keeps the shared queue; the second lesson's tasks share their own.
    expect(tasks.slice(0, 2).map((task) => task.availability)).toEqual([{ kind: "after_lesson" }, { kind: "after_lesson" }]);
    const queue = tasks[2]!.availability.queue;
    expect(queue).toMatch(/^v/);
    expect(tasks.slice(2).map((task) => task.availability)).toEqual([{ kind: "after_lesson", queue }, { kind: "after_lesson", queue }]);
    expect(buildOllLessonTopics([first, second])[1]!.taskAliases).toEqual(tasks.slice(2).map((task) => task.as));

    const saved = new Map<string, unknown>();
    const store: PlaybackStore = {
      load: (key) => structuredClone(saved.get(key)) as ReturnType<PlaybackStore["load"]>,
      save: (key, checkpoint) => { saved.set(key, structuredClone(checkpoint)); },
      remove: (key) => { saved.delete(key); },
    };
    // As the workspace plays it: one open incremental classroom, settled once every lesson has arrived.
    const session = new BrowserLessonSession([structuredClone(classroom[0]!)], store, "practice-queues",
      { incremental: true, deliveredProgram: structuredClone(classroom), reducedMotion: true });
    session.appendEvents(structuredClone(classroom.slice(1)));
    session.setDeliverySettled(true);
    expect(session.studentTasks.map((task) => task.available)).toEqual([false, false, false, false]);
    while (session.advance()) { /* play both lessons */ }
    expect(session.studentTasks.map((task) => task.available)).toEqual([true, false, true, false]);
    // The second lesson's practice, with the first lesson's left unfinished.
    session.changeStudentVariable(secondVariable!, 4, { control: "slider", input: "mouse" });
    expect(session.studentTasks.map((task) => task.status)).toEqual(["not_started", "not_started", "succeeded", "not_started"]);
    expect(session.studentTasks.map((task) => task.available)).toEqual([true, false, true, true]);
  });
});


describe("thinking questions with no reference answer", () => {
  const withReflection = (reflection: Record<string, unknown>) => ({
    ...structuredClone(authoringLesson),
    lesson: { ...structuredClone(authoringLesson.lesson),
      reflections: [{ as: "think", anchor: "answer", availability: { kind: "after_lesson" }, ...reflection }] },
  });
  const artifact = (id: string) => ({ id, filename: `${id}.octos-lesson.json`, path: `study/oll/${id}.octos-lesson.json`, threadId: id, turnId: id });

  it("keep no answer through loading, a composed board, saved JSONL and a reopened lesson, beside a legacy question with its answer", async () => {
    const legacy = withReflection({ prompt: "核心结论说了什么？", answer: "它说了核心结论。" });
    const open = withReflection({ prompt: "为什么这个结论成立？用你自己的话说说。" });
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => legacy })
      .mockResolvedValueOnce({ ok: true, json: async () => open }));
    // A legacy lesson alone needs only the player it always needed.
    expect(materializeOllLessonWithReport(structuredClone(legacy) as never, { lessonId: "legacy", boardId: "board", baseRevision: 0, regionIntent: "new_topic" })
      .requirements.requiredCapabilities).not.toContain("reflections:no_answer");
    expect(materializeOllLessonWithReport(structuredClone(open) as never, { lessonId: "open", boardId: "board", baseRevision: 0, regionIntent: "new_topic" })
      .requirements.requiredCapabilities).toContain("reflections:no_answer");

    const first = await loadOllLessonArtifact(artifact("legacy-turn"), "session-open");
    const second = await loadOllLessonArtifact(artifact("follow-up-turn"), "session-open");
    vi.unstubAllGlobals();
    const classroom = composeOllClassroomEvents([first, second], "session-open");
    const composed = classroom[0]!.lesson!.reflections!;
    expect(composed.map((reflection) => reflection.prompt)).toEqual(["核心结论说了什么？", "为什么这个结论成立？用你自己的话说说。"]);
    expect(composed[0]!.answer).toBe("它说了核心结论。");
    expect("answer" in composed[1]!).toBe(false);

    // Saved and read back as the history keeps it: still no answer, never an empty one. The workspace's classroom stays
    // open; this board is finished, so the follow-up lesson's close ends it (as the lesson-watch page does).
    const close = second.find((event) => event.event === "lesson.close")!;
    const finished = [...classroom, { ...close, lesson_id: classroom[0]!.lesson_id, sequence: classroom.length }];
    const saved = parseCanonicalJsonl(finished.map((event) => JSON.stringify(event)).join("\n"));
    expect(saved[0]!.lesson!.reflections!.map((reflection) => "answer" in reflection)).toEqual([true, false]);
    expect(JSON.stringify(saved)).not.toMatch(/"answer":\s*(""|null)/u);

    const checkpoints = new Map<string, unknown>();
    const store: PlaybackStore = {
      load: (key) => structuredClone(checkpoints.get(key)) as ReturnType<PlaybackStore["load"]>,
      save: (key, checkpoint) => { checkpoints.set(key, structuredClone(checkpoint)); },
      remove: (key) => { checkpoints.delete(key); },
    };
    const played = new BrowserLessonSession(structuredClone(saved), store, "open-reflection");
    while (played.advance()) { /* play the whole board */ }
    const end = played.cursor;
    played.pause();
    const reopened = new BrowserLessonSession(structuredClone(saved), store, "open-reflection");
    expect(reopened.cursor).toBe(end);
    expect(reopened.reflections.map(({ prompt, answer, available }) => ({ prompt, answer, available }))).toEqual([
      { prompt: "核心结论说了什么？", answer: "它说了核心结论。", available: true },
      { prompt: "为什么这个结论成立？用你自己的话说说。", answer: undefined, available: true },
    ]);
    expect("answer" in reopened.reflections[1]!).toBe(false);
  });
});

describe("a thinking question asked from its card, on a real composed board", () => {
  const lesson = (title: string, text: string, latex: string) => ({
    dsl: "octos.lesson", version: "0.1", profile: "authoring",
    lesson: { mode: "explain", language: "zh-CN", title, goals: ["g"],
      reflections: [{ as: "think", anchor: "eq", availability: { kind: "after_lesson" }, prompt: "如果把这个条件去掉，结论还成立吗？" }] },
    steps: [
      { key: "s1", purpose: "写出条件", beats: [{ key: "b1", say: "条件。", actions: [{ do: "write", as: "cond", kind: "note", role: "conclusion", content: { text }, place: { relation: "new_region", region_role: "lesson_origin" } }] }] },
      { key: "s2", purpose: "推出结论", beats: [{ key: "b2", say: "结论。", actions: [{ do: "write", as: "eq", kind: "math", role: "derivation", content: { latex }, place: { relation: "below", anchor: "cond" } }] }] },
    ],
    close: { summary: "完成", focus: ["eq"] },
  });

  it("names the first lesson's own condition and conclusion as the board shows them, and nothing not yet shown", async () => {
    const sources = [lesson("等腰三角形", "已知 AB = AC", "\\angle B = \\angle C"), lesson("平方是非负数", "已知 x > 0", "x^2 > 0")];
    const fetched = vi.fn();
    sources.forEach((source) => fetched.mockResolvedValueOnce({ ok: true, json: async () => source }));
    vi.stubGlobal("fetch", fetched);
    const loaded = [];
    for (const id of ["first", "second"]) loaded.push(await loadOllLessonArtifact({ id, filename: `${id}.octos-lesson.json`, path: `study/oll/${id}.octos-lesson.json`, threadId: id, turnId: id }, "session-card"));
    vi.unstubAllGlobals();
    const classroom = composeOllClassroomEvents(loaded, "session-card");
    const close = loaded[1]!.find((event) => event.event === "lesson.close")!;
    const events = [...classroom, { ...close, lesson_id: classroom[0]!.lesson_id, sequence: classroom.length }];
    const store: PlaybackStore = { load: () => undefined, save: () => undefined, remove: () => undefined };
    const session = new BrowserLessonSession(structuredClone(events), store, "card-context");
    const topics = buildOllLessonTopics(loaded);
    const outline = () => topics.map((topic) => ({ id: topic.id, title: topic.title, nodeIds: topic.nodeIds,
      steps: session.outline.filter((step) => topic.stepIds.includes(step.id)) }));
    const context = (focus: { topicId: string; reflectionId: string; prompt: string }) => buildCurrentLessonContext({
      outline: outline(), reflections: session.reflections, studentTasks: [], cursor: session.cursor, settled: true, board: session.projection.board,
    }, focus);
    while (session.advance()) { /* play the whole board */ }
    const [first, second] = session.reflections;
    expect(first!.prompt).toBe(second!.prompt);
    const asked = context({ topicId: topics[0]!.id, reflectionId: first!.id, prompt: first!.prompt })!;
    expect(asked.split("\n").slice(1, 5)).toEqual([
      "学生问的是这节课的思考题：等腰三角形",
      "这道思考题：如果把这个条件去掉，结论还成立吗？（没有参考答案）",
      "这节课讲过：写出条件；推出结论",
      "这节课的板书：已知 AB = AC；\\angle B = \\angle C",
    ]);
    const other = context({ topicId: topics[1]!.id, reflectionId: second!.id, prompt: second!.prompt })!;
    expect(other.split("\n")[1]).toBe("学生问的是这节课的思考题：平方是非负数");
    expect(other).toContain("这节课的板书：已知 x > 0；x^2 > 0");

    // Part way through the first lesson (its question shown early, to test this) only its condition is on the board:
    // the conclusion, not yet shown, is not sent.
    const early = new BrowserLessonSession(structuredClone(events), store, "card-context-early");
    while (early.advance() && !Object.values(early.projection.board?.nodes ?? {}).length) { /* until the first card */ }
    const partial = buildCurrentLessonContext({ outline: topics.map((topic) => ({ id: topic.id, title: topic.title, nodeIds: topic.nodeIds,
      steps: early.outline.filter((step) => topic.stepIds.includes(step.id)) })), reflections: [{ ...first!, available: true }], studentTasks: [], cursor: early.cursor, settled: false,
    board: early.projection.board }, { topicId: topics[0]!.id, reflectionId: first!.id, prompt: first!.prompt })!;
    expect(partial).toContain("已知 AB = AC");
    expect(partial).not.toContain("\\angle B");
  });
});

describe("explicit construction reproducibility", () => {
  it("keeps source immutable, IDs stable and one traceable transition per declared replay", () => {
    const source = structuredClone(authoringLesson) as unknown as import("octos-lesson-language").AuthoringLesson;
    source.lesson.variables = [{ as: "h", initial: 1, min: 0, max: 8 }];
    source.steps[0]!.beats[0]!.start = { kind: "replay", variables: ["h"] };
    const original = structuredClone(source);
    const options = { lessonId: "repeat", boardId: "board", baseRevision: 0, regionIntent: "new_topic" as const, regionId: "region" };
    const first = materializeOllLessonWithReport(source, options);
    expect(materializeOllLessonWithReport(source, options)).toEqual(first);
    expect(source).toEqual(original);
    const transitions = first.events.flatMap(event => event.step?.beats ?? [])
      .flatMap(beat => Object.values(beat.stage).flat()).filter(action => action.op === "lesson.phase.start");
    expect(transitions).toHaveLength(1);
    expect(transitions[0]?.transition).toMatchObject({ values: { h: 1 }, source_path: "/steps/0/beats/0/start" });
    delete source.steps[0]!.beats[0]!.start;
    expect(materializeOllLessonWithReport(source, options).requirements.requiredCapabilities).not.toContain("action:lesson.phase.start");
  });
});

it("counts a sandbox widget as a planned visual in its creation step", () => {
  const events = parseCanonicalJsonl(mathTwoPointsSource);
  const step = events.find(event => event.step)!.step!;
  const create = step.beats.flatMap(beat => Object.values(beat.stage).flat()).find(action => action.node)!;
  const before = buildOllLessonTopics([events])[0]!.plannedSteps![step.id]!;
  const actions = step.beats[0]!.stage.before_speech;
  actions.push({ ...create, node: { ...create.node!, id: "example-widget", kind: "sandbox_widget" } });
  expect(buildOllLessonTopics([events])[0]!.plannedSteps![step.id]).toEqual({ ...before, visual: before.visual + 1 });
});
