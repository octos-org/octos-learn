import type { Atlas, CurriculumNode } from "./atlas-model";

export const COLORS = ["#589fff", "#45f5ce", "#ff9965", "#c08aff"];
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const SECTORS = [-.96, .96, 2.54, -2.54];
const tau = 2 * Math.PI;
export const radiusAt = (y: number) => 32 + 725 * (y / 1000) ** 1.12;
export type Position = { x: number; y: number; z: number; layer?: number };
export type Camera = { yaw: number; pitch: number; scale: number; stretch: number; lift: number; x: number; y: number };
export type Scope = "primary" | "all" | "home";
type ZoomBounds = { left?: number; right: number; top: number; bottom: number };
export type Frame = { width: number; height: number; inset: number; zoom?: ZoomBounds };

// The mobile row sits 18px above the half-height sheet.
const zoomRowTop = (height: number) => height/2 - 18 - 44;

// Before measurement reserve all four buttons plus clearance in either layout.
export function zoomBounds(frame: Frame): ZoomBounds {
  if (frame.zoom) return frame.zoom;
  if (frame.width <= 680) {
    const top = zoomRowTop(frame.height);
    return { left: frame.width-12-4*44-3*6-8, right: frame.width-12+8, top: top-8, bottom: top+44+8 };
  }
  return { right: 60+44+8, top: frame.height-84-4*44-3*7-8, bottom: frame.height };
}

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
  const localEdges = edges.flatMap((edge,i) => edge.local ? [i] : []);
  return { points, edges, localEdges, stages };
}
export type Cone = ReturnType<typeof layoutCone>;

