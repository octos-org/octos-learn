import type { Atlas, CurriculumNode } from "./atlas-model";

export const COLORS = ["#589fff", "#45f5ce", "#ff9965", "#c08aff"];
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const SECTORS = [-.96, .96, 2.54, -2.54];
const tau = 2 * Math.PI;
export const radiusAt = (y: number) => 32 + 725 * (y / 1000) ** 1.12;
export type Position = { x: number; y: number; z: number; layer?: number };
export type Camera = { yaw: number; pitch: number; scale: number; stretch: number; lift: number; x: number; y: number };
export type Scope = "primary" | "all" | "home";
export type Frame = { width: number; height: number; inset: number };

export function grade(node: CurriculumNode) {
  if (!node.book) {
    const [start, end] = node.stage.split("–").map(Number);
    return start + (end - start) * .25;
  }
  const year = "一二三四五六七八九".indexOf(node.book[0]) + 1;
  if (year) return year + (node.book[1] === "下" ? .5 : 0);
  if (node.book.startsWith("选择性必修")) return 11 + "一二三".indexOf(node.book[6]) * .5;
  if (node.book.startsWith("必修")) return node.book.includes("二") ? 10.5 : 10;
  return node.order + (node.order === 7 ? 1 : .5);
}

export function stageIndex(atlas: Atlas, i: number) {
  if (atlas.curriculum?.id !== "marble") return atlas.stars[i].ring;
  const age = atlas.curriculum.nodes[i].order;
  return age <= 6 ? 0 : age <= 11 ? 1 : 2;
}

// A stable low-discrepancy sequence keeps the same stars in the same places across visits.
const sample = (i: number, step: number) => ((i + 1) * step) % 1;
export function layoutCone(atlas: Atlas) {
  const { stars, prerequisites, leadsTo } = atlas;
  const catalog = atlas.curriculum!;
  const domestic = catalog.id === "cn";
  const stages = domestic ? [0, 405, 723, 1000] : [0, 350, 802, 1000];
  const years = catalog.nodes.map(grade);
  // Spread dense semesters vertically, retaining chapter order within each semester.
  const y = new Float64Array(stars.length);
  for (let band = 0; band < 3; band++) {
    const ids = stars.map((_, i) => i).filter(i => prerequisites[i].length &&
      stageIndex(atlas,i) === band);
    ids.sort((a,b) => years[a] - years[b] || a - b);
    const base = stages[band] + (band ? 8 : 42);
    ids.forEach((i,j) => { y[i] = base + (stages[band+1] - base - 9) * (j + .5) / ids.length; });
  }
  // When tracing, separate consecutive steps even if the book teaches
  // them in the same chapter. Both catalogs are DAGs. The queue also
  // guarantees bounded work if a later import contains a cycle.
  const depth = new Uint16Array(stars.length);
  const incoming = prerequisites.map(list => list.length);
  const queue = incoming.flatMap((count,i) => count === 0 ? [i] : []);
  for (const parent of queue) {
    for (const child of leadsTo[parent]) {
      depth[child] = Math.max(depth[child], depth[parent] + 1);
      if (--incoming[child] === 0) queue.push(child);
    }
  }
  const angles = stars.map((_,i) => sample(i, .61803399));
  // A few spring passes pull chains into branches without collapsing the sectors.
  for (let n = 0; n < 4; n++) {
    stars.forEach((star,i) => {
      const near = [...prerequisites[i], ...leadsTo[i]].filter(j => star.domain === stars[j].domain);
      if (near.length) angles[i] = angles[i] * .68 + .32 * near.reduce((v,j) => v + angles[j], 0) / near.length;
    });
  }
  // Equalize the angular distribution after spring relaxation. The two
  // largest domains each occupy about a third of the circumference.
  atlas.domains.forEach((_,domain) => {
    const ids = stars.map((_,i) => i).filter(i => stars[i].domain === domain);
    ids.sort((a,b) => angles[a] - angles[b]);
    ids.forEach((i,j) => { angles[i] = (j+.5)/ids.length; });
  });
  const hubs = stars.map((_, i) => Math.log1p(leadsTo[i].length + .18 * prerequisites[i].length));
  const maxHub = Math.max(1,...hubs);
  const points = stars.map(({ domain },i) => {
    const root = !prerequisites[i].length;
    const sector = SECTORS[domain];
    const spread = domain < 2 ? .93 : .56;
    const angle = sector + (2*angles[i]-1) * spread;
    const r = radiusAt(y[i]) * (.44 + .59 * Math.sqrt(sample(i, .41421356)));
    return { i, domain, root, weight: (hubs[i] / maxHub) ** 1.45,
      x: r * Math.sin(angle), y: y[i], z: r * Math.cos(angle),
      layer: root ? 0 : depth[i] * 34 + sample(i,.75487767) * 10 };
  });
  // Only neighbours in a thin altitude slab can collide. Relax in 3D once,
  // before the first frame, keeping the grade axis and the apex fixed.
  const sorted = [...points].sort((a,b) => a.y - b.y);
  for (let pass = 0; pass < 7; pass++) {
    for (let a = 0; a < sorted.length; a++) {
      const p = sorted[a];
      for (let b = a+1; b < sorted.length; b++) {
        const q = sorted[b], dy = q.y - p.y;
        if (dy > 53) break;
        const dx = q.x - p.x, dz = q.z - p.z;
        const gap = p.root ? 15 : 31 + 11 * (p.weight + q.weight);
        const d = Math.sqrt(dx*dx + dy*dy + dz*dz);
        if (d >= gap || !d) continue;
        const force = .38 * (gap - d) / d;
        p.x -= dx * force; p.z -= dz * force;
        q.x += dx * force; q.z += dz * force;
      }
    }
  }
  const edges = atlas.edges.map(([a,b]) => {
    const p = points[a], q = points[b];
    return { a, b, soft: catalog.links.get(a + "/" + b)?.strength === "soft",
      local: p.domain === q.domain && Math.hypot(p.x-q.x, p.z-q.z, p.y-q.y) < 245 };
  });
  return { points, edges, stages };
}
export type Cone = ReturnType<typeof layoutCone>;

