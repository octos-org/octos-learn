import type { CameraSnapshot } from "octos-lesson-language/web-runtime";

const ANDROID_INK_IDLE_PIXEL_BUDGET = 3840 * 2160;
const ANDROID_INK_INTERACTION_PIXEL_BUDGET = 1920 * 1080;
const RESTORE_IDLE_DENSITY_MS = 180;

interface InkDisplay {
  setDevicePixelRatio: (ratio: number) => Promise<void> | undefined;
}

interface InkVectorComponent {
  id: string;
  z_index: number;
  element: SVGGElement;
}

interface InkVectorUpdate {
  kind: "full" | "delta";
  revision: number;
  upsert: InkVectorComponent[];
  remove_ids: string[];
  root?: SVGSVGElement;
}

interface InkRuntimeWithDisplay {
  editor?: {
    display?: InkDisplay;
    toSVG?: () => SVGElement;
  };
  host?: HTMLElement;
  subscribe?: (
    listener: (state: InkMirrorState) => void,
  ) => () => void;
  getVectorInkUpdate?: () => InkVectorUpdate;
}

interface InkMirrorState {
  content_revision?: number;
  document_version?: number;
  component_count?: number;
}

interface CameraState {
  panX: number;
  panY: number;
  scale: number;
}

interface CameraSource {
  subscribeCamera: (listener: (camera: CameraState, snapshot?: CameraSnapshot) => void) => () => void;
}

interface AndroidVectorInkMirror {
  updateCamera: (camera: CameraState, snapshot?: CameraSnapshot) => void;
  destroy: () => void;
}

export interface InkPixelRatioInput {
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
}

function pixelRatioForBudget(
  { cssWidth, cssHeight, devicePixelRatio }: InkPixelRatioInput,
  pixelBudget: number,
): number {
  if (
    !Number.isFinite(cssWidth)
    || !Number.isFinite(cssHeight)
    || cssWidth <= 0
    || cssHeight <= 0
  ) return Math.max(0.1, devicePixelRatio || 1);

  const budgetRatio = Math.sqrt(pixelBudget / (cssWidth * cssHeight));
  return Math.max(0.1, Math.min(devicePixelRatio || 1, budgetRatio));
}

/** Native-density target used while the whiteboard camera is stationary. */
export function androidInkPixelRatio(input: InkPixelRatioInput): number {
  return pixelRatioForBudget(input, ANDROID_INK_IDLE_PIXEL_BUDGET);
}

/** 1080p target used only while the learner is panning or zooming. */
export function androidInteractiveInkPixelRatio(
  input: InkPixelRatioInput,
): number {
  return pixelRatioForBudget(input, ANDROID_INK_INTERACTION_PIXEL_BUDGET);
}

function sameCamera(left: CameraState, right: CameraState): boolean {
  return Math.abs(left.panX - right.panX) < 0.01
    && Math.abs(left.panY - right.panY) < 0.01
    && Math.abs(left.scale - right.scale) < 0.0001;
}

/**
 * True when committed ink is shown by the SVG mirror, leaving the js-draw
 * canvases transparent and used only for editing mechanics.
 */
function usesAndroidVectorInkMirror(
  runtime: unknown,
  viewport: HTMLElement,
): boolean {
  const inkRuntime = runtime as InkRuntimeWithDisplay;
  const hostWindow = viewport.ownerDocument.defaultView as (
    Window & { OctosNativeInk?: unknown }
  ) | null;
  // Keep ordinary Android-mode browser previews on js-draw. The SVG mirror is
  // paired with the APK's native live-stroke overlay so ink stays visible from
  // pointer-down through the committed vector handoff.
  return Boolean(
    hostWindow?.OctosNativeInk
    && (inkRuntime.getVectorInkUpdate || inkRuntime.editor?.toSVG)
    && inkRuntime.host
    && inkRuntime.subscribe,
  );
}

