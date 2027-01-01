// Places the catalog's stars on a round, face-on celestial chart and divides its stage rings between the domains.
// The sky behind it is painted by paint-galaxy.mjs.
// Input: star-atlas/atlas.json (topics, stages, domains, prerequisites; never changed here).
// Output: star-atlas/galaxy.json (one position per star) and star-atlas/chart.json (each domain's share of each stage ring).
// Both belong to Learn only, so the taxonomy files shared with Coach keep their fingerprints.
// usage: node scripts/taxonomy/build-galaxy.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dir = join(root, "src/learning/map/star-atlas");
// Optional independent catalog. Only its output is written, never the course or history map.
const independent = process.argv[2] === "--catalog";
const atlas = JSON.parse(readFileSync(independent ? process.argv[3] : join(dir, "atlas.json"), "utf8"));
const moved = JSON.parse(readFileSync(join(root, "data/cn-k12-taxonomy/primary-grade-changes.json"), "utf8"));
const TAU = Math.PI * 2;
/** The printed ring of each school stage, and the band of stars inside it. The gap outside a ring holds its marks. */
const RINGS = !independent ? [210, 286, 358] : atlas.id === "cn" ? [304, 477, 592] : [238, 422, 495];
const BANDS = independent
  ? RINGS.map((r, i) => [i ? RINGS[i-1] + 30 : 51, r - 10])
  : [[51, 201], [239, 277], [314, 349]];
// Clockwise from the upper left. The two largest domains face each other.
const ORDER = independent ? [0, 2, 1, 3] : [0, 1, 2, 5, 4, 3];
const START = -1.92;
/** Clear space between two neighbouring domains. */
const LANE = 11;
/** Room for a domain's name beside the primary ring, in map units: one character, line height, and distance from the ring. */
const NAME = { glyph: 13.4, pad: 10, tall: 30, off: 16 };
const NAME_GLYPHS = independent ? [5, 5, 5, 5] : [4, 5, 4, 7, 5, 4];

let seed = 20261231;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);

const stars = atlas.topics.map(([id, domain, ring], i) => ({
  i, id, domain, ring, grade: independent ? atlas.nodes[i].order : moved[id] ?? Number(/:g(\d+):/.exec(id)[1]), links: [] }));
for (const [a, b] of atlas.edges) { stars[a].links.push(b); stars[b].links.push(a); }

// Each domain's share of the circle, per stage. A small floor keeps a sparse domain visible.
const portions = BANDS.map((_, ring) => {
  const weight = ORDER.map(d => stars.filter(s => s.ring === ring && s.domain === d).length + (ring ? 1.5 : 0.8)), total = weight.reduce((a, b) => a + b);
  return weight.map(w => w / total);
});
/** How far each later stage gives up its own proportions, so that a domain keeps one direction from the centre outwards. */
const KEEP = independent ? [0, .08, .09] : [0, .2, .5];
const shares = BANDS.map((_, ring) => {
  const weight = portions[ring].map((w, k) => mix(w, portions[0][k], KEEP[ring])), total = 1;
  let from = 0;
  return weight.map(w => { const span = [START + TAU * from, START + TAU * (from + w / total)]; from += w / total; return span; });
});
// The outer stages turn as a whole until every domain lies as nearly as possible behind its primary share.
for (const ring of [1, 2]) {
  const shift = ORDER.reduce((sum, d, k) => { const n = stars.filter(s => s.domain === d && s.ring === ring).length; return sum + n * ((shares[0][k][0] + shares[0][k][1]) - (shares[ring][k][0] + shares[ring][k][1])) / 2; }, 0) / stars.filter(s => s.ring === ring).length;
  shares[ring] = shares[ring].map(span => span.map(a => a + shift));
}
const centre = BANDS.map(([a, b]) => (a + b) / 2);
/** A domain's edges at a radius, blending from one stage's shares to the next in the gap between them. */
function sector(domain, r, lane = LANE) {
  const k = ORDER.indexOf(domain), ring = r > RINGS[1] ? 1 : 0, t = clamp((r - RINGS[ring] - 6) / (BANDS[ring + 1][0] - RINGS[ring] - 6), 0, 1);
  return [0, 1].map(side => mix(shares[ring][k][side], shares[ring + 1][k][side], smooth(t)) + (side ? -1 : 1) * lane / Math.max(r, 60) / 2);
}

// Where each domain's name stands beside each ring: near the middle of its share, but off the top and bottom, where a wide screen has no room to spare.
const arms = atlas.domains.map((_, d) => RINGS.map((r, ring) => {
  const [a, b] = sector(d, r); let best = (a + b) / 2, cost = Infinity;
  for (let t = .1; t <= .9; t += .02) { const angle = mix(a, b, t), c = Math.abs(t - .5) * .8 + Math.max(0, Math.abs(Math.sin(angle)) - (ring ? .8 : .72)) * 7; if (c < cost) { cost = c; best = angle; } }
  return best;
}));
const slots = atlas.domains.map((_, d) => {
  const a = arms[d][0], nx = Math.cos(a), ny = Math.sin(a), half = (NAME_GLYPHS[d] * NAME.glyph + NAME.pad) / 2, tall = NAME.tall / 2, out = RINGS[0] + NAME.off + Math.abs(nx) * half + Math.abs(ny) * tall;
  return { x: nx * out, y: ny * out, half: half + 7, tall: tall + 5 };
});
// Each stage is named at the top, just above its ring.
const titles = RINGS.map((r, ring) => ({ x: 0, y: -(r + NAME.off + 9), half: 88, tall: 16, ring }));
slots.push(...titles);
const inSlot = s => slots.find(n => Math.abs(s.x - n.x) < n.half && Math.abs(s.y - n.y) < n.tall);

