import chart from "./chart.json";
import { onDisc, type Atlas } from "./atlas-model";
import type { PaintState } from "./paint-atlas";

// The printed instrument: graduated stage rings and a compass rose, drawn face on around the same centre as the stars.
// Every main graduation stands for one topic of that stage and domain, so the gold on the ring is a count and not only an ornament.
const TAU = Math.PI * 2;
/** Height of each mark above its ring, in map units. */
const MARK = { fine: 3, topic: 6.6, gold: 9.6, band: 12.5 };
/** Space the instrument needs outside a ring, so names can stand clear of it. */
export const RING_BAND = MARK.band + 6;
/** How far the instrument itself reaches past a ring, up to the tips of its lozenges. */
export const RING_EDGE = MARK.band + 8;
type Ring = { rules: Path2D; outer: Path2D; fine: Path2D; bounds: Path2D; gems: Path2D };
type Plate = { rings: Ring[]; rose: { circles: Path2D; dots: Path2D; dark: Path2D; light: Path2D; hub: Path2D } };
type Gilding = { plain: Path2D; seen: Path2D; seal: Path2D; gold: Path2D; arcs: Path2D }[];

const segment = (path: Path2D, angle: number, from: number, to: number) => { path.moveTo(...onDisc(from, angle)); path.lineTo(...onDisc(to, angle)); };
function arc(path: Path2D, r: number, from = 0, to = TAU) {
  path.moveTo(...onDisc(r, from));
  path.arc(0, 0, r, from, to);
}

const plates = new WeakMap<Atlas, Plate>();
function engrave(atlas: Atlas): Plate {
  const known = plates.get(atlas);
  if (known) return known;
  const rings = atlas.rings.map((r, stage) => {
    const ring: Ring = { rules: new Path2D(), outer: new Path2D(), fine: new Path2D(), bounds: new Path2D(), gems: new Path2D() };
    arc(ring.rules, r); arc(ring.outer, r + MARK.band);
    (atlas.disc?.sectors ?? chart.sectors)[stage].forEach(([start, end], domain) => {
      // Fine marks divide the step between two topics evenly, so the whole ring reads as one scale.
      const step = (end - start) / atlas.stars.filter(star => star.ring === stage && star.domain === domain).length, parts = Math.max(1, Math.round(step * r / 4.6));
      for (let a = start + step / 2 / parts; a < end; a += step / parts) segment(ring.fine, a, r, r + MARK.fine);
      // A small lozenge marks where one domain ends and the next begins.
      segment(ring.bounds, start, r - 5, r + MARK.band);
      const [x, y] = onDisc(r + MARK.band + 4.5, start);
      ring.gems.moveTo(x, y - 3.6); ring.gems.lineTo(x + 2.5, y); ring.gems.lineTo(x, y + 3.6); ring.gems.lineTo(x - 2.5, y); ring.gems.closePath();
    });
    return ring;
  });
  const rose = { circles: new Path2D(), dots: new Path2D(), dark: new Path2D(), light: new Path2D(), hub: new Path2D() };
  arc(rose.circles, 29); arc(rose.circles, 30.8); arc(rose.dots, 35.5);
  for (const long of [false, true]) for (let n = 0; n < 4; n++) {
    const a = n * TAU / 4 + (long ? 0 : TAU / 8), tip = long ? 42 : 25, waist = long ? 7 : 6;
    for (const [side, face] of [[1, rose.dark], [-1, rose.light]] as const) {
      face.moveTo(0, 0); face.lineTo(...onDisc(waist, a + side * TAU / 8)); face.lineTo(...onDisc(tip, a)); face.closePath();
    }
  }
  arc(rose.hub, 4.2);
  const plate = { rings, rose };
  plates.set(atlas, plate);
  return plate;
}

const gildings = new WeakMap<object, { atlas: Atlas; gilding: Gilding }>();
/** Which graduations the learner has turned to gold. Made when progress changes, never per frame. */
function gild(atlas: Atlas, lit: PaintState["lit"]): Gilding {
  const known = gildings.get(lit);
  if (known?.atlas === atlas) return known.gilding;
  const gilding = atlas.rings.map((r, stage) => {
    const marks = { plain: new Path2D(), seen: new Path2D(), seal: new Path2D(), gold: new Path2D(), arcs: new Path2D() };
    (atlas.disc?.sectors ?? chart.sectors)[stage].forEach(([start, end], domain) => {
      const count = { all: 0, gold: 0, seal: 0, seen: 0 };
      atlas.stars.forEach((star, i) => {
        if (star.ring !== stage || star.domain !== domain) return;
        const state = lit.get(i)?.state; count.all++;
        if (state === "did-it") count.gold++; else if (state === "practising") count.seal++; else if (state) count.seen++;
      });
      const step = (end - start) / Math.max(1, count.all);
      for (let n = 0; n < count.all; n++) {
        const a = start + (n + .5) * step, kind = n < count.gold ? "gold" : n < count.gold + count.seal ? "seal" : n < count.gold + count.seal + count.seen ? "seen" : "plain";
        segment(marks[kind], a, r, r + (kind === "gold" ? MARK.gold : MARK.topic));
      }
      if (count.gold) arc(marks.arcs, r, start, start + count.gold * step);
    });
    return marks;
  });
  gildings.set(lit, { atlas, gilding });
  return gilding;
}

