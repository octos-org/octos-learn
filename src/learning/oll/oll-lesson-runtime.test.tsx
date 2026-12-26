import { setLocale, tr } from "@/i18n";
import * as paint from "../after-paint";
import { createInkReplay } from "../ink-replay";
import { renderLearning } from "../../test/render-learning";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect, useState, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import twoPointsSource from "./fixtures/math-two-points.canonical.jsonl?raw";
import geometryLessonSource from "./fixtures/geometry-auxiliary-line-v2.canonical.jsonl?raw";
import unitCircleSineLessonSource from "./fixtures/unit-circle-sine.canonical.jsonl?raw";
import {
  normalizeAuthoringLesson,
  type AuthoringLesson,
  type CanonicalEvent,
} from "octos-lesson-language";
import type {
  InkDocumentStore,
  InkMode,
  InkRuntimeState,
} from "octos-lesson-language/ink-runtime";
import {
  INK_SELECTION_FORMAT,
  INK_SELECTION_FORMAT_VERSION,
  InkRuntime,
  type InkSelectionSnapshot,
} from "octos-lesson-language/ink-runtime";
import {
  BrowserLessonSession,
  InfiniteBoardView,
  type StudentVariableInputEvent,
  type StudentTaskSnapshot,
} from "octos-lesson-language/web-runtime";
import { OllLessonBoard } from "./oll-lesson-runtime";
import { courseHasRenderedBoardNode, createCourseRegion } from "../course-regions";
import type { SelectionClassification } from "../selection-enhancements";
import { isLessonDeliverySettled } from "./lesson-delivery";
import { useOllLessonRuntime } from "./use-oll-lesson-runtime";
import { getTeacher, NEUTRAL_REACTIONS, type TeacherReactions } from "../teachers/teachers";
import { TEACHER_APPROVAL_EVENT } from "../teachers/teacher-portrait-state";

const mountInkRuntimeMock = vi.hoisted(() => vi.fn());
const selectionContextToPngFileMock = vi.hoisted(() => vi.fn(async () =>
  new File(["selection"], "selection.png", { type: "image/png" }),
));
const selectionSnapshotToPngFileMock = vi.hoisted(() => vi.fn(async () =>
  new File(["selection-only"], "selection-only.png", { type: "image/png" }),
));

vi.mock("./oll-ink-runtime", () => ({
  mountInkRuntime: mountInkRuntimeMock,
}));

vi.mock("../selection-enhancements", async (importOriginal) => ({
  ...await importOriginal<typeof import("../selection-enhancements")>(),
  selectionContextToPngFile: selectionContextToPngFileMock,
  selectionSnapshotToPngFile: selectionSnapshotToPngFileMock,
}));

function RuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-runtime-test",
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <span data-testid="progress">
        {runtime.cursor}/{runtime.totalOperations}
      </span>
      <button type="button" onClick={runtime.nextBeat}>下一 Beat</button>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function CameraRuntimeProbe({ hold = true, hostControl = false }: { hold?: boolean; hostControl?: boolean }) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-camera-runtime-test",
    topics: [], // The host can recreate equal topic metadata during UI updates.
  });
  const [, rerenderHostUi] = useState(0);
  // The workspace's explicit seek (its next-Beat control, a Step or Beat viewed): the camera follows again (M1b).
  const [follow, setFollow] = useState(0);
  const [held, setHeld] = useState(false);
  const [followRequest, setFollowRequest] = useState(0);
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={runtime.nextBeat}>下一 Beat</button>
      <button type="button" onClick={() => { setFollow((value) => value + 1); runtime.nextBeat(); }}>跳到下一 Beat</button>
      <button type="button" onClick={() => rerenderHostUi((value) => value + 1)}>
        更新旁边界面
      </button>
      {hostControl && held ? <button type="button" onClick={() => setFollowRequest((value) => value + 1)}>宿主回到讲解</button> : null}
      <OllLessonBoard runtime={runtime} cameraFollowSequence={follow} learnerCameraHold={hold}
        {...(hostControl ? { onLearnerHoldChange: setHeld, followLessonRequest: followRequest } : {})} />
    </div>
  );
}

function PackagedLessonProbe() {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "packaged-lesson-layout-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return <OllLessonBoard runtime={runtime} />;
}

function MultiTopicPackagedLessonProbe() {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "multi-topic-packaged-lesson-layout-test",
    startAtEnd: true,
  });
  if (!runtime || runtime.outline.length === 0) return null;
  const originalTopic = runtime.outline[0]!;
  return (
    <OllLessonBoard
      runtime={{
        ...runtime,
        outline: [
          originalTopic,
          {
            id: "turn-followup-topic",
            title: "提问讲解",
            questionId: "turn-followup",
            steps: [{ id: "followup-step-1", title: "步骤1", end_cursor: 99, beats: [] }],
          },
        ],
      }}
    />
  );
}

function MultiTopicReplayProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "multi-topic-replay-test",
    topics: [
      {
        id: "topic-1",
        title: "主题一",
        stepIds: ["lesson-geometry-v2-001:step:establish-task"],
      },
      {
        id: "topic-2",
        title: "主题二",
        stepIds: ["lesson-geometry-v2-001:step:construct-auxiliary-line"],
      },
    ],
  });
  if (!runtime) return null;
  return (
    <div>
      <span data-testid="current-step">{runtime.currentStepId}</span>
      <span data-testid="is-playing">{String(runtime.playing)}</span>
      <span data-testid="cursor">{runtime.cursor}</span>
      <button type="button" onClick={() => runtime.playStep("lesson-geometry-v2-001:step:establish-task")}>
        播放主题一
      </button>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function InkRuntimeProbe({
  session = "learn-ink-1",
  onInkActivity,
  onInkSaveHandlerChange,
}: {
  session?: string;
  onInkActivity?: () => void;
  onInkSaveHandlerChange?: (
    handler: (() => Promise<void>) | null,
  ) => void;
} = {}) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-ink-runtime-test",
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard
        runtime={runtime}
        inkSessionId={session}
        onInkActivity={onInkActivity}
        onInkSaveHandlerChange={onInkSaveHandlerChange}
      />
    </div>
  );
}

function InkPlaybackProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-ink-playback-runtime-test",
  });
  const [playing, setPlaying] = useState(false);
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={() => setPlaying((current) => !current)}>
        切换播放
      </button>
      <OllLessonBoard
        runtime={{ ...runtime, playing }}
        inkSessionId="learn-ink-playback"
      />
    </div>
  );
}

function InkShortcutProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-ink-shortcut-runtime-test",
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <input aria-label="旁注输入框" />
      <OllLessonBoard runtime={runtime} inkSessionId="learn-ink-shortcut" />
    </div>
  );
}

function BlankToLessonWhiteboardProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "blank-to-lesson-runtime-test",
    startAtEnd: true,
  });
  const [showLesson, setShowLesson] = useState(false);
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={() => setShowLesson(true)}>
        显示课程内容
      </button>
      <OllLessonBoard
        runtime={showLesson ? runtime : null}
        inkSessionId="blank-to-lesson-ink"
      />
    </div>
  );
}

function QuestionPlacementProbe({
  onPlaceQuestion,
  inkSessionId,
  pending = false,
  showLoading = pending,
  withCourseRegion = false,
  withTallNarrative = false,
  recovered = false,
  selectionLesson = false,
  selectionOrigin = "selection",
  selectionTop = 160,
  emptyBoard = false,
  onCourseRendered,
}: {
  onPlaceQuestion: (questionId: string, position: { x: number; y: number }) => void;
  inkSessionId?: string;
  pending?: boolean;
  showLoading?: boolean;
  withCourseRegion?: boolean;
  withTallNarrative?: boolean;
  recovered?: boolean;
  selectionLesson?: boolean;
  selectionOrigin?: "selection" | "composer";
  selectionTop?: number;
  emptyBoard?: boolean;
  onCourseRendered?: ComponentProps<typeof OllLessonBoard>["onCourseRendered"];
}) {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "question-placement-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  const board = withTallNarrative && runtime.board ? {
    ...runtime.board,
    nodes: {
      ...runtime.board.nodes,
      ...Object.fromEntries(Array.from({ length: 10 }, (_, index) => [
        `late-narrative-${index}`,
        {
          id: `late-narrative-${index}`,
          kind: "note",
          content: {
            title: `补充讲解 ${index + 1}`,
            text: "右侧讲解继续增长，但不应推动左侧图形下方的滑块。",
          },
          placement: { relation: "new_region" },
        },
      ])),
    },
  } : runtime.board;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard
        runtime={{
          ...runtime,
          board: emptyBoard && board ? { ...board, nodes: {} } : board,
          outline: runtime.outline.map((topic) => ({
            ...topic,
            questionId: "lesson-unit-circle-sine-001",
          })),
        }}
        inkSessionId={inkSessionId}
        loadingState={showLoading ? {
          id: "lesson-unit-circle-sine-001",
          kind: "lesson",
          title: "正在搭建这节课",
          detail: "请稍等",
        } : null}
        questions={[{
          id: "lesson-unit-circle-sine-001",
          sessionId: "question-placement",
          text: "请结合单位圆解释正弦函数",
          origin: selectionLesson ? selectionOrigin : "composer",
          createdAt: "2026-08-17T00:00:00.000Z",
          status: pending ? "pending" : "answered",
          ...(selectionLesson ? {
            answerPresentation: "lesson" as const,
            source: {
              sourceId: "selected-formula",
              bounds: { x: 2_040, y: selectionTop, width: 240, height: 120 },
            },
          } : {}),
          ...(pending || recovered
            ? {}
            : { position: { x: 2_400, y: 160 } }),
        }]}
        courseRegions={withCourseRegion ? [createCourseRegion(
          "question-placement",
          "lesson-unit-circle-sine-001",
          { x: 2_400, y: 160 },
          { width: 654, height: 220 },
          "2026-08-17T00:00:00.000Z",
        )] : []}
        onPlaceQuestion={onPlaceQuestion}
        onCourseRendered={onCourseRendered}
      />
    </div>
  );
}

function PendingQuestionFocusProbe({ showLoading = true }: { showLoading?: boolean }) {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "pending-question-focus-runtime-test",
    startAtEnd: true,
  });
  const [, updateHostUi] = useState(0);
  const [lateOldCourseFocus, setLateOldCourseFocus] = useState(false);
  if (!runtime) return null;
  const oldNodeId = Object.keys(runtime.board?.nodes ?? {})[0]!;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={() => updateHostUi((value) => value + 1)}>
        更新旁边界面
      </button>
      <button type="button" onClick={() => setLateOldCourseFocus(true)}>
        模拟旧课程晚到的聚焦
      </button>
      <OllLessonBoard
        runtime={{
          ...runtime,
          attentionTargets: lateOldCourseFocus ? [oldNodeId] : runtime.attentionTargets,
          currentOperation: lateOldCourseFocus ? {
            operation_id: "late-old-course-focus",
            type: "action.apply",
            lesson_id: runtime.currentOperation?.lesson_id
              ?? "lesson-unit-circle-sine-001",
            event_index: runtime.currentOperation?.event_index ?? 0,
            action: {
              action_id: "late-old-course-focus",
              op: "board.emphasize",
              target: { node_id: oldNodeId },
              focus: { targets: [oldNodeId], intent: "detail" },
            },
          } : runtime.currentOperation,
        }}
        loadingState={showLoading ? {
          id: "turn-new-topic",
          kind: "lesson",
          title: "正在搭建这节课",
          detail: "请稍等",
        } : null}
        questions={[{
          id: "turn-new-topic",
          sessionId: "pending-question-focus",
          text: "继续讲自然对数",
          origin: "composer",
          createdAt: "2026-08-19T00:00:00.000Z",
          status: "pending",
          position: { x: 2_400, y: 160 },
        }]}
      />
    </div>
  );
}

function NewCourseNodeHandoffProbe() {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "new-course-node-handoff-test",
    startAtEnd: true,
  });
  const [showFirstNewNode, setShowFirstNewNode] = useState(false);
  if (!runtime?.board || runtime.outline.length === 0) return null;
  const originalTopic = runtime.outline[0]!;
  const originalStep = originalTopic.steps[0]!;
  const originalNode = Object.values(runtime.board.nodes)[0]!;
  const newNode = {
    ...originalNode,
    id: "first-new-course-node",
    region_id: "new-course-topic",
    placement: { relation: "new_region" as const },
  };
  const board = showFirstNewNode ? {
    ...runtime.board,
    nodes: {
      ...runtime.board.nodes,
      [newNode.id]: newNode,
    },
  } : runtime.board;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={() => setShowFirstNewNode(true)}>
        显示新课程第一张卡片
      </button>
      <OllLessonBoard
        runtime={{
          ...runtime,
          board,
          outline: [originalTopic, {
            ...originalTopic,
            id: "new-course-topic",
            questionId: "turn-new-course",
            nodeIds: [newNode.id],
            steps: [{ ...originalStep, id: "new-course-step" }],
          }],
          currentStepId: "new-course-step",
          completed: false,
          waiting: false,
          deliverySettled: false,
        }}
        loadingState={{
          id: "turn-new-course",
          kind: "lesson",
          title: "正在搭建这节课",
          detail: "请稍等",
        }}
        questions={[{
          id: "turn-new-course",
          sessionId: "new-course-node-handoff",
          text: "开始下一节课",
          origin: "composer",
          createdAt: "2026-08-24T00:00:00.000Z",
          status: "pending",
          position: { x: 2_400, y: 160 },
        }]}
      />
    </div>
  );
}

function CompletedCourseFocusProbe({
  restored = false,
  legacyNodeMetadata = false,
  taskAppearsAtEnd = false,
  completesAtEnd = false,
  onUpdateCourseRegion,
}: {
  restored?: boolean;
  legacyNodeMetadata?: boolean;
  taskAppearsAtEnd?: boolean;
  completesAtEnd?: boolean;
  onUpdateCourseRegion?: ComponentProps<typeof OllLessonBoard>["onUpdateCourseRegion"];
}) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "completed-course-focus-runtime-test",
    startAtEnd: true,
  });
  const [settled, setSettled] = useState(false);
  const [taskAvailable, setTaskAvailable] = useState(false);
  const [playbackCourseTarget, setPlaybackCourseTarget] = useState<{
    courseId: string;
    sequence: number;
  } | null>(null);
  const [lateTeachingFocus, setLateTeachingFocus] = useState(false);
  const [, updateHostUi] = useState(0);
  if (!runtime || !runtime.board || runtime.outline.length === 0) return null;
  const oldRegion = createCourseRegion(
    "completed-course-focus",
    "old-course",
    { x: 100, y: 120 },
    { width: 1_100, height: 760 },
    "2026-08-17T00:00:00.000Z",
  );
  const currentRegion = createCourseRegion(
    "completed-course-focus",
    "current-course",
    { x: 2_400, y: 180 },
    { width: 1_180, height: 820 },
    "2026-08-17T00:01:00.000Z",
  );
  // Placement bounds grow monotonically so later courses can avoid occupied
  // space. Simulate a stale/corrupted footprint that spans the old course:
  // the completion camera must use currently rendered course nodes instead.
  currentRegion.bounds = { x: 100, y: 120, width: 3_480, height: 880 };
  const currentNodeIds = Object.keys(runtime.board.nodes);
  const firstCurrentNode = Object.values(runtime.board.nodes)[0]!;
  const lessonNodes = Object.fromEntries(Object.entries(runtime.board.nodes).map(
    ([nodeId, node]) => [nodeId, {
      ...node,
      region_id: legacyNodeMetadata ? "__legacy__" : runtime.outline[0]!.id,
    }],
  ));
  if (legacyNodeMetadata) {
    lessonNodes["old-course-node"] = {
      ...structuredClone(firstCurrentNode),
      id: "old-course-node",
      region_id: "__legacy__",
      placement: {
        relation: "new_region",
        region_role: "lesson-origin",
      },
    };
  }
  const studentTask = {
    task_id: "current-course-task",
    status: "not_started",
    hints_revealed: 0,
    attempts: [],
    available: true,
    prompt: "完成当前课程的动手操作",
    hints: [],
  } satisfies StudentTaskSnapshot;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <button type="button" onClick={() => {
        if (taskAppearsAtEnd) setTaskAvailable(true);
        setSettled(true);
      }}>
        结束当前课程
      </button>
      <button type="button" onClick={() => {
        setPlaybackCourseTarget({ courseId: "current-course", sequence: 1 });
        setSettled(true);
      }}>
        从目录重播当前课程
      </button>
      <button type="button" onClick={() => updateHostUi((value) => value + 1)}>
        更新结束界面
      </button>
      <button type="button" onClick={() => setLateTeachingFocus(true)}>
        模拟结束后晚到的板书操作
      </button>
      <OllLessonBoard
        runtime={{
          ...runtime,
          board: {
            ...runtime.board,
            nodes: lessonNodes,
          },
          completed: restored || (completesAtEnd && settled),
          waiting: !(restored || (completesAtEnd && settled)),
          deliverySettled: settled,
          currentOperation: lateTeachingFocus ? {
            operation_id: "late-teaching-focus",
            type: "action.apply",
            lesson_id: runtime.currentOperation?.lesson_id
              ?? "lesson-unit-circle-sine-001",
            event_index: runtime.currentOperation?.event_index ?? 0,
            action: {
              action_id: "late-teaching-focus",
              op: "board.emphasize",
              target: { node_id: "old-course-node" },
              focus: { targets: ["old-course-node"], intent: "detail" },
            },
          } : runtime.currentOperation,
          studentTasks: taskAvailable ? [studentTask] : [],
          outline: [{
            id: "old-topic",
            title: "旧课程",
            steps: [],
            questionId: "old-course",
            ...(legacyNodeMetadata ? { nodeIds: ["old-course-node"] } : {}),
          }, {
            ...runtime.outline[0]!,
            questionId: "current-course",
            nodeIds: currentNodeIds,
            ...(taskAppearsAtEnd
              ? { taskAliases: [studentTask.task_id] }
              : {}),
          }],
        }}
        courseRegions={[oldRegion, currentRegion]}
        playbackCourseTarget={playbackCourseTarget}
        onUpdateCourseRegion={onUpdateCourseRegion}
      />
    </div>
  );
}

function SelectionInkRuntimeProbe({
  onAsk,
  onClassify,
  onVoiceCaptureChange,
}: {
  onAsk: (request: {
    snapshot: InkSelectionSnapshot;
    question: string;
  }) => Promise<void>;
  onClassify: (request: {
    snapshot: InkSelectionSnapshot;
    selectionImage: File;
  }) => Promise<SelectionClassification>;
  onVoiceCaptureChange?: ComponentProps<
    typeof OllLessonBoard
  >["onVoiceInkSelectionCaptureChange"];
}) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-selection-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <span data-testid="selection-operation-count">
        {runtime.studentOperations.filter(
          (operation) => operation.kind === "ink_selection",
        ).length}
      </span>
      <OllLessonBoard
        runtime={runtime}
        inkSessionId="learn-selection-1"
        onClassifyInkSelection={onClassify}
        onAskInkSelection={onAsk}
        onVoiceInkSelectionCaptureChange={onVoiceCaptureChange}
      />
    </div>
  );
}

