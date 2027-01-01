import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { releaseCanvas } from "../../release-canvas";
import type { Atlas } from "./atlas-model";
import { clamp, frameCone, framePath, layoutCone, orbit, type Camera, type Frame, type Scope } from "./cone-layout";
import { createConeSprites, paintCone, type ConeScene } from "./paint-atlas";
import type { Projected } from "./cone-labels";

type Settings = Pick<ConeScene, "lit" | "taught" | "trace" | "domain" | "courseMarks"> & { scope: Scope };
export type ConeControls = {
  zoom: (factor: number) => void;
  reset: () => void;
  update: (settings: Settings) => void;
};

function interpolate(from: Camera, to: Camera, t: number) {
  const mix = (a: number,b: number) => a + (b-a)*t;
  return { x: mix(from.x,to.x), y: mix(from.y,to.y), scale: mix(from.scale,to.scale),
    stretch: mix(from.stretch,to.stretch), lift: mix(from.lift,to.lift),
    pitch: mix(from.pitch,to.pitch), yaw: mix(from.yaw,to.yaw) };
}

/** React owns the selection and filters. The camera and picking share the last
 * painted projection, without a React render for each frame or pointer event. */
export function ConeSky({ atlas, canvasRef, controlsRef, onPick, ...props }: Settings & {
  atlas: Atlas; canvasRef: RefObject<HTMLCanvasElement | null>; controlsRef: RefObject<ConeControls | null>;
  onPick: (index: number | null) => void;
}) {
  const locale = useLocale();
  const cone = useMemo(() => layoutCone(atlas), [atlas]);
  const [tip, setTip] = useState<Projected | null>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const pick = useEffectEvent(onPick);
  const initial = useEffectEvent(() => props);
  useLayoutEffect(() => {
    const canvas = canvasRef.current!, ctx = canvas.getContext("2d");
    const labels = overlay.current!;
    if (!ctx) return () => { releaseCanvas(canvas); releaseCanvas(labels); };
    const android = document.documentElement.dataset.runtimePlatform === "android";
    const sprites = android ? createConeSprites() : undefined;
    const minFrameMs = 33;
    let settings = initial();
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const pointers = new Map<number, { x: number; y: number }>();
    const frame: Frame = { width: 0, height: 0, inset: 0 };
    let dots: Projected[] = [];
    let camera = frameCone(cone,frame,false), previous: Camera | undefined;
    let animation: { from: Camera; to: Camera; start: number; duration: number } | null = null;
    let request = 0, last: number | null = null, time = 0, inside = false, moved = 0;
    let hover: number | null = null;
    const schedule = () => {
      if (!request && !document.hidden && frame.width && frame.height) request = requestAnimationFrame(draw);
    };
    const highlight = (p?: Projected) => {
      if (hover === (p?.i ?? null)) return;
      hover = p?.i ?? null;
      canvas.style.cursor = p ? "pointer" : "";
      setTip(p ?? null);
      schedule();
    };
    // Cache sharper labels until the framing changes (idle yaw preserves the guides).
    let labeled: Camera | undefined;
    const resolution = () => {
      const side = Math.max(frame.width,frame.height,1);
      const native = Math.min(window.devicePixelRatio || 1, android ? 1 : 2, (android ? 1920 : 4096) / side);
      const ratio = android ? Math.min(native, 1280 / side) : motion?.matches ? native : Math.min(native, 1920 / side);
      const w = Math.round(frame.width*ratio), h = Math.round(frame.height*ratio);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx!.setTransform(ratio,0,0,ratio,0,0);
      if (ratio === native) {
        if (labels.width) releaseCanvas(labels);
        labeled = undefined;
        return ctx;
      }
      if (labeled === camera) return null;
      const layer = labels.getContext("2d");
      if (!layer) return ctx;
      const lw = Math.round(frame.width*native), lh = Math.round(frame.height*native);
      if (labels.width !== lw) labels.width = lw;
      if (labels.height !== lh) labels.height = lh;
      layer.setTransform(native,0,0,native,0,0);
      layer.clearRect(0,0,frame.width,frame.height);
      labeled = camera;
      return layer;
    };
    function draw(now: number) {
      request = 0;
      // Coalesce rapid input without dropping the last requested camera position.
      if (android && last !== null && now - last < minFrameMs) return schedule();
      const demandDriven = android || motion?.matches;
      const elapsed = last && !demandDriven ? clamp(now-last,0,50) : 0;
      time += elapsed / 1000;
      const idle = !demandDriven && !inside && !pointers.size && hover === null && !settings.trace && settings.scope !== "home";
      if (animation) {
        const t = clamp((now - animation.start) / animation.duration,0,1);
        camera = interpolate(animation.from, animation.to, t*t*(3-2*t));
        if (t === 1) animation = null;
      } else if (idle) camera.yaw += elapsed * .000047;
      last = now;
      const labelLayer = resolution();
      dots = paintCone(ctx!,atlas,cone,{ ...frame,...settings, camera, time, hover, android, primary: settings.scope === "primary" },labelLayer,sprites);
      if (animation || !demandDriven) schedule();
    }
    const fly = (to: Camera, duration = 580) => {
      highlight();
      if (motion?.matches || !duration) { camera = to; animation = null; }
      else animation = { from: camera, to, start: performance.now(), duration };
      schedule();
    };
    const fit = (duration?: number) => {
      const { trace, scope, lit, taught } = settings;
      const ids = trace ? [...trace.active] : scope === "home" ? [...lit.keys(), ...taught?.keys() ?? []] : [];
      fly(ids.length ? framePath(cone,frame,ids,camera.yaw,trace?.selected ?? null)
        : frameCone(cone,frame,scope === "primary",camera.yaw), duration);
    };
    const resize = () => {
      const bar = canvas.closest(".star-atlas")?.querySelector<HTMLElement>(".star-atlas-controls");
      frame.inset = bar && getComputedStyle(bar).position === "absolute" ? bar.offsetHeight : 0;
      frame.width = canvas.clientWidth; frame.height = canvas.clientHeight;
      previous = undefined;
      fit(0);
    };
    const zoom = (factor: number, x = frame.width/2, y = (frame.height-frame.inset)/2, duration = 180) => {
      const base = animation?.to ?? camera;
      const scale = clamp(base.scale * factor, frameCone(cone,frame,false).scale*.65, Math.max(5,frame.height/170));
      fly({ ...base, scale, x: x+(base.x-x)*scale/base.scale, y: y+(base.y-y)*scale/base.scale },duration);
    };
    controlsRef.current = {
      zoom: factor => zoom(factor), reset: () => { previous = undefined; fit(); },
      update(next) {
        labeled = undefined;
        const old = settings;
        settings = next;
        if (old.trace !== next.trace || old.scope !== next.scope) {
          if (!old.trace && next.trace) previous = animation?.to ?? camera;
          if (!next.trace && previous && old.scope === next.scope) fly(previous);
          else fit();
          if (!next.trace) previous = undefined;
        } else if (old.domain !== next.domain) highlight();
        schedule();
      },
    };
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX-r.left, y: e.clientY-r.top };
    };
    const nearest = (e: PointerEvent) => {
      const { x,y } = local(e);
      let best: Projected | undefined, distance = e.pointerType === "touch" ? 22 : 10;
      for (const p of dots) {
        const d = Math.hypot(p.x-x,p.y-y);
        if (d <= distance) { best = p; distance = d; }
      }
      return best;
    };
    const enter = () => { inside = true; if (!android) schedule(); };
    const leave = () => { inside = false; highlight(); if (!android) schedule(); };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,local(e)); highlight();
      moved = pointers.size > 1 ? 10 : 0;
    };
    const move = (e: PointerEvent) => {
      const prior = pointers.get(e.pointerId);
      if (!prior) return highlight(!animation ? nearest(e) : undefined);
      const p = local(e);
      pointers.set(e.pointerId,p);
      const dx = p.x-prior.x, dy = p.y-prior.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 2) {
        const q = [...pointers.values()].find(point => point !== p)!;
        const before = Math.hypot(q.x-prior.x,q.y-prior.y);
        if (before > 2) zoom(Math.hypot(q.x-p.x,q.y-p.y)/before,(q.x+p.x)/2,(q.y+p.y)/2,0);
      } else if (moved > 4) {
        animation = null;
        camera = orbit(camera,dx,dy);
        schedule();
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      if (!pointers.size && e.type === "pointerup" && moved < 7) pick(nearest(e)?.i ?? null);
      schedule();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      zoom(Math.exp(-e.deltaY*.0016),p.x,p.y);
    };
    const focus = () => {
      if (!dots.length || !canvas.matches(":focus-visible")) return;
      const middle = frame.width/2, y = (frame.height-frame.inset)/2;
      const score = (p: Projected) => Math.hypot(p.x-middle,p.y-y);
      highlight(dots.find(p => p.i === settings.trace?.selected) ?? dots.reduce((a,b) => score(a)<score(b) ? a : b));
    };
    const blur = () => highlight();
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if ((e.key === "Enter" || e.key === " ") && hover !== null) { e.preventDefault(); pick(hover); return; }
      const dir = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowRight:[1,0], ArrowLeft:[-1,0] }[e.key];
      if (!dir) return;
      e.preventDefault();
      const start = dots.find(p => p.i === hover);
      if (!start) return focus();
      let best: Projected | undefined, distance = Infinity;
      for (const p of dots) {
        const dx = p.x-start.x, dy = p.y-start.y;
        const ahead = dx*dir[0] + dy*dir[1], aside = Math.abs(dx*dir[1] - dy*dir[0]);
        if (ahead <= 1 || aside > ahead*1.8 || ahead+aside*1.7 >= distance) continue;
        best = p; distance = ahead + aside*1.7;
      }
      if (best) {
        animation = null;
        const x = clamp(best.x,26,frame.width-26), y = clamp(best.y,26,frame.height-frame.inset-26);
        camera = { ...camera, x: camera.x+x-best.x, y: camera.y+y-best.y };
        highlight({ ...best,x,y });
      } else if (dir[1] > 0) canvas.closest(".star-atlas")?.querySelector<HTMLButtonElement>(".star-atlas-controls button")?.focus();
    };
    const motionChanged = () => {
      last = null;
      if (motion?.matches && animation) {
        camera = animation.to;
        animation = null;
      }
      schedule();
    };
    const visibility = () => {
      last = null;
      if (document.hidden) { cancelAnimationFrame(request); request = 0; }
      else schedule();
    };
    const events = new AbortController(), signal = events.signal;
    canvas.addEventListener("pointerenter",enter,{ signal });
    canvas.addEventListener("pointerleave",leave,{ signal });
    canvas.addEventListener("pointerdown",down,{ signal });
    canvas.addEventListener("pointermove",move,{ signal });
    canvas.addEventListener("pointerup",up,{ signal });
    canvas.addEventListener("pointercancel",up,{ signal });
    canvas.addEventListener("lostpointercapture",up,{ signal });
    canvas.addEventListener("wheel",wheel,{ passive: false,signal });
    canvas.addEventListener("keydown",key,{ signal });
    canvas.addEventListener("focus",focus,{ signal });
    canvas.addEventListener("blur",blur,{ signal });
    canvas.addEventListener("contextrestored",resize,{ signal });
    labels.addEventListener("contextrestored",resize,{ signal });
    document.addEventListener("visibilitychange",visibility,{ signal });
    motion?.addEventListener?.("change",motionChanged,{ signal });
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => {
      observer.disconnect(); events.abort(); cancelAnimationFrame(request);
      controlsRef.current = null; releaseCanvas(canvas); releaseCanvas(labels);
      sprites?.release();
    };
  }, [atlas, canvasRef, cone, controlsRef]);
  useLayoutEffect(() => { controlsRef.current?.update(props); });
  useLayoutEffect(() => {
    if (!tip || !tooltip.current || !canvasRef.current) return;
    const el = tooltip.current, canvas = canvasRef.current;
    const right = canvas.clientWidth - (props.trace && canvas.clientWidth > 680 ? 390 : 10);
    el.style.left = Math.max(10,tip.x + el.offsetWidth + 18 > right ? tip.x-el.offsetWidth-18 : tip.x+18) + "px";
    el.style.top = clamp(tip.y-el.offsetHeight/2,8,canvas.clientHeight-el.offsetHeight-74) + "px";
  },[tip, canvasRef, props.trace]);
  const node = tip && atlas.curriculum!.nodes[tip.i];
  return <>
    <canvas ref={canvasRef} className="star-atlas-sky" role="img" tabIndex={0}
      aria-label={locale === "zh-CN" ? `知识图谱，共 ${atlas.stars.length} 个知识点，使用方向键探索，按回车查看` : `Explore ${atlas.stars.length} topics using the arrow keys and Enter`} />
    <canvas ref={overlay} className="cone-labels" width={0} height={0} aria-hidden="true" />
    {node && <div className="cone-tooltip" role="tooltip" ref={tooltip}>
      <small>{atlas.curriculum!.id === "cn" ? node.stage : tr("{{v0}} 岁", { v0: node.stage })} · {node.field}</small>
      <strong>{node.name}</strong><p>{node.task}</p>
    </div>}
  </>;
}