/** The span of a domain on a stage ring. */
export const sectorOf = (stage: number, domain: number, atlas?: Atlas) => (atlas?.disc?.sectors ?? chart.sectors)[stage][domain];
/** Where the lozenges between domains stand, so that no name is printed over one. */
export const gemsAt = (atlas: Atlas, stage: number): [number, number][] => (atlas.disc?.sectors ?? chart.sectors)[stage].map(([start]) => onDisc(atlas.rings[stage] + MARK.band + 4.5, start));

/** Draws the instrument between the sky and the stars. */
export function paintChart(ctx: CanvasRenderingContext2D, atlas: Atlas, s: PaintState, opening: number) {
  if (!atlas.disc || typeof Path2D === "undefined") return;
  const k = s.view.k, { rings, rose } = engrave(atlas), gilding = gild(atlas, s.lit);
  // A chosen star or a search for lessons puts the instrument down for a moment.
  const calm = (s.findCourses ? .55 : 1) * (s.selected !== null ? .6 : 1);
  ctx.save(); ctx.translate(s.width / 2 + s.view.x * k, s.height / 2 + s.view.y * k); ctx.scale(k, k);
  let shrink = 1;
  const line = (path: Path2D, color: string, width: number, alpha: number) => { ctx.globalAlpha = Math.min(1, alpha * calm); ctx.strokeStyle = color; ctx.lineWidth = width / k / shrink; ctx.stroke(path); };
  const fill = (path: Path2D, color: string, alpha: number) => { ctx.globalAlpha = Math.min(1, alpha * calm); ctx.fillStyle = color; ctx.fill(path); };
  const leafWidth = Math.max(1, Math.min(1.6, .55 + .6 * k));
  rings.forEach((ring, stage) => {
    // Primary school is the main ring. The stages beyond it are engraved more lightly until the learner gets there.
    const weight = stage === 0 ? 1 : s.scope === "primary" ? .42 : .7, { plain, seen, seal, gold, arcs } = gilding[stage];
    line(ring.rules, "#e8cc96", .9, .46 * weight); line(ring.outer, "#e8cc96", .7, .2 * weight);
    if (k > .55) line(ring.fine, "#e8cc96", .7, .3 * weight * Math.min(1, (k - .55) * 2.5));
    line(plain, "#ead2a0", .8, .5 * weight); line(ring.bounds, "#e8cc96", .8, .5 * weight); fill(ring.gems, "#f0d69e", .72 * weight);
    line(seen, "#cfdcff", 1.1, .85 * opening); line(seal, "#ffa668", 1.3, .95 * opening);
    line(gold, "#ffd98c", leafWidth, opening); line(arcs, "#ffdf9c", leafWidth * 1.1, .85 * opening);
  });
  // The rose starts as an outline and is filled with gold leaf as the whole chart is.
  // Close up it stops growing: it is a landmark, and the topics around it are the subject.
  const size = Math.min(1, 80 / (42 * k)); ctx.scale(size, size); shrink = size;
  let done = 0; for (const topic of s.lit.values()) if (topic.state === "did-it") done++;
  const leaf = Math.sqrt(done / atlas.stars.length) * opening;
  line(rose.circles, "#e8cc96", .7, .4); ctx.setLineDash([.8 / k / size, 3.4 / k / size]); line(rose.dots, "#e8cc96", 1, .5); ctx.setLineDash([]);
  fill(rose.dark, "#0b1230", .8); fill(rose.light, "#ecd09a", .42 + .5 * leaf); if (leaf) fill(rose.dark, "#b98f4e", leaf * .72);
  line(rose.dark, "#f0d8a6", .75, .62 + .3 * leaf); line(rose.light, "#f0d8a6", .75, .62 + .3 * leaf); fill(rose.hub, "#0b1230", 1); line(rose.hub, "#f0d8a6", .8, .8);
  ctx.restore(); ctx.globalAlpha = 1;
}
