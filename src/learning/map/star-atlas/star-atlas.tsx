import { localizedCatalog, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Scan } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import {
  courseLink, embeddedCoursePackArchiveUrl, fetchCoursePackCatalog, getEmbeddedCoursePackCatalog,
  mergePublishedCoursePacks, selectLatestCoursePacks, supportsCoursePackPlayer, supportsGuestPreview,
  type CoursePackCatalog, type CoursePackCatalogEntry,
} from "../../course-pack/course-pack-catalog";
import { listInstalledCoursePacks } from "../../course-pack/course-pack-store";
import { listCoursePackLearningInstances } from "../../learning-session-store";
import { isAndroidRuntime } from "../../oll/board-chrome-insets";
import type { LearningMapTaught, LearningMapTopic } from "../../history/history-api";
import { releaseCanvas } from "../../release-canvas";
import { domainLabel, resolveTopicId, topicLabel } from "../taxonomy-labels";
import { recommendedPrompt, topicPrompts, usePromptBank } from "../topic-prompts";
import { buildAtlas, fitCircle, fitView, frameLevel, placeTopics, starIndex, traceRoots, type Atlas, type View } from "./atlas-model";
import { ConeSky, type ConeControls } from "./cone-sky";
import { CurriculumCard, CurriculumKey, DomainLegend } from "./curriculum";
import { AtlasControls, AtlasGuide } from "./atlas-controls";
import { courseStars } from "./course-marks";
import { loadSky } from "./galaxy-light";
import { igniteDuration, paintAtlas, RING_NAMES, STAGE_TITLE, stageReach, starReach, toScreen, toWorld } from "./paint-atlas";
import { StarPortrait } from "./star-portrait";
import "./star-atlas.css";

const historyChart = buildAtlas();
type Destination = "primary" | "all" | "home" | number;

async function archiveAvailable(entry: CoursePackCatalogEntry, embedded: boolean, guest: boolean, signal: AbortSignal) {
  // The player always uses the packaged asset for embedded lessons on Android.
  if (!guest && (!embedded || !(import.meta.env.MODE === "android" || isAndroidRuntime()))) {
    const installed = await listInstalledCoursePacks();
    if (installed.some(pack => pack.identity === `${entry.packId}@${entry.version}`
      && pack.archiveSha256 === entry.archiveSha256)) return true;
  }
  if (signal.aborted) return false;
  // Android intercepts GET only. Cancel the body if the asset loader ignores Range.
  const response = embedded
    ? await fetch(embeddedCoursePackArchiveUrl(entry.packId, entry.version), {
      method: "GET", headers: { Range: "bytes=0-0" }, signal, cache: "no-store",
    })
    : await fetch(entry.archiveUrl, { method: "HEAD", signal, cache: "no-store" });
  void response.body?.cancel().catch(() => {});
  return (response.status === 200 || response.status === 206)
    && response.headers.get("content-length") !== "0"
    && !response.headers.get("content-type")?.includes("text/html");
}

// Share successful lookups only for this atlas visit. Failed catalogs and probes
// get another chance the next time the learner selects a linked star.
function createStarCourseLookup() {
  let published: CoursePackCatalog | null = null;
  const verified = new Set<string>();
  return async (packId: string, guest: boolean, signal: AbortSignal) => {
    const [embedded, catalog] = await Promise.all([
      getEmbeddedCoursePackCatalog(signal),
      published ?? fetchCoursePackCatalog(signal).catch(() => null),
    ]);
    if (signal.aborted) return;
    published = catalog;
    const local = embedded?.packs ?? [];
    const available = catalog ? mergePublishedCoursePacks(catalog.packs, local).packs
      : selectLatestCoursePacks(local);
    const entry = available.find(pack => pack.packId === packId);
    if (!entry?.recommended || !supportsCoursePackPlayer(entry.minimumPlayerVersion)) return;
    const bundled = local.includes(entry);
    if (guest && !bundled && !supportsGuestPreview(entry)) return;
    const key = `${guest}:${bundled}:${entry.archiveUrl}:${entry.archiveSha256}`;
    if (!verified.has(key)) {
      const ready = await archiveAvailable(entry, bundled, guest, signal).catch(() => false);
      if (signal.aborted) return;
      if (!ready) {
        published = null;
        return;
      }
      verified.add(key);
    }
    return entry;
  };
}

