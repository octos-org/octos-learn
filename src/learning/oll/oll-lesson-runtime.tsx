import { afterPaint } from "../after-paint";
import { BoardHandwritingInput } from "../handwriting/board-handwriting-input";
import type { ReflectionFocus } from "../current-lesson-context";
import { LessonText } from "./lesson-text";
import { useHandwritingInput } from "../handwriting/use-handwriting-input";
import { HandwritingControls, HandwritingInputButton } from "../handwriting/handwriting-controls";
import { useSnapNeat } from "../gesture/use-snap-neat";
import { SnapNeatControls } from "../gesture/snap-neat-controls";
import { getLocale, localizedCatalog, subscribeLocale, tr, translateStatus } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import type { MergeInkSources } from "../ink-replay";
import { indexedInkStore } from "../learning-document-store";
import { NEUTRAL_REACTIONS, type TeacherReactions } from "../teachers/teachers";
import { announceTeacherApproval } from "../teachers/teacher-portrait-state";
import {
  BoxSelect,
  CheckCircle2,
  Eraser,
  Hand,
  Lightbulb,
  MessageCircle,
  Mic,
  Palette,
  LocateFixed,
  PenLine,
  RotateCcw,
  Redo2,
  Undo2,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useExperimentalFeatures } from "@/hooks/use-experimental-features";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  componentControlWords,
  mountInfiniteBoard,
  type CameraSnapshot,
  type BoardPresentation,
  studentInputMethod,
  type BoardTargetCandidate,
  type ImageAssetResolver,
  type MountedInfiniteBoard,
  type StudentInputMethod,
  type RegionLayoutConstraint,
  type ViewportInsets,
  type ComponentControlModel,
  type ComponentParameterInputHandler,
  variableControlModels,
} from "octos-lesson-language/web-runtime";
import { componentControlPlans } from "./component-control-plans";
import { collapsedControlsEnabled, useCollapsedControls } from "./component-control-policy";
import { useExploredCard } from "./use-explored-card";
import { OllComponentControls } from "./component-controls";
import { ComponentExplorer, type ExploreScreen } from "./component-explorer";
import {
  evaluateMathExpression,
  type AuthoringVariableStudentTask,
} from "octos-lesson-language";
import {
  mountInkRuntime,
  type InkSelectionSnapshot,
  type InkMode,
  type InkRuntime,
  type InkRuntimeState,
} from "./oll-ink-runtime";
import { configureAndroidInkDynamicDensity } from "./android-ink-performance";
import { configureAndroidCoursePreview } from "./android-course-preview";
import {
  createInkCameraGate,
  type InkCameraBoard,
  type InkCameraGate,
} from "./ink-camera-gate";
import { answerWaitsOnCardTask, isAnswerTask, lastAnswerMistake, visibleAnswerTasks } from "./visible-answer-tasks";
import { cardTaskHowTo } from "./card-task-how-to";
import { cardTaskHintFromStart } from "./card-task-hint";
import { keepBoardUnscrolled } from "./board-scroll-lock";
import { keepPanFromSelecting } from "./board-text-selection";
import { dockAnchor } from "./result-dock";
import { NATURAL_SIZE_CAMERA_FLOOR, NATURAL_SIZE_CARD_KINDS, cardAnswerRowSelector, naturalSizeCardFrame } from "./natural-size-card-frame";
import { visibleReflections } from "./visible-reflections";
import { compositionTargetsRendered, courseOverviewSource, planHostTeachingFocus } from "./host-camera-policy";
import { framedStageVisuals, stageSpotlight, withFramedStageWidgets, type StageCameraView } from "./stage-spotlight";
import { lessonOwnerOf, lessonZonePath, lessonZones, unionRect, zoneItemsByLesson, type LessonZone, type ZoneItem } from "./lesson-zones";
import {
  BOARD_OCCLUSION_SELECTOR,
  mutationsTouchBoardOcclusion,
} from "./board-occlusion-observer";
import {
  isAndroidRuntime,
  boardChromeInsets,
  teachingCameraCeiling,
  teachingLayout,
} from "./board-chrome-insets";
import { canEnableSandboxWidgets } from "./sandbox-widget-policy";
import { SelectionEnhancementLayer } from "../selection-enhancement-layer";
import {
  WhiteboardQuestionCard,
  WHITEBOARD_QUESTION_CARD_WIDTH,
} from "../whiteboard-question-card";
import {
  isCourseWhiteboardQuestion,
  type WhiteboardQuestionRecord,
} from "../whiteboard-questions";
import type {
  SelectionBoardContext,
  SelectionClassification,
  SelectionContentKind,
  SelectionEnhancementArtifact,
  SelectionEnhancementCardLayout,
} from "../selection-enhancements";
import { withoutPracticeAnswers } from "../lesson-context-detail";
import {
  selectionArtifactTargetsExist,
  selectionContextToPngFile,
  selectionSnapshotToPngFile,
} from "../selection-enhancements";
import {
  availableSelectionTools,
  type SelectionToolId,
} from "../selection-tools";
import type {
  OllLessonRuntimeController,
} from "./use-oll-lesson-runtime";
import { buildInteractionClusters, type InteractionClusterTopic } from "./interaction-clusters";
import { CLEAN_BOARD_PLANNING_SCALE, plannedControlHeights, stepPlanningEnabled, useInkLayout, usePlanningScreen, withComparisons } from "./step-planning";
import { courseControlLabelWidth, formatCourseControlValue } from "./course-control-format";
import {
  WhiteboardLoadingBlock,
  type WhiteboardLoadingState,
} from "../whiteboard-loading-block";
import {
  findNewTopicWhiteboardPosition,
  findOpenWhiteboardPosition,
  type WhiteboardRect,
} from "../whiteboard-placement";
import {
  WhiteboardCameraController,
  type WhiteboardCameraDecision,
  type WhiteboardCameraRequest,
} from "../whiteboard-camera-controller";
import {
  COURSE_PENDING_FOOTPRINT_HEIGHT,
  COURSE_PENDING_FOOTPRINT_WIDTH,
  COURSE_REGION_GUTTER,
  COURSE_RUNTIME_OFFSET_X,
  courseHasRenderedBoardNode,
  courseRegionOccupiedRect,
  type CourseRegionRecord,
} from "../course-regions";
import "octos-lesson-language/web-runtime/styles.css";
import { withPluginVisualKinds } from "./visual-node-kinds";
import { dockedCardsKeptCourse, dockedDimmingCss } from "./docked-dimming";
import { inkZonesBeside, trackWorksheetInk, worksheetInkClosing, worksheetInkDocumentId, worksheetInkStorageKey, worksheetInkStore, worksheetInkZones, type WorksheetInkLedger, type WorksheetInkTracker } from "../worksheet/worksheet-ink";
import { WorksheetView, type WorksheetLessonState } from "../worksheet/worksheet-layer";
import type { SpecialSheet } from "../worksheet/worksheet-entry";
import type { WorksheetAgain } from "../worksheet/worksheet-start";
import { isPaged, type Worksheet } from "../worksheet/worksheet-contract";
import { isCentred, CLEAR_OF_TOOLS, itemView, nextStripView, pageInView, pageOfItem, seenThrough, shownSheet, stripView } from "../worksheet/worksheet-geometry";
import type { WorksheetController } from "../worksheet/use-worksheet";

type LearningInkState = InkRuntimeState & {
  pen_color: string;
  selection_color: string | null;
  selection_mode: "rectangle" | "lasso";
  selection_transform_enabled?: boolean;
  content_bounds: InkSelectionSnapshot["bounds"] | null;
  content_bounds_list: InkSelectionSnapshot["bounds"][];
};

type LearningInkRuntime = InkRuntime & {
  setPenColor?: (color: string) => void;
  setPenWidth?: (width: number) => void;
  setSelectionColor?: (color: string) => void | Promise<void>;
  setSelectionMode?: (mode: "rectangle" | "lasso") => void;
  getSelectionSourceBounds?: (
    snapshot: InkSelectionSnapshot,
  ) => InkSelectionSnapshot["bounds"] | null;
  subscribeGeometry?: (listener: () => void) => () => void;
};

// Match OLL's short delivery window for out-of-order native and DOM events.
const NATIVE_INK_DELIVERY_GRACE_MS = 150;
const ignoredUnmatchedPresses = new WeakSet<object>();

// The pinned ink runtime does not include live gestures in state.saved. Only
// take the fast path when all of its input queues are known to be idle.
function inkInput(ink: LearningInkRuntime) {
  const input = ink as unknown as {
    selectionDrag?: unknown;
    activePointers?: ReadonlyMap<number, unknown>;
    nativeInkPointers?: ReadonlyMap<number, unknown>;
    nativeDomPointers?: ReadonlyMap<number, unknown>;
    nativeInkBridge?: unknown;
    nativeInkUnheard?: readonly unknown[];
    nativeInkPresses?: {
      presses?: readonly { ink: boolean }[];
    };
  };
  const presses = input.nativeInkPresses?.presses;
  // OLL can recover a missed pointer-up while its press history still lists it as down.
  const active = Boolean(input.activePointers?.size || input.nativeInkPointers?.size
    || input.nativeDomPointers?.size);
  const unmatchedPresses = (presses ?? []).filter(press => press.ink && !ignoredUnmatchedPresses.has(press));
  const unmatched = unmatchedPresses.length > 0;
  const buffered = active || unmatched;
  return {
    // Native-first batches can remain in the matching history after commit.
    // Force a snapshot, but don't wait for an event that may never come.
    idle: !buffered && (!input.nativeInkBridge || (presses?.length === 0 && !input.nativeInkUnheard?.length))
      && "selectionDrag" in input && !input.selectionDrag
      && input.activePointers?.size === 0 && input.nativeInkPointers?.size === 0 && input.nativeDomPointers?.size === 0,
    active,
    unmatchedPresses,
    buffered,
  };
}

interface PreparedSelectionContext {
  snapshot: InkSelectionSnapshot;
  candidates: BoardTargetCandidate[];
  boardId: string;
  boardRevision: number;
  recorded: boolean;
}

export interface VoiceInkSelectionRequest {
  snapshot: InkSelectionSnapshot;
  contentKind: SelectionContentKind;
  boardContext: SelectionBoardContext;
  contextImage: File;
  recordSelection: () => void;
  handwritingOnly?: boolean;
}

export type VoiceInkSelectionCapture = () => Promise<VoiceInkSelectionRequest>;

export interface DegradedVisualRetryRequest {
  boardId: string;
  boardRevision: number;
  nodeId: string;
  visualId: string;
  surface: string;
  purpose: string;
  title: string;
}

export interface LearningCourseRenderEvent {
  turnId: string;
  beatId?: string;
  operationType: string;
  cursor: number;
}

type DegradedVisualStatus = DegradedVisualRetryRequest;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function degradedVisualStatuses(
  board: OllLessonRuntimeController["board"],
): DegradedVisualStatus[] {
  if (!board) return [];
  return Object.values(board.nodes).flatMap((node) => {
    if (node.role !== "system-status" || !isRecord(node.content.degradation)) {
      return [];
    }
    const degradation = node.content.degradation;
    if (degradation.kind !== "visual_component"
      || degradation.retryable !== true
      || typeof degradation.visual_id !== "string"
      || typeof degradation.surface !== "string"
      || typeof degradation.purpose !== "string") {
      return [];
    }
    return [{
      boardId: board.board_id,
      boardRevision: board.revision,
      nodeId: node.id,
      visualId: degradation.visual_id,
      surface: degradation.surface,
      purpose: degradation.purpose,
      title: typeof node.content.title === "string"
        ? node.content.title
        : tr("互动画面暂时不可用"),
    }];
  }).sort((left, right) => left.nodeId.localeCompare(right.nodeId));
}

function visibleBoardTargetCandidates(
  candidates: BoardTargetCandidate[],
): BoardTargetCandidate[] {
  const seen = new Set<string>();
  const result: BoardTargetCandidate[] = [];
  const nodeIds = [...new Set(candidates.map((candidate) => candidate.node_id))];
  for (const nodeId of nodeIds) {
    const group = candidates.filter((candidate) => candidate.node_id === nodeId);
    const parent = group.find((candidate) => !candidate.element_id);
    for (const candidate of [...(parent ? [parent] : []), ...group.filter((item) => item.element_id)]) {
      if (seen.has(candidate.target_id)) continue;
      seen.add(candidate.target_id);
      result.push(candidate);
      if (result.length === 6) return result;
    }
  }
  return result;
}

const boardTargetKindLabels: Record<string, string> = localizedCatalog({
  node: "整个内容块",
  plot: "整个函数图",
  geometry: "整个几何图",
  scene3d: "整个三维画面",
  "plot-point": "图上的点",
  "plot-curve": "函数曲线",
  "math-fragment": "公式片段",
  "geometry-point": "几何点",
  "geometry-line": "几何线",
  "scene3d-object": "三维对象",
});

const selectionContentKindLabels: Record<SelectionContentKind, string> = localizedCatalog({
  text: "文字",
  math: "公式",
  geometry: "图形",
  data: "数据",
  unknown: "暂不确定",
});

const boardOcclusionSelector = BOARD_OCCLUSION_SELECTOR;
const courseVisualNodeKinds = withPluginVisualKinds([
  "diagram",
  "geometry",
  "image",
  "plot",
  "scene3d",
  "sandbox_widget",
]);
const PENDING_QUESTION_FOOTPRINT_WIDTH = COURSE_PENDING_FOOTPRINT_WIDTH;
const PENDING_QUESTION_FOOTPRINT_HEIGHT = COURSE_PENDING_FOOTPRINT_HEIGHT;
const MINIMUM_COURSE_READING_WIDTH = 1_300;
const QUESTION_CARD_COLLISION_HEIGHT = 320;

function unionWhiteboardRects(rects: WhiteboardRect[]): WhiteboardRect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x, y, width: right - x, height: bottom - y };
}

interface InternalInfiniteBoardView {
  scale?: number;
  panX?: number;
  panY?: number;
  viewport?: HTMLElement;
  viewportInsets?: { left?: number; top?: number; right?: number; bottom?: number };
  focusRects?: (targetIds: string[], rects: WhiteboardRect[], board: unknown, ownTargets?: string[]) => void;
  transform?: () => void;
  numberLineWindows?: Map<string, unknown>;
  nodeContentSignatures?: Map<string, string>;
}

const REFLECTION_CARD_ESTIMATED_HEIGHT = 150;
const ANSWER_CARD_ESTIMATED_HEIGHT = 190;
/** Room kept above a natural-size card's answer row and below its answer input when both are framed (OLL 0026). */
const EDGE_PAD = 12;
const OPEN_REFLECTIONS_KEY = "octos-learn:open-reflections:v1";

function readOpenReflections(): Record<string, boolean> {
  try {
    const value = JSON.parse(localStorage.getItem(OPEN_REFLECTIONS_KEY) ?? "{}");
    return value && typeof value === "object" ? value as Record<string, boolean> : {};
  } catch {
    return {};
  }
}

function writeOpenReflections(value: Record<string, boolean>): void {
  try { localStorage.setItem(OPEN_REFLECTIONS_KEY, JSON.stringify(value)); } catch { /* per-device convenience only */ }
}

function renderedWorldRect(element: HTMLElement): WhiteboardRect | null {
  const x = Number.parseFloat(element.style.left);
  const y = Number.parseFloat(element.style.top);
  const explicitWidth = Number.parseFloat(element.style.width);
  const explicitHeight = Number.parseFloat(element.style.height);
  const fallbackWidth = element.classList.contains("learning-whiteboard-loading-block")
    ? 360
    : element.classList.contains("learning-selection-enhancement-pin")
      ? 26
      : element.classList.contains("learning-selection-enhancement")
        ? 330
        : element.classList.contains("learning-whiteboard-question-card")
          ? WHITEBOARD_QUESTION_CARD_WIDTH
          : element.classList.contains("learning-variable-controls")
            ? 360
            : element.classList.contains("learning-student-tasks")
              ? 330
          : 0;
  const fallbackHeight = element.classList.contains("learning-whiteboard-loading-block")
    ? 194
    : element.classList.contains("learning-selection-enhancement-pin")
      ? 26
      : element.classList.contains("learning-selection-enhancement")
        ? 360
        : element.classList.contains("learning-whiteboard-question-card")
          ? 130
          : element.classList.contains("learning-variable-controls")
            ? 96
            : element.classList.contains("learning-student-tasks")
              ? 240
          : 0;
  const width = Number.isFinite(explicitWidth)
    ? explicitWidth
    : element.offsetWidth || fallbackWidth;
  const height = Number.isFinite(explicitHeight)
    ? explicitHeight
    : element.offsetHeight || fallbackHeight;
  return Number.isFinite(x) && Number.isFinite(y) && width > 0 && height > 0
    ? { x, y, width, height }
    : null;
}

function measureVisualRegionBounds(
  board: OllLessonRuntimeController["board"],
  nodeLayer: HTMLElement,
): Record<string, WhiteboardRect> {
  if (!board) return {};
  const rectsByRegion = new Map<string, WhiteboardRect[]>();
  for (const element of nodeLayer.querySelectorAll<HTMLElement>(
    ".board-node[data-id]",
  )) {
    const nodeId = element.dataset.id;
    const node = nodeId ? board.nodes[nodeId] : undefined;
    if (!node || !courseVisualNodeKinds.has(String(node.kind ?? "text"))) {
      continue;
    }
    const bounds = renderedWorldRect(element);
    if (!bounds) continue;
    const regionId = typeof node.region_id === "string" && node.region_id
      ? node.region_id
      : "__legacy__";
    const rects = rectsByRegion.get(regionId) ?? [];
    rects.push(bounds);
    rectsByRegion.set(regionId, rects);
  }
  return Object.fromEntries([...rectsByRegion].flatMap(([regionId, rects]) => {
    const bounds = unionWhiteboardRects(rects);
    return bounds ? [[regionId, bounds]] : [];
  }));
}

/**
 * The rendered cards, group frames and connections (route and label badge) a stage's lesson zones take in, each with
 * the cards it joins (`lesson-zones.ts` decides which lesson owns them).
 */
function measureZoneItems(
  board: OllLessonRuntimeController["board"],
  elements: Pick<MountedInfiniteBoard["elements"], "nodes"> & Partial<Pick<MountedInfiniteBoard["elements"], "groups" | "connections" | "connectionLabels">>,
): ZoneItem[] {
  if (!board) return [];
  const items: ZoneItem[] = [];
  const membersOf = (id: string, seen = new Set<string>()): string[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    if (board.nodes[id]) return [id];
    return (board.groups[id]?.members ?? []).flatMap((member: string) => membersOf(member, seen));
  };
  for (const element of elements.nodes.querySelectorAll<HTMLElement>(".board-node[data-id]")) {
    const id = element.dataset.id!;
    const rect = board.nodes[id] ? renderedWorldRect(element) : null;
    if (rect) items.push({ id, nodeIds: [id], rect });
  }
  for (const element of elements.groups?.querySelectorAll<HTMLElement>(".board-group[data-id]") ?? []) {
    const id = element.dataset.id!;
    const nodeIds = membersOf(id);
    const rect = renderedWorldRect(element);
    if (nodeIds.length && rect) items.push({ id, nodeIds, rect });
  }
  // Connection routes and label badges are SVG in world units; a route can run outside the cards it joins.
  const connectionParts = [
    ...(elements.connections?.querySelectorAll<SVGGraphicsElement>(".connection-line[data-id]") ?? []),
    ...(elements.connectionLabels?.querySelectorAll<SVGGraphicsElement>(".connection-label-badge[data-id]") ?? []),
    ...(elements.connections?.querySelectorAll<SVGGraphicsElement>(".connection-label-badge[data-id]") ?? []),
  ];
  for (const element of connectionParts) {
    const id = element.dataset.id!;
    const connection = board.connections[id];
    if (!connection) continue;
    const ends = [connection.from, connection.to].map((end) => end?.node_id ?? end?.group_id);
    if (ends.some((end) => !end)) continue;
    const nodeIds = ends.flatMap((end) => membersOf(end!));
    let box: DOMRect | undefined;
    try { box = element.getBBox(); } catch { box = undefined; }
    if (!nodeIds.length || !box || !(box.width > 0 || box.height > 0)) continue;
    // A route is a line: give it the stroke's width so a straight route still has an area.
    const rect = { x: box.x - 2, y: box.y - 2, width: box.width + 4, height: box.height + 4 };
    items.push({ id: `${id}:${element.classList.contains("connection-line") ? "route" : "label"}`, nodeIds, rect });
  }
  return items;
}

function measureBoardNodeBounds(nodeLayer: HTMLElement): WhiteboardRect[] {
  return [...nodeLayer.querySelectorAll<HTMLElement>(".board-node[data-id]")]
    .flatMap((element) => {
      const bounds = renderedWorldRect(element);
      return bounds ? [bounds] : [];
    });
}

const emptyInkState: LearningInkState = {
  mode: "navigate",
  component_count: 0,
  selected_count: 0,
  pen_color: "#176b62",
  selection_color: null,
  selection_input: "unknown",
  selection_mode: "rectangle",
  selection_transform_enabled: false,
  selection_revision: 0,
  content_revision: 0,
  content_bounds: null,
  content_bounds_list: [],
  document_version: 0,
  saved: true,
};

function normalizeInkState(state: InkRuntimeState): LearningInkState {
  const enhanced = state as Partial<LearningInkState>;
  return {
    ...state,
    pen_color: enhanced.pen_color ?? "#176b62",
    selection_color: enhanced.selection_color ?? null,
    selection_mode: enhanced.selection_mode ?? "rectangle",
    selection_transform_enabled: enhanced.selection_transform_enabled ?? false,
    selection_revision: enhanced.selection_revision ?? 0,
    content_revision: enhanced.content_revision ?? 0,
    content_bounds: enhanced.content_bounds ?? null,
    content_bounds_list: enhanced.content_bounds_list ?? (
      enhanced.content_bounds ? [enhanced.content_bounds] : []
    ),
  };
}

const inkColorPresets = localizedCatalog([
  { color: "#176b62", label: "深青" },
  { color: "#1769aa", label: "蓝色" },
  { color: "#7a5aa3", label: "紫色" },
  { color: "#c75445", label: "红色" },
  { color: "#202b2a", label: "黑色" },
]);

const INK_PEN_WIDTH_KEY = "octos-learning-pen-width:v1";
const inkWidthPresets = localizedCatalog([
  { width: 1.25, label: "极细" },
  { width: 2, label: "细" },
  { width: 3.25, label: "标准" },
  { width: 5, label: "粗" },
]);

function initialInkPenWidth(): number {
  const stored = Number(localStorage.getItem(INK_PEN_WIDTH_KEY));
  if (Number.isFinite(stored) && stored >= 1 && stored <= 16) return stored;
  return import.meta.env.MODE === "android" ? 2 : 3.25;
}

function InkColorControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
}) {
  useLocale();
  return (
    <div className="learning-ink-colors" aria-label={label}>
      {inkColorPresets.map((preset) => (
        <button
          key={preset.color}
          type="button"
          className="learning-ink-color-swatch"
          style={{ "--ink-swatch": preset.color } as CSSProperties}
          onClick={() => onChange(preset.color)}
          aria-label={`${label}：${preset.label}`}
          aria-pressed={value.toLowerCase() === preset.color}
        />
      ))}
    </div>
  );
}

function viewportLayout(viewport: HTMLElement) {
  return teachingLayout(viewport.clientWidth, viewport.clientHeight, Boolean(viewport.closest("[data-guest-course]")));
}

function learningBoardInsets(viewport: HTMLElement): ViewportInsets & {
  occlusions: Array<{ x: number; y: number; width: number; height: number }>;
} {
  const embedded = viewport.hasAttribute("data-embedded-lesson");
  const androidRuntime = viewport.ownerDocument.documentElement
    .dataset.runtimePlatform === "android";
  const { compact, compactGuest: guest } = viewportLayout(viewport);
  const viewportRect = viewport.getBoundingClientRect();
  const chrome = [
    ...viewport.ownerDocument.querySelectorAll<HTMLElement>(boardOcclusionSelector),
  ].flatMap((element) => {
    if (element.hidden) return [];
    const rect = element.getBoundingClientRect();
    const left = Math.max(viewportRect.left, rect.left);
    const top = Math.max(viewportRect.top, rect.top);
    const right = Math.min(viewportRect.right, rect.right);
    const bottom = Math.min(viewportRect.bottom, rect.bottom);
    return right > left && bottom > top
      ? [{ x: left - viewportRect.left, y: top - viewportRect.top, width: right - left, height: bottom - top }]
      : [];
  });
  const bands = boardChromeInsets(viewportRect.width, viewportRect.height, chrome);
  // Captions are transient. Reserve their maximum footprint even between utterances so they never
  // move cards or make the camera chase the teacher. The host CSS defines the matching band.
  const captionBand = !embedded && (viewport.hasAttribute("data-step-planning")
    || (androidRuntime && viewport.hasAttribute("data-widget-board")))
    ? parseFloat(getComputedStyle(viewport).getPropertyValue("--oll-caption-clearance")) || 0 : 0;
  return {
    // Desktop keeps a modest band for the dock area as a floor; Android's
    // bands come only from its actual chrome so a 540px display is not
    // double-counted. Both layout and camera use these same insets.
    top: Math.round(Math.max(guest ? 56 : embedded ? 12 : androidRuntime ? 0 : compact ? 78 : 92, bands.top)),
    right: embedded ? 12 : androidRuntime ? 0 : compact ? 18 : 28,
    bottom: Math.round(Math.max(guest ? 60 : embedded ? 12 : androidRuntime ? 0 : compact ? 180 : 120, bands.bottom, captionBand)),
    left: embedded ? 12 : androidRuntime ? 0 : compact ? 18 : 28,
    ...(androidRuntime || embedded || guest ? { focusMargin: 24 } : {}),
    occlusions: bands.occlusions,
  };
}

function ensureScene3dInteractionHints(viewport: HTMLElement): void {
  const scenes = viewport.querySelectorAll<HTMLElement>(".scene3d-runtime");
  scenes.forEach((scene, index) => {
    const existingHint = scene.querySelector(".learning-scene3d-interaction-hint");
    if (existingHint) { existingHint.textContent = tr("拖动画面旋转 · 滚动缩放"); return; }
    const hint = viewport.ownerDocument.createElement("div");
    hint.className = "learning-scene3d-interaction-hint";
    hint.id = `learning-scene3d-interaction-hint-${index}`;
    hint.textContent = tr("拖动画面旋转 · 滚动缩放");
    const image = scene.querySelector<SVGElement>("svg[role='img']");
    image?.setAttribute("aria-describedby", hint.id);
    scene.append(hint);
  });
}

const TASK_SNAP_RADIUS_PX = 12;
const MAX_TASK_SNAP_RANGE_RATIO = 0.04;
const MAX_TASK_SNAP_SAMPLES = 20_000;

function snapValueToActiveTask(
  runtime: OllLessonRuntimeController | null,
  alias: string,
  value: number,
  snapDistance: number,
  control: "slider" | "geometry_point",
): number {
  if (!runtime?.board || !Number.isFinite(snapDistance) || snapDistance <= 0) {
    return value;
  }
  const task = runtime.studentTasks
    .filter((progress) => progress.available && progress.status !== "succeeded")
    .map((progress) => runtime.studentTaskDefinitions.find((definition) =>
      definition.as === progress.task_id))
    .filter((definition): definition is AuthoringVariableStudentTask =>
      definition?.completion.kind === "expression_target")
    .find((definition) =>
      definition.allowed_operations.some((operation) =>
        operation.variable === alias && operation.controls.includes(control)));
  if (!task) return value;
  const allowed = task.allowed_operations.find((operation) =>
    operation.variable === alias && operation.controls.includes(control));
  const variable = runtime.board.variables?.[alias];
  if (!allowed || !variable) return value;
  const range = variable.max - variable.min;
  const step = variable.control?.step ?? range / 100;
  if (!Number.isFinite(step) || step <= 0 || range <= 0) return value;
  const values = Object.fromEntries(Object.entries(runtime.board.variables ?? {})
    .map(([variableAlias, model]) => [variableAlias, model.value]));
  const succeeds = (candidate: number): boolean => {
    try {
      const actual = evaluateMathExpression(task.completion.expression, {
        ...values,
        [alias]: candidate,
      });
      return Number.isFinite(actual)
        && Math.abs(actual - task.completion.value) <= task.completion.tolerance;
    } catch {
      return false;
    }
  };
  if (succeeds(value)) return value;

  const firstStep = Math.max(
    0,
    Math.floor((value - snapDistance - variable.min) / step),
  );
  const lastStep = Math.min(
    Math.floor(range / step + 1e-12),
    Math.ceil((value + snapDistance - variable.min) / step),
  );
  if (lastStep < firstStep) return value;
  const candidateSteps: number[] = [];
  const stepCount = lastStep - firstStep + 1;
  if (stepCount <= MAX_TASK_SNAP_SAMPLES) {
    for (let index = firstStep; index <= lastStep; index += 1) {
      candidateSteps.push(index);
    }
  } else {
    for (let sample = 0; sample < MAX_TASK_SNAP_SAMPLES; sample += 1) {
      candidateSteps.push(Math.round(
        firstStep + (lastStep - firstStep) * sample
          / (MAX_TASK_SNAP_SAMPLES - 1),
      ));
    }
    candidateSteps.push(Math.round((value - variable.min) / step));
  }
  let snapped = value;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const index of new Set(candidateSteps)) {
    const candidate = Number((variable.min + index * step).toPrecision(15));
    const distance = Math.abs(candidate - value);
    if (
      candidate < variable.min
      || candidate > variable.max
      || distance > snapDistance
      || distance >= nearestDistance
      || !succeeds(candidate)
    ) continue;
    snapped = candidate;
    nearestDistance = distance;
  }
  return snapped;
}

function sliderTaskSnapDistance(
  runtime: OllLessonRuntimeController | null,
  alias: string,
  trackWidth: number,
): number {
  const variable = runtime?.board?.variables?.[alias];
  if (!variable || !Number.isFinite(trackWidth) || trackWidth <= 0) return 0;
  const range = variable.max - variable.min;
  return Math.min(
    range * TASK_SNAP_RADIUS_PX / trackWidth,
    range * MAX_TASK_SNAP_RANGE_RATIO,
  );
}

function geometryTaskSnapDistance(
  viewport: HTMLElement,
  runtime: OllLessonRuntimeController | null,
  alias: string,
): number {
  const variable = runtime?.board?.variables?.[alias];
  if (!variable) return 0;
  const control = [...viewport.querySelectorAll<SVGCircleElement>(
    "circle[data-oll-variable-control]",
  )].find((candidate) => candidate.dataset.ollVariableControl === alias);
  const svg = control?.closest<SVGSVGElement>("svg");
  const viewBox = svg?.viewBox?.baseVal;
  const rect = svg?.getBoundingClientRect();
  const centerX = Number(control?.dataset.angleCenterX);
  const centerY = Number(control?.dataset.angleCenterY);
  const pointX = Number(control?.getAttribute("cx"));
  const pointY = Number(control?.getAttribute("cy"));
  if (
    !control
    || !viewBox
    || !rect
    || viewBox.width <= 0
    || viewBox.height <= 0
    || rect.width <= 0
    || rect.height <= 0
    || ![centerX, centerY, pointX, pointY].every(Number.isFinite)
  ) return 0;
  const radiusPx = Math.hypot(
    (pointX - centerX) * rect.width / viewBox.width,
    (pointY - centerY) * rect.height / viewBox.height,
  );
  if (!Number.isFinite(radiusPx) || radiusPx <= 0) return 0;
  const normalizedUnit = variable.unit?.trim().toLowerCase() ?? "";
  const usesDegrees = !/弧度|radian|rad/u.test(normalizedUnit)
    && /角度|度|°|degree|deg/u.test(normalizedUnit);
  const turn = usesDegrees ? 360 : Math.PI * 2;
  return Math.min(
    TASK_SNAP_RADIUS_PX * turn / (Math.PI * 2 * radiusPx),
    (variable.max - variable.min) * MAX_TASK_SNAP_RANGE_RATIO,
  );
}

