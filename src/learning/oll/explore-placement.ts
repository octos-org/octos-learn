import type { WhiteboardRect } from "../whiteboard-placement";

const overlap = (a: WhiteboardRect, b: WhiteboardRect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

export type ExploreSide = "right" | "left" | "below" | "above";

/**
 * Where a card's controls open on the screen, and where the button that opens them sits on the board: beside the card, clear of its picture, then clear of the app's own chrome.
 * The side it is on is kept while it is as good as any other, so a panel that grows does not jump.
 */
export function explorePlacement({ card, panel, area, chrome = [], keep, gap = 14 }: {
  card: WhiteboardRect;
  panel: { width: number; height: number };
  area: WhiteboardRect;
  chrome?: readonly WhiteboardRect[];
  keep?: ExploreSide;
  gap?: number;
}): { side: ExploreSide; x: number; y: number } {
  const within = (value: number, start: number, length: number, size: number) =>
    Math.max(start, Math.min(value, start + length - size));
  const at = (side: ExploreSide, x: number, y: number) => ({
    side, x: within(x, area.x, area.width, panel.width), y: within(y, area.y, area.height, panel.height),
  });
  const bottom = card.y + card.height, right = card.x + card.width;
  const places = [
    at("right", right + gap, card.y), at("right", right + gap, bottom - panel.height),
    at("left", card.x - gap - panel.width, card.y), at("left", card.x - gap - panel.width, bottom - panel.height),
    at("below", right - panel.width, bottom + gap), at("below", card.x, bottom + gap),
    at("above", card.x, card.y - gap - panel.height), at("above", right - panel.width, card.y - gap - panel.height),
  ];
  const cost = ({ side, x, y }: typeof places[number]) => {
    const rect = { x, y, ...panel };
    return overlap(rect, card) * 4 + chrome.reduce((sum, item) => sum + overlap(rect, item), 0) + (side === keep ? 0 : 1);
  };
  return places.reduce((best, place) => cost(place) < cost(best) ? place : best);
}