function SelectionSourceLifecycleProbe({
  source,
  onDeleteSources,
}: {
  source: InkSelectionSnapshot;
  onDeleteSources: (sourceIds: string[]) => void;
}) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-selection-source-lifecycle-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard
        runtime={runtime}
        inkSessionId="selection-source-lifecycle"
        selectionSources={[source]}
        onDeleteSelectionSources={onDeleteSources}
      />
    </div>
  );
}

function ReviewRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-review-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div>
      <span data-testid="review-progress">
        {runtime.cursor}/{runtime.totalOperations}
      </span>
      <span data-testid="review-playing">{String(runtime.playing)}</span>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function VariableRuntimeProbe({
  onVariable,
  onInputEvent,
}: {
  onVariable?: (value: number) => void;
  onInputEvent?: (
    alias: string,
    value: number,
    event: StudentVariableInputEvent,
  ) => void;
} = {}) {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "oll-variable-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <span data-testid="student-operation-count">
        {runtime.studentOperations.length}
      </span>
      <span data-testid="student-operation-controls">
        {runtime.studentOperations.map((operation) => operation.control).join(",")}
      </span>
      <OllLessonBoard
        runtime={onVariable || onInputEvent
          ? {
              ...runtime,
              handleStudentVariableInput: (alias, value, event) => {
                onInputEvent?.(alias, value, event);
                if (event.control === "geometry_point" && event.phase === "update") {
                  onVariable?.(value);
                }
                return runtime.handleStudentVariableInput(alias, value, event);
              },
            }
          : runtime}
      />
    </div>
  );
}

function CurrentTopicVariableRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey: "oll-current-topic-variable-runtime-test",
    startAtEnd: true,
  });
  const currentVariable = runtime?.board?.variables?.theta;
  if (!runtime || !runtime.board || !currentVariable) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={{
        ...runtime,
        board: {
          ...runtime.board,
          variables: {
            old_lesson_number: {
              ...currentVariable,
              label: "旧课程参数",
            },
            theta: currentVariable,
          },
        },
        outline: [{
          id: "current-topic",
          title: "当前课程",
          steps: runtime.outline.flatMap((topic) => topic.steps),
          variableAliases: ["theta"],
        }],
      }} />
    </div>
  );
}

function StudentTaskRuntimeProbe({ startAtEnd = true, taskReactions, storageKey = "oll-student-task-runtime-test" }: {
  startAtEnd?: boolean;
  taskReactions?: TeacherReactions;
  storageKey?: string;
}) {
  const runtime = useOllLessonRuntime({
    source: unitCircleSineLessonSource,
    storageKey,
    startAtEnd,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={runtime} taskReactions={taskReactions} />
    </div>
  );
}

// The unit-circle lesson with its practice replaced by one typed question
// that sits by the first card the lesson writes.
const answerTaskLessonSource = (() => {
  const events = unitCircleSineLessonSource.split(/\r?\n/).filter(Boolean)
    .map((line) => JSON.parse(line) as CanonicalEvent);
  const anchor = events.flatMap((event) => event.step?.beats ?? [])
    .flatMap((beat) => Object.values(beat.stage).flat())
    .find((action) => action.op === "board.create" && action.node)!.node!.id;
  events[0]!.lesson!.tasks = [{
    as: "simplify",
    anchor,
    prompt: "把 $\\frac{6}{8}$ 化成最简分数",
    availability: { kind: "after_lesson" },
    allowed_operations: [{ kind: "answer_entry" }],
    completion: { kind: "numeric_answer", answer: "3/4", form: "simplest_fraction" },
    hints: ["分子分母同时除以 2。"],
    success_message: "对，6/8 = 3/4。",
  }];
  return events.map((event) => JSON.stringify(event)).join("\n");
})();

// A value a component card holds back (OLL decision 0044, FR-05): the card opens on 12/3, the box asks for the fraction
// shaded in the component's own words, and judges it as drawn.
const heldBackLessonSource = normalizeAuthoringLesson({
  dsl: "octos.lesson",
  version: "0.1",
  profile: "authoring",
  lesson: {
    mode: "explain",
    language: "zh-CN",
    title: "分数",
    goals: ["读出涂色部分"],
    tasks: [{
      as: "shaded",
      prompt: "涂色部分是几分之几？",
      availability: { kind: "after_lesson" },
      opens_with: [{ parameter: "numerator", value: 12 }, { parameter: "denominator", value: 3 }],
      anchor: "parts",
      allowed_operations: [{ kind: "answer_entry" }],
      completion: { kind: "component_answer", node: "parts", fact: "fraction" },
    }],
  },
  steps: [{ key: "s", purpose: "看", beats: [{ key: "b", say: "这是四分之三。", actions: [{
    do: "write", as: "parts", kind: "component", role: "main_visual",
    content: { component: "math/fraction_parts@1", args: { numerator: 3, denominator: 4 } },
    place: { relation: "new_region" },
  }] }] }],
  close: { summary: "完成。", focus: ["parts"] },
} as unknown as AuthoringLesson, { lessonId: "held-back-test", boardId: "held-back-board", baseRevision: 0 })
  .map((event) => JSON.stringify(event)).join("\n");

function HeldBackAnswerRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: heldBackLessonSource,
    storageKey: "oll-held-back-answer-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function AnswerTaskRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: answerTaskLessonSource,
    storageKey: "oll-answer-task-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

const incrementalStudentTaskLessonSource = unitCircleSineLessonSource
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line) as CanonicalEvent)
  .filter((event) => event.event !== "lesson.close")
  .map((event) => JSON.stringify(event))
  .join("\n");

function IncrementalStudentTaskRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: incrementalStudentTaskLessonSource,
    storageKey: "oll-incremental-student-task-runtime-test",
    incremental: true,
    startAtEnd: true,
  });
  const setDeliverySettled = runtime?.setDeliverySettled;
  const deliveryReachedCurrentEnd = Boolean(
    runtime && isLessonDeliverySettled(runtime, false),
  );
  useEffect(() => {
    if (deliveryReachedCurrentEnd) setDeliverySettled?.(true);
  }, [deliveryReachedCurrentEnd, setDeliverySettled]);
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function OutlineRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-outline-runtime-test",
    startAtEnd: true,
    topics: [{
      id: "geometry",
      title: "几何证明",
      stepIds: geometryEvents.flatMap((event) =>
        event.step ? [event.step.id] : [],
      ),
    }],
  });
  if (!runtime) return null;
  const firstStep = runtime.outline[0]?.steps[0];
  return (
    <div>
      <span data-testid="outline-progress">
        {runtime.cursor}/{runtime.totalOperations}
      </span>
      <span data-testid="outline-topic">{runtime.outline[0]?.title}</span>
      <span data-testid="outline-current">{runtime.currentStepId}</span>
      <button
        type="button"
        onClick={() => firstStep && runtime.viewStep(firstStep.id)}
      >
        查看第一步
      </button>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

const geometryEvents = geometryLessonSource
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line) as CanonicalEvent);

const scene3dLesson: AuthoringLesson = {
  dsl: "octos.lesson",
  version: "0.1",
  profile: "authoring",
  lesson: {
    mode: "explain",
    language: "zh-CN",
    title: "可旋转立方体",
    goals: ["从不同方向观察立方体"],
    tasks: [{
      as: "find-front-view",
      prompt: "把立方体转到正视图",
      availability: { kind: "after_lesson" },
      allowed_operations: [{
        kind: "scene3d_view",
        node: "cube-scene",
        controls: ["orbit", "preset", "reset"],
      }],
      completion: {
        kind: "scene3d_view_target",
        node: "cube-scene",
        yaw: 0,
        pitch: 0,
        zoom: 1,
        angular_tolerance: 0.04,
        zoom_tolerance: 0.04,
      },
      hints: ["可以拖动观察，也可以使用正视按钮。"],
      hint_after_attempts: 1,
      success_message: "正确，这是立方体的正视图。",
    }],
  },
  steps: [{
    key: "show-cube",
    purpose: "建立立方体的三维空间表示",
    beats: [{
      key: "inspect-cube",
      say: "拖动立方体，从不同方向观察它的面和棱。",
      actions: [{
        do: "write",
        as: "cube-scene",
        kind: "scene3d",
        role: "diagram",
        content: {
          title: "立方体",
          fallback: "一个中心在原点的立方体，标出了顶点 A、棱 AB 和顶面。",
          axes: true,
          camera: { yaw: 0.72, pitch: 0.55, zoom: 1 },
          objects: [{
            as: "cube",
            kind: "box",
            color: "teal",
            center: { x: 0, y: 0, z: 0 },
            size: { x: 2, y: 2, z: 2 },
          }],
          highlights: [{
            as: "vertex-a",
            kind: "point",
            points: [{ x: -1, y: -1, z: 1 }],
            label: "顶点 A",
            color: "red",
          }, {
            as: "edge-ab",
            kind: "edge",
            points: [{ x: -1, y: -1, z: 1 }, { x: 1, y: -1, z: 1 }],
            label: "棱 AB",
            color: "orange",
          }, {
            as: "top-face",
            kind: "face",
            points: [
              { x: -1, y: -1, z: 1 },
              { x: 1, y: -1, z: 1 },
              { x: 1, y: 1, z: 1 },
              { x: -1, y: 1, z: 1 },
            ],
            label: "顶面",
            color: "purple",
          }],
        },
        place: { relation: "new_region" },
      }, {
        do: "focus",
        when: "after_speech",
        targets: ["cube-scene"],
        intent: "current_step",
      }],
    }],
  }],
  close: {
    summary: "完成立方体多视角观察。",
    focus: ["cube-scene"],
  },
};

const scene3dLessonSource = normalizeAuthoringLesson(scene3dLesson, {
  lessonId: "scene3d-product-test",
  boardId: "scene3d-board",
  baseRevision: 0,
}).map((event) => JSON.stringify(event)).join("\n");

const degradedVisualLesson: AuthoringLesson = {
  dsl: "octos.lesson",
  version: "0.1",
  profile: "authoring",
  lesson: {
    mode: "explain",
    language: "zh-CN",
    title: "局部降级课程",
    goals: ["继续可播放的课程"],
  },
  steps: [{
    key: "degraded-visual",
    purpose: "一个画面不可用时继续课程",
    beats: [{
      key: "show-status",
      say: "这个画面暂时不可用，我们继续后面的内容。",
      actions: [{
        do: "write",
        as: "paraboloid-scene",
        kind: "note",
        role: "system-status",
        content: {
          title: "这个互动画面暂时没有生成成功",
          items: ["课程其余部分可以继续。"],
          degradation: {
            kind: "visual_component",
            visual_id: "paraboloid-scene",
            surface: "scene3d",
            purpose: "展示可旋转的抛物面与水平截面",
            retryable: true,
          },
        },
        place: { relation: "new_region" },
      }, {
        do: "focus",
        when: "after_speech",
        targets: ["paraboloid-scene"],
        intent: "current_step",
      }],
    }],
  }],
  close: {
    summary: "其余课程仍然可用。",
    focus: ["paraboloid-scene"],
  },
};

const degradedVisualLessonSource = normalizeAuthoringLesson(degradedVisualLesson, {
  lessonId: "degraded-visual-test",
  boardId: "degraded-visual-board",
  baseRevision: 0,
}).map((event) => JSON.stringify(event)).join("\n");

function DegradedVisualRuntimeProbe({
  onRetry,
}: {
  onRetry: NonNullable<ComponentProps<typeof OllLessonBoard>["onRetryDegradedVisual"]>;
}) {
  const runtime = useOllLessonRuntime({
    source: degradedVisualLessonSource,
    storageKey: "oll-degraded-visual-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <OllLessonBoard runtime={runtime} onRetryDegradedVisual={onRetry} />
    </div>
  );
}

function Scene3dRuntimeProbe({ taskReactions }: { taskReactions?: TeacherReactions } = {}) {
  const runtime = useOllLessonRuntime({
    source: scene3dLessonSource,
    storageKey: "oll-scene3d-runtime-test",
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <span data-testid="scene3d-operation-count">
        {runtime.studentOperations.filter(
          (operation) => operation.kind === "scene3d_view",
        ).length}
      </span>
      <OllLessonBoard runtime={runtime} taskReactions={taskReactions} />
    </div>
  );
}

function IncrementalRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: JSON.stringify(geometryEvents[0]),
    storageKey: "oll-incremental-runtime-test",
    incremental: true,
  });
  if (!runtime) return null;
  return (
    <div style={{ width: 1200, height: 800 }}>
      <span data-testid="stream-status">{runtime.status}</span>
      <span data-testid="stream-total">{runtime.totalOperations}</span>
      <button type="button" onClick={runtime.nextBeat}>推进增量课程</button>
      <button type="button" onClick={() => runtime.appendEvents([geometryEvents[1]!])}>追加课程步骤</button>
      <OllLessonBoard runtime={runtime} learnerCameraHold />
    </div>
  );
}

function IncrementalReviewRuntimeProbe() {
  const runtime = useOllLessonRuntime({
    source: JSON.stringify(geometryEvents[0]),
    storageKey: "oll-incremental-review-runtime-test",
    incremental: true,
    startAtEnd: true,
  });
  if (!runtime) return null;
  return (
    <div>
      <span data-testid="incremental-review-status">{runtime.status}</span>
      <span data-testid="incremental-review-progress">
        {runtime.cursor}/{runtime.totalOperations}
      </span>
      <span data-testid="incremental-review-playing">
        {String(runtime.playing)}
      </span>
      <button
        type="button"
        onClick={() => runtime.appendEvents(geometryEvents.slice(1, -1))}
      >
        恢复历史课程
      </button>
      <OllLessonBoard runtime={runtime} />
    </div>
  );
}

function ReviewToLiveRuntimeProbe() {
  const [review, setReview] = useState(true);
  const runtime = useOllLessonRuntime({
    source: JSON.stringify(geometryEvents[0]),
    storageKey: "oll-review-to-live-runtime-test",
    incremental: true,
    autoPlay: !review,
    startAtEnd: review,
    narrationTiming: "external",
  });
  if (!runtime) return null;
  return (
    <div>
      <span data-testid="review-to-live-status">{runtime.status}</span>
      <span data-testid="review-to-live-playing">
        {String(runtime.playing)}
      </span>
      <span data-testid="review-to-live-speech">{runtime.activeSpeech}</span>
      <button
        type="button"
        onClick={() => runtime.appendEvents([geometryEvents[1]!])}
      >
        恢复已有步骤
      </button>
      <button type="button" onClick={() => setReview(false)}>
        开始新语音轮次
      </button>
      <button
        type="button"
        onClick={() => runtime.appendEvents([geometryEvents[2]!])}
      >
        追加新课程步骤
      </button>
    </div>
  );
}

function AcceleratedStartupRuntimeProbe({ board = false }: { board?: boolean }) {
  const runtime = useOllLessonRuntime({
    source: geometryLessonSource,
    storageKey: "oll-accelerated-startup-runtime-test",
    autoPlay: true,
    narrationTiming: "external",
    startupSpeed: 6,
    startupNarrationId:
      "lesson-geometry-v2-001:step:establish-task:beat:show-givens-and-goal",
  });
  return (
    <>
      <span data-testid="accelerated-startup-speech">
        {runtime?.activeSpeech ?? ""}
      </span>
      {board && runtime ? <OllLessonBoard runtime={runtime} /> : null}
    </>
  );
}

