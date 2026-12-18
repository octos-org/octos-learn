import type { WhiteboardRect } from "../whiteboard-placement";

/**
 * The light outer zone of each lesson on a stage board (North Star M1a).
 *
 * A zone is drawn from what is on the board now, never from stored course-region bounds: those can hold an old
 * camera's space, and a portable lesson or a course pack has none. It covers the lesson's rendered cards and groups,
 * each attachment (docked controls, tasks, thinking cards), and the question card that started the lesson when that
 * card is shown.
 *
 * A lesson is not always a rectangle: a thinking card docked beside a card can hang down beside the next lesson. So a
 * zone is a union of rectangles:
 * - the cards' box (with the question card), the connection routes between its cards included;
 * - each attachment joined to the card it is docked on.
 *
 * Where a part would overlap a part of another lesson it is split, step by step, until nothing of two lessons
 * overlaps: the cards' box into the cards' box and the question card, then into each card and route; a join into the
 * attachment alone. A route's box is dropped when it still overlaps another lesson's card (an L-shaped route round
 * another lesson would otherwise cover it); its cards and label stay covered. Each zone then keeps
 * `LESSON_ZONE_PADDING` around its parts, or under half the gap to the nearest part of another lesson (down to none
 * when they touch). So two zones never overlap unless two lessons' cards themselves do.
 * A zone has no title: the workspace, the lesson page or the question card already names each lesson.
 */
export interface LessonZoneInput {
  id: string;
  /** The lesson's rendered cards and groups. */
  cards: readonly WhiteboardRect[];
  /** Each attachment, with the rendered card it is docked on when known. */
  attachments: ReadonlyArray<{ rect: WhiteboardRect; anchor?: WhiteboardRect }>;
  /** The lesson's question card, where it is drawn now. */
  question?: WhiteboardRect;
  /** The box of each connection route between the lesson's cards. */
  routes?: readonly WhiteboardRect[];
}

export interface LessonZone {
  id: string;
  /** The zone's parts, padded: drawn as one shape. */
  rects: WhiteboardRect[];
  /** The box round every part. */
  bounds: WhiteboardRect;
  active: boolean;
}

/** The margin a zone keeps around its lesson, in board units, when nothing else is that close. */
export const LESSON_ZONE_PADDING = 28;

/**
 * A part of a zone, and what it splits into when it would overlap another lesson (nothing for a single card). A
 * droppable part (a route's box) goes when it overlaps a part of another lesson that cannot split.
 */
interface ZonePart {
  rect: WhiteboardRect;
  splits: ZonePart[];
  droppable?: boolean;
}
const single = (rect: WhiteboardRect): ZonePart => ({ rect, splits: [] });
const joined = (splits: ZonePart[]): ZonePart =>
  splits.length === 1 ? splits[0]! : { rect: unionRect(splits.map((part) => part.rect))!, splits };

