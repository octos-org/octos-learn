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
const LONGEST_SIDE = 3072;
/** Boxes side by side, so that many of them do not make a tall, narrow image with little left of each. */
const columnsFor = (boxes: number) => boxes <= 5 ? 1 : boxes <= 16 ? 2 : 3;

const union = (a: WhiteboardRect, b: WhiteboardRect): WhiteboardRect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** Where the lines between a row's parts are, across the board. */
export const rowDividers = (item: WorksheetWrittenItem): number[] =>
  Array.from({ length: answerParts(item) - 1 }, (_, index) => item.answer_bbox.x + item.answer_bbox.width * (index + 1) / answerParts(item));

/** The answer boxes with ink in them. Scratch work is never part of what is read as an answer. */
export function answerCrops(worksheet: Worksheet, ink: WorksheetInk, itemIds: readonly string[],
  measure?: (paths: WorksheetInkPath[]) => WhiteboardRect | null): WorksheetCrop[] {
  const unread = new Set(itemIds), answers = new Map<string, WorksheetInkStroke[]>();
  for (const stroke of ink.strokes) {
    if (stroke.region !== "answer" || !unread.has(stroke.item_id)) continue;
    const group = answers.get(stroke.item_id);
    if (group) group.push(stroke);
    else answers.set(stroke.item_id, [stroke]);
  }
  const crops = worksheet.items.flatMap((item) => {
    const strokes = answers.get(item.item_id);
    if (!isWrittenItem(item) || !strokes) return [];
    return [{ item_id: item.item_id, label: readerLabel(worksheet, item), source: item.answer_bbox, strokes, dividers: rowDividers(item) }];
  });
  const paths = crops.map(({ strokes }) => strokes.flatMap((stroke) => stroke.paths));
  const bounds = measure ? paths.map(measure) : measurePaths(paths);
  return crops.map((crop, i) => ({ ...crop, source: bounds[i] ? union(crop.source, bounds[i]) : crop.source }));
}

/** Where each crop goes: in rows from left to right, as on the worksheet, each labelled and bordered, all at one scale. */
export function planComposite(crops: readonly WorksheetCrop[]): WorksheetComposite {
  const columns = columnsFor(crops.length), rows = Math.ceil(crops.length / columns);
  /** The largest of what stands in one column or row. */
  const largest = (count: number, place: (index: number) => number, size: (crop: WorksheetCrop) => number) =>
    Array.from({ length: count }, (_, at) => Math.max(1, ...crops.filter((_crop, index) => place(index) === at).map(size)));
  const widths = largest(Math.min(columns, crops.length), (index) => index % columns, (crop) => crop.source.width);
  const heights = largest(rows, (index) => Math.floor(index / columns), (crop) => crop.source.height);
  const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);
  // Margins and labels keep their size; only the handwriting is scaled to fit.
  const besideEach = LABEL_WIDTH + PADDING * 2 + MARGIN, aroundEach = PADDING * 2 + MARGIN;
  const scale = Math.min(SCALE, (LONGEST_SIDE - MARGIN - rows * aroundEach) / (sum(heights) || 1), (LONGEST_SIDE - MARGIN - widths.length * besideEach) / (sum(widths) || 1));
  const offset = (sizes: number[], at: number, extra: number) => MARGIN + sizes.slice(0, at).reduce((total, size) => total + Math.floor(size * scale) + extra, 0);
  const cells = crops.map((crop, index) => {
    const x = offset(widths, index % columns, besideEach), y = offset(heights, Math.floor(index / columns), aroundEach);
    const image = { x: x + LABEL_WIDTH + PADDING, y: y + PADDING, width: Math.floor(crop.source.width * scale), height: Math.floor(crop.source.height * scale) };
    const frame = { x, y, width: LABEL_WIDTH + PADDING * 2 + image.width, height: image.height + PADDING * 2 };
    return { item_id: crop.item_id, label: crop.label, frame, label_box: { x, y, width: LABEL_WIDTH, height: frame.height }, image, crop };
  });
  return { width: offset(widths, widths.length, besideEach), height: offset(heights, rows, aroundEach), scale, cells };
}

/** The box drawn paths cover, line width included. */
function measurePaths(groups: WorksheetInkPath[][]): (WhiteboardRect | null)[] {
  if (!groups.length) return [];
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;visibility:hidden";
  const rows = groups.map((paths) => paths.map((path) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", "path");
    element.setAttribute("d", path.d);
    svg.append(element);
    return { element, path };
  }));
  document.body.append(svg);
  try {
    return rows.map((row) => row.reduce<WhiteboardRect | null>((bounds, { element, path }) => {
      const { x, y, width, height } = element.getBBox();
      const edge = path.stroke === "none" ? 0 : path.stroke_width / 2;
      const box = { x: x - edge, y: y - edge, width: width + edge * 2, height: height + edge * 2 };
      return bounds ? union(bounds, box) : box;
    }, null));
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
