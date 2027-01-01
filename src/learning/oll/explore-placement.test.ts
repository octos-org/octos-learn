import { describe, expect, it } from "vitest";
import { explorePlacement } from "./explore-placement";

const area = { x: 16, y: 16, width: 1248, height: 688 };
const panel = { width: 320, height: 200 };
const covers = (place: { x: number; y: number }, card: { x: number; y: number; width: number; height: number }, size = panel) =>
  place.x < card.x + card.width && place.x + size.width > card.x && place.y < card.y + card.height && place.y + size.height > card.y;

describe("where a card's controls open", () => {
  it("opens beside the card, never over it while a side has room", () => {
    const left = { x: 60, y: 120, width: 420, height: 260 };
    expect(explorePlacement({ card: left, panel, area })).toEqual({ side: "right", x: 494, y: 120 });
    const right = { x: 820, y: 120, width: 420, height: 260 };
    const place = explorePlacement({ card: right, panel, area });
    expect(place.side).toBe("left");
    expect(covers(place, right)).toBe(false);
    const wide = { x: 40, y: 100, width: 1200, height: 260 };
    expect(explorePlacement({ card: wide, panel, area }).side).toBe("below");
  });

  it("stays clear of the app's own chrome when another place is free, and stays on the screen", () => {
    const card = { x: 500, y: 300, width: 380, height: 260 };
    const teacher = { x: 900, y: 280, width: 360, height: 420 };
    const place = explorePlacement({ card, panel, area, chrome: [teacher] });
    expect(covers(place, teacher)).toBe(false);
    expect(covers(place, card)).toBe(false);
    const corner = explorePlacement({ card: { x: 1100, y: 600, width: 300, height: 300 }, panel, area });
    expect(corner.x + panel.width).toBeLessThanOrEqual(area.x + area.width);
    expect(corner.y + panel.height).toBeLessThanOrEqual(area.y + area.height);
  });

  it("keeps its side while the panel grows, unless that would now cover the card", () => {
    const card = { x: 460, y: 200, width: 360, height: 200 };
    expect(explorePlacement({ card, panel, area, keep: "left" }).side).toBe("left");
    expect(explorePlacement({ card, panel: { width: 320, height: 420 }, area, keep: "left" }).side).toBe("left");
    expect(explorePlacement({ card: { ...card, x: 100 }, panel, area, keep: "left" }).side).toBe("right");
  });

  it("sets a card's button under it, or beside it when another card is there", () => {
    const button = { width: 72, height: 28 }, open = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 };
    const card = { x: 100, y: 100, width: 300, height: 200 }, under = { x: 100, y: 310, width: 300, height: 100 };
    const place = (chrome: typeof card[]) => explorePlacement({ card, panel: button, area: open, chrome: [card, ...chrome], keep: "below", gap: 4 });
    expect(place([])).toEqual({ side: "below", x: 328, y: 304 });
    expect(place([under]).side).toBe("right");
    expect(covers(place([under]), under, button)).toBe(false);
  });
});
