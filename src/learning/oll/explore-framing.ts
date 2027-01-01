import type { WhiteboardRect } from "../whiteboard-placement";
import type { ExploreSide } from "./explore-placement";

export interface ExploreCamera { panX: number; panY: number; scale: number }
export interface ExploreFrame {
  /** Where the camera goes, or null when the card is already large and well placed: nothing moves then. */
  camera: ExploreCamera | null;
  side: ExploreSide;
  /** The panel on the screen, and the part of the screen it may grow in. */
  panel: WhiteboardRect;
  bounds: WhiteboardRect;
}

const GAP = 20;
/** Room for the ring around the card. */
const RING = 8;
/** Of the size it could have, a card at least this large is large enough to stay where it is. */
const LARGE_ENOUGH = .8;
/** How much of a panel may lie over other cards before the camera moves to avoid it. */
const COVER_ALLOWED = .1;
const SIDES: ExploreSide[] = ["right", "left", "below", "above"];

const overlap = (a: WhiteboardRect, b: WhiteboardRect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const inside = (rect: WhiteboardRect, area: WhiteboardRect) => rect.x >= area.x - 1 && rect.y >= area.y - 1
  && rect.x + rect.width <= area.x + area.width + 1 && rect.y + rect.height <= area.y + area.height + 1;
const pad = (rect: WhiteboardRect, by: number) => ({ x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by });
const shown = (rect: WhiteboardRect, camera: ExploreCamera) => ({
  x: camera.panX + rect.x * camera.scale, y: camera.panY + rect.y * camera.scale,
  width: rect.width * camera.scale, height: rect.height * camera.scale,
});

/** The free screen, and what is left of it beside and above the chrome floating in it. */
function areasOf(area: WhiteboardRect, chrome: readonly WhiteboardRect[]): WhiteboardRect[] {
  const inWay = chrome.filter((item) => overlap(item, area) > 0);
  if (!inWay.length) return [area];
  const left = Math.min(...inWay.map((item) => item.x)) - RING, top = Math.min(...inWay.map((item) => item.y)) - RING;
  return [area, { ...area, width: left - area.x }, { ...area, height: top - area.y }].filter((item) => item.width > 0 && item.height > 0);
}

/**
 * How a card and its controls are shown together while the learner changes it: the card as large as fits with the
 * panel on the side where the panel hides the least of the other cards. `card` and `others` are on the board, the rest
 * on the screen. A card that is already nearly that large, with a free place beside it, is left where it is.
 */
export function exploreFrame({ card, others, panels, area, chrome = [], maxScale, current }: {
  card: WhiteboardRect;
  others: readonly WhiteboardRect[];
  /** The panel's size beside a card, and under or over one. */
  panels: { beside: { width: number; height: number }; below: { width: number; height: number } };
  area: WhiteboardRect;
  chrome?: readonly WhiteboardRect[];
  maxScale: number;
  current: ExploreCamera;
}): ExploreFrame {
  const areas = areasOf(area, chrome);
  const covered = (panel: WhiteboardRect, camera: ExploreCamera) =>
    Math.min(1, others.reduce((sum, item) => sum + overlap(panel, shown(item, camera)), 0) / Math.max(1, panel.width * panel.height));
  /** The panel by a card on the screen: `along` 0 lines up their starts, 1 their ends. */
  const beside = (rect: WhiteboardRect, side: ExploreSide, size: { width: number; height: number }, along: number): WhiteboardRect => {
    const x = rect.x + (rect.width - size.width) * along, y = rect.y + (rect.height - size.height) * along;
    return { ...size, ...(side === "right" ? { x: rect.x + rect.width + GAP, y } : side === "left" ? { x: rect.x - GAP - size.width, y }
      : side === "below" ? { x, y: rect.y + rect.height + GAP } : { x, y: rect.y - GAP - size.height }) };
  };
  let best: (ExploreFrame & { camera: ExploreCamera; score: number; cover: number }) | undefined;
  const found: Array<NonNullable<typeof best>> = [];
  for (const bounds of areas) for (const side of SIDES) {
    const across = side === "right" || side === "left";
    const asked = across ? panels.beside : panels.below;
    const size = { width: Math.min(asked.width, bounds.width), height: Math.min(asked.height, across ? bounds.height : bounds.height * .5) };
    const free = across ? { width: bounds.width - size.width - GAP, height: bounds.height } : { width: bounds.width, height: bounds.height - size.height - GAP };
    const scale = Math.min(maxScale, (free.width - 2 * RING) / card.width, (free.height - 2 * RING) / card.height);
    if (!(scale > 0)) continue;
    for (const along of [0, .5, 1]) {
      const at = shown(card, { panX: 0, panY: 0, scale });
      const panel = beside(at, side, size, along);
      const left = Math.min(at.x, panel.x), top = Math.min(at.y, panel.y);
      const width = Math.max(at.x + at.width, panel.x + panel.width) - left, height = Math.max(at.y + at.height, panel.y + panel.height) - top;
      const dx = Math.round(bounds.x + (bounds.width - width) / 2 - left), dy = Math.round(bounds.y + (bounds.height - height) / 2 - top);
      const camera = { panX: dx, panY: dy, scale };
      const placed = { ...panel, x: panel.x + dx, y: panel.y + dy };
      if (chrome.some((item) => overlap(item, placed) > 0 || overlap(item, pad(shown(card, camera), RING)) > 0)) continue;
      found.push({ camera, side, panel: placed, bounds, score: 0, cover: covered(placed, camera) });
    }
  }
  const largest = Math.max(0, ...found.map((item) => item.camera.scale));
  for (const item of found) {
    item.score = item.camera.scale / largest - item.cover * .5 - SIDES.indexOf(item.side) * .02;
    if (!best || item.score > best.score + 1e-6) best = item;
  }

  const here = shown(card, current);
  if (inside(here, area) && current.scale >= Math.min(maxScale, largest) * LARGE_ENOUGH && !chrome.some((item) => overlap(item, here) > 0)) {
    let stay: { side: ExploreSide; panel: WhiteboardRect; cover: number } | undefined;
    for (const side of SIDES) for (const along of [0, .5, 1]) {
      const panel = beside(here, side, side === "right" || side === "left" ? panels.beside : panels.below, along);
      if (!inside(panel, area) || chrome.some((item) => overlap(item, panel) > 0)) continue;
      const cover = covered(panel, current);
      if (cover <= Math.max(COVER_ALLOWED, best?.cover ?? 0) && (!stay || cover < stay.cover - .01)) stay = { side, panel, cover };
    }
    if (stay) return { camera: null, side: stay.side, panel: stay.panel, bounds: area };
  }
  if (best) return { camera: best.camera, side: best.side, panel: best.panel, bounds: best.bounds };
  // No room at all (a very small window): the panel at the foot of the screen.
  const size = { width: Math.min(panels.below.width, area.width), height: Math.min(panels.below.height, area.height * .5) };
  return { camera: null, side: "below", bounds: area, panel: { ...size, x: area.x + (area.width - size.width) / 2, y: area.y + area.height - size.height } };
}
