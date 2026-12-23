import type { WhiteboardRect } from "../whiteboard-placement";
import { isWrittenItem, type Worksheet, type WorksheetItem } from "./worksheet-contract";

/** Kept free under every question by the service (worksheet-packs.mjs) for its result and explanation. */
export const RESULT_HEIGHT = 176;
const CHOICES_HEIGHT = 76;

const bottom = (box: WhiteboardRect) => box.y + box.height;

/** The room a question's prompt has: what is above its boxes, or its choices. */
export const promptHeight = (item: WorksheetItem) =>
  Math.max(84, isWrittenItem(item) ? item.answer_bbox.y - item.item_bbox.y - 8 : item.item_bbox.height - RESULT_HEIGHT - CHOICES_HEIGHT - 20);

/** Where a question ends as long as it has no result. An older worksheet keeps less room for results than is wanted now. */
const unmarkedBottom = (item: WorksheetItem) => Math.max(bottom(item.item_bbox) - RESULT_HEIGHT,
  isWrittenItem(item) ? Math.max(bottom(item.answer_bbox), bottom(item.scratch_bbox)) + 12 : 0);
/** Whether a question's result lies over its boxes, for want of room of its own. */
export const resultCovers = (item: WorksheetItem) => unmarkedBottom(item) > bottom(item.item_bbox) - RESULT_HEIGHT;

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
 * What the camera shows of a question: with its result once there is one; before, the first with the title and the last
 * with the footer. The first of a part is shown with the part's name.
 */
export function itemView(sheet: Worksheet, item: WorksheetItem, submitted: boolean): WhiteboardRect {
  const first = sheet.items.find((candidate) => candidate.section_id === item.section_id) === item;
  const section = first ? sheet.sections?.find((candidate) => candidate.section_id === item.section_id) : undefined;
  if (submitted) return item.item_bbox;
  const top = item === sheet.items[0] ? sheet.header.y : (section?.bbox ?? item.item_bbox).y;
  const end = item === sheet.items.at(-1) ? bottom(footerBox(sheet, false)) : unmarkedBottom(item);
  return { ...item.item_bbox, y: top, height: end - top };
}
