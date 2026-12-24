import type { WhiteboardRect } from "../whiteboard-placement";
import { isWrittenItem, type PagedWorksheet, type Worksheet, type WorksheetItem } from "./worksheet-contract";

/** Kept free under every question by the service (worksheet-packs.mjs) for its result and explanation. */
const RESULT_HEIGHT = 176;
/** Made under a row of short questions once the worksheet is handed in. */
const COMPACT_RESULT_HEIGHT = 172;
const CHOICES_HEIGHT = 76;
/** So many rows of short questions are shown at a time. */
const ROWS_IN_VIEW = 2;
/**
 * Left free above them where the camera does not go small enough to show them whole below the pen tools (on the web):
 * the tools lie over the top left, where a question begins. A view is shown in the middle of the page, so half of this
 * is what it moves down.
 */
export const CLEAR_OF_TOOLS = 100;

const bottom = (box: WhiteboardRect) => box.y + box.height;
/** Where a box is drawn inside another, for its style. */
export const placeIn = (box: WhiteboardRect, outer: WhiteboardRect) => ({ left: box.x - outer.x, top: box.y - outer.y, width: box.width, height: box.height });
export const resultHeight = (item: WorksheetItem) => item.compact ? COMPACT_RESULT_HEIGHT : RESULT_HEIGHT;

/** The room a question's prompt has: what is above its boxes, or its choices. */
export const promptHeight = (item: WorksheetItem) => item.compact && isWrittenItem(item) ? item.answer_bbox.y - item.item_bbox.y
  : Math.max(84, isWrittenItem(item) ? item.answer_bbox.y - item.item_bbox.y - 8 : item.item_bbox.height - RESULT_HEIGHT - CHOICES_HEIGHT - 20);

/** How far something at this height goes up when the rows of short questions open for their results. */
function lift(sheet: Worksheet, y: number): number {
  return new Set(sheet.items.filter((item) => item.compact && item.item_bbox.y >= y).map((item) => item.item_bbox.y)).size * COMPACT_RESULT_HEIGHT;
}
/** How far a question's boxes, and the ink in them, are above where they were written. */
export const itemLift = (sheet: Worksheet, itemId: string, submitted: boolean): number => {
  const item = submitted ? sheet.items.find((candidate) => candidate.item_id === itemId) : undefined;
  return item ? lift(sheet, item.item_bbox.y) : 0;
};
/**
 * The worksheet as it is drawn. Handed in, every row of short questions gets room for its results. The worksheet grows
 * upwards for that, so that whatever is below those rows stays where it is, and so does the learner's view of it.
 */
export function shownSheet(sheet: Worksheet, submitted: boolean): Worksheet {
  const grown = submitted ? lift(sheet, -Infinity) : 0;
  if (!grown) return sheet;
  const up = (box: WhiteboardRect) => ({ ...box, y: box.y - lift(sheet, box.y) });
  return {
    ...sheet, frame: { ...sheet.frame, y: sheet.frame.y - grown, height: sheet.frame.height + grown }, header: up(sheet.header),
    ...(sheet.sections ? { sections: sheet.sections.map((section) => ({ ...section, bbox: up(section.bbox) })) } : {}),
    items: sheet.items.map((item) => {
      const dy = lift(sheet, item.item_bbox.y), moved = (box: WhiteboardRect) => ({ ...box, y: box.y - dy });
      const item_bbox = { ...moved(item.item_bbox), height: item.item_bbox.height + (item.compact ? COMPACT_RESULT_HEIGHT : 0) };
      return isWrittenItem(item) ? { ...item, item_bbox, answer_bbox: moved(item.answer_bbox), scratch_bbox: moved(item.scratch_bbox) } : { ...item, item_bbox };
    }),
  };
}

/** Where a question ends as long as it has no result. An older worksheet keeps less room for results than is wanted now. */
const unmarkedBottom = (item: WorksheetItem) => item.compact ? bottom(item.item_bbox) : Math.max(bottom(item.item_bbox) - RESULT_HEIGHT,
  isWrittenItem(item) ? Math.max(bottom(item.answer_bbox), bottom(item.scratch_bbox)) + 12 : 0);
/** Whether a question's result lies over its boxes, for want of room of its own. */
export const resultCovers = (item: WorksheetItem) => !item.compact && unmarkedBottom(item) > bottom(item.item_bbox) - RESULT_HEIGHT;

