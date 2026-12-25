import { releaseCanvas } from "../release-canvas";
import type { Rarity } from "./award-tiers";
import { AWARD_TIERS } from "./award-tiers";

const TAU = Math.PI * 2;
const STARLIGHT = ["#fff3c4", "#d6c8ff", "#9be8e0", "#ffd772"];

const effectDpr = () => Math.min(document.documentElement.dataset.runtimePlatform === "android" ? 1 : 2, window.devicePixelRatio || 1);
const visible = (canvas: HTMLCanvasElement, x: number, y: number, r: number) =>
  x + r >= 0 && y + r >= 0 && x - r <= canvas.width && y - r <= canvas.height;

let star: Path2D | undefined;
function unitStar() {
  if (star) return star;
  star = new Path2D();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.42 : 1, a = -Math.PI / 2 + i * Math.PI / 5;
    star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  star.closePath();
  return star;
}

function drawStar(g: CanvasRenderingContext2D, x: number, y: number, size: number, rotation: number) {
  g.save(); g.translate(x, y); g.rotate(rotation); g.scale(size, size);
  g.fill(unitStar()); g.restore();
}

interface Confetto { x: number; y: number; vy: number; rot: number; vr: number; s: number; c: string }
/** Pieces above the canvas, ready to fall over all of it. */
const confettiFor = (canvas: HTMLCanvasElement, count: number, dpr: number, colors: readonly string[]): Confetto[] => {
  const random = Math.random;
  return Array.from({ length: count }, () => ({ x: random() * canvas.width, y: -random() * canvas.height * 0.6,
    vy: (1.2 + random() * 2.4) * dpr, rot: random() * TAU, vr: (random() - 0.5) * 0.15, s: (4 + random() * 6) * dpr, c: colors[(random() * colors.length) | 0]! }));
};
/** Moves a piece on by so many frames of a 60 Hz screen, swaying. */
function fall(c: Confetto, t: number, dpr: number, frames = 1) {
  c.y += c.vy * frames; c.x += Math.sin(t * 2 + c.rot) * 0.6 * dpr * frames; c.rot += c.vr * frames;
}

/** Confetti by itself: stars and slips of paper over the whole screen, until the last has fallen. As fast on a screen
 * that shows fewer frames. Returns a stop function. */
export function runConfetti(canvas: HTMLCanvasElement, colors: readonly string[] = STARLIGHT): () => void {
  const g = canvas.getContext("2d");
  if (!g) return () => releaseCanvas(canvas);
  const dpr = effectDpr();
  canvas.width = window.innerWidth * dpr; canvas.height = window.innerHeight * dpr;
  const pieces = confettiFor(canvas, 110, dpr, colors).map((piece, index) => ({ ...piece, vy: piece.vy * 1.5, slip: index % 3 !== 0 }));
  const start = performance.now();
  let last = start, raf = 0;
  const frame = (now: number) => {
    const t = (now - start) / 1000, frames = Math.min(4, (now - last) / (1000 / 60));
    last = now;
    g.clearRect(0, 0, canvas.width, canvas.height);
    let falling = false;
    for (const piece of pieces) {
      fall(piece, t, dpr, frames);
      if (piece.y > canvas.height + piece.s * 2) continue;
      falling = true;
      if (!visible(canvas, piece.x, piece.y, piece.s * 1.1)) continue;
      g.fillStyle = piece.c;
      if (!piece.slip) { drawStar(g, piece.x, piece.y, piece.s, piece.rot); continue; }
      // A slip turns over as it falls: seen from the side it is thin.
      g.save(); g.translate(piece.x, piece.y); g.rotate(piece.rot); g.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(t * 4 + piece.x)));
      g.fillRect(-piece.s * 0.9, -piece.s * 0.5, piece.s * 1.8, piece.s); g.restore();
    }
    if (falling && t < 12) raf = requestAnimationFrame(frame); else releaseCanvas(canvas);
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); releaseCanvas(canvas); };
}

/** The canvas layer of a ceremony: dust gathers into the medal and bursts as
 * it lands; silver and up add shards; gold and up draw a constellation;
 * starlight rains star confetti. Returns a stop function. */
