import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { releaseCanvas } from "../../release-canvas";
import type { Atlas } from "./atlas-model";
import { clamp, constrainCamera, frameCone, framePath, layoutCone, morphAround, orbit, viewport, zoomAround, zoomSelection, type Camera, type Frame, type Point, type Scope } from "./cone-layout";
import { createConeBuffer, createConeSprites, paintCone, type ConeScene } from "./paint-atlas";
import type { Projected } from "./cone-labels";

type Settings = Pick<ConeScene, "lit" | "taught" | "trace" | "domain" | "courseMarks"> & { scope: Scope };
export type ConeControls = {
  zoom: (factor: number) => void;
  reset: () => void;
  update: (settings: Settings) => void;
};

type Gesture =
  | { kind: "idle" | "post-pinch" }
  | { kind: "pending-tap"; id: number; down: Point; threshold: number }
  | { kind: "orbit"; id: number }
  | { kind: "pinch"; pinchIds: [number,number]; center: Point; span: number };

type Flight = { from: Camera; to: Camera; start: number; duration: number; zoom: boolean };
type ZoomLimit = "min" | "max" | null;
const mix = (a: number,b: number,t: number) => t === 1 ? b : a + (b-a)*t;
function progress(flight: Flight, now: number) {
  const t = clamp((now-flight.start)/flight.duration,0,1);
  return flight.zoom ? 1-(1-t)**3 : t*t*(3-2*t);
}
const distance = (a: Point,b: Point) => Math.hypot(a.x-b.x,a.y-b.y);
const midpoint = (a: Point,b: Point) => ({ x:(a.x+b.x)/2, y:(a.y+b.y)/2 });

/** React owns the selection and filters. The camera and picking share the last
 * painted projection, without a React render for each frame or pointer event. */
