// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildAtlas } from "./atlas-model";
import type { PaintState } from "./paint-atlas";


type Rect = { x: number; y: number; w: number; h: number; alpha: number };
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("Image", class extends EventTarget { complete = true; naturalWidth = 2560; naturalHeight = 1440; src = ""; });
});
afterEach(() => vi.unstubAllGlobals());

/** Records where each picture lands on the screen, whatever transform it was drawn through. */
function recorder() {
  const drawn: Rect[] = [], stack: number[][] = [];
  let [tx, ty, turn] = [0, 0, 0];
  const ctx = {
    globalAlpha: 1, globalCompositeOperation: "source-over", imageSmoothingQuality: "low",
    save: () => { stack.push([tx, ty, turn]); }, restore: () => { [tx, ty, turn] = stack.pop()!; },
    translate: (x: number, y: number) => { tx += x; ty += y; }, rotate: (a: number) => { turn += a; },
    drawImage: (_: unknown, x: number, y: number, w: number, h: number) => {
      drawn.push(turn ? { x: tx - y - h, y: ty + x, w: h, h: w, alpha: ctx.globalAlpha } : { x: tx + x, y: ty + y, w, h, alpha: ctx.globalAlpha });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}
const sky = (over: Partial<PaintState>): PaintState => ({ view: { x: 0, y: 0, k: 1 }, width: 1440, height: 836, time: 0, reduceMotion: true, lit: new Map(), near: new Set(), unveil: true, selected: null, hover: null, igniteFrom: null, ...over });

it("covers the whole sky on every screen, however far the map is moved or zoomed", async () => {
  const { loadSky, paintSky } = await import("./galaxy-light");
  loadSky(() => {});
  for (const [width, height] of [[1440, 836], [960, 494], [1920, 1016], [390, 612], [820, 1000]]) {
    const atlas = buildAtlas();
    for (const k of [.12, .3, 1, 2.4, 6]) for (const x of [-4000, -300, 0, 300, 4000]) for (const y of [-4000, 0, 4000]) {
      const { ctx, drawn } = recorder();
      paintSky(ctx, atlas, sky({ width, height, view: { x, y, k } }), 1);
      expect(drawn).toHaveLength(1);
      const [r] = drawn, at = JSON.stringify({ width, height, k, x, y, r });
      expect(r.x, at).toBeLessThanOrEqual(0); expect(r.y, at).toBeLessThanOrEqual(0);
      expect(r.x + r.w, at).toBeGreaterThanOrEqual(width); expect(r.y + r.h, at).toBeGreaterThanOrEqual(height);
    }
  }
});

it("steps back under the mist and while looking for lessons", async () => {
  const { loadSky, paintSky } = await import("./galaxy-light");
  loadSky(() => {});
  const strength = (over: Partial<PaintState>) => { const { ctx, drawn } = recorder(); paintSky(ctx, buildAtlas(), sky(over), 1); return drawn[0].alpha; };
  expect(strength({ unveil: false })).toBeLessThan(strength({}));
  expect(strength({ findCourses: true })).toBeLessThan(strength({}));
});