describe("OLL lesson Runtime integration", () => {
  it.each([["web", true], ["android", false]] as const)("sets the widget policy on %s before rendering", async (platform, enabled) => {
    const policy = vi.spyOn(InfiniteBoardView.prototype, "setSandboxWidgetsEnabled");
    const root = document.documentElement;
    const original = root.dataset.runtimePlatform;
    try {
      root.dataset.runtimePlatform = platform;
      await renderLearning(<RuntimeProbe />);
      await waitFor(() => expect(policy).toHaveBeenCalledWith(enabled));
      expect(policy).not.toHaveBeenCalledWith(!enabled);
    } finally {
      if (original === undefined) delete root.dataset.runtimePlatform;
      else root.dataset.runtimePlatform = original;
    }
  });

  it("keeps widgets off when a Web build mounts inside an Android bridge", async () => {
    vi.stubGlobal("OctosNativeAudio", {});
    const policy = vi.spyOn(InfiniteBoardView.prototype, "setSandboxWidgetsEnabled");
    await renderLearning(<RuntimeProbe />);
    await waitFor(() => expect(policy).toHaveBeenCalledWith(false));
    expect(policy).not.toHaveBeenCalledWith(true);
  });

  it("updates the guest camera floor and insets together when resizing from phone to TV", async () => {
    const observers = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      private callback: () => void;
      constructor(callback: () => void) { this.callback = callback; }
      observe(target: Element) {
        if (target.classList.contains("learning-oll-board")) observers.add(this.callback);
      }
      unobserve() {}
      disconnect() { observers.delete(this.callback); }
    });
    const floor = vi.spyOn(InfiniteBoardView.prototype, "setAutomaticCameraMinimumScale");
    const insets = vi.spyOn(InfiniteBoardView.prototype, "setViewportInsets");
    await renderLearning(<div data-guest-course=""><OllLessonBoard runtime={null} /></div>);
    const board = screen.getByTestId("oll-lesson-board");
    const resize = (width: number, height: number) => {
      Object.defineProperties(board, {
        clientWidth: { value: width, configurable: true },
        clientHeight: { value: height, configurable: true },
      });
      observers.forEach(refresh => refresh());
    };
    resize(844, 390);
    await waitFor(() => expect(insets).toHaveBeenLastCalledWith(expect.objectContaining({ top: 56, bottom: 60 })));
    expect(floor).toHaveBeenLastCalledWith(.45);
    resize(960, 540);
    await waitFor(() => expect(insets).toHaveBeenLastCalledWith(expect.objectContaining({ top: 92, bottom: 120 })));
    expect(floor).toHaveBeenLastCalledWith(.9);
  });

  it("uses compact insets only for an embedded lesson board and keeps workspace toolbar space", async () => {
    const insets = vi.spyOn(InfiniteBoardView.prototype, "setViewportInsets");
    await renderLearning(<><OllLessonBoard embedded runtime={null} /><OllLessonBoard runtime={null} /></>);
    await waitFor(() => {
      expect(insets).toHaveBeenCalledWith(expect.objectContaining({ top: 12, bottom: 12, focusMargin: 24 }));
      expect(insets).toHaveBeenCalledWith(expect.objectContaining({ top: 78, bottom: 180 }));
    });
    await act(async () => undefined);
  });
  it("keeps the loading camera until the new course owns a rendered card", () => {
    const board = {
      nodes: {
        old: { id: "old", region_id: "old-course" },
        firstNew: { id: "firstNew", region_id: "new-course" },
      },
    } as NonNullable<ComponentProps<typeof OllLessonBoard>["runtime"]["board"]>;

    expect(courseHasRenderedBoardNode(
      board,
      ["firstNew", "futureNew"],
      "new-course",
      new Set(["old"]),
    )).toBe(false);
    expect(courseHasRenderedBoardNode(
      board,
      ["firstNew", "futureNew"],
      "new-course",
      new Set(["old", "firstNew"]),
    )).toBe(true);
  });
  it("reports the owning turn after a course frame is rendered", async () => {
    const onCourseRendered = vi.fn();
    await renderLearning(
      <QuestionPlacementProbe
        onPlaceQuestion={vi.fn()}
        onCourseRendered={onCourseRendered}
      />,
    );

    await waitFor(() => expect(onCourseRendered).toHaveBeenCalledWith(
      expect.objectContaining({
        turnId: "lesson-unit-circle-sine-001",
        cursor: expect.any(Number),
        operationType: expect.any(String),
      }),
    ));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
    mountInkRuntimeMock.mockReset();
    selectionContextToPngFileMock.mockClear();
    selectionSnapshotToPngFileMock.mockClear();
    vi.restoreAllMocks();
  });

  it("keeps the lesson visible and retries only a degraded visual component", async () => {
    const onRetry = vi.fn(async () => undefined);
    await renderLearning(<DegradedVisualRuntimeProbe onRetry={onRetry} />);

    expect(await screen.findAllByText("这个互动画面暂时没有生成成功")).toHaveLength(2);
    expect(screen.getByText("展示可旋转的抛物面与水平截面")).toBeTruthy();
    const retry = screen.getByRole("button", { name: tr("只重试这个画面") });
    fireEvent.click(retry);

    await waitFor(() => expect(onRetry).toHaveBeenCalledWith({
      boardId: "degraded-visual-board",
      boardRevision: 1,
      nodeId: "degraded-visual-test:node:paraboloid-scene",
      visualId: "paraboloid-scene",
      surface: "scene3d",
      purpose: "展示可旋转的抛物面与水平截面",
      title: "这个互动画面暂时没有生成成功",
    }));
    expect(
      (await screen.findByRole("button", { name: tr("已发起重试") })).hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByTestId("oll-lesson-board")).toBeTruthy();
  });

  it("keeps a finished course's practice in place, locked, while tasks are closed", async () => {
    const layouts = vi.spyOn(InfiniteBoardView.prototype, "setRegionLayouts");
    function Probe() {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "visible-task-layout", startAtEnd: true });
      const [available, setAvailable] = useState(false);
      if (!runtime) return null;
      const firstStepId = runtime.outline[0]?.steps[0]?.id;
      return <><button onClick={() => setAvailable(value => !value)}>切换练习</button>
        <button onClick={() => { runtime.pause(); if (firstStepId) runtime.playStep(firstStepId); }}>重播</button>
        <OllLessonBoard runtime={{ ...runtime,
          studentTasks: runtime.studentTasks.map(task => ({...task, available})),
        }} /></>;
    }
    await renderLearning(<Probe />);
    const heights = () => {
      const latest = layouts.mock.calls.at(-1)?.[0];
      return Object.values(latest ?? {}).flatMap(region =>
        (region.attachments ?? []).map(attachment => attachment.height));
    };
    // A later lesson closes the practice window after this course ended:
    // the panel keeps its space so the cards below it do not move.
    await waitFor(() => expect(heights()).toEqual([36, 280]));
    const task = () => screen.getByTestId("oll-student-tasks").querySelector("article");
    expect(task()?.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(tr("白板上的课程全部播放完后，就可以继续操作。"))).toBeTruthy();
    fireEvent.click(screen.getByText("切换练习"));
    await waitFor(() => expect(task()?.getAttribute("aria-disabled")).toBeNull());
    expect(heights()).toEqual([36, 280]);
    fireEvent.click(screen.getByText("切换练习"));
    await waitFor(() => expect(task()?.getAttribute("aria-disabled")).toBe("true"));
    expect(heights()).toEqual([36, 280]);
    // Replaying the course rewinds it before its end, so practice waits again.
    fireEvent.click(screen.getByText("重播"));
    await waitFor(() => expect(heights()).toEqual([36]));
    expect(screen.queryByTestId("oll-student-tasks")).toBeNull();
  });

  it("renders inline math in a practice prompt and hint like a board card, not as raw dollars", async () => {
    // A quadratic lesson (2026-11-12) showed "请你把滑块 $a$ 的数值调到 $5$" with its dollars.
    function Probe() {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "inline-math-task", startAtEnd: true });
      if (!runtime) return null;
      return <OllLessonBoard runtime={{ ...runtime,
        studentTasks: runtime.studentTasks.map(task => ({ ...task, available: true,
          prompt: "请你把滑块 $a$ 的数值调到 $5$。", current_hint: "当 $a = 4$ 时再看一次" })),
      }} />;
    }
    await renderLearning(<Probe />);
    const task = await waitFor(() => {
      const article = screen.getByTestId("oll-student-tasks").querySelector("article");
      expect(article?.querySelectorAll(".katex").length).toBe(3);
      return article!;
    });
    expect(task.textContent).not.toContain("$");
    expect(task.textContent).toContain("请你把滑块");
  });

  it("renders inline math in a thinking question and its answer, and keeps a price as text", async () => {
    function Probe() {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "inline-math-reflection", startAtEnd: true });
      if (!runtime) return null;
      const anchor = unitCircleSineLessonSource.split(/\r?\n/).filter(Boolean)
        .map((line) => JSON.parse(line) as CanonicalEvent)
        .flatMap((event) => event.step?.beats ?? [])
        .flatMap((beat) => Object.values(beat.stage).flat())
        .find((action) => action.op === "board.create" && action.node)!.node!.id;
      return <OllLessonBoard runtime={{ ...runtime, reflections: [{ id: "think", anchor, available: true,
        prompt: "如果 $a$ 变成 $0.1$，开口会怎样？一支笔 $5 and a book $10.",
        answer: "当 $a$ 接近 0 时开口变宽。" }] }} />;
    }
    await renderLearning(<Probe />);
    const card = await screen.findByTestId("oll-reflection-card");
    expect(card.querySelectorAll(".katex")).toHaveLength(2);
    expect(card.textContent).toContain("一支笔 $5 and a book $10.");
    fireEvent.click(within(card).getByRole("button", { name: tr("查看答案") }));
    const answer = card.querySelector(".learning-reflection-answer")!;
    expect(answer.querySelectorAll(".katex")).toHaveLength(1);
    expect(answer.textContent).not.toContain("$");
  });

  it("shows a thinking question with no reference answer with nothing to reveal, and asks the teacher only when pressed", async () => {
    const onAsk = vi.fn<(reflection: { topicId: string; reflectionId: string; prompt: string }) => Promise<void>>(async () => {});
    const prompt = "为什么 $a$ 越大，开口越窄？用你自己的话说说。";
    function Probe({ ask, disabled }: { ask?: (reflection: { topicId: string; reflectionId: string; prompt: string }) => Promise<void>; disabled?: boolean }) {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "answer-free-reflection", startAtEnd: true });
      if (!runtime) return null;
      const anchor = unitCircleSineLessonSource.split(/\r?\n/).filter(Boolean)
        .map((line) => JSON.parse(line) as CanonicalEvent)
        .flatMap((event) => event.step?.beats ?? [])
        .flatMap((beat) => Object.values(beat.stage).flat())
        .find((action) => action.op === "board.create" && action.node)!.node!.id;
      return <OllLessonBoard runtime={{ ...runtime, reflections: [{ id: "open", anchor, available: true, prompt }] }}
        onAskReflection={ask} askReflectionDisabled={disabled} />;
    }
    const { rerender } = await renderLearning(<Probe ask={onAsk} />);
    const card = await screen.findByTestId("oll-reflection-card");
    expect(card.querySelectorAll(".katex")).toHaveLength(1);
    // No reveal control, no answer area, no grading: one button, and nothing is asked on display.
    expect(within(card).queryByRole("button", { name: tr("查看答案") })).toBeNull();
    expect(card.querySelector(".learning-reflection-answer")).toBeNull();
    expect(card.querySelector("input")).toBeNull();
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    expect(card.textContent).toContain(tr("先自己想一想，想不通可以请老师讲讲"));
    expect(card.textContent).not.toContain("undefined");
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole("button", { name: tr("请老师讲讲") }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledTimes(1));
    // The card's own lesson and question go with it, not the prompt alone.
    expect(onAsk).toHaveBeenCalledWith({ topicId: expect.any(String), reflectionId: "open", prompt });
    expect(onAsk.mock.calls[0]![0].topicId).toBeTruthy();
    // While the teacher cannot take a question, the button waits; without a teacher to ask, there is no button.
    rerender(<Probe ask={onAsk} disabled />);
    expect(within(await screen.findByTestId("oll-reflection-card")).getByRole<HTMLButtonElement>("button", { name: tr("请老师讲讲") }).disabled).toBe(true);
    rerender(<Probe />);
    const alone = await screen.findByTestId("oll-reflection-card");
    expect(within(alone).queryAllByRole("button")).toHaveLength(0);
    expect(alone.textContent).toContain(tr("先自己想一想"));
  });

  it("tells a queued task to wait for the active practice, not for playback", async () => {
    function Probe() {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "queued-task-message", startAtEnd: true });
      if (!runtime) return null;
      const [task] = runtime.studentTasks;
      if (!task) return null;
      // The practice window is open and an earlier task is the active one.
      return <OllLessonBoard runtime={{ ...runtime,
        studentTasks: [
          { ...task, task_id: "earlier-task", available: true },
          { ...task, available: false },
        ],
      }} />;
    }
    await renderLearning(<Probe />);
    const queued = await waitFor(() => {
      const article = screen.getByTestId("oll-student-tasks").querySelector("article");
      expect(article).toBeTruthy();
      return article!;
    });
    expect(queued.getAttribute("aria-disabled")).toBe("true");
    expect(queued.textContent).toContain(tr("先完成前面的练习，这一题就会开放。"));
    expect(queued.textContent).not.toContain("全部播放完后");
  });

  it("surfaces rejected input and prevents later input from becoming a successful operation", async () => {
    function Probe() {
      const runtime = useOllLessonRuntime({ source: unitCircleSineLessonSource,
        storageKey: "rejected-input-boundary", startAtEnd: true });
      if (!runtime) return null;
      return <>
        <button onClick={() => runtime.handleStudentVariableInput("missing", 1,
          { phase: "start", control: "slider", input: "mouse" })}>非法输入</button>
        <button onClick={() => runtime.handleStudentVariableInput("theta", 2,
          { phase: "start", control: "slider", input: "mouse" })}>后续输入</button>
        <span data-testid="failure">{runtime.failure?.message}</span>
        <span data-testid="operations">{runtime.studentOperations.length}</span>
      </>;
    }
    await renderLearning(<Probe />);
    fireEvent.click(screen.getByText("非法输入"));
    await waitFor(() => expect(screen.getByTestId("failure").textContent).toContain("missing"));
    fireEvent.click(screen.getByText("后续输入"));
    expect(screen.getByTestId("operations").textContent).toBe("0");
  });

  it("includes host controls in collision layout without a composer question region", async () => {
    const setRegionLayouts = vi.spyOn(InfiniteBoardView.prototype, "setRegionLayouts");
    await renderLearning(<PackagedLessonProbe />);
    await waitFor(() => {
      expect(setRegionLayouts).toHaveBeenCalledWith({
        __legacy__: expect.objectContaining({
          x: 20,
          y: 20,
          flow: "teaching",
          attachments: expect.arrayContaining([
            expect.objectContaining({
              anchorNodeIds: [
                "lesson-unit-circle-sine-001:node:unit-circle",
                "lesson-unit-circle-sine-001:node:sine-plot",
              ],
              ownerNodeId: "lesson-unit-circle-sine-001:node:unit-circle",
              width: 360,
            }),
          ]),
        }),
      });
    });
  });

  it("preserves portable course region layout constraints and attachments across multi-topic outlines", async () => {
    const setRegionLayouts = vi.spyOn(InfiniteBoardView.prototype, "setRegionLayouts");
    await renderLearning(<MultiTopicPackagedLessonProbe />);
    await waitFor(() => {
      expect(setRegionLayouts).toHaveBeenCalledWith(expect.objectContaining({
        __legacy__: expect.objectContaining({
          x: 20,
          y: 20,
          flow: "teaching",
          reservedWidth: 1_300,
          attachments: expect.arrayContaining([
            expect.objectContaining({
              anchorNodeIds: [
                "lesson-unit-circle-sine-001:node:unit-circle",
                "lesson-unit-circle-sine-001:node:sine-plot",
              ],
              width: 360,
            }),
          ]),
        }),
      }));
    });
  });

  it("halts playback at the topic boundary when replaying a multi-topic lesson", async () => {
    vi.useFakeTimers();
    try {
      await renderLearning(<MultiTopicReplayProbe />);
      fireEvent.click(screen.getByRole("button", { name: "播放主题一" }));
      expect(screen.getByTestId("current-step").textContent).toBe(
        "lesson-geometry-v2-001:step:establish-task",
      );
      expect(screen.getByTestId("is-playing").textContent).toBe("true");

      act(() => {
        vi.advanceTimersByTime(30_000);
      });

      expect(screen.getByTestId("is-playing").textContent).toBe("false");
      expect(screen.getByTestId("current-step").textContent).toBe(
        "lesson-geometry-v2-001:step:establish-task",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("pins a lesson region to the existing composer question origin", async () => {
    const setRegionLayouts = vi.spyOn(
      InfiniteBoardView.prototype,
      "setRegionLayouts",
    );
    const onPlaceQuestion = vi.fn();
    await renderLearning(
      <QuestionPlacementProbe
        onPlaceQuestion={onPlaceQuestion}
        withCourseRegion
        withTallNarrative
      />,
    );

    await waitFor(() => {
      expect(setRegionLayouts).toHaveBeenCalledWith({
        __legacy__: expect.objectContaining({
          x: 2_694,
          y: 160,
          flow: "teaching",
          reservedWidth: 1_300,
          obstacles: [{
            x: 2_400,
            y: 160,
            width: 270,
            height: 320,
          }],
          attachments: expect.arrayContaining([
            expect.objectContaining({
              anchorNodeId: "lesson-unit-circle-sine-001:node:sine-plot",
              anchorNodeIds: [
                "lesson-unit-circle-sine-001:node:unit-circle",
                "lesson-unit-circle-sine-001:node:sine-plot",
              ],
              width: 360,
            }),
          ]),
        }),
      });
    });
    expect(onPlaceQuestion).not.toHaveBeenCalled();
    const controls = await screen.findByTestId("oll-variable-controls");
    const controlTop = Number.parseFloat(controls.style.top);
    const anchorVisual = document.querySelector<HTMLElement>(
      "[data-id='lesson-unit-circle-sine-001:node:sine-plot']",
    )!;
    const anchorBottom = Number.parseFloat(anchorVisual.style.top)
      + Number.parseFloat(anchorVisual.style.height);
    const lessonBottom = Math.max(...Array.from(
      document.querySelectorAll<HTMLElement>(".board-node"),
    ).map((node) => Number.parseFloat(node.style.top)
      + Number.parseFloat(node.style.height)));
    expect(controlTop).toBeGreaterThanOrEqual(anchorBottom + 42);
    // The taller plot can now be the bottommost lesson node itself.
    // Its attached controls may share the full lesson's bottom boundary.
    expect(controlTop).toBeLessThanOrEqual(lessonBottom + 42);
  });

  it("keeps a selection lesson clear of question cards without reserving source ink", async () => {
    const setRegionLayouts = vi.spyOn(
      InfiniteBoardView.prototype,
      "setRegionLayouts",
    );
    await renderLearning(
      <QuestionPlacementProbe
        onPlaceQuestion={vi.fn()}
        withCourseRegion
        selectionLesson
      />,
    );

    await waitFor(() => expect(setRegionLayouts).toHaveBeenCalledWith({
      __legacy__: expect.objectContaining({
        x: 2_694,
        y: 160,
        obstacles: expect.arrayContaining([{
          x: 2_400,
          y: 160,
          width: 270,
          height: 320,
        }]),
      }),
    }));
    expect(document.querySelector(".learning-whiteboard-question-card"))
      .toBeTruthy();
    expect(document.querySelector(".learning-selection-enhancement")).toBeNull();
  });

  it("keeps wheel zoom available while ink selection owns pointer input", async () => {
    const state: InkRuntimeState = {
      mode: "select",
      component_count: 1,
      selected_count: 0,
      selection_revision: 0,
      document_version: 1,
      saved: true,
    };
    mountInkRuntimeMock.mockImplementation((options) => ({
      ready: Promise.resolve(),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listener(state);
        return () => undefined;
      }),
      setMode: vi.fn((mode: InkMode) => {
        options.board.setInputOwner(mode === "navigate" ? "runtime" : "ink");
      }),
      destroy: vi.fn(() => Promise.resolve()),
    }));
    await renderLearning(<InkRuntimeProbe />);

    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: tr("框选多个笔迹") }));
    const board = screen.getByTestId("oll-lesson-board");
    const world = board.querySelector<HTMLElement>(
      "[data-oll-board-runtime-world]",
    );
    const transformBefore = world?.style.transform;

    fireEvent.wheel(board, { deltaY: -120, clientX: 400, clientY: 300 });

    expect(world?.style.transform).not.toBe(transformBefore);
    expect(board.classList.contains("manual-navigation")).toBe(true);
  });

  it.each(["书写笔迹", "擦除笔迹", "框选多个笔迹"])("returns %s to browsing and hides ink when playback starts", async (tool) => {
    let inkState: InkRuntimeState = {
      mode: "navigate",
      component_count: 1,
      selected_count: 0,
      selection_revision: 0,
      document_version: 1,
      saved: true,
    };
    let emitInkState: ((next: InkRuntimeState) => void) | undefined;
    const cameraListener = vi.fn();
    mountInkRuntimeMock.mockImplementation((options) => {
      options.board.subscribeCamera(cameraListener);
      return {
        ready: Promise.resolve(),
        subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
          emitInkState = listener;
          listener(inkState);
          return () => undefined;
        }),
        setMode: vi.fn((mode: InkMode) => {
          inkState = { ...inkState, mode };
          emitInkState?.(inkState);
        }),
        destroy: vi.fn(() => Promise.resolve()),
      };
    });
    await renderLearning(<InkPlaybackProbe />);
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    const board = screen.getByTestId("oll-lesson-board");
    expect(board.dataset.inkSuspended).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: tool }));
    expect(inkState.mode).not.toBe("navigate");

    fireEvent.click(screen.getByRole("button", { name: "切换播放" }));
    await waitFor(() => expect(board.dataset.inkSuspended).toBe(""));
    expect(inkState.mode).toBe("navigate");
    cameraListener.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "切换播放" }));
    // Check the synchronous resume before another camera frame can arrive.
    expect(board.dataset.inkSuspended).toBeUndefined();
    expect(cameraListener).toHaveBeenCalledOnce();

    // An explicit tool choice remains available while a lesson is running.
    fireEvent.click(screen.getByRole("button", { name: "切换播放" }));
    await waitFor(() => expect(board.dataset.inkSuspended).toBe(""));
    act(() => {
      emitInkState?.({ ...inkState, mode: "draw" });
    });
    await waitFor(() => expect(board.dataset.inkSuspended).toBeUndefined());
    fireEvent.click(screen.getByRole("button", { name: "切换播放" }));
    fireEvent.click(screen.getByRole("button", { name: "切换播放" }));
    await waitFor(() => expect(board.dataset.inkSuspended).toBe(""));
    expect(inkState.mode).toBe("navigate");
  });

  it("reserves a new course area before its loading state renders", async () => {
    const onPlaceQuestion = vi.fn();
    await renderLearning(
      <QuestionPlacementProbe
        onPlaceQuestion={onPlaceQuestion}
        pending
        showLoading={false}
      />,
    );

    await waitFor(() => expect(onPlaceQuestion).toHaveBeenCalled());
    const oldLessonRight = Math.max(...Array.from(
      document.querySelectorAll<HTMLElement>(".board-node"),
    ).map((node) => Number.parseFloat(node.style.left)
      + Number.parseFloat(node.style.width)));
    const position = onPlaceQuestion.mock.calls[0]?.[1] as { x: number; y: number };
    expect(position.x).toBeGreaterThanOrEqual(oldLessonRight + 180);
    expect(position.y).toBe(90);
  });

  it.each([460, 160, 0, -240])(
    "anchors a selection lesson at y=%s without avoiding unrelated ink",
    async (selectionTop) => {
      const selectedInk = { x: 2_040, y: selectionTop, width: 240, height: 120 };
      const otherInk = { x: 4_000, y: -1_000, width: 200, height: 100 };
      const state: InkRuntimeState = {
        mode: "select",
        component_count: 2,
        selected_count: 1,
        selection_revision: 1,
        content_bounds_list: [selectedInk, otherInk],
        document_version: 2,
        saved: true,
      };
      mountInkRuntimeMock.mockReturnValue({
        ready: Promise.resolve(),
        subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
          listener(state);
          return () => undefined;
        }),
        setMode: vi.fn(),
        destroy: vi.fn(() => Promise.resolve()),
      });
      const onPlaceQuestion = vi.fn();
      await renderLearning(
        <QuestionPlacementProbe
          inkSessionId="selection-question-placement-ink"
          onPlaceQuestion={onPlaceQuestion}
          pending
          selectionLesson
          selectionTop={selectionTop}
        />,
      );

      await waitFor(() => expect(onPlaceQuestion).toHaveBeenCalled());
      const oldLessonRight = Math.max(...Array.from(
        document.querySelectorAll<HTMLElement>(".board-node"),
      ).map((node) => Number.parseFloat(node.style.left)
        + Number.parseFloat(node.style.width)));
      const position = onPlaceQuestion.mock.calls.at(-1)?.[1];
      expect(position.y).toBe(selectionTop);
      expect(position.x).toBe(Math.max(oldLessonRight, selectedInk.x + selectedInk.width) + 180);
      expect(position.x).toBeLessThan(otherInk.x);
    },
  );

  it.each(["selection", "composer"] as const)(
    "places a first %s course beside its referenced selection on an otherwise empty board",
    async (selectionOrigin) => {
      const onPlaceQuestion = vi.fn();
      await renderLearning(
        <QuestionPlacementProbe
          onPlaceQuestion={onPlaceQuestion}
          pending
          showLoading={false}
          selectionLesson
          selectionOrigin={selectionOrigin}
          selectionTop={-240}
          emptyBoard
        />,
      );

      await waitFor(() => expect(onPlaceQuestion).toHaveBeenCalled());
      // The selected source ends at x=2280. No ink-runtime subscription is
      // needed: the immutable question reference supplies this placement.
      expect(onPlaceQuestion.mock.calls.at(-1)?.[1]).toEqual({
        x: 2_280 + 180,
        y: -240,
      });
    },
  );

  it("restores a missing historical question beside its existing course", async () => {
    const onPlaceQuestion = vi.fn();
    await renderLearning(
      <QuestionPlacementProbe
        onPlaceQuestion={onPlaceQuestion}
        recovered
      />,
    );

    await waitFor(() => expect(onPlaceQuestion).toHaveBeenCalled());
    const lessonLeft = Math.min(...Array.from(
      document.querySelectorAll<HTMLElement>(".board-node"),
    ).map((node) => Number.parseFloat(node.style.left)));
    const position = onPlaceQuestion.mock.calls[0]?.[1] as { x: number; y: number };
    expect(position.x + 294).toBe(lessonLeft);
  });

  it("focuses a new question and loading block once without reclaiming the camera", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<PendingQuestionFocusProbe />);

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledWith({
      x: 2_400,
      y: 160,
      width: 654,
      height: 194,
    }, { exclusive: true, framing: "content" }));
    expect(focusWorldRect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "更新旁边界面" }));
    await act(async () => undefined);
    expect(focusWorldRect).toHaveBeenCalledTimes(1);
  });

  it("focuses the complete course footprint before loading UI catches up", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<PendingQuestionFocusProbe showLoading={false} />);

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledWith({
      x: 2_400,
      y: 160,
      width: 654,
      height: 220,
    }, { exclusive: true, framing: "content" }));
  });

  it("ignores a previous course focus while a new course is loading", async () => {
    const focusTargets = vi.spyOn(InfiniteBoardView.prototype, "focusTargets");
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<PendingQuestionFocusProbe />);

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledWith({
      x: 2_400,
      y: 160,
      width: 654,
      height: 194,
    }, { exclusive: true, framing: "content" }));
    focusTargets.mockClear();
    fireEvent.click(screen.getByRole("button", {
      name: "模拟旧课程晚到的聚焦",
    }));
    await act(async () => undefined);

    expect(focusTargets).not.toHaveBeenCalled();
  });

  it("does not release the loading camera before the first new course card renders", async () => {
    const releaseHostCamera = vi.spyOn(
      InfiniteBoardView.prototype,
      "releaseHostCamera",
    );
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<NewCourseNodeHandoffProbe />);

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalled());
    expect(releaseHostCamera).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", {
      name: "显示新课程第一张卡片",
    }));
    await waitFor(() => expect(releaseHostCamera).toHaveBeenCalledTimes(1));
  });

  it("switches the Runtime camera boundary to the new course before rendering its first card", async () => {
    const setActiveRegion = vi.spyOn(
      InfiniteBoardView.prototype,
      "setActiveRegion",
    );
    await renderLearning(<NewCourseNodeHandoffProbe />);

    fireEvent.click(screen.getByRole("button", {
      name: "显示新课程第一张卡片",
    }));
    await waitFor(() => expect(setActiveRegion).toHaveBeenCalledWith(
      "new-course-topic",
    ));
  });

  it("ends inside the current course region instead of fitting every course", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));
    const options = focusWorldRect.mock.calls[0]?.[1];
    expect(options).toMatchObject({
      exclusive: true,
      framing: "course",
    });
    const bounds = focusWorldRect.mock.calls[0]?.[0];
    expect(bounds!.x).toBeGreaterThan(2_000);
    expect(bounds!.y).toBeGreaterThanOrEqual(180);
    expect(bounds!.width).toBeLessThan(2_000);
    // The course cards travel with the frame so floating UI is checked
    // against them rather than the empty corners of their bounds.
    expect(options!.parts!.length).toBeGreaterThan(1);
    for (const part of options!.parts!) {
      expect(part.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(part.x + part.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + .001);
    }

    fireEvent.click(screen.getByRole("button", { name: "更新结束界面" }));
    await act(async () => undefined);
    expect(focusWorldRect).toHaveBeenCalledTimes(1);
  });

  it("reserves the final course viewport before placing the next course", async () => {
    const focusedViewport = {
      x: 1_760,
      y: -320,
      width: 4_140,
      height: 2_245,
    };
    vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect")
      .mockReturnValue(focusedViewport);
    const onUpdateCourseRegion = vi.fn();
    await renderLearning(<CompletedCourseFocusProbe
      onUpdateCourseRegion={onUpdateCourseRegion}
    />);

    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));

    await waitFor(() => expect(onUpdateCourseRegion).toHaveBeenCalledWith(
      "current-course",
      { bounds: focusedViewport },
    ));
  });

  it("uses one course-end camera request when an after-lesson task appears", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe taskAppearsAtEnd />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));

    expect(await screen.findByTestId("oll-student-tasks")).toBeTruthy();
    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));
    const bounds = focusWorldRect.mock.calls[0]?.[0];
    expect(bounds!.x).toBeGreaterThan(2_000);
    expect(bounds!.width).toBeLessThan(2_000);

    // The task-availability effect runs at the same boundary. It must not
    // schedule a second, later camera move that overwrites the course target.
    await act(async () => undefined);
    expect(focusWorldRect).toHaveBeenCalledTimes(1);
  });

  it("does not run restore focus after naturally completing the same course", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe completesAtEnd />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));
    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "更新结束界面" }));
    await act(async () => undefined);
    expect(focusWorldRect).toHaveBeenCalledTimes(1);
  });

  it("keeps the completed-course camera when a later OLL operation requests another focus", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe legacyNodeMetadata />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));
    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));
    const world = document.querySelector<HTMLElement>(
      "[data-oll-board-runtime-world]",
    )!;
    const completedCourseTransform = world.style.transform;

    fireEvent.click(screen.getByRole("button", {
      name: "模拟结束后晚到的板书操作",
    }));
    await act(async () => undefined);

    expect(world.style.transform).toBe(completedCourseTransform);
  });

  it("uses Step-owned nodes when older cards share legacy region metadata", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe legacyNodeMetadata />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));
    const bounds = focusWorldRect.mock.calls[0]?.[0];
    const currentNodes = Array.from(document.querySelectorAll<HTMLElement>(
      ".board-node[data-id]:not([data-id='old-course-node'])",
    ));
    const currentLeft = Math.min(...currentNodes.map((node) =>
      Number.parseFloat(node.style.left)));
    const currentRight = Math.max(...currentNodes.map((node) =>
      Number.parseFloat(node.style.left) + Number.parseFloat(node.style.width)));
    expect(bounds!.x).toBe(currentLeft);
    expect(bounds!.width).toBe(currentRight - currentLeft);
  });

  it("focuses the explicitly replayed course instead of the whole restored board", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe legacyNodeMetadata />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", {
      name: "从目录重播当前课程",
    }));

    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));
    const bounds = focusWorldRect.mock.calls[0]?.[0];
    const currentNodes = Array.from(document.querySelectorAll<HTMLElement>(
      ".board-node[data-id]:not([data-id='old-course-node'])",
    ));
    const currentLeft = Math.min(...currentNodes.map((node) =>
      Number.parseFloat(node.style.left)));
    const currentRight = Math.max(...currentNodes.map((node) =>
      Number.parseFloat(node.style.left) + Number.parseFloat(node.style.width)));
    expect(bounds!.x).toBe(currentLeft);
    expect(bounds!.width).toBe(currentRight - currentLeft);
  });

  it("restores a completed multi-course board to its last course once", async () => {
    const focusWorldRect = vi.spyOn(InfiniteBoardView.prototype, "focusWorldRect");
    await renderLearning(<CompletedCourseFocusProbe restored />);

    await act(async () => undefined);
    focusWorldRect.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "结束当前课程" }));
    await waitFor(() => expect(focusWorldRect).toHaveBeenCalledTimes(1));

    const bounds = focusWorldRect.mock.calls[0]?.[0];
    expect(bounds!.x).toBeGreaterThan(2_000);
    expect(bounds!.width).toBeLessThan(2_000);

    fireEvent.click(screen.getByRole("button", { name: "更新结束界面" }));
    await act(async () => undefined);

    expect(focusWorldRect).toHaveBeenCalledTimes(1);
  });

  it.each([0, 1])("places a composer lesson independently of %s restored ink components", async (componentCount) => {
    const inkBounds = { x: -1_000, y: -1_000, width: 40_000, height: 40_000 };
    const state: InkRuntimeState = {
      mode: "navigate", component_count: componentCount, selected_count: 0,
      selection_revision: 0, content_bounds: componentCount ? inkBounds : undefined,
      document_version: 2, saved: true,
    };
    mountInkRuntimeMock.mockReturnValue({
      ready: Promise.resolve(),
      subscribe: (listener: (next: InkRuntimeState) => void) => { listener(state); return () => undefined; },
      setMode: vi.fn(), destroy: vi.fn(() => Promise.resolve()),
    });
    const onPlaceQuestion = vi.fn();
    await renderLearning(<QuestionPlacementProbe inkSessionId="question-placement-ink" onPlaceQuestion={onPlaceQuestion} pending />);
    await waitFor(() => expect(onPlaceQuestion).toHaveBeenCalled());
    const oldLessonRight = Math.max(...Array.from(document.querySelectorAll<HTMLElement>(".board-node"))
      .map(node => Number.parseFloat(node.style.left) + Number.parseFloat(node.style.width)));
    expect(onPlaceQuestion.mock.calls.at(-1)?.[1]).toEqual({x: oldLessonRight + 180, y: 90});
  });

  it.each([20, 20_000])("does not pin cards or reserve ink at x=%s during writing, selection or erasing", async (x) => {
    const setRegionLayouts = vi.spyOn(InfiniteBoardView.prototype, "setRegionLayouts");
    const bounds = { x, y: 100, width: 200, height: 100 };
    let emit: (state: InkRuntimeState) => void = () => undefined;
    const state: InkRuntimeState = {
      mode: "navigate", component_count: 0, selected_count: 0,
      selection_revision: 0, document_version: 1, saved: true,
    };
    mountInkRuntimeMock.mockReturnValue({
      ready: Promise.resolve(),
      subscribe: (listener: typeof emit) => { emit = listener; listener(state); return () => undefined; },
      setMode: vi.fn(), destroy: vi.fn(() => Promise.resolve()),
    });
    await renderLearning(<InkRuntimeProbe />);
    await waitFor(() => expect(setRegionLayouts).toHaveBeenCalled());
    const positions = () => [...document.querySelectorAll<HTMLElement>(".board-node")]
      .map(node => [node.dataset.id, node.style.left, node.style.top]);
    const before = positions();
    for (const update of [
      { component_count: 1, content_bounds: bounds, document_version: 2 },
      { component_count: 1, content_bounds: bounds, selected_count: 1, selection_revision: 1 },
      { component_count: 0, content_bounds: undefined, document_version: 3 },
    ]) {
      act(() => emit({ ...state, ...update }));
      await act(async () => undefined);
      expect(positions()).toEqual(before);
      for (const [regions] of setRegionLayouts.mock.calls) {
        for (const region of Object.values(regions)) {
          expect(region.pinned).toBeUndefined();
          expect(region.obstacles ?? []).not.toContainEqual(bounds);
        }
      }
    }
  });

  it("switches board controls without replacing the board, ink editor, camera, or playback", async () => {
    setLocale("zh-CN", false);
    const state: InkRuntimeState = { mode: "navigate", component_count: 2, selected_count: 0, selection_revision: 0, document_version: 7, saved: true };
    const ink = { ready: Promise.resolve(), subscribe: (listener: (state: InkRuntimeState) => void) => { listener(state); return () => undefined; }, setMode: vi.fn(), setLocale: vi.fn(), destroy: vi.fn(async () => {}) };
    mountInkRuntimeMock.mockReturnValue(ink);
    const boardLocale = vi.spyOn(InfiniteBoardView.prototype, "setLocale");
    await renderLearning(<QuestionPlacementProbe inkSessionId="locale-preservation" onPlaceQuestion={vi.fn()} />);
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    await waitFor(() => expect(document.querySelectorAll(".board-node").length).toBeGreaterThan(0));
    const nodes = [...document.querySelectorAll(".board-node")];
    expect(nodes.length).toBeGreaterThan(0);
    const calls = boardLocale.mock.calls.length;
    act(() => setLocale("en-US", false));
    await waitFor(() => expect(boardLocale.mock.calls.length).toBeGreaterThan(calls));
    expect(ink.setLocale).toHaveBeenLastCalledWith("en-US");
    expect(mountInkRuntimeMock).toHaveBeenCalledOnce();
    expect(ink.destroy).not.toHaveBeenCalled();
    expect([...document.querySelectorAll(".board-node")]).toEqual(nodes);
    act(() => setLocale("zh-CN", false));
  });

  it.each(["untouched", "edited", "pointer down"])("closes an editor during hydration safely (%s)", async condition => {
    const closing = new Set<Promise<void>>();
    let restore!: () => void;
    const load = () => new Promise<null>(resolve => { restore = () => resolve(null); });
    const flushed = vi.fn();
    const aborted = vi.fn();
    mountInkRuntimeMock.mockImplementation(({ store, storageKey }: { store: InkDocumentStore; storageKey: string }) => {
      const ready = Promise.resolve(store.load(storageKey));
      return {
        ready, state: { saved: condition !== "edited", content_revision: condition === "edited" ? 1 : 0 },
        selectionDrag: undefined, activePointers: new Map(condition === "pointer down" ? [[1, {}]] : []),
        nativeInkPointers: new Map(), nativeDomPointers: new Map(),
        subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(),
        destroy: () => ready.then(flushed, aborted),
      };
    });
    const view = await renderLearning(<OllLessonBoard inkSessionId="hydrating" closingInk={closing}
      inkStore={{ load, save: vi.fn() }} />);
    await act(async () => view.unmount());
    if (condition === "untouched") {
      expect(aborted).toHaveBeenCalledWith(expect.objectContaining({ name: "AbortError" }));
      expect(closing.size).toBe(0);
    } else {
      expect(aborted).not.toHaveBeenCalled();
      expect(closing.size).toBe(1);
    }
    restore();
    await Promise.all(closing);
    expect(flushed).toHaveBeenCalledTimes(condition === "untouched" ? 0 : 1);
  });

  it("saves no ink on leaving until the saved ink is back", async () => {
    let restore!: () => void;
    const ink = {
      ready: new Promise<void>((resolve) => { restore = resolve; }),
      state: { saved: true }, selectionDrag: undefined, activePointers: new Map(), nativeInkPointers: new Map(), nativeDomPointers: new Map(),
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), setPenWidth: vi.fn(),
      saveNow: vi.fn(async () => null), destroy: vi.fn(() => Promise.resolve()),
    };
    mountInkRuntimeMock.mockReturnValue(ink);
    let saveInk: (() => Promise<void>) | null = null;
    await renderLearning(<InkRuntimeProbe onInkSaveHandlerChange={(handler) => { saveInk = handler; }} />);
    await waitFor(() => expect(saveInk).not.toBeNull());
    await act(async () => saveInk?.());
    expect(ink.saveNow).not.toHaveBeenCalled();
    await act(async () => restore());
    await act(async () => saveInk?.());
    expect(ink.saveNow).not.toHaveBeenCalled();
    ink.state.saved = false;
    ink.saveNow.mockImplementationOnce(async () => { ink.state.saved = true; return null; });
    await act(async () => saveInk?.());
    expect(ink.saveNow).toHaveBeenCalledOnce();
  });

  it.each([
    { strict: false, written: false },
    { strict: true, written: false },
    { strict: true, written: true },
  ])("rearms uninterrupted double Replay and waits for closing ink (StrictMode=$strict, intermediate ink=$written)", async ({ strict, written }) => {
    const id = `board-${strict}-${written}`;
    const replay = createInkReplay(id);
    const completed = vi.fn();
    const merged = vi.fn();
    let close!: () => void;
    const closing = new Promise<void>(resolve => { close = resolve; });
    const first = `octos-learning-ink:v1:${id}:replay:1`;
    mountInkRuntimeMock.mockImplementation(({ storageKey }) => ({
      ready: Promise.resolve(), state: { saved: true },
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), setPenWidth: vi.fn(),
      destroy: async () => {
        if (storageKey !== first) return;
        await closing;
        if (written) localStorage.setItem(first, "saved");
      },
      mergeSavedDocument: async (key: string) => { merged(storageKey, key); },
    }));
    function Probe({ playing, target, source }: ReturnType<typeof replay.snapshot> & { playing: boolean }) {
      const runtime = useOllLessonRuntime({ source: twoPointsSource, storageKey: "double-replay", startAtEnd: true });
      return runtime && <OllLessonBoard runtime={{ ...runtime, playing, deliverySettled: !playing }}
        inkSessionId={target} inkMergeSourceSessionId={source ?? undefined}
        mergeInkSources={replay.mergeSources} onInkMergeComplete={completed} />;
    }
    const view = await renderLearning(<Probe {...replay.snapshot()} playing />, { reactStrictMode: strict });
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalled());
    for (const run of [1, 2]) {
      const next = replay.begin();
      expect(next).toEqual({ target: `${id}:replay:${run}`, source: id });
      view.rerender(<Probe {...next} playing />);
      await waitFor(() => expect(mountInkRuntimeMock.mock.lastCall![0].storageKey).toBe("octos-learning-ink:v1:" + next.target));
    }
    await act(async () => view.rerender(<Probe {...replay.snapshot()} playing={false} />));
    expect(merged).not.toHaveBeenCalled();
    expect(completed).not.toHaveBeenCalled();
    await act(async () => close());
    const target = `octos-learning-ink:v1:${id}:replay:2`;
    await waitFor(() => expect(completed).toHaveBeenCalledOnce());
    expect(completed).toHaveBeenCalledWith(id, `${id}:replay:2`);
    expect(merged.mock.calls).toEqual([
      ...(written ? [[target, first]] : []),
      [target, `octos-learning-ink:v1:${id}`],
    ]);
    expect(localStorage.getItem(`octos-learning-ink-cumulative-run:v2:${id}`)).toBe("2");
  });

  it("keeps board nodes on replay and isolates undo and delayed merges by document", async () => {
    const completed = vi.fn();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const editors = Array.from({ length: 3 }, () => ({
      ready: Promise.resolve(), state: { saved: true },
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), setPenWidth: vi.fn(),
      undo: vi.fn(), destroy: vi.fn(async () => {}), mergeSavedDocument: vi.fn(async () => {}),
    }));
    editors[1]!.mergeSavedDocument.mockReturnValueOnce(pending);
    for (const editor of editors) mountInkRuntimeMock.mockReturnValueOnce(editor);
    function Probe({ run, playing }: { run: number; playing: boolean }) {
      const runtime = useOllLessonRuntime({ source: twoPointsSource, storageKey: "ink-review", startAtEnd: true });
      return runtime && <OllLessonBoard runtime={{ ...runtime, playing, deliverySettled: !playing }}
        inkSessionId={run ? "board:replay:" + run : "board"} inkMergeSourceSessionId={run ? "board" : undefined}
        onInkMergeComplete={completed} />;
    }
    const view = await renderLearning(<Probe run={0} playing={false} />);
    const card = () => view.container.querySelector(".board-node");
    await waitFor(() => expect(card()).toBeTruthy());
    const original = card();
    for (const run of [1, 2]) {
      view.rerender(<Probe run={run} playing />);
      await waitFor(() => expect(editors[run - 1]!.destroy).toHaveBeenCalledOnce());
      expect(card()).toBe(original);
      expect(mountInkRuntimeMock.mock.calls[run]![0]).toMatchObject({
        storageKey: "octos-learning-ink:v1:board:replay:" + run,
        documentId: "learning-session:board:replay:" + run + ":student-ink",
      });
      expect(editors[run]!.mergeSavedDocument).not.toHaveBeenCalled();
      view.rerender(<Probe run={run} playing={false} />);
      await waitFor(() => expect(editors[run]!.mergeSavedDocument).toHaveBeenCalledWith(
        "octos-learning-ink:v1:board", "learning-session:board:student-ink",
      ));
      fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      expect(editors[run]!.undo).toHaveBeenCalledOnce();
    }
    await act(async () => finish());
    expect(editors[0]!.undo).not.toHaveBeenCalled();
    expect(completed).toHaveBeenCalledOnce();
    expect(completed).toHaveBeenCalledWith("board", "board:replay:2");
  });

  it("awaits the replaced editor's final save when a replay starts during exit paint", async () => {
    let painted!: () => void, close!: () => void;
    const paintDelay = new Promise<void>(resolve => { painted = resolve; });
    const closing = new Promise<void>(resolve => { close = resolve; });
    const frame = vi.spyOn(paint, "afterPaint").mockReturnValueOnce(paintDelay);
    const first = {
      ready: Promise.resolve(), state: { saved: false },
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), setPenWidth: vi.fn(),
      saveNow: vi.fn(), destroy: vi.fn(() => closing),
    };
    const second = { ...first, state: { saved: false }, saveNow: vi.fn(), destroy: vi.fn(async () => {}) };
    second.saveNow.mockImplementation(async () => { second.state.saved = true; });
    mountInkRuntimeMock.mockReturnValueOnce(first).mockReturnValue(second);
    const register = vi.fn();
    const view = await renderLearning(<InkRuntimeProbe onInkSaveHandlerChange={register} />);
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    const left = vi.fn();
    const exit = register.mock.lastCall![0]().then(left);
    expect(frame).toHaveBeenCalledOnce();
    view.rerender(<InkRuntimeProbe session="replay" onInkSaveHandlerChange={register} />);
    expect(first.destroy).toHaveBeenCalledOnce();
    await act(async () => painted());
    expect(left).not.toHaveBeenCalled();
    expect(first.saveNow).not.toHaveBeenCalled();
    await act(async () => { close(); await exit; });
    expect(second.saveNow).toHaveBeenCalledOnce();
    expect(left).toHaveBeenCalledOnce();
  });

  it.each(["selection", "native"])("settles %s input even when the last document revision is saved", async kind => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const ink = {
      ready: Promise.resolve(), state: { saved: true }, activePointers: new Map(), nativeDomPointers: new Map(),
      selectionDrag: kind === "selection" ? {} : undefined,
      nativeInkPointers: kind === "native" ? new Map([[1, {}]]) : new Map(),
      nativeInkBridge: {},
      nativeInkPresses: { down: new Map(), presses: [] },
      subscribe: () => () => undefined, setMode: vi.fn(), setLocale: vi.fn(), setPenWidth: vi.fn(),
      saveNow: vi.fn(() => kind === "selection" ? pending : Promise.resolve()), destroy: vi.fn(async () => {}),
    };
    mountInkRuntimeMock.mockReturnValue(ink);
    const register = vi.fn();
    await renderLearning(<InkRuntimeProbe onInkSaveHandlerChange={register} />);
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    const left = vi.fn();
    const exit = register.mock.lastCall![0]().then(left);
    await waitFor(() => expect(ink.saveNow).toHaveBeenCalledOnce());
    expect(left).not.toHaveBeenCalled();
    ink.nativeInkPointers.clear();
    finish();
    await exit;
    expect(ink.saveNow).toHaveBeenCalledTimes(kind === "selection" ? 1 : 2);
    expect(left).toHaveBeenCalledOnce();
  });

  async function nativeInkExit({ withWritingZone = false } = {}) {
    // Keep OLL's DOM listeners, press matching and native stroke commit. Stub
    // the canvas editor and record which commits each exit snapshot includes.
    vi.stubGlobal("OctosNativeInk", { configure: vi.fn(), acknowledge: vi.fn() });
    const dispatch = vi.fn();
    const editor = {
      dispatch, remove: vi.fn(), localization: {},
      image: { addComponent: (stroke: unknown) => stroke, getAllComponents: () => [] },
      toolController: { getMatchingTools: () => [{ setEnabled: vi.fn(), setThickness: vi.fn(), getThickness: () => 2 }] },
    };
    const prototype = InkRuntime.prototype as unknown as {
      prepareEditor(): void;
      syncEditorCamera(): void;
      restoreSavedDocument(): Promise<void>;
    };
    vi.spyOn(InkRuntime as unknown as { createEditor(): typeof editor }, "createEditor").mockReturnValue(editor);
    vi.spyOn(prototype, "prepareEditor").mockImplementation(() => {});
    vi.spyOn(prototype, "syncEditorCamera").mockImplementation(() => {});
    vi.spyOn(prototype, "restoreSavedDocument").mockResolvedValue();
    const snapshots: number[] = [];
    mountInkRuntimeMock.mockImplementation(options => {
      const ink = InkRuntime.mount(withWritingZone ? {
        ...options, inkZones: () => [{ left: 0, top: 0, right: 1200, bottom: 800 }],
      } : options);
      vi.spyOn(ink, "saveNow").mockImplementation(async () => {
        snapshots.push(dispatch.mock.calls.length);
        return null;
      });
      return ink;
    });
    const register = vi.fn();
    await renderLearning(<InkRuntimeProbe onInkSaveHandlerChange={register} />);
    const ink = mountInkRuntimeMock.mock.results[0].value;
    await act(async () => ink.setMode("draw"));
    const viewport = mountInkRuntimeMock.mock.calls[0][0].viewport;
    const clock = { now: 1000 };
    vi.spyOn(performance, "now").mockImplementation(() => clock.now);
    vi.spyOn(paint, "afterPaint").mockImplementation(async () => { clock.now += 16; });
    const touch = (type: "pointerdown" | "pointerup", pointerId: number, isPrimary = pointerId === 1) => {
      const event = new MouseEvent(type, { clientX: isPrimary ? 100 : 200, clientY: 100 });
      Object.defineProperty(event, "timeStamp", { value: clock.now });
      viewport.dispatchEvent(Object.assign(event, { pointerId, pointerType: "touch", isPrimary }));
    };
    const native = (action: "down" | "up") => {
      (window as unknown as { __octosNativeInkBatch(batch: unknown): void }).__octosNativeInkBatch({
        action, pointerId: 1, points: [{ x: action === "down" ? 100 : 120, y: 100 }],
      });
    };
    return { ink, touch, native, clock, dispatch, snapshots, exit: register.mock.lastCall![0] as () => Promise<void> };
  }

  it.each([200, 0])("saves a native stroke delivered 48 ms after a %i ms primary press lifts", async duration => {
    const { touch, native, clock, snapshots, exit } = await nativeInkExit();
    touch("pointerdown", 1);
    clock.now += duration;
    touch("pointerup", 1);
    const start = clock.now;
    vi.mocked(paint.afterPaint).mockImplementation(async () => {
      clock.now += 16;
      if (clock.now - start === 48) native("down");
      if (clock.now - start === 64) native("up");
    });
    await exit();
    expect(snapshots).toEqual([0, 1]);
    expect(clock.now - start).toBe(64);
  });

  it("lets Home exit twice without waiting once a new primary stroke recovers a missed DOM pointer-up", async () => {
    const { ink, touch, native, clock, dispatch, exit } = await nativeInkExit({ withWritingZone: true });
    touch("pointerdown", 1);
    native("down");
    native("up");
    // The next primary contact clears OLL's live DOM pointer but not its press history.
    touch("pointerdown", 2, true);
    native("down");
    touch("pointerup", 2, true);
    native("up");
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(ink.nativeInkPresses.down.get(1)).toMatchObject({ ink: true });
    expect(ink.nativeInkPresses.presses).toEqual([]);
    expect(ink.nativeDomPointers.size).toBe(0);
    for (let attempt = 0; attempt < 2; attempt++) {
      const start = clock.now;
      await expect(exit()).resolves.toBeUndefined();
      expect(clock.now - start).toBeLessThanOrEqual(16);
    }
  });

  it.each([0, 500])("lets Home exit twice %i ms after Android ignores a second finger during a native stroke", async age => {
    const { ink, touch, native, clock, snapshots, exit } = await nativeInkExit();
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    touch("pointerdown", 1);
    native("down");
    touch("pointerdown", 2);
    touch("pointerup", 2);
    touch("pointerup", 1);
    native("up");
    expect(ink.nativeInkPresses.presses).toMatchObject([{ pointerId: 2, ink: true }]);
    expect([ink.nativeDomPointers, ink.activePointers, ink.nativeInkPointers, ink.nativeInkPresses.down]
      .map(pointers => pointers.size)).toEqual([0, 0, 0, 0]);
    clock.now += age;
    const start = clock.now;
    await expect(exit()).resolves.toBeUndefined();
    // One paint before saving, then the full delivery grace rounded up to a frame.
    expect(clock.now - start).toBe(16 + Math.ceil(150 / 16) * 16);
    expect(snapshots.at(-1)).toBe(1);
    const retry = clock.now;
    await expect(exit()).resolves.toBeUndefined();
    expect(clock.now - retry).toBeLessThanOrEqual(16);
    expect(alert).not.toHaveBeenCalled();
  });

  it("saves both strokes when a fresh primary press lifts during a second finger's exit grace period", async () => {
    const { ink, touch, native, clock, snapshots, exit } = await nativeInkExit();
    touch("pointerdown", 1);
    native("down");
    touch("pointerdown", 2);
    touch("pointerup", 2);
    touch("pointerup", 1);
    native("up");
    expect(ink.nativeInkPresses.presses).toMatchObject([{ pointerId: 2, ink: true }]);

    const start = clock.now;
    vi.mocked(paint.afterPaint).mockImplementation(async () => {
      clock.now += 10;
      // The entire new press happens between paints, before the old deadline.
      if (clock.now - start === 140) {
        touch("pointerdown", 1);
        touch("pointerup", 1);
      }
      if (clock.now - start === 190) {
        native("down");
        native("up");
      }
    });
    await exit();
    expect(snapshots).toEqual([1, 2]);
    expect(clock.now - start).toBe(190);
  });

  it("rejects Home after two seconds if the native pointer is still held down", async () => {
    const { touch, native, clock, exit } = await nativeInkExit();
    touch("pointerdown", 1);
    native("down");
    const start = clock.now;
    await expect(exit()).rejects.toThrow("Ink input still active");
    expect(clock.now - start).toBe(16 + 2000);
  });

  it("mounts writing as a persistent whiteboard capability", async () => {
    const listeners = new Set<(state: InkRuntimeState) => void>();
    let state: InkRuntimeState & { pen_color: string; selection_color: string | null } = {
      mode: "navigate",
      component_count: 2,
      selected_count: 0,
      pen_color: "#176b62",
      selection_color: null,
      selection_revision: 0,
      document_version: 3,
      saved: true,
    };
    const ink = {
      options: { style: { penColor: "#176b62" } },
      ready: Promise.resolve(),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn((mode: InkMode) => {
        state = { ...state, mode };
        listeners.forEach((listener) => listener(state));
      }),
      selectAll: vi.fn(() => {
        state = { ...state, selected_count: 2, selection_color: "#176b62" };
        listeners.forEach((listener) => listener(state));
      }),
      setPenColor: vi.fn(function (
        this: { options: { style: { penColor: string } } },
        color: string,
      ) {
        // The real Runtime method reads `this.options.style`. Keeping that
        // contract in the mock catches accidentally detached method calls.
        this.options.style.penColor = color;
        state = { ...state, pen_color: color };
        listeners.forEach((listener) => listener(state));
      }),
      setPenWidth: vi.fn(),
      setSelectionColor: vi.fn((color: string) => {
        state = { ...state, selection_color: color };
        listeners.forEach((listener) => listener(state));
      }),
      undo: vi.fn(),
      redo: vi.fn(),
      saveNow: vi.fn(async () => null),
      destroy: vi.fn(() => Promise.resolve()),
    };
    mountInkRuntimeMock.mockReturnValue(ink);

    const onInkActivity = vi.fn();
    let saveInk: (() => Promise<void>) | null = null;
    await renderLearning(
      <InkRuntimeProbe
        onInkActivity={onInkActivity}
        onInkSaveHandlerChange={(handler) => { saveInk = handler; }}
      />,
    );

    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    expect(document.querySelector(".learning-selection-enhancement-layer")
      ?.getAttribute("data-oll-ink-input")).toBeNull();
    expect(document.querySelector(".learning-selection-enhancement-layer")
      ?.getAttribute("data-oll-board-wheel")).toBe("pass");
    expect(mountInkRuntimeMock).toHaveBeenCalledWith(expect.objectContaining({
      storageKey: "octos-learning-ink:v1:learn-ink-1",
      documentId: "learning-session:learn-ink-1:student-ink",
      locale: "zh-CN",
    }));
    expect(ink.setMode).toHaveBeenCalledWith("navigate");
    expect(screen.getByTestId("oll-lesson-board").dataset.androidInkMode)
      .toBe("navigate");
    expect(ink.setPenWidth).toHaveBeenCalledWith(3.25);
    expect(onInkActivity).toHaveBeenCalledOnce();
    await act(async () => saveInk?.());
    expect(ink.saveNow).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "启用白板书写" })).toBeNull();
    expect(screen.queryByRole("button", { name: "退出书写模式" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("2 项笔迹");
    fireEvent.click(screen.getByRole("button", { name: tr("书写笔迹") }));
    expect(ink.setMode).toHaveBeenLastCalledWith("draw");
    expect(screen.queryByRole("group", { name: tr("笔触粗细") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("书写笔迹") }));
    const widthMenu = screen.getByLabelText(tr("笔触粗细"));
    expect(widthMenu.querySelectorAll(".learning-ink-width-preview > i"))
      .toHaveLength(4);
    expect(widthMenu.querySelectorAll(".learning-ink-width-preview > b"))
      .toHaveLength(4);
    expect(screen.getByText("1.3 px")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "笔触粗细：细" }));
    expect(ink.setPenWidth).toHaveBeenLastCalledWith(2);
    expect(screen.queryByLabelText(tr("笔触粗细"))).toBeNull();
    expect(screen.queryByRole("button", { name: "笔色：蓝色" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("显示调色板") }));
    expect(screen.getByRole("button", { name: tr("隐藏调色板") })).toBeTruthy();
    expect(screen.queryByText(tr("笔色"))).toBeNull();
    expect(screen.queryByLabelText("自定义笔色")).toBeNull();
    expect(document.querySelector('input[type="color"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "笔色：蓝色" }));
    expect(ink.setPenColor).toHaveBeenCalledWith("#1769aa");
    expect(ink.options.style.penColor).toBe("#1769aa");
    fireEvent.click(screen.getByRole("button", { name: tr("隐藏调色板") }));
    expect(screen.queryByRole("button", { name: "笔色：蓝色" })).toBeNull();

    expect(screen.queryByRole("button", { name: "自由圈选笔迹" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("擦除笔迹") }));
    expect(ink.setMode).toHaveBeenLastCalledWith("erase");
    expect(screen.getByTestId("oll-lesson-board").dataset.androidInkMode)
      .toBe("erase");
    fireEvent.click(screen.getByRole("button", { name: tr("框选多个笔迹") }));
    expect(ink.setMode).toHaveBeenLastCalledWith("select");
    expect(screen.getByTestId("oll-lesson-board").dataset.androidInkMode)
      .toBe("select");
    fireEvent.click(screen.getByRole("button", { name: tr("选择全部笔迹") }));
    expect(ink.selectAll).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toContain("已选 2");
    fireEvent.click(screen.getByRole("button", { name: tr("显示调色板") }));
    fireEvent.click(screen.getByRole("button", { name: "选区颜色：红色" }));
    expect(ink.setSelectionColor).toHaveBeenCalledWith("#c75445");

    fireEvent.click(screen.getByRole("button", { name: tr("浏览白板") }));
    expect(ink.setMode).toHaveBeenLastCalledWith("navigate");
    expect(screen.getByRole("status").textContent).toContain("2 项笔迹");
    expect(screen.getByRole("button", { name: tr("书写笔迹") })).toBeTruthy();
    expect(ink.destroy).not.toHaveBeenCalled();
  });

  it("routes ink undo/redo/select-all keyboard shortcuts through the host", async () => {
    const listeners = new Set<(state: InkRuntimeState) => void>();
    let state: InkRuntimeState = {
      mode: "navigate",
      component_count: 3,
      selected_count: 0,
      selection_revision: 0,
      document_version: 3,
      saved: true,
    };
    const ink = {
      ready: Promise.resolve(),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn((mode: InkMode) => {
        state = { ...state, mode };
        listeners.forEach((listener) => listener(state));
      }),
      selectAll: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      destroy: vi.fn(() => Promise.resolve()),
    };
    mountInkRuntimeMock.mockReturnValue(ink);

    const view = await renderLearning(<InkShortcutProbe />);
    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(ink.undo).toHaveBeenCalledOnce();
    expect(ink.redo).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(ink.undo).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(ink.redo).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(ink.redo).toHaveBeenCalledTimes(2);

    // Editable targets keep their native undo behavior.
    const input = screen.getByLabelText("旁注输入框");
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    expect(ink.undo).toHaveBeenCalledTimes(2);
    expect(ink.redo).toHaveBeenCalledTimes(2);

    // Select-all only applies while the select tool is active.
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    expect(ink.selectAll).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: tr("框选多个笔迹") }));
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    expect(ink.selectAll).toHaveBeenCalledOnce();

    fireEvent.keyDown(input, { key: "a", ctrlKey: true });
    expect(ink.selectAll).toHaveBeenCalledOnce();

    // Unmounting removes the global listener.
    view.unmount();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(ink.undo).toHaveBeenCalledTimes(2);
  });

  it("keeps the same ink document when course content enters a blank whiteboard", async () => {
    const state: InkRuntimeState = {
      mode: "navigate",
      component_count: 1,
      selected_count: 0,
      selection_revision: 0,
      document_version: 1,
      saved: true,
    };
    const ink = {
      ready: Promise.resolve(),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listener(state);
        return () => undefined;
      }),
      setMode: vi.fn(),
      selectAll: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      destroy: vi.fn(() => Promise.resolve()),
    };
    mountInkRuntimeMock.mockReturnValue(ink);

    await renderLearning(<BlankToLessonWhiteboardProbe />);

    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    expect(screen.getByRole("status").textContent).toContain("1 项笔迹");
    fireEvent.click(screen.getByRole("button", { name: "显示课程内容" }));
    await waitFor(() => expect(screen.getByText("① 看清题目")).toBeTruthy());
    expect(mountInkRuntimeMock).toHaveBeenCalledOnce();
    expect(ink.destroy).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("1 项笔迹");
  });

  it.each([
    { label: "解释这部分", toolId: "explain" },
    { label: "检查并建议", toolId: "check-and-suggest" },
  ])("can run $label while selection recognition is still pending", async ({ label, toolId }) => {
    let snapshot: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-pending-recognition",
      document_id: "learning-session:learn-selection-1:student-ink",
      document_version: 1,
      created_at: "2026-10-11T14:00:00.000Z",
      bounds: { x: 0, y: 0, width: 100, height: 50 },
      component_ids: ["stroke:pending-recognition"],
      checksum: { algorithm: "sha-256", value: "a".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    let state: InkRuntimeState = {
      mode: "select", component_count: 1, selected_count: 1,
      selection_revision: 1, document_version: 1, saved: true,
    };
    let emit: (next: InkRuntimeState) => void = () => undefined;
    mountInkRuntimeMock.mockReturnValue({
      ready: Promise.resolve(),
      subscribe: (listener: (next: InkRuntimeState) => void) => {
        emit = listener;
        listener(state);
        return () => undefined;
      },
      setMode: vi.fn(),
      captureSelectionSnapshot: vi.fn(async () => snapshot),
      destroy: vi.fn(() => Promise.resolve()),
    });
    let resolveClassification!: (value: SelectionClassification) => void;
    const onClassify = vi.fn(() => new Promise<SelectionClassification>((resolve) => {
      resolveClassification = resolve;
    }));
    const onAsk = vi.fn(async () => undefined);
    await renderLearning(<SelectionInkRuntimeProbe onAsk={onAsk} onClassify={onClassify} />);

    // No classifier result is available, even after its network request starts.
    expect(await screen.findByRole("button", { name: tr("解释这部分") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("检查并建议") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("问小章鱼") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("生成函数图像") })).toBeNull();
    await waitFor(() => expect(onClassify).toHaveBeenCalledOnce());
    expect(screen.getByText(tr("正在识别选区…"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({
      snapshot,
      toolId,
      contentKind: "unknown",
      recognizedContent: undefined,
      recognitionConfidence: undefined,
      contextImage: expect.any(File),
    })));

    await act(async () => resolveClassification({ kind: "math", content: "y=x^2", confidence: "high" }));
    expect(await screen.findByRole("button", { name: tr("生成函数图像") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("解释这部分") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("检查并建议") })).toBeTruthy();
    expect(onClassify).toHaveBeenCalledOnce();

    const uncertainResults: Array<SelectionClassification | Error> = [
      { kind: "unknown", content: "", confidence: "high" },
      { kind: "math", content: "y=x^3?", confidence: "low" },
      new Error("classification unavailable"),
    ];
    for (const [index, result] of uncertainResults.entries()) {
      if (result instanceof Error) onClassify.mockRejectedValueOnce(result);
      else onClassify.mockResolvedValueOnce(result);
      snapshot = { ...snapshot, source_id: `source-uncertain-${index}` };
      act(() => {
        state = { ...state, selection_revision: state.selection_revision + 1 };
        emit(state);
      });
      // Reselection must not reuse the previous formula or hide common actions.
      expect(screen.queryByRole("button", { name: tr("生成函数图像") })).toBeNull();
      expect(screen.getByRole("button", { name: tr("解释这部分") })).toBeTruthy();
      expect(screen.getByRole("button", { name: tr("检查并建议") })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: label }));
      await waitFor(() => expect(onAsk).toHaveBeenLastCalledWith(expect.objectContaining({
        snapshot,
        toolId,
        contentKind: "unknown",
        recognizedContent: undefined,
        recognitionConfidence: undefined,
      })));
      await waitFor(() => expect(onClassify).toHaveBeenCalledTimes(index + 2));
      await waitFor(() => expect(screen.queryByText(tr("正在识别选区…"))).toBeNull());
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
      expect(screen.queryByRole("button", { name: tr("生成函数图像") })).toBeNull();
    }
  });

  it("asks about an immutable ink selection without modifying the source", async () => {
    const listeners = new Set<(state: InkRuntimeState) => void>();
    let state: InkRuntimeState & { pen_color: string; selection_color: string | null } = {
      mode: "select",
      component_count: 2,
      selected_count: 1,
      pen_color: "#176b62",
      selection_color: "#176b62",
      selection_input: "pen",
      selection_revision: 1,
      document_version: 3,
      saved: true,
    };
    const snapshot: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-ui-1",
      document_id: "learning-session:learn-selection-1:student-ink",
      document_version: 3,
      created_at: "2026-08-14T12:00:00.000Z",
      bounds: { x: -10_000, y: -10_000, width: 20_000, height: 20_000 },
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: -10_000, y: -10_000 },
          { x: 10_000, y: -10_000 },
          { x: 10_000, y: 10_000 },
          { x: -10_000, y: 10_000 },
        ],
      },
      component_ids: ["stroke:selection-ui-1"],
      checksum: { algorithm: "sha-256", value: "a".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    const ink = {
      ready: Promise.resolve(),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn((mode: InkMode) => {
        state = { ...state, mode };
        listeners.forEach((listener) => listener(state));
      }),
      selectAll: vi.fn(),
      setPenColor: vi.fn(),
      setSelectionColor: vi.fn(),
      captureSelectionSnapshot: vi.fn(async () => snapshot),
      undo: vi.fn(),
      redo: vi.fn(),
      destroy: vi.fn(() => Promise.resolve()),
    };
    const onAsk = vi.fn(async () => undefined);
    let resolveClassification!: (value: SelectionClassification) => void;
    const onClassify = vi.fn(() => new Promise<SelectionClassification>((resolve) => {
      resolveClassification = resolve;
    }));
    const onVoiceCaptureChange = vi.fn();
    mountInkRuntimeMock.mockReturnValue(ink);

    await renderLearning(
      <SelectionInkRuntimeProbe
        onAsk={onAsk}
        onClassify={onClassify}
        onVoiceCaptureChange={onVoiceCaptureChange}
      />,
    );

    await waitFor(() => expect(mountInkRuntimeMock).toHaveBeenCalledOnce());
    expect(selectionContextToPngFileMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: tr("框选多个笔迹") }));
    await waitFor(() => expect(onVoiceCaptureChange).toHaveBeenCalledWith(
      expect.any(Function),
    ));
    const captureForVoice = [...onVoiceCaptureChange.mock.calls]
      .reverse()
      .find(([capture]) => typeof capture === "function")?.[0];
    const voiceSelection = await captureForVoice();
    expect(voiceSelection).toEqual({
      snapshot,
      contentKind: "unknown",
      boardContext: expect.objectContaining({
        boardId: expect.any(String),
        boardRevision: expect.any(Number),
        targets: expect.any(Array),
      }),
      contextImage: expect.any(File),
      recordSelection: expect.any(Function),
    });
    await waitFor(() => expect(onClassify).toHaveBeenCalledWith({
      snapshot,
      boardContext: expect.objectContaining({
        boardId: expect.any(String),
        boardRevision: expect.any(Number),
        targets: expect.any(Array),
      }),
      selectionImage: expect.any(File),
    }));
    expect(screen.getByText(tr("正在识别选区…"))).toBeTruthy();
    await act(async () => resolveClassification({
      kind: "math",
      content: "y=x^2",
      confidence: "high",
    }));
    expect(await screen.findByRole("button", { name: tr("生成函数图像") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("问小章鱼") }));
    expect(await screen.findByText(tr("接下来让小章鱼做什么？"))).toBeTruthy();
    expect(screen.getByText(tr("下面是操作，不会改变上面已经确认的选区。"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: "围绕这部分讲一课" }))
      .toBeNull();
    const targets = await screen.findAllByRole("radio");
    expect(targets.length).toBeGreaterThan(1);
    expect(document.querySelectorAll(".learning-selection-target-highlight").length)
      .toBeGreaterThan(0);
    fireEvent.click(targets[1]!);
    expect(document.querySelectorAll(".learning-selection-target-highlight.is-selected"))
      .toHaveLength(1);
    fireEvent.change(screen.getByLabelText(tr("我写的内容更像")), {
      target: { value: "math" },
    });
    const generatePlot = screen.getAllByRole("button", { name: tr("生成函数图像") }).at(-1)!;
    await waitFor(() => expect((generatePlot as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(generatePlot);

    await waitFor(() => {
      expect(onAsk).toHaveBeenCalledWith({
        snapshot,
        question: "请按我选中的公式生成函数图像。",
        contentKind: "math",
        recognizedContent: "y=x^2",
        recognitionConfidence: "high",
        toolId: "generate-plot",
        boardContext: {
          boardId: expect.any(String),
          boardRevision: expect.any(Number),
          targets: [expect.objectContaining({
            target_id: expect.any(String),
            node_id: expect.any(String),
            kind: expect.any(String),
            world_bounds: expect.objectContaining({
              width: expect.any(Number),
              height: expect.any(Number),
            }),
            overlap: expect.any(Number),
            distance: expect.any(Number),
            z_index: expect.any(Number),
          })],
        },
        contextImage: expect.any(File),
      });
      expect(screen.getByTestId("selection-operation-count").textContent)
        .toBe("1");
    });
    onAsk.mockClear();
    let rejectSelectionRequest: ((cause: Error) => void) | undefined;
    onAsk.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      rejectSelectionRequest = reject;
    }));
    fireEvent.click(screen.getByRole("button", { name: tr("生成函数图像") }));
    await waitFor(() => {
      expect(onAsk).toHaveBeenCalledWith(expect.objectContaining({
        snapshot,
        question: "请按我选中的公式生成函数图像。",
        contentKind: "math",
        toolId: "generate-plot",
        boardContext: expect.objectContaining({ targets: [] }),
        contextImage: expect.any(File),
      }));
    });
    expect(screen.queryByText("正在生成函数图像…")).toBeNull();
    expect(document.querySelector(".learning-whiteboard-loading-block")).toBeNull();
    expect(document.querySelector(".learning-selection-enhancement")).toBeNull();
    await act(async () => {
      rejectSelectionRequest?.(new Error("当前公式暂不支持生成函数图像"));
    });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "当前公式暂不支持生成函数图像",
      );
    });
    expect(screen.queryByText("正在生成函数图像…")).toBeNull();
    expect(ink.captureSelectionSnapshot).toHaveBeenCalledTimes(3);
    expect(selectionContextToPngFileMock).toHaveBeenCalledTimes(3);
    expect(ink.setSelectionColor).not.toHaveBeenCalled();
    expect(ink.undo).not.toHaveBeenCalled();
    expect(ink.redo).not.toHaveBeenCalled();

    onClassify.mockResolvedValueOnce({
      kind: "geometry",
      content: "圈选标记",
      confidence: "high",
    });
    act(() => {
      state = { ...state, selection_revision: 2 };
      listeners.forEach((listener) => listener(state));
    });
    expect(screen.getByRole("button", { name: tr("解释这部分") })).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("检查并建议") })).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("生成函数图像") })).toBeNull();
    await waitFor(() => expect(onClassify).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: tr("生成函数图像") })).toBeNull();
    });
    expect(screen.getByRole("button", { name: tr("问小章鱼") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("问小章鱼") }));
    expect(screen.queryByRole("button", {
      name: "根据当前选区语音生成课程",
    })).toBeNull();

    act(() => {
      state = {
        ...state,
        mode: "navigate",
        selected_count: 0,
        selection_revision: 3,
      };
      listeners.forEach((listener) => listener(state));
    });
    await waitFor(() => expect(onVoiceCaptureChange).toHaveBeenLastCalledWith(null));
  });

  it("waits for a post-restore ink change before reporting an erased source", async () => {
    const listeners = new Set<(state: InkRuntimeState) => void>();
    const sourcePresent = false;
    let resolveReady: (() => void) | undefined;
    let state: InkRuntimeState = {
      mode: "navigate",
      component_count: 0,
      selected_count: 0,
      selection_input: "mouse",
      selection_revision: 0,
      document_version: 0,
      saved: true,
    };
    const source: InkSelectionSnapshot = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: "source-erased-1",
      document_id: "learning-session:selection-source-lifecycle:student-ink",
      document_version: 3,
      created_at: "2026-08-20T10:00:00.000Z",
      bounds: { x: 20, y: 30, width: 100, height: 60 },
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: 20, y: 30 },
          { x: 120, y: 30 },
          { x: 120, y: 90 },
          { x: 20, y: 90 },
        ],
      },
      component_ids: ["stroke:erased-1"],
      checksum: { algorithm: "sha-256", value: "e".repeat(64) },
      svg: '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>',
    };
    const ink = {
      ready: new Promise<void>((resolve) => {
        resolveReady = resolve;
      }),
      subscribe: vi.fn((listener: (next: InkRuntimeState) => void) => {
        listeners.add(listener);
        listener(state);
        return () => listeners.delete(listener);
      }),
      setMode: vi.fn(),
      selectAll: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      hasSelectionSource: vi.fn(() => sourcePresent),
      destroy: vi.fn(() => Promise.resolve()),
    };
    const onDeleteSources = vi.fn();
    mountInkRuntimeMock.mockReturnValue(ink);

    await renderLearning(
      <SelectionSourceLifecycleProbe
        source={source}
        onDeleteSources={onDeleteSources}
      />,
    );
    await act(async () => {
      state = {
        ...state,
        component_count: 1,
        document_version: 3,
      };
      listeners.forEach((listener) => listener(state));
      resolveReady?.();
      await ink.ready;
    });
    expect(ink.hasSelectionSource).not.toHaveBeenCalled();
    expect(onDeleteSources).not.toHaveBeenCalled();

    act(() => {
      state = {
        ...state,
        component_count: 0,
        document_version: 4,
      };
      listeners.forEach((listener) => listener(state));
    });

    await waitFor(() => expect(onDeleteSources).toHaveBeenCalledWith([
      source.source_id,
    ]));
  });

  it("reports a failed restore and disposes the read-only ink layer", async () => {
    const ink = {
      ready: Promise.reject(new Error("保存的笔迹校验失败")),
      setMode: vi.fn(),
      subscribe: vi.fn(() => () => undefined),
      destroy: vi.fn(() => Promise.resolve()),
    };
    void ink.ready.catch(() => undefined);
    mountInkRuntimeMock.mockReturnValue(ink);
    await renderLearning(<InkRuntimeProbe />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "保存的笔迹校验失败",
      );
    });
    expect(ink.destroy).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "启用白板书写" })).toBeNull();
  });

  it("plays Canonical Beats without replacing existing board nodes", async () => {
    await renderLearning(<RuntimeProbe />);

    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));

    expect(screen.getByTestId("progress").textContent).not.toMatch(/^0\//);
    const board = screen.getByTestId("oll-lesson-board");
    expect(board.querySelectorAll(".board-node").length).toBeGreaterThan(0);
    expect(screen.getByText("① 已知与目标")).toBeTruthy();

    const diagram = board.querySelector<HTMLElement>(
      '[data-id="lesson-geometry-v2-001:node:clean-diagram"]',
    );
    const instanceId = diagram?.dataset.instanceId;
    expect(instanceId).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));

    expect(
      board.querySelector<HTMLElement>(
        '[data-id="lesson-geometry-v2-001:node:clean-diagram"]',
      )?.dataset.instanceId,
    ).toBe(instanceId);
    expect(screen.getByText("② 连接 AD")).toBeTruthy();
  });

  it("opens a historical lesson at its final board state without playing", async () => {
    await renderLearning(<ReviewRuntimeProbe />);

    await waitFor(() => {
      const [cursor, total] = screen
        .getByTestId("review-progress")
        .textContent!.split("/")
        .map(Number);
      expect(cursor).toBe(total);
      expect(total).toBeGreaterThan(0);
    });
    expect(screen.getByTestId("review-playing").textContent).toBe("false");
    expect(screen.getByText("关键想法")).toBeTruthy();
  });

  it("uses one persisted theta for the slider, unit circle, projection, and sine plot", async () => {
    vi.spyOn(SVGSVGElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 300,
      bottom: 210,
      width: 300,
      height: 210,
      toJSON: () => ({}),
    } as DOMRect);
    const directValues: number[] = [];
    const first = await renderLearning(<VariableRuntimeProbe onVariable={(value) => directValues.push(value)} />);
    const slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    const board = screen.getByTestId("oll-lesson-board");
    const unitPointId = "lesson-unit-circle-sine-001:node:unit-circle:fragment:point-p";
    const footId = "lesson-unit-circle-sine-001:node:unit-circle:fragment:foot";
    const plotPointId = "lesson-unit-circle-sine-001:node:sine-plot:fragment:current-angle";
    const unitPoint = board.querySelector<SVGCircleElement>(`[data-id="${unitPointId}"]`);
    const plotPoint = board.querySelector<SVGCircleElement>(`[data-id="${plotPointId}"]`);
    expect(unitPoint).toBeTruthy();
    expect(plotPoint).toBeTruthy();
    expect(unitPoint?.dataset.ollVariableControl).toBe("theta");
    const initialUnitCx = unitPoint?.getAttribute("cx");
    const initialUnitCy = unitPoint?.getAttribute("cy");
    const initialPlotCx = plotPoint?.getAttribute("cx");

    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    expect(board.classList.contains("dragging")).toBe(false);
    fireEvent.change(slider, { target: { value: String(Math.PI / 2) } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getByText("π/2", { selector: "output" })).toBeTruthy();
      expect(screen.getByTestId("student-operation-count").textContent).toBe("1");
    });
    const updatedUnitPoint = board.querySelector<SVGCircleElement>(`[data-id="${unitPointId}"]`);
    const updatedFoot = board.querySelector<SVGCircleElement>(`[data-id="${footId}"]`);
    const updatedPlotPoint = board.querySelector<SVGCircleElement>(`[data-id="${plotPointId}"]`);
    expect(updatedUnitPoint?.getAttribute("cx")).not.toBe(initialUnitCx);
    expect(updatedUnitPoint?.getAttribute("cy")).not.toBe(initialUnitCy);
    expect(updatedUnitPoint?.getAttribute("cx")).toBe(updatedFoot?.getAttribute("cx"));
    expect(updatedPlotPoint?.getAttribute("cx")).not.toBe(initialPlotCx);

    const controlPoint = board.querySelector<SVGCircleElement>(`[data-id="${unitPointId}"]`)!;
    const controlSvg = controlPoint.closest("svg")!;
    Object.defineProperty(controlSvg, "viewBox", {
      configurable: true,
      value: { baseVal: { width: 300, height: 210 } },
    });
    const centerX = Number(controlPoint.dataset.angleCenterX);
    const centerY = Number(controlPoint.dataset.angleCenterY);
    controlPoint.dispatchEvent(new MouseEvent("pointerdown", {
      bubbles: true,
      clientX: centerX - 70,
      clientY: centerY,
    }));
    await waitFor(() => expect(directValues.at(-1)).toBeCloseTo(Math.PI));
    fireEvent.pointerUp(window);
    await waitFor(() => {
      expect(screen.getByText("π", { selector: "output" })).toBeTruthy();
      expect(screen.getByTestId("student-operation-count").textContent).toBe("2");
      expect(screen.getByTestId("student-operation-controls").textContent)
        .toBe("slider,geometry_point");
    });
    fireEvent.click(screen.getByRole("button", { name: "复位旋转角 θ" }));
    expect(screen.getByText("0", { selector: "output" })).toBeTruthy();
    expect(screen.getByTestId("student-operation-count").textContent).toBe("3");
    const finalSlider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(finalSlider, { pointerType: "touch" });
    fireEvent.change(finalSlider, {
      target: { value: String(Math.PI) },
    });
    fireEvent.pointerUp(finalSlider, { pointerType: "touch" });
    expect(screen.getByTestId("student-operation-count").textContent).toBe("4");

    first.unmount();
    await renderLearning(<VariableRuntimeProbe />);
    const restoredSlider = await screen.findByRole("slider", { name: "旋转角 θ" });
    expect(Number((restoredSlider as HTMLInputElement).value)).toBeCloseTo(Math.PI);
    expect(screen.getByText("π", { selector: "output" })).toBeTruthy();
    expect(screen.getByTestId("student-operation-count").textContent).toBe("4");
  });

  it("discards a board release when a rebuilt session reuses its ID for a different slider", async () => {
    const begin = vi.spyOn(BrowserLessonSession.prototype, "beginStudentVariableOperation");
    const handler = vi.spyOn(InfiniteBoardView.prototype, "setVariableInputHandler");
    let runtime!: NonNullable<ReturnType<typeof useOllLessonRuntime>>;
    function Probe({ source }: { source: string }) {
      const current = useOllLessonRuntime({ source, storageKey: "rebuilt-variable", startAtEnd: true });
      useEffect(() => { if (current) runtime = current; }, [current]);
      return current && <OllLessonBoard runtime={current} />;
    }
    const view = await renderLearning(<Probe source={twoPointsSource} />);
    const geometry = handler.mock.lastCall![0]!;
    const context = { control: "geometry_point", input: "mouse" } as const;
    const old = geometry("number_01", 0, { ...context, phase: "start" });
    expect(old).toEqual(expect.any(String));
    geometry("number_01", 1, { ...context, phase: "update", operation_id: String(old) });
    const original = runtime.handleStudentVariableInput;
    view.rerender(<Probe source={twoPointsSource + "\n"} />);
    expect(runtime.handleStudentVariableInput).not.toBe(original);
    expect(original("number_01", 1, { ...context, phase: "start" })).toBeUndefined();
    expect(handler).toHaveBeenCalledWith(undefined);
    const slider = await screen.findByRole("slider", { name: "点B横坐标 x2" });
    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    expect(begin).toHaveBeenCalledTimes(2);
    expect(begin.mock.results[1]!.value).toBe(begin.mock.results[0]!.value);
    act(() => { geometry("number_01", 1, { ...context, phase: "commit", operation_id: String(old) }); });
    expect(runtime.studentOperations).toHaveLength(0);
    fireEvent.change(slider, { target: { value: "3" } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });
    expect(runtime.studentOperations).toMatchObject([{ control: "slider", target: { alias: "number_02" } }]);
    expect(runtime.failure).toBeUndefined();
  });

  it.each(["slider", "geometry_point"] as const)("cancels a queued %s before replay and rejects late input", async control => {
    const handler = vi.spyOn(InfiniteBoardView.prototype, "setVariableInputHandler");
    let runtime!: NonNullable<ReturnType<typeof useOllLessonRuntime>>;
    const input = vi.fn();
    function Probe() {
      const current = useOllLessonRuntime({
        source: unitCircleSineLessonSource, storageKey: "variable-replay", startAtEnd: true,
      });
      useEffect(() => { if (current) runtime = current; }, [current]);
      if (!current) return null;
      return <OllLessonBoard runtime={{ ...current, handleStudentVariableInput(alias, value, event) {
        const id = current.handleStudentVariableInput(alias, value, event);
        input(event.phase, id);
        return id;
      } }} />;
    }
    await renderLearning(<Probe />);
    const slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    const geometry = handler.mock.lastCall![0]!;
    const frames = new Map<number, FrameRequestCallback>();
    let sequence = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
      frames.set(++sequence, callback);
      return sequence;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
    const context = { control, input: "mouse" as const };
    if (control === "slider") {
      fireEvent.pointerDown(slider, { pointerType: "mouse" });
      fireEvent.change(slider, { target: { value: "0.3" } });
    } else {
      const operation_id = geometry("theta", 0, { ...context, phase: "start" });
      geometry("theta", 0.3, { ...context, phase: "update", operation_id: String(operation_id) });
    }
    expect(input).toHaveBeenCalledWith("start", expect.any(String));
    const operation_id = input.mock.calls[0]![1];
    expect(frames.size).toBeGreaterThan(0);
    const queued = [...frames.keys()][0]!;
    const oldInput = runtime.handleStudentVariableInput;
    act(() => runtime.playStep(runtime.outline[0]!.steps[0]!.id));
    expect(frames.has(queued)).toBe(false);
    act(() => {
      for (const callback of [...frames.values()]) callback(16);
      geometry("theta", 1, { ...context, phase: "commit", operation_id });
      oldInput("theta", 1, { ...context, phase: "update", operation_id });
      oldInput("theta", 1, { ...context, phase: "commit", operation_id });
    });
    fireEvent.pointerUp(slider);
    expect(input).toHaveBeenCalledOnce();
    expect(runtime.failure).toBeUndefined();
    expect(runtime.playing).toBe(true);
    expect(runtime.studentOperations).toHaveLength(0);
  });

  it("coalesces rapid slider changes into one update per animation frame", async () => {
    const inputEvents: Array<{
      value: number;
      phase: StudentVariableInputEvent["phase"];
    }> = [];
    await renderLearning(<VariableRuntimeProbe onInputEvent={(_alias, value, event) => {
      if (event.control === "slider") {
        inputEvents.push({ value, phase: event.phase });
      }
    }} />);
    const slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    const frames = new Map<number, FrameRequestCallback>();
    let frameSequence = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frameSequence += 1;
      frames.set(frameSequence, callback);
      return frameSequence;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((frame) => {
      frames.delete(frame);
    });

    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: "0.1" } });
    fireEvent.change(slider, { target: { value: "0.2" } });
    fireEvent.change(slider, { target: { value: "0.3" } });

    expect(inputEvents.filter((event) => event.phase === "update")).toEqual([]);
    // Showing the dragged value re-renders the panel, whose layout effects
    // may request their own frames; the slider still sends one update.
    expect(frames.size).toBeGreaterThanOrEqual(1);
    await act(async () => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(16));
    });
    expect(inputEvents.filter((event) => event.phase === "update"))
      .toEqual([{ value: 0.3, phase: "update" }]);

    fireEvent.change(slider, { target: { value: "0.4" } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });

    expect(inputEvents.at(-1)).toEqual({ value: 0.4, phase: "commit" });
    await waitFor(() => {
      expect((screen.getByRole("slider", {
        name: "旋转角 θ",
      }) as HTMLInputElement).value).toBe("0.4");
    });
  });

  it("offers exact one-step nudge controls for fine adjustment", async () => {
    await renderLearning(<VariableRuntimeProbe />);
    let slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    const reset = screen.getByRole("button", { name: "复位旋转角 θ" });
    expect(reset.querySelector("svg")).toBeTruthy();
    expect(reset.textContent?.trim()).toBe("");
    fireEvent.click(reset);
    slider = screen.getByRole("slider", { name: "旋转角 θ" });
    expect((slider as HTMLInputElement).value).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "增大旋转角 θ" }));
    await waitFor(() => {
      expect((screen.getByRole("slider", {
        name: "旋转角 θ",
      }) as HTMLInputElement).value).toBe("0.01");
    });
    fireEvent.click(screen.getByRole("button", { name: "减小旋转角 θ" }));
    await waitFor(() => {
      expect((screen.getByRole("slider", {
        name: "旋转角 θ",
      }) as HTMLInputElement).value).toBe("0");
    });
  });

  it("snaps a pointer release near the active task's accepted range", async () => {
    await renderLearning(<VariableRuntimeProbe />);
    const slider = await screen.findByRole("slider", { name: "旋转角 θ" });
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 240,
      bottom: 20,
      width: 240,
      height: 20,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: "1.4" } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
      expect((screen.getByRole("slider", {
        name: "旋转角 θ",
      }) as HTMLInputElement).value).toBe("1.43");
    });
  });

  it("snaps a dragged geometry point near the active task's accepted range", async () => {
    vi.spyOn(SVGSVGElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 300,
      bottom: 210,
      width: 300,
      height: 210,
      toJSON: () => ({}),
    } as DOMRect);
    await renderLearning(<VariableRuntimeProbe />);
    const board = screen.getByTestId("oll-lesson-board");
    const controlPoint = await waitFor(() => {
      const point = board.querySelector<SVGCircleElement>(
        "[data-oll-variable-control='theta']",
      );
      expect(point).toBeTruthy();
      return point!;
    });
    const controlSvg = controlPoint.closest("svg")!;
    Object.defineProperty(controlSvg, "viewBox", {
      configurable: true,
      value: { baseVal: { width: 300, height: 210 } },
    });
    const centerX = Number(controlPoint.dataset.angleCenterX);
    const centerY = Number(controlPoint.dataset.angleCenterY);
    const nearbyAngle = 1.4;
    controlPoint.dispatchEvent(new MouseEvent("pointerdown", {
      bubbles: true,
      clientX: centerX + Math.cos(nearbyAngle) * 70,
      clientY: centerY - Math.sin(nearbyAngle) * 70,
    }));
    fireEvent.pointerUp(window);

    await waitFor(() => {
      expect(screen.getByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
    });
  });

  it("shows only the current lesson's controls on a multi-lesson whiteboard", async () => {
    await renderLearning(<CurrentTopicVariableRuntimeProbe />);

    expect(await screen.findByRole("slider", { name: "旋转角 θ" })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "旧课程参数" })).toBeNull();
  });

  it("renders a highlighted 3D scene, completes its view task, and restores progress", async () => {
    const first = await renderLearning(<Scene3dRuntimeProbe />);

    const scene = await screen.findByRole("img", { name: "立方体" });
    expect(scene.closest("[data-oll-scene3d]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "等轴" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "俯视" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "复位" })).toBeTruthy();
    expect(screen.getByText(tr("拖动画面旋转 · 滚动缩放"))).toBeTruthy();
    expect(screen.getByText(tr("直接操作白板上的图形、视角或控制器"))).toBeTruthy();
    expect(screen.getByText("把立方体转到正视图")).toBeTruthy();
    expect(screen.getByText("顶点 A")).toBeTruthy();
    expect(screen.getByText("棱 AB")).toBeTruthy();
    expect(screen.getByText("顶面")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "正视" }));
    await waitFor(() => {
      expect(screen.getByTestId("scene3d-operation-count").textContent).toBe("1");
      expect(screen.getByText("正确，这是立方体的正视图。")).toBeTruthy();
    });

    first.unmount();
    await renderLearning(<Scene3dRuntimeProbe />);
    expect(await screen.findByRole("img", { name: "立方体" })).toBeTruthy();
    expect(screen.getByTestId("scene3d-operation-count").textContent).toBe("1");
    expect(screen.getByText("正确，这是立方体的正视图。")).toBeTruthy();
  });

  it("credits a task met without hints to the learner in the teacher's words", async () => {
    const alan = getTeacher("alan").reactions;
    await renderLearning(<Scene3dRuntimeProbe taskReactions={alan} />);
    await screen.findByRole("img", { name: "立方体" });
    fireEvent.click(screen.getByRole("button", { name: "正视" }));
    await waitFor(() => expect(screen.getByText(alan.taskSucceeded)).toBeTruthy());
    expect(screen.getByText("正确，这是立方体的正视图。")).toBeTruthy();
  });

  it("shows an after-lesson task with feedback, hints, retry, success, and restore", async () => {
    const duringLesson = await renderLearning(<StudentTaskRuntimeProbe startAtEnd={false} />);
    expect(screen.queryByTestId("oll-student-tasks")).toBeNull();
    expect(screen.queryByRole("slider", { name: "旋转角 θ" })).toBeNull();
    duringLesson.unmount();

    const first = await renderLearning(<StudentTaskRuntimeProbe />);
    expect(await screen.findByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    expect(screen.getByRole("slider", { name: "旋转角 θ" })).toBeTruthy();
    const controlsCard = screen.getByTestId("oll-variable-controls");
    const tasksCard = screen.getByTestId("oll-student-tasks");
    expect(Number.parseFloat(tasksCard.style.left)).toBeGreaterThanOrEqual(20);
    expect(Number.parseFloat(tasksCard.style.top)).toBeGreaterThan(
      Number.parseFloat(controlsCard.style.top),
    );
    expect(screen.getByText(tr("轮到你操作了，完成后这里会立即反馈。"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("给我提示") })).toBeNull();

    const slider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: String(Math.PI / 4) } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getByText("已尝试 1 次")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: tr("给我提示") }));
    expect(screen.getByText("观察圆周点的纵坐标怎样随 θ 变化。")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: tr("重新开始") }));
    expect(screen.getByText("0", { selector: "output" })).toBeTruthy();

    const resetSlider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(resetSlider, { pointerType: "touch" });
    fireEvent.change(resetSlider, { target: { value: String(Math.PI / 2) } });
    fireEvent.pointerUp(resetSlider, { pointerType: "touch" });
    await waitFor(() => {
      expect(screen.getByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
    });

    first.unmount();
    await renderLearning(<StudentTaskRuntimeProbe />);
    expect(await screen.findByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("重新开始") })).toBeNull();
  });

  it("takes a held-back answer beside its card in the component's words, judges the fraction as drawn (OLL 0044)", async () => {
    await renderLearning(<HeldBackAnswerRuntimeProbe />);
    const card = await screen.findByTestId("oll-answer-task");
    expect(screen.getByTestId("oll-answer-label").textContent).toBe("涂色部分是几分之几");
    const input = screen.getByRole("textbox", { name: "涂色部分是几分之几" });
    const submit = screen.getByRole("button", { name: tr("提交") });
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(tr("数值对了，照卡片上画的样子写成分数。"))).toBeTruthy());
    fireEvent.change(input, { target: { value: "12/3" } });
    fireEvent.click(submit);
    // Answered: the box keeps its form, disabled, showing the answer, and the success line in its feedback row (the
    // box keeps its height, so the board does not re-frame).
    await waitFor(() => expect(card.querySelector(".learning-student-task-feedback.is-success")).toBeTruthy());
    expect((input as HTMLInputElement).value).toBe("12/3");
    expect((input as HTMLInputElement).disabled).toBe(true);
    expect(card.querySelector(".learning-student-task.is-succeeded")).toBeTruthy();
  });

  it("takes a typed answer by its card, explains unreadable text and the wrong form, then restores success", async () => {
    const first = await renderLearning(<AnswerTaskRuntimeProbe />);
    const card = await screen.findByTestId("oll-answer-task");
    expect(screen.queryByTestId("oll-student-tasks")).toBeNull();
    // The prompt's inline math renders as on board cards (no raw dollars).
    expect(card.querySelectorAll(".katex").length).toBeGreaterThan(0);
    expect(card.textContent).toContain("化成最简分数");
    expect(card.textContent).not.toContain("$");
    const input = screen.getByRole("textbox", { name: tr("你的答案") });
    const submit = screen.getByRole("button", { name: tr("提交") });
    expect((submit as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "四分之三" } });
    fireEvent.click(submit);
    expect(screen.getByText(new RegExp(tr("请写一个数：整数、小数、分数或带分数。").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ""))).toBeTruthy();
    expect(screen.queryByText(new RegExp(tr("已尝试").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ""))).toBeNull();

    fireEvent.change(input, { target: { value: "6/8" } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText(tr("数值对了，再写成最简分数。"))).toBeTruthy());
    expect(screen.getByText("已尝试 1 次")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("给我提示") }));
    expect(screen.getByText("分子分母同时除以 2。")).toBeTruthy();

    fireEvent.change(input, { target: { value: "3/4" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(within(card).getByText("对，6/8 = 3/4。")).toBeTruthy());
    expect(screen.queryByRole("textbox", { name: tr("你的答案") })).toBeNull();

    first.unmount();
    await renderLearning(<AnswerTaskRuntimeProbe />);
    expect(await screen.findByText("对，6/8 = 3/4。")).toBeTruthy();
    expect(screen.getByText("答案：3/4")).toBeTruthy();
  });

  it("uses the lesson teacher's fixed lines for retry and success, and never says alone after a hint", async () => {
    const doudou = getTeacher("doudou").reactions;
    const approvals = vi.fn();
    window.addEventListener(TEACHER_APPROVAL_EVENT, approvals);
    await renderLearning(<StudentTaskRuntimeProbe taskReactions={doudou} storageKey="oll-student-task-teacher-lines" />);
    expect(await screen.findByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    const slider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: String(Math.PI / 4) } });
    fireEvent.pointerUp(slider, { pointerType: "mouse" });
    await waitFor(() => expect(screen.getByText("已尝试 1 次")).toBeTruthy());
    expect(screen.queryByText(doudou.taskRetry) ?? screen.queryByText(doudou.taskNeedsHint)).toBeTruthy();
    expect(screen.queryByText(NEUTRAL_REACTIONS.taskRetry)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tr("给我提示") }));
    const retry = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(retry, { pointerType: "mouse" });
    fireEvent.change(retry, { target: { value: String(Math.PI / 2) } });
    fireEvent.pointerUp(retry, { pointerType: "mouse" });
    await waitFor(() => expect(screen.getByText(doudou.taskSucceededWithHint)).toBeTruthy());
    expect(screen.queryByText(doudou.taskSucceeded)).toBeNull();
    // Only the newly met goal shows the classroom teacher's approval.
    expect(approvals).toHaveBeenCalledTimes(1);
    window.removeEventListener(TEACHER_APPROVAL_EVENT, approvals);
    // The lesson's own result line stays under the teacher's reaction.
    expect(screen.getByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
  });

  it("opens an after-lesson task when the current incremental delivery settles", async () => {
    await renderLearning(<IncrementalStudentTaskRuntimeProbe />);
    expect(await screen.findByText("把圆周点拖到 sin θ = 1")).toBeTruthy();

    const slider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(slider, { pointerType: "mouse" });
    fireEvent.change(slider, { target: { value: String(Math.PI / 4) } });
    expect(screen.getByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    fireEvent.pointerUp(slider, { pointerType: "mouse" });
    await waitFor(() => {
      expect(screen.getByText("已尝试 1 次")).toBeTruthy();
    });

    const retrySlider = screen.getByRole("slider", { name: "旋转角 θ" });
    fireEvent.pointerDown(retrySlider, { pointerType: "mouse" });
    fireEvent.change(retrySlider, { target: { value: String(Math.PI / 3) } });
    await Promise.resolve();
    expect(screen.getByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    fireEvent.change(retrySlider, { target: { value: String(Math.PI / 2) } });
    fireEvent.pointerUp(retrySlider, { pointerType: "mouse" });
    await waitFor(() => {
      expect(screen.getByText("正确，圆周点在最高点时 sin θ = 1。")).toBeTruthy();
    });
  });

  it("unlocks an after-lesson task with a practice start transition at normal playback completion and manual Beat completion without page refresh", async () => {
    vi.useFakeTimers();
    const practiceSource = unitCircleSineLessonSource
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const event = JSON.parse(line) as CanonicalEvent;
        if (event.event === "lesson.open" && event.lesson?.tasks?.[0]) {
          event.lesson.tasks[0].start = {
            kind: "practice",
            variables: ["theta"],
          };
        }
        return JSON.stringify(event);
      })
      .join("\n");

    function PracticeTaskProbe({ storageKey }: { storageKey: string }) {
      const runtime = useOllLessonRuntime({
        source: practiceSource,
        storageKey,
      });
      if (!runtime) return null;
      return (
        <div style={{ width: 1200, height: 800 }}>
          <button type="button" onClick={() => runtime.play()}>播放课程</button>
          <button type="button" onClick={() => runtime.nextBeat()}>下一 Beat</button>
          <OllLessonBoard runtime={runtime} />
        </div>
      );
    }

    const played = await renderLearning(<PracticeTaskProbe storageKey="practice-task-play-test" />);
    fireEvent.click(screen.getByRole("button", { name: "播放课程" }));
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(screen.getByTestId("oll-student-tasks")).toBeTruthy();
    expect(screen.getByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    expect((screen.getByRole("slider", { name: "旋转角 θ" }) as HTMLInputElement).value).toBe("0");
    played.unmount();

    await renderLearning(<PracticeTaskProbe storageKey="practice-task-beat-test" />);
    for (let i = 0; i < 12; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    }
    expect(screen.getByTestId("oll-student-tasks")).toBeTruthy();
    expect(screen.getByText("把圆周点拖到 sin θ = 1")).toBeTruthy();
    expect((screen.getByRole("slider", { name: "旋转角 θ" }) as HTMLInputElement).value).toBe("0");
  });

  it("groups the outline and seeks backwards to a selected Step", async () => {
    await renderLearning(<OutlineRuntimeProbe />);
    const [initialCursor, total] = screen
      .getByTestId("outline-progress")
      .textContent!.split("/")
      .map(Number);
    expect(initialCursor).toBe(total);
    expect(screen.getByTestId("outline-topic").textContent).toBe("几何证明");

    fireEvent.click(screen.getByRole("button", { name: "查看第一步" }));

    const [cursorAfterSeek] = screen
      .getByTestId("outline-progress")
      .textContent!.split("/")
      .map(Number);
    expect(cursorAfterSeek).toBeLessThan(total!);
    expect(screen.getByTestId("outline-current").textContent).toBe(
      geometryEvents[1]?.step?.id,
    );
    expect(screen.getByText("① 已知与目标")).toBeTruthy();
  });

  it("applies each Beat focus even when React batches advanceBeat updates", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 960,
      bottom: 608,
      width: 960,
      height: 608,
      toJSON: () => ({}),
    } as DOMRect);
    await renderLearning(<RuntimeProbe />);

    const board = screen.getByTestId("oll-lesson-board");
    const world = board.querySelector<HTMLElement>("[data-oll-board-runtime-world]");
    expect(world).toBeTruthy();
    const transforms: string[] = [];

    for (let beat = 0; beat < 11; beat += 1) {
      fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
      transforms.push(world?.style.transform ?? "");
    }

    // The desktop camera now stays between the reading scale and a modest
    // close-up, so Beats are told apart by where the camera frames, not zoom.
    expect(new Set(transforms).size).toBeGreaterThanOrEqual(4);
    expect(transforms[5]).not.toBe(transforms[6]);
    // Consecutive targets can now settle on the same camera at the larger
    // automatic zoom limit; a duplicate transform is not a dropped Beat.
    expect(transforms[7]).toBeTruthy();
    expect(transforms[8]).toBeTruthy();
  });

  it("keeps learner pan and zoom control after the lesson has ended", async () => {
    vi.useFakeTimers();
    await renderLearning(<ReviewRuntimeProbe />);

    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, {
      pointerType: "mouse",
      clientX: 240,
      clientY: 180,
    });
    fireEvent.pointerMove(window, {
      pointerType: "mouse",
      clientX: 340,
      clientY: 240,
    });
    fireEvent.pointerUp(window, { pointerType: "mouse" });

    expect(board.classList.contains("manual-navigation")).toBe(true);
    act(() => vi.advanceTimersByTime(30_000));
    expect(
      board.classList.contains("manual-navigation"),
      "elapsed time must not hand the completed lesson camera back to automatic focus",
    ).toBe(true);
  });

  it("ignores ordinary host rerenders and keeps the learner's camera through a new Beat until back to the lesson", async () => {
    const renderBoard = vi.spyOn(InfiniteBoardView.prototype, "render");
    await renderLearning(<CameraRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));

    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, {
      pointerType: "mouse",
      clientX: 240,
      clientY: 180,
    });
    fireEvent.pointerMove(window, {
      pointerType: "mouse",
      clientX: 340,
      clientY: 240,
    });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    expect(board.classList.contains("manual-navigation")).toBe(true);

    renderBoard.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "更新旁边界面" }));
    expect(renderBoard, "unchanged lesson snapshots must not reflow the board during navigation").not.toHaveBeenCalled();
    expect(
      board.classList.contains("manual-navigation"),
      "re-rendering the current Beat must preserve the learner's camera",
    ).toBe(true);

    expect(screen.getByRole("button", { name: "回到讲解" }), "the learner's drag holds the camera (North Star M1b)").toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    expect(
      board.classList.contains("manual-navigation"),
      "a new Beat no longer takes the camera back while the learner holds it (owner 2026-12-16)",
    ).toBe(true);
    expect(renderBoard, "real lesson changes must still render").toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "回到讲解" }));
    expect(board.classList.contains("manual-navigation"), "back to the lesson gives the camera back").toBe(false);
    expect(screen.queryByRole("button", { name: "回到讲解" })).toBeNull();
  });

  it("lets a host with its own chrome show the control (the workspace's top bar)", async () => {
    await renderLearning(<CameraRuntimeProbe hostControl />);
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 340, clientY: 240 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    expect(screen.queryByRole("button", { name: "回到讲解" }), "the board shows no control of its own").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "宿主回到讲解" }));
    expect(board.classList.contains("manual-navigation")).toBe(false);
    expect(screen.queryByRole("button", { name: "宿主回到讲解" })).toBeNull();
    // After that press, a new hold is kept through the next Beat: the handled request does not fire again.
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 360, clientY: 260 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    const world = board.querySelector<HTMLElement>("[data-oll-board-runtime-world]");
    const held = world?.style.transform;
    expect(screen.getByRole("button", { name: "宿主回到讲解" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(board.classList.contains("manual-navigation")).toBe(true);
    expect(world?.style.transform).toBe(held);
    expect(screen.getByRole("button", { name: "宿主回到讲解" })).toBeTruthy();
  });

  it("never holds the camera on a host that does not ask for it (CoursePack, Studio)", async () => {
    await renderLearning(<CameraRuntimeProbe hold={false} />);
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 340, clientY: 240 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    expect(screen.queryByRole("button", { name: "回到讲解" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    expect(board.classList.contains("manual-navigation"), "the next Beat takes the camera back, as before M1b").toBe(false);
  });

  it("ends the learner's hold at an explicit seek, and never holds for a press without movement", async () => {
    await renderLearning(<CameraRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "下一 Beat" }));
    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerUp(window, { pointerType: "mouse", clientX: 240, clientY: 180 });
    expect(screen.queryByRole("button", { name: "回到讲解" }), "a press that moved nothing").toBeNull();

    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 340, clientY: 240 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    expect(screen.getByRole("button", { name: "回到讲解" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "跳到下一 Beat" }));
    expect(screen.queryByRole("button", { name: "回到讲解" }), "the seek gives the camera back").toBeNull();
    expect(board.classList.contains("manual-navigation")).toBe(false);
  });

  it("grows an active /learn board when a validated Canonical Step arrives", async () => {
    await renderLearning(<IncrementalRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "推进增量课程" }));
    expect(screen.getByTestId("stream-status").textContent).toBe("waiting");
    const totalBefore = Number(screen.getByTestId("stream-total").textContent);

    fireEvent.click(screen.getByRole("button", { name: "追加课程步骤" }));
    expect(Number(screen.getByTestId("stream-total").textContent)).toBeGreaterThan(totalBefore);
    fireEvent.click(screen.getByRole("button", { name: "推进增量课程" }));
    expect(screen.getByText("① 已知与目标")).toBeTruthy();
  });

  it("keeps the learner's camera when a new Step arrives and plays after they panned away (owner 2026-12-16)", async () => {
    await renderLearning(<IncrementalRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "推进增量课程" }));
    expect(screen.getByTestId("stream-status").textContent).toBe("waiting");
    const board = screen.getByTestId("oll-lesson-board");
    fireEvent.pointerDown(board, { pointerType: "mouse", clientX: 240, clientY: 180 });
    fireEvent.pointerMove(window, { pointerType: "mouse", clientX: 340, clientY: 240 });
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    const world = board.querySelector<HTMLElement>("[data-oll-board-runtime-world]")!;
    const held = world.style.transform;
    expect(screen.getByRole("button", { name: "回到讲解" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "追加课程步骤" }));
    fireEvent.click(screen.getByRole("button", { name: "推进增量课程" }));
    expect(screen.getByText("① 已知与目标"), "the new Step played").toBeTruthy();
    expect(world.style.transform, "and did not move the camera").toBe(held);
    expect(board.classList.contains("manual-navigation")).toBe(true);
    expect(screen.getByRole("button", { name: "回到讲解" })).toBeTruthy();
  });

  it("applies an incrementally restored history directly to its available end", async () => {
    await renderLearning(<IncrementalReviewRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "恢复历史课程" }));

    await waitFor(() => {
      const [cursor, total] = screen
        .getByTestId("incremental-review-progress")
        .textContent!.split("/")
        .map(Number);
      expect(cursor).toBe(total);
      expect(total).toBeGreaterThan(0);
    });
    expect(screen.getByTestId("incremental-review-status").textContent).toBe(
      "waiting",
    );
    expect(screen.getByTestId("incremental-review-playing").textContent).toBe(
      "false",
    );
    expect(screen.getByText("关键想法")).toBeTruthy();
  });

  it("plays a new incremental step after a reviewed lesson returns to live mode", async () => {
    await renderLearning(<ReviewToLiveRuntimeProbe />);
    fireEvent.click(screen.getByRole("button", { name: "恢复已有步骤" }));
    expect(screen.getByTestId("review-to-live-status").textContent).toBe(
      "waiting",
    );

    fireEvent.click(screen.getByRole("button", { name: "开始新语音轮次" }));
    fireEvent.click(screen.getByRole("button", { name: "追加新课程步骤" }));

    await waitFor(() => {
      expect(screen.getByTestId("review-to-live-playing").textContent).toBe(
        "true",
      );
      expect(screen.getByTestId("review-to-live-speech").textContent).toContain(
        "现在连接 A 和 D",
      );
    });
  });

  it("accelerates only the silent pre-roll before the first narration", async () => {
    vi.useFakeTimers();
    await renderLearning(<AcceleratedStartupRuntimeProbe />);

    expect(screen.getByTestId("accelerated-startup-speech").textContent).toBe("");
    act(() => vi.advanceTimersByTime(1_500));
    expect(screen.getByTestId("accelerated-startup-speech").textContent).toContain(
      "先只看题目",
    );
  });

  it("gives the board the session's speed, the fast start's and then 1 (OLL #129: a card's demonstration step)", async () => {
    vi.useFakeTimers();
    const boardSpeed = vi.spyOn(InfiniteBoardView.prototype, "setPlaybackSpeed");
    await renderLearning(<AcceleratedStartupRuntimeProbe board />);

    expect(screen.getByTestId("accelerated-startup-speech").textContent).toBe("");
    expect(boardSpeed).toHaveBeenLastCalledWith(6);
    act(() => vi.advanceTimersByTime(1_500));
    expect(screen.getByTestId("accelerated-startup-speech").textContent).toContain(
      "先只看题目",
    );
    expect(boardSpeed).toHaveBeenLastCalledWith(1);
  });
});


