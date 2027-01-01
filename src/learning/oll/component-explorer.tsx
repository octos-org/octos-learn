import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal, X } from "lucide-react";
import type {
  ComponentControlModel,
  ComponentParameterInputHandler,
  MountedInfiniteBoard,
} from "octos-lesson-language/web-runtime";
import { tr } from "@/i18n";
import type { WhiteboardRect } from "../whiteboard-placement";
import { OllComponentControls } from "./component-controls";
import { exploreFrame, type ExploreCamera } from "./explore-framing";
import { explorePlacement, type ExploreSide } from "./explore-placement";

export interface ExplorableCard {
  nodeId: string;
  models: ComponentControlModel[];
  /** The card on the board, in world units. */
  rect: WhiteboardRect;
}

/** The part of the screen a card and its panel may take, what floats in it, and the largest a card is shown. */
export interface ExploreScreen { area: WhiteboardRect; chrome: WhiteboardRect[]; maxScale: number }

/** The entry on the screen, as learning-workspace.css draws it, and its distance from the card. */
const ENTRY = { width: 64, height: 26, gap: 4 };
/** Long enough for the pointer to go from the card to its entry. */
const LEAVE_MS = 260;
/** A press that is no drag: how far it may move, on the screen, and how long it may last. */
const TAP = { distance: 8, ms: 600 };
/** What inside a card takes a press itself. */
const OWN_INPUT = "button, a, input, select, textarea, summary, iframe, [role='slider'], [role='button'], [contenteditable='true'], [data-oll-drag]";
const BELOW_WIDTH = 520;

const rectOf = (element: Element): WhiteboardRect => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left, y: top, width, height };
};
const same = (a: ExploreCamera, b: ExploreCamera) =>
  Math.abs(a.scale - b.scale) < .002 && Math.abs(a.panX - b.panX) < 1.5 && Math.abs(a.panY - b.panY) < 1.5;

/**
 * Free exploration once the lesson is over, on a board whose component controls are put away. The finished board shows
 * the lesson and nothing else; the card under the pointer, the focus or the last tap is outlined with one small entry.
 * Entering brings the card up large beside its controls, and leaving puts the learner back where they were. The panel
 * is on the screen, not on the board, so no card moves; the controls and what they record are the docked panel's own.
 */