/**
 * Where the footer is. Until the worksheet is handed in there are no results, so the button that hands it in is right
 * under the last question, in sight together with it on a small page; afterwards it makes room for that question's result.
 */
export function footerBox(sheet: Worksheet, submitted: boolean): WhiteboardRect {
  const last = sheet.items.at(-1);
  return submitted || !last ? sheet.footer : { ...sheet.footer, y: Math.min(sheet.footer.y, unmarkedBottom(last)) };
}
/** How much of the frame is drawn. */
export const sheetHeight = (sheet: Worksheet, submitted: boolean) => sheet.frame.height - (sheet.footer.y - footerBox(sheet, submitted).y);

/**
 * The questions shown together with this one: a few rows of short ones, or the question alone. Only short ones that
 * follow each other belong together: a long one between them is a view of its own, and is not passed over.
 */
function together(sheet: Worksheet, item: WorksheetItem, rows: number): WorksheetItem[] {
  if (!item.compact) return [item];
  const belongs = (candidate: WorksheetItem | undefined) => Boolean(candidate?.compact) && candidate!.section_id === item.section_id;
  let from = sheet.items.indexOf(item), to = from + 1;
  while (belongs(sheet.items[from - 1])) from -= 1;
  while (belongs(sheet.items[to])) to += 1;
  const run = sheet.items.slice(from, to), tops = [...new Set(run.map((candidate) => candidate.item_bbox.y))];
  const view = (candidate: WorksheetItem) => Math.floor(tops.indexOf(candidate.item_bbox.y) / rows);
  return run.filter((candidate) => view(candidate) === view(item));
}
/** Whether a question has the button to the next one: the last of every row but the last. */
export const hasNext = (sheet: Worksheet, item: WorksheetItem): boolean => {
  const after = sheet.items[sheet.items.indexOf(item) + 1];
  return Boolean(after) && after!.item_bbox.y !== item.item_bbox.y;
};
/** Where that button leads: to the first question after this one the learner cannot see whole. */
export function leadsTo(sheet: Worksheet, item: WorksheetItem, inView: (item: WorksheetItem) => boolean): WorksheetItem | undefined {
  let next = sheet.items.indexOf(item) + 1;
  while (next < sheet.items.length && inView(sheet.items[next]!)) next += 1;
  return sheet.items[next];
}
/** A question without the room kept for its result: what has to be on screen of it for it to be seen. */
export const questionBox = (item: WorksheetItem): WhiteboardRect => ({ ...item.item_bbox, height: unmarkedBottom(item) - item.item_bbox.y });

/**
 * What the camera shows of a question: with its result once there is one; before, the first with the title and the last
 * with the footer. The first of a part is shown with the part's name, and short ones with their neighbours (then without
 * the title, for the size of the boxes).
 */
export function itemView(sheet: Worksheet, item: WorksheetItem, submitted: boolean, clearAbove = 0): WhiteboardRect {
  const shown = together(sheet, item, submitted ? 1 : ROWS_IN_VIEW), begin = shown[0]!, last = shown.at(-1)!;
  const across = item.compact ? { x: sheet.header.x, width: sheet.header.width } : { x: item.item_bbox.x, width: item.item_bbox.width };
  const clear = item.compact ? clearAbove : 0;
  if (submitted) return { ...across, y: item.item_bbox.y - clear, height: item.item_bbox.height + clear };
  const first = sheet.items.find((candidate) => candidate.section_id === item.section_id) === begin;
  const section = first ? sheet.sections?.find((candidate) => candidate.section_id === item.section_id) : undefined;
  const top = begin === sheet.items[0] && !(item.compact && section) ? sheet.header.y : (section?.bbox ?? begin.item_bbox).y - clear;
  const end = last === sheet.items.at(-1) ? bottom(footerBox(sheet, false)) : unmarkedBottom(last);
  return { ...across, y: top, height: end - top };
}

const within = (inner: WhiteboardRect, outer: WhiteboardRect, slack = 0) => inner.x >= outer.x - slack && inner.y >= outer.y - slack
  && inner.x + inner.width <= outer.x + outer.width + slack && bottom(inner) <= bottom(outer) + slack;