function TwoPointProbe() {
  const runtime = useOllLessonRuntime({source:twoPointsSource,storageKey:"two-point-math-regression",startAtEnd:true});
  return runtime ? <OllLessonBoard runtime={runtime} /> : null;
}

describe("mathematical plot interaction", () => {
  afterEach(cleanup);
  it("closes a plot's enlarged view when its lesson is unmounted", async () => {
    const prototype = HTMLDialogElement.prototype;
    const show = Object.getOwnPropertyDescriptor(prototype, "showModal");
    const close = Object.getOwnPropertyDescriptor(prototype, "close");
    Object.defineProperty(prototype,"showModal",{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","");}});
    Object.defineProperty(prototype,"close",{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute("open");this.dispatchEvent(new Event("close"));}});
    try {
      const mounted = await renderLearning(<TwoPointProbe />);
      fireEvent.click(await screen.findByRole("button",{name:"放大查看函数图"}));
      expect(document.querySelector("dialog[open]")).not.toBeNull();
      mounted.unmount();
      expect(document.querySelector("dialog")).toBeNull();
    } finally {
      if(show)Object.defineProperty(prototype,"showModal",show);else Reflect.deleteProperty(prototype,"showModal");
      if(close)Object.defineProperty(prototype,"close",close);else Reflect.deleteProperty(prototype,"close");
    }
  });

  it("moves the two samples independently and protects division by zero", async () => {
    await renderLearning(<TwoPointProbe />);
    const a = await screen.findByRole("slider", {name:"点A横坐标 x1"});
    const b = screen.getByRole("slider", {name:"点B横坐标 x2"});
    fireEvent.input(a, {target:{value:"0"}});
    await waitFor(() => expect(document.querySelector(".plot-measurement")?.textContent).toContain("Δx = 2"));
    expect((b as HTMLInputElement).value).toBe("2");
    fireEvent.input(b, {target:{value:"3"}});
    await waitFor(() => expect(document.querySelector(".plot-measurement")?.textContent).toContain("Δx = 3"));
    expect((a as HTMLInputElement).value).toBe("0");
    // On the line y = x the two points' slope is the line's slope (OLL 0.11): "斜率 = 1", not "割线斜率 ≈ 1".
    expect(document.querySelector(".plot-measurement")?.textContent).toContain("斜率 = 1");
    expect(document.querySelector(".plot-measurement")?.textContent).not.toContain("割线");
    fireEvent.keyDown(document.querySelector(".plot-preview")!, {key:"+"});
    fireEvent.click(screen.getByRole("button", {name:"恢复课程视图和图层，保留参数"}));
    expect((b as HTMLInputElement).value).toBe("3");
    fireEvent.input(b, {target:{value:"0"}});
    await waitFor(() => expect(document.querySelector(".plot-measurement")?.textContent).toContain("不能用"));
  });
});

// These Runtime/UI tests use small synchronous fixtures. IndexedDB durability
// and disk failures are covered separately in learning-document-store.test.ts
// and the real-browser persistence tests.
vi.mock("../learning-document-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../learning-document-store")>();
  const { LocalPlaybackStore } = await import("octos-lesson-language/web-runtime");
  return {
    ...actual,
    createIndexedPlaybackStore: async () => new LocalPlaybackStore(),
    hasStoredInk: (key: string) => localStorage.getItem(key) !== null,
  };
});