export function runAwardParticles(canvas: HTMLCanvasElement, rarity: Rarity, medal: HTMLElement | null): () => void {
  const g = canvas.getContext("2d");
  if (!g) return () => releaseCanvas(canvas);
  const { glow, dust: dustCount, level } = AWARD_TIERS[rarity];
  // Match the accelerated medal flip and second shock ring on Android.
  const landing = document.documentElement.dataset.runtimePlatform === "android" ? 0.3 : 0.9;
  const dustEnd = landing + 3.2;
  let dpr = effectDpr();
  const points = level >= 3 ? 10 : level >= 2 ? 7 : 0;
  let constellation: { x: number; y: number }[] = [];
  let settledAt: number | null = null;
  const drawConstellation = (t: number) => {
    const upto = Math.min(1, (t - 1.3) / 1.1) * constellation.length;
    g.globalAlpha = 0.85; g.strokeStyle = glow; g.lineWidth = 1.4 * dpr; g.beginPath();
    constellation.forEach((s, i) => { if (i < upto) { if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); } });
    g.stroke();
    g.fillStyle = "#fff";
    constellation.forEach((s, i) => { if (i < upto && visible(canvas, s.x, s.y, 6 * dpr)) { g.globalAlpha = 0.6 + 0.4 * Math.sin(t * 5 + i); drawStar(g, s.x, s.y, 6 * dpr, t); } });
  };
  // Everything gathers to and bursts from the medal's centre, wherever the
  // layout put it (centred on a wide screen, near the top on a phone).
  let centre = { x: 0, y: 0 };
  const layout = () => {
    canvas.width = window.innerWidth * dpr; canvas.height = window.innerHeight * dpr;
    const box = medal?.getBoundingClientRect();
    centre = box && box.width ? { x: (box.left + box.width / 2) * dpr, y: (box.top + box.height / 2) * dpr } : { x: canvas.width / 2, y: canvas.height * 0.42 };
    // The arch narrows with the screen and stays above the medal's caption.
    const reach = Math.min(1, window.innerWidth / 760) * dpr;
    constellation = Array.from({ length: points }, (_, i) => {
      const angle = Math.PI * (1.04 + (0.92 * i) / (points - 1)), radius = (230 + (i % 2) * 60) * reach;
      return { x: centre.x + Math.cos(angle) * radius, y: centre.y + Math.sin(angle) * radius * 0.8 };
    });
    if (settledAt !== null) {
      g.save();
      g.globalCompositeOperation = "lighter";
      drawConstellation(settledAt);
      g.restore();
    }
  };
  layout();
  const cx = () => centre.x, cy = () => centre.y;
  const span = Math.max(window.innerWidth, window.innerHeight) * dpr;
  const random = Math.random;

  const dust = Array.from({ length: dustCount }, () => {
    const angle = random() * TAU, distance = (0.4 + random() * 0.7) * span;
    const dx = Math.cos(angle), dy = Math.sin(angle), speed = (2 + random() * 9) * dpr;
    return { x: dx * distance, y: dy * distance, vx: dx * speed, vy: dy * speed - 2 * dpr,
      r: (0.8 + random() * 2.6) * dpr, hue: random() };
  });
  const shards = level >= 1 ? Array.from({ length: 14 + level * 10 }, () => {
    const angle = random() * TAU;
    return { dx: Math.cos(angle), dy: Math.sin(angle), speed: (10 + random() * 18) * dpr, len: (20 + random() * 60) * dpr };
  }) : [];
  const confetti = level >= 3 ? confettiFor(canvas, 90, dpr, STARLIGHT) : [];
  const fit = () => {
    const nextDpr = effectDpr();
    if (nextDpr !== dpr && settledAt === null) {
      // Only lengths and linear velocities use backing pixels. Directions and angles stay fixed.
      const ratio = nextDpr / dpr;
      for (const p of dust) {
        p.x *= ratio; p.y *= ratio; p.vx *= ratio; p.vy *= ratio; p.r *= ratio;
      }
      for (const s of shards) {
        s.speed *= ratio; s.len *= ratio;
      }
      for (const c of confetti) {
        c.x *= ratio; c.y *= ratio; c.vy *= ratio; c.s *= ratio;
      }
    }
    dpr = nextDpr;
    layout();
  };
  window.addEventListener("resize", fit);

  const start = performance.now();
  let raf = 0, last = 1.2;
  const frame = (now: number) => {
    const t = (now - start) / 1000;
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!constellation.length && t >= dustEnd) {
      window.removeEventListener("resize", fit);
      releaseCanvas(canvas);
      return;
    }
    g.globalCompositeOperation = "lighter";
    // Integrate the 60 Hz damping recurrence over elapsed time, including
    // fractional frames. Skipping across the burst cannot skip the gather.
    if (t > 0 && t < dustEnd) {
      const progress = Math.min(1, t / landing);
      const gather = 0.93 ** (progress * 54);
      const dt = Math.max(0, t - landing) * 60;
      const travel = (1 - 0.965 ** dt) / (1 - 0.965);
      const gravity = 0.05 * dpr * (dt - travel) / (1 - 0.965);
      g.globalAlpha = t < landing ? Math.min(1, progress * 1.8) : (dustEnd - t) / 3.2;
      for (const p of dust) {
        const x = cx() + p.x * gather + p.vx * travel, y = cy() + p.y * gather + p.vy * travel + gravity;
        if (!visible(canvas, x, y, p.r)) continue;
        g.fillStyle = rarity === "x" ? (p.hue > 0.66 ? "#e6dcff" : p.hue > 0.33 ? "#9be8e0" : "#fff3c4") : glow;
        g.beginPath(); g.arc(x, y, p.r, 0, TAU); g.fill();
      }
    }
    const shardAge = t - landing - 0.02;
    if (shardAge > 0 && shardAge < 0.9 && shards.length) {
      const travel = (1 - 0.93 ** (shardAge * 60)) / (1 - 0.93);
      g.globalAlpha = 1 - shardAge / 0.9; g.strokeStyle = "#fffbe8"; g.lineWidth = 2 * dpr;
      for (const s of shards) {
        const d = s.speed * travel, x = cx() + s.dx * d, y = cy() + s.dy * d;
        if (!visible(canvas, x, y, s.len + dpr)) continue;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - s.dx * s.len, y - s.dy * s.len); g.stroke();
      }
    }
    if (constellation.length && t > 1.3) drawConstellation(t);
    g.globalCompositeOperation = "source-over";
    if (t > 1.2 && t < 8) for (const c of confetti) {
      fall(c, t, dpr, (t - last) * 60);
      if (!visible(canvas, c.x, c.y, c.s)) continue;
      g.globalAlpha = 0.9; g.fillStyle = c.c; drawStar(g, c.x, c.y, c.s, c.rot);
    }
    last = Math.max(t, last);
    g.globalAlpha = 1;
    if (t < 8) raf = requestAnimationFrame(frame);
    else settledAt = t;
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); releaseCanvas(canvas); };
}
