import type { WhiteboardRect } from "../whiteboard-placement";
import { answerParts, isWrittenItem, readerLabel, type Worksheet, type WorksheetInk, type WorksheetInkPath, type WorksheetInkStroke, type WorksheetWrittenItem } from "./worksheet-contract";

/** One question's answer box as it is cut from the board: the box, grown to hold a stroke that left it. */
export interface WorksheetCrop { item_id: string; label: string; source: WhiteboardRect; strokes: WorksheetInkStroke[];
  /** Where a row's box is divided, across the board. */
  dividers: number[] }
export interface WorksheetComposite {
  width: number;
  height: number;
  /** Pixels per board unit. */
  scale: number;
  cells: { item_id: string; label: string; frame: WhiteboardRect; label_box: WhiteboardRect; image: WhiteboardRect; crop: WorksheetCrop }[];
}

const MARGIN = 24;
const LABEL_WIDTH = 96;
const PADDING = 16;
const SCALE = 2;
/** The longest side a composite may have. The least size at which handwriting is still read has yet to be measured. */
const LONGEST_SIDE = 2400;

const union = (a: WhiteboardRect, b: WhiteboardRect): WhiteboardRect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** Where the lines between a row's parts are, across the board. */
export const rowDividers = (item: WorksheetWrittenItem): number[] =>
  Array.from({ length: answerParts(item) - 1 }, (_, index) => item.answer_bbox.x + item.answer_bbox.width * (index + 1) / answerParts(item));

/** The answer boxes with ink in them. Scratch work is never part of what is read as an answer. */
export function answerCrops(worksheet: Worksheet, ink: WorksheetInk, itemIds: readonly string[],
  measure: (paths: WorksheetInkPath[]) => WhiteboardRect | null = measurePaths): WorksheetCrop[] {
  return worksheet.items.flatMap((item) => {
    if (!isWrittenItem(item) || !itemIds.includes(item.item_id)) return [];
    const strokes = ink.strokes.filter((stroke) => stroke.item_id === item.item_id && stroke.region === "answer");
    if (!strokes.length) return [];
    const drawn = measure(strokes.flatMap((stroke) => stroke.paths));
    return [{ item_id: item.item_id, label: readerLabel(worksheet, item), source: drawn ? union(item.answer_bbox, drawn) : item.answer_bbox, strokes, dividers: rowDividers(item) }];
  });
}

/** Where each crop goes: one labelled, bordered row a question, all at one scale. */
export function planComposite(crops: readonly WorksheetCrop[]): WorksheetComposite {
  // Margins and labels keep their size; only the handwriting is scaled to fit.
  const tallest = crops.reduce((sum, crop) => sum + crop.source.height, 0) || 1, widest = Math.max(1, ...crops.map((crop) => crop.source.width));
  const scale = Math.min(SCALE, (LONGEST_SIDE - MARGIN - crops.length * (PADDING * 2 + MARGIN)) / tallest,
    (LONGEST_SIDE - MARGIN * 2 - LABEL_WIDTH - PADDING * 2) / widest);
  let y = MARGIN;
  const cells = crops.map((crop) => {
    const image = { x: MARGIN + LABEL_WIDTH + PADDING, y: y + PADDING, width: Math.floor(crop.source.width * scale), height: Math.floor(crop.source.height * scale) };
    const frame = { x: MARGIN, y, width: LABEL_WIDTH + PADDING * 2 + image.width, height: image.height + PADDING * 2 };
    y += frame.height + MARGIN;
    return { item_id: crop.item_id, label: crop.label, frame, label_box: { x: MARGIN, y: frame.y, width: LABEL_WIDTH, height: frame.height }, image, crop };
  });
  return { width: Math.max(MARGIN, ...cells.map((cell) => cell.frame.x + cell.frame.width)) + MARGIN, height: y, scale, cells };
}

/** The box drawn paths cover, line width included. */
function measurePaths(paths: WorksheetInkPath[]): WhiteboardRect | null {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
  document.body.append(svg);
  try {
    return paths.reduce<WhiteboardRect | null>((bounds, path) => {
      const element = document.createElementNS("http://www.w3.org/2000/svg", "path");
      element.setAttribute("d", path.d);
      svg.append(element);
      const { x, y, width, height } = element.getBBox();
      const edge = path.stroke === "none" ? 0 : path.stroke_width / 2;
      const box = { x: x - edge, y: y - edge, width: width + edge * 2, height: height + edge * 2 };
      return bounds ? union(bounds, box) : box;
    }, null);
  } finally { svg.remove(); }
}

/** One PNG of the answer boxes, each in a numbered border. Its name is new every time: a repeated name would be skipped on upload. */
export async function renderComposite(composite: WorksheetComposite, submissionId: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = composite.width;
  canvas.height = composite.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas for the worksheet image");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const { frame, label, label_box, image, crop } of composite.cells) {
    context.strokeStyle = "#111111";
    context.lineWidth = 3;
    context.strokeRect(frame.x, frame.y, frame.width, frame.height);
    context.beginPath();
    context.moveTo(label_box.x + label_box.width, frame.y);
    context.lineTo(label_box.x + label_box.width, frame.y + frame.height);
    context.stroke();
    context.fillStyle = "#111111";
    context.font = "bold 44px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, label_box.x + label_box.width / 2, label_box.y + label_box.height / 2);
    for (const x of crop.dividers) {
      const across = image.x + (x - crop.source.x) * composite.scale;
      context.beginPath();
      context.moveTo(across, frame.y);
      context.lineTo(across, frame.y + frame.height);
      context.stroke();
    }
    context.save();
    context.beginPath();
    context.rect(image.x, image.y, image.width, image.height);
    context.clip();
    context.translate(image.x, image.y);
    context.scale(composite.scale, composite.scale);
    context.translate(-crop.source.x, -crop.source.y);
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const path of crop.strokes.flatMap((stroke) => stroke.paths)) {
      const shape = new Path2D(path.d);
      if (path.fill !== "none") { context.fillStyle = path.fill; context.fill(shape); }
      if (path.stroke !== "none") { context.strokeStyle = path.stroke; context.lineWidth = path.stroke_width; context.stroke(shape); }
    }
    context.restore();
  }
  const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("The worksheet image could not be made")), "image/png"));
  return new File([png], `worksheet-${submissionId.slice(0, 8)}-${crypto.randomUUID()}.png`, { type: "image/png" });
}
