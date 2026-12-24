import { useLayoutEffect, useMemo, useState } from "react";
import svgpath from "svgpath";
import type { CameraSnapshot } from "octos-lesson-language/web-runtime";
import { isPaged, type PagedWorksheet, type Worksheet, type WorksheetInk, type WorksheetInkStroke } from "./worksheet-contract";
import type { WorksheetCamera } from "./use-arrival";
import { pageOfItem, seenThrough } from "./worksheet-geometry";

export function visiblePages(sheet: Worksheet, { camera, viewport }: CameraSnapshot, overscan = true) {
  const seen = seenThrough(camera, { x: 0, y: 0, width: viewport.width, height: viewport.height });
  // Grading treats the single strip on older worksheets as page zero.
  const frames = isPaged(sheet) ? sheet.pages : [{ bbox: sheet.frame }];
  const pages = new Set<number>();
  frames.forEach(({ bbox }, i) => {
    if (bbox.y >= seen.y + seen.height || bbox.y + bbox.height <= seen.y ||
      bbox.x >= seen.x + seen.width || bbox.x + bbox.width <= seen.x) return;
    if (overscan && i > 0) pages.add(i - 1);
    pages.add(i);
    if (overscan && i + 1 < frames.length) pages.add(i + 1);
  });
  return [...pages];
}

export function usePageWindow(sheet: PagedWorksheet, destination: number, confirmingItems: readonly string[], board?: WorksheetCamera) {
  const enabled = typeof document !== "undefined" && document.documentElement.dataset.runtimePlatform === "android";
  const [visible, setVisible] = useState<number[]>([]);
  const [focused, focus] = useState<number | null>(null);
  const [edits, setEdits] = useState<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    if (!enabled || !board) return;
    let previous: number[] | undefined;
    return board.subscribeCamera((_, frame) => {
      const pages = visiblePages(sheet, frame);
      if (previous?.length === pages.length && pages.every((page, i) => previous![i] === page)) return;
      previous = pages;
      setVisible(pages);
    });
  }, [sheet, enabled, board]);
  const pages = useMemo(() => {
    if (!enabled) return null;
    const mounted = new Set(visible);
    // Mount the destination before the first frame of a long jump.
    mounted.add(destination);
    if (!board || !visible.length) {
      mounted.add(destination - 1);
      mounted.add(destination + 1);
    }
    if (focused !== null) mounted.add(focused);
    for (const id of confirmingItems) mounted.add(pageOfItem(sheet, id));
    for (const id of edits) mounted.add(pageOfItem(sheet, id));
    return mounted;
  }, [board, confirmingItems, destination, edits, enabled, focused, sheet, visible]);
  return { pages, focus, setEdits };
}

// The convex hull of the absolute Bézier control points contains the
// stroke. Include its round caps. Keep unfamiliar geometry on every page.
function verticalExtent(stroke: WorksheetInkStroke) {
  let top = Infinity, bottom = -Infinity;
  for (const path of stroke.paths) {
    const edge = path.stroke === "none" ? 0 : path.stroke_width / 2;
    const include = (y: number) => {
      top = Math.min(top, y - edge);
      bottom = Math.max(bottom, y + edge);
    };
    svgpath(path.d).abs().unshort().iterate((segment, _, _x, y) => {
      switch (segment[0]) {
        case "H": include(y); break;
        case "V": include(segment[1]); break;
        case "M": case "L": include(segment[2]); break;
        case "Q": include(segment[2]); include(segment[4]); break;
        case "C": include(segment[2]); include(segment[4]); include(segment[6]); break;
        case "Z": case "z": break;
        default: top = -Infinity; bottom = Infinity;
      }
    });
  }
  return { top, bottom };
}

/** Index once per submission. A stroke can span multiple pages, but is
 * painted once in its original stacking order, with its original owner. */
export function partitionInk(sheet: PagedWorksheet, ink: WorksheetInk) {
  const buckets = sheet.pages.map((): number[] => []);
  ink.strokes.forEach((stroke, index) => {
    const owner = pageOfItem(sheet, stroke.item_id);
    const { top, bottom } = verticalExtent(stroke);
    sheet.pages.forEach(({ bbox }, i) => {
      if (i === owner || top <= bbox.y + bbox.height && bottom >= bbox.y) buckets[i]!.push(index);
    });
  });
  return (pages: ReadonlySet<number>): WorksheetInk => {
    const indices = new Set<number>();
    for (const page of pages) for (const index of buckets[page] ?? []) indices.add(index);
    return { ...ink, strokes: [...indices].sort((a, b) => a - b).map((i) => ink.strokes[i]!) };
  };
}