function StarCourse({ packId, lookup, review, guest }: {
  packId: string; lookup: ReturnType<typeof createStarCourseLookup>; review: boolean; guest: boolean;
}) {
  const [course, setCourse] = useState<CoursePackCatalogEntry | null>();
  useEffect(() => {
    const controller = new AbortController();
    void lookup(packId, guest, controller.signal).then(entry => {
      if (!controller.signal.aborted) setCourse(entry ?? null);
    });
    return () => controller.abort();
  }, [guest, lookup, packId]);
  const instance = useMemo(() => course && !guest ? listCoursePackLearningInstances(course)[0]?.id : null, [course, guest]);
  if (course === null) return <p className="star-atlas-note" role="status">{tr("这节课暂时无法打开")}</p>;
  if (!course) return <p className="star-atlas-note" role="status">{tr("Loading…")}</p>;
  const target = `${courseLink(course)}&title=${encodeURIComponent(tr(course.title))}`
    + (guest ? "" : "&mode=learn") + (instance ? `&instance=${encodeURIComponent(instance)}` : "");
  return <>
    <span className="star-atlas-state star-atlas-ready">{review ? tr("关联复习") : tr("精品课就绪")}</span>
    <Link className="star-atlas-course" to={target}>
      {review ? tr("回顾相关精品课 →") : tr("观看互动精品课 →")}
    </Link>
  </>;
}

/** The room the title and the tally take from the two upper corners of the sky, with a little air. */
function headingReach(canvas: HTMLCanvasElement | null): [number, number] {
  const page = canvas?.closest(".star-atlas"), sky = canvas?.getBoundingClientRect();
  const title = page?.querySelector(".atlas-guide") ?? page?.querySelector(".star-atlas-title"), tally = page?.querySelector(".star-atlas-tally, .star-atlas-invite");
  if (!sky?.width) return [0, 0];
  return [title ? title.getBoundingClientRect().right - sky.left + 12 : 0, tally ? sky.right - tally.getBoundingClientRect().left + 12 : 0];
}
const noTaughtTopics: LearningMapTaught[] = [];
const STATE_TEXT = localizedCatalog({ explored: "已探索", practising: "正在破印", "did-it": "做出来过" } as const);
const FRAME_TEXT = localizedCatalog(["", "练过两天，多了一圈星环", "练过三天以上，星环开始转动", "练过五天以上，星环长出花框"]);
const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

function CurriculumProgress({ record, name, guest }: {
  record: LearningMapTopic; name: string; guest: boolean;
}) {
  // History may provide just the ID. Keep the original ID for evidence links,
  // but use a readable label, especially for two lessons on the same star.
  const label = record.topic_id.startsWith("cn:math:") ? topicLabel(record.topic_id, name) : name;
  return <div className="catalog-progress">
    <span className={`star-atlas-state is-${record.state}`}>{STATE_TEXT[record.state]}</span>
    {label !== name && <span>{label}</span>}
    <dl>
      <dt>{tr("听过的讲解")}</dt><dd>{record.evidence.played_beats} {tr("段")}</dd>
      <dt>{tr("练习作答")}</dt><dd>{record.evidence.task_attempts} {tr("次")}</dd>
    </dl>
    {!guest && <Link className="star-atlas-evidence" to={`/records?${new URLSearchParams({ topic: record.topic_id, name: label })}`}>
      {tr("查看这颗星的学习依据 →")}
    </Link>}
  </div>;
}

