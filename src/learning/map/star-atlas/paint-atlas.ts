import { localizedCatalog } from "@/i18n";
import type { LearningMapTaught, LearningMapTopic } from "../../history/history-api";
import { releaseCanvas } from "../../release-canvas";
import { domainLabel, topicLabel } from "../taxonomy-labels";
import { fitCircle, frameLevel, onDisc, STAR_LEVEL, studyPath, type Atlas, type View } from "./atlas-model";
import type { StarCourse } from "./course-marks";
import { gemsAt, paintChart, RING_BAND, RING_EDGE, sectorOf } from "./celestial-chart";
import { atmosphere } from "./cone-atmosphere";
import { guides, lineageLabels, type LabelHit, type Projected, type Trace } from "./cone-labels";
import { COLORS, projector, type Camera, type Cone, type Frame } from "./cone-layout";
import { light, paintSky } from "./galaxy-light";

export const RING_NAMES = localizedCatalog([{ name: "启明部", note: "小学" }, { name: "星辉部", note: "初中" }, { name: "星穹部", note: "高中" }]);
// One quiet colour per domain, close in lightness so that no domain shouts. On a star, gold is missing on purpose: it only ever means something the learner lit.
const ARMS = ["158,190,248", "190,170,246", "142,212,236", "154,220,196", "228,172,220", "240,182,170"];
const armColor = (domain: number) => ARMS[domain % ARMS.length];
const FONT_BODY = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
const FONT_DISPLAY = '"ZCOOL XiaoWei", "Songti SC", "STSong", serif';
const TAU = Math.PI * 2;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export interface PaintState {
  view: View; width: number; height: number; time: number; reduceMotion: boolean;
  lit: Map<number, LearningMapTopic>; near: Set<number>; unveil: boolean;
  /** Stars the learner taught a saved lesson on; they wear an outer ring. */
  taught?: Map<number, LearningMapTaught>;
  courseMarks?: ReadonlyMap<number, StarCourse>;
  findCourses?: boolean;
  selected: number | null; hover: number | null;
  /** The star under the remote control or keyboard, which needs a plainer mark than a pointer does. */
  cursor?: boolean;
  /** Stages past this one step back while the learner looks at primary school. */
  scope?: "primary" | "all";
  /** Pixels at the bottom covered by the controls. */
  inset?: number;
  /** How far the page's title reaches from the left edge, and its tally from the right. Both change with the language. */
  heading?: [number, number];
  /** When the stars started igniting; null once the opening has finished. */
  igniteFrom: number | null;
}

export const toScreen = (s: Pick<PaintState, "view" | "width" | "height">, x: number, y: number): [number, number] => [(x + s.view.x) * s.view.k + s.width / 2, (y + s.view.y) * s.view.k + s.height / 2];
export const toWorld = (s: Pick<PaintState, "view" | "width" | "height">, sx: number, sy: number): [number, number] => [(sx - s.width / 2) / s.view.k - s.view.x, (sy - s.height / 2) / s.view.k - s.view.y];

/** The circle a stage fills on the chart, with the marks printed outside its ring and a little air. */
export const stageReach = (atlas: Atlas, stage: number) => atlas.rings[stage] + RING_EDGE + 1;
/** Pixels kept above a framed ring for the name of its stage. */
export const STAGE_TITLE = 24;