export function ComponentExplorer({ cards, neighbours, view, viewport, screen, layer, navigating, onMove, onOpenChange, onChange }: {
  cards: readonly ExplorableCard[];
  /** Every card on the board, the lesson's and the practice's, in world units. */
  neighbours: readonly WhiteboardRect[];
  view: MountedInfiniteBoard["view"];
  viewport: () => HTMLElement | null;
  screen: () => ExploreScreen | null;
  /** The board's world layer: what is in it moves and scales with the cards. */
  layer: HTMLElement;
  /** A press moves the board. While the learner writes or selects, it is theirs and picks no card. */
  navigating: boolean;
  onMove: (camera: ExploreCamera) => void;
  /** The card opened, and null when it is left, also for the next one. */
  onOpenChange: (nodeId: string | null) => void;
  onChange: ComponentParameterInputHandler;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = cards.find((card) => card.nodeId === openId);
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [tappedId, setTappedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const activeId = focusedId ?? (navigating ? pointedId ?? tappedId : null);
  const panel = useRef<HTMLElement | null>(null);
  const entries = useRef(new Map<string, HTMLButtonElement>());
  const [place, setPlace] = useState<{ nodeId: string; side: ExploreSide; x: number; y: number; width: number; maxHeight: number } | null>(null);
  const panelId = useId();
  const cardElement = useCallback((nodeId: string) =>
    [...viewport()?.querySelectorAll<HTMLElement>(".board-node") ?? []].find((card) => card.dataset.id === nodeId) ?? null, [viewport]);
  /** Where the learner was before the first card was opened, and where this put the camera. */
  const visit = useRef<{ home: ExploreCamera; target: ExploreCamera } | null>(null);
  const latest = useRef({ cards, neighbours, screen, onMove, onOpenChange });
  useLayoutEffect(() => { latest.current = { cards, neighbours, screen, onMove, onOpenChange }; });

  // Which card the pointer is over, and which one a tap picked. The board keeps every press: nothing here stops one.
  const ids = cards.map((card) => card.nodeId).join("\n");
  useEffect(() => {
    const board = viewport();
    if (!board || !navigating) return;
    const known = new Set(ids.split("\n"));
    const cardOf = (target: EventTarget | null) => {
      const id = target instanceof Element ? target.closest<HTMLElement>(".board-node")?.dataset.id : undefined;
      return id && known.has(id) ? id : null;
    };
    const isEntry = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(".learning-explore-entry"));
    let leaving: number | undefined;
    const stay = () => { window.clearTimeout(leaving); leaving = undefined; };
    // Counted from the first move off the card, however long the hand keeps moving.
    const leave = () => { leaving ??= window.setTimeout(() => { leaving = undefined; setPointedId(null); }, LEAVE_MS); };
    let resting: { x: number; y: number } | null = null;
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      // A board that moves under a resting mouse points at nothing: only a hand that moves does.
      const still = resting?.x === event.clientX && resting.y === event.clientY;
      resting = { x: event.clientX, y: event.clientY };
      if (still || event.buttons) return;
      const id = cardOf(event.target);
      if (!id && !isEntry(event.target)) { leave(); return; }
      stay();
      if (!id) return;
      // The latest hand wins: a picture still focused from the keyboard gives way to the one pointed at.
      setPointedId(id);
      setFocusedId(null);
    };
    let press: { id: number; x: number; y: number; at: number; card: string | null } | null = null;
    const down = (event: PointerEvent) => {
      const own = event.target instanceof Element && event.target.closest(OWN_INPUT);
      press = !event.isPrimary || event.button > 0 || own ? null
        : { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, card: cardOf(event.target) };
    };
    const up = (event: PointerEvent) => {
      const tap = press && press.id === event.pointerId && event.timeStamp - press.at < TAP.ms
        && Math.hypot(event.clientX - press.x, event.clientY - press.y) < TAP.distance ? press : null;
      press = null;
      if (!tap) return;
      setTappedId(tap.card);
      setFocusedId(null);
    };
    const cancel = () => { press = null; };
    board.addEventListener("pointermove", over, { passive: true });
    board.addEventListener("pointerleave", leave);
    board.addEventListener("pointerdown", down, { capture: true, passive: true });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    return () => {
      window.clearTimeout(leaving);
      board.removeEventListener("pointermove", over);
      board.removeEventListener("pointerleave", leave);
      board.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      setPointedId(null);
      setTappedId(null);
    };
  }, [ids, navigating, viewport]);

  // The entry keeps one size on the screen, however far the board is zoomed, and takes its place when it rests.
  const [camera, setCamera] = useState<ExploreCamera>(() => view.getCameraState());
  useEffect(() => view.subscribeCamera((now) => {
    layer.style.setProperty("--learning-board-unscale", String(1 / Math.max(now.scale, 0.05)));
  }), [view, layer]);
  useEffect(() => {
    // The camera may have come to rest before this was shown.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCamera(view.getCameraState());
    return view.subscribeCameraSettled(({ camera: now }) => setCamera(now));
  }, [view]);
  const [free, setFree] = useState<ExploreScreen | null>(null);
  useEffect(() => { setFree(latest.current.screen()); }, [camera, activeId]);
  const onBoard = (rect: WhiteboardRect): WhiteboardRect => ({
    x: (rect.x - camera.panX) / camera.scale, y: (rect.y - camera.panY) / camera.scale, width: rect.width / camera.scale, height: rect.height / camera.scale,
  });
  const seen = free && onBoard(free.area);
  const inSight = (rect: WhiteboardRect) => !seen || (rect.x < seen.x + seen.width && rect.x + rect.width > seen.x && rect.y < seen.y + seen.height && rect.y + rect.height > seen.y);
  const entryPlace = (rect: WhiteboardRect) => explorePlacement({
    card: rect, panel: { width: ENTRY.width / camera.scale, height: ENTRY.height / camera.scale },
    area: seen ?? { x: -1e6, y: -1e6, width: 2e6, height: 2e6 },
    chrome: [...neighbours, ...(free?.chrome ?? []).map(onBoard)], keep: "below", gap: ENTRY.gap / camera.scale,
  });

  const openNodeId = open?.nodeId;
  useEffect(() => {
    if (!openNodeId) return;
    const { onOpenChange: tell } = latest.current;
    tell(openNodeId);
    // The other cards step back while this one is worked on, the ones the panel lies over among them.
    const board = viewport(), card = cardElement(openNodeId);
    board?.setAttribute("data-exploring", "");
    card?.setAttribute("data-explored", "");
    return () => {
      board?.removeAttribute("data-exploring");
      card?.removeAttribute("data-explored");
      tell(null);
    };
  }, [openNodeId, viewport, cardElement]);

  useLayoutEffect(() => {
    const element = panel.current, board = viewport();
    if (!openNodeId || !element || !board) return;
    /** The panel as it is laid out at a width, whatever height it was given before. */
    const measured = (width: number, wide: boolean) => {
      const { width: w, maxHeight } = element.style, was = element.dataset.wide;
      element.style.width = `${width}px`; element.style.maxHeight = "none"; element.dataset.wide = String(wide);
      const size = { width: element.offsetWidth || width, height: element.offsetHeight };
      element.style.width = w; element.style.maxHeight = maxHeight; element.dataset.wide = was ?? "false";
      return size;
    };
    const card = () => {
      const item = latest.current.cards.find((entry) => entry.nodeId === openNodeId);
      return item ? { rect: item.rect, others: latest.current.neighbours.filter((other) => other.x !== item.rect.x || other.y !== item.rect.y) } : null;
    };
    const base = () => parseFloat(getComputedStyle(element).getPropertyValue("--explore-width")) || 264;
    const show = (side: ExploreSide, x: number, y: number, width: number, bounds: WhiteboardRect) => {
      const shell = element.offsetParent;
      if (!shell) return;
      const origin = rectOf(shell), frame = rectOf(board);
      const bottom = bounds.y + bounds.height;
      setPlace({ nodeId: openNodeId, side, width, x: Math.round(frame.x - origin.x + x), y: Math.round(frame.y - origin.y + y),
        maxHeight: Math.floor(side === "right" || side === "left" ? bounds.height : bottom - y) });
    };
    let bounds: WhiteboardRect | null = null, side: ExploreSide = "right", at = { x: 0, y: 0 }, width = 0;
    const enter = () => {
      const free = latest.current.screen(), item = card();
      if (!free || !item) return;
      const beside = measured(Math.min(base(), free.area.width), false), below = measured(Math.min(BELOW_WIDTH, free.area.width), true);
      const now = view.getCameraState();
      const frame = exploreFrame({ card: item.rect, others: item.others, panels: { beside, below }, area: free.area, chrome: free.chrome, maxScale: free.maxScale, current: now });
      const target = frame.camera ?? now;
      // From one card to the next, the way back is still the first one's, unless the learner went elsewhere between.
      visit.current = visit.current ? { ...visit.current, target } : { home: now, target };
      ({ bounds, side } = frame); at = frame.panel; width = frame.panel.width;
      if (frame.camera) latest.current.onMove(frame.camera);
      show(side, at.x, at.y, width, bounds);
    };
    enter();

    // A panel that grows (its values opened) stays by its card and inside the screen; no camera moves for it.
    const keepInside = () => {
      if (!bounds || !visit.current) return;
      const height = Math.min(element.offsetHeight, bounds.height), across = side === "right" || side === "left";
      const y = across ? Math.max(bounds.y, Math.min(at.y, bounds.y + bounds.height - height)) : at.y;
      show(side, at.x, y, width, bounds);
    };
    // The learner's own move ends the visit: closing leaves them where they went. The board's own (a card that grew
    // and was brought whole into view) does not.
    let ownMove = false;
    const input = (event: Event) => { ownMove = !(event.target instanceof Node && element.contains(event.target)); };
    for (const type of ["pointerdown", "wheel", "keydown"]) window.addEventListener(type, input, { capture: true, passive: true });
    const unsubscribe = view.subscribeCameraSettled(({ camera: now }) => {
      if (!visit.current || same(now, visit.current.target)) return;
      if (ownMove) visit.current = null;
      const free = latest.current.screen(), found = cardElement(openNodeId);
      if (!free || !found) return;
      const frame = rectOf(board), shown = rectOf(found);
      const next = explorePlacement({
        card: { ...shown, x: shown.x - frame.x, y: shown.y - frame.y }, panel: { width: element.offsetWidth, height: Math.min(element.offsetHeight, free.area.height) },
        area: free.area, chrome: free.chrome, keep: side,
      });
      side = next.side; at = next; bounds = free.area;
      show(side, at.x, at.y, width, bounds);
    });
    let first = true;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((records) => {
      if (first) { first = false; return; }
      if (records.some((record) => record.target === board) && visit.current) enter(); else keepInside();
    });
    observer?.observe(element);
    observer?.observe(board);
    return () => {
      unsubscribe();
      observer?.disconnect();
      for (const type of ["pointerdown", "wheel", "keydown"]) window.removeEventListener(type, input, true);
    };
  }, [openNodeId, view, viewport, cardElement]);

  const placed = Boolean(place && place.nodeId === openNodeId);
  useEffect(() => {
    if (!placed) return;
    panel.current?.querySelector<HTMLElement>(".oll-component-control:not([hidden]) :is(input, select):not(:disabled)")?.focus({ preventScroll: true });
  }, [placed, openNodeId]);

  const enter = (nodeId: string) => {
    // Opened from somewhere the learner went by themselves: that is where closing returns to.
    if (visit.current && !same(view.getCameraState(), visit.current.target)) visit.current = null;
    setOpenId(nodeId);
    setTappedId(null);
  };
  const close = () => {
    const back = visit.current;
    visit.current = null;
    if (openNodeId) entries.current.get(openNodeId)?.focus({ preventScroll: true });
    setOpenId(null);
    setPlace(null);
    setPointedId(null);
    if (back && !same(back.home, view.getCameraState())) onMove(back.home);
  };
  // Escape also from the bare board, after a drag took the focus out of the panel; from any other control it is that control's own.
  const leaveNow = useRef(close);
  useEffect(() => { leaveNow.current = close; });
  useEffect(() => {
    if (!openNodeId) return;
    const escape = (event: KeyboardEvent) => {
      const at = event.target;
      if (event.key === "Escape" && !event.defaultPrevented && (at === document.body || (at instanceof Node && viewport()?.contains(at)))) leaveNow.current();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [openNodeId, viewport]);

  const element = openNodeId ? cardElement(openNodeId) : null;
  const title = openNodeId ? element?.querySelector(".node-title")?.textContent?.trim()
    || element?.querySelector("svg[aria-label]")?.getAttribute("aria-label")?.trim() || tr("选中的图") : "";

  return (
    <>
      {createPortal(
        <>
          {cards.filter((card) => card.nodeId === openId || card.nodeId === activeId).map(({ nodeId, rect }) => (
            <div
              key={nodeId}
              className={nodeId === openId ? "learning-explore-ring is-open" : "learning-explore-ring"}
              style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
              aria-hidden="true"
            />
          ))}
          {cards.map(({ nodeId, rect }) => {
            const at = entryPlace(rect), active = nodeId === activeId && nodeId !== openId;
            return (
              <button
                key={nodeId}
                type="button"
                ref={(entry) => { if (entry) entries.current.set(nodeId, entry); else entries.current.delete(nodeId); }}
                className={active ? "learning-explore-entry is-active" : "learning-explore-entry"}
                style={{ left: at.x, top: at.y }}
                data-testid="oll-explore-button"
                data-explore-node={nodeId}
                data-oll-ink-input="ignore"
                data-oll-board-input="ignore"
                // A card out of sight is no stop for the keyboard: reaching it would scroll the page under the board.
                tabIndex={nodeId !== openId && inSight(rect) ? 0 : -1}
                aria-expanded={nodeId === openId}
                aria-controls={nodeId === openId ? panelId : undefined}
                title={tr("自己动手改一改这张图")}
                onClick={() => enter(nodeId)}
                onKeyDown={(event) => { if (event.key === "Escape" && !openId) event.currentTarget.blur(); }}
                onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setFocusedId(nodeId); }}
                onBlur={() => setFocusedId(null)}
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>{tr("调整")}</span>
              </button>
            );
          })}
        </>,
        layer,
      )}
      {open ? (
        <section
          ref={panel}
          id={panelId}
          className="learning-explore-panel learning-component-controls"
          style={{ left: place?.x ?? 0, top: place?.y ?? 0, width: place?.width, maxHeight: place?.maxHeight, opacity: placed ? undefined : 0 }}
          data-side={placed ? place?.side : undefined}
          data-wide={place?.side === "below" || place?.side === "above"}
          data-testid="oll-explore-panel"
          data-oll-ink-input="ignore"
          data-oll-board-input="ignore"
          role="dialog"
          aria-label={tr("调整：{{v0}}", { v0: title })}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
        >
          <header>
            <strong>{title}</strong>
            <button type="button" onClick={close} aria-label={tr("关闭")}><X size={18} aria-hidden="true" /></button>
          </header>
          <OllComponentControls key={open.nodeId} models={open.models} onChange={onChange} />
        </section>
      ) : null}
    </>
  );
}
