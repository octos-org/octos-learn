import { describe, expect, it } from "vitest";
import { LESSON_ZONE_PADDING, lessonZonePath, lessonZones, type LessonZone } from "./lesson-zones";

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const pad = (r: ReturnType<typeof rect>, p = LESSON_ZONE_PADDING) => rect(r.x - p, r.y - p, r.width + 2 * p, r.height + 2 * p);
const overlaps = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
const zonesOverlap = (a: LessonZone, b: LessonZone) => a.rects.some((x) => b.rects.some((y) => overlaps(x, y)));

describe("lessonZones (North Star M1a)", () => {
  it("draws one padded part round a lesson's cards", () => {
    const [zone] = lessonZones({ lessons: [{ id: "a", cards: [rect(100, 50, 200, 100), rect(100, 170, 400, 180)], attachments: [] }], activeTopicId: "a" });
    expect(zone).toEqual({ id: "a", rects: [pad(rect(100, 50, 400, 300))], bounds: pad(rect(100, 50, 400, 300)), active: true });
  });

  it("takes in the lesson's question card and each attachment joined to its card", () => {
    const card = rect(394, 50, 400, 300);
    const [zone] = lessonZones({ lessons: [{
      id: "a", cards: [card], question: rect(100, 50, 270, 130),
      attachments: [{ rect: rect(394, 380, 360, 120), anchor: card }],
    }] });
    expect(zone!.rects).toEqual([pad(rect(100, 50, 694, 300)), pad(rect(394, 50, 400, 450))]);
    expect(zone!.active).toBe(false);
  });

  it("draws nothing for a lesson with nothing on the board yet", () => {
    expect(lessonZones({ lessons: [{ id: "a", cards: [], attachments: [] }] })).toEqual([]);
    expect(lessonZones({ lessons: [{ id: "a", cards: [rect(0, 0, 0, 0)], attachments: [] }] })).toEqual([]);
  });

  it("follows a lesson that is not a rectangle, never covering the next lesson", () => {
    // Lesson a's thinking card hangs down at the right, beside lesson b (as Q1 then Q4 at 1920).
    const aCard = rect(20, 20, 1670, 360);
    const thinking = rect(1830, 160, 330, 360);
    const bCards = [rect(20, 408, 1280, 320)];
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: [aCard], attachments: [{ rect: thinking, anchor: rect(1449, 20, 239, 193) }] },
      { id: "b", cards: bCards, attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    for (const card of bCards) expect(a!.rects.some((part) => overlaps(part, card))).toBe(false);
    expect(a!.rects.some((part) => part.x <= thinking.x && part.x + part.width >= thinking.x + thinking.width && part.y + part.height >= thinking.y + thinking.height)).toBe(true);
  });

  it("drops a join that would cross another lesson, keeping the attachment alone", () => {
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: [rect(0, 0, 300, 100)], attachments: [{ rect: rect(0, 400, 300, 100), anchor: rect(0, 0, 300, 100) }] },
      { id: "b", cards: [rect(0, 200, 300, 100)], attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    expect(a!.rects).toHaveLength(2);
  });

  it("never lets two zones meet, however close the lessons", () => {
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: [rect(0, 0, 300, 200)], attachments: [] },
      { id: "b", cards: [rect(320, 0, 300, 200)], attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
  });

  it("writes one closed rounded rectangle per part, in the zone's own coordinates", () => {
    const [zone] = lessonZones({ lessons: [{ id: "a", cards: [rect(100, 100, 200, 100)], attachments: [] }] });
    const path = lessonZonePath(zone!);
    expect(path.match(/Z/g)).toHaveLength(1);
    expect(path.startsWith("M26 0H")).toBe(true);
  });
});