export interface WhiteboardWorksheet {
  controller: WorksheetController;
  lessons: Readonly<Record<string, WorksheetLessonState>>;
  explainDisabled: boolean;
  onExplain: (itemId: string) => void;
  onViewLesson: (itemId: string) => void;
  /** The learner goes back to the worksheet, wherever they are: `focus` is bumped. */
  onReturn: () => void;
  /** Bumped when the learner asks to go back to the worksheet; `active` until they return to a lesson. */
  focus: { sequence: number; active: boolean };
  /** The learner is at the worksheet rather than at a lesson: its bar and its chrome are shown. */
  shown: boolean;
  preparingLesson?: boolean;
  /** What the worksheet's bar offers at the end, once it is handed in. */
  endAction?: ReactNode;
  /** Starts another worksheet at once: offered as soon as this one is marked. */
  again?: WorksheetAgain;
  /** Starts practice on one question, or a floor of the tower. */
  onSheet?: (sheet: SpecialSheet) => void;
}
/** The strip at the bottom of the board that the worksheet's bar and the teacher take. */
const WORKSHEET_BAR = 56;
/** How large a worksheet without pages is shown at most: as large as the platform's camera would. */
const largestStripScale = () => isAndroidRuntime() ? .8 : 1.1;
/** The screen, and the part of it the app's own bars leave free for such a worksheet. */
function stripScreen(viewport: HTMLElement) {
  const screen = { width: viewport.clientWidth, height: viewport.clientHeight }, insets = learningBoardInsets(viewport);
  const left = Math.max(insets.left ?? 0, 24), top = Math.max(insets.top ?? 0, 24);
  return { screen, free: { x: left, y: top, width: screen.width - left - Math.max(insets.right ?? 0, 24), height: screen.height - top - Math.max(insets.bottom ?? 0, WORKSHEET_BAR) } };
}

