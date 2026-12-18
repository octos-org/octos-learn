import { describe, expect, it } from "vitest";
import { LESSON_ZONE_PADDING, lessonOwnerOf, lessonZonePath, lessonZones, unionOutline, zoneItemsByLesson, type LessonZone } from "./lesson-zones";

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const pad = (r: ReturnType<typeof rect>, p = LESSON_ZONE_PADDING) => rect(r.x - p, r.y - p, r.width + 2 * p, r.height + 2 * p);
const overlaps = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
  Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
const zonesOverlap = (a: LessonZone, b: LessonZone) => a.rects.some((x) => b.rects.some((y) => overlaps(x, y)));
const contains = (outer: ReturnType<typeof rect>, inner: ReturnType<typeof rect>) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;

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

  it("shrinks the margin to under half a tight gap, so a 10 px gap is never crossed", () => {
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: [rect(0, 0, 300, 200)], attachments: [] },
      { id: "b", cards: [rect(310, 0, 300, 200)], attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    expect(a!.rects).toEqual([pad(rect(0, 0, 300, 200), 4)]);
    // Touching lessons keep no margin at all.
    const [c, d] = lessonZones({ lessons: [
      { id: "c", cards: [rect(0, 0, 300, 200)], attachments: [] },
      { id: "d", cards: [rect(300, 0, 300, 200)], attachments: [] },
    ] });
    expect(zonesOverlap(c!, d!)).toBe(false);
    expect(c!.rects).toEqual([rect(0, 0, 300, 200)]);
  });

  it("splits a lesson's box into its cards where another lesson's card sits inside it", () => {
    const aCards = [rect(0, 0, 200, 200), rect(500, 0, 200, 200)];
    const bCard = rect(250, 50, 200, 100);
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: aCards, attachments: [] },
      { id: "b", cards: [bCard], attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    expect(a!.rects).toHaveLength(2);
  });

  it("splits two crossing lessons whose boxes overlap though no card touches the other's", () => {
    // Lesson a above and below, lesson b left and right: each box passes the other's cards but the boxes cross.
    const aCards = [rect(100, 0, 100, 100), rect(100, 300, 100, 100)];
    const bCards = [rect(0, 150, 90, 100), rect(210, 150, 90, 100)];
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: aCards, attachments: [] },
      { id: "b", cards: bCards, attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    for (const card of aCards) expect(a!.rects.some((part) => contains(part, card))).toBe(true);
    for (const card of bCards) expect(b!.rects.some((part) => contains(part, card))).toBe(true);
  });

  it("never lets two zones overlap and always covers every card, on random layouts", () => {
    let seed = 7;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let run = 0; run < 300; run += 1) {
      // Cards in a jittered grid never overlap one another; each belongs to one of three lessons.
      const lessons = ["a", "b", "c"].map((id) => ({ id, cards: [] as ReturnType<typeof rect>[], attachments: [] as Array<{ rect: ReturnType<typeof rect>; anchor?: ReturnType<typeof rect> }>, question: undefined as ReturnType<typeof rect> | undefined }));
      const cell = 120 + Math.floor(random() * 120);
      for (let row = 0; row < 4; row += 1) {
        for (let column = 0; column < 4; column += 1) {
          if (random() < 0.25) continue;
          const width = 20 + Math.floor(random() * (cell - 20));
          const height = 20 + Math.floor(random() * (cell - 20));
          const card = rect(column * cell + Math.floor(random() * (cell - width)), row * cell + Math.floor(random() * (cell - height)), width, height);
          const lesson = lessons[Math.floor(random() * 3)]!;
          const roll = random();
          if (roll < 0.15 && lesson.cards.length) lesson.attachments.push({ rect: card, anchor: lesson.cards[0] });
          else if (roll < 0.25 && !lesson.question) lesson.question = card;
          else lesson.cards.push(card);
        }
      }
      const input = lessons.map(({ question, ...lesson }) => ({ ...lesson, ...(question ? { question } : {}) }));
      const zones = lessonZones({ lessons: input });
      for (const zone of zones) {
        for (const other of zones) if (other !== zone) expect(zonesOverlap(zone, other), `run ${run}: ${zone.id} meets ${other.id}`).toBe(false);
        const lesson = input.find((each) => each.id === zone.id)!;
        const own = [...lesson.cards, ...lesson.attachments.map((attachment) => attachment.rect), ...(lesson.question ? [lesson.question] : [])];
        for (const card of own) expect(zone.rects.some((part) => contains(part, card)), `run ${run}: a card of ${zone.id} is outside its zone`).toBe(true);
      }
    }
  });

  it("drops a route's box that would cover another lesson, keeping that lesson's cards and label covered", () => {
    // Lesson a's connection runs from its top card down round lesson b to its bottom card: an L-shaped route whose box
    // covers b. The route's box goes; a's cards and the label badge keep their zone.
    const a1 = rect(0, 0, 100, 50);
    const a2 = rect(300, 300, 100, 50);
    const label = rect(40, 160, 30, 20);
    const route = rect(48, 48, 254, 254);
    const b1 = rect(150, 100, 100, 50);
    const [a, b] = lessonZones({ lessons: [
      { id: "a", cards: [a1, a2, label], attachments: [], routes: [route] },
      { id: "b", cards: [b1], attachments: [] },
    ] });
    expect(zonesOverlap(a!, b!)).toBe(false);
    for (const card of [a1, a2, label]) expect(a!.rects.some((part) => contains(part, card))).toBe(true);
    expect(b!.rects.some((part) => contains(part, b1))).toBe(true);
    expect(a!.rects.some((part) => contains(part, route))).toBe(false);
    // Taken in as a card, as before, the route's box could not split and covered lesson b.
    const [asCardA, asCardB] = lessonZones({ lessons: [
      { id: "a", cards: [a1, a2, label, route], attachments: [] },
      { id: "b", cards: [b1], attachments: [] },
    ] });
    expect(zonesOverlap(asCardA!, asCardB!)).toBe(true);
    // With nothing of another lesson under it, the route stays in its lesson's zone.
    const [alone] = lessonZones({ lessons: [{ id: "a", cards: [a1, a2], attachments: [], routes: [route] }] });
    expect(alone!.rects.some((part) => contains(part, route))).toBe(true);
  });

  it("works out zones for a large board without running out of stack", () => {
    // Two lessons of 1200 cards interleaved column by column: both split into single cards, 1,440,000 pairs to
    // measure (spread into Math.min, as before, this threw from 800 cards each).
    const cards = (offset: number) => Array.from({ length: 1200 }, (_, i) => rect((i % 40) * 40 + offset, Math.floor(i / 40) * 40, 15, 15));
    const [a, b] = lessonZones({ lessons: [{ id: "a", cards: cards(0), attachments: [] }, { id: "b", cards: cards(20), attachments: [] }] });
    expect(a!.rects).toHaveLength(1200);
    expect(zonesOverlap(a!, b!)).toBe(false);
  });

  it("writes one closed rounded outline in the zone's own coordinates", () => {
    const [zone] = lessonZones({ lessons: [{ id: "a", cards: [rect(100, 100, 200, 100)], attachments: [] }] });
    const path = lessonZonePath(zone!);
    expect(path.match(/M/g)).toHaveLength(1);
    expect(path.match(/Z/g)).toHaveLength(1);
    expect(path.match(/A/g)).toHaveLength(4);
    expect(path.startsWith("M26 0L")).toBe(true);
  });

  describe("the outline of a zone's parts (B1: no seam where parts meet)", () => {
    // A point is on the outline's straight runs when it lies on a segment between consecutive corners.
    const inside = (rects: ReturnType<typeof rect>[], x: number, y: number) => rects.some((r) => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height);
    const segments = (loop: Array<{ x: number; y: number }>) => loop.map((corner, index) => [corner, loop[(index + 1) % loop.length]!] as const);

    it("traces overlapping parts once round the outside, with no line inside the union", () => {
      // An L: a wide part and a tall part that overlap, plus a third part wholly inside the first.
      const parts = [rect(0, 0, 300, 100), rect(200, 50, 100, 250), rect(20, 20, 50, 40)];
      const loops = unionOutline(parts);
      expect(loops).toHaveLength(1);
      expect(loops[0]).toEqual([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 200, y: 300 }, { x: 200, y: 100 }, { x: 0, y: 100 }]);
      // No piece of the outline runs through the union's inside: each segment's midpoint, nudged to either side, has
      // the union on exactly one side.
      for (const [a, b] of segments(loops[0]!)) {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const nx = Math.sign(b.y - a.y), ny = -Math.sign(b.x - a.x);
        expect(inside(parts, mx + nx, my + ny) !== inside(parts, mx - nx, my - ny)).toBe(true);
      }
      const path = lessonZonePath({ id: "z", rects: parts, bounds: rect(0, 0, 300, 300), active: true } as LessonZone);
      expect(path.match(/M/g)).toHaveLength(1);
      expect(path.match(/A/g)).toHaveLength(6);
      // The concave corner (200, 100) turns the other way: one arc with sweep 0, five with sweep 1.
      expect(path.match(/A[\d.]+ [\d.]+ 0 0 0 /g)).toHaveLength(1);
    });

    it("gives parts that only touch at a corner their own loops, and keeps a hole as its own loop", () => {
      expect(unionOutline([rect(0, 0, 10, 10), rect(10, 10, 10, 10)])).toHaveLength(2);
      const ring = [rect(0, 0, 30, 10), rect(0, 20, 30, 10), rect(0, 0, 10, 30), rect(20, 0, 10, 30)];
      expect(unionOutline(ring)).toHaveLength(2);
      expect(unionOutline([])).toEqual([]);
    });

    it("draws a zone split for a neighbour as one outline: the M1a shapes with many parts", () => {
      const cards = (offset: number) => Array.from({ length: 1200 }, (_, i) => rect((i % 40) * 40 + offset, Math.floor(i / 40) * 40, 15, 15));
      const [a] = lessonZones({ lessons: [{ id: "a", cards: cards(0), attachments: [] }, { id: "b", cards: cards(20), attachments: [] }] });
      const started = performance.now();
      const path = lessonZonePath(a!);
      expect(performance.now() - started).toBeLessThan(500);
      // Each separated part is its own closed loop; none is drawn twice.
      expect(path.match(/M/g)!.length).toBe(unionOutline(a!.rects).length);
    });
  });

  describe("which lesson owns a card", () => {
    const item = (id: string, nodeIds: string[], x = 0) => ({ id, nodeIds, rect: rect(x, 0, 10, 10) });

    it("splits a board from before regions among its lessons by the cards each lists", () => {
      // Every card is in __legacy__; two lessons list their own cards.
      const nodes = { a1: {}, a2: {}, b1: {}, stray: {} };
      const ownerOf = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "__legacy__", nodeIds: ["a1", "a2"] },
        { id: "q2", regionId: "__legacy__", nodeIds: ["b1"] },
      ] });
      const byLesson = zoneItemsByLesson([
        item("a1", ["a1"]), item("a2", ["a2"]), item("b1", ["b1"]), item("stray", ["stray"]),
        item("k:route", ["a1", "a2"]), item("cross:route", ["a2", "b1"]), item("g", ["a1", "b1"]),
      ], ownerOf);
      expect(Object.keys(byLesson).sort()).toEqual(["q1", "q2"]);
      expect(Object.keys(byLesson.q1!).sort()).toEqual(["a1", "a2", "k:route"]);
      expect(Object.keys(byLesson.q2!)).toEqual(["b1"]);
    });

    it("gives a lesson that lists no cards nothing on a board of several lessons, and everything when it is alone", () => {
      const nodes = { a1: {}, b1: {} };
      const several = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "__legacy__", nodeIds: ["a1"] },
        { id: "q2", regionId: "__legacy__" },
      ] });
      expect(zoneItemsByLesson([item("a1", ["a1"]), item("b1", ["b1"])], several)).toEqual({ q1: { a1: rect(0, 0, 10, 10) } });
      const alone = lessonOwnerOf({ nodes, lessons: [{ id: "q1", regionId: "__legacy__" }] });
      expect(Object.keys(zoneItemsByLesson([item("a1", ["a1"]), item("b1", ["b1"])], alone).q1!).sort()).toEqual(["a1", "b1"]);
    });

    it("gives the cards without a region to the one lesson without its own region, on a mixed board", () => {
      // Lesson q1 has its region; lesson q2 is from before regions and lists no cards.
      const nodes = { a1: { region_id: "q1" }, old1: {}, old2: { region_id: "__legacy__" } };
      const ownerOf = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "q1" },
        { id: "q2", regionId: "__legacy__" },
      ] });
      expect(["a1", "old1", "old2"].map(ownerOf)).toEqual(["q1", "q2", "q2"]);
      // Two lessons from before regions that list nothing: neither can claim the unlisted cards.
      const two = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "__legacy__" },
        { id: "q2", regionId: "__legacy__" },
      ] });
      expect(two("old1")).toBeUndefined();
    });

    it("counts a lesson's region that no card carries as no region, so its cards without a region are its own", () => {
      // Lesson q1's cards carry its region. Lesson q2 is from before regions: its cards have none, it lists none, and
      // the host names a region for it (from its question) that no card carries.
      const nodes = { a1: { region_id: "q1" }, old1: {}, old2: {} };
      const ownerOf = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "q1" },
        { id: "q2", regionId: "q2" },
      ] });
      expect(["a1", "old1", "old2"].map(ownerOf)).toEqual(["q1", "q2", "q2"]);
    });

    it("keeps a legacy lesson's cards while a new lesson has not written its first card", () => {
      // Lesson q1 has its region on the board. Legacy lesson q2 has cards without a region and lists none. Lesson q3 has
      // just arrived: it lists its cards, but none is written yet, so no card carries its region.
      const nodes = { a1: { region_id: "q1" }, old1: {}, old2: {} };
      const ownerOf = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "q1" },
        { id: "q2", regionId: "q2" },
        { id: "q3", regionId: "q3", nodeIds: ["n1"] },
      ] });
      expect(["a1", "old1", "old2", "n1"].map(ownerOf)).toEqual(["q1", "q2", "q2", undefined]);
    });

    it("goes by region where cards have one", () => {
      const nodes = { a1: { region_id: "q1" }, b1: { region_id: "q2" }, old: { region_id: "elsewhere" } };
      const ownerOf = lessonOwnerOf({ nodes, lessons: [
        { id: "q1", regionId: "q1", nodeIds: ["b1"] },
        { id: "q2", regionId: "q2" },
      ] });
      expect(["a1", "b1", "old", "missing"].map(ownerOf)).toEqual(["q1", "q2", undefined, undefined]);
    });
  });
});