/** Marks grow more slowly than the map, so the whole galaxy stays a field of stars and a close look shows their detail. */
export const starScale = (k: number) => clamp(Math.pow(k, 0.8), 0.5, 2);

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number) {
  const sprite = light(rgb);
  if (!sprite || alpha <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

/** Slender rays, the way a bright star looks through a lens. */
function rays(ctx: CanvasRenderingContext2D, x: number, y: number, long: number, short: number, rotation: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rotation); ctx.beginPath();
  const waist = long * 0.115;
  for (let n = 0; n < 8; n++) {
    const r = n % 2 ? short : long, a = n * TAU / 8;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.lineTo(Math.cos(a + TAU / 16) * waist, Math.sin(a + TAU / 16) * waist);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

// A lesson is a slender, vertical diffraction spike through the core. Keep it
// inside practice seals, earned frames and teaching rings, even on a small TV.
type StarState = Pick<PaintState, "view" | "lit" | "taught" | "courseMarks" | "findCourses">;
export function courseRay(s: StarState, i: number) {
  if (!s.courseMarks?.has(i)) return 0;
  const q = starScale(s.view.k), topic = s.lit.get(i);
  const length = Math.max(.67, q) * (s.findCourses ? 10.5 : 7.7 + .65 * Math.sin(i * 1.92));
  if (topic?.state === "practising") return Math.min(length, 5.7 * q);
  if (s.taught?.has(i) || topic?.state === "did-it" && s.view.k >= FRAME_ZOOM && frameLevel(topic)) return Math.min(length, 9 * q);
  return length;
}

function flare(ctx: CanvasRenderingContext2D, x: number, y: number, length: number) {
  const w = length * .76, d = length * .055, alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * .8;
  ctx.beginPath(); ctx.moveTo(x, y - length);
  ctx.bezierCurveTo(x + d, y - d, x + d, y - d, x + w, y);
  ctx.bezierCurveTo(x + d, y + d, x + d, y + d, x, y + length);
  ctx.bezierCurveTo(x - d, y + d, x - d, y + d, x - w, y);
  ctx.bezierCurveTo(x - d, y - d, x - d, y - d, x, y - length);
  ctx.fill();
  ctx.globalAlpha = alpha;
}

/** How far a star's own light and earned marks reach, so nothing else is drawn on top of them. */
export function starReach(s: StarState, i: number, weight = 0) {
  const q = starScale(s.view.k), topic = s.lit.get(i);
  let r = (2.2 + weight) * q;
  if (topic?.state === "explored") r = 3.4 * q;
  if (topic?.state === "practising") r = 7.6 * q;
  if (topic?.state === "did-it") r = [7.5, 11.5, 13.5, 16][s.view.k < FRAME_ZOOM ? 0 : frameLevel(topic)] * q;
  if (s.taught?.has(i)) r = Math.max(r, (topic?.state === "did-it" ? 17 : 10) * q);
  return Math.max(r, courseRay(s, i));
}

/** Closer than this, earned frames are drawn in full. Farther out they show as longer, more numerous rays. */
export const FRAME_ZOOM = 1.12;
function frame(ctx: CanvasRenderingContext2D, x: number, y: number, q: number, level: number, spin: number, alpha: number) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
  ctx.strokeStyle = "rgba(255,222,160,.78)"; ctx.lineWidth = Math.max(.8, .7 * q);
  ctx.beginPath(); ctx.arc(0, 0, 10 * q, 0, TAU); ctx.stroke();
  if (level >= 2) {
    // Six lamps travel on a second, finer orbit.
    ctx.rotate(spin); ctx.lineWidth = Math.max(.6, .55 * q); ctx.strokeStyle = "rgba(255,222,160,.42)";
    ctx.beginPath(); ctx.arc(0, 0, 12.8 * q, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#ffe2a6";
    for (let n = 0; n < 6; n++) { const a = n * TAU / 6; ctx.beginPath(); ctx.arc(Math.cos(a) * 12.8 * q, Math.sin(a) * 12.8 * q, .95 * q, 0, TAU); ctx.fill(); }
  }
  if (level >= 3) {
    // The full frame opens into twelve petals of light.
    ctx.rotate(-spin * 2); ctx.fillStyle = "rgba(255,206,120,.82)";
    for (let n = 0; n < 12; n++) {
      ctx.rotate(TAU / 12); ctx.beginPath(); ctx.moveTo(0, -14 * q); ctx.quadraticCurveTo(1.15 * q, -15.6 * q, 0, -17.6 * q); ctx.quadraticCurveTo(-1.15 * q, -15.6 * q, 0, -14 * q); ctx.fill();
    }
  }
  ctx.restore();
}

/** The ring of a star the learner taught: pearl, outside every other mark, with three small lamps turning slowly around it. */
function taughtRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, q: number, alpha: number, spin: number) {
  ctx.save(); ctx.translate(x, y); ctx.globalAlpha = alpha;
  ctx.strokeStyle = "rgba(246,240,255,.85)"; ctx.lineWidth = Math.max(.9, .9 * q);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  ctx.rotate(spin); ctx.fillStyle = "#fff";
  for (let n = 0; n < 3; n++) { const a = n * TAU / 3 - .5; ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1.6 * q, 0, TAU); ctx.fill(); }
  ctx.restore();
}

/** The order explored stars ignite in during the opening: dimmest first. */
export const igniteOrder = (s: Pick<PaintState, "lit">) => [...s.lit.keys()].sort((a, b) => STAR_LEVEL[s.lit.get(a)!.state] - STAR_LEVEL[s.lit.get(b)!.state] || a - b);
const IGNITE_STEP = (count: number) => Math.min(260, 2600 / Math.max(1, count));
export const igniteDuration = (count: number) => 900 + count * IGNITE_STEP(count);

/** Topics that open the way to more of the map are larger stars, so an unlit sky already has bright and faint ones. */
const magnitude = (atlas: Atlas, i: number) => Math.min(1.5, Math.sqrt(atlas.leadsTo[i].length) * .52);

function star(ctx: CanvasRenderingContext2D, atlas: Atlas, s: PaintState, i: number, alpha: number) {
  const [x, y] = toScreen(s, atlas.stars[i].x, atlas.stars[i].y);
  if (x < -60 || y < -60 || x > s.width + 60 || y > s.height + 60) return;
  const topic = s.lit.get(i), q = starScale(s.view.k), taught = s.taught?.has(i);
  const ray = courseRay(s, i);
  const twinkle = s.reduceMotion ? 1 : 0.88 + 0.12 * Math.sin(s.time / 900 + i * 2.4);
  if (taught) taughtRing(ctx, x, y, starReach(s, i), q, alpha, s.reduceMotion ? 0 : s.time / 5000 + i);
  if (!topic) {
    const seen = taught ? 1 : s.unveil ? ray ? 1 : .83 : s.near.has(i) ? .55 : 0;
    if (!seen) return;
    const weight = magnitude(atlas, i), color = taught ? "246,240,255" : armColor(atlas.stars[i].domain);
    glow(ctx, x, y, ((ray ? 15 : 10) + weight * 5) * q, color, (ray ? .94 : .68 + weight * .17) * seen * alpha * twinkle);
    ctx.globalAlpha = seen * alpha;
    ctx.fillStyle = "#f6f8ff";
    if (ray) flare(ctx, x, y, ray);
    ctx.beginPath(); ctx.arc(x, y, (1.45 + weight * .6) * q, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  if (topic.state === "explored") {
    glow(ctx, x, y, 15 * q, "190,212,255", .95 * twinkle * alpha);
    ctx.globalAlpha = alpha; ctx.fillStyle = "#fff";
    if (ray) flare(ctx, x, y, ray);
    ctx.beginPath(); ctx.arc(x, y, 2.5 * q, 0, TAU); ctx.fill();
  } else if (topic.state === "practising") {
    glow(ctx, x, y, 19 * q, "255,150,88", .85 * twinkle * alpha);
    ctx.globalAlpha = alpha; ctx.fillStyle = "#ffdcb8";
    if (ray) flare(ctx, x, y, ray);
    ctx.beginPath(); ctx.arc(x, y, 2.8 * q, 0, TAU); ctx.fill();
    // The seal around a star being practised: an arc broken where practice cracked it.
    ctx.save(); ctx.translate(x, y); ctx.rotate(s.reduceMotion ? 0.4 : s.time / 4000 + i);
    ctx.strokeStyle = "rgba(255,166,104,.95)"; ctx.lineWidth = Math.max(1, 1.05 * q);
    for (let n = 0; n < 3; n++) { ctx.beginPath(); ctx.arc(0, 0, 6.6 * q, n * TAU / 3, n * TAU / 3 + 1.35); ctx.stroke(); }
    ctx.restore();
  } else {
    const level = frameLevel(topic), close = s.view.k >= FRAME_ZOOM, long = (close ? 9.2 : 7.8 + level * 1.3) * q;
    glow(ctx, x, y, (close ? 27 : 19 + level * 2) * q, "255,196,104", .8 * twinkle * alpha);
    ctx.globalAlpha = alpha; ctx.fillStyle = "#fff0cc";
    // Gold light radiates diagonally. The lesson axis always stays upright.
    rays(ctx, x, y, long * .96 * twinkle, long * (level >= 2 || close ? .5 : .26), TAU / 8);
    if (ray) flare(ctx, x, y, ray);
    ctx.fillStyle = "#fffdf6"; ctx.beginPath(); ctx.arc(x, y, 2.5 * q, 0, TAU); ctx.fill();
    if (close && level) frame(ctx, x, y, q, level, s.reduceMotion ? 0 : s.time / 6000, alpha);
  }
  ctx.globalAlpha = 1;
}

/** A line between two stars that stops short of both, as constellations are drawn. */
function thread(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, gapA: number, gapB: number, bend = 0) {
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  if (d <= gapA + gapB + 3) return;
  const ax = x1 + dx / d * gapA, ay = y1 + dy / d * gapA, bx = x2 - dx / d * gapB, by = y2 - dy / d * gapB;
  ctx.beginPath(); ctx.moveTo(ax, ay);
  if (bend) ctx.quadraticCurveTo((ax + bx) / 2 - dy * bend, (ay + by) / 2 + dx * bend, bx, by); else ctx.lineTo(bx, by);
  ctx.stroke();
}

type Box = [number, number, number, number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Where the page's own title, tally and zoom buttons lie over the sky. */
function titleCorners(s: PaintState): Box[] {
  const { width: w, height: h } = s, compact = w < 1000 || h < 480, floor = h - (s.inset ?? 0);
  const [title, tally] = s.heading ?? [0, 0];
  return [[0, 0, Math.max(title, compact ? 150 : 270), compact ? 78 : 112], [w - Math.max(tally, w < 600 ? 180 : 210), 0, w, compact ? 70 : 100], w < 600 ? [w - (s.lit.size ? 152 : 106), floor - 62, w, floor] : [w - 74, floor - (s.lit.size ? 170 : 120), w, floor]];
}

// Names of the arms and the school stages sit in the dark lanes between stars. They never cover a star, a title or a topic name.
/** A name set into its ring costs more than any place outside it. */
const SET = 1000;
function chartNames(ctx: CanvasRenderingContext2D, atlas: Atlas, s: PaintState, cx: number, cy: number, occupied: Box[]) {
  if (!atlas.disc || s.selected !== null) return;
  const { width: w, height: h } = s, k = s.view.k, floor = h - (s.inset ?? 0), compact = w < 1000 || h < 480;
  const { arms } = atlas.disc;
  const fits = atlas.rings.map(r => cx - r * k > -w * .03 && cx + r * k < w * 1.03 && cy - r * k > -24 && cy + r * k < floor + 34);
  const outer = fits.lastIndexOf(true);
  occupied.push(...titleCorners(s));
  const points = atlas.rings.map((): Box[] => []);
  atlas.stars.forEach((p, i) => {
    if (!s.unveil && !s.lit.has(i) && !s.taught?.has(i) && !s.near.has(i)) return;
    const [x, y] = toScreen(s, p.x, p.y), r = Math.max(4, starReach(s, i) * .7);
    points[p.ring].push([x - r, y - r, x + r, y + r]);
  });
  const gems = atlas.rings.flatMap((_, ring) => gemsAt(atlas, ring).map((at): Box => { const [x, y] = toScreen(s, ...at); return [x - 4, y - 5, x + 4, y + 5]; }));
  /** `over`: what a name may cover when there is no clear place: dimmed stars of a later stage first, then a ring's lozenge. */
  const free = (x: number, y: number, half: number, tall: number, over = 0) => {
    const box: Box = [x - half, y - tall, x + half, y + tall];
    if (box[0] < 8 || box[2] > w - 8 || box[1] < 6 || box[3] > floor - 4 || occupied.some(o => overlaps(o, box)) || points.some((stars, ring) => !(over && s.scope === "primary" && ring) && stars.some(o => overlaps(o, box))) || over < 2 && gems.some(o => overlaps(o, box))) return false;
    occupied.push(box); return true;
  };
  /** The centre of a name that stands just outside a printed ring, whatever the direction. */
  const beside = (r: number, angle: number, half: number, tall: number, gap: number): [number, number] => {
    const nx = Math.cos(angle), ny = Math.sin(angle), out = (r + RING_BAND) * k + Math.abs(nx) * half + Math.abs(ny) * tall + gap;
    const x = clamp(cx + nx * out, half + 9, w - half - 9), y = cy + ny * out;
    // A name held back by the edge of a narrow screen slides along the ring instead of crossing it.
    const across = Math.max(0, Math.abs(x - cx) - half), clear = (r + RING_BAND) * k;
    return [x, across < clear && x !== cx + nx * out ? cy + Math.sign(ny || 1) * Math.max(Math.abs(y - cy), Math.sqrt(clear ** 2 - across ** 2) + tall) : y];
  };
  ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  atlas.rings.forEach((r, ring) => {
    if (!fits[ring] && ring !== 0) return;
    ctx.font = `${compact ? 13 : 14}px ${FONT_DISPLAY}`;
    const text = `${RING_NAMES[ring].name} · ${RING_NAMES[ring].note}`;
    const half = ctx.measureText(text).width / 2 + 8, angles = [-1.57, 1.57, -1.4, -1.74, 1.4, 1.74, -1.2, -1.94, 1.2, 1.94, 2.36, .79, -.79, -2.36, 2.7, .44];
    // Above the ring as on a printed chart, or set into its line where the next stage leaves no room.
    const outside = angles.map(a => beside(r, a, half, 9, 0)), spots = [...outside, ...outside, ...angles.map(a => toScreen(s, ...onDisc(r + RING_BAND / 3, a)))];
    // Between two rings a name must be nearer to its own, or it would seem to name the other.
    const own = ([x, y]: [number, number]) => { const at = Math.hypot(x - cx, y - cy) / k; return atlas.rings.every(other => Math.abs(at - r) <= Math.abs(at - other)); };
    const at = spots.find(([x, y], n) => own([x, y]) && free(x, y, half, 9, Math.floor(n / angles.length)));
    if (!at) return;
    ctx.lineWidth = 7; ctx.strokeStyle = "rgba(11,18,48,.88)"; ctx.strokeText(text, ...at);
    ctx.fillStyle = "rgba(244,220,170,.92)"; ctx.fillText(text, ...at);
  });
  if (outer >= 0) {
    const litByArm = atlas.domains.map(() => 0);
    for (const [i, topic] of s.lit) if (topic.state === "did-it") litByArm[atlas.stars[i].domain]++;
    const known = new Set([...s.lit.keys(), ...s.taught?.keys() ?? []].map(i => atlas.stars[i].domain));
    const size = compact ? 16 : 21;
    atlas.domains.forEach((domain, d) => {
      if (!s.unveil && !known.has(d)) return;
      const text = domainLabel(domain);
      const count = litByArm[d] ? `✦ ${litByArm[d]}` : "";
      ctx.font = `${size}px ${FONT_DISPLAY}`;
      const wide = ctx.measureText(text).width / 2 + 7;
      // A name never leaves its own share of the ring, or it would name its neighbour.
      const [from, to] = sectorOf(outer, d, atlas), turns = [0, .07, -.07, .15, -.15, .24, -.24, .34, -.34, .46, -.46, .6, -.6].filter(turn => arms[d][outer] + turn > from - .06 && arms[d][outer] + turn < to + .06);
      // Outside the ring where there is room. On a narrow screen the name is set into the ring instead of being left out.
      // The count goes under the name, or beside it where only one line fits.
      const spots = (count ? [false, true] : [false]).flatMap(inline => {
        const half = wide + (inline ? 17 : 0), tall = size * .62 + (count && !inline ? 8 : 0), hold = ([x, y]: [number, number], cost: number) => ({ x: cost >= SET ? clamp(x, half + 9, w - half - 9) : x, y, half, tall, inline, cost, over: 0 });
        return [...[0, -5, -9, 14, 30, 50].flatMap(gap => turns.map(turn => hold(beside(atlas.rings[outer], arms[d][outer] + turn, half, tall, gap), Math.abs(gap) + Math.abs(turn) * 90 + (inline ? 40 : 0)))),
          ...[4, -8, 20, 36, -16, -26, -34].flatMap(out => turns.map(turn => hold(toScreen(s, ...onDisc(atlas.rings[outer] + out / k, arms[d][outer] + turn)), SET + Math.abs(out) + Math.abs(turn) * 90 + (inline ? 40 : 0))))];
      }).sort((a, b) => a.cost - b.cost);
      const outside = spots.filter(p => p.cost < SET), inside = spots.filter(p => p.cost >= SET);
      // Covering a dimmed star is better than standing far away from the ring.
      const around = [...outside, ...outside.map(p => ({ ...p, over: 1, cost: p.cost + 12 }))].sort((a, b) => a.cost - b.cost);
      for (const { x: middle, y, half, tall, inline, cost, over } of [...around, ...inside, ...inside.map(p => ({ ...p, over: 2 }))]) {
        if (!free(middle, y, half, tall, over)) continue;
        const x = inline ? middle - 17 : middle, cx = inline ? middle + wide : middle, cy = inline ? y + 1 : y + size * .62;
        const top = y - (count && !inline ? 8 : 0);
        ctx.lineWidth = cost >= SET || over ? 7 : 3; ctx.strokeStyle = cost >= SET || over ? "rgba(11,18,48,.88)" : "rgba(6,10,30,.5)"; ctx.strokeText(text, x, top);
        ctx.fillStyle = `rgb(${armColor(d)})`; ctx.fillText(text, x, top);
        if (count) { ctx.font = `${compact ? 12 : 13}px ${FONT_BODY}`; ctx.lineWidth = 3; ctx.strokeText(count, cx, cy); ctx.fillStyle = "#ffdf9e"; ctx.fillText(count, cx, cy); }
        break;
      }
    });
  }
  ctx.restore();
}

export function paintAtlas(ctx: CanvasRenderingContext2D, atlas: Atlas, s: PaintState) {
  const { width: w, height: h } = s, k = s.view.k, q = starScale(k);
  ctx.clearRect(0, 0, w, h);
  const [cx, cy] = toScreen(s, 0, 0), order = igniteOrder(s);
  const opening = s.igniteFrom === null ? 1 : clamp((s.time - s.igniteFrom - 300) / igniteDuration(order.length), 0, 1);
  if (atlas.disc) {
    paintSky(ctx, atlas, s, opening);
    paintChart(ctx, atlas, s, opening);
  }

  // A chosen star keeps its own constellation bright and lets the rest of the sky step back.
  const focus = s.selected;
  const path = focus === null ? undefined : studyPath(atlas, focus);
  const family = path?.direct ?? new Set<number>();
  const presence = (i: number) => {
    if (family.has(i) || i === s.hover) return 1;
    const context = focus !== null ? .4 : s.scope === "primary" && atlas.stars[i].ring ? .5 : 1;
    return s.findCourses && !s.courseMarks?.has(i) ? context * .24 : context;
  };
  const shown = (i: number) => s.unveil || s.lit.has(i) || s.near.has(i) || Boolean(s.taught?.has(i));

  // Constellations: short steps within one arm. Long ones, and those between arms, appear for the star being looked at.
  const accents: [number, number, boolean][] = [];
  for (const [a, b] of atlas.edges) {
    if (a === s.selected || b === s.selected) { accents.push([a, b, a === s.selected]); continue; }
    if (a === s.hover || b === s.hover) { accents.push([a, b, a === s.hover]); continue; }
    if (atlas.stars[a].domain !== atlas.stars[b].domain || !shown(a) || !shown(b)) continue;
    const p = atlas.stars[a], o = atlas.stars[b], far = Math.hypot(p.x - o.x, p.y - o.y);
    if (far > 150) continue;
    const both = s.lit.has(a) && s.lit.has(b), alpha = (both ? .62 : .27) * clamp(1.35 - far / 125, .16, 1) * Math.min(presence(a), presence(b)) * (s.findCourses ? .36 : 1);
    ctx.strokeStyle = both ? `rgba(255,214,146,${alpha * opening})` : `rgba(${armColor(p.domain)},${alpha})`;
    ctx.lineWidth = both ? 1.1 : .8;
    const [x1, y1] = toScreen(s, p.x, p.y), [x2, y2] = toScreen(s, o.x, o.y);
    thread(ctx, x1, y1, x2, y2, starReach(s, a) + 3 * q, starReach(s, b) + 3 * q);
  }
  for (const [a, b, ahead] of accents) {
    const [x1, y1] = toScreen(s, atlas.stars[a].x, atlas.stars[a].y), [x2, y2] = toScreen(s, atlas.stars[b].x, atlas.stars[b].y);
    // Cool light arrives from the prerequisites; warm light leads on to what comes next.
    ctx.strokeStyle = ahead ? "rgba(255,216,150,.8)" : "rgba(160,206,255,.8)"; ctx.lineWidth = 1.4;
    thread(ctx, x1, y1, x2, y2, starReach(s, a) + 5 * q, starReach(s, b) + 5 * q, .09);
  }

  // Stars; during the opening the explored ones ignite one after another.
  for (let i = 0; i < atlas.stars.length; i++) if (!s.lit.has(i)) star(ctx, atlas, s, i, presence(i));
  order.forEach((i, n) => {
    let a = 1;
    if (s.igniteFrom !== null) {
      const at = s.igniteFrom + 500 + n * IGNITE_STEP(order.length);
      a = Math.max(0, Math.min(1, (s.time - at) / 600));
      if (a > 0 && a < 1) { const [x, y] = toScreen(s, atlas.stars[i].x, atlas.stars[i].y); glow(ctx, x, y, 43 * (1 - a) + 10, "255,240,200", .55 * (1 - a) * presence(i)); }
    }
    if (a > 0) star(ctx, atlas, s, i, a * presence(i));
  });

  // Labels never overlap: selection and hover first, then the brightest stars.
  const placed: Box[] = [], corners = atlas.disc ? titleCorners(s) : [];
  const label = (i: number, role: "focus" | "family" | "lit" | "sky") => {
    if (s.findCourses && (role === "lit" || role === "sky") && !s.courseMarks?.has(i)) return;
    const topic = s.lit.get(i), [x, y] = toScreen(s, atlas.stars[i].x, atlas.stars[i].y);
    const strong = topic?.state === "did-it", text = topicLabel(atlas.stars[i].id, topic?.name ?? atlas.stars[i].id);
    const size = role === "focus" ? 15 : strong || role === "family" ? 14 : 13;
    ctx.font = `${size}px ${FONT_BODY}`; ctx.textAlign = "center"; ctx.textBaseline = "top";
    const half = Math.min(w / 2 - 8, ctx.measureText(text).width / 2 + (role === "focus" ? 10 : 4));
    const reach = starReach(s, i, magnitude(atlas, i));
    const offset = reach + (role === "focus" ? i === s.selected ? 16 : 11 : 5);
    const below = role === "focus" && y + offset + size + 8 > h - (s.inset ?? 0) ? y - offset - size : y + offset;
    const lx = role === "focus" && x > 0 && x < w ? Math.min(w - half - 6, Math.max(half + 6, x)) : x;
    const at = (top: number): Box => [lx - half, top - 4, lx + half, top + size + 4];
    const clear = (box: Box) => !placed.some(b => overlaps(b, box)) && (role === "focus" || !corners.some(b => overlaps(b, box)))
      // A name gives way to any star it would run across, unless it belongs to the star being looked at.
      && !((role === "sky" || role === "lit") && atlas.disc && atlas.stars.some((o, n) => n !== i && shown(n) && (([ox, oy]) => ox > box[0] - 3 && ox < box[2] + 3 && oy > box[1] - 5 && oy < box[3] + 5)(toScreen(s, o.x, o.y))));
    // Below its star, or above it when that is the free side.
    const ly = (role === "sky" || role === "lit"
      ? [below, y - offset - size] : [below]).find(top => clear(at(top)));
    if (ly === undefined) return;
    const box = at(ly);
    placed.push(box);
    // Offscreen labels still block lower-priority labels at the viewport edge.
    if (x + half < -6 || x - half > w + 6 || ly + size < -6 || ly > h + 6) return;
    if (role === "focus") {
      ctx.fillStyle = "rgba(8,14,36,.94)"; ctx.strokeStyle = i === s.selected ? "rgba(255,222,160,.5)" : "rgba(190,208,255,.35)"; ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx - half, ly - 6, 2 * half, size + 13, 9); else ctx.rect(lx - half, ly - 6, 2 * half, size + 13);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = i === s.selected ? "#ffe9b8" : "#f5f9ff"; ctx.fillText(text, lx, ly, 2 * half - 14);
      return;
    }
    ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(6,10,30,.62)"; ctx.strokeText(text, x, ly);
    ctx.fillStyle = strong ? "#ffe3a9" : topic || role === "family" ? "#e9edfb" : "rgba(190,204,238,.86)";
    ctx.fillText(text, x, ly);
  };
  if (s.selected !== null) label(s.selected, "focus");
  if (s.hover !== null && s.hover !== s.selected) label(s.hover, "focus");
  if (focus !== null) for (const i of family) { if (i !== focus && i !== s.hover && shown(i)) label(i, "family"); }
  else {
    // The overview names domains, not topics, unless the learner has only a few. Coming closer names the proudest stars, then all of them.
    // "Closer" is measured from the overview of this very screen: a large one starts with larger stars, not with more names.
    const overview = atlas.disc ? fitCircle(stageReach(atlas, 0), w, h - (s.inset ?? 0) - STAGE_TITLE).k : 0;
    const near = !atlas.disc || k > Math.max(1.95, overview * 1.3), proudest = [...order].reverse();
    if (!near) proudest.sort((a, b) => frameLevel(s.lit.get(b)) - frameLevel(s.lit.get(a)));
    if (near || k > Math.max(1.3, overview * 1.12) || s.lit.size < 12) for (const i of proudest) if (near || placed.length < 14 && !(s.scope === "primary" && atlas.stars[i].ring)) label(i, "lit");
    // Close enough to read, every visible star may tell its name.
    if (atlas.disc && near) atlas.stars.forEach((p, i) => {
      if (s.lit.has(i) || !shown(i)) return;
      const [x, y] = toScreen(s, p.x, p.y); if (x > -40 && y > -10 && x < w + 40 && y < h + 10) label(i, "sky");
    });
  }
  chartNames(ctx, atlas, s, cx, cy, placed);

  const reticle = (i: number, color: string, width: number, room: number) => {
    const [x, y] = toScreen(s, atlas.stars[i].x, atlas.stars[i].y);
    const r = starReach(s, i, magnitude(atlas, i)) + room;
    ctx.strokeStyle = color; ctx.lineWidth = width;
    for (let n = 0; n < 4; n++) { const a = n * TAU / 4 + TAU / 8; ctx.beginPath(); ctx.arc(x, y, r, a - .46, a + .46); ctx.stroke(); }
  };
  if (s.hover !== null && s.hover !== s.selected) reticle(s.hover, s.cursor ? "#ffe39f" : "rgba(214,226,255,.8)", s.cursor ? 2.6 : 1.3, s.cursor ? 8 : 6);
  if (s.selected !== null) reticle(s.selected, "rgba(255,226,166,.95)", 1.8, 8);
}

// Keep TV sprites local to the mounted sky so leaving the atlas frees every backing store.
export function createConeSprites() {
  const stars = new Map<string, HTMLCanvasElement>();
  const clouds = new Map<number, HTMLCanvasElement>();
  const lights = new Map<string, HTMLCanvasElement | null>();
  return {
    stars, clouds, lights,
    release() {
      for (const cache of [stars, clouds, lights]) {
        for (const sprite of cache.values()) if (sprite) releaseCanvas(sprite);
        cache.clear();
      }
    },
  };
}
export type ConeSprites = ReturnType<typeof createConeSprites>;
const sharedSprites = createConeSprites();

// Bake the core and its halo together so an ordinary star costs one drawImage.
function starSprite(color: string, distant: boolean, sprites: ConeSprites["stars"]) {
  const key = color + distant;
  let sprite = sprites.get(key);
  if (sprite) return sprite;
  sprite = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
  const ctx = sprite.getContext("2d")!;
  const g = ctx.createRadialGradient(48,48,0,48,48,48);
  g.addColorStop(0, distant ? color : "#ffffff");
  g.addColorStop(.08, distant ? color + "ec" : "#f8fcff");
  g.addColorStop(.145, color);
  g.addColorStop(.2, color + (distant ? "85" : "65"));
  g.addColorStop(.43, color + "2c");
  g.addColorStop(.72, color + "0e");
  g.addColorStop(1, color + "00");
  ctx.fillStyle = g; ctx.fillRect(0,0,96,96);
  sprites.set(key,sprite);
  return sprite;
}

// One buffer per mounted sky. The picker reads exactly the last painted frame.
export function createConeBuffer(cone: Cone) {
  return {
    points: cone.points.map(({ i }) => ({ i, x:0, y:0, depth:0, size:0, visible:false })),
    sorted: [] as Projected[],
    labels: [] as LabelHit[],
    trace: null as Trace | null,
    edges: cone.localEdges,
  };
}

export interface ConeScene extends Frame {
  /** Seconds of visible, motion-enabled time. */
  time?: number;
  android?: boolean;
  moving?: boolean;
  camera: Camera; primary: boolean; domain: number | null; trace: Trace | null;
  hover: number | null; lit: PaintState["lit"]; taught: PaintState["taught"]; courseMarks: PaintState["courseMarks"];
}
const blue = "#79caff", gold = "#ffcd61";
type Pulse = { from: Projected; to: Projected; bend: number; rise: number; next: boolean };

// A wave travels along the thread from prerequisite to unlock, then rests.
function pulse(ctx: CanvasRenderingContext2D, { from, to, bend, rise, next }: Pulse, time: number, intensity: number) {
  const phase = (from.i * .618034 + to.i * .414214) % 1;
  const cycle = 3.8 + 1.4 * ((from.i + to.i) * .754878 % 1);
  const progress = ((phase + time / cycle) % 1) / .6;
  if (progress <= 0 || progress >= 1) return;
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx,dy);
  if (length < 12) return;
  const alpha = intensity * Math.sin(Math.PI * progress) * Math.min(1, length / 42);
  const rgb = next ? "255,224,155" : "165,218,255";

  // Shorten each feather independently at the stars. The subcurve's control
  // point bows away from its chord by the original offset times the span².
  const span = Math.min(.62, 80 / length);
  const start = Math.max(0, progress - .64 * span), end = Math.min(1, progress + .36 * span);
  const point = (u: number) => ({
    x: from.x + dx*u + 2*u*(1-u)*bend, y: from.y + dy*u + 2*u*(1-u)*rise,
  });
  const a = point(start), b = point(end), peak = point(progress);
  const bow = (end - start) ** 2;
  ctx.beginPath();
  ctx.moveTo(a.x,a.y);
  ctx.quadraticCurveTo((a.x+b.x)/2 + bow*bend, (a.y+b.y)/2 + bow*rise, b.x,b.y);

  // Project the peak onto the gradient axis so the gleam stays inside the wave.
  const x = b.x - a.x, y = b.y - a.y;
  const at = clamp(((peak.x-a.x)*x + (peak.y-a.y)*y) / (x*x + y*y), 0, 1);
  const wave = ctx.createLinearGradient(a.x,a.y,b.x,b.y);
  wave.addColorStop(0, `rgba(${rgb},0)`);
  wave.addColorStop(at * .5, `rgba(${rgb},.14)`);
  wave.addColorStop(at, `rgba(${rgb},.34)`);
  wave.addColorStop(at + (1-at) * .55, `rgba(${rgb},.10)`);
  wave.addColorStop(1, `rgba(${rgb},0)`);
  ctx.strokeStyle = wave;
  ctx.globalAlpha = alpha * .22; // Mist peaks at .075.
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.7;
  ctx.stroke();

  const r = 7;
  const gleam = ctx.createRadialGradient(peak.x,peak.y,0,peak.x,peak.y,r);
  gleam.addColorStop(0, `rgba(${rgb},.18)`);
  gleam.addColorStop(.45, `rgba(${rgb},.06)`);
  gleam.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = gleam;
  ctx.fillRect(peak.x-r,peak.y-r,2*r,2*r);
}

export function paintCone(ctx: CanvasRenderingContext2D, atlas: Atlas, cone: Cone, scene: ConeScene,
  labels: CanvasRenderingContext2D | null = ctx, sprites = sharedSprites, buffer = createConeBuffer(cone)) {
  const { width, height, camera, primary, domain, trace, hover, lit, taught, courseMarks, time = 0 } = scene;
  const project = projector(camera);
  ctx.clearRect(0,0,width,height);
  const scale = clamp(Math.sqrt(camera.scale / .48), .72, 2.4);
  if (buffer.trace !== trace) {
    buffer.trace = trace;
    buffer.edges = cone.localEdges;
    if (trace) {
      const indices: number[] = [];
      cone.edges.forEach(({ a,b },i) => {
        if (a === trace.selected || b === trace.selected || trace.ancestors.has(b)) indices.push(i);
      });
      buffer.edges = indices;
    }
    buffer.labels = [];
  }
  const lightMotion = scene.android && scene.moving;
  if (lightMotion) { labels = trace ? null : ctx; buffer.labels.length = 0; }
  const { points: dots, sorted } = buffer;
  sorted.length = 0;
  for (const p of cone.points) {
    const dot = dots[p.i];
    dot.visible = !!trace || (!primary || !atlas.stars[p.i].ring) && (domain === null || domain === p.domain);
    if (!dot.visible) continue;
    project(p,dot);
    dot.size = (1.48 + 3.4 * p.weight) * scale * clamp(1 + dot.depth / 2140, .74, 1.3);
    sorted.push(dot);
  }
  sorted.sort((a,b) => a.depth - b.depth);
  atmosphere(ctx,project,scene,scale,sprites);
  if (!trace && labels) guides(labels,cone,atlas,project,camera,scene,primary);

  // Batch the quiet local threads by colour and strength. Cross-domain links
  // and long jumps appear only in the selected lineage.
  const paths = trace ? [] : COLORS.map(() => [new Path2D(), new Path2D()]);
  const pulses: Pulse[] = [];
  const accents = [[new Path2D(), new Path2D()], [new Path2D(), new Path2D()]];
  for (const index of buffer.edges) {
    const { a,b,soft } = cone.edges[index];
    const p = dots[a], q = dots[b];
    if (!p.visible || !q.visible) continue;
    const next = trace?.selected === a;
    const group = trace ? accents[Number(next)] : paths[atlas.stars[a].domain];
    const path = group[Number(soft)];
    path.moveTo(p.x,p.y);
    if (trace) {
      const bend = clamp((q.x-p.x)*.14,-32,32);
      // Keep the control point between altitudes even for nearly horizontal steps.
      const limit = Math.abs(q.y-p.y)*.42;
      const rise = clamp(bend*.38,-limit,limit);
      if (!scene.android) pulses.push({ from:p, to:q, bend, rise, next });
      path.quadraticCurveTo((p.x+q.x)*.5+bend,(p.y+q.y)*.5+rise,q.x,q.y);
    } else path.lineTo(q.x,q.y);
  }
  const stroke = (pair: Path2D[], color: string, opacity: number, weight: number) => {
    ctx.lineWidth = weight; ctx.strokeStyle = color; ctx.globalAlpha = opacity;
    ctx.stroke(pair[0]); ctx.setLineDash([5,4]); ctx.stroke(pair[1]); ctx.setLineDash([]);
  };
  if (!trace) paths.forEach((pair,i) => stroke(pair,COLORS[i],.36,.85*scale));
  if (trace) accents.forEach((pair,i) => {
    stroke(pair,i ? gold : blue,.12,5);
    stroke(pair,i ? "#ffcf74" : "#91d1ff",trace.active.size > 90 ? .5 : .78,1.45);
  });
  if (pulses.length) {
    const intensity = Math.min(1, Math.sqrt(48 / pulses.length));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const edge of pulses) pulse(ctx,edge,time,intensity);
    ctx.restore();
  }
  const ring = (x: number,y: number,r: number,color: string,w: number) => {
    ctx.beginPath(); ctx.arc(x,y,r,0,TAU); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke();
  };
  for (const { x,y,i,depth,size } of sorted) {
    if (x < -65 || x > width+65 || y < -65 || y > height+65) continue;
    const selected = i === trace?.selected, active = trace?.active.has(i), marked = courseMarks?.has(i);
    const strong = i === hover || selected;
    const color = selected ? "#ffe7a2" : active ? trace!.next.has(i) ? gold : blue : COLORS[atlas.stars[i].domain];
    const r = strong ? 7 : active ? Math.max(4,size) : size;
    const brightness = clamp(.82 + depth/1900 + (marked ? .16 : 0),.4,1);
    const alpha = strong || active ? 1 : brightness + (.09 - brightness) * camera.lift;
    const shimmer = !scene.android && (marked || cone.points[i].weight > .46) && (!trace || active)
      ? 1 + .058 * Math.sin(i*2.4 + time*(.86 + (i%7)*.07)) + .025 * Math.sin(i + time*.57) : 1;
    const halo = r * 6 * shimmer;
    ctx.globalAlpha = alpha;
    ctx.drawImage(starSprite(color,depth < -285 && !active && !strong,sprites.stars),x-halo,y-halo,halo*2,halo*2);
    if (marked) {
      const reach = r + 4 * scale;
      ring(x,y,reach*.83,"#ffdc89cc",1);
      ctx.fillStyle = "#fff1ae";
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const a = j*TAU/8, len = j%2 ? reach*.19 : reach * shimmer;
        ctx.lineTo(x+Math.cos(a)*len,y+Math.sin(a)*len*1.38);
      }
      ctx.fill();
    }
    const record = lit.get(i);
    if (record) {
      const tint = record.state === "did-it" ? "#ffe392" : record.state === "practising" ? "#ffa372" : "#99d6ff";
      ring(x,y,r+6,tint,1.9);
      if (frameLevel(record)) ring(x,y,r+9,tint,1);
    }
    if (taught?.has(i)) ring(x,y,r+12,"#eedaff",1.4);
    if (strong) ring(x,y,r+9,selected ? "#ffde8c" : "#fff",1.7);
  }
  ctx.globalAlpha = 1;
  if (trace && labels) buffer.labels = lineageLabels(labels,atlas,dots,trace,scene);
  return sorted;
}