function configureAndroidVectorInkMirror(
  runtime: InkRuntimeWithDisplay,
  viewport: HTMLElement,
): AndroidVectorInkMirror | null {
  if (!usesAndroidVectorInkMirror(runtime, viewport)) return null;
  const hostWindow = viewport.ownerDocument.defaultView!;
  const editor = runtime.editor;
  const exportFullSvg = editor?.toSVG?.bind(editor);
  const host = runtime.host!;

  let camera: CameraState = { panX: 0, panY: 0, scale: 1 };
  let vector: SVGElement | null = null;
  let renderedStateKey: string | undefined;
  let pendingStateKey: string | undefined;
  let renderFrame: number | undefined;

  let width = viewport.clientWidth, height = viewport.clientHeight;
  let base = camera, pad = 0;
  const elements = new Map<string, SVGElement>();
  const order: { id: string; z: number }[] = [];

  // A moving root starts at (-pad, -pad) in screen space. Its viewBox
  // includes the same margin in board units, so rebasing never shifts ink.
  const rebase = (target: SVGElement, margin = 0) => {
    base = camera;
    pad = margin;
    const scale = Math.max(0.01, base.scale);
    target.style.transform = "";
    target.style.willChange = pad ? "transform" : "";
    target.style.left = target.style.top = pad ? `-${pad}px` : "";
    target.style.overflow = pad ? "hidden" : "";
    target.setAttribute("width", pad ? String(width + 2 * pad) : "100%");
    target.setAttribute("height", pad ? String(height + 2 * pad) : "100%");
    target.setAttribute("viewBox", [
      (-base.panX - pad) / scale, (-base.panY - pad) / scale,
      (width + 2 * pad) / scale, (height + 2 * pad) / scale,
    ].join(" "));
  };
  const replaceRoot = (next: SVGElement) => {
    next.classList.add("oll-android-vector-ink");
    next.setAttribute("aria-hidden", "true");
    next.setAttribute("preserveAspectRatio", "none");
    next.style.transformOrigin = "0 0";
    rebase(next);
    if (vector) vector.replaceWith(next);
    else host.prepend(next);
    vector = next;
    host.dataset.androidVectorInk = "";
  };
  const remove = (id: string) => {
    const element = elements.get(id);
    if (!element) return;
    element.remove();
    elements.delete(id);
    order.splice(order.findIndex((entry) => entry.id === id), 1);
  };
  const insert = (parent: SVGElement | DocumentFragment, { id, z_index: z, element }: InkVectorComponent) => {
    remove(id);
    elements.set(id, element);
    if (!order.length || order[order.length - 1]!.z <= z) {
      order.push({ id, z });
      parent.append(element);
      return;
    }
    // Upper bound preserves arrival order among equal z values.
    let low = 0, high = order.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (order[mid]!.z <= z) low = mid + 1;
      else high = mid;
    }
    parent.insertBefore(element, elements.get(order[low]!.id)!);
    order.splice(low, 0, { id, z });
  };
  const renderLegacy = () => {
    const next = exportFullSvg?.();
    if (!next) return;
    elements.clear();
    order.length = 0;
    replaceRoot(next);
  };
  const render = () => {
    if (!runtime.getVectorInkUpdate) {
      renderLegacy();
      return;
    }
    const update = runtime.getVectorInkUpdate();
    if (update.kind === "full") {
      if (!update.root) {
        renderLegacy();
        return;
      }
      elements.clear();
      order.length = 0;
      const fragment = viewport.ownerDocument.createDocumentFragment();
      const sorted = update.upsert.every((entry, i, all) => !i || all[i - 1]!.z_index <= entry.z_index);
      for (const entry of sorted ? update.upsert : [...update.upsert].sort((a, b) => a.z_index - b.z_index)) {
        insert(fragment, entry);
      }
      update.root.append(fragment);
      replaceRoot(update.root);
      return;
    } else if (!vector) {
      renderLegacy();
      return;
    }
    if (pad) rebase(vector);
    for (const id of update.remove_ids) remove(id);
    for (const component of update.upsert) insert(vector, component);
  };

  const onRuntimeState = (state: InkMirrorState) => {
    // Restoring a persisted SVG changes the document version and component
    // set, but intentionally leaves content_revision at zero because hydration
    // is not a learner edit. Track all three values so the initial empty state
    // cannot suppress the first restored vector frame on Android.
    const stateKey = [
      state.document_version ?? "?",
      state.content_revision ?? "?",
      state.component_count ?? "?",
    ].join(":");
    if (stateKey === renderedStateKey) return;
    pendingStateKey = stateKey;

    // Render the initial document immediately. Later content mutations are
    // coalesced to one vector update per display frame; save/selection/mode
    // notifications carrying the same revision do no work at all.
    if (!vector) {
      render();
      renderedStateKey = stateKey;
      return;
    }
    if (renderFrame !== undefined) return;
    renderFrame = hostWindow.requestAnimationFrame(() => {
      renderFrame = undefined;
      render();
      renderedStateKey = pendingStateKey;
    });
  };

  const unsubscribe = runtime.subscribe!(onRuntimeState);
  return {
    updateCamera(nextCamera, snapshot) {
      camera = nextCamera;
      const resized = snapshot && (width !== snapshot.viewport.width || height !== snapshot.viewport.height);
      if (snapshot) ({ width, height } = snapshot.viewport);
      if (!vector) return;
      if (!snapshot || snapshot.settled) {
        rebase(vector);
        return;
      }
      const ratio = camera.scale / base.scale;
      const dx = camera.panX - ratio * base.panX, dy = camera.panY - ratio * base.panY;
      const edge = pad * ratio - 8;
      if (!pad || resized || ratio < 0.85 || ratio > 1.15 ||
        dx > edge || dy > edge || dx + width * ratio < width - edge || dy + height * ratio < height - edge) {
        rebase(vector, Math.min(192, Math.ceil(Math.max(width, height) * 0.18)));
        return;
      }
      const offset = pad * (1 - ratio);
      vector.style.transform = `translate3d(${dx + offset}px, ${dy + offset}px, 0) scale(${ratio})`;
    },
    destroy() {
      if (renderFrame !== undefined) hostWindow.cancelAnimationFrame(renderFrame);
      unsubscribe();
      vector?.remove();
      delete host.dataset.androidVectorInk;
    },
  };
}

