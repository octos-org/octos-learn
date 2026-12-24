import type { CameraSnapshot } from "octos-lesson-language/web-runtime";
import type { InkDocumentRecord, InkDocumentStore, InkRuntime, InkVectorUpdate, InkZone } from "octos-lesson-language/ink-runtime";
import { boardInputTargetsInteractiveUi } from "octos-lesson-language/web-runtime";
import type { WhiteboardRect } from "../whiteboard-placement";
import { worksheetRegionAt, writingBoxes, type Worksheet, type WorksheetInk, type WorksheetRegion } from "./worksheet-contract";
import type { BoardCamera } from "./worksheet-geometry";

export interface WorksheetInkOwner { item_id: string; region: WorksheetRegion }
/** Which box each stroke was started in, by the stroke's lasting identifier. Written once, never re-derived. */
export type WorksheetInkLedger = Map<string, WorksheetInkOwner>;
type LedgerRecord = InkDocumentRecord & { worksheet_owners?: [string, WorksheetInkOwner][] };

/** Under its board, and with the account whose worksheet it is (deleted-boards.ts reads both). */
export const worksheetInkStorageKey = (owner: string, worksheet: Worksheet) => `octos-learning-ink:v1:${worksheet.session_id}:worksheet:${owner}:${worksheet.worksheet_id}`;
export const worksheetInkDocumentId = (worksheet: Worksheet) => `worksheet:${worksheet.worksheet_id}:student-ink`;

/** Editors being closed, by document: opening one again waits for its last save, or it would load the ink before it. */
const closing = new Map<string, Promise<unknown>>();
export function worksheetInkClosing(key: string, closed: Promise<unknown> | undefined): void {
  if (!closed) return;
  const settled = closed.catch(() => undefined).then(() => { if (closing.get(key) === settled) closing.delete(key); });
  closing.set(key, settled);
}

/** Saves the ledger inside the ink document's own record, so ink and its owners are always stored together. */
export function worksheetInkStore(base: InkDocumentStore, ledger: WorksheetInkLedger): InkDocumentStore {
  return {
    async load(key) {
      await closing.get(key);
      const record = await base.load(key) as LedgerRecord | null;
      for (const [id, owner] of record?.worksheet_owners ?? []) ledger.set(id, owner);
      return record;
    },
    save: (key, record) => base.save(key, { ...record, worksheet_owners: [...ledger] } as LedgerRecord),
    ...(base.remove ? { remove: (key: string) => base.remove!(key) } : {}),
  };
}

const hasRoom = (zone: InkZone) => zone.right > zone.left && zone.bottom > zone.top;
/** A box on the board as it is on the screen now, cut at the edge of the board. */
function onScreen(box: WhiteboardRect, camera: BoardCamera, board: InkZone): InkZone {
  const left = board.left + camera.panX + box.x * camera.scale, top = board.top + camera.panY + box.y * camera.scale;
  return { left: Math.max(left, board.left), top: Math.max(top, board.top), right: Math.min(left + box.width * camera.scale, board.right), bottom: Math.min(top + box.height * camera.scale, board.bottom) };
}
/** Whole px inside it, so a press there is in it. */
const inward = ({ left, top, right, bottom }: InkZone): InkZone => ({ left: Math.ceil(left), top: Math.ceil(top), right: Math.floor(right), bottom: Math.floor(bottom) });
/** Whole px around it, so a press in it is there. */
const outward = ({ left, top, right, bottom }: InkZone): InkZone => ({ left: Math.floor(left), top: Math.floor(top), right: Math.ceil(right), bottom: Math.ceil(bottom) });
/** While a worksheet is answered the pen writes in its boxes only; anywhere else it moves the board. */
export const worksheetInkZones = (worksheet: Worksheet, camera: BoardCamera, board: InkZone): InkZone[] =>
  writingBoxes(worksheet).map(({ box }) => inward(onScreen(box, camera, board))).filter(hasRoom);
/**
 * Once it is handed in, the board's own ink goes round the worksheet: a pen on the paper moves the board. Null, for
 * anywhere, as long as none of the worksheet is on screen, not even a part of a pixel.
 */