export function unionRect(rects: readonly WhiteboardRect[]): WhiteboardRect | undefined {
  if (!rects.length) return undefined;
  let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function overlaps(a: WhiteboardRect, b: WhiteboardRect): boolean {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0
    && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
}

/** The gap between two rects (0 when they touch or overlap), as the larger of the horizontal and vertical gaps. */
function gapBetween(a: WhiteboardRect, b: WhiteboardRect): number {
  const horizontal = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
  const vertical = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
  return Math.max(horizontal, vertical);
}

const usable = (rect: WhiteboardRect | undefined): rect is WhiteboardRect =>
  Boolean(rect) && rect!.width > 0 && rect!.height > 0
  && [rect!.x, rect!.y, rect!.width, rect!.height].every(Number.isFinite);

export function lessonZones(input: {
  lessons: readonly LessonZoneInput[];
  activeTopicId?: string;
}): LessonZone[] {
  const lessons = input.lessons.flatMap((lesson) => {
    const cards = lesson.cards.filter(usable);
    const attachments = lesson.attachments.filter((attachment) => usable(attachment.rect));
    const question = usable(lesson.question) ? lesson.question : undefined;
    const routes = (lesson.routes ?? []).filter(usable);
    if (!cards.length && !attachments.length) return [];
    return [{ lesson, cards, attachments, question, routes }];
  });
  const shaped = lessons.map((entry) => {
    const drawn: ZonePart[] = [
      ...entry.cards.map(single),
      ...entry.routes.map((rect): ZonePart => ({ rect, splits: [], droppable: true })),
    ];
    const body: ZonePart[] = [
      ...(drawn.length ? [joined(drawn)] : []),
      ...(entry.question ? [single(entry.question)] : []),
    ];
    const parts: ZonePart[] = [
      ...(body.length ? [joined(body)] : []),
      // An attachment is joined to the card it is docked on; split, it keeps itself (the card is in the body).
      ...entry.attachments.map((attachment) => attachment.anchor && usable(attachment.anchor)
        ? { rect: unionRect([attachment.rect, attachment.anchor])!, splits: [single(attachment.rect)] }
        : single(attachment.rect)),
    ];
    return { entry, parts };
  });
  // Split any part that overlaps a part of another lesson, until none does (or only single cards are left). A route's
  // box goes once it overlaps another lesson's part that cannot split (a card, an attachment, a route).
  for (let changed = true; changed;) {
    changed = false;
    for (const lesson of shaped) {
      const others = shaped.filter((other) => other !== lesson).flatMap((other) => other.parts);
      lesson.parts = lesson.parts.flatMap((part) => {
        if (part.droppable) {
          if (!others.some((other) => !other.splits.length && overlaps(part.rect, other.rect))) return [part];
          changed = true;
          return [];
        }
        if (!part.splits.length || !others.some((other) => overlaps(part.rect, other.rect))) return [part];
        changed = true;
        return part.splits;
      });
    }
  }
  return shaped.map(({ entry, parts }) => {
    const otherParts = shaped.filter((other) => other.entry !== entry).flatMap((other) => other.parts.map((part) => part.rect));
    // A loop, not Math.min(...): a large board has more pairs than a call can take arguments.
    let nearest = Infinity;
    for (const part of parts) {
      for (const other of otherParts) nearest = Math.min(nearest, gapBetween(part.rect, other));
    }
    const padding = Math.max(0, Math.min(LESSON_ZONE_PADDING, Math.floor(nearest / 2) - 1));
    const rects = parts.map(({ rect: part }) => ({
      x: part.x - padding,
      y: part.y - padding,
      width: part.width + 2 * padding,
      height: part.height + 2 * padding,
    }));
    return { id: entry.lesson.id, rects, bounds: unionRect(rects)!, active: entry.lesson.id === input.activeTopicId };
  });
}

/** A rendered thing a zone may take in (a card, a group frame, a connection's route or label), with the cards it joins. */
export interface ZoneItem {
  id: string;
  nodeIds: readonly string[];
  rect: WhiteboardRect;
}

/**
 * The lesson each card belongs to: the lesson whose region it is in, else (a card from before regions, in `__legacy__`)
 * the lesson that lists it, else the one lesson without its own region. A card in a region no lesson has, or an
 * unlisted one when several lessons are without their own region, belongs to none.
 *
 * A lesson whose region no card on the board carries counts as without its own region (a legacy lesson the host names
 * a region for, on a board that has regions). Such a lesson takes unlisted cards only if it lists none itself: a lesson
 * that has just arrived lists the cards it will write, and must not take a legacy lesson's cards before writing them.
 */
export function lessonOwnerOf(input: {
  nodes: Readonly<Record<string, object | undefined>>;
  lessons: ReadonlyArray<{ id: string; regionId: string; nodeIds?: readonly string[] }>;
}): (nodeId: string) => string | undefined {
  const regionOf = (node: object | undefined) => {
    const region = (node as { region_id?: unknown } | undefined)?.region_id;
    return typeof region === "string" && region ? region : "__legacy__";
  };
  const carried = new Set(Object.values(input.nodes).map(regionOf));
  const lessons = input.lessons.map((lesson) => carried.has(lesson.regionId) ? lesson : { ...lesson, regionId: "__legacy__" });
  const byRegion = new Map<string, string>();
  for (const lesson of lessons) {
    if (lesson.regionId !== "__legacy__" && !byRegion.has(lesson.regionId)) byRegion.set(lesson.regionId, lesson.id);
  }
  // The lessons without their own region that may take unlisted cards.
  const unregioned = input.lessons.filter((lesson) => lesson.regionId === "__legacy__"
    || (!carried.has(lesson.regionId) && !lesson.nodeIds?.length));
  return (nodeId) => {
    const node = input.nodes[nodeId];
    if (!node) return undefined;
    const region = regionOf(node);
    if (region !== "__legacy__") return byRegion.get(region);
    const listing = lessons.find((lesson) => lesson.nodeIds?.includes(nodeId));
    if (listing) return listing.id;
    return unregioned.length === 1 ? unregioned[0]!.id : undefined;
  };
}

/** Each lesson's items by id: an item counts for a lesson when every card it joins belongs to that lesson. */
export function zoneItemsByLesson(
  items: readonly ZoneItem[],
  ownerOf: (nodeId: string) => string | undefined,
): Record<string, Record<string, WhiteboardRect>> {
  const byLesson: Record<string, Record<string, WhiteboardRect>> = {};
  for (const item of items) {
    const owners = new Set(item.nodeIds.map(ownerOf));
    const [owner] = [...owners];
    if (owners.size === 1 && owner) (byLesson[owner] ??= {})[item.id] = item.rect;
  }
  return byLesson;
}

type Corner = { x: number; y: number };

/**
 * The boundary of a union of rectangles (B1, owner 2026-12-17): each loop's corners in order, clockwise round the
 * covered area (a hole's loop runs the other way). Only the outside of the union is traced: where two parts overlap or
 * touch, no line runs between them. Exact on a grid made of the rectangles' own edges, so the result does not depend on
 * the order of the parts. Where two covered areas meet only at a corner, each is traced as its own loop.
 */
export function unionOutline(rects: readonly WhiteboardRect[]): Corner[][] {
  const solid = rects.filter((rect) => rect.width > 0 && rect.height > 0);
  if (!solid.length) return [];
  const xs = [...new Set(solid.flatMap((rect) => [rect.x, rect.x + rect.width]))].sort((a, b) => a - b);
  const ys = [...new Set(solid.flatMap((rect) => [rect.y, rect.y + rect.height]))].sort((a, b) => a - b);
  const xIndex = new Map(xs.map((value, index) => [value, index]));
  const yIndex = new Map(ys.map((value, index) => [value, index]));
  const columns = xs.length - 1, rows = ys.length - 1;
  const covered = new Uint8Array(columns * rows);
  for (const rect of solid) {
    const x0 = xIndex.get(rect.x)!, x1 = xIndex.get(rect.x + rect.width)!, y0 = yIndex.get(rect.y)!, y1 = yIndex.get(rect.y + rect.height)!;
    for (let j = y0; j < y1; j += 1) covered.fill(1, j * columns + x0, j * columns + x1);
  }
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < columns && j < rows && covered[j * columns + i] === 1;
  // Each cell side between a covered and an uncovered cell, directed clockwise round the covered cell (y grows down).
  const outgoing = new Map<number, Array<[number, number]>>();
  const key = (i: number, j: number) => j * (columns + 1) + i;
  const add = (i0: number, j0: number, i1: number, j1: number) => {
    const list = outgoing.get(key(i0, j0));
    if (list) list.push([i1, j1]); else outgoing.set(key(i0, j0), [[i1, j1]]);
  };
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      if (!at(i, j)) continue;
      if (!at(i, j - 1)) add(i, j, i + 1, j);
      if (!at(i + 1, j)) add(i + 1, j, i + 1, j + 1);
      if (!at(i, j + 1)) add(i + 1, j + 1, i, j + 1);
      if (!at(i - 1, j)) add(i, j + 1, i, j);
    }
  }
  const loops: Corner[][] = [];
  // Start each loop at its top-left corner: the smallest key is the top row's leftmost point with a side leaving it.
  const starts = () => [...outgoing.keys()].sort((a, b) => a - b);
  for (let pending = starts(); pending.length; pending = starts()) {
    const first = pending[0]!;
    let [i, j] = [first % (columns + 1), Math.floor(first / (columns + 1))];
    let direction: [number, number] = [0, -1];
    const points: Array<[number, number]> = [];
    for (let guard = 0; guard <= 4 * columns * rows + 4; guard += 1) {
      const list = outgoing.get(key(i, j));
      if (!list?.length) break;
      // Where two areas meet at a corner, turn right first, so each area closes on its own.
      const turn = ([ni, nj]: [number, number]) => {
        const next = [Math.sign(ni - i), Math.sign(nj - j)];
        const cross = direction[0] * next[1]! - direction[1] * next[0]!;
        return cross > 0 ? 0 : cross === 0 ? 1 : 2;
      };
      list.sort((a, b) => turn(a) - turn(b));
      const [ni, nj] = list.shift()!;
      if (!list.length) outgoing.delete(key(i, j));
      points.push([i, j]);
      direction = [Math.sign(ni - i), Math.sign(nj - j)];
      [i, j] = [ni, nj];
      if (key(i, j) === first && !outgoing.get(first)?.length) break;
    }
    // Keep the corners only: a point on a straight run is dropped.
    const corners = points.filter((point, index) => {
      const before = points[(index + points.length - 1) % points.length]!, after = points[(index + 1) % points.length]!;
      return (before[0] - point[0]) * (after[1] - point[1]) - (before[1] - point[1]) * (after[0] - point[0]) !== 0;
    });
    if (corners.length >= 4) loops.push(corners.map(([ci, cj]) => ({ x: xs[ci]!, y: ys[cj]! })));
  }
  return loops;
}

