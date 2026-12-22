import type { InkDocumentRecord, InkDocumentStore, InkRuntime, InkVectorUpdate } from "octos-lesson-language/ink-runtime";
import { boardInputTargetsInteractiveUi } from "octos-lesson-language/web-runtime";
import { worksheetRegionAt, type Worksheet, type WorksheetInk, type WorksheetRegion } from "./worksheet-contract";

export interface WorksheetInkOwner { item_id: string; region: WorksheetRegion }
/** Which box each stroke was started in, by the stroke's lasting identifier. Written once, never re-derived. */
export type WorksheetInkLedger = Map<string, WorksheetInkOwner & { drawn_at?: string }>;
type LedgerRecord = InkDocumentRecord & { worksheet_owners?: [string, WorksheetInkOwner & { drawn_at?: string }][] };

export const worksheetInkStorageKey = (worksheet: Worksheet) => `octos-learning-ink:v1:${worksheet.session_id}:worksheet:${worksheet.worksheet_id}`;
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

interface NativeBatch { action?: string; pointerId?: number; points?: { x: number; y: number }[] }
type NativeWindow = Window & {
  OctosNativeInk?: { cancel?: (pointerId: number) => void };
  __octosNativeInkBatch?: (batch: NativeBatch) => void;
};
interface Mirrored { z: number; element: SVGGElement }

export interface WorksheetInkTracker {
  /** The learner's strokes now, saved first. Strokes with no owner, and any the program wrote, are left out. */
  freeze(): Promise<WorksheetInk>;
  /** Call before the ink runtime is destroyed. */
  destroy(): void;
}

/**
 * Records, as each stroke is made, the question and box it was started in. A stroke started outside every box is
 * refused: it is never given to the nearest one. A piece left by the eraser keeps its stroke's owner.
 *
 * It reads the runtime's vector updates, which can be read only once, and so hands them on to the Android mirror.
 */
export function trackWorksheetInk({ ink, view, viewport, worksheet, ledger, onActiveItem, onRefused, onAnswered }: {
  ink: InkRuntime;
  view: { viewportToBoard(point: { x: number; y: number }): { x: number; y: number }; isPanOverrideActive?(): boolean };
  viewport: HTMLElement;
  worksheet: Worksheet;
  ledger: WorksheetInkLedger;
  onActiveItem?: (itemId: string) => void;
  onRefused?: () => void;
  /** The questions with ink in their answer box, whenever that may have changed. */
  onAnswered?: (itemIds: string[]) => void;
}): WorksheetInkTracker {
  const hostWindow = viewport.ownerDocument.defaultView as NativeWindow;
  const starts = new Map<number, WorksheetInkOwner>();
  const refusedNative = new Set<number>();
  const strokes = new Map<string, Mirrored>();
  /** The stroke that just ended: the runtime adds it while its end is handled. */
  let ended: WorksheetInkOwner | null = null;
  let mode = ink.state.mode;
  let revision: number | undefined;
  let lastRoot: SVGSVGElement | undefined;
  let forMirror: { full: boolean; upsert: Set<string>; removed: Set<string> } = { full: true, upsert: new Set(), removed: new Set() };

  const ownerAt = (clientX: number, clientY: number) => {
    const rect = viewport.getBoundingClientRect();
    return worksheetRegionAt(worksheet, view.viewportToBoard({ x: clientX - rect.left, y: clientY - rect.top }));
  };

  const readUpdate = ink.getVectorInkUpdate.bind(ink);
  const drain = () => {
    const update = readUpdate();
    if (update.kind === "full") {
      strokes.clear();
      lastRoot = update.root;
      forMirror = { full: true, upsert: new Set(), removed: new Set() };
    }
    for (const id of update.remove_ids) { strokes.delete(id); forMirror.upsert.delete(id); forMirror.removed.add(id); }
    for (const { id, z_index, element } of update.upsert) {
      strokes.set(id, { z: z_index, element });
      forMirror.upsert.add(id);
      if (ledger.has(id) || element.querySelector('[data-octos-ink-origin="ai"]')) continue;
      const drawnAt = element.querySelector("[data-octos-ink-drawn-at]")?.getAttribute("data-octos-ink-drawn-at") ?? undefined;
      const parent = drawnAt === undefined ? undefined : [...ledger.values()].find((owner) => owner.drawn_at === drawnAt);
      const owner = parent ?? ended;
      if (!parent) ended = null;
      if (owner) ledger.set(id, { item_id: owner.item_id, region: owner.region, ...(drawnAt === undefined ? {} : { drawn_at: drawnAt }) });
    }
    onAnswered?.([...new Set([...strokes.keys()].flatMap((id) => {
      const owner = ledger.get(id);
      return owner?.region === "answer" ? [owner.item_id] : [];
    }))]);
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

  const begin = (pointerId: number, owner: WorksheetInkOwner) => { starts.set(pointerId, owner); onActiveItem?.(owner.item_id); };
  const end = (pointerId: number, cancelled: boolean) => { ended = cancelled ? null : starts.get(pointerId) ?? null; starts.delete(pointerId); };

  // On the window, so both run before the runtime's own handler on the board. The APK draws touch and pen itself.
  const nativeOwns = (event: PointerEvent) => Boolean(hostWindow.OctosNativeInk) && event.pointerType !== "mouse";
  const onPointerDown = (event: PointerEvent) => {
    if (mode !== "draw" || event.button !== 0 || !viewport.contains(event.target as Node) || nativeOwns(event)
      || view.isPanOverrideActive?.() || boardInputTargetsInteractiveUi(event.composedPath())) return;
    const owner = ownerAt(event.clientX, event.clientY);
    if (owner) { begin(event.pointerId, owner); return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    onRefused?.();
  };
  const onPointerEnd = (event: PointerEvent) => { if (starts.has(event.pointerId)) end(event.pointerId, event.type === "pointercancel"); };
  hostWindow.addEventListener("pointerdown", onPointerDown, true);
  hostWindow.addEventListener("pointerup", onPointerEnd, true);
  hostWindow.addEventListener("pointercancel", onPointerEnd, true);

  const nativeBatch = hostWindow.__octosNativeInkBatch;
  const trackedBatch = (batch: NativeBatch) => {
    const pointerId = Number(batch?.pointerId);
    if (batch?.action === "down" && mode === "draw") {
      const first = batch.points?.[0];
      const target = first ? viewport.ownerDocument.elementFromPoint(first.x, first.y) : null;
      if (first && target && !target.closest('[data-oll-ink-input="ignore"],[contenteditable="true"],a,button,input,select,textarea')) {
        const owner = ownerAt(first.x, first.y);
        if (!owner) {
          refusedNative.add(pointerId);
          try { hostWindow.OctosNativeInk?.cancel?.(pointerId); } catch { /* The Activity may be closing. */ }
          onRefused?.();
          return;
        }
        refusedNative.delete(pointerId);
        begin(pointerId, owner);
      }
    } else if (refusedNative.has(pointerId)) {
      if (batch.action === "up" || batch.action === "cancel") refusedNative.delete(pointerId);
      return;
    } else if (batch?.action === "up" || batch?.action === "cancel") end(pointerId, batch.action === "cancel");
    nativeBatch?.(batch);
  };
  if (nativeBatch) hostWindow.__octosNativeInkBatch = trackedBatch;

  return {
    async freeze() {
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