export function ConeSky({ atlas, canvasRef, controlsRef, onPick, onZoomLimit, ...props }: Settings & {
  atlas: Atlas; canvasRef: RefObject<HTMLCanvasElement | null>; controlsRef: RefObject<ConeControls | null>;
  onZoomLimit?: (limit: ZoomLimit) => void;
  onPick: (index: number | null) => void;
}) {
  const locale = useLocale();
  const cone = useMemo(() => layoutCone(atlas), [atlas]);
  const [tip, setTip] = useState<Projected | null>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const pick = useEffectEvent(onPick);
  const reportLimit = useEffectEvent((limit: ZoomLimit) => onZoomLimit?.(limit));
  const initial = useEffectEvent(() => props);
  const currentLocale = useEffectEvent(() => locale);
  useLayoutEffect(() => {
    const canvas = canvasRef.current!, ctx = canvas.getContext("2d");
    const labels = overlay.current!;
    if (!ctx) return () => { releaseCanvas(canvas); releaseCanvas(labels); };
    const android = document.documentElement.dataset.runtimePlatform === "android";
    const sprites = android ? createConeSprites() : undefined;
    const minFrameMs = 33;
    let settings = initial();
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const pointers = new Map<number,Point>();
    let lastContact = 0;
    let gesture: Gesture = { kind:"idle" };
    const frame: Frame = { width: 0, height: 0, inset: 0 };
    const buffer = createConeBuffer(cone);
    let dots: Projected[] = [];
    let camera = frameCone(cone,frame,false);
    let previous: { view: Camera; manual: boolean } | undefined;
    let animation: Flight | null = null, layoutAnim: Flight | null = null;
    let manual = false, limit: ZoomLimit | undefined;
    let language = currentLocale();
    let minScale = 0, maxScale = 5;
    let pickable = cone.points;
    let request = 0, last: number | null = null, time = 0, inside = false;
    let hover: number | null = null, hoverPoint: Point | undefined;
    let dirty = false;
    const schedule = (paint = true) => {
      dirty ||= paint;
      if (!request && !document.hidden && frame.width && frame.height) request = requestAnimationFrame(draw);
    };
    const highlight = (p?: Projected, redraw = true) => {
      hoverPoint = undefined;
      if (hover === (p?.i ?? null)) return;
      hover = p?.i ?? null;
      canvas.style.cursor = p ? "pointer" : "";
      setTip(p ? { ...p } : null);
      if (redraw) schedule();
    };
    // Cache sharper labels until the framing changes (idle yaw preserves the guides).
    let labeled: Camera | undefined;
    const resolution = (skipLabels: boolean) => {
      const side = Math.max(frame.width,frame.height,1);
      const native = Math.min(window.devicePixelRatio || 1, 2, (android ? 1920 : 4096) / side);
      const ratio = android ? native : motion?.matches ? native : Math.min(native, 1920 / side);
      const w = Math.round(frame.width*ratio), h = Math.round(frame.height*ratio);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx!.setTransform(ratio,0,0,ratio,0,0);
      if (skipLabels) {
        if (labeled) labels.getContext("2d")?.clearRect(0,0,frame.width,frame.height);
        labeled = undefined;
        return null;
      }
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
    const updateLimit = () => {
      const scale = animation?.zoom ? animation.to.scale : camera.scale;
      const next = scale <= minScale+1e-6 ? "min" : scale >= maxScale-1e-6 ? "max" : null;
      if (limit !== next) { limit = next; reportLimit(next); }
    };
    const measureZoom = () => {
      const stack = canvas.parentElement?.querySelector<HTMLElement>(".star-atlas-zoom");
      frame.zoom = settings.trace && stack?.offsetWidth ? {
        left:stack.offsetLeft-8, right:stack.offsetLeft+stack.offsetWidth+8,
        top:stack.offsetTop-8, bottom:stack.offsetTop+stack.offsetHeight+8,
      } : undefined;
    };
    const refreshBounds = () => {
      const { trace, scope, domain } = settings;
      measureZoom();
      minScale = frameCone(cone,frame,false).scale*.4;
      maxScale = Math.max(5,frame.height/170);
      pickable = trace ? Array.from(trace.active,i => cone.points[i]) : cone.points.filter(p =>
        (scope !== "primary" || !atlas.stars[p.i].ring) && (domain === null || domain === p.domain));
    };
    const eligible = (p: Projected) => !settings.trace || settings.trace.active.has(p.i);
    const nearest = (point: Point, touch: boolean) => {
      // Dots are painted back to front. Only an exact distance tie favors
      // the foreground. Hover styling must never feed back into picking.
      let best: Projected | undefined, squared = (touch ? 22 : 12) ** 2;
      for (const p of dots) {
        if (!eligible(p)) continue;
        const d = (p.x-point.x)**2 + (p.y-point.y)**2;
        if (d <= squared) { best = p; squared = d; }
      }
      if (squared <= 4**2) return best;
      const pad = touch ? 4 : 1;
      for (const { i,x,y,w,h } of buffer.labels) {
        if (point.x >= x-pad && point.x <= x+w+pad && point.y >= y-pad && point.y <= y+h+pad
          && eligible(buffer.points[i])) return buffer.points[i];
      }
      return best;
    };

    // The view and the structure start together, but only the view can be
    // interrupted by input. The DAG always reaches its new lift and stretch.
    function advance(now: number) {
      let { lift,stretch } = camera;
      if (animation) {
        const { from,to } = animation, t = progress(animation,now);
        camera = { ...from, x:mix(from.x,to.x,t), y:mix(from.y,to.y,t),
          scale:mix(from.scale,to.scale,t), pitch:mix(from.pitch,to.pitch,t), yaw:mix(from.yaw,to.yaw,t) };
        if (t === 1) animation = null;
      }
      if (layoutAnim) {
        const { from,to } = layoutAnim, t = progress(layoutAnim,now);
        lift = mix(from.lift,to.lift,t);
        stretch = mix(from.stretch,to.stretch,t);
        if (t === 1) layoutAnim = null;
      }
      if (camera.lift !== lift || camera.stretch !== stretch) {
        const anchor = manual && settings.trace ? cone.points[settings.trace.selected] : undefined;
        camera = morphAround(camera,lift,stretch,anchor,frame);
      }
    }
    function draw(now: number) {
      request = 0;
      if (android && last !== null && now - last < minFrameMs) return schedule(false);
      const demandDriven = android || motion?.matches;
      const elapsed = last !== null && !demandDriven ? clamp(now-last,0,50) : 0;
      time += elapsed / 1000;
      if (hoverPoint) {
        const before = hover;
        highlight(nearest(hoverPoint,false),false);
        if (!dirty && hover === before && demandDriven) return;
      }
      dirty = false;
      if (gesture.kind === "pinch") applyPinch(gesture);
      if (animation || layoutAnim) advance(now);
      else if (!demandDriven && !inside && !pointers.size && hover === null && !settings.trace && settings.scope !== "home") {
        camera.yaw += elapsed * .000047;
      }
      if (manual) camera = constrainCamera(camera,frame,pickable,!!settings.trace);
      updateLimit();
      last = now;
      const moving = !!animation || !!layoutAnim || gesture.kind === "orbit" || gesture.kind === "pinch";
      const labelLayer = resolution(android && moving);
      dots = paintCone(ctx!,atlas,cone,{ ...frame,...settings, camera, time, hover, android, moving,
        primary: settings.scope === "primary" },labelLayer,sprites,buffer);
      if (animation || layoutAnim || !demandDriven) schedule();
    }
    const fit = (yaw: number, reset = false) => {
      const { trace, scope, domain, lit, taught } = settings;
      if (trace) return framePath(cone,frame,[...trace.active],yaw,trace.selected);
      const learned = scope === "home" ? pickable.filter(p => lit.has(p.i) || taught?.has(p.i)) : [];
      const group = learned.length ? learned : domain !== null ? pickable : [];
      if (group.length) return framePath(cone,frame,group.map(p => p.i),yaw,null);
      const turn = 2*Math.PI;
      return frameCone(cone,frame,scope === "primary",reset ? turn*Math.round(yaw/turn) : yaw);
    };
    const fly = (to: Camera, zoom = false, duration = android ? 190 : 580) => {
      highlight();
      manual = zoom;
      const now = performance.now();
      // Wheel events can arrive just before rAF with a newer timestamp than
      // that frame. Let continuous input advance at least from the last paint.
      const start = zoom && last !== null ? clamp(last,now-16,now) : now;
      animation = { from:camera, to, start, duration, zoom };
      if (!zoom) layoutAnim = camera.lift !== to.lift || camera.stretch !== to.stretch ? animation : null;
      if (motion?.matches) advance(Infinity);
      updateLimit();
      schedule();
    };
    const resize = () => {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const sameLayout = (width <= 680) === (frame.width <= 680);
      if (!width || !height || (frame.width && sameLayout && Math.abs(width-frame.width) <= 2 && Math.abs(height-frame.height) <= 2)) return;
      const old = { ...frame };
      const bar = canvas.closest(".star-atlas")?.querySelector<HTMLElement>(".star-atlas-controls");
      frame.inset = bar && getComputedStyle(bar).position === "absolute" ? bar.offsetHeight : 0;
      frame.width = width; frame.height = height;
      refreshBounds();
      const reframe = (view: Camera, selected: boolean) => {
        const before = viewport(old,selected), after = viewport(frame,selected);
        const ratio = frameCone(cone,frame,false).scale / frameCone(cone,old,false).scale;
        return zoomAround(view,clamp(view.scale*ratio,minScale,maxScale),
          { x:(before.left+before.right)/2, y:before.bottom/2 },{ x:(after.left+after.right)/2, y:after.bottom/2 });
      };
      if (previous) previous.view = reframe(previous.view,false);
      if (manual) {
        camera = reframe(camera,!!settings.trace);
        const target = fit(camera.yaw);
        const anchor = settings.trace ? cone.points[settings.trace.selected] : undefined;
        camera = morphAround(camera,target.lift,target.stretch,anchor,sameLayout ? undefined : frame);
      } else camera = fit(camera.yaw);
      animation = layoutAnim = null;
      highlight();
      if (labels.width) releaseCanvas(labels);
      labeled = undefined;
      schedule();
    };
    const takeView = () => {
      animation = null;
      manual = true;
      highlight();
    };
    const zoom = (factor: number, anchor?: Point) => {
      const base = animation?.zoom ? animation.to : camera;
      const scale = clamp(base.scale*factor,minScale,maxScale);
      if (Math.abs(scale-base.scale) < 1e-6) return;
      const target = !anchor && settings.trace
        ? zoomSelection({ ...base,lift:camera.lift,stretch:camera.stretch },scale,frame,cone.points[settings.trace.selected],pickable)
        : zoomAround(base,scale,anchor ?? { x:frame.width/2, y:(frame.height-frame.inset)/2 });
      fly(target,true,anchor ? 96 : 180);
    };
    controlsRef.current = {
      zoom: factor => zoom(factor),
      reset: () => fly(fit(camera.yaw,true)),
      update(next) {
        const old = settings;
        settings = next;
        const localeChanged = language !== currentLocale();
        if (localeChanged) { language = currentLocale(); labeled = undefined; }
        if (old.trace !== next.trace || old.scope !== next.scope) {
          refreshBounds();
          if (!old.trace && next.trace) {
            // A new pick can arrive before the return flight has landed.
            const overview = animation && !animation.zoom ? animation.to : camera;
            previous = { view:{ ...overview, lift:0, stretch:layoutAnim?.to.stretch ?? overview.stretch }, manual };
          }
          if (!next.trace && previous && old.scope === next.scope) {
            const { view } = previous;
            const turn = 2*Math.PI;
            fly({ ...view, yaw:view.yaw + turn*Math.round((camera.yaw-view.yaw)/turn) });
            manual = previous.manual;
          } else fly(fit(camera.yaw));
          if (!next.trace) previous = undefined;
        } else if (old.domain !== next.domain) {
          refreshBounds();
          highlight();
          if (!next.trace && (next.scope === "home" || manual || animation || old.domain !== null)) fly(fit(camera.yaw));
        } else if (old.lit !== next.lit || old.taught !== next.taught) {
          // Progress may arrive after a deep link has already opened the card.
          measureZoom();
          labeled = undefined;
        } else if (!localeChanged && old.courseMarks === next.courseMarks) return;
        schedule();
      },
    };
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x:e.clientX-r.left, y:e.clientY-r.top };
    };
    const enter = () => { inside = true; };
    const leave = () => { inside = false; highlight(); };
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const now = performance.now();
      // A fresh primary touch after silence can recover a missing terminal
      // event. Extra fingers in the current sequence still stay quarantined.
      if (gesture.kind === "post-pinch" && e.pointerType === "touch" && e.isPrimary !== false && now-lastContact > 1500) {
        pointers.clear();
        gesture = { kind:"idle" };
      }
      lastContact = now;
      const p = local(e);
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,p);
      highlight();
      if (gesture.kind === "idle") {
        gesture = { kind:"pending-tap", id:e.pointerId, down:p, threshold:e.pointerType === "touch" ? 8 : 5 };
      } else if (gesture.kind === "pending-tap" || gesture.kind === "orbit") {
        const first = pointers.get(gesture.id)!;
        gesture = { kind:"pinch", pinchIds:[gesture.id,e.pointerId], center:midpoint(first,p), span:distance(first,p) };
        schedule();
      }
      // Track extra contacts solely so cooldown lasts until the final lift.
    };
    // Sample both contacts together. A parallel translation must not zoom,
    // even when the first move event alone would hit a scale limit.
    function applyPinch(state: Extract<Gesture,{ kind:"pinch" }>) {
      const [a,b] = state.pinchIds;
      const p = pointers.get(a)!, q = pointers.get(b)!;
      const center = midpoint(p,q), span = distance(p,q);
      if (center.x === state.center.x && center.y === state.center.y && span === state.span) return;
      takeView();
      const ratio = state.span > 2 && span > 2 ? span/state.span : 1;
      camera = zoomAround(camera,clamp(camera.scale*ratio,minScale,maxScale),state.center,center);
      state.center = center;
      state.span = span;
    }
    const move = (e: PointerEvent) => {
      const prior = pointers.get(e.pointerId);
      if (!prior) {
        if (gesture.kind === "idle" && !animation && !layoutAnim && (e.pointerType === "mouse" || e.pointerType === "pen")) {
          hoverPoint = local(e);
          schedule(false);
        }
        return;
      }
      lastContact = performance.now();
      if (gesture.kind === "post-pinch" || gesture.kind === "idle") return;
      if (gesture.kind === "pinch" && !gesture.pinchIds.includes(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId,p);
      if (gesture.kind === "pinch") return schedule();
      let from = prior;
      if (gesture.kind === "pending-tap") {
        if (distance(p,gesture.down) < gesture.threshold) return;
        from = gesture.down;
        gesture = { kind:"orbit", id:e.pointerId };
        takeView();
      }
      camera = orbit(camera,p.x-from.x,p.y-from.y);
      schedule();
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      lastContact = performance.now();
      const state = gesture;
      const endedPinch = state.kind === "pinch" && state.pinchIds.includes(e.pointerId);
      if (endedPinch) {
        if (e.type === "pointerup") pointers.set(e.pointerId,local(e));
        applyPinch(state);
      }
      pointers.delete(e.pointerId);
      if (!pointers.size) gesture = { kind:"idle" };
      else if (endedPinch) gesture = { kind:"post-pinch" };
      if (endedPinch || state.kind === "orbit") schedule();
      if (state.kind === "pending-tap" && e.type === "pointerup") {
        const p = local(e);
        if (distance(p,state.down) < state.threshold) pick(nearest(p,e.pointerType === "touch")?.i ?? null);
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (pointers.size) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? frame.height : 1;
      const pixels = clamp(e.deltaY*unit,-320,320);
      if (pixels) zoom(Math.exp(-pixels*.0016),local(e));
    };
    const focus = () => {
      if (pointers.size || !dots.length || !canvas.matches(":focus-visible")) return;
      const middle = frame.width/2, y = (frame.height-frame.inset)/2;
      const score = (p: Projected) => Math.hypot(p.x-middle,p.y-y);
      highlight(settings.trace ? dots.find(p => p.i === settings.trace?.selected) : dots.reduce((a,b) => score(a)<score(b) ? a : b));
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
        if (!eligible(p)) continue;
        const dx = p.x-start.x, dy = p.y-start.y;
        const ahead = dx*dir[0] + dy*dir[1], aside = Math.abs(dx*dir[1] - dy*dir[0]);
        if (ahead <= 1 || aside > ahead*1.8 || ahead+aside*1.7 >= distance) continue;
        best = p; distance = ahead + aside*1.7;
      }
      if (best) {
        takeView();
        const x = clamp(best.x,26,frame.width-26), y = clamp(best.y,26,frame.height-frame.inset-26);
        camera = { ...camera, x: camera.x+x-best.x, y: camera.y+y-best.y };
        highlight({ ...best,x,y });
      } else if (dir[1] > 0) canvas.closest(".star-atlas")?.querySelector<HTMLButtonElement>(".star-atlas-controls button")?.focus();
    };
    const redraw = () => { labeled = undefined; last = null; schedule(); };
    const motionChanged = () => {
      if (motion?.matches) advance(Infinity);
      redraw();
    };
    const cancelGesture = () => {
      pointers.clear();
      gesture = { kind:"idle" };
      leave();
      schedule();
    };
    const visibility = () => {
      last = null;
      if (document.hidden) { cancelGesture(); cancelAnimationFrame(request); request = 0; }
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
    canvas.addEventListener("contextrestored",redraw,{ signal });
    labels.addEventListener("contextrestored",redraw,{ signal });
    window.addEventListener("blur",cancelGesture,{ signal });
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
