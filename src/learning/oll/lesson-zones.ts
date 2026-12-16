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

/**
 * The zone's outline as one SVG path in the zone's own coordinates (its bounds' top-left at 0,0): a rounded rectangle
 * per part. Filled with the nonzero rule, overlapping parts paint once.
 */
export function lessonZonePath(zone: LessonZone, radius = 26): string {
  return zone.rects.map((rect) => {
    const x = rect.x - zone.bounds.x;
    const y = rect.y - zone.bounds.y;
    const r = Math.max(0, Math.min(radius, rect.width / 2, rect.height / 2));
    const right = x + rect.width;
    const bottom = y + rect.height;
    return `M${x + r} ${y}H${right - r}A${r} ${r} 0 0 1 ${right} ${y + r}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}`
      + `H${x + r}A${r} ${r} 0 0 1 ${x} ${bottom - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  }).join("");
}
