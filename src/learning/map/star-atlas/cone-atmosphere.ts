import { clamp, radiusAt, SECTORS, type projector } from "./cone-layout";
import { light } from "./galaxy-light";
import type { ConeScene, ConeSprites } from "./paint-atlas";

type Project = ReturnType<typeof projector>;

// Each field owns its seed, independent of the order in which sprites are requested.
function sequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const sample = sequence(0x51a7);
const dust = Array.from({ length: 228 }, (_, i) => {
  const layer = i % 3;
  const angle = sample() * Math.PI * 2, radius = 120 + 390 * layer + 430 * sample();
  return {
    x: radius * Math.sin(angle), y: sample() * 1340 - 170, z: radius * Math.cos(angle),
    phase: sample() * Math.PI * 2, speed: .08 + .035 * layer + .04 * sample(),
    size: .65 + sample() * .65,
  };
});

// Bake broad haze and broken, curling strands into one soft stamp per sector.
const hues = ["57,126,255", "25,214,189", "248,123,76", "166,92,255"];
function cloud(domain: number, { clouds, lights }: ConeSprites) {
  const cached = clouds.get(domain);
  if (cached) return cached;
  const sprite = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });
  const ctx = sprite.getContext("2d")!, mist = light(hues[domain], lights)!;
  const random = sequence(381 + domain);
  ctx.globalAlpha = .36;
  ctx.drawImage(mist, 0, 0, 320, 240);
  for (let strand = 0; strand < 12; strand++) {
    const phase = random() * 6.28, offset = (random() - .5) * 76;
    for (let i = 0; i < 64; i++) {
      const t = random() * 2 - 1;
      const x = 160 + 114 * t;
      const y = 120 + offset + 21 * Math.sin(t * 4 + phase) + (random() - .5) * 22;
      const r = 3 + 40 * random() ** 2;
      ctx.globalAlpha = (.08 + random() * .14) * (1 - t * t);
      ctx.drawImage(mist, x - r, y - r, r * 2, r * 2);
    }
  }
  clouds.set(domain, sprite);
  return sprite;
}

const banks = SECTORS.flatMap((angle, domain) => [260, 575, 850].map((y, i) => {
  const a = angle + (i === 1 ? -.25 : .14), r = radiusAt(y) * .81;
  return { domain, x: Math.sin(a) * r, y, z: Math.cos(a) * r, radius: 200 + .49 * y };
}));

export function atmosphere(ctx: CanvasRenderingContext2D, project: Project, scene: ConeScene, scale: number, sprites: ConeSprites) {
  const { width, height, camera, domain, time = 0 } = scene;
  // Lift interpolates from the overview to the depth-ordered lineage.
  const dim = 1 - .78 * camera.lift;
  for (const bank of banks) {
    const p = project(bank);
    const r = Math.min(width * .65, height * .53, bank.radius * camera.scale * clamp(1 + p.depth / 3000, .75, 1.35));
    if (p.x < -r || p.x > width+r || p.y < -r || p.y > height+r) continue;
    ctx.globalAlpha = dim * (domain === null ? .32 : bank.domain === domain ? .64 : .052);
    ctx.drawImage(cloud(bank.domain, sprites), p.x-r, p.y-r*.75, r*2, r*1.5);
  }

  const mote = light("188,221,255", sprites.lights)!;
  const count = scene.android ? 80 : dust.length;
  for (let i = 0; i < count; i++) {
    const d = dust[i];
    const phase = d.phase + time * d.speed;
    const { x, y, depth } = project({
      x: d.x + 18 * Math.cos(phase), y: d.y + 24 * Math.sin(phase), z: d.z + 15 * Math.sin(phase),
    });
    if (x < -8 || y < -8 || x > width+8 || y > height+8) continue;
    const near = clamp(.5 + depth / 2200, 0, 1);
    const r = (2.4 + 2.6 * near) * d.size * scale;
    ctx.globalAlpha = dim * (.23 + .47 * near);
    ctx.drawImage(mote, x-r, y-r, r*2, r*2);
  }

  const { x, y } = project({ x: 0, y: 0, z: 0 });
  const warm = light("255,147,63", sprites.lights)!, core = light("255,226,145", sprites.lights)!;
  const s = scale * (1 + .026 * Math.sin(time * .86));
  ctx.globalAlpha = .76 - .48 * camera.lift;
  ctx.drawImage(warm, x-117*s, y-143*s, 234*s, 270*s);
  ctx.drawImage(core, x-72*s, y-72*s, 144*s, 144*s);
  ctx.drawImage(core, x-122*s, y-3*s, 244*s, 12*s);
  ctx.drawImage(core, x-26*s, y-14*s, 52*s, 38*s);
  ctx.globalAlpha = 1;
}