/** The academy's star atlas. Exploring the map does not change the learner's evidence. */
export function StarAtlas({ topics, taught = noTaughtTopics, onAsk, guest = false, chart: atlas = historyChart }: {
  topics: LearningMapTopic[]; taught?: LearningMapTaught[]; guest?: boolean;
} & ({ chart: Atlas; onAsk: (draft: string) => void } | { chart?: never; onAsk?: (draft: string) => void })) {
  const locale = useLocale();
  const catalog = atlas.curriculum;
  const courses = useMemo(() => courseStars(atlas), [atlas]);
  const primary = useMemo(() => atlas.stars.filter(star => star.ring === 0), [atlas]);
  const scheduleDraw = useRef<() => void>(() => {});
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const placed = useMemo(() => placeTopics(atlas, topics, taught), [atlas, topics, taught]);
  const hasProgress = Boolean(placed.lit.size || placed.taught.size);
  const [params, setParams] = useSearchParams();
  const target = params.get("star");
  const selected = starIndex(atlas, catalog ? target ?? "" : resolveTopicId(target ?? "")) ?? null;
  const camera = useRef<ConeControls | null>(null);
  const [zoomLimit, setZoomLimit] = useState<"min" | "max" | null>(null);
  const [domain, setDomain] = useState<number | null>(null);
  const trace = useMemo(() => catalog && selected !== null ? traceRoots(atlas,selected) : null, [atlas,catalog,selected]);
  const opening: Destination = selected ?? (target === "all" || (catalog && target !== "primary") ? "all" : guest || !hasProgress || target === "primary" ? "primary" : "home");
  const [unveil, setUnveil] = useState(opening !== "home");
  const [scope, setScope] = useState<"primary" | "all" | undefined>(
    opening === "all" || (catalog && selected !== null) ? "all" : opening === "primary" || (guest && selected !== null) ? "primary" : undefined,
  );
  // Keep the filter on this history entry only. Back from a lesson restores
  // the search, while following a fresh atlas link starts with the normal sky.
  const { state: routeState } = useLocation();
  const findCourses = !catalog && routeState?.findCourses === true;
  const toggleCourses = () => setParams(params, {
    replace: true, preventScrollReset: true, state: { ...routeState, findCourses: !findCourses },
  });
  const prompts = usePromptBank(!catalog && !guest && Boolean(onAsk));
  // Everything the animation frame reads lives in one ref, so a frame never sees stale props.
  const live = useRef({ view: { x: 0, y: 0, k: 1 } as View, hover: null as number | null, selected, unveil, findCourses,
    destination: null as Destination | null, minZoom: 0.3,
    beforeInspection: null as View | Exclude<Destination, number> | null,
    placed, scope, cursor: false, inset: 0, heading: [0, 0] as [number, number], width: 0, height: 0, flight: null as null | { from: View; to: View; start: number; ms: number }, igniteFrom: null as number | null });
  const reduceMotion = useMemo(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useEffect(() => {
    if (catalog) return;
    Object.assign(live.current, { placed, selected, unveil, findCourses, scope, heading: headingReach(canvasRef.current) });
    scheduleDraw.current();
  }, [catalog, placed, selected, unveil, findCourses, scope, locale]);

  useEffect(() => {
    if (!card.current) return;
    card.current.scrollTop = 0;
    // A canvas tap leaves focus on the page body. Keep Escape and the TV
    // remote working in the card without interrupting native picker navigation.
    if ((catalog || live.current.beforeInspection !== null) && [document.body, canvasRef.current].includes(document.activeElement as HTMLElement & HTMLCanvasElement)) {
      card.current.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [selected,catalog]);

  // Back from a lesson should reopen the same star, without a history entry per pan or pick.
  const remember = (destination: Destination | null) => {
    if (typeof destination === "string") setScope(destination === "home" ? undefined : destination);
    const next = new URLSearchParams(params);
    if (catalog?.id === "marble") next.set("curriculum", "marble");
    if (destination === null || destination === "home") next.delete("star");
    else next.set("star", typeof destination === "number" ? atlas.stars[destination].id : destination);
    if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true, state: routeState });
  };
  const flyTo = (to: View, ms: number) => {
    const state = live.current;
    const still = state.view.k === to.k && Math.hypot(state.view.x - to.x, state.view.y - to.y) * to.k < 0.5;
    if (reduceMotion || !ms || still) { state.view = to; state.flight = null; }
    else state.flight = { from: { ...state.view }, to, start: performance.now(), ms };
    scheduleDraw.current();
  };
  // Frame stars in the part of the sky the floating controls leave open.
  const frameStars = (indices: number[], pad: number): View => {
    const { width, height, inset } = live.current, view = fitView(atlas, indices, width, height - inset, pad);
    return { ...view, y: view.y - inset / 2 / view.k };
  };
  // A whole stage, ring and all, in the same open part. On a wide screen the later stages fill the sides.
  const frameStage = (stage: number): View => {
    const { width, height, inset } = live.current, view = fitCircle(stageReach(atlas, stage), width, height - inset - STAGE_TITLE);
    return { ...view, y: (STAGE_TITLE - inset) / 2 / view.k };
  };
  const centerOn = (destination: Destination, ms: number, fromTap = false) => {
    const state = live.current;
    const { width, height } = state;
    if (typeof destination === "string") state.beforeInspection = null;
    state.destination = destination;
    state.hover = null;
    if (destination === "home") {
      const mine = [...state.placed.lit.keys(), ...state.placed.taught.keys()];
      return flyTo(frameStars(mine, 90), ms);
    }
    if (destination === "all") return flyTo(frameStage(2), ms);
    const area = frameStage(0);
    if (destination === "primary") return flyTo(area, ms);
    const star = atlas.stars[destination];
    // The selected star and its label need clear space below the tally, beside
    // the 330px card on a wide screen or above the bottom sheet on a phone.
    const sidePanel = width > 680;
    const clearWidth = sidePanel ? width - 402 : width;
    const bottom = sidePanel ? height - state.inset - 52 : height / 2 - 62;
    const top = Math.min(94, bottom);
    const label = topicLabel(star.id, star.id);
    const margin = Math.min(clearWidth / 2, Math.max(46, label.length * (locale === "zh-CN" ? 6.5 : 4) + 4));
    const [sx, sy] = toScreen(state, star.x, star.y);
    const k = fromTap ? state.view.k : Math.min(2.3, Math.max(1.5, area.k * 1.25));
    // Leave each axis alone if a tapped star is already in view.
    let x = fromTap && sx >= margin && sx <= clearWidth - margin ? sx : clearWidth / 2;
    const y = fromTap && sy >= top && sy <= bottom ? sy : (top + bottom) / 2;
    // On short screens the zoom buttons sit just above the sheet, at the right.
    if (!sidePanel && y + 48 > height / 2 - 64) x = Math.max(margin, Math.min(x, width - 146 - margin));
    flyTo({ x: (x - width / 2) / k - star.x, y: (y - height / 2) / k - star.y, k }, ms);
  };
  const inspect = (i: number, fromTap: boolean) => {
    const state = live.current;
    // Keep the original overview through a chain of taps, picks or prerequisites.
    // Named overviews refit on rotation. A manually positioned map returns exactly.
    state.beforeInspection ??= !state.flight && typeof state.destination === "string" ? state.destination : state.view;
    centerOn(i, fromTap ? 360 : 600, fromTap);
  };
  const dismiss = () => {
    remember(scope ?? null);
    const state = live.current;
    const previous = state.beforeInspection;
    if (previous === null) {
      // A bookmarked star was opened directly, with no earlier camera to restore.
      if (state.selected !== null) centerOn(scope ?? (guest || !hasProgress ? "primary" : "home"), 320);
      return;
    }
    state.beforeInspection = null;
    if (typeof previous === "string") return centerOn(previous, 320);
    state.destination = null;
    state.hover = null;
    flyTo(previous, 320);
  };
  const selectAtPointer = useEffectEvent((i: number | null) => {
    if (i === null) return dismiss();
    remember(i);
    inspect(i, true);
  });

  useEffect(() => {
    if (catalog) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return () => releaseCanvas(canvas);
    const state = live.current;
    const android = document.documentElement.dataset.runtimePlatform === "android";
    const demandDriven = android || reduceMotion;
    let frame: number | null = null;
    const schedule = () => {
      if (frame === null && !document.hidden && state.width && state.height) frame = requestAnimationFrame(draw);
    };
    const cancel = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const visibility = () => document.hidden ? cancel() : schedule();
    const resize = () => {
      const dpr = Math.min(android ? 1 : 2, window.devicePixelRatio || 1);
      const changed = state.width !== canvas.clientWidth || state.height !== canvas.clientHeight;
      state.width = canvas.clientWidth; state.height = canvas.clientHeight;
      const bar = canvas.closest(".star-atlas")?.querySelector<HTMLElement>(".star-atlas-controls");
      state.inset = bar && getComputedStyle(bar).position === "absolute" ? bar.offsetHeight : 0;
      state.heading = headingReach(canvas);
      if (changed) state.minZoom = Math.min(0.3, fitView(atlas, [], state.width, state.height, 60).k);
      const width = Math.round(state.width * dpr), height = Math.round(state.height * dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (changed && state.destination !== null) centerOn(state.destination, 0, typeof state.destination === "number");
      schedule();
    };
    const draw = (time: number) => {
      frame = null;
      if (document.hidden || !state.width || !state.height) return;
      if (state.flight) {
        const { from, to, start, ms } = state.flight;
        const p = Math.max(0, Math.min(1, (time - start) / ms)), e = ease(p);
        state.view = p >= 1 ? to : { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k * Math.pow(to.k / from.k, e) };
        if (p >= 1) state.flight = null;
      }
      if (state.igniteFrom !== null && time >= state.igniteFrom + igniteDuration(state.placed.lit.size)) state.igniteFrom = null;
      // Freeze ambient effects between interactions, independently of camera and ignition timing.
      paintAtlas(ctx, atlas, {
        view: state.view, width: state.width, height: state.height, time, reduceMotion: demandDriven,
        lit: state.placed.lit, taught: state.placed.taught, near: state.placed.near,
        courseMarks: courses, findCourses: state.findCourses,
        unveil: state.unveil, selected: state.selected, hover: state.hover, igniteFrom: state.igniteFrom,
        scope: state.scope, cursor: state.cursor, inset: state.inset, heading: state.heading,
      });
      const animated = state.placed.lit.size || state.placed.taught.size;
      if ((!demandDriven && animated) || state.flight || state.igniteFrom !== null) schedule();
    };
    scheduleDraw.current = schedule;
    resize();
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    canvas.addEventListener("contextrestored", resize);
    document.addEventListener("visibilitychange", visibility);
    // Opening: the whole sky, then the camera settles on the learner's stars as they ignite.
    const all = frameStage(2);
    state.view = { ...all, k: all.k * 0.8 };
    state.igniteFrom = reduceMotion || !state.placed.lit.size ? null : performance.now();
    centerOn(opening, opening === "home" ? 2400 : 0);
    const forget = loadSky(schedule);
    // The title is wider or narrower once its own typeface has loaded.
    void document.fonts?.ready.then(() => { state.heading = headingReach(canvas); scheduleDraw.current(); });
    return () => {
      scheduleDraw.current = () => {};
      forget();
      cancel();
      observer.disconnect();
      canvas.removeEventListener("contextrestored", resize);
      document.removeEventListener("visibilitychange", visibility);
      releaseCanvas(canvas);
    };
    // The opening runs once per mount; later changes reach the frame through `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Drag to pan, wheel or pinch to zoom, tap a star.
  useEffect(() => {
    if (catalog) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const state = live.current, pointers = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch: number | null = null;
    const local = (e: PointerEvent | WheelEvent) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    const nearest = (sx: number, sy: number) => {
      let best: number | null = null, bestDistance = Infinity;
      const visibility = { ...state.placed, view: state.view };
      atlas.stars.forEach((star, i) => {
        if (!state.unveil && !state.placed.lit.has(i) && !state.placed.taught.has(i) && !state.placed.near.has(i)) return;
        const [x, y] = toScreen(state, star.x, star.y);
        const d = (x - sx) ** 2 + (y - sy) ** 2;
        // Include the outer edge of a large frame without stealing a nearer star's tap.
        if (d < bestDistance && d < Math.max(24, starReach(visibility, i) + 4) ** 2) { bestDistance = d; best = i; }
      });
      return best;
    };
    const zoomAt = (sx: number, sy: number, factor: number) => {
      const [wx, wy] = toWorld(state, sx, sy), k = Math.max(state.minZoom, Math.min(5, state.view.k * factor));
      state.destination = null;
      state.view = { k, x: (sx - state.width / 2) / k - wx, y: (sy - state.height / 2) / k - wy };
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      state.cursor = false;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      if (state.flight) state.destination = null;
      state.flight = null;
      scheduleDraw.current();
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) {
        const [x, y] = local(e), hover = nearest(x, y);
        if (state.hover !== hover || state.cursor) {
          state.cursor = false;
          canvas.style.cursor = hover === null ? "" : "pointer";
          state.hover = hover; scheduleDraw.current();
        }
        return;
      }
      // Coalesce drag and pinch events. A stationary finger needs no new frames.
      scheduleDraw.current();
      const previous = pointers.get(e.pointerId)!; pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], distance = Math.hypot(a.x - b.x, a.y - b.y), r = canvas.getBoundingClientRect();
        if (pinch) zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, distance / pinch);
        pinch = distance; moved += 10; return;
      }
      state.destination = null;
      state.view = { ...state.view, x: state.view.x + (e.clientX - previous.x) / state.view.k, y: state.view.y + (e.clientY - previous.y) / state.view.k };
      moved += Math.abs(e.clientX - previous.x) + Math.abs(e.clientY - previous.y);
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      if (e.type === "pointerup" && pointers.size === 1 && moved < 8) { const [x, y] = local(e); selectAtPointer(nearest(x, y)); }
      pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
      scheduleDraw.current();
    };
    const leave = () => {
      canvas.style.cursor = "";
      if (state.hover !== null) { state.hover = null; scheduleDraw.current(); }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      state.flight = null;
      const [x, y] = local(e);
      zoomAt(x, y, Math.exp(-e.deltaY * 0.0015));
      scheduleDraw.current();
    };
    canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", leave); canvas.addEventListener("lostpointercapture", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave); canvas.removeEventListener("lostpointercapture", up);
      canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", up); canvas.removeEventListener("wheel", wheel);
    };
  }, [atlas.stars, catalog]);

  // A remote control or keyboard walks from star to star. Leaving the last star in a direction leaves the sky.
  const visible = (i: number) => unveil || placed.lit.has(i) || placed.taught.has(i) || placed.near.has(i);
  const pointAt = (i: number) => {
    const state = live.current, { width, height, inset } = state;
    state.hover = i; state.cursor = true;
    const [x, y] = toScreen(state, atlas.stars[i].x, atlas.stars[i].y), right = selected === null ? width : width - 402;
    const dx = x < 70 ? 70 - x : x > right - 70 ? right - 70 - x : 0, dy = y < 104 ? 104 - y : y > height - inset - 60 ? height - inset - 60 - y : 0;
    if (dx || dy) { state.destination = null; flyTo({ ...state.view, x: state.view.x + dx / state.view.k, y: state.view.y + dy / state.view.k }, 180); }
    else scheduleDraw.current();
  };
  const enterSky = () => {
    const state = live.current;
    if (state.hover !== null && state.cursor) return;
    let best = selected, distance = Infinity;
    if (best === null) atlas.stars.forEach((star, i) => {
      if (!visible(i)) return;
      const [x, y] = toScreen(state, star.x, star.y), d = Math.hypot(x - state.width / 2, y - (state.height - state.inset) / 2);
      if (d < distance) { distance = d; best = i; }
    });
    if (best !== null) pointAt(best);
  };
  const walkSky = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const state = live.current, from = state.hover;
    if (from !== null && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      remember(from); inspect(from, true);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    if (from === null) { event.preventDefault(); return enterSky(); }
    let best: number | null = null, score = Infinity;
    atlas.stars.forEach((star, i) => {
      if (i === from || !visible(i)) return;
      const dx = star.x - atlas.stars[from].x, dy = star.y - atlas.stars[from].y;
      const ahead = dx * step[0] + dy * step[1], aside = Math.abs(dx * step[1]) + Math.abs(dy * step[0]);
      if (ahead <= 2 || aside > ahead * 1.9) return;
      const s = ahead + aside * 1.7;
      if (s < score) { score = s; best = i; }
    });
    // Down from the lowest star reaches the controls; up from the highest leaves for the page header.
    if (best !== null) { event.preventDefault(); return pointAt(best); }
    if (step[1] > 0) { event.preventDefault(); event.currentTarget.closest(".star-atlas")?.querySelector<HTMLElement>(".star-atlas-controls button")?.focus({ preventScroll: true }); }
  };

  const focus = (destination: Destination) => {
    remember(destination);
    if (catalog) {
      if (destination === (selected ?? scope ?? "home")) camera.current?.reset();
      return;
    }
    if (destination !== "home") setUnveil(true);
    if (typeof destination === "number") inspect(destination, false);
    else centerOn(destination, 600);
  };
  const closeCard = () => {
    const walked = live.current.cursor;
    if (catalog) {
      remember(scope ?? null);
      canvasRef.current?.focus({ preventScroll: true });
      return;
    }
    dismiss();
    // Back to wherever the star was chosen from.
    if (walked) { live.current.cursor = true; live.current.hover = selected; }
    (walked ? canvasRef : picker).current?.focus({ preventScroll: true });
  };
  const zoom = (factor: number) => {
    if (catalog) return camera.current?.zoom(factor);
    const state = live.current;
    state.destination = null;
    const view = state.flight?.to ?? state.view;
    const k = Math.max(state.minZoom, Math.min(5, view.k * factor));
    if (selected === null) return flyTo({ ...view, k }, 350);
    // Keep the selected star in the clear space beside its card when zooming.
    const { x, y } = atlas.stars[selected];
    flyTo({ x: (view.x + x) * view.k / k - x, y: (view.y + y) * view.k / k - y, k }, 350);
  };
  const toggleUnveil = () => {
    setUnveil(!unveil);
    const destination = unveil ? "home" : "all";
    remember(destination);
    centerOn(destination, 900);
  };
  const counts = { lit: 0, sealed: 0, seen: 0 };
  for (const topic of placed.lit.values()) counts[topic.state === "did-it" ? "lit" : topic.state === "practising" ? "sealed" : "seen"]++;

  const star = selected === null ? null : atlas.stars[selected];
  const [lookupCourse] = useState(createStarCourseLookup);
  const course = selected === null ? undefined : courses.get(selected);
  const topic = selected === null ? undefined : placed.lit.get(selected);
  const taughtHere = selected === null ? undefined : placed.taught.get(selected);
  const name = star && selected !== null ? catalog?.nodes[selected].name ?? topicLabel(star.id, topic?.name ?? star.id) : "";
  const links = (indices: number[], title: string) => indices.length ? <div className="star-atlas-links">
    <h4>{title}</h4>
    <div>{indices.slice(0, 8).map(i => <button key={i} type="button" onClick={() => {
      focus(i);
      card.current?.querySelector("button")?.focus({ preventScroll: true });
    }}>
      {topicLabel(atlas.stars[i].id, placed.lit.get(i)?.name ?? atlas.stars[i].id)}{placed.lit.get(i)?.state === "did-it" ? " ✦" : ""}
    </button>)}</div>
  </div> : null;

  return <section className="star-atlas" data-system={catalog?.id} aria-label={tr("星图")} onKeyDown={event => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key === "Escape" && star) {
      event.preventDefault();
      closeCard();
    }
    // Android remotes can reach the lesson without stepping through every option.
    if (event.key === "ArrowUp" && event.target instanceof HTMLButtonElement && event.target.closest(".star-atlas-controls") && canvasRef.current) {
      event.preventDefault();
      canvasRef.current.focus({ preventScroll: true });
      if (!catalog) enterSky();
    }
    if (event.key === "ArrowDown" && event.target instanceof HTMLButtonElement && event.target.closest(".star-atlas-controls")) {
      const target = card.current?.querySelector<HTMLElement>(".star-atlas-course")
        ?? card.current?.querySelector("button") ?? event.currentTarget.querySelector<HTMLButtonElement>(".star-atlas-zoom button:enabled");
      if (target) { event.preventDefault(); target.focus(); }
    }
  }}>
    <AtlasControls atlas={atlas} primaryCount={primary.length} courses={courses} scope={selected === null ? scope : undefined}
      selected={selected} pickerRef={picker} findCourses={findCourses} unveil={unveil}
      onMove={focus} onToggleCourses={toggleCourses} onToggleMist={toggleUnveil} />
    <div className="star-atlas-world" data-card={star ? "" : undefined}>
      {catalog ? <ConeSky canvasRef={canvasRef} controlsRef={camera} onZoomLimit={setZoomLimit} atlas={atlas} scope={scope ?? "home"}
        domain={domain} trace={trace} lit={placed.lit} taught={placed.taught} courseMarks={courses}
        onPick={i => { if (i !== null) focus(i); else if (star) closeCard(); }} /> :
      <canvas ref={canvasRef} className="star-atlas-sky" role="img" tabIndex={0} onKeyDown={walkSky}
        onFocus={event => { if (event.currentTarget.matches(":focus-visible")) enterSky(); }}
        onBlur={() => { if (live.current.cursor && selected === null) { live.current.cursor = false; live.current.hover = null; scheduleDraw.current(); } }}
        aria-label={tr("数之星域：点亮 {{v0}} 颗，正在破印 {{v1}} 颗，显现 {{v2}} 颗。拖动平移，滚轮或双指缩放，点击星辰查看详情。", { v0: counts.lit, v1: counts.sealed, v2: counts.seen })} />}
      {catalog && !star && <>
        <DomainLegend atlas={atlas} domain={domain} primary={scope === "primary"} onChange={setDomain} />
        <p className="cone-hint">{tr("拖动旋转 · 双指缩放或平移 · 滚轮缩放 · 点星追溯先修")}</p>
      </>}
      {!unveil && !hasProgress && <p className="star-atlas-empty"><span>{tr("每学完一段讲解或练习，星图上就会留下足迹。")}</span></p>}
      <div className="star-atlas-top">
        <div className="star-atlas-title"><span>{tr("Star Atlas Academy")}</span><strong>{tr("数之星域")}</strong></div>
        {catalog ? <CurriculumKey atlas={atlas} /> : <AtlasGuide guest={guest} />}
        {catalog ? null : !hasProgress ? <p className="star-atlas-invite">{tr("{{v0}} 颗星，等你点亮", { v0: atlas.stars.length })}</p> : <div className="star-atlas-tally" aria-live="polite">
          <span className="lit"><b>{counts.lit}</b>{tr("点亮")}</span><span><b>{counts.sealed}</b>{tr("正在破印")}</span><span><b>{counts.seen}</b>{tr("显现")}</span>
          {placed.taught.size > 0 && <span className="taught"><b>{placed.taught.size}</b>{tr("讲过")}</span>}
        </div>}
      </div>
      {star && <div ref={card} className="star-atlas-card" role="dialog" aria-label={name}>
        <button type="button" className="star-atlas-close" aria-label={tr("关闭")} onClick={closeCard}>×</button>
        {catalog && selected !== null && onAsk ? <CurriculumCard total={trace!.ancestors.size} key={star.id} atlas={atlas} selected={selected} onAsk={onAsk} onPick={i => {
          focus(i);
          card.current?.querySelector("button")?.focus({ preventScroll: true });
        }}>
          {placed.records.get(selected)?.map(record => (
            <CurriculumProgress key={record.topic_id} record={record} name={name} guest={guest} />
          ))}
          {guest && topic && <p className="star-atlas-note">{tr("访客的学习足迹只在当前标签页保留。")}</p>}
          {taughtHere && <dl><dt>{tr("讲过的课")}</dt><dd>{taughtHere.lessons} {tr("节")}</dd></dl>}
        </CurriculumCard> : <>
        <StarPortrait state={topic?.state} frame={frameLevel(topic)} taught={Boolean(taughtHere)} course={Boolean(course)} domain={star.domain} />
        <h3>{name}</h3>
        {topic && topic.name !== name && topic.name !== star.id && <p className="star-atlas-en">{topic.name}</p>}
        <span className={`star-atlas-state is-${topic?.state ?? "mist"}`}>
          {topic ? STATE_TEXT[topic.state] : taughtHere ? tr("讲过") : unveil ? tr("未探索") : tr("迷雾中")}
        </span>
        {course && <StarCourse key={star.id} packId={course.packId} lookup={lookupCourse} review={course.kind === "review"} guest={guest} />}
        <dl>
          <dt>{tr("星域")}</dt><dd>{domainLabel(atlas.domains[star.domain])}</dd>
          <dt>{tr("学部")}</dt><dd>{RING_NAMES[star.ring].name}（{RING_NAMES[star.ring].note}）</dd>
          {topic && <>
            <dt>{tr("听过的讲解")}</dt><dd>{topic.evidence.played_beats} {tr("段")}</dd>
            <dt>{tr("练习作答")}</dt><dd>{topic.evidence.task_attempts} {tr("次")}</dd>
            {topic.evidence.task_attempts > 0 && <>
              <dt>{tr("不看提示做对")}</dt><dd>{topic.evidence.unassisted_successes} {tr("次")}</dd>
            </>}
            {(topic.evidence.worksheet_attempts ?? 0) > 0 && <>
              <dt>{tr("练习卷")}</dt>
              <dd>{tr("做过 {{v0}} 题（对 {{v1}} 题）", { v0: topic.evidence.worksheet_attempts, v1: topic.evidence.worksheet_correct ?? 0 })}</dd>
            </>}
            <dt>{tr("学过的日子")}</dt><dd>{topic.evidence.days.length} {tr("天")}</dd>
          </>}
          {taughtHere && <><dt>{tr("讲过的课")}</dt><dd>{taughtHere.lessons} {tr("节")}</dd></>}
        </dl>
        {topic && <Link className="star-atlas-evidence" to={`/records?${new URLSearchParams({ topic: topic.topic_id, name: topic.name })}`}>{tr("查看这颗星的学习依据 →")}</Link>}
        {frameLevel(topic) > 0 && <p className="star-atlas-note">{FRAME_TEXT[frameLevel(topic)]}</p>}
        {guest && topic && <p className="star-atlas-note">{tr("访客的学习足迹只在当前标签页保留。")}</p>}
        {!guest && topic?.state === "did-it" && <p className="star-atlas-note">{(topic.evidence.worksheet_correct ?? 0) > 0
          ? tr("在练习卷中答对过。点亮的星辰不会熄灭，也不等于已经掌握。")
          : tr("“做出来过”表示不看提示做对过，不等于已经掌握。点亮的星辰不会熄灭。")}</p>}
        {taughtHere && <p className="star-atlas-note">{tr("外圈的珍珠色光环：你讲过这颗星，并把课保存在了“我的课”里。")}</p>}
        {!unveil && !topic && !taughtHere && <p className="star-atlas-note">{placed.near.has(selected!) ? tr("它就在你去过的星辰旁边，迷雾已经变薄。") : tr("这片星空还被迷雾遮着。")}</p>}
        {!guest && onAsk && <div className="star-atlas-asks" role="group" aria-label={tr("在新白板上问问")}>
          <h4>{tr("在新白板上问问")}</h4>
          {/* The real questions, once loaded; never a stand-in to be tapped meanwhile. */}
          {!prompts && <p className="star-atlas-note">{tr("正在准备问题……")}</p>}
          {prompts && topicPrompts(prompts, star.id, name, recommendedPrompt(topic?.state)).map((prompt) => (
            <button key={prompt.kind} type="button" className="star-atlas-ask" data-recommended={prompt.recommended || undefined} onClick={() => onAsk(prompt.text)}>
              <span>{prompt.label}{prompt.recommended && <em>{tr("推荐")}</em>}</span>{prompt.text}
            </button>
          ))}
        </div>}
        {links(atlas.prerequisites[selected!], tr("前置星辰"))}
        {links(atlas.leadsTo[selected!], tr("由此通往"))}
        </>}
      </div>}
      <div className="star-atlas-zoom">
        <button type="button" aria-label={tr("放大")} disabled={zoomLimit === "max"} onClick={() => zoom(1.5)}>+</button>
        <button type="button" aria-label={tr("缩小")} disabled={zoomLimit === "min"} onClick={() => zoom(1 / 1.5)}>−</button>
        {catalog && <button type="button" aria-label={tr("重置视角")} title={tr("重置视角")} onClick={() => camera.current?.reset()}>
          <Scan size={21} aria-hidden="true" />
        </button>}
        {hasProgress && <button type="button" aria-label={tr("回到我点亮的星辰")} onClick={() => focus("home")}>✦</button>}
      </div>
    </div>
  </section>;
}