export function inkZonesBeside(worksheet: Worksheet, camera: BoardCamera, board: InkZone): InkZone[] | null {
  const seen = onScreen(worksheet.frame, camera, board), paper = outward(seen);
  if (!hasRoom(seen)) return null;
  return [
    { left: board.left, top: board.top, right: board.right, bottom: paper.top }, { left: board.left, top: paper.bottom, right: board.right, bottom: board.bottom },
    { left: board.left, top: paper.top, right: paper.left, bottom: paper.bottom }, { left: paper.right, top: paper.top, right: board.right, bottom: paper.bottom },
  ].filter(hasRoom);
}

interface NativeBatch { action?: string; pointerId?: number; points?: { x: number; y: number }[] }
type NativeWindow = Window & {
  OctosNativeInk?: object;
  __octosNativeInkBatch?: (batch: NativeBatch) => void;
};
/** Of several strokes erased together, the one a piece was left of: a piece keeps most points of its stroke's outline. */
function strokeOfPiece(piece: SVGGElement, erased: { owner: WorksheetInkOwner; element: SVGGElement }[]): WorksheetInkOwner | undefined {
  const points = (element: SVGGElement) => [...element.querySelectorAll("path")].flatMap((path) => (path.getAttribute("d") ?? "").match(/-?[\d.]+[ ,]-?[\d.]+/gu) ?? []);
  const own = new Set(points(piece));
  const shared = ({ element }: { element: SVGGElement }) => new Set(points(element).filter((point) => own.has(point))).size;
  return erased.reduce<{ owner?: WorksheetInkOwner; count: number }>((best, stroke) => {
    const count = shared(stroke);
    return count > best.count ? { owner: stroke.owner, count } : best;
  }, { count: -1 }).owner;
}

interface Mirrored { z: number; element: SVGGElement }

export interface WorksheetInkTracker {
  /**
   * The learner's strokes now, saved first: what the editor shows is what is handed in. It waits for the saved ink to be
   * back, and fails if it could not be: an empty sheet must never stand in for one that was not read. Strokes the
   * program wrote are left out.
   */
  freeze(): Promise<WorksheetInk>;
  /** Call before the ink runtime is destroyed. */
  destroy(): void;
}

/**
 * Records, as each stroke is made, the question and box it was started in. Outside every box nothing is written: the ink
 * runtime leaves such a press to the board (`worksheetInkZones`). The runtime reports each change by itself, so a new
 * stroke in a change that removed nothing was just drawn, and one in a change that removed strokes is a piece of one of those.
 *
 * It reads the runtime's vector updates, which can be read only once, and so hands them on to the Android mirror.
 */