export interface AndroidInkDensity {
  destroy: () => void;
  /**
   * True when committed ink is shown by the SVG mirror, leaving the js-draw
   * canvases transparent and used only for editing mechanics.
   */
  usesVectorMirror: boolean;
}

/**
 * Dynamically trade canvas resolution for camera-interaction throughput.
 *
 * Ordinary Android-mode browser previews render committed ink at up to 4K
 * while stationary, then temporarily drop js-draw to 1080p during camera
 * motion. The APK uses native Canvas for the active stroke and a persistent
 * SVG mirror for committed ink, so its hidden editing canvas stays at 1080p
 * and never pressures Android 8 into a blurry texture fallback.
 */
export function configureAndroidInkDynamicDensity(
  runtime: unknown,
  viewport: HTMLElement,
  cameraSource: CameraSource,
  devicePixelRatio = window.devicePixelRatio || 1,
): AndroidInkDensity {
  const inkRuntime = runtime as InkRuntimeWithDisplay;
  const display = inkRuntime.editor?.display;
  if (!display?.setDevicePixelRatio) {
    return { destroy: () => undefined, usesVectorMirror: false };
  }

  const input = {
    cssWidth: viewport.clientWidth,
    cssHeight: viewport.clientHeight,
    devicePixelRatio,
  };
  const interactionRatio = androidInteractiveInkPixelRatio(input);
  const vectorMirror = configureAndroidVectorInkMirror(inkRuntime, viewport);
  // The APK renders stationary committed ink as SVG. Its hidden js-draw
  // canvases only provide editing mechanics, so retaining a 4K backing store
  // wastes enough GPU memory for Android 8 WebView to downsample it after a
  // few strokes. Keep that backing store at the interaction budget instead.
  const idleRatio = vectorMirror ? interactionRatio : androidInkPixelRatio(input);
  const originalSetDevicePixelRatio = display.setDevicePixelRatio.bind(display);
  let maximumRatio = idleRatio;
  let appliedMode: "idle" | "interaction" = "idle";
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  let applyQueue = Promise.resolve();

  const applyRatio = (requestedRatio: number): Promise<void> => {
    const ratio = Math.min(requestedRatio, maximumRatio);
    applyQueue = applyQueue
      .catch(() => undefined)
      .then(() => originalSetDevicePixelRatio(ratio));
    return applyQueue;
  };
  // OLL may reapply the screen DPR after camera changes. Keep those calls
  // inside the current idle/interaction ceiling too.
  display.setDevicePixelRatio = applyRatio;
  void applyRatio(devicePixelRatio);

  const enterInteraction = () => {
    if (restoreTimer !== undefined) clearTimeout(restoreTimer);
    if (appliedMode !== "interaction") {
      appliedMode = "interaction";
      maximumRatio = interactionRatio;
      void applyRatio(devicePixelRatio);
    }
    restoreTimer = setTimeout(() => {
      restoreTimer = undefined;
      appliedMode = "idle";
      maximumRatio = idleRatio;
      void applyRatio(devicePixelRatio);
    }, RESTORE_IDLE_DENSITY_MS);
  };

  let previousCamera: CameraState | undefined;
  const unsubscribeCamera = cameraSource.subscribeCamera((camera, snapshot) => {
    vectorMirror?.updateCamera(camera, snapshot);
    if (previousCamera && !sameCamera(previousCamera, camera)) {
      enterInteraction();
    }
    previousCamera = { ...camera };
  });

  return {
    usesVectorMirror: vectorMirror !== null,
    destroy: () => {
      if (restoreTimer !== undefined) clearTimeout(restoreTimer);
      unsubscribeCamera();
      vectorMirror?.destroy();
      display.setDevicePixelRatio = originalSetDevicePixelRatio;
    },
  };
}