// Positive z points at the viewer. Rotate around the growth axis first.
export function projector({ yaw, pitch, scale, x, y, stretch, lift }: Camera) {
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return (p: Position) => {
    const z = p.z*c - p.x*s, altitude = p.y + lift * ((p.layer ?? p.y) - p.y) - 500;
    const depth = z*cp + altitude*sp;
    const k = scale / (1 - depth * (1 - lift*.83) / 3800);
    return { x: x + (p.x*c + p.z*s)*k*stretch, y: y + (z*sp - altitude*cp)*k, depth };
  };
}
export const orbit = (camera: Camera, dx: number, dy: number) => ({
  ...camera, yaw: camera.yaw + dx * .007, pitch: clamp(camera.pitch + dy * .0035, -.18, .48),
});

export function frameCone(cone: Cone, frame: Frame, primary: boolean, yaw = 0): Camera {
  const { width, height, inset } = frame;
  const small = width <= 680;
  const top = small ? 84 : 22, floor = height - inset - (small ? 100 : 43);
  const h = primary ? cone.stages[1] : 1000;
  const scale = Math.max(.06, Math.min((floor - top) / (h * 1.07 + 22), width * (small ? .91 : .74) / (radiusAt(h) * 2.18)));
  return { yaw, pitch: .255, stretch: 1, lift: 0, scale, x: width/2, y: (floor + top)/2 - (470 - h * .53) * scale };
}

export function framePath(cone: Cone, frame: Frame, ids: number[], yaw: number, selected: number | null): Camera {
  const { width, height, inset } = frame;
  const wide = width > 680, side = wide && selected !== null;
  const right = side ? width - 390 : width;
  const bottom = !wide && selected !== null ? height/2 - 26 : height - inset - 48;
  const top = wide ? Math.min(114, bottom * .24) : 20;
  const focus = cone.points[selected ?? ids[0]];
  const delta = -Math.atan2(focus.x, focus.z) - yaw;
  const rotation = yaw + delta - tau * Math.round(delta / tau);
  const camera = { yaw: rotation, pitch: .009, stretch: 1, lift: selected === null ? 0 : 1, scale: 1, x: 0, y: 0 };
  const project = projector(camera);
  const group = ids.map(i => project(cone.points[i]));
  const xs = group.map(p => p.x), ys = group.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const left = side && right > 650 ? 100 : 0;
  const halfW = (right-left) * .41, halfH = (bottom-top)/2;
  const scale = Math.min(Math.max(.4, height / 275), 2*halfW / Math.max(1,maxX-minX), 2*halfH / Math.max(1,maxY-minY));
  // Give narrow lineages more horizontal room without losing the apex.
  const stretch = clamp(1.6*halfW / (Math.max(1,maxX-minX)*scale),1,2.15);
  const center = project(focus);
  return { ...camera, scale, stretch,
    x: (left + right)/2 - clamp(center.x*scale*stretch, maxX*scale*stretch-halfW, minX*scale*stretch+halfW),
    y: (top + bottom)/2 - clamp(center.y*scale, maxY*scale-halfH, minY*scale+halfH) };
}