// Start on a sunflower-like spread, younger grades nearest the centre.
for (const [ring, [inner, outer]] of BANDS.entries()) for (const d of ORDER) {
  const group = stars.filter(s => s.ring === ring && s.domain === d).sort((a, b) => a.grade - b.grade || a.i - b.i);
  group.forEach((s, n) => {
    const t = (n + 0.5) / group.length;
    s.r = s.home = Math.sqrt(mix(inner ** 2, outer ** 2, t));
    s.u = (n * 0.618034 + 0.37) % 1;
    // Some stars keep a little more room than others, as in a real sky. Even spacing would look like a grid.
    s.room = 0.8 + 0.4 * random();
  });
}
const place = s => { const [a, b] = sector(s.domain, s.r), angle = mix(a, b, s.u); s.x = Math.cos(angle) * s.r; s.y = Math.sin(angle) * s.r; };
stars.forEach(place);

// Settle: stars push apart, lean toward their prerequisites, and stay in their domain, stage and grade order.
const STEPS = independent ? 650 : 3200;
for (let step = 0; step < STEPS; step++) {
  // Loose and lively at first, then only spacing for the last quarter.
  const heat = Math.max(0, 1 - step / (STEPS * 0.75));
  for (const s of stars) {
    let fx = 0, fy = 0;
    const base = independent ? 34 : [33.5, 34, 40][s.ring];
    for (const o of stars) {
      if (o === s) continue;
      const dx = s.x - o.x, dy = s.y - o.y;
      if (independent && (Math.abs(dx) > 42 || Math.abs(dy) > 42)) continue;
      const d = Math.hypot(dx, dy) || 0.01, want = base * (s.room + o.room) / 2;
      if (d < want) { const f = Math.pow((want - d) / want, heat ? 1 : 2) * want / d * (heat ? 0.22 : 0.5); fx += dx * f; fy += dy * f; }
    }
    for (const n of s.links) {
      const o = stars[n];
      if (o.domain !== s.domain || o.ring !== s.ring) continue;
      const dx = o.x - s.x, dy = o.y - s.y, d = Math.hypot(dx, dy);
      if (d > 42) { fx += dx / d * 0.5 * heat; fy += dy / d * 0.5 * heat; }
    }
    // Stars of the later stages leave the names room.
    const name = s.ring && inSlot(s);
    if (name) { const px = name.half - Math.abs(s.x - name.x), py = name.tall - Math.abs(s.y - name.y); if (py < px) fy += Math.sign(s.y - name.y || 1) * py; else fx += Math.sign(s.x - name.x || 1) * px; }
    const x = s.x + fx + (random() - 0.5) * heat, y = s.y + fy + (random() - 0.5) * heat;
    const [inner, outer] = BANDS[s.ring];
    s.r = clamp(Math.hypot(x, y), inner, outer);
    s.r += (s.home - s.r) * 0.02 * heat;
    const [a, b] = sector(s.domain, s.r);
    let angle = Math.atan2(y, x);
    while (angle < (a + b) / 2 - Math.PI) angle += TAU;
    while (angle > (a + b) / 2 + Math.PI) angle -= TAU;
    s.u = clamp((angle - a) / (b - a), 0, 1);
    place(s);
  }
}

let nearest = Infinity;
for (const s of stars) for (const o of stars) if (s.i < o.i) nearest = Math.min(nearest, Math.hypot(s.x - o.x, s.y - o.y));
const own = stars.map(s => Math.min(...stars.map(o => o === s ? Infinity : Math.hypot(s.x - o.x, s.y - o.y)))).sort((a, b) => a - b);
if (nearest < 22) throw new Error(`Stars are only ${nearest.toFixed(1)} apart`);
const round = (v, n = 1000) => Math.round(v * n) / n;
const rows = `[\n${stars.map(s => JSON.stringify([round(s.x, 10), round(s.y, 10)])).join(",\n")}\n]`;
if (!independent) writeFileSync(join(dir, "galaxy.json"), JSON.stringify({ catalog_sha256: atlas.catalog_sha256, rings: RINGS, arms: arms.map(a => a.map(v => round(v))) }).slice(0, -1) + `,"positions":${rows}}\n`);
console.log(`Placed ${stars.length} stars; the closest two are ${nearest.toFixed(1)} apart, half have ${own[own.length >> 1].toFixed(1)} or more; ${stars.filter(s => s.ring && inSlot(s)).length} stand where a name goes`);

// The printed ring gives every domain the span its stars take where they meet it.
const sectors = RINGS.map(r => atlas.domains.map((_, d) => sector(d, r).map(a => round(a))));
if (independent) {
  const positions = JSON.parse(rows);
  atlas.topics = atlas.topics.map((topic, i) => [...topic, ...positions[i]]);
  const disc = { sectors, arms: arms.map(a => a.map(v => round(v))) };
  writeFileSync(join(dir, atlas.id + "-math.json"), JSON.stringify({ ...atlas, rings: RINGS, disc }) + "\n");
} else writeFileSync(join(dir, "chart.json"), `${JSON.stringify({ sectors })}\n`);