export function trackWorksheetInk({ ink, view, viewport, worksheet, ledger, onActiveItem, onAnswered }: {
  ink: InkRuntime;
  view: { getCameraSnapshot?(): CameraSnapshot; viewportToBoard(point: { x: number; y: number }): { x: number; y: number }; isPanOverrideActive?(): boolean };
  viewport: HTMLElement;
  worksheet: Worksheet;
  ledger: WorksheetInkLedger;
  onActiveItem?: (itemId: string) => void;
  /** The questions with ink in their answer box, whenever that may have changed. */
  onAnswered?: (itemIds: string[]) => void;
}): WorksheetInkTracker {
  const hostWindow = viewport.ownerDocument.defaultView as NativeWindow;
  const starts = new Map<number, WorksheetInkOwner>();
  /**
   * The stroke the APK draws now. It draws one at a time, so the next one ends this, also when the runtime had it taken
   * back: of that nothing is told here.
   */
  let nativeStroke: { id: number; owner: WorksheetInkOwner | null } | null = null;
  const strokes = new Map<string, Mirrored>();
  const answerCounts = new Map<string, number>();
  const countAnswer = (id: string, delta: number) => {
    const owner = ledger.get(id);
    if (owner?.region !== "answer") return;
    const count = (answerCounts.get(owner.item_id) ?? 0) + delta;
    if (count > 0) answerCounts.set(owner.item_id, count);
    else answerCounts.delete(owner.item_id);
  };
  /** The stroke that just ended: the runtime adds it while its end is handled. */
  let ended: WorksheetInkOwner | null = null;
  let mode = ink.state.mode;
  let revision: number | undefined;
  let lastRoot: SVGSVGElement | undefined;
  let forMirror: { full: boolean; upsert: Set<string>; removed: Set<string> } = { full: true, upsert: new Set(), removed: new Set() };

  const ownerAt = (clientX: number, clientY: number) => {
    const snapshot = view.getCameraSnapshot?.();
    if (snapshot) {
      const { camera, viewport: bounds } = snapshot;
      return worksheetRegionAt(worksheet, {
        x: (clientX - bounds.left - camera.panX) / camera.scale,
        y: (clientY - bounds.top - camera.panY) / camera.scale,
      });
    }
    const rect = viewport.getBoundingClientRect();
    return worksheetRegionAt(worksheet, view.viewportToBoard({ x: clientX - rect.left, y: clientY - rect.top }));
  };

  /**
   * The box a stroke of the APK begins in, by where it lies on the board: its messages can come long after the touch,
   * when the board has moved, and it is added only once the page's own event of the touch has come too.
   */
  const nativeStart = (element: SVGGElement): WorksheetInkOwner | null => {
    if (!hostWindow.OctosNativeInk) return null;
    const start = /^\s*M\s*(-?[\d.]+)[ ,]\s*(-?[\d.]+)/iu.exec(element.querySelector('path[fill="none"]')?.getAttribute("d") ?? "");
    return start && worksheetRegionAt(worksheet, { x: Number(start[1]), y: Number(start[2]) });
  };

  const readUpdate = ink.getVectorInkUpdate.bind(ink);
  const drain = () => {
    const update = readUpdate();
    const present = new Set(update.upsert.map(({ id }) => id));
    const erased = (update.kind === "full" ? [...strokes.keys()] : update.remove_ids).flatMap((id) => {
      const owner = ledger.get(id), element = strokes.get(id)?.element;
      return owner && element && !present.has(id) ? [{ owner, element }] : [];
    });
    if (update.kind === "full") {
      strokes.clear();
      answerCounts.clear();
      lastRoot = update.root;
      forMirror = { full: true, upsert: new Set(), removed: new Set() };
    }
    for (const id of update.remove_ids) {
      if (strokes.delete(id)) countAnswer(id, -1);
      forMirror.upsert.delete(id);
      forMirror.removed.add(id);
    }
    for (const { id, z_index, element } of update.upsert) {
      const added = !strokes.has(id);
      strokes.set(id, { z: z_index, element });
      forMirror.upsert.add(id);
      if (!ledger.has(id) && !element.querySelector('[data-octos-ink-origin="ai"]')) {
        const native = erased.length ? null : nativeStart(element);
        const owner = erased.length ? strokeOfPiece(element, erased) : native ?? ended;
        if (!erased.length) ended = null;
        if (owner) ledger.set(id, { item_id: owner.item_id, region: owner.region });
        if (native && starts.size === 0) onActiveItem?.(native.item_id);
      }
      if (added) countAnswer(id, 1);
    }
    onAnswered?.([...answerCounts.keys()]);
  };
  ink.getVectorInkUpdate = (): InkVectorUpdate => {
    drainIfChanged();
    const { full, upsert, removed } = forMirror;
    const ids = full ? [...strokes.keys()] : [...upsert];
    forMirror = { full: false, upsert: new Set(), removed: new Set() };
    return {
      kind: full ? "full" : "delta", revision: revision ?? 0,
      upsert: ids.flatMap((id) => {
        const stroke = strokes.get(id);
        return stroke ? [{ id, z_index: stroke.z, element: stroke.element.cloneNode(true) as SVGGElement }] : [];
      }),
      remove_ids: [...removed],
      ...(full && lastRoot ? { root: lastRoot.cloneNode(true) as SVGSVGElement } : {}),
    };
  };
  const drainIfChanged = () => {
    const current = ink.state.content_revision;
    if (current === revision) return;
    revision = current;
    drain();
  };
  const unsubscribe = ink.subscribe((state) => {
    mode = state.mode;
    if (state.content_revision !== revision) { revision = state.content_revision; drain(); }
  });

  const begin = (pointerId: number, owner: WorksheetInkOwner) => {
    // A second contact during a stroke is a palm: the learner is still at the question they are writing in.
    if (starts.size === 0) onActiveItem?.(owner.item_id);
    starts.set(pointerId, owner);
  };
  const end = (pointerId: number) => { ended = starts.get(pointerId) ?? null; starts.delete(pointerId); };

  // On the window, so both run before the runtime's own handler on the board. The APK draws touch and pen itself.
  const nativeOwns = (event: PointerEvent) => Boolean(hostWindow.OctosNativeInk) && event.pointerType !== "mouse";
  const onPointerDown = (event: PointerEvent) => {
    if (mode !== "draw" || event.button !== 0 || !viewport.contains(event.target as Node) || nativeOwns(event)
      || view.isPanOverrideActive?.() || boardInputTargetsInteractiveUi(event.composedPath())) return;
    const owner = ownerAt(event.clientX, event.clientY);
    if (owner) begin(event.pointerId, owner);
  };
  // The runtime keeps a stroke the browser cancelled, as far as it was drawn: it is on the sheet, so it has its owner.
  const onPointerEnd = (event: PointerEvent) => { if (starts.has(event.pointerId)) end(event.pointerId); };
  hostWindow.addEventListener("pointerdown", onPointerDown, true);
  hostWindow.addEventListener("pointerup", onPointerEnd, true);
  hostWindow.addEventListener("pointercancel", onPointerEnd, true);

  const nativeBatch = hostWindow.__octosNativeInkBatch;
  const trackedBatch = (batch: NativeBatch) => {
    const pointerId = Number(batch?.pointerId);
    if (batch?.action === "down") nativeStroke = null;
    if (batch?.action === "down" && mode === "draw") {
      const first = batch.points?.[0];
      const target = first ? viewport.ownerDocument.elementFromPoint(first.x, first.y) : null;
      if (first && target && !target.closest('[data-oll-ink-input="ignore"],[contenteditable="true"],a,button,input,select,textarea')) {
        const owner = ownerAt(first.x, first.y);
        // Outside the boxes only an older APK draws; the runtime has it take the line back.
        // Not yet the question in hand: the runtime may find that the touch was the board's.
        nativeStroke = { id: pointerId, owner };
      }
    } else if (batch?.action === "up") {
      ended = nativeStroke?.id === pointerId ? nativeStroke.owner : null;
      nativeStroke = null;
    }
    // The runtime drops a stroke the APK cancelled: it is neither shown nor handed in.
    else if (batch?.action === "cancel" && nativeStroke?.id === pointerId) nativeStroke = null;
    nativeBatch?.(batch);
  };
  if (nativeBatch) hostWindow.__octosNativeInkBatch = trackedBatch;

  return {
    async freeze() {
      await ink.ready;
      await ink.saveNow();
      drainIfChanged();
      return {
        format: "octos.worksheet-ink", version: 1,
        strokes: [...strokes].sort(([, left], [, right]) => left.z - right.z).flatMap(([id, { element }]) => {
          const owner = ledger.get(id);
          const paths = [...element.querySelectorAll("path")].map((path) => ({
            d: path.getAttribute("d") ?? "",
            fill: path.getAttribute("fill") ?? "none",
            stroke: path.getAttribute("stroke") ?? "none",
            stroke_width: Number(path.getAttribute("stroke-width") ?? 0) || 0,
          })).filter((path) => path.d);
          return owner && paths.length ? [{ stroke_id: id, item_id: owner.item_id, region: owner.region, paths }] : [];
        }),
      };
    },
    destroy() {
      unsubscribe();
      hostWindow.removeEventListener("pointerdown", onPointerDown, true);
      hostWindow.removeEventListener("pointerup", onPointerEnd, true);
      hostWindow.removeEventListener("pointercancel", onPointerEnd, true);
      if (nativeBatch && hostWindow.__octosNativeInkBatch === trackedBatch) hostWindow.__octosNativeInkBatch = nativeBatch;
    },
  };
}