// Positive z points at the viewer. Rotate around the growth axis first.
export function projector({ yaw, pitch, scale, x, y, stretch, lift }: Camera) {
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return (p: Position, out = { x: 0, y: 0, depth: 0 }) => {
    const z = p.z*c - p.x*s, altitude = p.y + lift * ((p.layer ?? p.y) - p.y) - 500;
    const depth = z*cp + altitude*sp;
    const k = scale / (1 - depth * (1 - lift*.83) / 3800);
    out.x = x + (p.x*c + p.z*s)*k*stretch;
    out.y = y + (z*sp - altitude*cp)*k;
    out.depth = depth;
    return out;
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

export function viewport(frame: Frame, selected: boolean) {
  const { width,height,inset } = frame;
  const side = selected && width > 680;
  return {
    left: side ? zoomBounds(frame).right : 0,
    right: side ? width - 390 : width,
    bottom: selected && !side ? zoomRowTop(height) : height - inset,
  };
}

export function framePath(cone: Cone, frame: Frame, ids: number[], yaw: number, selected: number | null): Camera {
  const { width, height } = frame, wide = width > 680;
  const { left,right,bottom:floor } = viewport(frame,selected !== null);
  const bottom = floor - (!wide && selected !== null ? 26 : 48);
  const top = wide ? Math.min(114, bottom * .24) : 20;
  const focus = cone.points[selected ?? ids[0]];
  const delta = -Math.atan2(focus.x, focus.z) - yaw;
  const rotation = yaw + delta - tau * Math.round(delta / tau);
  const camera = { yaw: rotation, pitch: .009, stretch: 1, lift: selected === null ? 0 : 1, scale: 1, x: 0, y: 0 };
  const project = projector(camera);
  const group = ids.map(i => project(cone.points[i]));
  const xs = group.map(p => p.x), ys = group.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const halfW = (right-left) * .41, halfH = (bottom-top)/2;
  const scale = Math.min(Math.max(.4, height / 275), 2*halfW / Math.max(1,maxX-minX), 2*halfH / Math.max(1,maxY-minY));
  // Give narrow lineages more horizontal room without losing the apex.
  const stretch = clamp(1.6*halfW / (Math.max(1,maxX-minX)*scale),1,2.15);
  const center = project(focus);
  return { ...camera, scale, stretch,
    x: (left + right)/2 - clamp(center.x*scale*stretch, maxX*scale*stretch-halfW, minX*scale*stretch+halfW),
    y: (top + bottom)/2 - clamp(center.y*scale, maxY*scale-halfH, minY*scale+halfH) };
}

export type Point = { x: number; y: number };

function cameraBounds(frame: Frame, selected: boolean) {
  const view = viewport(frame,selected);
  const width = view.right-view.left, height = view.bottom;
  const margin = Math.min(width*.15,height*.15,80);
  const pad = Math.min(margin,20);
  return {
    left: view.left + (selected ? pad : Math.min(width*.25,230)),
    right: view.right - (selected ? pad : Math.min(width*.2,115)),
    top: margin, bottom: height-margin,
  };
}

// An interrupted flight may still have its focus behind the card. Preserve
// its screen position through the remaining unfold only inside the usable area.
export function morphAround(camera: Camera, lift: number, stretch: number, anchor?: Position, frame?: Frame) {
  const next = { ...camera, lift, stretch };
  if (anchor) {
    const before = projector(camera)(anchor), after = projector(next)(anchor);
    if (frame) {
      const bounds = cameraBounds(frame,true);
      before.x = clamp(before.x,bounds.left,bounds.right);
      before.y = clamp(before.y,bounds.top,bounds.bottom);
    }
    next.x += before.x-after.x;
    next.y += before.y-after.y;
  }
  return next;
}

// Transform the old focal point into the new one. Equal scales give pure pan.
export function zoomAround(camera: Camera, scale: number, from: Point, to = from): Camera {
  const ratio = scale / camera.scale;
  return { ...camera, scale, x: to.x + (camera.x-from.x)*ratio, y: to.y + (camera.y-from.y)*ratio };
}

// Button zoom has no pointer anchor. Keep the selection in place, shifting
// only enough to clear the stack when another dot would land underneath it.
export function zoomSelection(camera: Camera, scale: number, frame: Frame, focus: Position, points: Position[]) {
  const from = projector(camera)(focus), bounds = cameraBounds(frame,true);
  const x = clamp(from.x,bounds.left,bounds.right), y = clamp(from.y,bounds.top,bounds.bottom);
  const next = zoomAround(camera,scale,from,{ x,y });
  const mobile = frame.width <= 680, stack = zoomBounds(frame), project = projector(next);
  const p = { x:0, y:0, depth:0 };
  // Move right past the stack or up past the row. Include dots beyond the
  // entry edge: clearing a nearer dot can pull the next one into the controls.
  const distances: number[] = [];
  const span = mobile ? stack.bottom-stack.top : stack.right+8;
  for (const point of points) {
    project(point,p);
    if (mobile) {
      if (p.x >= (stack.left ?? 0) && p.x <= stack.right && p.y >= stack.top) distances.push(p.y-stack.top);
    } else if (p.y >= stack.top && p.y <= stack.bottom && p.x <= span) distances.push(span-p.x);
  }
  let shift = 0;
  for (const distance of distances.sort((a,b) => a-b)) {
    if (distance > shift+span) break;
    shift = Math.floor(distance)+1;
  }
  if (mobile) next.y -= Math.min(shift,y-bounds.top);
  else next.x += Math.min(shift,bounds.right-x);
  return next;
}

// A fixed clamp on x/y fails for a high zoom or a narrow lineage displaced
// from the cone axis. Keep at least one actual pickable star inside the view.
export function constrainCamera(camera: Camera, frame: Frame, points: Position[], selected: boolean) {
  const { left,right,top,bottom } = cameraBounds(frame,selected);
  const project = projector(camera), p = { x:0, y:0, depth:0 };
  let best = Infinity, dx = 0, dy = 0;
  for (const point of points) {
    project(point,p);
    const x = clamp(p.x,left,right)-p.x;
    const y = clamp(p.y,top,bottom)-p.y;
    if (!x && !y) return camera;
    const distance = x*x + y*y;
    if (distance < best) { best = distance; dx = x; dy = y; }
  }
  return { ...camera, x: camera.x+dx, y: camera.y+dy };
}
