import skyUrl from "./night-sky.webp";
import veilUrl from "./veil.webp";
import { STAR_LEVEL, type Atlas } from "./atlas-model";
import type { PaintState } from "./paint-atlas";

const pictures = [skyUrl, veilUrl], loaded = new Map<string, HTMLImageElement>();
const drawable = (url: string) => { const image = loaded.get(url); return image?.complete && image.naturalWidth ? image : undefined; };
/** Starts loading the painted sky. `ready` runs whenever another part of it can be drawn. */
export function loadSky(ready: () => void): () => void {
  const waiting = pictures.flatMap(url => {
    if (!loaded.has(url)) loaded.set(url, Object.assign(new Image(), { src: url, decoding: "async" }));
    if (drawable(url)) { ready(); return []; }
    const image = loaded.get(url)!;
    image.addEventListener("load", ready, { once: true });
    return [image];
  });
  return () => waiting.forEach(image => image.removeEventListener("load", ready));
}

const sharedLights = new Map<string, HTMLCanvasElement | null>();
/** One soft light per colour, drawn once and stamped after that: a gradient per star per frame is what a television cannot afford. */
export function light(rgb: string, sprites = sharedLights): HTMLCanvasElement | null {
  let sprite = sprites.get(rgb);
  if (sprite === undefined) {
    sprite = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
    const ctx = sprite.getContext("2d");
    if (!ctx?.createRadialGradient) sprite = null;
    else {
      const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      // Falls off like a light seen through air: a small hot centre and a long quiet skirt.
      for (const [at, alpha] of [[0, 1], [.08, .78], [.2, .4], [.4, .15], [.68, .04], [1, 0]]) g.addColorStop(at, `rgba(${rgb},${alpha})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 96);
    }
    sprites.set(rgb, sprite);
  }
  return sprite;
}

/** How far the sky moves when the map does. Hardly at all, which is what puts the chart in front of it. */
const DRIFT = .06;
/** Draws the sky across the whole screen. It covers it however far the map is moved or zoomed. */
function spread(ctx: CanvasRenderingContext2D, image: HTMLImageElement, s: PaintState) {
  // A tall screen gets the painting on its side, so both clouds stay in view.
  const turned = s.height > s.width, long = turned ? s.height : s.width, short = turned ? s.width : s.height;
  const near = 1.05 + .07 * Math.max(0, Math.min(2.4, Math.log2(s.view.k) + .5));
  const scale = Math.max(long / image.naturalWidth, short / image.naturalHeight) * near, w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  const slide = (pan: number, spare: number) => { const t = pan * s.view.k * DRIFT / spare; return spare * t / Math.hypot(1, t); };
  const px = slide(turned ? s.view.y : s.view.x, (w - long) / 2), py = slide(turned ? -s.view.x : s.view.y, (h - short) / 2);
  ctx.save(); ctx.imageSmoothingQuality = "medium"; ctx.translate(s.width / 2, s.height / 2); if (turned) ctx.rotate(Math.PI / 2);
  ctx.drawImage(image, px - w / 2, py - h / 2, w, h); ctx.restore();
}

/** The domain colours again, but deep: light seen through dust, not fog in front of the stars. */
const HAZE = ["58,104,226", "112,78,222", "34,136,196", "36,150,128", "158,72,176", "190,92,86"];
/** Enough to feel the difference, never enough to compete with the stars. */
const LIGHT = .36;
const WORLD = { size: 900, scale: .6 };
const kept = new WeakMap<object, { atlas: Atlas; layer: HTMLCanvasElement }>();
/** The light a learner has brought to the chart: each domain's own colour gathers where its stars are lit. Made when progress changes, never per frame. */
function brought(atlas: Atlas, s: Pick<PaintState, "lit" | "taught">, veil: HTMLImageElement): HTMLCanvasElement | undefined {
  if (!s.lit.size && !s.taught?.size) return undefined;
  const known = kept.get(s.lit);
  if (known?.atlas === atlas) return known.layer;
  const side = WORLD.size * WORLD.scale, layer = Object.assign(document.createElement("canvas"), { width: side, height: side }), ctx = layer.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, layer.width, layer.height);
  ctx.setTransform(WORLD.scale, 0, 0, WORLD.scale, layer.width / 2, layer.height / 2);
  // "screen" lets neighbours blend into one cloud without ever burning out to white.
  ctx.globalCompositeOperation = "screen";
  const stamp = (i: number, level: number) => {
    const { x, y, domain } = atlas.stars[i], sprite = light(HAZE[domain % HAZE.length]), r = [0, 72, 84, 108][level];
    ctx.globalAlpha = [0, .42, .52, .7][level]; if (sprite) ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  };
  for (const i of s.taught?.keys() ?? []) if (!s.lit.has(i)) stamp(i, 1);
  for (const [i, topic] of s.lit) stamp(i, STAR_LEVEL[topic.state]);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "multiply"; ctx.drawImage(veil, -WORLD.size / 2, -WORLD.size / 2, WORLD.size, WORLD.size);
  kept.set(s.lit, { atlas, layer });
  return layer;
}

/** The night behind the chart, and the learner's own light on it. */
export function paintSky(ctx: CanvasRenderingContext2D, atlas: Atlas, s: PaintState, opening: number) {
  const [sky, veil] = pictures.map(drawable), quiet = s.findCourses ? .5 : 1;
  if (sky) { ctx.globalAlpha = (s.unveil ? 1 : .8) * (s.findCourses ? .62 : 1); spread(ctx, sky, s); }
  const layer = veil && opening > 0 ? brought(atlas, s, veil) : undefined;
  if (layer) {
    const k = s.view.k, side = WORLD.size * k;
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = LIGHT * quiet * opening;
    ctx.drawImage(layer, s.width / 2 + s.view.x * k - side / 2, s.height / 2 + s.view.y * k - side / 2, side, side);
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.globalAlpha = 1;
}