export interface BoardCamera { panX: number; panY: number; scale: number }
/** The part of the board seen in a part of the screen. */
export const seenThrough = (camera: BoardCamera, screen: WhiteboardRect): WhiteboardRect => ({ x: (screen.x - camera.panX) / camera.scale,
  y: (screen.y - camera.panY) / camera.scale, width: screen.width / camera.scale, height: screen.height / camera.scale });
/** The rectangle whose middle, shown in the middle of the screen, brings this one to the middle of the part left free. */
const centred = (rect: WhiteboardRect, scale: number, screen: { width: number; height: number }, free: WhiteboardRect): WhiteboardRect =>
  ({ ...rect, x: rect.x + (screen.width / 2 - free.x - free.width / 2) / scale, y: rect.y + (screen.height / 2 - free.y - free.height / 2) / scale });

/**
 * A view of a worksheet from before there were pages, between the app's bars. One scale serves the whole worksheet, the
 * smallest that any of its views needs, so that going on does not change the size of what is written.
 */
export function stripView(sheet: Worksheet, item: WorksheetItem, screen: { width: number; height: number }, free: WhiteboardRect, largest: number): { rect: WhiteboardRect; scale: number } {
  const scale = sheet.items.reduce((least, candidate) => {
    const view = itemView(sheet, candidate, false);
    return Math.min(least, free.width / view.width, free.height / view.height);
  }, largest);
  return { rect: centred(itemView(sheet, item, false), scale, screen, free), scale };
}
/** Where "next" leads on such a worksheet from what the learner sees now. A scale of their own is kept while the question fits at it. */
export function nextStripView(sheet: Worksheet, item: WorksheetItem, camera: BoardCamera, theirs: boolean, screen: { width: number; height: number }, free: WhiteboardRect, largest: number): { item: WorksheetItem; rect: WhiteboardRect; scale: number } {
  const seen = seenThrough(camera, free), next = leadsTo(sheet, item, (candidate) => within(questionBox(candidate), seen, 1)) ?? sheet.items.at(-1)!;
  const alone = questionBox(next);
  return theirs && alone.width * camera.scale <= free.width && alone.height * camera.scale <= free.height
    ? { item: next, rect: centred(alone, camera.scale, screen, free), scale: camera.scale } : { item: next, ...stripView(sheet, next, screen, free, largest) };
}

// Worksheet coordinates are immutable. Reuse the same item arrays across
// camera frames, ink notifications and individual grading completions.
const layouts = new WeakMap<PagedWorksheet, { items: WorksheetItem[][]; pages: Map<string, number> }>();
function pageLayout(sheet: PagedWorksheet) {
  const cached = layouts.get(sheet);
  if (cached) return cached;
  const items = sheet.pages.map((): WorksheetItem[] => []), pages = new Map<string, number>();
  for (const item of sheet.items) {
    const index = sheet.pages.findIndex((page) => within(item.item_bbox, page.bbox));
    if (index < 0) continue;
    items[index]!.push(item);
    pages.set(item.item_id, index);
  }
  const layout = { items, pages };
  layouts.set(sheet, layout);
  return layout;
}
export const itemsOnPage = (sheet: PagedWorksheet, page: number) => pageLayout(sheet).items[page] ?? [];
export const pageOfItem = (sheet: PagedWorksheet, itemId: string | undefined) => itemId ? pageLayout(sheet).pages.get(itemId) ?? 0 : 0;
/** Whether a page is in the middle of the screen, where every move to it ends. */
export function isCentred({ bbox }: PagedWorksheet["pages"][number], camera: BoardCamera, screen: { width: number; height: number }): boolean {
  const x = camera.panX + (bbox.x + bbox.width / 2) * camera.scale, y = camera.panY + (bbox.y + bbox.height / 2) * camera.scale;
  return Math.abs(x - screen.width / 2) <= 1 && Math.abs(y - screen.height / 2) <= 1;
}
/** The page that fills most of what is seen of the board; null when no page is. */
export function pageInView(sheet: PagedWorksheet, seen: WhiteboardRect): number | null {
  const shown = sheet.pages.map(({ bbox }) => Math.max(0, Math.min(bbox.x + bbox.width, seen.x + seen.width) - Math.max(bbox.x, seen.x))
    * Math.max(0, Math.min(bottom(bbox), bottom(seen)) - Math.max(bbox.y, seen.y)));
  const most = Math.max(...shown);
  return most > 0 ? shown.indexOf(most) : null;
}
