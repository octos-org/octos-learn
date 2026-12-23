import type { WhiteboardRect } from "../whiteboard-placement";
import { isWrittenItem, type Worksheet, type WorksheetItem } from "./worksheet-contract";

/** Kept free under every question by the service (worksheet-packs.mjs) for its result and explanation. */
export const RESULT_HEIGHT = 176;
const CHOICES_HEIGHT = 76;

const bottom = (box: WhiteboardRect) => box.y + box.height;

/** The room a question's prompt has: what is above its boxes, or its choices. */
export const promptHeight = (item: WorksheetItem) =>
  Math.max(84, isWrittenItem(item) ? item.answer_bbox.y - item.item_bbox.y - 8 : item.item_bbox.height - RESULT_HEIGHT - CHOICES_HEIGHT - 20);

/**
 * Where the footer is. Until the worksheet is handed in there are no results, so the button that hands it in is right
 * under the last question, in sight together with it on a small page; afterwards it makes room for that question's result.
 */
export function footerBox(sheet: Worksheet, submitted: boolean): WhiteboardRect {
  const last = sheet.items.at(-1);
  return submitted || !last ? sheet.footer : { ...sheet.footer, y: bottom(last.item_bbox) - RESULT_HEIGHT };
}
/** How much of the frame is drawn. */
export const sheetHeight = (sheet: Worksheet, submitted: boolean) => sheet.frame.height - (sheet.footer.y - footerBox(sheet, submitted).y);

/** What the camera shows of a question: with its result once there is one; before, the first with the title and the last with the footer. */
export function itemView(sheet: Worksheet, item: WorksheetItem, submitted: boolean): WhiteboardRect {
  if (submitted) return item.item_bbox;
  const top = item === sheet.items[0] ? sheet.header.y : item.item_bbox.y;
  const end = item === sheet.items.at(-1) ? bottom(footerBox(sheet, false)) : bottom(item.item_bbox) - RESULT_HEIGHT;
  return { ...item.item_bbox, y: top, height: end - top };
}