export function LearningWhiteboard({
  gestureToggleHost,
  runtime: lesson,
  resolveAsset,
  embedded = false,
  portableCourseRegion,
  inkSessionId,
  inkMergeSourceSessionId,
  inkStore: persistentInkStore = indexedInkStore,
  temporaryInk = false,
  recoveringInk = false,
  mergeInkSources,
  onInkMergeComplete,
  loadingState,
  questions = [],
  courseRegions = [],
  playbackCourseTarget,
  cameraFollowSequence,
  learnerCameraHold = false,
  onLearnerHoldChange,
  onAdjustableChange,
  followLessonRequest,
  onPlaceQuestion,
  onUpdateCourseRegion,
  onInkActivity,
  onInkSaveHandlerChange,
  closingInk,
  onCourseRendered,
  selectionEnhancements = [],
  selectionSources = [],
  selectionCardLayouts = {},
  onClassifyInkSelection,
  onAskInkSelection,
  onVoiceInkSelection,
  onVoiceInkSelectionCaptureChange,
  onBoardWritingReady,
  onDeleteSelectionEnhancement,
  onDeleteSelectionSources,
  onSelectionCardLayoutChange,
  onRetryDegradedVisual,
  onAskReflection,
  askReflectionDisabled = false,
  taskReactions = NEUTRAL_REACTIONS,
  overlay,
  presentation = "stage",
  worksheet,
}: {
  /** A worksheet beside the lessons, on its own layer at fixed world coordinates. */
  worksheet?: WhiteboardWorksheet;
  /**
   * How the lesson's cards are drawn (North Star M1a). A played lesson is a "stage": one open board, each lesson in
   * a light zone, and the cards the lesson is not about dimmed. "card" draws every card in its frame, as an editor
   * does. Only paint changes, so every box, the layout and the camera are the same in both.
   */
  presentation?: BoardPresentation;
  /** Host beside the workspace's other input-mode toggles. */
  gestureToggleHost?: HTMLElement | null;
  /**
   * Shown over the board, such as a presenter in its corner. Elements marked
   * data-learning-board-occlusion keep the lesson's content clear of it.
   */
  overlay?: ReactNode;
  runtime?: OllLessonRuntimeController | null;
  /** Images the lesson refers to by asset ID, such as a learner's frozen handwriting. */
  resolveAsset?: ImageAssetResolver;
  /** A bounded lesson player with its controls outside the board viewport. */
  embedded?: boolean;
  /** Fixed task lines of the teacher who gave this lesson. */
  taskReactions?: TeacherReactions;
  portableCourseRegion?: {
    x: number;
    y: number;
    reservedWidth: number;
  };
  inkSessionId?: string;
  inkMergeSourceSessionId?: string;
  inkStore?: typeof indexedInkStore;
  /** Preview boards can be written on without creating a saved document. */
  temporaryInk?: boolean;
  recoveringInk?: boolean;
  mergeInkSources?: MergeInkSources;
  onInkMergeComplete?: (
    sourceSessionId: string,
    targetSessionId: string,
  ) => void;
  loadingState?: WhiteboardLoadingState | null;
  questions?: WhiteboardQuestionRecord[];
  courseRegions?: CourseRegionRecord[];
  playbackCourseTarget?: {
    courseId: string;
    sequence: number;
  } | null;
  /**
   * Bumped by the host on each explicit seek the learner makes that does not change `playbackCourseTarget` (the next
   * Beat, viewing a Step or Beat): the camera follows the lesson again (North Star M1b).
   */
  cameraFollowSequence?: number;
  /**
   * North Star M1b, off by default: the learner's pan, wheel, pinch or zoom control holds the camera (OLL
   * `setLearnerHold`) until the "回到讲解" control, a seek (`playbackCourseTarget`, `cameraFollowSequence`), a new
   * question or an opened card task. The workspace turns it on; the CoursePack and Studio pages leave it off.
   */
  learnerCameraHold?: boolean;
  /**
   * A host with its own chrome for the "回到讲解" control (the workspace's top bar) is told when the learner holds the
   * camera, and bumps `followLessonRequest` when the control is pressed. Without it, the board shows its own control.
   */
  onLearnerHoldChange?: (held: boolean) => void;
  /** Told whether the finished board has pictures the learner can change by themselves (component-explorer.tsx). */
  onAdjustableChange?: (adjustable: boolean) => void;
  followLessonRequest?: number;
  onPlaceQuestion?: (
    questionId: string,
    position: { x: number; y: number },
  ) => void;
  onUpdateCourseRegion?: (
    courseRegionId: string,
    patch: Partial<Pick<
      CourseRegionRecord,
      "runtimeRegionId" | "bounds" | "reservedWidth"
    >>,
  ) => void;
  onInkActivity?: () => void;
  closingInk?: Set<Promise<void>>;
  onInkSaveHandlerChange?: (
    handler: (() => Promise<void>) | null,
  ) => void;
  onCourseRendered?: (event: LearningCourseRenderEvent) => void;
  selectionEnhancements?: SelectionEnhancementArtifact[];
  onBoardWritingReady?: (ready: boolean) => void;
  selectionSources?: InkSelectionSnapshot[];
  selectionCardLayouts?: Readonly<Record<string, SelectionEnhancementCardLayout>>;
  onClassifyInkSelection?: (request: {
    snapshot: InkSelectionSnapshot;
    boardContext: SelectionBoardContext;
    selectionImage: File;
  }) => Promise<SelectionClassification>;
  onAskInkSelection?: (request: {
    snapshot: InkSelectionSnapshot;
    question: string;
    contentKind: SelectionContentKind;
    recognizedContent?: string;
    recognitionConfidence?: "high" | "medium" | "low";
    toolId: SelectionToolId;
    boardContext: SelectionBoardContext;
    contextImage: File;
    /** The learner chose "Only my handwriting" in the question panel: nothing of the lesson goes with the request. */
    handwritingOnly?: boolean;
  }) => Promise<void> | void;
  onVoiceInkSelection?: (request: {
    snapshot: InkSelectionSnapshot;
    contentKind: SelectionContentKind;
    boardContext: SelectionBoardContext;
    contextImage: File;
    /** The learner chose "Only my handwriting" in the question panel: nothing of the lesson goes with the request. */
    handwritingOnly?: boolean;
  }) => Promise<void> | void;
  onVoiceInkSelectionCaptureChange?: (
    capture: VoiceInkSelectionCapture | null,
  ) => void;
  onReferenceInkSelection?: (request: {
    snapshot: InkSelectionSnapshot;
    contentKind: SelectionContentKind;
    boardContext: SelectionBoardContext;
    contextImage: File;
    label: string;
  }) => Promise<void> | void;
  onDeleteSelectionEnhancement?: (turnId: string) => void;
  onDeleteSelectionSources?: (sourceIds: string[]) => void;
  onSelectionCardLayoutChange?: (
    turnId: string,
    layout: SelectionEnhancementCardLayout,
  ) => void;
  onRetryDegradedVisual?: (
    request: DegradedVisualRetryRequest,
  ) => Promise<void> | void;
  /**
   * Asks the teacher about a thinking question with no reference answer: the question and the lesson that posed it.
   * Without it the card offers no button.
   */
  onAskReflection?: (reflection: ReflectionFocus) => Promise<void> | void;
  /** The teacher cannot take a question now (the composer is disabled too). */
  askReflectionDisabled?: boolean;
}) {
  useLocale();
  // What the board shows and answers with: the lesson, with the picture the learner is trying out in its place.
  const { runtime, explore: exploreCard, change: changeExplored } = useExploredCard(lesson);
  const inkStore = useMemo<typeof indexedInkStore>(() => {
    if (!temporaryInk) return persistentInkStore;
    const documents = new Map<string, Parameters<typeof indexedInkStore.save>[1]>();
    return {
      async load(key) { return documents.get(key) ?? null; },
      async save(key, record) { documents.set(key, record); },
      async remove(key) { documents.delete(key); },
    };
  }, [persistentInkStore, temporaryInk]);
  const savedInkSessionId = temporaryInk ? undefined : inkSessionId;
  const viewportRef = useRef<HTMLDivElement>(null);
  // The board is mounted once; it asks for assets through this ref.
  const resolveAssetRef = useRef(resolveAsset);
  useEffect(() => { resolveAssetRef.current = resolveAsset; }, [resolveAsset]);
  const runtimeRef = useRef<OllLessonRuntimeController | null>(runtime ?? null);
  const questionsRef = useRef(questions);
  useLayoutEffect(() => { questionsRef.current = questions; }, [questions]);
  const mountedRef = useRef<MountedInfiniteBoard | null>(null);
  useEffect(() => subscribeLocale(() => {
    (mountedRef.current?.view as unknown as { setLocale?: (locale: string) => void } | undefined)?.setLocale?.(getLocale());
    (inkRuntimeRef.current as unknown as { setLocale?: (locale: string) => void } | null)?.setLocale?.(getLocale());
    if (viewportRef.current) ensureScene3dInteractionHints(viewportRef.current);
  }), []);
  const cameraControllerRef = useRef<WhiteboardCameraController | null>(null);
  // North Star M1b: the learner moved the board and holds the camera (OLL `setLearnerHold`) until "back to the lesson",
  // an explicit seek or replay, a new question, or an opened card task. Mirrors the view; the view is the source.
  const learnerHeldRef = useRef(false);
  const [learnerHeld, setLearnerHeld] = useState(false);
  // Read by the board's mount effect (a later layout effect in the same commit).
  const learnerCameraHoldRef = useRef(learnerCameraHold);
  useLayoutEffect(() => { learnerCameraHoldRef.current = learnerCameraHold; }, [learnerCameraHold]);
  /**
   * The camera follows the lesson again. From "back to the lesson" (`control`), it frames now what the lesson is about
   * (the attention targets, else the Beat's composition once shown, else what the current operation is about; during
   * a variable animation, the animation's own frame), not waiting for the next Beat (Learn's composition cache would
   * skip the Beat already framed), and the course overview held back meanwhile is asked for again. From a seek, the
   * hold ends and the seek's own framing follows.
   */
  // The frame of the lesson playing now (its cards and docked chrome), for "back to the lesson" when the hold kept
  // nothing of it (it began while the learner held the camera). Set below, where the parts it reads exist.
  const activeCourseRectRef = useRef<() => WhiteboardRect | undefined>(() => undefined);
  const followLesson = useCallback((reason: "control" | "seek") => {
    const view = mountedRef.current?.view;
    if (!view) return;
    // From the worksheet the camera is the host's, not the learner's: it is let go, and the lesson framed below.
    const fromWorksheet = cameraControllerRef.current?.leaveWorksheet() ?? false;
    if (fromWorksheet) view.releaseHostCamera();
    if (reason === "seek" && !view.isLearnerHeld()) return;
    const active = runtimeRef.current;
    const targets = !active || active.activeVariableAnimation ? []
      : active.attentionTargets.length ? active.attentionTargets
        : compositionTargetsRendered(active.board, active.compositionTargets) ? active.compositionTargets : [];
    if (fromWorksheet && !view.isLearnerHeld()) {
      const rect = activeCourseRectRef.current();
      if (rect) view.focusWorldRect(rect, { framing: "course" });
      if (targets.length) view.focusTargets(targets);
      return;
    }
    // From the control, the latest frame held back wins: the board's own (a teaching focus) or one the host held back
    // for the course playing now (its overview, a question or card the learner asked for just before moving the board).
    const boardHeldAt = view.heldTeachingFrameTime();
    const courseHeldAt = cameraControllerRef.current?.heldBackFrameTime() ?? null;
    const replayCourse = reason === "control" && courseHeldAt !== null
      && (boardHeldAt === undefined || courseHeldAt > boardHeldAt);
    view.releaseLearnerHold({
      reframe: reason === "control" && !replayCourse,
      targets,
      ...(reason === "control" ? { fallbackRect: activeCourseRectRef.current() } : {}),
    });
    cameraControllerRef.current?.learnerHoldReleased(replayCourse);
  }, []);
  const focusedLoadingTurnRef = useRef<string | null>(null);
  const availableTaskKeysRef = useRef(new Set<string>());
  const availableTaskKeysSeededRef = useRef(false);
  const coursesObservedInProgressRef = useRef(new Set<string>());
  const restoredCourseFocusRef = useRef<string | null>(null);
  const measuredCourseBoundsKeyRef = useRef("");
  const renderedAttentionRef = useRef("");
  const renderedFocusRef = useRef<string[]>([]);
  const renderedCompositionRef = useRef("");
  const renderedCompositionCursorRef = useRef(-1);
  const renderedAnimationActiveRef = useRef(false);
  const inkRuntimeRef = useRef<LearningInkRuntime | null>(null);
  const inkCameraGateRef = useRef<InkCameraGate<InkCameraBoard> | null>(null);
  const worksheetMade = worksheet?.controller.worksheet ?? null, worksheetSubmitted = worksheet?.controller.phase === "submitted";
  const worksheetSheet = useMemo(() => worksheetMade && shownSheet(worksheetMade, worksheetSubmitted), [worksheetMade, worksheetSubmitted]);
  // While a worksheet is answered, the board's ink is the worksheet's own document; the board's returns afterwards.
  const worksheetInkActive = Boolean(worksheetSheet && worksheet?.controller.owner && worksheet.controller.phase === "answering");
  const worksheetControllerRef = useRef(worksheet?.controller);
  const worksheetTrackerRef = useRef<WorksheetInkTracker | null>(null);
  const [worksheetLayer, setWorksheetLayer] = useState<{ host: HTMLDivElement; camera: MountedInfiniteBoard["view"] } | null>(null);
  const [worksheetAnswered, setWorksheetAnswered] = useState<readonly string[]>([]);
  /** The page the learner is at, on a worksheet with pages. It follows them when they move the board themselves. */
  const [worksheetPage, setWorksheetPage] = useState(0);
  const worksheetPageRef = useRef(0);
  const worksheetSheetRef = useRef<Worksheet | null>(null);
  /** The worksheet whose ink the board shows, with where that ink is kept: the one wanted, and the one mounted. */
  const worksheetInkSheetRef = useRef<{ sheet: Worksheet; key: string } | null>(null);
  const mountedInkSheetRef = useRef<{ sheet: Worksheet; key: string } | null>(null);
  const requestedInkSession = useRef(inkSessionId);
  const mountedInkSession = useRef<string | undefined>(undefined);
  const remountInkRef = useRef<(() => void) | null>(null);
  /** The ink document that could not be opened: nothing may be handed in from it. */
  const [inkRestoreFailed, setInkRestoreFailed] = useState(false);
  useLayoutEffect(() => {
    requestedInkSession.current = inkSessionId;
    worksheetControllerRef.current = worksheet?.controller;
    worksheetSheetRef.current = worksheetSheet;
    const owner = worksheet?.controller.owner;
    worksheetInkSheetRef.current = worksheetInkActive && worksheetSheet && owner ? { sheet: worksheetSheet, key: worksheetInkStorageKey(owner, worksheetSheet) } : null;
  });
  // Read by the mount effect, which can run after the policy effect below.
  const inkCameraPolicyRef = useRef({ suspended: false, navigating: true });
  // Only the APK's transparent js-draw canvases (behind the SVG mirror) may
  // lag the camera; visible js-draw ink must follow every frame.
  const inkEditorSurfaceHiddenRef = useRef(false);
  const inkMergeAttemptRef = useRef<string | null>(null);
  const observedReplay = useRef<{ source: string; target: string } | null>(null);
  const inkActivityReportedRef = useRef(false);
  const onInkActivityRef = useRef(onInkActivity);
  const restoredInkRef = useRef<LearningInkRuntime | null>(null);
  const [closing] = useState(() => closingInk ?? new Set<Promise<void>>());
  const onUpdateCourseRegionRef = useRef(onUpdateCourseRegion);
  const inkSelectionVersionRef = useRef({
    documentVersion: 0,
    selectedCount: 0,
    selectionRevision: 0,
  });
  const missingInkSelectionSourcesRef = useRef(new Set<string>());
  const selectionSourceCheckVersionRef = useRef<number | null>(null);
  const selectionClassificationRequestRef = useRef(0);
  const unsubscribeInkRef = useRef<(() => void) | null>(null);
  const cancelBoardDrag = useRef<(() => void) | null>(null);
  const sliderOperationsRef = useRef(new Map<string, {
    input: StudentInputMethod;
    value: number;
    operationId?: string;
    pointerId?: number;
  }>());
  const cancelledSliders = useRef(new Set<string>());
  const pendingSliderUpdatesRef = useRef(new Map<string, number>());
  // While a learner drags, the slider shows the pointer's value; writing the
  // lagging runtime value back into a dragged range input made its thumb and
  // number jump backwards.
  const [draggedSliderValues, setDraggedSliderValues] = useState<Record<string, number>>({});
  const sliderUpdateFrameRef = useRef<number | null>(null);
  const pendingBoardVariableUpdatesRef = useRef(new Map<string, {
    value: number;
    event: Parameters<
      OllLessonRuntimeController["handleStudentVariableInput"]
    >[2];
  }>());
  const boardVariableUpdateFrameRef = useRef<number | null>(null);
  const [inkState, setInkState] = useState<LearningInkState>(emptyInkState);
  const [inkPenWidth, setInkPenWidthState] = useState(initialInkPenWidth);
  const inkPenWidthRef = useRef(inkPenWidth);
  const [inkWidthMenuOpen, setInkWidthMenuOpen] = useState(false);
  const [inkAvailable, setInkAvailable] = useState(false);
  const { airWritingEnabled } = useExperimentalFeatures();
  const handwritingEnabled = airWritingEnabled && !temporaryInk;
  const handwritingInputRef = useRef<BoardHandwritingInput | null>(null);
  const [inkError, setInkError] = useState("");
  const [writingRetry, setWritingRetry] = useState(0);
  const [writingError, setWritingError] = useState("");
  const writingInFlightRef = useRef(new Set<string>());
  const writingQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let active = true;
    const ink = inkRuntimeRef.current as (InkRuntime & {
      writeAiPaths?: (id: string, paths: string[]) => Promise<boolean>;
    }) | null;
    if (temporaryInk || import.meta.env.VITE_ENABLE_BOARD_WRITING !== "true") {
      onBoardWritingReady?.(false);
      return;
    }
    if (!inkAvailable) return;
    if (!ink?.writeAiPaths) {
      onBoardWritingReady?.(false);
      return;
    }
    // Advertise the negotiated ink API immediately. The artifact writer
    // already waits for the worker-owned font preparation below, so model
    // routing never needs to degrade to a card while the font is warming.
    onBoardWritingReady?.(true);
    void import("../board-writing").then(({ prepareBoardWritingFont }) =>
      prepareBoardWritingFont()).catch(() => {
      if (active) {
        onBoardWritingReady?.(false);
        setWritingError(tr("手写字体加载失败，请重试。"));
      }
    });
    return () => { active = false; onBoardWritingReady?.(false); };
  }, [inkAvailable, onBoardWritingReady, temporaryInk, writingRetry]);
  useEffect(() => {
    const ink = inkRuntimeRef.current as (InkRuntime & {
      writeAiPaths?: (id: string, paths: string[]) => Promise<boolean>;
      getSelectionSourceBounds?: (
        snapshot: InkSelectionSnapshot,
      ) => InkSelectionSnapshot["bounds"] | null;
    }) | null;
    if (!inkAvailable || inkMergeSourceSessionId || worksheetInkActive) return;
    if (!ink?.writeAiPaths) {
      if (selectionEnhancements.some((artifact) => artifact.response.kind === "board_writing")) {
        const timer = window.setTimeout(() => {
          setWritingError(tr("当前笔迹组件不支持恢复这份板书，请更新客户端。"));
        }, 0);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    for (const artifact of selectionEnhancements) {
      if (artifact.response.kind !== "board_writing") continue;
      const id = `${inkSessionId}:${artifact.turn_id}`;
      if (writingInFlightRef.current.has(id)) continue;
      writingInFlightRef.current.add(id);
      const lines = artifact.response.lines;
      const sourceSnapshot = selectionSources.find(
        (source) => source.source_id === artifact.source.source_id,
      );
      writingQueueRef.current = writingQueueRef.current.then(async () => {
        const { layoutBoardWriting, prepareBoardWritingFont } = await import("../board-writing");
        await prepareBoardWritingFont();
        if (inkRuntimeRef.current !== ink) { writingInFlightRef.current.delete(id); return; }
        const occupiedSpace = (): WhiteboardRect[] => {
          const viewport = viewportRef.current;
          const view = mountedRef.current?.view;
          const occupied = [...ink.state.content_bounds_list ?? []];
          if (!viewport || !view) return occupied;
          for (const element of viewport.querySelectorAll<HTMLElement>(".board-node[data-id], [data-question-id], [data-enhancement-id]")) {
            const bounds = renderedWorldRect(element);
            if (bounds) occupied.push(bounds);
          }
          const frame = viewport.getBoundingClientRect();
          for (const element of viewport.parentElement?.querySelectorAll<HTMLElement>("[data-learning-board-occlusion]") ?? []) {
            const box = element.getBoundingClientRect();
            const topLeft = view.viewportToBoard({ x: box.left - frame.left, y: box.top - frame.top });
            const bottomRight = view.viewportToBoard({ x: box.right - frame.left, y: box.bottom - frame.top });
            occupied.push({ x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y });
          }
          return occupied;
        };
        const currentSourceBounds = () => sourceSnapshot
          ? ink.getSelectionSourceBounds?.(sourceSnapshot) ?? artifact.source.bounds
          : artifact.source.bounds;
        for (let attempt = 0; attempt < 4; attempt++) {
          const occupied = occupiedSpace();
          const sourceBounds = currentSourceBounds();
          const { paths } = await layoutBoardWriting(lines, sourceBounds, occupied);
          if (inkRuntimeRef.current !== ink) { writingInFlightRef.current.delete(id); return; }
          // Worker layout yields. Recheck space before committing if the learner
          // drew or moved strokes while outlines were being prepared.
          if (
            JSON.stringify(occupied) !== JSON.stringify(occupiedSpace())
            || JSON.stringify(sourceBounds) !== JSON.stringify(currentSourceBounds())
          ) continue;
          await ink.writeAiPaths!(artifact.turn_id, paths);
          return;
        }
        throw new Error(tr("白板内容正在变化，请稍后重试板书。"));
      }).catch((cause: unknown) => {
        writingInFlightRef.current.delete(id);
        if (inkRuntimeRef.current === ink) setWritingError(cause instanceof Error ? cause.message : tr("板书写入失败"));
      });
    }
  }, [inkAvailable, inkMergeSourceSessionId, inkSessionId, selectionEnhancements, selectionSources, worksheetInkActive, writingRetry]);
  const [inkSupportsColors, setInkSupportsColors] = useState(false);
  const [currentSelectionSourceBoundsById, setCurrentSelectionSourceBoundsById] =
    useState<ReadonlyMap<string, InkSelectionSnapshot["bounds"]>>(() => new Map());
  const [inkColorPaletteOpen, setInkColorPaletteOpen] = useState(false);
  const [taskError, setTaskError] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  // A row of blanks (decision 0023 amendment 1): each blank's draft, and the blanks left empty or unreadable.
  const [rowDrafts, setRowDrafts] = useState<Record<string, Record<string, string>>>({});
  const [unreadableRowBlanks, setUnreadableRowBlanks] = useState<Record<string, string[]>>({});
  const [unreadableAnswerTask, setUnreadableAnswerTask] = useState<string | null>(null);
  const [enhancementLayer, setEnhancementLayer] =
    useState<HTMLDivElement | null>(null);
  /** The world layer behind the cards where each lesson's zone is drawn (stage presentation). */
  const [zoneLayer, setZoneLayer] = useState<HTMLDivElement | null>(null);
  const [questionCardRects, setQuestionCardRects] = useState<Record<string, WhiteboardRect>>({});
  const [visibleBoardBounds, setVisibleBoardBounds] =
    useState<WhiteboardRect | undefined>();
  const [lessonLoadingPosition, setLessonLoadingPosition] = useState({
    left: 120,
    top: 120,
  });
  const [teachingWidth, setTeachingWidth] = useState(1300);
  const [teachingViewport, setTeachingViewport] = useState<{width:number; height:number; insets:ViewportInsets; readingScale:number; planningScale:number; compact:boolean} | null>(null);
  /** The screen was measured with the lesson, and the floating controls that come with it, on the page. */
  const [lessonMeasured, setLessonMeasured] = useState(false);
  const measureViewportRef = useRef<(() => void) | null>(null);
  const [courseGeometryRevision, setCourseGeometryRevision] = useState(0);
  const automaticOverviewRef = useRef<string | null>(null);
  const lastOverviewFrameRef = useRef("");
  const lastOverviewInputsRef = useRef<string | undefined>(undefined);
  const overviewFrameSequenceRef = useRef(0);
  const [runtimeRegionBounds, setRuntimeRegionBounds] = useState<
    Record<string, WhiteboardRect>
  >({});
  const [runtimeVisualRegionBounds, setRuntimeVisualRegionBounds] = useState<
    Record<string, WhiteboardRect>
  >({});
  const [runtimeNodeBounds, setRuntimeNodeBounds] =
    useState<WhiteboardRect[]>([]);
  const [runtimeZoneItems, setRuntimeZoneItems] = useState<ZoneItem[]>([]);
  const [runtimeAttachmentBounds, setRuntimeAttachmentBounds] = useState<
    Record<string, WhiteboardRect>
  >({});
  const [interactionMeasuredSizes, setInteractionMeasuredSizes] = useState<
    Record<string, { signature: string; width: number; height: number; controlsHeight: number; focusHeight: number }>
  >({});
  const [selectionQuestionOpen, setSelectionQuestionOpen] = useState(false);
  const [selectionQuestion, setSelectionQuestion] = useState("");
  const [selectionContentKind, setSelectionContentKind] =
    useState<SelectionContentKind>("unknown");
  const [selectionRequestPending, setSelectionRequestPending] = useState(false);
  const [preparedSelection, setPreparedSelection] =
    useState<PreparedSelectionContext | null>(null);
  const [selectedBoardTargetIds, setSelectedBoardTargetIds] =
    useState<string[]>([]);
  const [selectionClassification, setSelectionClassification] =
    useState<SelectionClassification | null>(null);
  const [selectionClassificationStatus, setSelectionClassificationStatus] =
    useState<"idle" | "loading" | "ready" | "error">("idle");
  const [retryingDegradedNodeId, setRetryingDegradedNodeId] =
    useState<string | null>(null);
  const [requestedDegradedNodeIds, setRequestedDegradedNodeIds] =
    useState<Set<string>>(() => new Set());
  const inkColorPaletteAvailable = inkSupportsColors && (
    inkState.mode === "draw"
    || (inkState.mode === "select" && inkState.selected_count > 0)
  );

  useEffect(() => {
    onUpdateCourseRegionRef.current = onUpdateCourseRegion;
  }, [onUpdateCourseRegion]);

  useEffect(() => {
    const ink = inkRuntimeRef.current;
    if (!inkAvailable) return;
    let frame = 0;
    const update = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        setCurrentSelectionSourceBoundsById(new Map(selectionSources.flatMap((source) => {
          const bounds = ink?.getSelectionSourceBounds?.(source);
          return bounds ? [[source.source_id, bounds]] : [];
        })));
      });
    };
    update();
    const unsubscribe = ink?.subscribeGeometry?.(update);
    return () => {
      window.cancelAnimationFrame(frame);
      unsubscribe?.();
    };
  }, [inkAvailable, inkSessionId, selectionSources]);

  const selectionPlacementRequestKey = [
    ...questions.map((question) => `${question.id}:${question.status}`),
    ...selectionEnhancements.map((artifact) =>
      `${artifact.turn_id}:${artifact.response.kind}`),
  ].join("|");
  useEffect(() => {
    if (!enhancementLayer) return;
    const viewport = viewportRef.current;
    const view = mountedRef.current?.view;
    if (!viewport || !view) return;
    const topLeft = view.viewportToBoard({ x: 0, y: 0 });
    const bottomRight = view.viewportToBoard({
      x: viewport.clientWidth,
      y: viewport.clientHeight,
    });
    const next = {
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    };
    if (!Object.values(next).every(Number.isFinite)) return;
    setVisibleBoardBounds((current) =>
      current
      && current.x === next.x
      && current.y === next.y
      && current.width === next.width
      && current.height === next.height
        ? current
        : next);
    // Existing cards must not move just because the learner pans or zooms.
    // Capture the viewport only when a card is added or changes phase.
  }, [enhancementLayer, selectionPlacementRequestKey]);

  useEffect(() => {
    if (!playbackCourseTarget) return;
    coursesObservedInProgressRef.current.add(playbackCourseTarget.courseId);
    cameraControllerRef.current?.markCourseActive(
      playbackCourseTarget.courseId,
      true,
    );
    // A replay or a Step or Beat the learner chose: the camera follows the lesson again (North Star M1b).
    followLesson("seek");
    mountedRef.current?.view.releaseHostCamera();
  }, [playbackCourseTarget, followLesson]);
  useEffect(() => {
    if (cameraFollowSequence) followLesson("seek");
  }, [cameraFollowSequence, followLesson]);
  useEffect(() => {
    mountedRef.current?.view.setLearnerHold(learnerCameraHold);
  }, [learnerCameraHold]);
  const onLearnerHoldChangeRef = useRef(onLearnerHoldChange);
  useLayoutEffect(() => { onLearnerHoldChangeRef.current = onLearnerHoldChange; }, [onLearnerHoldChange]);
  const hostShowsFollowControl = Boolean(onLearnerHoldChange);
  useEffect(() => {
    onLearnerHoldChangeRef.current?.(learnerHeld);
  }, [learnerHeld]);
  // Only a press made while this board is mounted: a board mounted after earlier presses (a lesson switch) starts from
  // the request as it is.
  const handledFollowRequestRef = useRef(followLessonRequest);
  useEffect(() => {
    if (followLessonRequest === handledFollowRequestRef.current) return;
    handledFollowRequestRef.current = followLessonRequest;
    // While preparing a question, release the hold without framing the previous lesson.
    followLesson(worksheet?.preparingLesson ? "seek" : "control");
  }, [followLessonRequest, followLesson, worksheet?.preparingLesson]);
  // Where the worksheet is shown: the page the learner is at, exactly as large as the screen. One without pages shows the
  // question in hand, before it is handed in at one scale for all of it. Opened with no lesson beside it, it is where the
  // board starts; a saved lesson takes precedence unless the learner explicitly requested the sheet. A worksheet kept on this device is framed only once
  // it is known whether it was handed in, for then an older one's questions are elsewhere, or once that could not be found
  // out; by then the learner may have moved the board, and keeps it where it is.
  const worksheetView = useCallback((): Pick<WhiteboardCameraRequest, "rect" | "exact"> | null => {
    const controller = worksheetControllerRef.current, viewport = viewportRef.current;
    const submitted = controller?.phase === "submitted", sheet = controller?.worksheet && shownSheet(controller.worksheet, submitted);
    if (!sheet || !viewport) return null;
    if (isPaged(sheet)) return { rect: sheet.pages[Math.min(worksheetPageRef.current, sheet.pages.length - 1)]!.bbox, exact: {} };
    const item = sheet.items.find((candidate) => candidate.item_id === controller?.activeItemId) ?? sheet.items[0];
    if (!item) return null;
    if (submitted) return { rect: itemView(sheet, item, true, isAndroidRuntime() ? 0 : CLEAR_OF_TOOLS) };
    const { screen, free } = stripScreen(viewport), { rect, scale } = stripView(sheet, item, screen, free, largestStripScale());
    return { rect, exact: { scale } };
  }, []);
  const toWorksheetPage = useCallback((page: number) => { worksheetPageRef.current = page; setWorksheetPage(page); }, []);
  const toPageOfItem = useCallback((itemId: string | undefined) => {
    const sheet = worksheetControllerRef.current?.worksheet;
    if (isPaged(sheet)) toWorksheetPage(pageOfItem(sheet, itemId));
  }, [toWorksheetPage]);
  const worksheetMovesRef = useRef(0);
  /** Moves to the worksheet's page, or to a place on it. Lessons are kept away only if they already were. */
  const moveOnWorksheet = useCallback((view: Pick<WhiteboardCameraRequest, "rect" | "exact"> | null) => {
    const camera = cameraControllerRef.current;
    worksheetMovesRef.current += 1;
    if (view && camera) camera.returnToWorksheet({ key: `worksheet-move:${worksheetMovesRef.current}`, ...view }, camera.isOnWorksheet());
  }, []);
  const turnWorksheetPage = useCallback((page: number) => { toWorksheetPage(page); moveOnWorksheet(worksheetView()); }, [moveOnWorksheet, toWorksheetPage, worksheetView]);
  const isAtWorksheetPage = useCallback((page: number, snapshot: CameraSnapshot) => {
    const view = mountedRef.current?.view, viewport = viewportRef.current, sheet = worksheetSheetRef.current;
    if (!view || !viewport || !isPaged(sheet)) return true;
    return view.isLearnerHeld() || isCentred(sheet.pages[Math.min(page, sheet.pages.length - 1)]!, snapshot.camera, snapshot.viewport);
  }, []);
  // Also from a lesson, with the board moved to the worksheet by hand: from here on the learner is at the worksheet.
  const returnToWorksheet = worksheet?.onReturn;
  const showWorksheetItem = useCallback((itemId: string) => {
    worksheetControllerRef.current?.activate(itemId);
    toPageOfItem(itemId);
    returnToWorksheet?.();
  }, [returnToWorksheet, toPageOfItem]);
  // On a worksheet without pages: on from this question, past every one the learner sees already.
  const showNextWorksheetItem = useCallback((itemId: string) => {
    const sheet = worksheetSheetRef.current, view = mountedRef.current?.view, viewport = viewportRef.current;
    const item = sheet?.items.find((candidate) => candidate.item_id === itemId);
    if (!sheet || !item || !view || !viewport) return;
    const { screen, free } = stripScreen(viewport);
    const next = nextStripView(sheet, item, view.getCameraState(), view.isLearnerHeld(), screen, free, largestStripScale());
    worksheetControllerRef.current?.activate(next.item.item_id);
    moveOnWorksheet({ rect: next.rect, exact: { scale: next.scale } });
  }, [moveOnWorksheet]);
  // A lesson about a question is asked for on its page, and that is where the learner comes back to.
  const explainWorksheetItem = useCallback((itemId: string, go: (itemId: string) => void) => { toPageOfItem(itemId); go(itemId); }, [toPageOfItem]);
  const framedWorksheetRef = useRef<string | null>(null);
  const worksheetShown = Boolean(worksheet?.shown);
  const worksheetFocused = Boolean(worksheet?.focus.active);
  const worksheetSettled = Boolean(worksheet && (["answering", "submitted"].includes(worksheet.controller.phase) || worksheet.controller.problem));
  useEffect(() => {
    if (!worksheetShown || !worksheetLayer || !worksheetSheet || !worksheetSettled || framedWorksheetRef.current === worksheetSheet.worksheet_id) return;
    framedWorksheetRef.current = worksheetSheet.worksheet_id;
    toPageOfItem(worksheetControllerRef.current?.activeItemId);
    const view = worksheetView();
    if (view && (worksheetFocused || (questionsRef.current.length === 0 && !mountedRef.current?.view.isLearnerHeld()))) {
      cameraControllerRef.current?.returnToWorksheet({ key: `worksheet-open:${worksheetSheet.worksheet_id}`, ...view }, worksheetFocused);
    }
  }, [worksheetShown, worksheetLayer, worksheetSheet, worksheetSettled, worksheetFocused, worksheetView, toPageOfItem]);
  // The learner's own moves of the board turn the pages as well.
  useEffect(() => {
    const view = mountedRef.current?.view, viewport = viewportRef.current;
    if (!worksheetLayer || !view || !viewport || !isPaged(worksheetSheet)) return;
    return view.subscribeCamera((camera, snapshot) => {
      if (!view.isLearnerHeld()) return;
      const page = pageInView(worksheetSheet, seenThrough(camera, { x: 0, y: 0, width: snapshot.viewport.width, height: snapshot.viewport.height }));
      if (page !== null && page !== worksheetPageRef.current) toWorksheetPage(page);
    });
  }, [worksheetLayer, worksheetSheet, toWorksheetPage]);
  // A page is as large as the screen, so it is shown anew when that changes. An on-screen keyboard can take half of it:
  // the question being put right is then shown by itself, not a page too small to read.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!worksheetShown || !viewport || !isPaged(worksheetSheet) || typeof ResizeObserver === "undefined") return;
    let size = { width: viewport.clientWidth, height: viewport.clientHeight }, tallest = size.height;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = viewport;
      if (!width || !height || width === size.width && height === size.height) return;
      tallest = width === size.width ? Math.max(tallest, height) : height;
      size = { width, height };
      if (framedWorksheetRef.current !== worksheetSheet.worksheet_id || mountedRef.current?.view.isLearnerHeld()) return;
      const editing = height < tallest * .8 ? viewport.ownerDocument.activeElement?.closest<HTMLElement>("[data-worksheet-editing]")?.dataset.worksheetEditing : undefined;
      const item = worksheetSheet.items.find((candidate) => candidate.item_id === editing);
      moveOnWorksheet(item ? { rect: item.item_bbox, exact: {} } : worksheetView());
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [worksheetShown, worksheetSheet, moveOnWorksheet, worksheetView]);
  const worksheetFocusSequence = worksheet?.focus.sequence ?? 0;
  const handledWorksheetFocusRef = useRef(worksheetFocusSequence);
  useEffect(() => {
    if (worksheetFocusSequence === handledWorksheetFocusRef.current) return;
    handledWorksheetFocusRef.current = worksheetFocusSequence;
    if (!worksheetShown || !worksheetFocused) return;
    const view = worksheetView();
    if (view) cameraControllerRef.current?.returnToWorksheet({ key: `worksheet:${worksheetFocusSequence}`, ...view });
  }, [worksheetFocusSequence, worksheetFocused, worksheetShown, worksheetView]);
  useEffect(() => {
    // Left by any other way than "back to the lesson" (a lesson played, a new question): lessons move the camera again.
    if (!worksheetShown && cameraControllerRef.current?.leaveWorksheet()) mountedRef.current?.view.releaseHostCamera();
  }, [worksheetShown]);
  // A card's count slider is live only while its task is open, and its track stops where a trade lands (0023 amendment 4).
  const variableControls = runtime ? variableControlModels(runtime.board, { live: (alias) => runtime.studentVariableLive(alias) }) : [];
  const studentTasks = runtime?.studentTasks ?? [];
  // A newly met practice goal (checked by the program) shows the classroom
  // teacher's approval; restoring an already finished board does not.
  const succeededTaskCount = studentTasks.filter((task) => task.status === "succeeded").length;
  const succeededTaskCountRef = useRef(succeededTaskCount);
  useEffect(() => {
    if (succeededTaskCount > succeededTaskCountRef.current) announceTeacherApproval();
    succeededTaskCountRef.current = succeededTaskCount;
  }, [succeededTaskCount]);
  // The Runtime opens practice only when the whole board has finished, so a
  // later lesson closes the practice of every earlier course. Once a course
  // has played to its end, keep its practice and thinking cards in the
  // layout (practice locked until the window reopens); removing them would
  // pull that course's lower cards up while the next lesson plays.
  const runtimeCursor = runtime?.cursor ?? 0;
  const topicPlaybackEnded = (topic: { steps: { end_cursor: number }[] }) => {
    const end = topic.steps.at(-1)?.end_cursor;
    return typeof end === "number" && runtimeCursor >= end;
  };
  const degradedVisuals = runtime ? degradedVisualStatuses(runtime.board) : [];
  // Tools that accept unknown content are usable immediately. Recognition
  // only adds actions that require a confident content type, such as plotting.
  const quickSelectionTools = availableSelectionTools(
    selectionClassificationStatus === "ready"
      && selectionClassification
      && selectionClassification.confidence !== "low"
      && selectionClassification.kind !== "unknown"
      ? selectionClassification.kind
      : "unknown",
  );
  const loadingStateId = loadingState?.id;
  const courseQuestions = questions.filter(isCourseWhiteboardQuestion);
  const pendingCourseQuestion = [...courseQuestions].reverse().find(
    (question) => question.status === "pending",
  );
  // Beside a worksheet a question's cards wait for the place reserved for them: the middle of the view may be the worksheet.
  const placed = (question?: WhiteboardQuestionRecord) => !worksheetSheet || Boolean(question?.position);
  const courseRegionByQuestion = useMemo(() => new Map(
    courseRegions.map((region) => [region.questionId, region]),
  ), [courseRegions]);
  const runtimeRegionIdForTopic = useCallback((topicId: string) => {
    const nodeRegionIds = new Set(Object.values(runtime?.board?.nodes ?? {})
      .flatMap((node) => node.region_id ? [node.region_id] : []));
    if (nodeRegionIds.has(topicId)) return topicId;
    const topic = runtime?.outline.find((cand) => cand.id === topicId);
    if (!topic?.questionId || nodeRegionIds.size === 0) return "__legacy__";
    return topicId;
  }, [runtime?.board?.nodes, runtime?.outline]);
  const runtimeRegionIdForTopicRef = useRef(runtimeRegionIdForTopic);
  useLayoutEffect(() => { runtimeRegionIdForTopicRef.current = runtimeRegionIdForTopic; }, [runtimeRegionIdForTopic]);
  const enhancementLayerRef = useRef(enhancementLayer);
  useLayoutEffect(() => { enhancementLayerRef.current = enhancementLayer; }, [enhancementLayer]);
  useLayoutEffect(() => {
    activeCourseRectRef.current = () => {
      const active = runtimeRef.current;
      const view = mountedRef.current?.view;
      const viewport = viewportRef.current;
      const topic = active?.outline.find((candidate) =>
        candidate.steps.some((step) => step.id === active.currentStepId));
      if (!active || !view || !viewport || !topic) return undefined;
      const courseId = topic.questionId ?? topic.id;
      const regionId = runtimeRegionIdForTopicRef.current(topic.id);
      const rects: WhiteboardRect[] = [];
      for (const element of viewport.querySelectorAll<HTMLElement>(".board-node[data-id]")) {
        const node = element.dataset.id ? active.board?.nodes[element.dataset.id] : undefined;
        if (node?.region_id !== regionId) continue;
        const bounds = renderedWorldRect(element);
        if (bounds) rects.push(bounds);
      }
      for (const element of enhancementLayerRef.current?.querySelectorAll<HTMLElement>(
        "[data-question-id], [data-loading-id], [data-course-controls-id], [data-course-tasks-id], [data-course-reflection-id]",
      ) ?? []) {
        const belongs = (topic.questionId !== undefined
          && (element.dataset.questionId === topic.questionId || element.dataset.loadingId === topic.questionId))
          || element.dataset.courseControlsId === courseId
          || element.dataset.courseTasksId === courseId
          || element.dataset.courseReflectionId === courseId;
        if (!belongs) continue;
        const bounds = renderedWorldRect(element);
        if (bounds) rects.push(bounds);
      }
      if (rects.length === 0) {
        const regionBounds = view.getRegionBoundsMap()[regionId];
        if (regionBounds) rects.push(regionBounds);
      }
      return unionWhiteboardRects(rects) ?? undefined;
    };
  }, []);
  const presentationTopics = (() => {
    const topics = runtime?.outline ?? [];
    if (!runtime || topics.length === 0) return [];
    const explicitVariableAliases = new Set(
      topics.flatMap((topic) => topic.variableAliases ?? []),
    );
    const explicitTaskAliases = new Set(
      topics.flatMap((topic) => topic.taskAliases ?? []),
    );
    const unassignedVariableAliases = variableControls
      .map((control) => control.alias)
      .filter((alias) => !explicitVariableAliases.has(alias));
    const unassignedTaskAliases = studentTasks
      .map((task) => task.task_id)
      .filter((alias) => !explicitTaskAliases.has(alias));
    return topics.map((topic, index) => ({
      ...topic,
      // Sessions created before per-course ownership was persisted have one
      // ungrouped topic. Keep their controls and tasks visible without using
      // a display label to guess ownership. New sessions always carry the
      // explicit aliases assembled from their canonical lesson artifact.
      variableAliases: topic.variableAliases
        ?? (topics.length === 1 || index === topics.length - 1
          ? unassignedVariableAliases
          : []),
      taskAliases: topic.taskAliases
        ?? (topics.length === 1 || index === topics.length - 1
          ? unassignedTaskAliases
          : []),
    }));
  })();
  // Each lesson's practice is its own queue (OLL decision 0038): once the board's playback has finished, every lesson's
  // first unfinished task is open, whatever the other lessons' practice. So a locked task is either waiting for
  // playback to finish (nothing is open) or queued behind its own lesson's open task.
  const activeStudentTasks = studentTasks.filter((task) =>
    task.available && task.status !== "succeeded");
  const lockedTaskMessage = activeStudentTasks.length
    ? tr("先完成前面的练习，这一题就会开放。")
    : tr("白板上的课程全部播放完后，就可以继续操作。");
  const presentationTopicsRef = useRef(presentationTopics);
  useLayoutEffect(() => { presentationTopicsRef.current = presentationTopics; }, [presentationTopics]);

  // Typed-answer tasks sit by their own board card, not with a visual's controls.
  const studentTaskDefinitions = runtime?.studentTaskDefinitions;
  // The open practice targets on component cards (OLL decision 0032 amendment 3), one per lesson at most (decision
  // 0038): each card's controls bring its own target into sight and mark it.
  const activeComponentTargets = activeStudentTasks.flatMap((task) => {
    const definition = studentTaskDefinitions?.find((candidate) => candidate.as === task.task_id);
    return definition?.completion.kind === "component_target"
      ? [{ taskId: definition.as, nodeId: definition.completion.node, parameter: definition.completion.parameter, fresh: task.status === "not_started" }]
      : [];
  });
  // Typed answers, rows, and values a component card holds back (OLL decision 0044): each in a box beside its card.
  const answerDefinitions = useMemo(() => new Map((studentTaskDefinitions ?? [])
    .flatMap((definition) => isAnswerTask(definition) ? [[definition.as, definition] as const] : [])), [studentTaskDefinitions]);
  // The component cards whose controls a practice task is done with.
  const practiceCards = useMemo(() => new Set((studentTaskDefinitions ?? []).flatMap(({ completion }) =>
    completion.kind === "component_target" ? [completion.node] : [])), [studentTaskDefinitions]);
  const lockedComponentCards = runtime?.lockedComponentCards;
  const collapsedControls = useCollapsedControls({
    enabled: collapsedControlsEnabled(), sessionId: savedInkSessionId, mergeSourceId: inkMergeSourceSessionId,
    hasInk: inkAvailable && !worksheetInkActive && inkState.component_count > 0,
  });
  const interactionPlans = presentationTopics.flatMap((topic) => {
    const topicEnded = topicPlaybackEnded(topic);
    // Practice on a component card is done with its controls: they are docked from its opening, and stay when it is met.
    const practisedCards = new Set(studentTasks.flatMap((task) => {
      const completion = studentTaskDefinitions?.find((definition) => definition.as === task.task_id)?.completion;
      return completion?.kind === "component_target" && (task.available || (topicEnded && task.status === "succeeded")) ? [completion.node] : [];
    }));
    // Each component card's controls dock under that card (OLL decision 0032), apart from variable sliders.
    const componentPlans = componentControlPlans(
      runtime?.board ?? null,
      topic,
      runtimeRegionIdForTopic(topic.id),
      (nodeId) => lockedComponentCards?.includes(nodeId) ?? false,
      (nodeId) => !collapsedControls || practisedCards.has(nodeId),
    ).map((plan) => {
      const id = `component:${plan.nodeId}`;
      const cached = interactionMeasuredSizes[id];
      const measured = cached?.signature === plan.signature ? cached : undefined;
      return {
        id,
        topic,
        anchorNodeId: plan.nodeId,
        controlOwnerNodeId: plan.nodeId,
        anchorNodeIds: [plan.nodeId],
        controls: [] as typeof variableControls,
        componentControls: plan.models,
        controlsShown: plan.shown,
        tasks: [] as typeof studentTasks,
        signature: plan.signature,
        controlsHeight: measured?.controlsHeight ?? plan.height,
        width: measured?.width ?? 360,
        height: measured?.height ?? plan.height,
        focusHeight: measured?.focusHeight ?? plan.height,
      };
    });
    const topicControls = variableControls.filter((control) =>
      topic.variableAliases?.includes(control.alias));
    const reservedTopicTasks = studentTasks.filter((task) =>
      topic.taskAliases?.includes(task.task_id) && !answerDefinitions.has(task.task_id));
    const topicTasks = reservedTopicTasks.filter((task) => task.available || topicEnded);
    const clusters = buildInteractionClusters(
      runtime?.board ?? null,
      {
        ...topic,
        id: runtimeRegionIdForTopic(topic.id),
      },
      topicControls.map((control) => control.alias),
      reservedTopicTasks.map((task) => task.task_id),
    );
    return clusters.map((cluster) => {
      const controls = topicControls.filter((control) =>
        cluster.variableAliases.includes(control.alias));
      // A card's slider with one stop stays mounted but hidden (OLL #101), so dragging another slider never
      // rebuilds the list; only the shown ones take room.
      const shownControls = controls.filter((control) => control.hidden !== true);
      const tasks = topicTasks.filter((task) =>
        cluster.taskIds.includes(task.task_id));
      const controlsWidth = shownControls.length > 0 ? 360 : 0;
      const tasksWidth = tasks.length > 0 ? 330 : 0;
      // Compact panel: 5px padding and 1px border on each side, 24px rows, 4px gaps.
      const controlsHeight = shownControls.length > 0
        ? 12 + shownControls.length * 24 + Math.max(0, shownControls.length - 1) * 4
        : 0;
      // Ownership is stable before a task opens; collision space is not.
      // Invalidate measurements when visible content changes (including replay).
      const signature = JSON.stringify([
        shownControls.map((control) => control.alias), tasks.map((task) => task.task_id),
      ]);
      const tasksHeight = tasks.length > 0 ? 60 + tasks.length * 220 : 0;
      const estimatedWidth = Math.max(controlsWidth, tasksWidth);
      const estimatedHeight = controlsHeight + tasksHeight
        + (controlsHeight > 0 && tasksHeight > 0 ? 28 : 0);
      const cached = interactionMeasuredSizes[cluster.id];
      const measured = cached?.signature === signature ? cached : undefined;
      return {
        id: cluster.id,
        topic,
        componentControls: [] as ComponentControlModel[],
        anchorNodeId: cluster.anchorNodeId,
        // Dependencies may grow across chapters. The controls belong to the
        // first bound visual; practice belongs to the final target visual.
        controlOwnerNodeId: cluster.nodeIds[0] ?? cluster.anchorNodeId,
        anchorNodeIds: cluster.nodeIds,
        controls,
        // Whether any control is shown: hidden ones (OLL #101) take no room in the layout.
        controlsShown: shownControls.length > 0,
        tasks,
        signature,
        controlsHeight: measured?.controlsHeight ?? controlsHeight,
        width: measured?.width ?? estimatedWidth,
        height: measured?.height ?? estimatedHeight,
        focusHeight: measured?.focusHeight ?? estimatedHeight,
      };
    }).concat(componentPlans);
  });

  const regionLayoutMode = runtime?.deliverySettled && (runtime.completed || runtime.waiting)
    ? "overview" as const : "progressive" as const;
  // Thinking questions open after the lesson as their own card under the
  // board card that poses them; the answer stays collapsed until opened.
  const [reflectionHeights, setReflectionHeights] = useState<Record<string, number>>({});
  const [openReflections, setOpenReflections] = useState<Record<string, boolean>>(() => temporaryInk ? {} : readOpenReflections());
  const reflectionCards = useMemo(() => visibleReflections(runtime?.reflections ?? [], runtime?.outline ?? [], runtimeCursor, Boolean(runtime?.deliverySettled))
    .map((reflection) => {
      const key = `${reflection.topic.id}:${reflection.id}`;
      return { ...reflection, key, attachmentId: `reflection:${key}` };
    }), [runtime?.reflections, runtime?.outline, runtimeCursor, runtime?.deliverySettled]);
  // Typed-answer practice opens under its own board card, like a thinking question.
  const runtimeStudentTasks = runtime?.studentTasks;
  const answerCards = useMemo(() => visibleAnswerTasks(runtimeStudentTasks ?? [], answerDefinitions, runtime?.outline ?? [], runtimeCursor, Boolean(runtime?.deliverySettled))
    .map((card) => {
      const key = `${card.topic.id}:${card.task_id}`;
      return { ...card, key, attachmentId: `answer:${key}` };
    }), [runtimeStudentTasks, answerDefinitions, runtime?.outline, runtimeCursor, runtime?.deliverySettled]);
  const toggleReflection = useCallback((key: string) => {
    setOpenReflections((current) => {
      const next = { ...current, [key]: !current[key] };
      if (!temporaryInk) writeOpenReflections(next);
      return next;
    });
  }, [temporaryInk]);

  // Where each lesson's result moves the cards docked under its last card (result-dock.ts), as a stable value: it
  // changes only when a result card arrives, not on every board update.
  const resultDockKey = JSON.stringify((runtime?.outline ?? []).flatMap((topic) => (topic.closeFocus ?? []).flatMap((id) => {
    const anchor = (runtime?.board?.nodes[id]?.placement as { anchor?: unknown } | undefined)?.anchor;
    return typeof anchor === "string" && dockAnchor(runtime?.board, topic.closeFocus, anchor) === id ? [[anchor, id]] : [];
  })));
  const resultDocks = useMemo(() => Object.fromEntries(JSON.parse(resultDockKey) as Array<[string, string]>) as Record<string, string>, [resultDockKey]);
  // Whole-Step planning (OLL decision 0050): off unless the build turns it on, or handwriting was made on a planned board.
  const lessonOnBoard = Boolean(runtime?.board);
  const planningScreen = usePlanningScreen(teachingViewport, lessonOnBoard && (lessonMeasured || !collapsedControlsEnabled()));
  const inkLayout = useInkLayout({
    enabled: stepPlanningEnabled(), sessionId: savedInkSessionId, mergeSourceId: inkMergeSourceSessionId,
    hasInk: inkAvailable && !worksheetInkActive && inkState.component_count > 0, screen: planningScreen,
  });
  const teachingSteps = inkLayout.planned ? runtime?.readTeachingSteps() : undefined;
  const planningTopicsKey = Array.isArray(teachingSteps) ? JSON.stringify(presentationTopics.map(({ id, nodeIds, variableAliases }) => ({ id, nodeIds, variableAliases }))) : "";
  const plannedControls = useMemo(() => {
    if (!Array.isArray(teachingSteps)) return {};
    try {
      // Put away, controls take no room, but for the cards the lesson's own practice will be done on: theirs dock under
      // the card when it opens, and nothing moves.
      return plannedControlHeights(teachingSteps, JSON.parse(planningTopicsKey) as InteractionClusterTopic[], runtimeRegionIdForTopic,
        (nodeId) => !collapsedControls || practiceCards.has(nodeId));
    } catch {
      return null;
    }
  }, [teachingSteps, planningTopicsKey, runtimeRegionIdForTopic, collapsedControls, practiceCards]);
  const planningScale = teachingViewport && (collapsedControls && !teachingViewport.compact
    ? Math.min(teachingViewport.readingScale, Math.max(teachingViewport.planningScale, CLEAN_BOARD_PLANNING_SCALE)) : teachingViewport.planningScale);
  // A narrow screen has no room for a second picture: there every Beat keeps to its own.
  const plannedSteps = useMemo(() => Array.isArray(teachingSteps) && collapsedControls && teachingViewport?.compact === false
    ? withComparisons(teachingSteps) : teachingSteps, [teachingSteps, collapsedControls, teachingViewport?.compact]);
  const planningFor = useCallback((topicId: string): Pick<RegionLayoutConstraint, "planning"> => inkLayout.planned && inkLayout.screen && planningScale ? {
    planning: { minimumScale: planningScale, screen: inkLayout.screen, controls: plannedControls?.[runtimeRegionIdForTopic(topicId)] ?? {} },
  } : {}, [inkLayout, planningScale, plannedControls, runtimeRegionIdForTopic]);
  const regionLayoutConstraints = useMemo(() => Object.fromEntries(
    (runtime?.outline ?? []).flatMap((topic) => {
      const region = topic.questionId
        ? courseRegionByQuestion.get(topic.questionId)
        : undefined;
      // Practice, thinking and answer cards docked on the card the lesson's result is written under go below the result.
      const dockedUnder = (anchor: string) => resultDocks[anchor] ?? anchor;
      const attachments: NonNullable<RegionLayoutConstraint["attachments"]> = interactionPlans
        .filter(plan => plan.topic.id === topic.id && Boolean(plan.anchorNodeId) && plan.height > 0)
        .flatMap((plan): NonNullable<RegionLayoutConstraint["attachments"]> => [
          ...(plan.controlsShown ? [{
            id: plan.id, kind: "control" as const, anchorNodeId: plan.anchorNodeId,
            ownerNodeId: plan.controlOwnerNodeId,
            anchorNodeIds: plan.anchorNodeIds, width: plan.width,
            height: plan.controlsHeight, focusHeight: plan.controlsHeight, gap: 24,
          }] : []),
          ...(plan.tasks.length ? [{
            // Practice always renders 330 wide; docked controls may be wider.
            id: `${plan.id}:tasks`, kind: "task" as const, anchorNodeId: dockedUnder(plan.anchorNodeId),
            ownerNodeId: dockedUnder(plan.anchorNodeId),
            anchorNodeIds: plan.anchorNodeIds, width: 330,
            height: Math.max(1, plan.height - (plan.controlsShown ? plan.controlsHeight + 28 : 0)), gap: 28,
          }] : []),
        ])
        .concat(reflectionCards
          .filter((card) => card.topic.id === topic.id)
          .map((card) => ({
            id: card.attachmentId, kind: "reflection" as const, anchorNodeId: dockedUnder(card.anchor),
            width: 330, height: reflectionHeights[card.attachmentId] ?? REFLECTION_CARD_ESTIMATED_HEIGHT,
          })))
        .concat(answerCards
          .filter((card) => card.topic.id === topic.id)
          .map((card) => ({
            id: card.attachmentId, kind: "reflection" as const, anchorNodeId: dockedUnder(card.definition.anchor),
            width: 330, height: reflectionHeights[card.attachmentId] ?? ANSWER_CARD_ESTIMATED_HEIGHT,
          })));
      // Course composition depends on course content, never learner ink.
      if (!region) {
        // A live topic can render before its question region arrives. Do not
        // temporarily relocate it to the imported-course origin.
        if (topic.questionId) return [];
        return [[runtimeRegionIdForTopic(topic.id), {
          x: portableCourseRegion?.x ?? 20,
          y: portableCourseRegion?.y ?? 20,
          flow: "teaching",
          nodeSections: topic.nodeSections,
          plannedSteps: topic.plannedSteps,
          ...planningFor(topic.id),
          ...(teachingViewport ? { composition: {...teachingViewport, mode: regionLayoutMode} } : {}),
          reservedWidth: Math.min(teachingWidth, Math.max(
            MINIMUM_COURSE_READING_WIDTH,
            portableCourseRegion?.reservedWidth ?? 0,
          )),
          ...(attachments.length > 0 ? { attachments } : {}),
        } satisfies RegionLayoutConstraint]];
      }
      const obstacles = questions.flatMap((question) => {
        const rects: WhiteboardRect[] = [];
        if (question.position) {
          rects.push({
            x: question.position.x,
            y: question.position.y,
            width: WHITEBOARD_QUESTION_CARD_WIDTH,
            height: QUESTION_CARD_COLLISION_HEIGHT,
          });
        }
        return rects;
      });
      if (worksheetSheet) obstacles.push(worksheetSheet.frame);
      return [[runtimeRegionIdForTopic(topic.id), {
        x: region.origin.x + COURSE_RUNTIME_OFFSET_X,
        y: region.origin.y,
        flow: "teaching",
        nodeSections: topic.nodeSections,
        plannedSteps: topic.plannedSteps,
        ...planningFor(topic.id),
        ...(teachingViewport ? { composition: {...teachingViewport, mode: regionLayoutMode} } : {}),
        reservedWidth: Math.min(teachingWidth, Math.max(
          MINIMUM_COURSE_READING_WIDTH,
          region.reservedWidth - COURSE_RUNTIME_OFFSET_X,
        )),
        ...(obstacles.length > 0 ? { obstacles } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      } satisfies RegionLayoutConstraint]];
    }),
  ), [
    courseRegionByQuestion,
    interactionPlans,
    resultDocks,
    teachingWidth,
    teachingViewport,
    regionLayoutMode,
    portableCourseRegion,
    planningFor,
    questions,
    worksheetSheet,
    runtime?.outline,
    runtimeRegionIdForTopic,
    reflectionCards,
    answerCards,
    reflectionHeights,
  ]);

  // Measure rendered thinking-question and typed-answer cards (their height
  // changes with feedback and hints) so the layout reserves their real height
  // under the anchor card.
  useEffect(() => {
    if (!enhancementLayer || (reflectionCards.length === 0 && answerCards.length === 0)
      || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const measured: Record<string, number> = {};
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        const id = element.dataset.reflectionAttachmentId;
        if (id && element.offsetHeight > 0) measured[id] = element.offsetHeight;
      }
      setReflectionHeights((current) => Object.entries(measured)
        .some(([id, height]) => Math.abs((current[id] ?? 0) - height) > 1) ? { ...current, ...measured } : current);
    });
    const frame = window.requestAnimationFrame(() => {
      for (const element of enhancementLayer.querySelectorAll<HTMLElement>("[data-reflection-attachment-id]")) {
        observer.observe(element);
      }
    });
    return () => { window.cancelAnimationFrame(frame); observer.disconnect(); };
  }, [enhancementLayer, reflectionCards, answerCards, runtimeAttachmentBounds]);

  const activeTopicId = runtime?.outline.find((topic) =>
    topic.steps.some((step) => step.id === runtime.currentStepId))?.id;
  // A few rects per lesson: cheap enough to work out on every render.
  const zoneTopics = runtime?.outline ?? [];
  // The lesson each card belongs to, for the zones and the spotlight.
  const zoneOwnerOf = useMemo(() => lessonOwnerOf({
    nodes: runtime?.board?.nodes ?? {},
    lessons: (runtime?.outline ?? []).map((topic) => ({
      id: topic.id,
      regionId: runtimeRegionIdForTopic(topic.id),
      ...(topic.nodeIds ? { nodeIds: topic.nodeIds } : {}),
    })),
  }), [runtime?.board?.nodes, runtime?.outline, runtimeRegionIdForTopic]);
  const zoneCards = zoneItemsByLesson(runtimeZoneItems, zoneOwnerOf);
  // What the stage spotlights now (stage-spotlight.ts), set on the board when playback moves and whenever only the
  // delivery state changes (a lesson that settles at its end).
  const spotlightTargets = runtime?.spotlightTargets;
  const spotlightComposition = runtime?.compositionTargets;
  const spotlightBoard = runtime?.board;
  const hasWidget = useMemo(() => Object.values(spotlightBoard?.nodes ?? {})
    .some(node => node.kind === "sandbox_widget"), [spotlightBoard?.nodes]);
  const spotlightCursor = runtime?.cursor ?? 0;
  const spotlightOutline = runtime?.outline;
  const spotlightStepId = runtime?.currentStepId;
  const spotlightDeliverySettled = runtime?.deliverySettled ?? false;
  const spotlightWaiting = runtime?.waiting ?? false;
  const spotlightCompleted = runtime?.completed ?? false;
  const spotlightSpeechActionsPlayed = runtime?.beatSpeechActionsPlayed ?? false;
  const stageSpotlightIds = useMemo(() => {
    if (!spotlightTargets || !spotlightComposition || !spotlightOutline) return [];
    const teachingTopicId = spotlightOutline.find((topic) =>
      topic.steps.some((step) => step.id === spotlightStepId))?.id;
    return stageSpotlight({
      spotlight: spotlightTargets,
      composition: spotlightComposition,
      board: spotlightBoard,
      cursor: spotlightCursor,
      outline: spotlightOutline,
      ...(teachingTopicId ? { teachingTopicId } : {}),
      deliverySettled: spotlightDeliverySettled,
      waiting: spotlightWaiting,
      completed: spotlightCompleted,
      speechActionsPlayed: spotlightSpeechActionsPlayed,
      ownerOf: zoneOwnerOf,
    });
  }, [
    spotlightTargets, spotlightComposition, spotlightBoard, spotlightCursor, spotlightOutline, spotlightStepId,
    spotlightDeliverySettled, spotlightWaiting, spotlightCompleted, spotlightSpeechActionsPlayed, zoneOwnerOf,
  ]);
  // B1 (owner 2026-12-17): each lesson's takeaway, the cards its close names, once the lesson has reached its end (its
  // last Step committed and really its last, as stage-spotlight.ts reads a finished lesson). The board marks its math,
  // text and note cards on the stage (OLL setTakeaways).
  const stageTakeawayIds = useMemo(() => {
    if (!spotlightOutline) return [];
    return spotlightOutline.flatMap((topic, index) => {
      const end = topic.steps.at(-1)?.end_cursor;
      const lastStepArrived = spotlightDeliverySettled || index < spotlightOutline.length - 1;
      return typeof end === "number" && spotlightCursor >= end && lastStepArrived ? topic.closeFocus ?? [] : [];
    });
  }, [spotlightOutline, spotlightCursor, spotlightDeliverySettled]);
  const lastProjection = useRef<{
    view: MountedInfiniteBoard["view"];
    inputs: string;
    spotlight: string;
    takeaways: string;
  } | null>(null);
  // Each lesson's attachments (docked controls, tasks, thinking and answer cards) with the cards they are docked on.
  const zoneAttachments = [
    ...interactionPlans.flatMap((plan) => {
      const anchors = plan.anchorNodeIds?.length ? plan.anchorNodeIds : [plan.anchorNodeId];
      return [
        ...(plan.controlsShown ? [{ topicId: plan.topic.id, id: plan.id, anchors }] : []),
        ...(plan.tasks.length ? [{ topicId: plan.topic.id, id: `${plan.id}:tasks`, anchors }] : []),
      ];
    }),
    ...reflectionCards.map((card) => ({ topicId: card.topic.id, id: card.attachmentId, anchors: [card.anchor] })),
    ...answerCards.map((card) => ({ topicId: card.topic.id, id: card.attachmentId, anchors: [card.definition.anchor] })),
  ];
  const zones: LessonZone[] = presentation !== "stage" ? [] : lessonZones({
    lessons: zoneTopics.map((topic) => {
      const cards = zoneCards[topic.id] ?? {};
      const attachments = zoneAttachments.filter((attachment) => attachment.topicId === topic.id).flatMap((attachment) => {
        const rect = runtimeAttachmentBounds[attachment.id];
        if (!rect) return [];
        const anchor = unionRect(attachment.anchors.flatMap((id) => id && cards[id] ? [cards[id]!] : []));
        return [{ rect, ...(anchor ? { anchor } : {}) }];
      });
      const question = topic.questionId ? questionCardRects[topic.questionId] : undefined;
      // A connection's route stays in the cards' box unless the box splits; then it may be dropped (lesson-zones.ts).
      const items = Object.entries(cards);
      const routes = items.flatMap(([id, rect]) => id.endsWith(":route") ? [rect] : []);
      return {
        id: topic.id,
        cards: items.flatMap(([id, rect]) => id.endsWith(":route") ? [] : [rect]),
        attachments,
        ...(question ? { question } : {}),
        ...(routes.length ? { routes } : {}),
      };
    }),
    ...(activeTopicId ? { activeTopicId } : {}),
  });

  const coursePresentations = interactionPlans.flatMap((plan) => {
    const { topic } = plan;
    const region = topic.questionId
      ? courseRegionByQuestion.get(topic.questionId)
      : undefined;
    const boardBounds = runtimeRegionBounds[runtimeRegionIdForTopic(topic.id)]
      ?? (presentationTopics.length === 1
        ? runtimeRegionBounds.__legacy__
        : undefined);
    if (
      !region
      && !boardBounds
      && (courseRegions.length > 0 || presentationTopics.length > 1)
    ) return [];
    const { controls, tasks, componentControls } = plan;
    const base = boardBounds ?? {
      x: (region?.origin.x ?? 100) + COURSE_RUNTIME_OFFSET_X,
      y: region?.origin.y ?? 90,
      width: 760,
      height: 300,
    };
    const attachmentBounds = runtimeAttachmentBounds[plan.id];
    const taskBounds = runtimeAttachmentBounds[`${plan.id}:tasks`];
    const visualBounds = runtimeVisualRegionBounds[
      runtimeRegionIdForTopic(topic.id)
    ] ?? (presentationTopics.length === 1
      ? runtimeVisualRegionBounds.__legacy__
      : undefined);
    const fallback = visualBounds
      ? {
          x: visualBounds.x,
          y: visualBounds.y + visualBounds.height + 42,
        }
      : {
          x: base.x,
          y: base.y + base.height + 42,
        };
    const interactionPosition = attachmentBounds ?? {
      ...fallback,
      width: plan.width,
      height: plan.height,
    };
    return [{
      id: plan.id,
      signature: plan.signature,
      controlsHeight: plan.controlsHeight,
      topic,
      controls,
      componentControls: plan.controlsShown ? componentControls : [],
      tasks,
      width: plan.width,
      height: plan.height,
      controlsPosition: {
        x: interactionPosition.x,
        y: interactionPosition.y,
      },
      // A single visual's controls are docked under it at its width.
      controlsWidth: attachmentBounds?.width ?? 360,
      tasksPosition: {
        x: taskBounds?.x ?? interactionPosition.x,
        y: taskBounds?.y ?? (interactionPosition.y + (plan.controlsShown ? plan.controlsHeight + 28 : 0)),
      },
    }];
  });

  // Controls that were put away are the learner's once the lesson is over, one card at a time (component-explorer.tsx).
  const explorableCards = !collapsedControls || regionLayoutMode !== "overview" ? [] : interactionPlans.flatMap((plan) => {
    const rect = runtimeZoneItems.find((item) => item.id === plan.anchorNodeId)?.rect;
    return rect && !plan.controlsShown && plan.componentControls.some((control) => !control.hidden && !control.disabled)
      ? [{ nodeId: plan.anchorNodeId, models: plan.componentControls, rect }] : [];
  });
  const boardViewport = useCallback(() => viewportRef.current, []);
  const adjustable = explorableCards.length > 0;
  useEffect(() => { onAdjustableChange?.(adjustable); }, [adjustable, onAdjustableChange]);
  const exploreScreen = useCallback((): ExploreScreen | null => {
    const viewport = viewportRef.current;
    if (!viewport?.clientWidth || !viewport.clientHeight) return null;
    const { top = 0, right = 0, bottom = 0, left = 0, occlusions } = learningBoardInsets(viewport);
    const area = { x: left + 8, y: top + 8, width: viewport.clientWidth - left - right - 16, height: viewport.clientHeight - top - bottom - 16 };
    // On a large window a card may be somewhat larger than while the lesson had to show it with others.
    return { area, chrome: occlusions, maxScale: teachingCameraCeiling() * Math.min(1.3, Math.max(1, Math.min(area.width / 1200, area.height / 500))) };
  }, []);
  const exploreMovesRef = useRef(0);
  const exploreMove = useCallback(({ panX, panY, scale }: CameraSnapshot["camera"]) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    exploreMovesRef.current += 1;
    cameraControllerRef.current?.explore({ key: `explore:${exploreMovesRef.current}`, exact: { scale },
      rect: { x: -panX / scale, y: -panY / scale, width: viewport.clientWidth / scale, height: viewport.clientHeight / scale } });
  }, []);
  // While the learner changes a picture the overview does not frame the course again, whatever grows; afterwards it takes
  // the board as they left it for framed, so nothing moves from where closing put them back.
  const exploringRef = useRef(false);
  const adoptOverviewRef = useRef(false);
  /** The overview's frame when the visit began: the board comes back to it, if a frame later than the camera does. */
  const overviewBeforeRef = useRef("");
  const [exploreVisits, setExploreVisits] = useState(0);
  /** The part of a number line the learner had zoomed to is the board view's own; it goes back with the rest. */
  const lineBeforeRef = useRef<{ nodeId: string; window: unknown } | null>(null);
  const exploreOpenChange = useCallback((nodeId: string | null) => {
    const view = mountedRef.current?.view as unknown as InternalInfiniteBoardView | undefined;
    exploringRef.current = nodeId !== null;
    exploreCard(nodeId);
    if (nodeId) {
      overviewBeforeRef.current = lastOverviewFrameRef.current;
      lineBeforeRef.current = { nodeId, window: view?.numberLineWindows?.get(nodeId) };
      return;
    }
    const line = lineBeforeRef.current;
    lineBeforeRef.current = null;
    if (line && view?.numberLineWindows && view.numberLineWindows.get(line.nodeId) !== line.window && !runtimeRef.current?.playing) {
      if (line.window) view.numberLineWindows.set(line.nodeId, line.window); else view.numberLineWindows.delete(line.nodeId);
      // Its content may be as it was: drawn again all the same.
      view.nodeContentSignatures?.delete(line.nodeId);
    }
    adoptOverviewRef.current = true;
    setExploreVisits((visits) => visits + 1);
  }, [exploreCard]);

  // `coursePresentations` is rebuilt on every render, including each slider
  // frame. Re-running this effect then reads offsetWidth/offsetHeight right
  // after the board changed and forces a second browser layout per frame; the
  // ResizeObserver already reports real size changes of the observed docks.
  const renderedBoundsRef = useRef<{ view: unknown; revision: number | undefined; board: string | undefined } | null>(null);
  const coursePresentationsRef = useRef(coursePresentations);
  useLayoutEffect(() => { coursePresentationsRef.current = coursePresentations; }, [coursePresentations]);
  const interactionMeasureKey = JSON.stringify(coursePresentations.map((presentation) => [
    presentation.id,
    presentation.signature,
    presentation.controls.map((control) => control.alias),
    presentation.tasks.map((task) => task.task_id),
  ]));
  useLayoutEffect(() => {
    if (!enhancementLayer || coursePresentationsRef.current.length === 0) return;
    let frame = 0;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
      const controlsElements = [...enhancementLayer.querySelectorAll<HTMLElement>(
        "[data-interaction-controls-id]",
      )];
      const taskElements = [...enhancementLayer.querySelectorAll<HTMLElement>(
        "[data-interaction-tasks-id]",
      )];
      const next = Object.fromEntries(coursePresentationsRef.current.flatMap((presentation) => {
        const controlsElement = controlsElements.find((element) =>
          element.dataset.interactionControlsId === presentation.id);
        const tasksElement = taskElements.find((element) =>
          element.dataset.interactionTasksId === presentation.id);
        if (!controlsElement && !tasksElement) return [];
        const controlsWidth = controlsElement
          ? controlsElement.offsetWidth || 360
          : 0;
        const tasksWidth = tasksElement ? tasksElement.offsetWidth || 330 : 0;
        const controlsHeight = controlsElement
          ? controlsElement.offsetHeight || presentation.controlsHeight : 0;
        const tasksHeight = tasksElement
          ? tasksElement.offsetHeight || 60 + presentation.tasks.length * 220 : 0;
        return [[presentation.id, {
          signature: presentation.signature,
          controlsHeight,
          width: Math.max(controlsWidth, tasksWidth),
          height: controlsHeight + tasksHeight
            + (controlsHeight > 0 && tasksHeight > 0 ? 28 : 0),
          focusHeight: controlsHeight + tasksHeight
            + (controlsHeight > 0 && tasksHeight > 0 ? 28 : 0),
        }]];
      }));
      setInteractionMeasuredSizes((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next);
      });
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    enhancementLayer.querySelectorAll('[data-interaction-controls-id],[data-interaction-tasks-id]').forEach(element=>observer?.observe(element));
    measure();
    return () => { window.cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [interactionMeasureKey, enhancementLayer]);

  const occupiedRectsForQuestion = useCallback((questionId: string) => {
    const elements: HTMLElement[] = [];
    const mounted = mountedRef.current;
    if (mounted) {
      elements.push(...mounted.elements.nodes.querySelectorAll<HTMLElement>(
        ".board-node",
      ));
    }
    if (enhancementLayer) {
      elements.push(...enhancementLayer.querySelectorAll<HTMLElement>([
        "[data-question-id]",
        "[data-loading-id]",
        "[data-course-controls-id]",
        "[data-course-tasks-id]",
        ".learning-selection-enhancement",
        ".learning-selection-enhancement-pin",
      ].join(",")));
    }
    const occupied = elements.flatMap((element) => {
      if (element.dataset.questionId === questionId) return [];
      if (loadingStateId && element.dataset.loadingId === loadingStateId) return [];
      const bounds = renderedWorldRect(element);
      return bounds ? [bounds] : [];
    });
    occupied.push(...courseRegions
      .filter((region) => region.questionId !== questionId)
      .map(courseRegionOccupiedRect));
    if (worksheetSheet) occupied.push(worksheetSheet.frame);
    return occupied;
  }, [
    courseRegions,
    enhancementLayer,
    loadingStateId,
    worksheetSheet,
  ]);

  const selectionCardOccupiedRects = useMemo<WhiteboardRect[]>(() => {
    const rects: WhiteboardRect[] = [
      ...(runtimeNodeBounds.length > 0
        ? runtimeNodeBounds
        : Object.values(runtimeRegionBounds)),
      ...Object.values(runtimeAttachmentBounds),
    ];
    for (const question of questions) {
      if (question.origin !== "composer" || !question.position) continue;
      rects.push({
        x: question.position.x,
        y: question.position.y,
        width: WHITEBOARD_QUESTION_CARD_WIDTH,
        height: 210,
      });
    }
    if (worksheetSheet) rects.push(worksheetSheet.frame);
    return rects;
  }, [
    questions,
    runtimeAttachmentBounds,
    runtimeNodeBounds,
    runtimeRegionBounds,
    worksheetSheet,
  ]);

  useEffect(() => {
    onInkActivityRef.current = onInkActivity;
  }, [onInkActivity]);

  useLayoutEffect(() => {
    if (!onInkSaveHandlerChange) return;
    onInkSaveHandlerChange(async () => {
      handwritingInputRef.current?.pause("tool");
      // Stage the final playback checkpoint before the page flushes local writes.
      runtimeRef.current?.pause();
      // Never export the empty editor during hydration. Re-read the active
      // editor after every wait, including a worksheet or replay handoff.
      for (;;) {
        if (closing.size) {
          await Promise.all(closing);
          continue;
        }
        const current = restoredInkRef.current;
        if (!current || (current.state?.saved && inkInput(current).idle)) return;
        await afterPaint();
        if (current !== restoredInkRef.current) continue;
        const buffered = inkInput(current).buffered;
        await current.saveNow();
        // Native batches may not have reached the document when saveNow took
        // its snapshot. Save again after the last batch has been committed.
        if (current !== restoredInkRef.current) continue;
        if (buffered || inkInput(current).buffered) {
          const activeDeadline = performance.now() + 2000;
          const unmatchedDeadlines = new Map<object, number>();
          while (current === restoredInkRef.current) {
            const input = inkInput(current);
            if (!input.buffered) break;
            if (input.active) {
              if (performance.now() >= activeDeadline) throw new Error("Ink input still active");
            } else {
              // A new stroke can lift while an ignored second finger is still waiting.
              const now = performance.now();
              for (const press of input.unmatchedPresses) {
                let deadline = unmatchedDeadlines.get(press);
                if (deadline === undefined) {
                  deadline = now + NATIVE_INK_DELIVERY_GRACE_MS;
                  unmatchedDeadlines.set(press, deadline);
                }
                if (now >= deadline) ignoredUnmatchedPresses.add(press);
              }
              if (!inkInput(current).buffered) break;
            }
            await afterPaint();
          }
          if (current === restoredInkRef.current) await current.saveNow();
        }
        // A new revision can land during the IndexedDB transaction.
        if (current === restoredInkRef.current && !closing.size && current.state?.saved !== false
          && !inkInput(current).buffered) return;
      }
    });
    return () => onInkSaveHandlerChange(null);
  }, [closing, onInkSaveHandlerChange]);

  useEffect(() => {
    if (!loadingStateId || !enhancementLayer) return;
    const frame = window.requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      const view = mountedRef.current?.view;
      if (!viewport || !view) return;
      const center = view.viewportToBoard({
        x: viewport.clientWidth / 2,
        y: viewport.clientHeight / 2,
      });
      setLessonLoadingPosition({
        left: center.x - 180,
        top: center.y - 105,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [enhancementLayer, loadingStateId]);

  useEffect(() => {
    if (!enhancementLayer || !onPlaceQuestion) return;
    if (inkSessionId && !inkAvailable) return;
    const unplaced = courseQuestions.filter((question) => !question.position);
    if (unplaced.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      const view = mountedRef.current?.view;
      if (!viewport || !view) return;
      const center = view.viewportToBoard({
        x: viewport.clientWidth / 2,
        y: viewport.clientHeight / 2,
      });
      const reserved: WhiteboardRect[] = [];
      unplaced.forEach((question) => {
        const candidateExistingTopic = question.status === "answered"
          ? runtime?.outline.find((topic) => topic.questionId === question.id)
          : undefined;
        const candidateRegionId = candidateExistingTopic
          ? runtimeRegionIdForTopic(candidateExistingTopic.id)
          : undefined;
        const candidateHasBoardContent = Boolean(
          candidateExistingTopic
          && runtime?.board
          && (
            candidateExistingTopic.nodeIds?.some((nodeId) =>
              Boolean(runtime.board?.nodes[nodeId]))
            || Object.values(runtime.board.nodes).some((node) =>
              (node.region_id ?? "__legacy__") === candidateRegionId)
          ),
        );
        const existingTopic = candidateHasBoardContent
          ? candidateExistingTopic
          : undefined;
        const existingRuntimeBounds = existingTopic
          ? runtimeRegionBounds[runtimeRegionIdForTopic(existingTopic.id)]
            ?? (runtime?.outline.length === 1
              ? runtimeRegionBounds.__legacy__
              : undefined)
          : undefined;
        // A restored voice/direct lesson can predate persisted question cards.
        // Wait until its already-rendered course footprint is measurable, then
        // put the recovered question immediately to its left. The resulting
        // logical region keeps the existing lesson in place instead of
        // misclassifying it as a brand-new course after the old board.
        if (existingTopic && !existingRuntimeBounds) return;
        const preferred = {
          x: center.x - 180 - WHITEBOARD_QUESTION_CARD_WIDTH - 24,
          y: question.source?.bounds.y ?? center.y - 105,
        };
        // Every composer question starts a complete lesson. Its placement must
        // not depend on whether React has already rendered the asynchronous
        // loading state for that turn.
        const width = PENDING_QUESTION_FOOTPRINT_WIDTH;
        const height = PENDING_QUESTION_FOOTPRINT_HEIGHT;
        // Reserve the question's immutable reference only when placing its
        // course for the first time. Live ink must never repack or pin an
        // existing course, but its question card must not cover this source.
        const occupied = [
          ...occupiedRectsForQuestion(question.id),
          ...(question.source ? [question.source.bounds] : []),
          ...reserved,
        ];
        const startsNewTopic = occupied.length > 0
          || courseRegions.some((region) => region.questionId !== question.id)
          || Boolean(runtime?.board && Object.keys(runtime.board.nodes).length > 0);
        const position = existingRuntimeBounds
          ? {
              x: existingRuntimeBounds.x - COURSE_RUNTIME_OFFSET_X,
              y: existingRuntimeBounds.y,
            }
          : startsNewTopic
            ? findNewTopicWhiteboardPosition({
                width,
                height,
                occupied,
                gutter: COURSE_REGION_GUTTER,
                top: question.source?.bounds.y,
              })
            : findOpenWhiteboardPosition({ preferred, width, height, occupied });
        reserved.push({ ...position, width, height });
        onPlaceQuestion(question.id, position);
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    courseQuestions,
    courseRegions,
    enhancementLayer,
    inkAvailable,
    inkSessionId,
    occupiedRectsForQuestion,
    onPlaceQuestion,
    runtime?.board,
    runtime?.outline,
    runtimeRegionBounds,
    runtimeRegionIdForTopic,
  ]);

  useEffect(() => {
    const ink = inkRuntimeRef.current;
    if (
      !ink
      || !inkAvailable
      || worksheetInkActive
      || typeof ink.hasSelectionSource !== "function"
    ) return;
    // Restoring js-draw from its saved SVG can recreate internal component
    // identities. The initial readiness transition therefore cannot prove
    // that the learner erased a source. Only check after a subsequent ink
    // document change observed during this mounted page.
    const lastCheckedVersion = selectionSourceCheckVersionRef.current;
    if (lastCheckedVersion === null) {
      selectionSourceCheckVersionRef.current = inkState.document_version;
      return;
    }
    if (inkState.document_version <= lastCheckedVersion) return;
    selectionSourceCheckVersionRef.current = inkState.document_version;
    if (selectionSources.length === 0) return;
    const currentSourceIds = new Set(selectionSources.map((source) => source.source_id));
    for (const sourceId of missingInkSelectionSourcesRef.current) {
      if (!currentSourceIds.has(sourceId)) {
        missingInkSelectionSourcesRef.current.delete(sourceId);
      }
    }
    const missing = selectionSources
      .filter((source) => (
        !missingInkSelectionSourcesRef.current.has(source.source_id)
        && ink.hasSelectionSource(source) === false
      ))
      .map((source) => source.source_id);
    if (missing.length === 0) return;
    missing.forEach((sourceId) => missingInkSelectionSourcesRef.current.add(sourceId));
    onDeleteSelectionSources?.(missing);
  }, [
    inkAvailable,
    inkState.document_version,
    onDeleteSelectionSources,
    selectionSources,
    worksheetInkActive,
  ]);

  useEffect(() => {
    const position = pendingCourseQuestion?.position;
    if (
      !pendingCourseQuestion
      || !position
      || focusedLoadingTurnRef.current === pendingCourseQuestion.id
    ) return;
    const frame = window.requestAnimationFrame(() => {
      const controller = cameraControllerRef.current;
      const layer = enhancementLayer;
      // Back at the worksheet, a question still under way is framed only once the learner returns to the lessons.
      if (!controller || !layer || controller.isOnWorksheet()) return;
      const elements = [...layer.querySelectorAll<HTMLElement>(
        "[data-question-id], [data-loading-id]",
      )].filter((element) =>
        element.dataset.questionId === pendingCourseQuestion.id
        || (loadingStateId === pendingCourseQuestion.id
          && element.dataset.loadingId === loadingStateId));
      const currentLoadingIsRendered = loadingStateId === pendingCourseQuestion.id
        && elements.some((element) =>
          element.dataset.loadingId === loadingStateId);
      const actualBounds = unionWhiteboardRects(elements.flatMap((element) => {
        const bounds = renderedWorldRect(element);
        return bounds ? [bounds] : [];
      }));
      controller.request({
        source: "question-loading",
        key: `question-loading:${pendingCourseQuestion.id}`,
        courseId: pendingCourseQuestion.id,
        rect: currentLoadingIsRendered && actualBounds ? actualBounds : {
          x: position.x,
          y: position.y,
          width: PENDING_QUESTION_FOOTPRINT_WIDTH,
          height: PENDING_QUESTION_FOOTPRINT_HEIGHT,
        },
      });
      focusedLoadingTurnRef.current = pendingCourseQuestion.id;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    enhancementLayer,
    loadingStateId,
    pendingCourseQuestion,
    pendingCourseQuestion?.id,
    pendingCourseQuestion?.position,
    worksheetFocused,
  ]);

  // A thinking question with no reference answer is asked about from its card; one request at a time.
  const [askingReflection, setAskingReflection] = useState<string | null>(null);
  const askReflection = useCallback(async (key: string, reflection: ReflectionFocus) => {
    if (!onAskReflection || askingReflection) return;
    setAskingReflection(key);
    try {
      await onAskReflection(reflection);
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法请老师讲讲这道题"));
    } finally {
      setAskingReflection(null);
    }
  }, [onAskReflection, askingReflection]);

  const retryDegradedVisual = useCallback(async (
    degraded: DegradedVisualStatus,
  ) => {
    if (!onRetryDegradedVisual || retryingDegradedNodeId) return;
    setRetryingDegradedNodeId(degraded.nodeId);
    try {
      await onRetryDegradedVisual({
        boardId: degraded.boardId,
        boardRevision: degraded.boardRevision,
        nodeId: degraded.nodeId,
        visualId: degraded.visualId,
        surface: degraded.surface,
        purpose: degraded.purpose,
        title: degraded.title,
      });
      setRequestedDegradedNodeIds((current) => new Set(current).add(degraded.nodeId));
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法重试这个画面"));
    } finally {
      setRetryingDegradedNodeId(null);
    }
  }, [onRetryDegradedVisual, retryingDegradedNodeId]);

  const requestTaskHint = useCallback((taskId: string) => {
    try {
      runtimeRef.current?.requestStudentTaskHint(taskId);
      setTaskError("");
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法显示提示"));
    }
  }, []);

  const submitAnswer = useCallback((taskId: string, text: string) => {
    if (!text.trim()) return;
    try {
      const readable = runtimeRef.current?.submitStudentAnswer(taskId, text.trim());
      setUnreadableAnswerTask(readable === false ? taskId : null);
      setTaskError("");
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法提交答案"));
    }
  }, []);

  const submitRow = useCallback((taskId: string, answers: Record<string, string>) => {
    try {
      const missing = runtimeRef.current?.submitStudentRow(taskId, answers) ?? [];
      setUnreadableRowBlanks((current) => ({ ...current, [taskId]: missing }));
      setTaskError("");
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法提交答案"));
    }
  }, []);

  const submitCardDone = useCallback((taskId: string) => {
    try {
      runtimeRef.current?.submitStudentCard(taskId);
      setTaskError("");
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法提交答案"));
    }
  }, []);

  const retryTask = useCallback((taskId: string) => {
    try {
      runtimeRef.current?.retryStudentTask(taskId);
      setTaskError("");
    } catch (cause) {
      setTaskError(cause instanceof Error ? cause.message : tr("暂时无法重新开始任务"));
    }
  }, []);

  // A component card's control: OLL validates against the control's limits and logs the gesture once.
  const handleComponentParameterInput = useCallback<ComponentParameterInputHandler>((nodeId, path, value, event) => {
    runtimeRef.current?.handleStudentParameterInput(nodeId, path, value, event);
  }, []);
  const startSliderOperation = useCallback((
    alias: string,
    value: number,
    input: StudentInputMethod,
    pointerId?: number,
  ) => {
    cancelledSliders.current.delete(alias);
    if (sliderOperationsRef.current.has(alias)) return;
    const operationId = runtimeRef.current?.handleStudentVariableInput(alias, value, {
      phase: "start",
      control: "slider",
      input,
    });
    sliderOperationsRef.current.set(alias, {
      pointerId,
      input,
      value,
      ...(typeof operationId === "string" ? { operationId } : {}),
    });
  }, []);

  const flushSliderUpdates = useCallback(() => {
    sliderUpdateFrameRef.current = null;
    const updates = [...pendingSliderUpdatesRef.current];
    pendingSliderUpdatesRef.current.clear();
    for (const [alias, value] of updates) {
      const active = sliderOperationsRef.current.get(alias);
      if (!active) continue;
      runtimeRef.current?.handleStudentVariableInput(alias, value, {
        phase: "update",
        control: "slider",
        input: active.input,
        ...(active.operationId ? { operation_id: active.operationId } : {}),
      });
    }
  }, []);

  const updateSliderOperation = useCallback((alias: string, value: number) => {
    if (cancelledSliders.current.has(alias)) return;
    if (!sliderOperationsRef.current.has(alias)) {
      startSliderOperation(alias, value, "unknown");
    }
    const active = sliderOperationsRef.current.get(alias);
    if (!active) return;
    active.value = value;
    setDraggedSliderValues((current) => current[alias] === value ? current : { ...current, [alias]: value });
    pendingSliderUpdatesRef.current.set(alias, value);
    if (sliderUpdateFrameRef.current === null) {
      sliderUpdateFrameRef.current = window.requestAnimationFrame(
        flushSliderUpdates,
      );
    }
  }, [flushSliderUpdates, startSliderOperation]);

  const commitSliderOperation = useCallback((
    alias: string,
    value: number,
    trackWidth = 0,
    pointerId?: number,
  ) => {
    const active = sliderOperationsRef.current.get(alias);
    if (!active || (pointerId !== undefined && active.pointerId !== pointerId)) return;
    const pendingValue = pendingSliderUpdatesRef.current.get(alias)
      ?? active.value
      ?? value;
    const committedValue = active.input === "keyboard"
      ? pendingValue
      : snapValueToActiveTask(
          runtimeRef.current,
          alias,
          pendingValue,
          sliderTaskSnapDistance(runtimeRef.current, alias, trackWidth),
          "slider",
        );
    active.value = committedValue;
    pendingSliderUpdatesRef.current.delete(alias);
    if (
      pendingSliderUpdatesRef.current.size === 0
      && sliderUpdateFrameRef.current !== null
    ) {
      window.cancelAnimationFrame(sliderUpdateFrameRef.current);
      sliderUpdateFrameRef.current = null;
    }
    sliderOperationsRef.current.delete(alias);
    setDraggedSliderValues((current) => {
      if (!(alias in current)) return current;
      const next = { ...current };
      delete next[alias];
      return next;
    });
    runtimeRef.current?.handleStudentVariableInput(alias, committedValue, {
      phase: "commit",
      control: "slider",
      input: active.input,
      ...(active.operationId ? { operation_id: active.operationId } : {}),
    });
  }, []);

  const flushBoardVariableUpdates = useCallback(() => {
    boardVariableUpdateFrameRef.current = null;
    const updates = [...pendingBoardVariableUpdatesRef.current];
    pendingBoardVariableUpdatesRef.current.clear();
    for (const [alias, update] of updates) {
      runtimeRef.current?.handleStudentVariableInput(
        alias,
        update.value,
        update.event,
      );
    }
  }, []);

  const cancelVariableFrames = useCallback(() => {
    if (sliderUpdateFrameRef.current !== null) window.cancelAnimationFrame(sliderUpdateFrameRef.current);
    if (boardVariableUpdateFrameRef.current !== null) window.cancelAnimationFrame(boardVariableUpdateFrameRef.current);
    sliderUpdateFrameRef.current = boardVariableUpdateFrameRef.current = null;
    pendingSliderUpdatesRef.current.clear();
    pendingBoardVariableUpdatesRef.current.clear();
  }, []);
  const onBeforeSeek = runtime?.onBeforeSeek;
  const cancelVariableGesture = useCallback(() => {
    cancelVariableFrames();
    cancelBoardDrag.current?.();
    const active = sliderOperationsRef.current;
    if (!active.size) return;
    // A still-held pointer can send change events until release.
    active.forEach((_, alias) => cancelledSliders.current.add(alias));
    active.clear();
    setDraggedSliderValues({});
  }, [cancelVariableFrames]);
  useLayoutEffect(() => {
    const unsubscribe = onBeforeSeek?.(cancelVariableGesture);
    return () => {
      unsubscribe?.();
      cancelVariableGesture();
    };
  }, [cancelVariableGesture, onBeforeSeek]);

  useLayoutEffect(() => {
    runtimeRef.current = runtime ?? null;
  }, [runtime]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.dataset.androidInkMode = inkState.mode;
    return () => {
      delete viewport.dataset.androidInkMode;
    };
  }, [inkState.mode]);

  // Learner ink is hidden while the lesson plays. Choosing a writing tool
  // keeps it visible, because the learner is then deliberately writing.
  const inkSuspendedForPlayback = Boolean(runtime?.playing)
    && inkState.mode === "navigate"
    && !worksheetInkActive;
  useEffect(() => {
    const navigating = inkState.mode === "navigate";
    inkCameraPolicyRef.current = { suspended: inkSuspendedForPlayback, navigating };
    // Resume before undeferring so the layer reappears at the live camera.
    inkCameraGateRef.current?.setSuspended(inkSuspendedForPlayback);
    inkCameraGateRef.current?.setEditorSyncDeferred(
      inkEditorSurfaceHiddenRef.current && navigating,
    );
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (inkSuspendedForPlayback) viewport.dataset.inkSuspended = "";
    else delete viewport.dataset.inkSuspended;
  }, [inkState.mode, inkSuspendedForPlayback]);

  const setInkMode = useCallback((mode: InkMode) => {
    if (mode !== "draw") handwritingInputRef.current?.pause("tool");
    try {
      inkRuntimeRef.current?.setMode(mode);
      if (mode !== "draw") setInkWidthMenuOpen(false);
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法切换书写工具"));
    }
  }, [setInkError, handwritingInputRef]);

  /** Stops writing, takes the strokes as they are, and hands them in. */
  const submitWorksheet = useCallback(async () => {
    const tracker = worksheetTrackerRef.current;
    const sheet = mountedInkSheetRef.current?.sheet;
    if (!tracker || !sheet || !inkAvailable) return;
    setInkMode("navigate");
    try {
      const ink = await tracker.freeze();
      // The board may be another account's by now, with a worksheet of its own.
      const controller = worksheetControllerRef.current;
      if (controller?.worksheet?.worksheet_id === sheet.worksheet_id) await controller.submit(ink);
    } catch (cause) { setInkError(cause instanceof Error ? cause.message : tr("笔迹保存失败")); }
  }, [inkAvailable, setInkMode, setInkError]);

  // Starting or resuming playback restores the clean browsing environment.
  // This runs on the playback transition, not on later deliberate tool choices.
  useLayoutEffect(() => {
    if (!runtime?.playing) return;
    handwritingInputRef.current?.pause("playback");
    inkRuntimeRef.current?.setMode("navigate");
  }, [runtime?.playing, handwritingInputRef]);

  const runInkHistory = useCallback((action: "undo" | "redo") => {
    handwritingInputRef.current?.pause("tool");
    const ink = inkRuntimeRef.current;
    if (!ink) return;
    void Promise.resolve(action === "undo" ? ink.undo() : ink.redo()).catch(
      (cause) => setInkError(cause instanceof Error ? cause.message : tr("笔迹历史操作失败")),
    );
  }, [setInkError, handwritingInputRef]);

  const selectAllInk = useCallback(() => {
    handwritingInputRef.current?.pause("tool");
    try {
      const ink = inkRuntimeRef.current;
      if (!ink) return;
      ink.setMode("select");
      ink.selectAll();
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法选择笔迹"));
    }
  }, [setInkError, handwritingInputRef]);

  const inkModeRef = useRef(inkState.mode);
  useEffect(() => {
    inkModeRef.current = inkState.mode;
  }, [inkState.mode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement
        && (target.tagName === "INPUT"
          || target.tagName === "TEXTAREA"
          || target.isContentEditable)
      ) {
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        runInkHistory(event.shiftKey ? "redo" : "undo");
      } else if (key === "y" && !event.metaKey) {
        event.preventDefault();
        runInkHistory("redo");
      } else if (key === "a" && !event.shiftKey && inkModeRef.current === "select") {
        event.preventDefault();
        selectAllInk();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [runInkHistory, selectAllInk]);

  const setPenColor = useCallback((color: string) => {
    try {
      const ink = inkRuntimeRef.current;
      if (!ink?.setPenColor) {
        throw new Error(tr("当前 Ink Runtime 不支持笔迹颜色"));
      }
      ink.setPenColor(color);
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法设置笔迹颜色"));
    }
  }, [setInkError]);

  const setPenWidth = useCallback((width: number) => {
    try {
      const ink = inkRuntimeRef.current;
      if (!ink?.setPenWidth) {
        throw new Error(tr("当前 Ink Runtime 不支持笔触粗细"));
      }
      ink.setPenWidth(width);
      inkPenWidthRef.current = width;
      setInkPenWidthState(width);
      localStorage.setItem(INK_PEN_WIDTH_KEY, String(width));
      setInkWidthMenuOpen(false);
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法设置笔触粗细"));
    }
  }, [setInkError]);

  const setSelectionColor = useCallback((color: string) => {
    const ink = inkRuntimeRef.current;
    if (!ink) return;
    if (!ink.setSelectionColor) {
      setInkError(tr("当前 Ink Runtime 不支持选区改色"));
      return;
    }
    void Promise.resolve(ink.setSelectionColor(color)).then(
      () => setInkError(""),
      (cause) => setInkError(cause instanceof Error ? cause.message : tr("无法修改选中笔迹的颜色")),
    );
  }, [setInkError]);

  const setSelectionMode = useCallback((mode: "rectangle" | "lasso") => {
    inkRuntimeRef.current?.setSelectionMode?.(mode);
  }, []);

  const readSelectionContext = useCallback(async (): Promise<PreparedSelectionContext> => {
    const ink = inkRuntimeRef.current;
    if (!ink) throw new Error(tr("笔迹功能尚未就绪"));
    if (!inkAvailable) await ink.ready;
    let captured: { candidates: BoardTargetCandidate[]; boardId: string; boardRevision: number } | undefined;
    const captureContext = (selection: Pick<InkSelectionSnapshot, "bounds" | "region">) => {
      const mounted = mountedRef.current;
      captured = {
        // Every request about a selection takes its targets from here, so no practice answer leaves with one.
        candidates: mounted ? structuredClone(withoutPracticeAnswers(visibleBoardTargetCandidates(mounted.view.queryBoardTargets({
          bounds: selection.bounds,
          ...(selection.region?.points ? { path: selection.region.points } : {}),
          limit: 12,
        })), { board: runtimeRef.current?.board, taskDefinitions: runtimeRef.current?.studentTaskDefinitions })) : [],
        boardId: runtimeRef.current?.board?.board_id ?? `learning-whiteboard:${inkSessionId ?? "unsaved"}`,
        boardRevision: runtimeRef.current?.board?.revision ?? 0,
      };
    };
    const capture = ink.captureSelectionSnapshot.bind(ink) as (
      onCaptured: typeof captureContext,
    ) => Promise<InkSelectionSnapshot>;
    const snapshot = await capture(captureContext);
    if (inkRuntimeRef.current !== ink) throw new Error(tr("本次选区所属白板已关闭。"));
    // Compatibility with the previous Runtime, before the synchronous callback.
    if (!captured) captureContext(snapshot);
    return { snapshot, ...captured!, recorded: false };
  }, [inkSessionId, inkAvailable]);

  const recordSelectionContext = useCallback((
    prepared: PreparedSelectionContext,
  ): PreparedSelectionContext => {
    if (prepared.recorded) return prepared;
    const { snapshot } = prepared;
    // AI and mixed selections remain usable for assistance, but their complete
    // SVG must not be submitted as evidence of the student's own work.
    const origins = (snapshot as InkSelectionSnapshot & { component_origins?: string[] }).component_origins;
    if (origins?.some((origin) => origin !== "student")) return { ...prepared, recorded: true };
    runtimeRef.current?.recordStudentInkSelection({
      source_id: snapshot.source_id,
      document_id: snapshot.document_id,
      document_version: snapshot.document_version,
      bounds: snapshot.bounds,
      checksum: snapshot.checksum,
    }, inkState.selection_input);
    return { ...prepared, recorded: true };
  }, [inkState.selection_input]);

  const captureSelection = useCallback(async (): Promise<PreparedSelectionContext> => {
    const prepared = await readSelectionContext();
    return recordSelectionContext(prepared);
  }, [readSelectionContext, recordSelectionContext]);

  const captureActiveVoiceSelection = useCallback(
    async (): Promise<VoiceInkSelectionRequest> => {
      const prepared = await readSelectionContext();
      const mounted = mountedRef.current;
      if (!mounted) throw new Error(tr("白板尚未就绪"));
      const contextImage = await selectionContextToPngFile(
        prepared.snapshot,
        mounted,
        prepared.candidates,
      );
      return {
        snapshot: prepared.snapshot,
        // Voice already states the learner's intent. Classification may keep
        // running for toolbar suggestions, but it must not gate this path.
        contentKind: "unknown",
        boardContext: {
          boardId: prepared.boardId,
          boardRevision: prepared.boardRevision,
          targets: prepared.candidates,
        },
        contextImage,
        recordSelection: () => {
          recordSelectionContext(prepared);
        },
      };
    },
    [readSelectionContext, recordSelectionContext],
  );

  useEffect(() => {
    if (!onVoiceInkSelectionCaptureChange) return;
    const active = inkState.mode === "select" && inkState.selected_count > 0;
    onVoiceInkSelectionCaptureChange(
      active ? captureActiveVoiceSelection : null,
    );
  }, [
    captureActiveVoiceSelection,
    inkState.mode,
    inkState.selected_count,
    inkState.selection_revision,
    onVoiceInkSelectionCaptureChange,
  ]);

  useEffect(() => () => {
    onVoiceInkSelectionCaptureChange?.(null);
  }, [onVoiceInkSelectionCaptureChange]);

  useEffect(() => {
    const requestId = ++selectionClassificationRequestRef.current;
    if (
      inkState.mode !== "select"
      || inkState.selected_count === 0
      || !onClassifyInkSelection
    ) {
      const resetTimeout = window.setTimeout(() => {
        if (requestId !== selectionClassificationRequestRef.current) return;
        setSelectionClassification(null);
        setSelectionClassificationStatus("idle");
        if (inkState.mode !== "select" || inkState.selected_count === 0) {
          setPreparedSelection(null);
          setSelectedBoardTargetIds([]);
        }
      }, 0);
      return () => window.clearTimeout(resetTimeout);
    }
    let active = true;
    const loadingTimeout = window.setTimeout(() => {
      if (!active || requestId !== selectionClassificationRequestRef.current) return;
      setSelectionClassification(null);
      setSelectionClassificationStatus("loading");
    }, 0);
    const timeout = window.setTimeout(() => void (async () => {
      try {
        const prepared = await readSelectionContext();
        const selectionImage = await selectionSnapshotToPngFile(prepared.snapshot);
        const classification = await onClassifyInkSelection({
          snapshot: prepared.snapshot,
          boardContext: {
            boardId: prepared.boardId,
            boardRevision: prepared.boardRevision,
            // This runs before the learner says what the question is about, and "Only my handwriting" is one of the
            // answers: it reads the ink alone, and no part of the lesson goes with it.
            targets: [],
          },
          selectionImage,
        });
        if (!active || requestId !== selectionClassificationRequestRef.current) return;
        setPreparedSelection(prepared);
        setSelectionClassification(classification);
        setSelectionContentKind(
          classification.confidence === "low" ? "unknown" : classification.kind,
        );
        setSelectionClassificationStatus("ready");
      } catch {
        if (!active || requestId !== selectionClassificationRequestRef.current) return;
        setSelectionClassification(null);
        setSelectionContentKind("unknown");
        setSelectionClassificationStatus("error");
      }
    })(), 250);
    return () => {
      active = false;
      window.clearTimeout(loadingTimeout);
      window.clearTimeout(timeout);
    };
  }, [
    inkState.mode,
    inkState.selected_count,
    inkState.selection_revision,
    onClassifyInkSelection,
    readSelectionContext,
  ]);

  const openSelectionQuestion = useCallback(async () => {
    if (selectionQuestionOpen) {
      setSelectionQuestionOpen(false);
      return;
    }
    setSelectionQuestionOpen(true);
    setSelectionRequestPending(true);
    try {
      const candidate = preparedSelection ?? await captureSelection();
      const prepared = recordSelectionContext(candidate);
      setPreparedSelection(prepared);
      setSelectedBoardTargetIds(
        prepared.candidates.length === 1
          ? [prepared.candidates[0]!.target_id]
          : [],
      );
      setInkError("");
    } catch (cause) {
      setSelectionQuestionOpen(false);
      setInkError(cause instanceof Error ? cause.message : tr("无法读取当前选区"));
    } finally {
      setSelectionRequestPending(false);
    }
  }, [setInkError,
    captureSelection,
    preparedSelection,
    recordSelectionContext,
    selectionQuestionOpen,
  ]);

  const askSelection = useCallback(async (
    question: string,
    toolId: SelectionToolId = "custom-question",
    requestContentKind?: SelectionContentKind,
    boardTargetIds?: string[],
  ) => {
    const value = question.trim();
    if (!value || !onAskInkSelection || selectionRequestPending) return;
    setSelectionRequestPending(true);
    try {
      const candidate = preparedSelection ?? await captureSelection();
      const prepared = recordSelectionContext(candidate);
      const requestedBoardTargetIds = boardTargetIds ?? selectedBoardTargetIds;
      const targets = prepared.candidates.filter((candidate) =>
        requestedBoardTargetIds.includes(candidate.target_id),
      );
      const mounted = mountedRef.current;
      if (!mounted) throw new Error(tr("白板尚未就绪"));
      const contextImage = await selectionContextToPngFile(
        prepared.snapshot,
        mounted,
        targets,
      );
      await onAskInkSelection({
        snapshot: prepared.snapshot,
        question: value,
        contentKind: requestContentKind ?? selectionContentKind,
        recognizedContent: selectionClassification?.content,
        recognitionConfidence: selectionClassification?.confidence,
        toolId,
        boardContext: {
          boardId: prepared.boardId,
          boardRevision: prepared.boardRevision,
          targets,
        },
        contextImage,
        // The panel says so whenever no part of the board is picked in it; a toolbar tool used without it makes no such choice.
        ...(targets.length === 0 && (boardTargetIds === undefined || selectionQuestionOpen) ? { handwritingOnly: true } : {}),
      });
      setSelectionQuestion("");
      setSelectionQuestionOpen(false);
      setPreparedSelection(null);
      setSelectedBoardTargetIds([]);
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法发送当前选区"));
    } finally {
      setSelectionRequestPending(false);
    }
  }, [setInkError,
    captureSelection,
    onAskInkSelection,
    preparedSelection,
    recordSelectionContext,
    selectedBoardTargetIds,
    selectionContentKind,
    selectionClassification,
    selectionQuestionOpen,
    selectionRequestPending,
  ]);

  const askSelectionByVoice = useCallback(async () => {
    if (!onVoiceInkSelection || selectionRequestPending) return;
    setSelectionRequestPending(true);
    try {
      const candidate = preparedSelection ?? await captureSelection();
      const prepared = recordSelectionContext(candidate);
      const targets = prepared.candidates.filter((candidate) =>
        selectedBoardTargetIds.includes(candidate.target_id),
      );
      const mounted = mountedRef.current;
      if (!mounted) throw new Error(tr("白板尚未就绪"));
      const contextImage = await selectionContextToPngFile(
        prepared.snapshot,
        mounted,
        targets,
      );
      await onVoiceInkSelection({
        snapshot: prepared.snapshot,
        contentKind: selectionContentKind,
        boardContext: {
          boardId: prepared.boardId,
          boardRevision: prepared.boardRevision,
          targets,
        },
        contextImage,
        ...(targets.length === 0 ? { handwritingOnly: true } : {}),
      });
      setSelectionQuestionOpen(false);
      setPreparedSelection(null);
      setSelectedBoardTargetIds([]);
      setInkError("");
    } catch (cause) {
      setInkError(cause instanceof Error ? cause.message : tr("无法针对当前选区开始语音提问"));
    } finally {
      setSelectionRequestPending(false);
    }
  }, [setInkError,
    captureSelection,
    onVoiceInkSelection,
    preparedSelection,
    recordSelectionContext,
    selectedBoardTargetIds,
    selectionContentKind,
    selectionRequestPending,
  ]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const mounted = mountInfiniteBoard(viewport, (id) => resolveAssetRef.current?.(id));
    // Android exposes native interfaces to every subframe. Only Web may run widget pages.
    mounted.view.setSandboxWidgetsEnabled(canEnableSandboxWidgets());
    (mounted.view as unknown as { setLocale?: (locale: string) => void }).setLocale?.(getLocale());
    // Taps on a card the learner works on (decision 0023): live only while that card's task is open.
    mounted.view.setCardTapHandler({
      live: (nodeId) => runtimeRef.current?.studentCardLive(nodeId) ?? false,
      tap: (nodeId, tap, input) => runtimeRef.current?.tapStudentCard(nodeId, tap, input) ?? { refused: "inert", message: "" },
      // A card slider's trades, animated one after another (0023 amendment 4).
      takeSteps: (nodeId) => runtimeRef.current?.takeStudentCardSteps(nodeId) ?? [],
    });
    const internalView = mounted.view as unknown as InternalInfiniteBoardView;
    // Automatic framing must not reduce teaching cards to an unreadable
    // thumbnail: large compositions are cropped instead. Meeting displays are
    // viewed from farther away and keep their own floor.
    const cameraFloor = () => viewportLayout(viewport).cameraFloor;
    mounted.view.setAutomaticCameraMinimumScale(cameraFloor());
    // Keep automatic close-ups near the teaching layout's reading scale so a
    // single diagram is never magnified until the rest of its row is cut off.
    mounted.view.setAutomaticCameraMaximumScale(teachingCameraCeiling());
    const originalFocusRects = internalView.focusRects?.bind(mounted.view);
    internalView.focusRects = (targetIds: string[], rects: WhiteboardRect[], board: unknown, ownTargets?: string[]) => {
      let resolvedRects = rects;
      const currentStepId = runtimeRef.current?.currentStepId;
      const currentTopic = currentStepId
        ? presentationTopicsRef.current.find((topic) =>
            topic.steps.some((step) => step.id === currentStepId))
        : presentationTopicsRef.current.find((topic) =>
            topic.steps.some(() =>
              targetIds.some((targetId) => topic.nodeIds?.includes(targetId))));
      if (currentTopic?.questionId) {
        const q = questionsRef.current.find((cand) => cand.id === currentTopic.questionId);
        if (q) {
          const qRect: WhiteboardRect | undefined = q.position
            ? {
                x: q.position.x,
                y: q.position.y,
                width: WHITEBOARD_QUESTION_CARD_WIDTH,
                height: QUESTION_CARD_COLLISION_HEIGHT,
              }
            : q.source?.bounds;
          if (qRect) {
            resolvedRects = [...rects, qRect];
          }
        }
      }
      originalFocusRects?.(targetIds, resolvedRects, board, ownTargets);
    };
    // A board mounted again keeps the session's speed (see the effect below).
    mounted.view.setPlaybackSpeed(runtimeRef.current?.playbackSpeed ?? 1);
    mountedRef.current = mounted;
    const reportCameraDecision = (decision: WhiteboardCameraDecision) => {
      if (!import.meta.env.DEV || import.meta.env.MODE === "test") return;
      console.debug("[learn-camera]", {
        action: decision.action,
        source: decision.request.source,
        key: decision.request.key,
        courseId: decision.request.courseId,
        rect: decision.request.rect,
        reason: decision.reason,
      });
    };
    const cameraController = new WhiteboardCameraController(
      (request) => {
        if (request.exact) {
          mounted.view.showWorldRect(request.rect, { ...request.exact, exclusive: true });
          return;
        }
        const courseFrame = request.source === "course-end"
          || request.source === "course-restore";
        // A card the learner works at natural size (OLL 0026): this one move has a floor of one unit a pixel.
        // Framed against the viewport's insets as they are now, so the kept edge lands just inside the chrome.
        const cardFrame = request.source === "card-task" && request.card
          ? naturalSizeCardFrame(request.card.rect, request.card.below, {
            width: viewport.clientWidth,
            height: viewport.clientHeight,
            insets: learningBoardInsets(viewport),
          }, request.card.align)
          : undefined;
        if (cardFrame) mounted.view.setAutomaticCameraMinimumScale(NATURAL_SIZE_CAMERA_FLOOR);
        let focusedViewport: ReturnType<typeof mounted.view.focusWorldRect>;
        try {
          focusedViewport = mounted.view.focusWorldRect(cardFrame ?? request.rect, {
            exclusive: true,
            framing: courseFrame ? "course" : "content",
            parts: cardFrame ? [cardFrame] : request.parts,
          });
        } finally {
          if (cardFrame) mounted.view.setAutomaticCameraMinimumScale(cameraFloor());
        }
        // A course region's persisted bounds are a placement footprint, not a
        // camera target. Remember the complete world area exposed by the final
        // course frame so the next course starts beyond that view instead of
        // appearing inside it. The completion effect still derives its camera
        // target from course-owned cards, so this footprint cannot zoom a
        // completed course back out later.
        if (courseFrame && focusedViewport) {
          onUpdateCourseRegionRef.current?.(request.courseId, {
            bounds: focusedViewport,
          });
        }
      },
      (callback) => window.requestAnimationFrame(callback),
      (frame) => window.cancelAnimationFrame(frame),
      reportCameraDecision,
      // A new question or an opened card task ends the learner's hold; the controller then frames it.
      { isHeld: () => mounted.view.isLearnerHeld(), release: () => { mounted.view.releaseLearnerHold(); } },
    );
    cameraControllerRef.current = cameraController;
    // North Star M1b: on a host that asks for it, the learner's pan, wheel, pinch or zoom control holds the camera.
    mounted.view.setLearnerHold(learnerCameraHoldRef.current);
    const unsubscribeLearnerHold = mounted.view.subscribeLearnerHold((held) => {
      learnerHeldRef.current = held;
      setLearnerHeld(held);
      if (held) cameraController.learnerTookCamera();
    });
    // The worksheet keeps its own world coordinates, which no card may take. It lies over the board's (there empty) card
    // layer, which would swallow its clicks, and under the learner's ink and everything mounted after it.
    const worksheetHost = viewport.ownerDocument.createElement("div");
    worksheetHost.className = "learning-worksheet-layer";
    worksheetHost.dataset.ollBoardWheel = "pass";
    const unmountWorksheetLayer = mounted.view.mountWorldLayer(worksheetHost);
    setWorksheetLayer({ host: worksheetHost, camera: mounted.view });
    const enhancementHost = viewport.ownerDocument.createElement("div");
    enhancementHost.className = "learning-selection-enhancement-layer";
    // Only actual cards exclude ink; this transparent host spans the world.
    enhancementHost.dataset.ollBoardWheel = "pass";
    const unmountEnhancementLayer =
      mounted.view.mountWorldLayer(enhancementHost);
    setEnhancementLayer(enhancementHost);
    // Lesson zones sit behind every card and take no pointer or ink input; nothing measures or stores them.
    const zoneHost = viewport.ownerDocument.createElement("div");
    zoneHost.className = "learning-lesson-zone-layer";
    zoneHost.setAttribute("aria-hidden", "true");
    const unmountZoneLayer = mounted.view.mountWorldLayer(zoneHost, { behind: true });
    setZoneLayer(zoneHost);
    inkActivityReportedRef.current = false;
    setInkAvailable(false);
    setInkSupportsColors(false);
    setInkState(emptyInkState);
    inkSelectionVersionRef.current = {
      documentVersion: 0,
      selectedCount: 0,
      selectionRevision: 0,
    };
    selectionSourceCheckVersionRef.current = null;
    let active = true;
    let ink: LearningInkRuntime | null = null;
    let inkDestroyed = false;
    let cancelInitialRead: (() => void) | undefined;
    // Register before the editor so a synthetic stroke ends before its camera
    // transform updates. No old screen point crosses a view change.
    let previousHandwritingCamera: CameraSnapshot["camera"] | undefined;
    const unsubscribeHandwritingCamera = mounted.view.subscribeCamera((camera) => {
      if (previousHandwritingCamera && (camera.panX !== previousHandwritingCamera.panX || camera.panY !== previousHandwritingCamera.panY || camera.scale !== previousHandwritingCamera.scale)) {
        handwritingInputRef.current?.viewChanged();
      }
      previousHandwritingCamera = camera;
    });

    let destroyAndroidInkDensity: (() => void) | null = null;
    let inkCameraGate: InkCameraGate<typeof mounted.view> | null = null;
    const destroyInk = () => {
      if (!ink || inkDestroyed) return;
      handwritingInputRef.current?.pause("tool");
      inkDestroyed = true;
      const previous = ink;
      // Strict Mode replaces the first editor before its read returns. OLL
      // drains reads during destroy, so abandon only a pristine initial load.
      // A failed load skips export and cannot overwrite the stored document.
      if (cancelInitialRead && previous.state.saved && previous.state.content_revision === 0 && inkInput(previous).idle) {
        cancelInitialRead();
      }
      cancelInitialRead = undefined;
      ink = null;
      worksheetTrackerRef.current?.destroy();
      worksheetTrackerRef.current = null;
      destroyAndroidInkDensity?.();
      destroyAndroidInkDensity = null;
      if (inkCameraGateRef.current === inkCameraGate) {
        inkCameraGateRef.current = null;
        inkEditorSurfaceHiddenRef.current = false;
      }
      inkCameraGate?.destroy();
      inkCameraGate = null;
      unsubscribeInkRef.current?.();
      unsubscribeInkRef.current = null;
      if (inkRuntimeRef.current === previous) {
        inkRuntimeRef.current = null;
        restoredInkRef.current = null;
      }
      const destruction = previous.destroy();
      closing.add(destruction);
      void destruction.then(() => closing.delete(destruction), () => {
        // A failed final save must still block exit.
      });
      if (mountedInkSheetRef.current) worksheetInkClosing(mountedInkSheetRef.current.key, destruction);
    };
    const mountInk = () => {
      const session = mountedInkSession.current = requestedInkSession.current;
      const mountedSheet = mountedInkSheetRef.current = worksheetInkSheetRef.current;
      if (!session) return;
      const sheet = mountedSheet?.sheet;
      inkDestroyed = false;
      const ledger: WorksheetInkLedger = new Map();
      // Where the pen writes. Off a worksheet, and with none on screen, that is anywhere.
      let editorSurfaceHidden = false;
      const inkZones = ({ camera, viewport: bounds }: CameraSnapshot) => {
        if (sheet) return worksheetInkZones(sheet, camera, bounds);
        const beside = worksheetSheetRef.current;
        return beside ? inkZonesBeside(beside, camera, bounds) : null;
      };
      inkCameraGate = createInkCameraGate(mounted.view);
      const storageKey = mountedSheet ? mountedSheet.key : `octos-learning-ink:v1:${session}`;
      const store = sheet ? worksheetInkStore(indexedInkStore, ledger) : inkStore;
      const current = ink = mountInkRuntime({
        board: inkCameraGate.editorBoard,
        viewport,
        storageKey,
        store: {
          ...store,
          load(key) {
            if (key !== storageKey) return store.load(key);
            return new Promise((resolve, reject) => {
              cancelInitialRead = () => reject(new DOMException("Editor closed", "AbortError"));
              Promise.resolve(store.load(key)).then(resolve, reject);
            });
          },
        },
        documentId: sheet ? worksheetInkDocumentId(sheet) : `learning-session:${session}:student-ink`,
        locale: getLocale(),
        inkZones,
        // OLL also checks tool, pointer activity, native capture and settlement.
        deferHiddenEditorRender: () => editorSurfaceHidden,
        touchMarqueeActivation:
          import.meta.env.MODE === "android" ? "direct" : "hold",
      }) as LearningInkRuntime;
      const isCurrent = () => active && ink === current;
      // Before the Android mirror, which then reads the ink through the tracker.
      if (sheet) {
        worksheetTrackerRef.current = trackWorksheetInk({
          ink: current as unknown as InkRuntime, view: mounted.view, viewport, worksheet: sheet, ledger,
          onActiveItem: (itemId) => worksheetControllerRef.current?.activate(itemId),
          onAnswered: (itemIds) => setWorksheetAnswered((known) => known.join() === itemIds.join() ? known : itemIds),
        });
      }
      if (import.meta.env.MODE === "android") {
        const androidInkDensity = configureAndroidInkDynamicDensity(
          current,
          viewport,
          inkCameraGate.liveCameraSource,
        );
        destroyAndroidInkDensity = androidInkDensity.destroy;
        editorSurfaceHidden = androidInkDensity.usesVectorMirror;
      }
      inkCameraGateRef.current = inkCameraGate;
      inkEditorSurfaceHiddenRef.current = editorSurfaceHidden;
      inkCameraGate.setSuspended(inkCameraPolicyRef.current.suspended);
      inkCameraGate.setEditorSyncDeferred(
        editorSurfaceHidden && inkCameraPolicyRef.current.navigating,
      );
      inkRuntimeRef.current = current;
      current.setPenWidth?.(inkPenWidthRef.current);
      current.setMode("navigate");
      setInkSupportsColors(
        typeof current.setPenColor === "function" &&
        typeof current.setSelectionColor === "function",
      );
      unsubscribeInkRef.current = current.subscribe((state) => {
        if (!isCurrent()) return;
        const next = normalizeInkState(state);
        const previous = inkSelectionVersionRef.current;
        if (
          previous.documentVersion !== next.document_version
          || previous.selectedCount !== next.selected_count
          || previous.selectionRevision !== next.selection_revision
        ) {
          setSelectionQuestionOpen(false);
          setPreparedSelection(null);
          setSelectedBoardTargetIds([]);
          if (
            previous.selectedCount !== next.selected_count
            || previous.selectionRevision !== next.selection_revision
          ) {
            setSelectionClassification(null);
            setSelectionClassificationStatus("idle");
            setSelectionContentKind("unknown");
          }
        }
        inkSelectionVersionRef.current = {
          documentVersion: next.document_version,
          selectedCount: next.selected_count,
          selectionRevision: next.selection_revision,
        };
        setInkState(next);
        if (
          next.component_count > 0
          && next.saved
          && !inkActivityReportedRef.current
        ) {
          inkActivityReportedRef.current = true;
          onInkActivityRef.current?.();
        }
      });
      setInkError("");
      setInkRestoreFailed(false);
      void current.ready.then(
        () => {
          if (!isCurrent() || inkDestroyed) return;
          cancelInitialRead = undefined;
          restoredInkRef.current = current;
          // The subscription can observe both the empty editor and the
          // restored SVG while `ready` is pending. Treat the final restored
          // version as the baseline: hydration is not a learner erase.
          selectionSourceCheckVersionRef.current =
            inkSelectionVersionRef.current.documentVersion;
          setInkAvailable(true);
          // A worksheet is there to be written on.
          if (sheet && !runtimeRef.current?.playing) current.setMode("draw");
        },
        (cause) => {
          if (!isCurrent()) return;
          setInkAvailable(false);
          setInkRestoreFailed(true);
          setInkSupportsColors(false);
          setInkError(cause instanceof Error ? cause.message : tr("笔迹功能加载失败"));
          destroyInk();
        },
      );
    };
    try {
      mounted.view.setViewportInsets(learningBoardInsets(viewport));
      const variableInput: Parameters<typeof mounted.view.setVariableInputHandler>[0] = (alias, value, event) => {
        if (event.phase === "start") {
          return runtimeRef.current?.handleStudentVariableInput(alias, value, event);
        }
        if (!event.operation_id || runtimeRef.current?.isVariableOperationActive?.(event.operation_id) === false) return;
        if (event.phase === "update") {
          pendingBoardVariableUpdatesRef.current.set(alias, { value, event });
          if (boardVariableUpdateFrameRef.current === null) {
            boardVariableUpdateFrameRef.current = window.requestAnimationFrame(
              flushBoardVariableUpdates,
            );
          }
          return;
        }
        const pending = pendingBoardVariableUpdatesRef.current.get(alias);
        pendingBoardVariableUpdatesRef.current.delete(alias);
        if (
          pendingBoardVariableUpdatesRef.current.size === 0
          && boardVariableUpdateFrameRef.current !== null
        ) {
          window.cancelAnimationFrame(boardVariableUpdateFrameRef.current);
          boardVariableUpdateFrameRef.current = null;
        }
        return runtimeRef.current?.handleStudentVariableInput(
          alias,
          snapValueToActiveTask(
            runtimeRef.current,
            alias,
            pending?.value ?? value,
            geometryTaskSnapDistance(
              viewport,
              runtimeRef.current,
              alias,
            ),
            "geometry_point",
          ),
          event,
        );
      };
      mounted.view.setVariableInputHandler(variableInput);
      cancelBoardDrag.current = () => {
        // Detaching ends the view's drag with a synthetic commit. Discard it.
        mounted.view.setVariableInputHandler(() => undefined);
        mounted.view.setVariableInputHandler(undefined);
        mounted.view.setVariableInputHandler(variableInput);
      };
      mounted.view.setScene3dInputHandler((nodeId, view, event) => {
        const result = runtimeRef.current?.handleStudentScene3dInput(
          nodeId,
          view,
          event,
        );
        return typeof result === "string" ? result : undefined;
      });
      mountInk();
    } catch (cause) {
      setInkAvailable(false);
      setInkSupportsColors(false);
      setInkError(cause instanceof Error ? cause.message : tr("笔迹功能加载失败"));
      destroyInk();
    }
    // Ink subscribers read camera/layout first; switch graph layers afterwards.
    const mountCoursePreview = () => import.meta.env.MODE === "android"
      ? configureAndroidCoursePreview(viewport, mounted.view, () => !runtimeRef.current?.playing)
      : null;
    let androidCoursePreview = mountCoursePreview();
    // The worksheet's ink and the board's take turns on one mounted board, so the camera and the lessons stay. Only
    // one ink runtime exists at a time: the APK's native ink reports to a single one.
    remountInkRef.current = () => {
      destroyInk();
      androidCoursePreview?.destroy();
      inkActivityReportedRef.current = false;
      inkMergeAttemptRef.current = null;
      observedReplay.current = null;
      setInkSupportsColors(false);
      setPreparedSelection(null);
      setSelectionQuestionOpen(false);
      setInkAvailable(false);
      setInkState(emptyInkState);
      inkSelectionVersionRef.current = { documentVersion: 0, selectedCount: 0, selectionRevision: 0 };
      selectionSourceCheckVersionRef.current = null;
      try { mountInk(); } catch (cause) {
        setInkError(cause instanceof Error ? cause.message : tr("笔迹功能加载失败"));
        destroyInk();
      }
      androidCoursePreview = mountCoursePreview();
    };
    return () => {
      active = false;
      remountInkRef.current = null;
      unsubscribeHandwritingCamera();
      unsubscribeLearnerHold();
      learnerHeldRef.current = false;
      setLearnerHeld(false);
      cameraController.destroy();
      if (cameraControllerRef.current === cameraController) {
        cameraControllerRef.current = null;
      }
      setEnhancementLayer(null);
      unmountEnhancementLayer();
      setZoneLayer(null);
      unmountZoneLayer();
      setWorksheetLayer(null);
      unmountWorksheetLayer();
      mountedRef.current = null;
      cancelVariableGesture();
      cancelBoardDrag.current = null;
      destroyInk();
      androidCoursePreview?.destroy();
      mounted.destroy();
    };
  }, [cancelVariableGesture, closing, flushBoardVariableUpdates, handwritingInputRef, inkStore]);

  // Replay owns a fresh editor and undo stack, but keeps the board, its
  // camera and measured cards. Change both document inputs atomically.
  useLayoutEffect(() => {
    if (mountedInkSession.current !== inkSessionId ||
        mountedInkSheetRef.current?.key !== worksheetInkSheetRef.current?.key) {
      remountInkRef.current?.();
    } else {
      inkRuntimeRef.current?.refreshInkZones?.();
    }
  }, [inkSessionId, worksheetInkActive, worksheetSheet]);

  // The board animates a tap card's demonstration step as long as the session gives it (OLL #129: 2,000 ms of motion
  // and 600 ms held, both divided by the speed), so it takes the session's speed too, the fast start's included.
  const playbackSpeed = runtime?.playbackSpeed ?? 1;
  useLayoutEffect(() => {
    mountedRef.current?.view.setPlaybackSpeed(playbackSpeed);
  }, [playbackSpeed]);

  useEffect(() => {
    mountedRef.current?.view.setTeachingSteps(plannedControls === null ? "projection-error" : plannedSteps ?? []);
  }, [enhancementLayer, plannedSteps, plannedControls]);

  useEffect(() => {
    const mounted = mountedRef.current;
    if (!mounted) return;
    const { view } = mounted;
    view.setRegionLayouts(regionLayoutConstraints);
    const nextRegionBounds = view.getRegionBoundsMap();
    setRuntimeRegionBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextRegionBounds)
        ? current
        : nextRegionBounds);
    const nextAttachmentBounds = view.getAttachmentBoundsMap();
    setRuntimeAttachmentBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextAttachmentBounds)
        ? current
        : nextAttachmentBounds);
    const nextVisualBounds = measureVisualRegionBounds(
      runtimeRef.current?.board ?? null,
      mounted.elements.nodes,
    );
    setRuntimeVisualRegionBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextVisualBounds)
        ? current
        : nextVisualBounds);
    const nextZoneItems = measureZoneItems(runtimeRef.current?.board ?? null, mounted.elements);
    setRuntimeZoneItems((current) =>
      JSON.stringify(current) === JSON.stringify(nextZoneItems) ? current : nextZoneItems);
    const nextNodeBounds = measureBoardNodeBounds(mounted.elements.nodes);
    setRuntimeNodeBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextNodeBounds)
        ? current
        : nextNodeBounds);
  }, [enhancementLayer, regionLayoutConstraints]);

  useEffect(() => {
    mountedRef.current?.view.setPresentation?.(presentation);
  }, [enhancementLayer, presentation]);

  // The question cards a lesson zone takes in, where they are drawn now: measured once they are laid out, and again
  // whenever one changes size (a question card that opens or closes).
  useEffect(() => {
    if (!enhancementLayer || presentation !== "stage") return;
    const measure = () => {
      const next: Record<string, WhiteboardRect> = {};
      for (const element of enhancementLayer.querySelectorAll<HTMLElement>("[data-question-id]")) {
        const x = Number.parseFloat(element.style.left);
        const y = Number.parseFloat(element.style.top);
        const id = element.dataset.questionId;
        if (!id || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        next[id] = { x, y, width: element.offsetWidth || WHITEBOARD_QUESTION_CARD_WIDTH, height: element.offsetHeight || 130 };
      }
      setQuestionCardRects((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    const frame = window.requestAnimationFrame(measure);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    for (const element of enhancementLayer.querySelectorAll<HTMLElement>("[data-question-id]")) observer?.observe(element);
    return () => { window.cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [enhancementLayer, presentation, questions, runtimeRegionBounds, lessonLoadingPosition]);

  useEffect(() => {
    if (!inkSessionId || !inkMergeSourceSessionId) {
      observedReplay.current = null;
      return;
    }
    // A recovered checkpoint may already be final. Only a fresh Replay
    // needs a transition out of the preceding lesson's settled state.
    if (recoveringInk || runtime?.playing || runtime?.deliverySettled === false) {
      observedReplay.current = { source: inkMergeSourceSessionId, target: inkSessionId };
    }
  }, [
    inkMergeSourceSessionId,
    inkSessionId,
    recoveringInk,
    runtime?.deliverySettled,
    runtime?.playing,
  ]);

  useEffect(() => {
    const ink = inkRuntimeRef.current;
    if (
      !ink ||
      !inkAvailable ||
      worksheetInkActive ||
      !inkSessionId ||
      !inkMergeSourceSessionId ||
      observedReplay.current?.source !== inkMergeSourceSessionId ||
      observedReplay.current.target !== inkSessionId ||
      !runtime?.deliverySettled ||
      runtime.playing
    ) return;
    const mergeKey = `${inkSessionId}\u0000${inkMergeSourceSessionId}`;
    if (inkMergeAttemptRef.current === mergeKey) return;
    inkMergeAttemptRef.current = mergeKey;
    // The outgoing document may still be flushing its final stroke.
    const restoration = Promise.all(closing).then(async () => {
      if (inkRuntimeRef.current !== ink) return;
      const merge = async (source: string) => {
        await ink.mergeSavedDocument(
          `octos-learning-ink:v1:${source}`,
          `learning-session:${source}:student-ink`,
        );
      };
      if (mergeInkSources) await mergeInkSources(inkSessionId, merge);
      else await merge(inkMergeSourceSessionId);
    }).then(
      () => {
        if (inkRuntimeRef.current !== ink) return;
        setInkError("");
        onInkMergeComplete?.(inkMergeSourceSessionId, inkSessionId);
      },
      (cause) => {
        if (inkRuntimeRef.current !== ink) return;
        setInkError(cause instanceof Error
          ? cause.message
          : tr("上一遍笔迹暂时无法恢复"));
        // Keep the merge source pending on failure; never mark it recovered.
      },
    );
    // The editor can finish closing before its import receipt commits.
    if (mergeInkSources) {
      closing.add(restoration);
      void restoration.finally(() => closing.delete(restoration));
    }
  }, [
    closing,
    inkAvailable,
    inkMergeSourceSessionId,
    inkSessionId,
    mergeInkSources,
    onInkMergeComplete,
    runtime?.deliverySettled,
    runtime?.playing,
    worksheetInkActive,
  ]);

  useEffect(() => {
    const activeRuntime = runtimeRef.current;
    if (!activeRuntime) return;
    const mounted = mountedRef.current;
    const view = mounted?.view;
    const attentionTargets = activeRuntime.attentionTargets;
    const attentionKey = attentionTargets.length > 0
      ? `${activeRuntime.currentOperation?.operation_id ?? activeRuntime.cursor}\u0000${attentionTargets.join("\u0000")}`
      : "";
    const attentionChanged = attentionKey !== renderedAttentionRef.current;
    const boardFocus = activeRuntime.board?.focus ?? [];
    const renderedFocus = renderedFocusRef.current;
    const focusChanged =
      boardFocus.length !== renderedFocus.length ||
      boardFocus.some((target, index) => target !== renderedFocus[index]);
    const atPlaybackBoundary =
      activeRuntime.currentOperation?.type === "beat.end" ||
      activeRuntime.currentOperation?.type === "step.commit";
    const actionOperation = activeRuntime.currentOperation?.action?.op;
    // One camera semantics for every lesson, live or packaged: a new Beat
    // recomposes to its own targets.
    const compositionKey = `${activeRuntime.currentBeatId ?? ""}\u0000${activeRuntime.compositionTargets.join("\u0000")}`;
    const compositionChanged = compositionKey !== renderedCompositionRef.current;
    const compositionContentChanged =
      actionOperation === "board.create" ||
      actionOperation === "board.revise" ||
      actionOperation === "board.emphasize" ||
      actionOperation === "board.group" ||
      actionOperation === "board.connect";
    const compositionOperationChanged =
      compositionContentChanged &&
      activeRuntime.cursor !== renderedCompositionCursorRef.current;
    const teachingTopic = activeRuntime.outline.find((candidate) =>
      candidate.steps.some((step) => step.id === activeRuntime.currentStepId));
    const teachingCourseId = teachingTopic
      ? teachingTopic.questionId ?? teachingTopic.id
      : undefined;
    const teachingRegionId = teachingTopic
      ? runtimeRegionIdForTopic(teachingTopic.id)
      : undefined;
    const teachingFocusAllowed = cameraControllerRef.current
      ?.allowsTeachingFocus(teachingCourseId) ?? true;
    if (view) {
      // Session snapshots can be new objects on a play-state change. Only
      // compare static cards by value. Interactive cards also read live inputs.
      const previous = lastProjection.current?.view === view ? lastProjection.current : null;
      const { board, currentOperation, scene3dViews, compositionTargets, stepContextTargets } = activeRuntime;
      const interactive = board && Object.values(board.nodes).some(node =>
        node.kind !== "text" && node.kind !== "math" && node.kind !== "note");
      const inputs = interactive ? "" : JSON.stringify([
        board, currentOperation, scene3dViews, teachingRegionId, compositionTargets, stepContextTargets,
      ]);
      const spotlight = JSON.stringify(stageSpotlightIds);
      const takeaways = JSON.stringify(stageTakeawayIds);
      const changed = !inputs || inputs !== previous?.inputs;
      if (changed) {
        view.setScene3dViews(scene3dViews);
        view.setActiveRegion(teachingRegionId);
        view.setBeatTargets(compositionTargets, stepContextTargets);
      }
      if (previous?.spotlight !== spotlight) view.setSpotlight?.(stageSpotlightIds);
      if (previous?.takeaways !== takeaways) view.setTakeaways?.(stageTakeawayIds);
      if (changed) view.render(board, currentOperation);
      lastProjection.current = { view, inputs, spotlight, takeaways };
    }
    const renderedCourseNodeIds = new Set(Array.from(
      mounted?.elements.nodes.querySelectorAll<HTMLElement>(
        ".board-node[data-id]",
      ) ?? [],
    ).flatMap((element) => element.dataset.id ? [element.dataset.id] : []));
    if (
      teachingTopic?.questionId
      && courseHasRenderedBoardNode(
        activeRuntime.board,
        teachingTopic.nodeIds,
        teachingRegionId ?? "__legacy__",
        renderedCourseNodeIds,
      )
    ) {
      onCourseRendered?.({
        turnId: teachingTopic.questionId,
        ...(activeRuntime.currentBeatId
          ? { beatId: activeRuntime.currentBeatId }
          : {}),
        operationType: activeRuntime.currentOperation?.type ?? "projection",
        cursor: activeRuntime.cursor,
      });
    }
    // Card bounds only move with the layout. A slider frame that reused the
    // previous layout would otherwise read card sizes right after the board
    // repainted and force another browser layout. Older Runtimes without the
    // revision always measure.
    const layoutRevision = (view as { layoutRevision?: number } | undefined)?.layoutRevision;
    const renderedBounds = renderedBoundsRef.current;
    const boundsStale = layoutRevision === undefined
      || !renderedBounds
      || renderedBounds.view !== view
      || renderedBounds.revision !== layoutRevision
      || renderedBounds.board !== activeRuntime.board?.board_id;
    renderedBoundsRef.current = { view, revision: layoutRevision, board: activeRuntime.board?.board_id };
    if (boundsStale) {
    const nextRegionBounds = view?.getRegionBoundsMap() ?? {};
    setRuntimeRegionBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextRegionBounds)
        ? current
        : nextRegionBounds);
    const nextAttachmentBounds = view?.getAttachmentBoundsMap() ?? {};
    setRuntimeAttachmentBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextAttachmentBounds)
        ? current
        : nextAttachmentBounds);
    const nextVisualBounds = mounted
      ? measureVisualRegionBounds(activeRuntime.board, mounted.elements.nodes)
      : {};
    setRuntimeVisualRegionBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextVisualBounds)
        ? current
        : nextVisualBounds);
    const nextZoneItems = mounted
      ? measureZoneItems(activeRuntime.board, mounted.elements)
      : [];
    setRuntimeZoneItems((current) =>
      JSON.stringify(current) === JSON.stringify(nextZoneItems) ? current : nextZoneItems);
    const nextNodeBounds = mounted
      ? measureBoardNodeBounds(mounted.elements.nodes)
      : [];
    setRuntimeNodeBounds((current) =>
      JSON.stringify(current) === JSON.stringify(nextNodeBounds)
        ? current
        : nextNodeBounds);
    }
    const viewport = viewportRef.current;
    if (viewport) ensureScene3dInteractionHints(viewport);
    const variableAnimationActive = Boolean(activeRuntime.activeVariableAnimation);
    const hostFocus = planHostTeachingFocus({
      teachingFocusAllowed,
      attentionTargets,
      attentionChanged,
      compositionTargets: activeRuntime.compositionTargets,
      compositionChanged,
      compositionOperationChanged,
      atPlaybackBoundary,
      boardFocus,
      focusChanged,
      variableAnimationActive,
      variableAnimationEnded: renderedAnimationActiveRef.current && !variableAnimationActive,
    });
    if (hostFocus) view?.focusTargets(hostFocus.targets);
    renderedAttentionRef.current = attentionKey;
    renderedFocusRef.current = [...boardFocus];
    // A Beat names its targets before it creates them. Until one exists the
    // composition request frames nothing, so it stays pending; otherwise a
    // skip to the next Beat, which applies the creation in the same batch as
    // the Beat end, would never frame the new card.
    if (
      activeRuntime.compositionTargets.length === 0
      || compositionTargetsRendered(activeRuntime.board, activeRuntime.compositionTargets)
    ) {
      renderedCompositionRef.current = compositionKey;
    }
    renderedCompositionCursorRef.current = activeRuntime.cursor;
    renderedAnimationActiveRef.current = variableAnimationActive;
  }, [
    stageSpotlightIds,
    stageTakeawayIds,
    runtime?.stepContextTargets,
    runtime?.attentionTargets,
    runtime?.activeVariableAnimation,
    runtime?.board,
    runtime?.compositionTargets,
    runtime?.currentOperation,
    runtime?.currentBeatId,
    runtime?.cursor,
    runtime?.scene3dViews,
    onCourseRendered,
    runtimeRegionIdForTopic,
  ]);

  // Read after both OLL and the host have framed this projection. A resize or a
  // learner pan can change which stage visuals fit without advancing playback.
  useEffect(() => {
    const view = mountedRef.current?.view;
    if (!view || !spotlightBoard || !hasWidget) return;
    const topicId = spotlightOutline?.find(topic => topic.steps.some(step => step.id === spotlightStepId))?.id;
    const stageView = view as unknown as StageCameraView;
    return view.subscribeCamera(camera => view.setSpotlight?.(withFramedStageWidgets(
      stageSpotlightIds, framedStageVisuals(stageView, camera, stageSpotlightIds), spotlightBoard, zoneOwnerOf, topicId,
    )));
  }, [stageSpotlightIds, spotlightBoard, spotlightOutline, spotlightStepId, zoneOwnerOf, hasWidget]);

  // Other lessons' docked cards recede with their lessons while the spotlight dims something (North Star M1b,
  // docked-dimming.ts). Read after the board effects above have set the spotlight in this commit.
  const dockedTeachingTopic = spotlightOutline?.find((topic) => topic.steps.some((step) => step.id === spotlightStepId));
  const dockedTeachingCourseId = dockedTeachingTopic ? dockedTeachingTopic.questionId ?? dockedTeachingTopic.id : undefined;
  const [dockedKeptCourse, setDockedKeptCourse] = useState<string | null>(null);
  useEffect(() => {
    const view = mountedRef.current?.view;
    setDockedKeptCourse(dockedCardsKeptCourse({
      presentation,
      spotlightStates: view?.getSpotlightStates?.(),
      teachingCourseId: dockedTeachingCourseId,
    }));
  }, [stageSpotlightIds, presentation, dockedTeachingCourseId, spotlightBoard]);

  useEffect(() => {
    if (!enhancementLayer || !onUpdateCourseRegion || courseRegions.length === 0) {
      return;
    }
    const measurementKey = JSON.stringify({
      courses: courseRegions.map((region) => ({
        id: region.id,
        origin: region.origin,
      })),
      topics: runtime?.outline.map((topic) => ({
        id: topic.id,
        questionId: topic.questionId,
      })),
      runtimeRegionBounds,
      presentations: coursePresentations.map((presentation) => ({
        topicId: presentation.topic.id,
        controls: presentation.controls.map((control) => control.alias),
        tasks: presentation.tasks.map((task) => ({
          id: task.task_id,
          status: task.status,
          attempts: task.attempts.length,
          hint: task.current_hint,
        })),
        controlsPosition: presentation.controlsPosition,
        tasksPosition: presentation.tasksPosition,
      })),
    });
    if (measuredCourseBoundsKeyRef.current === measurementKey) return;
    measuredCourseBoundsKeyRef.current = measurementKey;
    const frame = window.requestAnimationFrame(() => {
      const worldElements = [
        ...enhancementLayer.querySelectorAll<HTMLElement>([
          "[data-question-id]",
          "[data-loading-id]",
          "[data-course-controls-id]",
          "[data-course-tasks-id]",
        ].join(",")),
      ];
      for (const region of courseRegions) {
        const topic = runtime?.outline.find((candidate) =>
          candidate.questionId === region.questionId);
        const rects: WhiteboardRect[] = [];
        const runtimeRegionId = topic
          ? runtimeRegionIdForTopic(topic.id)
          : undefined;
        if (runtimeRegionId && runtimeRegionBounds[runtimeRegionId]) {
          rects.push(runtimeRegionBounds[runtimeRegionId]!);
        }
        for (const element of worldElements) {
          const belongs = element.dataset.questionId === region.questionId
            || element.dataset.loadingId === region.questionId
            || element.dataset.courseControlsId === region.id
            || element.dataset.courseTasksId === region.id;
          if (!belongs) continue;
          const bounds = renderedWorldRect(element);
          if (bounds) rects.push(bounds);
        }
        const bounds = unionWhiteboardRects(rects);
        onUpdateCourseRegion(region.id, {
          ...(runtimeRegionId ? { runtimeRegionId } : {}),
          ...(bounds ? { bounds } : {}),
        });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    courseRegions,
    enhancementLayer,
    onUpdateCourseRegion,
    runtime?.outline,
    runtimeRegionBounds,
    runtimeRegionIdForTopic,
    coursePresentations,
  ]);

  useEffect(() => {
    const pendingCourseId = pendingCourseQuestion?.id
      ?? (loadingState?.kind === "lesson" ? loadingStateId : undefined);
    if (pendingCourseId) {
      coursesObservedInProgressRef.current.add(pendingCourseId);
    }

    const inferredTopic = presentationTopics.find((candidate) =>
      candidate.steps.some((step) => step.id === runtime?.currentStepId))
      ?? presentationTopics.at(-1);
    const requestedTopic = playbackCourseTarget
      ? presentationTopics.find((candidate) =>
          (candidate.questionId ?? candidate.id)
            === playbackCourseTarget.courseId)
      : undefined;
    const requestedTopicIsCurrent = requestedTopic
      ? !runtime?.currentStepId
        || requestedTopic.steps.some((step) => step.id === runtime.currentStepId)
      : false;
    const topic = requestedTopicIsCurrent ? requestedTopic : inferredTopic;
    if (!runtime || !topic) return;
    const courseId = topic.questionId ?? topic.id;
    // While a new composer turn is being prepared, the Runtime still ends in
    // the previous topic. Do not mistake that restored predecessor for the
    // course that is currently in progress.
    if (pendingCourseId && pendingCourseId !== courseId) return;
    const targetTopicEndCursor = topic.steps.at(-1)?.end_cursor;
    const reachedTargetTopicEnd = typeof targetTopicEndCursor === "number"
      && runtime.cursor >= targetTopicEndCursor
      && !runtime.playing;
    const reachedCourseEnd = runtime.deliverySettled
      && (runtime.waiting || runtime.completed || reachedTargetTopicEnd);
    if (!reachedCourseEnd) {
      adoptOverviewRef.current = false;
      overviewBeforeRef.current = "";
      if (automaticOverviewRef.current === courseId) {
        automaticOverviewRef.current = null;
        lastOverviewFrameRef.current = "";
      }
      const currentStepBelongsToCourse = Boolean(
        runtime.currentStepId
        && topic.steps.some((step) => step.id === runtime.currentStepId),
      );
      // Appending a new course briefly publishes its outline before the
      // player has entered that course's first Step. Keep the camera on the
      // new question/loading area during that hand-off; otherwise the last
      // focus operation from the previous course becomes visible for one
      // frame before the new course starts.
      if (!currentStepBelongsToCourse) return;
      // A restored lesson can briefly report delivery as unsettled while the
      // host hydrates it. Wait for hydration before choosing the last course;
      // otherwise the initial partial board can produce the wrong footprint.
      if (!runtime.completed) {
        const runtimeRegionId = runtimeRegionIdForTopic(topic.id);
        const renderedNodeIds = new Set(Array.from(
          viewportRef.current?.querySelectorAll<HTMLElement>(
            ".board-node[data-id]",
          ) ?? [],
        ).flatMap((element) => element.dataset.id ? [element.dataset.id] : []));
        if (!courseHasRenderedBoardNode(
          runtime.board,
          topic.nodeIds,
          runtimeRegionId,
          renderedNodeIds,
        )) return;
        const cameraController = cameraControllerRef.current;
        if (cameraController && !cameraController.canActivateCourse(courseId)) {
          return;
        }
        const enteredLoadingCourse = cameraController
          ?.markCourseActive(courseId) ?? false;
        if (
          enteredLoadingCourse
          || !coursesObservedInProgressRef.current.has(courseId)
        ) {
          mountedRef.current?.view.releaseHostCamera();
        }
        coursesObservedInProgressRef.current.add(courseId);
      }
      return;
    }
    const observedInProgress = coursesObservedInProgressRef.current.has(courseId);
    const overviewSource = courseOverviewSource({
      completed: Boolean(runtime.completed),
      observedInProgress,
      framedByOverview: automaticOverviewRef.current === courseId,
      restored: restoredCourseFocusRef.current === courseId,
      pendingCourse: Boolean(pendingCourseId),
    });
    if (!overviewSource) return;
    const restoringLastCourse = overviewSource === "course-restore";
    // The learner works a card held up close at natural size (OLL 0026): the overview waits until they are done.
    if (cameraControllerRef.current?.holdsCardFrame(courseId)) return;
    if (exploringRef.current) return;

    const frame = window.requestAnimationFrame(() => {
      const view = mountedRef.current?.view;
      const viewport = viewportRef.current;
      if (!view || !viewport) return;
      if (!observedInProgress && (learnerHeldRef.current || viewport.classList.contains("manual-navigation"))) return;
      // Every slider frame re-runs this effect (`runtime` changes), and
      // measuring all cards reads their size right after the board repainted.
      // When nothing that moves geometry changed since this overview was last
      // found already framed, skip the measurement. Runtimes without a layout
      // revision always measure.
      const layoutRevision = (view as { layoutRevision?: number }).layoutRevision;
      const overviewInputsKey = layoutRevision === undefined ? undefined
        : `${courseId}|${layoutRevision}|${courseGeometryRevision}|${observedInProgress}|${JSON.stringify(teachingViewport)}`;
      if (overviewInputsKey && lastOverviewInputsRef.current === overviewInputsKey) return;
      const region = topic.questionId
        ? courseRegionByQuestion.get(topic.questionId)
        : undefined;
      const runtimeRegionId = runtimeRegionIdForTopic(topic.id);
      const rects: WhiteboardRect[] = [];
      const explicitlyOwnedNodeIds = topic.nodeIds ?? [];
      const currentCourseNodeIds = new Set(explicitlyOwnedNodeIds.length > 0
        ? explicitlyOwnedNodeIds
        : Object.values(runtime.board?.nodes ?? {})
            .filter((node) => node.region_id === runtimeRegionId)
            .map((node) => node.id));
      for (const element of viewport.querySelectorAll<HTMLElement>(
        ".board-node[data-id]",
      )) {
        if (!element.dataset.id || !currentCourseNodeIds.has(element.dataset.id)) {
          continue;
        }
        const bounds = renderedWorldRect(element);
        if (bounds) rects.push(bounds);
      }
      const latestRegionBounds = view.getRegionBoundsMap();
      const latestRuntimeBounds = latestRegionBounds[runtimeRegionId]
        ?? (presentationTopics.length === 1
          ? latestRegionBounds.__legacy__
          : undefined);
      // New multi-course sessions have explicit region ownership on every
      // lesson node. Prefer those currently rendered nodes over the persisted
      // monotonically-growing placement footprint: the latter is useful for
      // keeping future courses apart, but it is not a camera target and may
      // contain space reserved earlier in the session.
      if (currentCourseNodeIds.size === 0 && latestRuntimeBounds) {
        rects.push(latestRuntimeBounds);
      }

      if (enhancementLayer) {
        for (const element of enhancementLayer.querySelectorAll<HTMLElement>([
          "[data-question-id]",
          "[data-loading-id]",
          "[data-course-controls-id]",
          "[data-course-tasks-id]",
          "[data-course-reflection-id]",
        ].join(","))) {
          const belongsToCourse = element.dataset.questionId === topic.questionId
            || element.dataset.loadingId === topic.questionId
            || element.dataset.courseControlsId === courseId
            || element.dataset.courseTasksId === courseId
            || element.dataset.courseReflectionId === courseId;
          if (!belongsToCourse) continue;
          const bounds = renderedWorldRect(element);
          if (bounds) rects.push(bounds);
        }
      }

      if (rects.length === 0 && region?.bounds) rects.push(region.bounds);

      const bounds = unionWhiteboardRects(rects);
      if (!bounds) return;
      const signature = JSON.stringify([courseId, bounds, teachingViewport]);
      if (lastOverviewFrameRef.current === signature || overviewBeforeRef.current === signature || adoptOverviewRef.current) {
        adoptOverviewRef.current = false;
        lastOverviewFrameRef.current = signature;
        lastOverviewInputsRef.current = overviewInputsKey;
        return;
      }
      const sequence = ++overviewFrameSequenceRef.current;
      const accepted = cameraControllerRef.current?.request({
        source: restoringLastCourse ? "course-restore" : "course-end",
        key: restoringLastCourse
          ? `course-restore:${courseId}:${sequence}`
          : `course-end:${courseId}:${playbackCourseTarget?.sequence
            ?? runtime.cursor}:${sequence}`,
        courseId,
        rect: bounds,
        parts: rects,
      });
      // Held back while the learner holds the camera (North Star M1b): nothing is recorded, so the overview is asked
      // for whole on "back to the lesson" (the controller keeps it) and the course still counts as seen playing.
      if (!accepted && (learnerHeldRef.current || cameraControllerRef.current?.isOnWorksheet())) return;
      if (accepted) {
        viewport.classList.remove("manual-navigation");
        lastOverviewFrameRef.current = signature;
        overviewBeforeRef.current = "";
        automaticOverviewRef.current = courseId;
      }
      if (restoringLastCourse) restoredCourseFocusRef.current = courseId;
      coursesObservedInProgressRef.current.delete(courseId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    courseRegionByQuestion,
    enhancementLayer,
    exploreVisits,
    loadingState?.kind,
    loadingStateId,
    pendingCourseQuestion?.id,
    playbackCourseTarget,
    presentationTopics,
    runtime,
    runtimeRegionIdForTopic,
    courseGeometryRevision,
    teachingViewport,
  ]);

  useLayoutEffect(() => {
    if (availableTaskKeysSeededRef.current) return;
    availableTaskKeysRef.current = new Set(coursePresentations.flatMap((presentation) =>
      presentation.tasks.map((task) =>
        `${presentation.topic.id}\u0000${task.task_id}`)));
    availableTaskKeysSeededRef.current = true;
  }, [coursePresentations]);

  useEffect(() => {
    const currentKeys = new Set(coursePresentations.flatMap((presentation) =>
      presentation.tasks.map((task) =>
        `${presentation.topic.id}\u0000${task.task_id}`)));
    const previousKeys = availableTaskKeysRef.current;
    availableTaskKeysRef.current = currentKeys;
    // Restoring an existing whiteboard must not move its camera. Only a task
    // that becomes available while this board is mounted is a new teaching
    // event and may adjust the view once.
    const newlyAvailable = coursePresentations.filter((presentation) =>
      presentation.tasks.some((task) =>
        !previousKeys.has(`${presentation.topic.id}\u0000${task.task_id}`)));
    if (newlyAvailable.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      const view = mountedRef.current?.view;
      const viewport = viewportRef.current;
      const layer = enhancementLayer;
      const presentation = newlyAvailable.at(-1);
      if (!view || !viewport || !layer || !presentation) return;
      const courseId = presentation.topic.questionId ?? presentation.topic.id;
      const rects: WhiteboardRect[] = [];
      const focusIds = new Set(runtime?.board?.focus ?? []);
      for (const element of viewport.querySelectorAll<HTMLElement>(
        ".board-node[data-id], .board-group[data-id]",
      )) {
        if (!element.dataset.id || !focusIds.has(element.dataset.id)) continue;
        const bounds = renderedWorldRect(element);
        if (bounds) rects.push(bounds);
      }
      for (const element of layer.querySelectorAll<HTMLElement>(
        "[data-course-controls-id], [data-course-tasks-id]",
      )) {
        if (
          element.dataset.courseControlsId !== courseId
          && element.dataset.courseTasksId !== courseId
        ) continue;
        const bounds = renderedWorldRect(element);
        if (bounds) rects.push(bounds);
      }
      if (rects.length === 0) {
        const regionBounds = runtimeRegionBounds[
          runtimeRegionIdForTopic(presentation.topic.id)
        ] ?? (presentationTopics.length === 1
          ? runtimeRegionBounds.__legacy__
          : undefined);
        if (regionBounds) rects.push(regionBounds);
      }
      if (rects.length === 0) {
        rects.push({
          x: Math.min(
            presentation.controlsPosition.x,
            presentation.tasksPosition.x,
          ),
          y: Math.min(
            presentation.controlsPosition.y,
            presentation.tasksPosition.y,
          ),
          width: presentation.controls.some((control) => control.hidden !== true) && presentation.tasks.length > 0
            ? 760
            : 372,
          height: 220,
        });
      }
      const bounds = unionWhiteboardRects(rects);
      if (bounds) {
        cameraControllerRef.current?.request({
          source: "student-task",
          key: `student-task:${courseId}:${presentation.tasks
            .map((task) => task.task_id).join(",")}`,
          courseId,
          rect: bounds,
        });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    coursePresentations,
    enhancementLayer,
    presentationTopics.length,
    runtime?.board?.focus,
    runtime?.completed,
    runtime?.deliverySettled,
    runtime?.waiting,
    runtimeRegionBounds,
    runtimeRegionIdForTopic,
  ]);

  // A card the learner works at natural size (the place-value trade card, OLL 0026; make-ten, 0027; times-ten,
  // 0028; compare, 0029). When its task opens, the camera brings the card up at one unit a pixel or more, its top
  // under the top chrome, after the course frame (which still records the course's footprint). When the typed answer
  // under it opens, the camera moves down to what the answer is read off (the trade card's answer row, make-ten's
  // counts, times-ten's answer element) and the answer box, at the same size; the compare card has no typed answer.
  // Once per task, and again if the chrome changes before the learner moves the board. With several lessons' practice
  // open (OLL decision 0038), the newest lesson's open task leads: it is the lesson the learner has just watched.
  const cameraStudentTask = activeStudentTasks.at(-1);
  const cameraStudentTaskTopic = cameraStudentTask
    ? presentationTopics.find((topic) => topic.taskAliases?.includes(cameraStudentTask.task_id))
    : undefined;
  const naturalSizeTask = cameraStudentTask
    ? studentTaskDefinitions?.find((definition) => definition.as === cameraStudentTask.task_id)
    : undefined;
  const naturalSizeNodeId = naturalSizeTask?.completion.kind === "card_fact"
    ? naturalSizeTask.completion.node
    : isAnswerTask(naturalSizeTask)
      ? naturalSizeTask.anchor
      : undefined;
  const naturalSizeCardId = naturalSizeNodeId
    && NATURAL_SIZE_CARD_KINDS.has(runtime?.board?.nodes?.[naturalSizeNodeId]?.kind ?? "")
    ? naturalSizeNodeId
    : undefined;
  const naturalSizeTaskId = naturalSizeCardId ? naturalSizeTask?.as : undefined;
  // What the answer is read off on the card (the trade card's answer row, make-ten's counts, times-ten's answer).
  const naturalSizeAnswerRow = naturalSizeCardId ? cardAnswerRowSelector(runtime?.board?.nodes?.[naturalSizeCardId]?.kind) : undefined;
  const naturalSizeAlign = naturalSizeTask?.completion.kind === "card_fact" ? "top" as const : "bottom" as const;
  const naturalSizeCourseId = cameraStudentTaskTopic
    ? cameraStudentTaskTopic.questionId ?? cameraStudentTaskTopic.id
    : undefined;
  const naturalSizeChrome = teachingViewport ? `${teachingViewport.insets.top ?? 0}:${teachingViewport.insets.bottom ?? 0}` : "";
  const naturalSizeFramedRef = useRef(new Set<string>());
  // The card stays up close while it is worked and its answer typed. Once released, the camera stays where it is
  // until the course next changes shape; the course overview then frames the whole course again.
  const naturalSizeHeld = Boolean(naturalSizeCardId);
  useEffect(() => {
    if (!naturalSizeHeld) cameraControllerRef.current?.releaseCardFrame();
  }, [naturalSizeHeld]);
  useEffect(() => {
    if (!naturalSizeCardId || !naturalSizeTaskId || !naturalSizeCourseId) return;
    const frame = window.requestAnimationFrame(() => {
      const viewport = viewportRef.current;
      if (!viewport || !enhancementLayer) return;
      const task = `${naturalSizeCourseId}:${naturalSizeTaskId}`;
      // Framed once already: a change of chrome frames it again, unless the learner has moved the board.
      // Framed once already: a change of chrome while the learner holds the camera does not take it back either.
      if (naturalSizeFramedRef.current.has(task) && (learnerHeldRef.current || viewport.classList.contains("manual-navigation"))) return;
      const element = viewport.querySelector<HTMLElement>(`.board-node[data-id="${CSS.escape(naturalSizeCardId)}"]`);
      const card = element ? renderedWorldRect(element) : null;
      if (!card) return;
      // The typed answers under the card (up to the open one), so the box shows where the answer goes; wait until
      // they are laid out.
      const answers = answerCards.filter((answer) => answer.definition.anchor === naturalSizeCardId);
      const upTo = answers.findIndex((answer) => answer.task_id === naturalSizeTaskId);
      const shown = naturalSizeAlign === "bottom" && upTo >= 0 ? answers.slice(0, upTo + 1) : answers;
      const below = shown.flatMap((answer) => {
        const box = enhancementLayer.querySelector<HTMLElement>(`[data-reflection-attachment-id="${CSS.escape(answer.attachmentId)}"]`);
        const rect = box ? renderedWorldRect(box) : null;
        return rect ? [rect] : [];
      });
      if (below.length < shown.length) return;
      // Once the answer opens, what is read and typed: from the card's answer row to the answer box's input.
      // Measured inside each element at one instant, so a camera move in progress does not skew it.
      const worldY = (outer: HTMLElement, outerWorld: WhiteboardRect, edge: number) => {
        const box = outer.getBoundingClientRect();
        return outerWorld.y + (edge - box.top) * (outer.offsetHeight / Math.max(1, box.height));
      };
      const answerRow = naturalSizeAnswerRow
        ? [...element!.querySelectorAll(naturalSizeAnswerRow)].map((cell) => cell.getBoundingClientRect().top)
        : [];
      const openAnswer = shown.at(-1);
      const openBox = openAnswer ? enhancementLayer.querySelector<HTMLElement>(`[data-reflection-attachment-id="${CSS.escape(openAnswer.attachmentId)}"]`) : null;
      // A row of blanks: all of its entry (a word under each box, the boxes may wrap, Submit), not its first box.
      const input = openBox?.querySelector(".learning-answer-row") ?? openBox?.querySelector("input");
      const reading = naturalSizeAlign === "bottom" && answerRow.length && openBox && input && below.length
        ? { top: worldY(element!, card, Math.min(...answerRow)) - EDGE_PAD, bottom: worldY(openBox, below.at(-1)!, input.getBoundingClientRect().bottom) + EDGE_PAD }
        : undefined;
      // A planned board (decision 0050) opens an answer beside its card when a later card is right under it.
      const last = below.at(-1);
      const answerColumn = last && last.x >= card.x + card.width
        ? { x: card.x, width: last.x + last.width - card.x } : { x: card.x, width: card.width };
      const framed = reading && reading.bottom > reading.top
        ? { rect: { ...answerColumn, y: reading.top, height: reading.bottom - reading.top }, below: [], align: naturalSizeAlign }
        : { rect: card, below, align: naturalSizeAlign };
      const accepted = cameraControllerRef.current?.request({
        source: "card-task",
        key: `card-task:${task}:${naturalSizeChrome}`,
        courseId: naturalSizeCourseId,
        rect: unionWhiteboardRects([card, ...below]) ?? card,
        card: framed,
      });
      if (accepted) naturalSizeFramedRef.current.add(task);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [answerCards, enhancementLayer, naturalSizeAlign, naturalSizeAnswerRow, naturalSizeCardId, naturalSizeChrome, naturalSizeCourseId, naturalSizeTaskId, runtimeAttachmentBounds]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const selector = '.board-node[data-id],[data-course-controls-id],[data-course-tasks-id]';
    let signature = "";
    let frame = 0;
    const observed = new Set<Element>();
    const refresh = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const elements = [...viewport.querySelectorAll<HTMLElement>(selector)];
        for (const element of observed) if (!elements.includes(element as HTMLElement)) { observer.unobserve(element); observed.delete(element); }
        for (const element of elements) if (!observed.has(element)) { observer.observe(element); observed.add(element); }
        const next = JSON.stringify(elements.map(element => [element.dataset.id ?? element.dataset.courseControlsId ?? element.dataset.courseTasksId, renderedWorldRect(element)]));
        if (next !== signature) { signature = next; setCourseGeometryRevision(revision=>revision+1); }
      });
    };
    const observer = new ResizeObserver(refresh);
    // Only cards and docks appearing or disappearing, or their own style,
    // can move geometry. Redrawing a card's content (a plot's curves and
    // legend on every slider frame) must not rescan every card; size changes
    // inside a card are reported by the ResizeObserver above.
    const addsOrRemovesGeometry = (nodes: NodeList) => [...nodes].some(node =>
      node instanceof Element && (node.matches(selector) || node.querySelector(selector) !== null));
    const mutation = new MutationObserver(records => {
      if (records.some(record => record.type === 'childList'
        ? !(record.target instanceof Element && record.target.closest(selector))
          && (addsOrRemovesGeometry(record.addedNodes) || addsOrRemovesGeometry(record.removedNodes))
        : record.target instanceof Element && record.target.matches(selector))) refresh();
    });
    mutation.observe(viewport,{subtree:true,childList:true,attributes:true,attributeFilter:['style']});
    refresh();
    return () => { window.cancelAnimationFrame(frame); observer.disconnect(); mutation.disconnect(); };
  }, []);

  // The board moves by its camera only: a native scroll of its viewport (a focus or scroll-into-view of a control on
  // it) is put back, or the chart is left above the screen under a camera that does not know it.
  useEffect(() => {
    const viewport = viewportRef.current;
    return viewport ? keepBoardUnscrolled(viewport) : undefined;
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    return viewport
      ? keepPanFromSelecting(viewport, () => mountedRef.current?.view.isGestureActive() ?? false)
      : undefined;
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const root = viewport.closest(".learning-workspace") ?? viewport.parentElement;
    let animationFrame = 0;
    let lastInsets = "";
    const measure = () => {
      const mounted = mountedRef.current;
      if (!mounted) return;
      const { teachingWidth, readingScale, planningScale, cameraFloor, compact } = viewportLayout(viewport);
      mounted.view.setAutomaticCameraMinimumScale(cameraFloor);
      if (viewport.clientWidth > 0) setTeachingWidth(teachingWidth);
      const insets = learningBoardInsets(viewport);
      if (viewport.clientWidth > 0 && viewport.clientHeight > 0) {
        const next = {width:viewport.clientWidth,height:viewport.clientHeight,insets,readingScale,planningScale,compact};
        setTeachingViewport(current=>JSON.stringify(current)===JSON.stringify(next)?current:next);
      }
      const signature = JSON.stringify(insets);
      if (signature === lastInsets) return;
      lastInsets = signature;
      mounted.view.setViewportInsets(insets);
    };
    measureViewportRef.current = measure;
    const update = () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(() => {
        animationFrame = 0;
        measure();
      });
    };
    const observer = new ResizeObserver(() => {
      update();
    });
    observer.observe(viewport);
    let observedOcclusions = new Set<Element>();
    const syncOcclusions = () => {
      const next = new Set(
        root?.querySelectorAll<Element>(boardOcclusionSelector) ?? [],
      );
      let changed = next.size !== observedOcclusions.size;
      for (const element of observedOcclusions) {
        if (next.has(element)) continue;
        observer.unobserve(element);
        changed = true;
      }
      for (const element of next) {
        if (observedOcclusions.has(element)) continue;
        observer.observe(element);
        changed = true;
      }
      observedOcclusions = next;
      if (changed) update();
    };
    const mutation = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver((records) => {
          if (records.some(record=>record.type === "attributes") || mutationsTouchBoardOcclusion(records)) syncOcclusions();
        });
    if (root) mutation?.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-learning-board-occlusion"] });
    syncOcclusions();
    update();
    return () => {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      mutation?.disconnect();
      observer.disconnect();
      measureViewportRef.current = null;
    };
  }, []);
  // A lesson arrives together with its outline button, after the empty board was measured. Its Steps are placed once, so
  // they wait for a measurement that has the button in it; taken before the paint, nothing is seen to move.
  useLayoutEffect(() => {
    if (!lessonOnBoard || !collapsedControlsEnabled()) return;
    measureViewportRef.current?.();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLessonMeasured(true);
  }, [lessonOnBoard, hasWidget]);

  const handwriting = useHandwritingInput({
    viewportRef, inputRef: handwritingInputRef, inkRef: inkRuntimeRef, enabled: handwritingEnabled,
    ready: inkAvailable && handwritingEnabled, playing: Boolean(runtime?.playing), sessionId: inkSessionId,
    onZoom: factor => mountedRef.current?.view.zoomBy(factor),
    variables: { getRuntime: () => runtimeRef.current,
      commitValue: (alias, value, control, width) => snapValueToActiveTask(runtimeRef.current, alias, value,
        control === "slider" ? sliderTaskSnapDistance(runtimeRef.current, alias, width)
          : geometryTaskSnapDistance(viewportRef.current!, runtimeRef.current, alias), control) },
  });
  const snapNeat = useSnapNeat({
    inkRef: inkRuntimeRef, sessionId: inkSessionId,
    available: handwritingEnabled && inkAvailable && handwriting.state.status !== "off" && handwriting.state.status !== "failed",
    playing: Boolean(runtime?.playing), selected: inkState.mode === "select" && inkState.selected_count > 0,
    selectionRevision: inkState.selection_revision,
  });

  return (
    <div className="learning-oll-board-shell">
      <div
        ref={viewportRef}
        className="learning-oll-board"
        data-testid="oll-lesson-board"
        data-embedded-lesson={embedded ? "" : undefined}
        data-step-planning={inkLayout.planned ? "" : undefined}
        data-widget-board={hasWidget ? "" : undefined}
        aria-label={tr("OLL 无限白板")}
      />
      {dockedKeptCourse ? <style>{dockedDimmingCss(".learning-oll-board-shell", dockedKeptCourse)}</style> : null}
      {/* North Star M1b: shown while the learner holds the camera; outside the board, so pressing it moves nothing. */}
      {learnerHeld && !hostShowsFollowControl ? (
        <button
          type="button"
          className="learning-follow-lesson"
          data-testid="follow-lesson"
          onClick={() => followLesson("control")}
        >
          <LocateFixed size={16} aria-hidden="true" />
          <span>{tr("回到讲解")}</span>
        </button>
      ) : null}
      {overlay}
      {handwritingEnabled && inkSessionId && inkAvailable ? <>
        <HandwritingControls {...handwriting} canResume={!runtime?.playing}>
          <SnapNeatControls snap={snapNeat} />
        </HandwritingControls>
        {gestureToggleHost ? createPortal(<HandwritingInputButton state={handwriting.state} start={handwriting.start} stop={handwriting.stop} disabled={Boolean(runtime?.playing)} />, gestureToggleHost) : null}
      </> : null}
      {explorableCards.length > 0 && enhancementLayer && worksheetLayer ? (
        <ComponentExplorer cards={explorableCards} neighbours={[...runtimeZoneItems.map((item) => item.rect), ...Object.values(runtimeAttachmentBounds)]}
          view={worksheetLayer.camera} viewport={boardViewport} screen={exploreScreen} layer={enhancementLayer} navigating={inkState.mode === "navigate"}
          onMove={exploreMove} onOpenChange={exploreOpenChange} onChange={changeExplored} />
      ) : null}
      {!runtime
        && inkState.component_count === 0
        && courseQuestions.length === 0
        && !loadingState
        && (worksheet?.controller.phase ?? "none") === "none" ? (
        <div className="learning-whiteboard-empty" aria-live="polite">
          <span>{tr("这块白板会保存我们的思考过程")}</span>
          <strong>{tr("向 Octos 提问，我们从这里开始")}</strong>
        </div>
      ) : null}
      {degradedVisuals.length > 0 ? (
        <aside
          className="learning-degraded-visuals"
          data-learning-board-occlusion=""
          aria-label={tr("未完成的互动画面")}
        >
          {degradedVisuals.map((degraded) => {
            const requested = requestedDegradedNodeIds.has(degraded.nodeId);
            const retrying = retryingDegradedNodeId === degraded.nodeId;
            return (
              <div key={degraded.nodeId} className="learning-degraded-visual">
                <div>
                  <strong><LessonText text={degraded.title} /></strong>
                  <span><LessonText text={degraded.purpose} /></span>
                </div>
                {onRetryDegradedVisual ? (
                  <button
                    type="button"
                    onClick={() => void retryDegradedVisual(degraded)}
                    disabled={retrying || requested}
                  >
                    <RotateCcw size={14} />
                    {retrying ? tr("正在重试") : requested ? tr("已发起重试") : tr("只重试这个画面")}
                  </button>
                ) : null}
              </div>
            );
          })}
        </aside>
      ) : null}
      {inkSessionId && inkAvailable ? (
        <div className="learning-ink-toolbar" data-learning-board-occlusion="" aria-label={tr("白板书写工具")}>
          <button
            type="button"
            className={inkState.mode === "navigate" ? "is-active" : ""}
            onClick={() => setInkMode("navigate")}
            data-air-command="navigate"
            data-air-activation="press"
            aria-label={tr("浏览白板")}
            aria-pressed={inkState.mode === "navigate"}
          >
            <Hand size={17} />
          </button>
          <button
            type="button"
            className={inkState.mode === "draw" ? "is-active" : ""}
            onClick={() => {
              if (inkState.mode === "draw") {
                setInkColorPaletteOpen(false);
                setInkWidthMenuOpen((current) => !current);
              } else {
                setInkMode("draw");
                setInkWidthMenuOpen(false);
              }
            }}
            data-air-command="draw"
            data-air-activation="press"
            aria-label={tr("书写笔迹")}
            aria-pressed={inkState.mode === "draw"}
            aria-expanded={inkState.mode === "draw" ? inkWidthMenuOpen : false}
            title={inkState.mode === "draw" ? tr("再次点击选择笔触粗细") : tr("书写笔迹")}
          >
            <PenLine size={17} />
          </button>
          <button
            type="button"
            className={inkState.mode === "erase" ? "is-active" : ""}
            onClick={() => setInkMode("erase")}
            data-air-command="erase"
            data-air-activation="press"
            aria-label={tr("擦除笔迹")}
            aria-pressed={inkState.mode === "erase"}
          >
            <Eraser size={17} />
          </button>
          {/* A stroke belongs to the box it was written in, so worksheet ink is not moved. */}
          {worksheetInkActive ? null : <button
            type="button"
            className={inkState.mode === "select" && inkState.selection_mode === "rectangle" ? "is-active" : ""}
            onClick={() => {
              setSelectionMode("rectangle");
              setInkMode("select");
            }}
            data-air-command="select"
            data-air-activation="press"
            aria-label={tr("框选多个笔迹")}
            aria-pressed={inkState.mode === "select" && inkState.selection_mode === "rectangle"}
            title={tr("拖动矩形，可一次选中一条或多条笔迹")}
          >
            <BoxSelect size={17} />
          </button>}
          {inkColorPaletteAvailable ? (
            <>
              <button
                type="button"
                className={inkColorPaletteOpen ? "is-active" : ""}
                onClick={() => {
                  setInkWidthMenuOpen(false);
                  setInkColorPaletteOpen((current) => !current);
                }}
                aria-label={inkColorPaletteOpen ? tr("隐藏调色板") : tr("显示调色板")}
                aria-expanded={inkColorPaletteOpen}
              >
                <Palette size={17} />
              </button>
              {inkColorPaletteOpen ? (
                <InkColorControl
                  label={inkState.mode === "draw" ? tr("笔色") : tr("选区颜色")}
                  value={inkState.mode === "draw"
                    ? inkState.pen_color
                    : inkState.selection_color ?? inkState.pen_color}
                  onChange={inkState.mode === "draw"
                    ? setPenColor
                    : setSelectionColor}
                />
              ) : null}
            </>
          ) : null}
          {inkState.mode === "select"
            && inkState.selected_count > 0
            && onAskInkSelection ? (
              <>
                {selectionClassificationStatus === "loading" ? (
                  <span className="learning-ink-classification-status" role="status">
                    {tr("正在识别选区…")}</span>
                ) : null}
                {quickSelectionTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    data-air-command="selection-action"
                    className="learning-ink-quick-action"
                    onClick={() => void askSelection(
                      tool.prompt,
                      tool.id,
                      tool.requestContentKind,
                      [],
                    )}
                    disabled={selectionRequestPending}
                  >
                    {tool.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-air-command="selection-question"
                  className="learning-ink-ask"
                  onClick={() => void openSelectionQuestion()}
                  aria-expanded={selectionQuestionOpen}
                  title={selectionClassificationStatus === "error"
                    ? tr("未能自动识别选区，可在提问面板中手动选择内容类型")
                    : undefined}
                  disabled={selectionRequestPending}
                >
                  <MessageCircle size={16} />
                  {tr("问小章鱼")}</button>
              </>
            ) : null}
          {worksheetInkActive ? null : <button
            type="button"
            className="learning-ink-select-all"
            onClick={selectAllInk}
            aria-label={tr("选择全部笔迹")}
          >
            {tr("全选")}</button>}
          <button
            type="button"
            onClick={() => runInkHistory("undo")}
            data-air-command="undo"
            aria-label={tr("撤销笔迹")}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            onClick={() => runInkHistory("redo")}
            data-air-command="redo"
            aria-label={tr("重做笔迹")}
          >
            <Redo2 size={17} />
          </button>
          <span className="learning-ink-status" role="status">
            {inkState.component_count} {tr("项笔迹")}{inkState.selected_count > 0
              ? tr(" · 已选 {{v0}}", { v0: inkState.selected_count })
              : ""}
            {temporaryInk ? tr(" · 仅本次课堂可见")
              : inkMergeSourceSessionId ? (inkError ? tr(" · 恢复失败") : tr(" · 等待恢复笔迹")) : inkState.saved ? tr(" · 已保存") : tr(" · 保存中")}
          </span>
        </div>
      ) : null}
      {inkWidthMenuOpen && inkState.mode === "draw" ? (
        <div
          className="learning-ink-width-menu"
          data-learning-board-occlusion=""
          aria-label={tr("笔触粗细")}
        >
          {inkWidthPresets.map((preset) => (
            <button
              key={preset.width}
              type="button"
              className={inkPenWidth === preset.width ? "is-active" : ""}
              onClick={() => setPenWidth(preset.width)}
              aria-label={tr("笔触粗细：{{v0}}", { v0: preset.label })}
              aria-pressed={inkPenWidth === preset.width}
            >
              <span className="learning-ink-width-preview" aria-hidden="true">
                <i style={{ width: preset.width * 3, height: preset.width * 3 }} />
                <b style={{ height: Math.max(1, preset.width * .8) }} />
              </span>
              <small>
                {preset.width.toFixed(preset.width % 1 === 0 ? 0 : 1)} px
              </small>
            </button>
          ))}
        </div>
      ) : null}
      {selectionQuestionOpen && inkState.selected_count > 0 ? (
        <form
          className="learning-selection-question"
          data-learning-board-occlusion=""
          onSubmit={(event) => {
            event.preventDefault();
            void askSelection(selectionQuestion);
          }}
        >
          <header>
            <strong>{tr("针对当前选区提问")}</strong>
            <span>
              {tr("将发送") + " "}{inkState.selected_count} {tr("项选中笔迹，以及你在下面明确选择的局部白板内容；不会发送整块白板。")}</span>
          </header>
          {preparedSelection?.candidates.length ? (
            <fieldset className="learning-selection-targets">
              <legend>{tr("这段笔迹是在问哪部分白板内容？")}</legend>
              <label>
                <input
                  type="radio"
                  name="selection-board-target"
                  checked={selectedBoardTargetIds.length === 0}
                  onChange={() => setSelectedBoardTargetIds([])}
                />
                {tr("只看我的笔迹")}</label>
              {preparedSelection.candidates.map((candidate) => (
                <label
                  key={candidate.target_id}
                  className={selectedBoardTargetIds.includes(candidate.target_id) ? "is-selected" : ""}
                >
                  <input
                    type="radio"
                    name="selection-board-target"
                    checked={selectedBoardTargetIds.includes(candidate.target_id)}
                    onChange={() => setSelectedBoardTargetIds([candidate.target_id])}
                  />
                  <span>{candidate.label ?? boardTargetKindLabels[candidate.kind] ?? tr("局部内容")}</span>
                  <small>{boardTargetKindLabels[candidate.kind] ?? tr("局部内容")}</small>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="learning-selection-no-target">
              {tr("当前框选没有覆盖课程对象，本次只参考你的原始笔迹。")}</p>
          )}
          <label>
            {tr("我写的内容更像")}<select
              value={selectionContentKind}
              onChange={(event) =>
                setSelectionContentKind(
                  event.target.value as SelectionContentKind,
                )}
            >
              <option value="unknown">{tr("暂不确定")}</option>
              <option value="text">{tr("文字")}</option>
              <option value="math">{tr("公式")}</option>
              <option value="geometry">{tr("图形")}</option>
              <option value="data">{tr("数据")}</option>
            </select>
          </label>
          {selectionClassification ? (
            <p className="learning-selection-classification">
              {tr("自动识别为：")}{selectionContentKindLabels[selectionClassification.kind]}
              {selectionClassification.content
                ? `（${selectionClassification.content}）`
                : ""}
              {selectionClassification.confidence === "low"
                ? tr("；把握较低，请手动确认")
                : ""}
            </p>
          ) : selectionClassificationStatus === "error" ? (
            <p className="learning-selection-classification">
              {tr("没有可靠识别出内容，请手动选择类型。")}</p>
          ) : null}
          <p className="learning-selection-action-label">
            <strong>{tr("接下来让小章鱼做什么？")}</strong>
            <small>{tr("下面是操作，不会改变上面已经确认的选区。")}</small>
          </p>
          <div className="learning-selection-suggestions">
            {availableSelectionTools(
              selectionContentKind,
              preparedSelection?.candidates
                .filter((candidate) => selectedBoardTargetIds.includes(candidate.target_id))
                .map((candidate) => candidate.kind),
            ).map((tool) => (
              <button
                key={tool.id}
                data-air-command="selection-action"
                type="button"
                onClick={() => void askSelection(
                  tool.prompt,
                  tool.id,
                  tool.requestContentKind,
                )}
                disabled={selectionRequestPending}
              >
                {tool.label}
              </button>
            ))}
          </div>
          <div className="learning-selection-question-input">
            <input
              value={selectionQuestion}
              onChange={(event) => setSelectionQuestion(event.target.value)}
              placeholder={tr("例如：这一步为什么不对？")}
              aria-label={tr("针对选区的问题")}
              disabled={selectionRequestPending}
            />
            {onVoiceInkSelection ? (
              <button
                type="button"
                onClick={() => void askSelectionByVoice()}
                disabled={selectionRequestPending}
                aria-label={tr("针对当前选区语音提问")}
              >
                <Mic size={16} />
              </button>
            ) : null}
            <button
              type="submit"
              disabled={
                selectionRequestPending || !selectionQuestion.trim()
              }
            >
              {tr("发送")}</button>
          </div>
        </form>
      ) : null}
      {writingError ? (
        <div className="learning-ink-error" role="alert">
          {translateStatus(writingError)}
          <button type="button" onClick={() => { setWritingError(""); setWritingRetry((value) => value + 1); }}>{tr("重试板书")}</button>
        </div>
      ) : null}
      {inkError ? (
        <div className="learning-ink-error" role="alert">
          {tr("笔迹功能：")}{translateStatus(inkError)}
        </div>
      ) : null}
      {/* B1 (owner 2026-12-17): a lesson alone on the board has no zone; with two or more, each is a dashed outline
          round the outside of its parts (no fill, no seam), so the board shows through. */}
      {worksheet && worksheetLayer ? (
        <WorksheetView host={worksheetLayer.host} camera={worksheetLayer.camera} controller={worksheet.controller} lessons={worksheet.lessons} explainDisabled={worksheet.explainDisabled}
          answered={worksheetAnswered} ink={inkAvailable ? "ready" : inkRestoreFailed ? "failed" : "restoring"} onRetryInk={() => remountInkRef.current?.()}
          page={worksheetPage} isAtPage={isAtWorksheetPage} shown={worksheet.shown} endAction={worksheet.endAction} again={worksheet.again} onSheet={worksheet.onSheet} onTurn={turnWorksheetPage}
          onShowItem={showWorksheetItem} onNext={showNextWorksheetItem} onSubmit={submitWorksheet}
          onExplain={(itemId) => explainWorksheetItem(itemId, worksheet.onExplain)} onViewLesson={(itemId) => explainWorksheetItem(itemId, worksheet.onViewLesson)} />
      ) : null}
      {zoneLayer && zones.length >= 2
        ? createPortal(
            <>
              {zones.map((zone) => (
                <svg
                  key={zone.id}
                  className={zone.active ? "learning-lesson-zone is-active" : "learning-lesson-zone"}
                  data-lesson-zone={zone.id}
                  width={zone.bounds.width}
                  height={zone.bounds.height}
                  style={{ left: zone.bounds.x, top: zone.bounds.y }}
                >
                  <path className="learning-lesson-zone-edge" d={lessonZonePath(zone)} />
                </svg>
              ))}
            </>,
            zoneLayer,
          )
        : null}
      {enhancementLayer
        ? createPortal(
            <>
              {courseQuestions.filter(placed).map((question, index) => (
                <WhiteboardQuestionCard
                  key={question.id}
                  question={question}
                  left={question.position?.x
                    ?? lessonLoadingPosition.left
                      - WHITEBOARD_QUESTION_CARD_WIDTH - 24}
                  top={question.position?.y
                    ?? lessonLoadingPosition.top + index * 150}
                />
              ))}
              {loadingState && placed(pendingCourseQuestion) ? (
                <WhiteboardLoadingBlock
                  state={loadingState}
                  left={pendingCourseQuestion?.position
                    ? pendingCourseQuestion.position.x
                      + WHITEBOARD_QUESTION_CARD_WIDTH + 24
                    : lessonLoadingPosition.left}
                  top={pendingCourseQuestion?.position?.y
                    ?? lessonLoadingPosition.top}
                />
              ) : null}
              {coursePresentations.map((presentation) => {
                const courseId = presentation.topic.questionId
                  ?? presentation.topic.id;
                return (
                  <div key={`course-ui:${presentation.id}`}>
                    {presentation.componentControls.some((control) => !control.hidden) ? (
                      <div
                        className="learning-variable-controls is-world learning-component-controls"
                        style={{
                          left: presentation.controlsPosition.x,
                          top: presentation.controlsPosition.y,
                          width: presentation.controlsWidth,
                        }}
                        data-course-controls-id={courseId}
                        data-interaction-controls-id={presentation.id}
                        data-oll-ink-input="ignore"
                        aria-label={tr("{{v0}}的课程变量控制", { v0: String(presentation.topic.title) })}
                        data-testid="oll-component-controls"
                        // The board leaves this panel's wheel and touch alone: the bar values' list scrolls itself.
                        data-oll-board-input="ignore"
                      >
                        <OllComponentControls
                          models={presentation.componentControls}
                          onChange={handleComponentParameterInput}
                          target={activeComponentTargets.find((target) => target.nodeId === presentation.componentControls[0]?.nodeId)}
                        />
                      </div>
                    ) : null}
                    {presentation.controls.some((control) => control.hidden !== true) ? (
                      <div
                        className="learning-variable-controls is-world"
                        style={{
                          left: presentation.controlsPosition.x,
                          top: presentation.controlsPosition.y,
                          width: presentation.controlsWidth,
                        }}
                        data-course-controls-id={courseId}
                        data-interaction-controls-id={presentation.id}
                        data-oll-ink-input="ignore"
                        aria-label={tr("{{v0}}的课程变量控制", { v0: String(presentation.topic.title) })}
                        data-testid="oll-variable-controls"
                      >
                        {presentation.controls.map((control) => {
                          const inputId = `oll-variable-${control.alias}`;
                          const shownValue = draggedSliderValues[control.alias] ?? control.value;
                          const moving = control.alias in draggedSliderValues
                            || runtime?.activeVariableAnimation?.variable === control.alias;
                          return (
                            <div
                              className={runtime?.activeVariableAnimation?.variable === control.alias
                                ? "learning-variable-control is-animating"
                                : "learning-variable-control"}
                              key={control.alias}
                              hidden={control.hidden === true}
                              style={control.hidden === true ? { display: "none" } : undefined}
                            >
                              <label htmlFor={inputId}>{control.label}</label>
                              <input
                                id={inputId}
                                data-air-variable={control.alias}
                                type="range"
                                disabled={control.disabled === true}
                                min={control.min}
                                max={control.max}
                                step={control.step}
                                value={shownValue}
                                onPointerDown={(event) => {
                                  startSliderOperation(
                                    control.alias,
                                    control.value,
                                    studentInputMethod(event.pointerType),
                                    event.pointerId,
                                  );
                                }}
                                onKeyDown={(event) => {
                                  if ([
                                    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
                                    "Home", "End", "PageUp", "PageDown",
                                  ].includes(event.key)) {
                                    startSliderOperation(
                                      control.alias,
                                      control.value,
                                      "keyboard",
                                    );
                                  }
                                }}
                                onChange={(event) => {
                                  updateSliderOperation(
                                    control.alias,
                                    Number(event.target.value),
                                  );
                                }}
                                onPointerUp={(event) => {
                                  commitSliderOperation(
                                    control.alias,
                                    Number(event.currentTarget.value),
                                    event.currentTarget.getBoundingClientRect().width,
                                    event.pointerId,
                                  );
                                }}
                                onPointerCancel={(event) => {
                                  commitSliderOperation(
                                    control.alias,
                                    Number(event.currentTarget.value),
                                    event.currentTarget.getBoundingClientRect().width,
                                    event.pointerId,
                                  );
                                }}
                                onKeyUp={(event) => {
                                  commitSliderOperation(
                                    control.alias,
                                    Number(event.currentTarget.value),
                                    event.currentTarget.getBoundingClientRect().width,
                                  );
                                }}
                                onBlur={(event) => {
                                  commitSliderOperation(
                                    control.alias,
                                    Number(event.currentTarget.value),
                                    event.currentTarget.getBoundingClientRect().width,
                                  );
                                }}
                                aria-label={control.label}
                                aria-description={tr("可拖动滑块，也可用减小、增大按钮或方向键精细调整")}
                              />
                              <output
                                style={{ minWidth: `${courseControlLabelWidth(control.min, control.max, control.unit, control.step)}ch` }}
                              >
                                {formatCourseControlValue(shownValue, control.unit, { step: control.step, moving })}
                              </output>
                              <div className="learning-variable-control-actions">
                                {([-1, 1] as const).map((direction) => (
                                  <button
                                    key={direction}
                                    type="button"
                                    // A card's count slider moves only while its task is open (0023 amendment 4).
                                    disabled={control.disabled === true}
                                    onClick={() => {
                                      if (!runtime) return;
                                      const stepIndex = Math.round(
                                        (control.value - control.min) / control.step,
                                      ) + direction;
                                      const nextValue = Math.min(
                                        control.max,
                                        Math.max(
                                          control.min,
                                          control.min + stepIndex * control.step,
                                        ),
                                      );
                                      const operationId = runtime.handleStudentVariableInput(
                                        control.alias,
                                        control.value,
                                        {
                                          phase: "start",
                                          control: "slider",
                                          input: "keyboard",
                                        },
                                      );
                                      runtime.handleStudentVariableInput(
                                        control.alias,
                                        Number(nextValue.toPrecision(15)),
                                        {
                                          phase: "commit",
                                          control: "slider",
                                          input: "keyboard",
                                          ...(typeof operationId === "string"
                                            ? { operation_id: operationId }
                                            : {}),
                                        },
                                      );
                                    }}
                                    data-air-command="variable-step"
                                    aria-label={`${direction < 0 ? tr("减小") : tr("增大")}${control.label}`}
                                  >
                                    {direction < 0 ? "−" : "+"}
                                  </button>
                                ))}
                                {/* No reset on a card's count slider (review of #233): setting one count back would draw a
                                    pile the card's rules never made. The task's own "start again" restores the whole pile. */}
                                {control.disabled === undefined ? <button
                                  type="button"
                                  onClick={() => {
                                    const initial = runtime?.board
                                      ?.variables?.[control.alias]?.initial;
                                    if (runtime && typeof initial === "number") {
                                      const operationId = runtime.handleStudentVariableInput(
                                        control.alias,
                                        control.value,
                                        {
                                          phase: "start",
                                          control: "reset",
                                          input: "unknown",
                                        },
                                      );
                                      runtime.handleStudentVariableInput(
                                        control.alias,
                                        initial,
                                        {
                                          phase: "commit",
                                          control: "reset",
                                          input: "unknown",
                                          ...(typeof operationId === "string"
                                            ? { operation_id: operationId }
                                            : {}),
                                        },
                                      );
                                    }
                                  }}
                                  aria-label={tr("复位{{v0}}", { v0: String(control.label) })}
                                  title={tr("复位{{v0}}", { v0: String(control.label) })}
                                >
                                  <RotateCcw size={12} aria-hidden="true" />
                                </button> : null}
                              </div>
                            </div>
                          );
                        })}
                        {/* The status line always keeps its height so a
                            teacher demonstration never resizes the panel
                            and pushes the cards laid out below it. */}
                        <small
                          role={runtime?.activeVariableAnimation ? "status" : undefined}
                          aria-hidden={runtime?.activeVariableAnimation ? undefined : true}
                          className={runtime?.activeVariableAnimation ? undefined : "is-idle"}
                        >
                          {runtime?.activeVariableAnimation
                            ? tr("老师正在演示这个变量，结束后即可继续拖动")
                            : "\u00a0"}
                        </small>
                      </div>
                    ) : null}
                    {presentation.tasks.length > 0 ? (
                      <section
                        className="learning-student-tasks is-world"
                        style={{
                          left: presentation.tasksPosition.x,
                          top: presentation.tasksPosition.y,
                          width: 330,
                        }}
                        data-course-tasks-id={courseId}
                        data-interaction-tasks-id={presentation.id}
                        data-oll-ink-input="ignore"
                        aria-label={tr("{{v0}}的动手任务", { v0: String(presentation.topic.title) })}
                        data-testid="oll-student-tasks"
                      >
                        <header>
                          <span>{tr("动手试一试")}</span>
                          <small>{tr("直接操作白板上的图形、视角或控制器")}</small>
                        </header>
                        {presentation.tasks.map((task) => {
                          const lastAttempt = task.attempts.at(-1);
                          const attempts = task.attempts.length;
                          const locked = !task.available;
                          // A card task (decision 0023): the learner taps the card, then says done.
                          const cardCompletion = runtime?.studentTaskDefinitions.find((definition) => definition.as === task.task_id)?.completion;
                          const cardTask = cardCompletion?.kind === "card_fact";
                          // How to work the card is the card's own fixed text (OLL 0023; owner, 2026-11-24); none
                          // for a card that draws its own line (the place-value trade card, OLL 0026).
                          const cardNode = cardTask ? runtime?.board?.nodes?.[(cardCompletion as { node: string }).node] : undefined;
                          const cardHowToText = cardNode ? cardTaskHowTo(cardNode.kind, cardNode.content) : undefined;
                          // No "done" on a card task the completing tap submits (`auto_submit`, OLL 0026).
                          const cardDone = cardTask && !task.auto_submit;
                          // Its hint, though, from the start: it records no attempt before it succeeds (OLL 0026).
                          const hintFromStart = cardTask && cardTaskHintFromStart(task);
                          return (
                            <article
                              key={task.task_id}
                              className={`learning-student-task is-${task.status}${locked ? " is-locked" : ""}`}
                              aria-live="polite"
                              aria-disabled={locked || undefined}
                            >
                              <p><LessonText text={task.prompt} /></p>
                              {locked && task.status !== "succeeded" ? (
                                <div className="learning-student-task-feedback">
                                  <span>{lockedTaskMessage}</span>
                                  {attempts > 0 ? <small>{tr("已尝试") + " "}{attempts} {tr("次")}</small> : null}
                                </div>
                              ) : task.status === "succeeded" ? (
                                <div className="learning-student-task-feedback is-success">
                                  <CheckCircle2 size={17} />
                                  {taskReactions === NEUTRAL_REACTIONS ? (
                                    <span>
                                      {task.success_message
                                        ? <LessonText text={task.success_message} />
                                        : NEUTRAL_REACTIONS.taskSucceeded}
                                    </span>
                                  ) : (
                                    // The teacher's line depends only on whether a hint was
                                    // opened; the lesson's own message states the result.
                                    <span>
                                      {task.hints_revealed > 0
                                        ? taskReactions.taskSucceededWithHint
                                        : taskReactions.taskSucceeded}
                                      {task.success_message ? <small><LessonText text={task.success_message} /></small> : null}
                                    </span>
                                  )}
                                </div>
                              ) : lastAttempt ? (
                                <div className="learning-student-task-feedback">
                                  <span>
                                    {cardTask
                                      ? tr("还没有。再看看这些方块。")
                                      : task.status === "needs_hint"
                                        ? taskReactions.taskNeedsHint
                                        : taskReactions.taskRetry}
                                  </span>
                                  <small>{tr("已尝试") + " "}{attempts} {tr("次")}</small>
                                </div>
                              ) : (
                                <div className="learning-student-task-feedback">
                                  <span>{tr("轮到你操作了，完成后这里会立即反馈。")}</span>
                                </div>
                              )}
                              {cardHowToText && !locked && task.status !== "succeeded" ? (
                                <p className="learning-card-howto">{cardHowToText}</p>
                              ) : null}
                              {cardDone && !locked && task.status !== "succeeded" ? (
                                <div className="learning-student-task-actions learning-card-done">
                                  <button type="button" onClick={() => submitCardDone(task.task_id)}>
                                    <CheckCircle2 size={15} />
                                    {tr("我做完了")}
                                  </button>
                                </div>
                              ) : null}
                                                            {task.current_hint ? (
                                <div
                                  className="learning-student-task-hint"
                                  role="status"
                                >
                                  <Lightbulb size={16} />
                                  <span><LessonText text={task.current_hint} /></span>
                                </div>
                              ) : null}
                              {task.status !== "succeeded" && (attempts > 0 || hintFromStart) ? (
                                <div className="learning-student-task-actions">
                                  {task.hints_revealed < task.hints.length ? (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      onClick={() => requestTaskHint(task.task_id)}
                                    >
                                      <Lightbulb size={15} />
                                      {task.current_hint ? tr("下一个提示") : tr("给我提示")}
                                    </button>
                                  ) : null}
                                  {attempts > 0 ? (
                                    <button
                                      type="button"
                                      disabled={locked}
                                      onClick={() => retryTask(task.task_id)}
                                    >
                                      <RotateCcw size={15} />
                                      {tr("重新开始")}</button>
                                  ) : null}
                                </div>
                              ) : null}
                            </article>
                          );
                        })}
                        {taskError ? (
                          <div
                            className="learning-student-task-error"
                            role="alert"
                          >
                            {translateStatus(taskError)}
                          </div>
                        ) : null}
                      </section>
                    ) : null}
                  </div>
                );
              })}
              {reflectionCards.map((card) => {
                const bounds = runtimeAttachmentBounds[card.attachmentId];
                if (!bounds) return null;
                const open = Boolean(openReflections[card.key]);
                return (
                  <section
                    key={card.attachmentId}
                    className="learning-reflection-card is-world"
                    style={{ left: bounds.x, top: bounds.y, width: bounds.width }}
                    data-course-reflection-id={card.topic.questionId ?? card.topic.id}
                    data-reflection-attachment-id={card.attachmentId}
                    data-oll-ink-input="ignore"
                    aria-label={tr("想一想")}
                    data-testid="oll-reflection-card"
                  >
                    {card.answer === undefined ? (
                      // No reference answer: nothing to reveal. The learner thinks it through, or asks the teacher.
                      <>
                        <header>
                          <span>{tr("想一想")}</span>
                          <small>{onAskReflection ? tr("先自己想一想，想不通可以请老师讲讲") : tr("先自己想一想")}</small>
                        </header>
                        <p><LessonText text={card.prompt} /></p>
                        {onAskReflection ? (
                          <button
                            type="button"
                            data-testid="oll-reflection-ask"
                            disabled={askReflectionDisabled || askingReflection !== null}
                            onClick={() => void askReflection(card.key, { topicId: card.topic.id, reflectionId: card.id, prompt: card.prompt })}
                          >
                            {tr("请老师讲讲")}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <header>
                          <span>{tr("想一想")}</span>
                          <small>{tr("先独立思考，再展开答案核对")}</small>
                        </header>
                        <p><LessonText text={card.prompt} /></p>
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => toggleReflection(card.key)}
                        >
                          {open ? tr("收起答案") : tr("查看答案")}
                        </button>
                        {open ? (
                          <div className="learning-reflection-answer"><LessonText text={card.answer} /></div>
                        ) : null}
                      </>
                    )}
                  </section>
                );
              })}
              {answerCards.map((card) => {
                const bounds = runtimeAttachmentBounds[card.attachmentId];
                if (!bounds) return null;
                const locked = !card.available;
                const attempts = card.attempts.length;
                const mistake = lastAnswerMistake(card);
                const rowCompletion = card.definition.completion.kind === "numeric_row" ? card.definition.completion : undefined;
                const unit = card.definition.completion.kind === "numeric_answer" ? card.definition.completion.unit : undefined;
                // A value the card holds back (OLL decision 0044): the component's own words name exactly what to type,
                // localized as its control words are; and how its form is judged (a fraction as drawn).
                const heldBack = card.definition.completion.kind === "component_answer" ? card.definition.completion : undefined;
                const heldBackLabel = heldBack?.label ? componentControlWords(heldBack.label, {}, getLocale()) : undefined;
                const draft = answerDrafts[card.task_id] ?? "";
                const rowDraft = rowDrafts[card.task_id] ?? {};
                const rowBlanks = rowCompletion ? rowCompletion.parts.flatMap((part) => ("blank" in part ? [part.blank] : [])) : [];
                const missingBlanks = unreadableRowBlanks[card.task_id] ?? [];
                const lastRow = card.attempts.at(-1)?.answers;
                // The answers to a card task with no "done" (OLL 0026), typed or a row, show from the start, disabled,
                // where they go; the tap that completes the card opens the first (the owner's accepted sketch, 35P-07).
                const waiting = locked && answerWaitsOnCardTask(card.task_id, runtimeStudentTasks ?? [], studentTaskDefinitions ?? []);
                const answered = Boolean(heldBack) && card.status === "succeeded";
                return (
                  <section
                    key={card.attachmentId}
                    className="learning-student-tasks is-world learning-answer-card"
                    style={{ left: bounds.x, top: bounds.y, width: bounds.width }}
                    data-course-tasks-id={card.topic.questionId ?? card.topic.id}
                    data-reflection-attachment-id={card.attachmentId}
                    data-oll-ink-input="ignore"
                    aria-label={tr("算一算")}
                    data-testid="oll-answer-task"
                  >
                    <header>
                      <span>{tr("算一算")}</span>
                      <small>{tr("输入答案，程序马上核对")}</small>
                    </header>
                    <article
                      className={`learning-student-task is-${card.status}${waiting ? " is-waiting" : locked ? " is-locked" : ""}`}
                      aria-live="polite"
                      aria-disabled={locked || undefined}
                    >
                      <p><LessonText text={card.prompt} /></p>
                      {locked && !waiting && card.status !== "succeeded" ? (
                        <div className="learning-student-task-feedback">
                          <span>{lockedTaskMessage}</span>
                          {attempts > 0 ? <small>{tr("已尝试") + " "}{attempts} {tr("次")}</small> : null}
                        </div>
                      ) : card.status === "succeeded" && !heldBack ? (
                        <div className="learning-student-task-feedback is-success">
                          <CheckCircle2 size={17} />
                          <span>
                            {taskReactions === NEUTRAL_REACTIONS
                              ? card.success_message ? <LessonText text={card.success_message} /> : NEUTRAL_REACTIONS.taskSucceeded
                              : card.hints_revealed > 0
                                ? taskReactions.taskSucceededWithHint
                                : taskReactions.taskSucceeded}
                            <small>{tr("答案：")}{rowCompletion && lastRow
                              ? rowCompletion.parts.map((part) => ("text" in part ? part.text : lastRow[part.blank.as] ?? "")).join(" ")
                              : card.attempts.at(-1)?.answer}{unit ? ` ${unit}` : ""}</small>
                          </span>
                        </div>
                      ) : rowCompletion ? (
                        // One row, several blanks: answered in one go, never told which blank is wrong.
                        <form
                          className="learning-answer-entry learning-answer-row"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!waiting) submitRow(card.task_id, Object.fromEntries(rowBlanks.map((blank) => [blank.as, (rowDraft[blank.as] ?? "").trim()])));
                          }}
                        >
                          <div className="learning-answer-row-parts">
                            {rowCompletion.parts.map((part, index) => ("text" in part ? (
                              <span key={index} className="learning-answer-row-text">{part.text}</span>
                            ) : (
                              <label key={index} className="learning-answer-row-blank">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  enterKeyHint="done"
                                  disabled={waiting}
                                  aria-label={part.blank.label ?? tr("你的答案")}
                                  aria-invalid={missingBlanks.includes(part.blank.as) || undefined}
                                  className={missingBlanks.includes(part.blank.as) ? "is-missing" : undefined}
                                  value={rowDraft[part.blank.as] ?? ""}
                                  maxLength={32}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    setRowDrafts((current) => ({ ...current, [card.task_id]: { ...(current[card.task_id] ?? {}), [part.blank.as]: value } }));
                                    if (missingBlanks.length) setUnreadableRowBlanks((current) => ({ ...current, [card.task_id]: [] }));
                                  }}
                                />
                                {part.blank.label ? <small>{part.blank.label}</small> : null}
                              </label>
                            )))}
                          </div>
                          <button type="submit" disabled={waiting || rowBlanks.every((blank) => !(rowDraft[blank.as] ?? "").trim())}>{tr("提交")}</button>
                        </form>
                      ) : (
                        <form
                          className="learning-answer-entry"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!waiting && !answered) submitAnswer(card.task_id, draft);
                          }}
                        >
                          {heldBackLabel ? <span className="learning-answer-label" data-testid="oll-answer-label">{heldBackLabel}</span> : null}
                          <input
                            type="text"
                            inputMode="text"
                            autoComplete="off"
                            enterKeyHint="done"
                            disabled={waiting || answered}
                            aria-label={heldBackLabel ?? tr("你的答案")}
                            // The forms an answer may take, in words, never an example number: an example could be the
                            // question's own answer.
                            placeholder={tr("整数、小数、分数或带分数")}
                            value={answered ? card.attempts.at(-1)?.answer ?? draft : draft}
                            maxLength={32}
                            onChange={(event) => {
                              const value = event.target.value;
                              setAnswerDrafts((current) => ({ ...current, [card.task_id]: value }));
                              if (unreadableAnswerTask === card.task_id) setUnreadableAnswerTask(null);
                            }}
                          />
                          {unit ? <span className="learning-answer-unit">{unit}</span> : null}
                          <button type="submit" disabled={waiting || answered || !draft.trim()}>{tr("提交")}</button>
                        </form>
                      )}
                      {answered ? (
                        // A held-back answer answered: the success line in the feedback row, the form kept (disabled)
                        // above it, so the box keeps its height and the board does not re-frame (OLL decision 0044).
                        <div className="learning-student-task-feedback is-success">
                          <CheckCircle2 size={17} />
                          <span>
                            {taskReactions === NEUTRAL_REACTIONS
                              ? card.success_message ? <LessonText text={card.success_message} /> : NEUTRAL_REACTIONS.taskSucceeded
                              : taskReactions.taskSucceeded}
                          </span>
                        </div>
                      ) : null}
                      {!locked && card.status !== "succeeded" ? (
                        missingBlanks.length > 0 ? (
                          <div className="learning-student-task-feedback">
                            <span>{tr("每个空都填一个数。")}</span>
                          </div>
                        ) : unreadableAnswerTask === card.task_id ? (
                          <div className="learning-student-task-feedback">
                            <span>{tr("请写一个数：整数、小数、分数或带分数。")}</span>
                          </div>
                        ) : attempts > 0 ? (
                          <div className="learning-student-task-feedback">
                            <span>
                              {mistake === "form"
                                ? heldBack?.form === "as_drawn" ? tr("数值对了，照卡片上画的样子写成分数。") : tr("数值对了，再写成最简分数。")
                                : card.status === "needs_hint"
                                  ? taskReactions.taskNeedsHint
                                  : taskReactions.answerRetry}
                            </span>
                            <small>{tr("已尝试") + " "}{attempts} {tr("次")}</small>
                          </div>
                        ) : heldBack ? (
                          // The held-back answer's feedback row is kept from the start, empty, so the first answer
                          // does not grow the box (OLL decision 0044).
                          <div className="learning-student-task-feedback is-reserved" aria-hidden="true"><span>&nbsp;</span></div>
                        ) : null
                      ) : heldBack && waiting ? (
                        <div className="learning-student-task-feedback is-reserved" aria-hidden="true"><span>&nbsp;</span></div>
                      ) : null}
                      {card.current_hint ? (
                        <div className="learning-student-task-hint" role="status">
                          <Lightbulb size={16} />
                          <span><LessonText text={card.current_hint} /></span>
                        </div>
                      ) : null}
                      {!locked && card.status !== "succeeded" && attempts > 0
                        && card.hints_revealed < card.hints.length ? (
                        <div className="learning-student-task-actions">
                          <button type="button" onClick={() => requestTaskHint(card.task_id)}>
                            <Lightbulb size={15} />
                            {card.current_hint ? tr("下一个提示") : tr("给我提示")}
                          </button>
                        </div>
                      ) : null}
                    </article>
                  </section>
                );
              })}
              {selectionQuestionOpen
                ? preparedSelection?.candidates.map((candidate, index) => (
                    <div
                      key={candidate.target_id}
                      className={selectedBoardTargetIds.includes(candidate.target_id)
                        ? "learning-selection-target-highlight is-selected"
                        : "learning-selection-target-highlight"}
                      style={{
                        left: candidate.world_bounds.x,
                        top: candidate.world_bounds.y,
                        width: candidate.world_bounds.width,
                        height: candidate.world_bounds.height,
                      }}
                      aria-hidden="true"
                    >
                      <span>{index + 1}</span>
                    </div>
                  ))
                : null}
              <SelectionEnhancementLayer
                artifacts={selectionEnhancements.filter((artifact) => artifact.response.kind !== "board_writing")}
                sources={selectionSources}
                questions={questions.filter((question) => !selectionEnhancements.some((artifact) =>
                  artifact.turn_id === question.id && artifact.response.kind === "board_writing"))}
                currentDocumentVersion={inkState.document_version}
                cardLayouts={selectionCardLayouts}
                occupiedRects={selectionCardOccupiedRects}
                visibleBoardBounds={visibleBoardBounds}
                currentSourceBoundsById={currentSelectionSourceBoundsById}
                clientToBoardPoint={(point) => {
                  const viewport = viewportRef.current;
                  const view = mountedRef.current?.view;
                  if (!viewport || !view) return point;
                  const rect = viewport.getBoundingClientRect();
                  return view.viewportToBoard({
                    x: point.x - rect.left,
                    y: point.y - rect.top,
                  });
                }}
                invalidTargetTurnIds={new Set(selectionEnhancements
                  .filter((artifact) =>
                    Boolean(artifact.board?.targets.length)
                    && !selectionArtifactTargetsExist(
                      artifact,
                      runtime?.board ?? null,
                    ),
                  )
                  .map((artifact) => artifact.turn_id))}
                onDelete={(turnId) =>
                  onDeleteSelectionEnhancement?.(turnId)}
                onCardLayoutChange={onSelectionCardLayoutChange}
              />
            </>,
            enhancementLayer,
          )
        : null}
    </div>
  );
}

/** @deprecated Use LearningWhiteboard. Kept for callers that still name the
 * shared whiteboard after its optional OLL course layer. */
export const OllLessonBoard = LearningWhiteboard;
