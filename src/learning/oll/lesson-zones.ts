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
 * - the cards' box (with the question card);
 * - each attachment joined to the card it is docked on.
 *
 * A join that would cross another lesson's content is replaced by the attachment alone. Each zone keeps
 * `LESSON_ZONE_PADDING` around its parts, or under half the gap to the nearest other lesson, so zones never overlap.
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
/** The least margin kept when two lessons sit closer than twice the padding. */
const LESSON_ZONE_MIN_PADDING = 6;

export function unionRect(rects: readonly WhiteboardRect[]): WhiteboardRect | undefined {
  if (!rects.length) return undefined;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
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
    if (!cards.length && !attachments.length) return [];
    // What the lesson itself occupies: the rects no other zone may cover.
    const items = [...cards, ...attachments.map((attachment) => attachment.rect), ...(question ? [question] : [])];
    return [{ lesson, cards, attachments, question, items }];
  });
  const shaped = lessons.map((entry) => {
    const others = lessons.filter((other) => other !== entry).flatMap((other) => other.items);
    const clear = (rect: WhiteboardRect) => !others.some((other) => overlaps(rect, other));
    const core = unionRect(entry.cards);
    const coreWithQuestion = core && entry.question ? unionRect([core, entry.question])! : core;
    const parts: WhiteboardRect[] = [];
    if (coreWithQuestion && clear(coreWithQuestion)) parts.push(coreWithQuestion);
    else {
      if (core) parts.push(core);
      if (entry.question) parts.push(entry.question);
    }
    for (const attachment of entry.attachments) {
      const joined = attachment.anchor && usable(attachment.anchor) ? unionRect([attachment.rect, attachment.anchor])! : attachment.rect;
      parts.push(clear(joined) ? joined : attachment.rect);
    }
    return { entry, parts };
  });
  return shaped.map(({ entry, parts }) => {
    const otherParts = shaped.filter((other) => other.entry !== entry).flatMap((other) => other.parts);
    const nearest = Math.min(Infinity, ...parts.flatMap((part) => otherParts.map((other) => gapBetween(part, other))));
    const padding = Math.max(LESSON_ZONE_MIN_PADDING, Math.min(LESSON_ZONE_PADDING, Math.floor(nearest / 2) - 1));
    const rects = parts.map((part) => ({
      x: part.x - padding,
      y: part.y - padding,
      width: part.width + 2 * padding,
      height: part.height + 2 * padding,
    }));
    return { id: entry.lesson.id, rects, bounds: unionRect(rects)!, active: entry.lesson.id === input.activeTopicId };
  });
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
