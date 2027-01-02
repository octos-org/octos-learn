import { tr } from "@/i18n";
import type { Atlas, traceRoots } from "./atlas-model";
import { radiusAt, viewport, zoomBounds, type Camera, type Cone, type Frame, type projector } from "./cone-layout";

export type Projected = { x: number; y: number; depth: number; i: number; size: number; visible: boolean };
export type LabelHit = { i: number; x: number; y: number; w: number; h: number };
export type Trace = ReturnType<typeof traceRoots>;
const font = 'system-ui, "PingFang SC", sans-serif';
const tau = Math.PI * 2;

export function guides(ctx: CanvasRenderingContext2D, cone: Cone, atlas: Atlas, project: ReturnType<typeof projector>,
  camera: Camera, frame: Frame, primary: boolean) {
  const { width, height, inset } = frame;
  const labels = atlas.curriculum!.id === "cn" ? [tr("小学"), tr("初中"), tr("高中")]
    : ["3–6", "7–11", "12–15"].map(v0 => tr("{{v0}} 岁", { v0 }));
  ctx.save();
  ctx.font = '13px ' + font;
  ctx.textBaseline = "middle";
  for (let j = 1; j <= (primary ? 1 : 3); j++) {
    const y = cone.stages[j], r = radiusAt(y) * 1.04;
    ctx.beginPath();
    for (let n = 0; n <= 96; n++) {
      const a = tau*n/96;
      const p = project({ x: r*Math.sin(a), y, z: r*Math.cos(a) });
      ctx.lineTo(p.x,p.y);
    }
    ctx.strokeStyle = "rgba(171,205,255,.36)";
    ctx.lineWidth = 1; ctx.setLineDash([3,6]); ctx.stroke(); ctx.setLineDash([]);
    // Place the oldest age band below the extra Marble attribution row.
    const oldest = atlas.curriculum!.id === "marble" && j === 3;
    const at = y - (y - cone.stages[j-1]) * (oldest ? .69 : .43);
    const p = project({ x: 0, y: at, z: 0 });
    const x = p.x + radiusAt(at) * camera.scale * 1.16 + 12;
    if (p.y < 104 || p.y > height-inset-30 || x + 50 + ctx.measureText(labels[j-1]).width > width) continue;
    const labelY = oldest ? Math.max(144,p.y) : p.y;
    ctx.strokeStyle = "#9cbce780"; ctx.beginPath(); ctx.moveTo(x,labelY); ctx.lineTo(x+30,labelY); ctx.stroke();
    ctx.fillStyle = "#acc8ec"; ctx.beginPath(); ctx.arc(x,labelY,2,0,tau); ctx.fill();
    ctx.fillText(labels[j-1], x + 39, labelY);
  }
  ctx.restore();
}

type Box = [number,number,number,number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export function lineageLabels(ctx: CanvasRenderingContext2D, atlas: Atlas, points: Projected[], trace: Trace, frame: Frame) {
  const { width } = frame, wide = width > 680;
  const right = wide ? width - 380 : width, floor = viewport(frame,true).bottom - 5;
  const hits: LabelHit[] = [];
  const zoom = zoomBounds(frame);
  const taken: Box[] = wide ? [[0,0,255,103], [right-255,0,right,80], [0,zoom.top,zoom.right,zoom.bottom]]
    : [];
  const stars = Array.from(trace.active, i => {
    const { x,y } = points[i];
    return [x-7,y-8,x+7,y+8] as Box;
  });
  const { selected, next, roots } = trace;
  const ids = new Set([selected,...atlas.prerequisites[selected], ...next, ...roots]);
  ctx.save();
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  for (const i of ids) {
    const { x,y } = points[i], focus = i === selected;
    if (x < 0 || x > right || y < 0 || y > floor) continue;
    const color = focus ? "#fff0c0" : next.has(i) ? "#ffdc8d" : "#bde5ff";
    ctx.font = (focus ? '600 16px ' : '500 13px ') + font;
    const text = atlas.curriculum!.nodes[i].name;
    const half = Math.min(right*.39, 9 + ctx.measureText(text).width/2), h = focus ? 17 : 13;
    const gap = focus ? 22 : 11;
    // Prefer the outside of a branch so labels leave the incoming threads clear.
    const side = !focus && x < points[selected].x ? -1 : 1;
    const offsets = [[side*(half+gap),0],[-side*(half+gap),0],[0,-h-gap],[0,h+gap]];
    for (const d of [-28,28,-53,53]) offsets.push([half+gap+10,d],[-half-gap-10,d]);
    let placement: { dx: number; dy: number; cx: number; cy: number; box: Box } | undefined;
    for (const [dx,dy] of offsets) {
      const cx = x+dx, cy = y+dy;
      const box: Box = [cx-half-3,cy-h-2,cx+half+3,cy+h+2];
      if (box[0]<3 || box[2]>right-3 || box[1]<3 || box[3]>floor || taken.some(b => overlaps(box,b))) continue;
      if (stars.some(b => overlaps(box,b))) {
        if (focus) placement ??= { dx,dy,cx,cy,box };
        continue;
      }
      placement = { dx,dy,cx,cy,box };
      break;
    }
    if (placement) {
      const { dx,dy,cx,cy,box } = placement;
      taken.push(box);
      hits.push({ i, x:cx-half, y:cy-h, w:half*2, h:h*2 });
      if (Math.abs(dy) > 20 && dx) {
        ctx.strokeStyle = color + "88"; ctx.lineWidth = .9;
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(cx - Math.sign(dx)*half,cy); ctx.stroke();
      }
      ctx.fillStyle = focus ? "#152038" : "#070f28";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx-half,cy-h,half*2,h*2,8);
      else ctx.rect(cx-half,cy-h,half*2,h*2);
      ctx.fill();
      if (focus) { ctx.lineWidth = 1; ctx.strokeStyle = "#ffda8eb0"; ctx.stroke(); }
      ctx.fillStyle = color; ctx.fillText(text,cx,cy,half*2-12);
    }
  }
  ctx.restore();
  return hits;
}
