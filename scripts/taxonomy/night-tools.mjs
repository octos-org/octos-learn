// Shared tools for painting a night sky offline: noise, fine stars and a banding-free export.
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { chromium } from "playwright";

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const seeded = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const P = new Uint8Array(512);
{ const rnd = seeded(20261231), p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
/** Gradient noise, about -1 to 1. */
export function noise(x, y, z = 0) {
  const X0 = Math.floor(x), Y0 = Math.floor(y), Z0 = Math.floor(z); x -= X0; y -= Y0; z -= Z0;
  const X = X0 & 255, Y = Y0 & 255, Z = Z0 & 255;
  const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  const a = grad(P[AA], x, y, z), b = grad(P[BA], x - 1, y, z), c = grad(P[AB], x, y - 1, z), d = grad(P[BB], x - 1, y - 1, z);
  const e = grad(P[AA + 1], x, y, z - 1), f = grad(P[BA + 1], x - 1, y, z - 1), g = grad(P[AB + 1], x, y - 1, z - 1), h = grad(P[BB + 1], x - 1, y - 1, z - 1);
  const lo = a + u * (b - a) + v * (c + u * (d - c) - a - u * (b - a)), hi = e + u * (f - e) + v * (g + u * (h - g) - e - u * (f - e));
  return lo + w * (hi - lo);
}
/** Layered noise. Each octave is turned, so no direction or grid shows through. */
export function fbm(x, y, octaves = 6, gain = .5, z = 0) {
  let sum = 0, a = .5;
  for (let i = 0; i < octaves; i++) { sum += a * noise(x, y, z + i * 7.31); const t = x * 1.616 - y * 1.212 + 3.7; y = x * 1.212 + y * 1.616 + 1.9; x = t; a *= gain; }
  return sum;
}
/** Sharp creases, the shape of torn dust. 0 to about 1. */
export function ridged(x, y, octaves = 6, gain = .5, z = 0) {
  let sum = 0, a = .5, carry = 1;
  for (let i = 0; i < octaves; i++) { let n = 1 - Math.abs(noise(x, y, z + i * 5.17)) * 1.7; n = n > 0 ? n * n : 0; sum += n * a * carry; carry = clamp(n * 1.6); const t = x * 1.616 - y * 1.212 + 8.1; y = x * 1.212 + y * 1.616 + 2.3; x = t; a *= gain; }
  return sum;
}

/** A picture in linear light, so glows add up the way real light does. */
export function plate(W, H) { return { W, H, px: new Float32Array(W * H * 3) }; }
/** A star smaller than a pixel still lands between pixels. That keeps the finest grain round instead of square. */
export function dot(p, x, y, sigma, r, g, b) {
  const reach = Math.ceil(sigma * 3), x0 = Math.floor(x), y0 = Math.floor(y), s = -.5 / (sigma * sigma);
  for (let j = Math.max(0, y0 - reach); j <= Math.min(p.H - 1, y0 + reach); j++) for (let i = Math.max(0, x0 - reach); i <= Math.min(p.W - 1, x0 + reach); i++) {
    const a = Math.exp(((i + .5 - x) ** 2 + (j + .5 - y) ** 2) * s), o = (j * p.W + i) * 3;
    p.px[o] += r * a; p.px[o + 1] += g * a; p.px[o + 2] += b * a;
  }
}
/** Real star colours, mostly blue-white with a few pale ambers, all kept pale. */
export function starTint(t) { return t < .62 ? [.74, .85, 1] : t < .86 ? [.94, .95, 1] : t < .96 ? [1, .92, .8] : [1, .8, .66]; }

function png({ W, H, px }) {
  const rnd = seeded(4177), raw = Buffer.alloc(H * (W * 3 + 1));
  for (let j = 0, o = 0, q = 0; j < H; j++) { raw[q++] = 0; for (let i = 0; i < W; i++) {
    const grain = rnd() + rnd() - 1; // The same grain in all three channels breaks up bands without coloured speckle.
    for (let c = 0; c < 3; c++) { const v = 1 - Math.exp(-Math.max(0, px[o++])); raw[q++] = clamp((v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055) * 255 + .5 + grain * .9, 0, 255); } } }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(W); head.writeUInt32BE(H, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 4 })), chunk("IEND", Buffer.alloc(0))]);
}
/** Writes a .png as painted, or a .webp for the app. */
export async function develop(p, file, quality = .94) {
  const lossless = png(p);
  if (file.endsWith(".png")) return writeFileSync(file, lossless);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = await page.evaluate(async ({ data, quality }) => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      canvas.getContext("2d").drawImage(image, 0, 0); return canvas.toDataURL("image/webp", quality);
    }, { data: lossless.toString("base64"), quality });
    const bytes = Buffer.from(url.split(",")[1], "base64"); writeFileSync(file, bytes);
    console.log(`${file.split("/").pop()}: ${p.W}×${p.H}, ${Math.round(bytes.length / 1024)} KB`);
  } finally { await browser.close(); }
}