/**
 * A zone's outline as an SVG path in the zone's own coordinates: the union of its parts traced once round the outside
 * (`unionOutline`), every corner rounded (a convex corner outward, a concave one inward), so a dashed stroke has no seam
 * where two parts meet (B1, owner 2026-12-17).
 */
export function lessonZonePath(zone: LessonZone, radius = 26): string {
  const local = zone.rects.map((rect) => ({ ...rect, x: rect.x - zone.bounds.x, y: rect.y - zone.bounds.y }));
  const round = (value: number) => Math.round(value * 100) / 100;
  return unionOutline(local).map((corners) => {
    const n = corners.length;
    const at = (index: number) => corners[(index + n) % n]!;
    const shape = corners.map((corner, index) => {
      const before = at(index - 1), after = at(index + 1);
      const inLength = Math.hypot(corner.x - before.x, corner.y - before.y), outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
      const r = Math.max(0, Math.min(radius, inLength / 2, outLength / 2));
      const din = { x: (corner.x - before.x) / inLength, y: (corner.y - before.y) / inLength };
      const dout = { x: (after.x - corner.x) / outLength, y: (after.y - corner.y) / outLength };
      const sweep = din.x * dout.y - din.y * dout.x > 0 ? 1 : 0;
      return { start: { x: round(corner.x - din.x * r), y: round(corner.y - din.y * r) }, end: { x: round(corner.x + dout.x * r), y: round(corner.y + dout.y * r) }, r: round(r), sweep };
    });
    const [head, ...rest] = shape;
    return `M${head!.end.x} ${head!.end.y}`
      + [...rest, head!].map((corner) => `L${corner.start.x} ${corner.start.y}A${corner.r} ${corner.r} 0 0 ${corner.sweep} ${corner.end.x} ${corner.end.y}`).join("")
      + "Z";
  }).join("");
}
