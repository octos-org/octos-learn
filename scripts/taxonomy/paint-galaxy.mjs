// Paints the Star Atlas sky, offline: an even, deep navy night with two quiet clouds in opposite corners.
// The chart is printed on top of it, so the middle stays calm. "night-sky" is the sky; "veil" is the grain of the light a learner adds.
// usage: node scripts/taxonomy/paint-galaxy.mjs [sky.png|.webp veil.png|.webp] [width]
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clamp, develop, dot, fbm, mix, noise, plate, ridged, seeded, smooth, starTint } from "./night-tools.mjs";

export function paintSky(W = 2560) {
  const H = Math.round(W * 9 / 16), S = W / 16, sky = plate(W, H), dust = new Float32Array(W * H);
  // Where the clouds lie, how they lean, and how large they are, in a 16×9 picture.
  const clouds = [{ x: 1.5, y: 7.1, lean: -.62, long: 4.3, wide: 1.45, power: 1 }, { x: 14.7, y: 2.3, lean: -.5, long: 3.7, wide: 1.3, power: .92 }];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i + .5) / S, y = (j + .5) / S, o = (j * W + i) * 3;
    const fall = Math.hypot((x - 8) / 9.4, (y - 4.2) / 6), rest = smooth(1.05, .1, fall), slow = 1 + .32 * fbm(x * .16 + 3, y * .2 + 8, 4);
    let r = mix(.0024, .0068, rest) * slow, g = mix(.0036, .0125, rest) * slow, b = mix(.0125, .047, rest) * slow, body = 0;
    for (const [n, c] of clouds.entries()) {
      const u0 = (x - c.x) * Math.cos(c.lean) + (y - c.y) * Math.sin(c.lean), v0 = -(x - c.x) * Math.sin(c.lean) + (y - c.y) * Math.cos(c.lean);
      const u = u0 + 1.1 * fbm(u0 * .5 + n * 40, v0 * .7 + 5, 5), v = v0 + .9 * fbm(u0 * .5 + 20 + n * 40, v0 * .7 + 9, 5);
      const shape = Math.exp(-((u / c.long) ** 2) - (Math.abs(v) / c.wide) ** 1.8), billow = clamp(.5 + 1.15 * fbm(u * .7 + 11 + n * 9, v * 1.05 + 3, 8, .55));
      const lane = Math.exp(-(((v - .15 - .3 * noise(u * .55, n * 7 + 2)) / (.24 + .1 * noise(u, n * 3 + 5))) ** 2)), torn = Math.max(0, ridged(u * .6 + n * 13, v * 1.1 + 4, 8, .57) - .38);
      const light = shape * (.16 + 1.5 * billow * billow) * Math.exp(-lane * 1.9 - torn * 3.4) * c.power;
      // Indigo with a breath of violet on one side, blue on the other. Neither ever becomes a bright band.
      const violet = clamp(.5 + .9 * noise(u * .32 + n * 5, v * .5 + 7)), a = light * .075;
      r += a * mix(.17, .43, violet); g += a * mix(.42, .32, violet); b += a * mix(1.08, 1.2, violet); body += light;
    }
    sky.px[o] = r; sky.px[o + 1] = g; sky.px[o + 2] = b; dust[j * W + i] = Math.min(1, body);
  }
  // Pinpoints only. On this map a glow is a topic and a spike is a lesson, so the sky has neither.
  const rnd = seeded(1609), q = Math.max(.75, W / 2560);
  for (let n = 0; n < 46000; n++) {
    const x = rnd() * W, y = rnd() * H, near = dust[(y | 0) * W + (x | 0)], size = rnd(), t = starTint(rnd());
    if (rnd() > .13 + near * .7) continue;
    const m = Math.min(.23, .0105 / Math.pow(size + .011, .8)), s = (.62 + m * .8) * q;
    dot(sky, x, y, s, m * t[0], m * t[1], m * t[2]);
  }
  return sky;
}

/** Soft cloud, light where the learner's own glow may gather and dark where it thins. */
export function paintVeil(W = 640, H = 640) {
  const veil = plate(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = i / 76, y = j / 76, wx = fbm(x * .8, y * .8, 4), wy = fbm(x * .8 + 9, y * .8 + 4, 4);
    const cloud = clamp(.5 + 1.25 * fbm(x * .9 + wx * 1.3, y * 1.2 + wy * 1.3, 7, .55)), torn = Math.max(0, ridged(x * .8 + wx, y * 1.1 + wy, 7, .56) - .36);
    const v = clamp(.1 + 1.5 * cloud * cloud) * Math.exp(-torn * 2.6), o = (j * W + i) * 3; veil.px[o] = veil.px[o + 1] = veil.px[o + 2] = v * 1.6;
  }
  return veil;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "../../src/learning/map/star-atlas");
  await Promise.all([develop(paintSky(Number(process.argv[4] ?? 2560)), process.argv[2] ?? join(dir, "night-sky.webp")), develop(paintVeil(), process.argv[3] ?? join(dir, "veil.webp"), .8)]);
}
