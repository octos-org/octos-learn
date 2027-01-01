import { describe, expect, it } from "vitest";
import { exploreFrame, type ExploreCamera } from "./explore-framing";

const area = { x: 36, y: 100, width: 1208, height: 492 };
const panels = { beside: { width: 264, height: 170 }, below: { width: 480, height: 110 } };
const chrome = [{ x: 1136, y: 542, width: 120, height: 160 }, { x: 1208, y: 468, width: 48, height: 48 }];
const card = { x: 600, y: 900, width: 560, height: 300 };
const overview: ExploreCamera = { panX: 400, panY: 100, scale: .3 };
const show = (rect: typeof card, camera: ExploreCamera) => ({ x: camera.panX + rect.x * camera.scale, y: camera.panY + rect.y * camera.scale, width: rect.width * camera.scale, height: rect.height * camera.scale });
const hits = (a: typeof card, b: typeof card) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const within = (a: typeof card) => a.x >= area.x - 1 && a.y >= area.y - 1 && a.x + a.width <= area.x + area.width + 1 && a.y + a.height <= area.y + area.height + 1;

describe("framing a card with its controls", () => {
  it("brings a small card up large beside its panel, clear of the app's own buttons", () => {
    const frame = exploreFrame({ card, others: [], panels, area, chrome, maxScale: 1.1, current: overview });
    const seen = show(card, frame.camera!);
    expect(frame.camera!.scale).toBeCloseTo(1.1);
    expect(seen.width * seen.height).toBeGreaterThan(frame.panel.width * frame.panel.height * 3);
    for (const rect of [seen, frame.panel]) { expect(within(rect)).toBe(true); expect(chrome.some((item) => hits(item, rect))).toBe(false); }
    expect(hits(seen, frame.panel)).toBe(false);
  });

  it("opens the panel on the side where no other card is", () => {
    const note = { x: 1180, y: 900, width: 300, height: 300 };
    const frame = exploreFrame({ card, others: [note], panels, area, chrome, maxScale: 1.1, current: overview });
    expect(frame.side).toBe("left");
    expect(hits(show(note, frame.camera!), frame.panel)).toBe(false);
  });

  it("puts the panel under a wide card rather than shrink it", () => {
    const frame = exploreFrame({ card: { ...card, width: 1080, height: 220 }, others: [], panels, area, maxScale: 1.1, current: overview });
    expect(["below", "above"]).toContain(frame.side);
    expect(frame.camera!.scale).toBeGreaterThan(1);
  });

  it("leaves a card that is already large, with a free place beside it, where it is", () => {
    const current = { panX: 100 - 600, panY: 150 - 900, scale: 1 };
    const frame = exploreFrame({ card, others: [], panels, area, chrome, maxScale: 1.1, current });
    expect(frame.camera).toBeNull();
    expect(hits(show(card, current), frame.panel)).toBe(false);
    // Large, but partly off the screen: it is brought back.
    expect(exploreFrame({ card, others: [], panels, area, chrome, maxScale: 1.1, current: { ...current, panX: -900 } }).camera).not.toBeNull();
  });

  it("still finds a place on a very small screen", () => {
    const tiny = { x: 8, y: 60, width: 300, height: 200 };
    const { panel } = exploreFrame({ card, others: [], panels, area: tiny, maxScale: 1.1, current: overview });
    expect(panel.x).toBeGreaterThanOrEqual(tiny.x - 1);
    expect(panel.x + panel.width).toBeLessThanOrEqual(tiny.x + tiny.width + 1);
    expect(panel.y + panel.height).toBeLessThanOrEqual(tiny.y + tiny.height + 1);
  });
});
