import { localizedCatalog, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  courseLink, embeddedCoursePackArchiveUrl, fetchCoursePackCatalog, getEmbeddedCoursePackCatalog,
  mergePublishedCoursePacks, selectLatestCoursePacks, supportsCoursePackPlayer,
  type CoursePackCatalog, type CoursePackCatalogEntry,
} from "../../course-pack/course-pack-catalog";
import { listInstalledCoursePacks } from "../../course-pack/course-pack-store";
import { isAndroidRuntime } from "../../oll/board-chrome-insets";
import topicCourses from "../topic-course-packs.json";
import type { LearningMapTaught, LearningMapTopic } from "../../history/history-api";
import { releaseCanvas } from "../../release-canvas";
import { domainLabel, topicLabel } from "../taxonomy-labels";
import { recommendedPrompt, topicPrompts, usePromptBank } from "../topic-prompts";
import { buildAtlas, fitView, frameLevel, placeTopics, type View } from "./atlas-model";
import { igniteDuration, paintAtlas, RING_NAMES, toScreen, toWorld } from "./paint-atlas";
import "./star-atlas.css";

const atlas = buildAtlas();
const linkedPacks: Readonly<Record<string, string>> = topicCourses.packs;

async function archiveAvailable(entry: CoursePackCatalogEntry, embedded: boolean, signal: AbortSignal) {
  // The player always uses the packaged asset for embedded lessons on Android.
  if (!embedded || !(import.meta.env.MODE === "android" || isAndroidRuntime())) {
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
  return async (packId: string, signal: AbortSignal) => {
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
    const key = `${bundled}:${entry.archiveUrl}:${entry.archiveSha256}`;
    if (!verified.has(key)) {
      const ready = await archiveAvailable(entry, bundled, signal).catch(() => false);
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

function StarCourse({ packId, lookup }: { packId: string; lookup: ReturnType<typeof createStarCourseLookup> }) {
  const [course, setCourse] = useState<CoursePackCatalogEntry>();
  useEffect(() => {
    const controller = new AbortController();
    void lookup(packId, controller.signal).then(entry => {
      if (!controller.signal.aborted) setCourse(entry);
    });
    return () => controller.abort();
  }, [lookup, packId]);
  if (!course) return null;
  return <>
    <span className="star-atlas-state star-atlas-ready">{tr("精品课就绪")}</span>
    <Link className="star-atlas-course" to={`${courseLink(course)}&title=${encodeURIComponent(tr(course.title))}`}>
      {tr("观看互动精品课 →")}
    </Link>
  </>;
}

const noTaughtTopics: LearningMapTaught[] = [];
const STATE_TEXT = localizedCatalog({ explored: "已探索", practising: "正在破印", "did-it": "做出来过" } as const);
const FRAME_TEXT = localizedCatalog(["", "练过两天，多了一圈星环", "练过三天以上，星环开始转动", "练过五天以上，星环长出花框"]);
const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** The learner's lit topics on the academy's star atlas (Mathematics for
 * now). A star lights on an unassisted task or a correct worksheet answer. */
export function StarAtlas({ topics, taught = noTaughtTopics, onAsk }: { topics: LearningMapTopic[]; taught?: LearningMapTaught[]; onAsk?: (draft: string) => void }) {
  const locale = useLocale();
  const scheduleDraw = useRef<() => void>(() => {});
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const placed = useMemo(() => placeTopics(atlas, topics, taught), [topics, taught]);
  const [selected, setSelected] = useState<number | null>(null);
  const [unveil, setUnveil] = useState(false);
  const prompts = usePromptBank(Boolean(onAsk));
  // Everything the animation frame reads lives in one ref, so a frame never sees stale props.
  const live = useRef({ view: { x: 0, y: 0, k: 1 } as View, hover: null as number | null, selected: null as number | null, unveil: false,
    placed, width: 0, height: 0, flight: null as null | { from: View; to: View; start: number; ms: number }, igniteFrom: null as number | null });
  const reduceMotion = useMemo(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useEffect(() => {
    Object.assign(live.current, { placed, selected, unveil });
    scheduleDraw.current();
  }, [placed, selected, unveil, locale]);

  const flyTo = (to: View, ms: number) => {
    const state = live.current;
    if (reduceMotion || !ms) { state.view = to; state.flight = null; }
    else state.flight = { from: { ...state.view }, to, start: performance.now(), ms };
    scheduleDraw.current();
  };
  const home = (ms = 900) => flyTo(fitView(atlas, [...new Set([...live.current.placed.lit.keys(), ...live.current.placed.taught.keys()])], live.current.width, live.current.height), ms);

  useEffect(() => {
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
      state.width = canvas.clientWidth; state.height = canvas.clientHeight;
      const width = Math.round(state.width * dpr), height = Math.round(state.height * dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    };
    const draw = (time: number) => {
      frame = null;
      if (document.hidden || !state.width || !state.height) return;
      if (state.flight) {
        const { from, to, start, ms } = state.flight;
        const p = Math.max(0, Math.min(1, (time - start) / ms)), e = ease(p);
        state.view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k * Math.pow(to.k / from.k, e) };
        if (p >= 1) state.flight = null;
      }
      if (state.igniteFrom !== null && time >= state.igniteFrom + igniteDuration(state.placed.lit.size)) state.igniteFrom = null;
      // Freeze ambient effects between interactions, independently of camera and ignition timing.
      paintAtlas(ctx, atlas, {
        view: state.view, width: state.width, height: state.height, time, reduceMotion: demandDriven,
        lit: state.placed.lit, taught: state.placed.taught, near: state.placed.near,
        unveil: state.unveil, selected: state.selected, hover: state.hover, igniteFrom: state.igniteFrom,
      });
      if (!demandDriven || state.flight || state.igniteFrom !== null) schedule();
    };
    scheduleDraw.current = schedule;
    resize();
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    canvas.addEventListener("contextrestored", resize);
    document.addEventListener("visibilitychange", visibility);
    // Opening: the whole sky, then the camera settles on the learner's stars as they ignite.
    const all = fitView(atlas, [], state.width, state.height, 60);
    state.view = { ...all, k: all.k * 0.8 };
    state.igniteFrom = reduceMotion ? null : performance.now();
    home(reduceMotion ? 0 : 2400);
    return () => {
      scheduleDraw.current = () => {};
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
    const canvas = canvasRef.current;
    if (!canvas) return;
    const state = live.current, pointers = new Map<number, { x: number; y: number }>();
    let moved = 0, pinch: number | null = null;
    const local = (e: PointerEvent | WheelEvent) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    const nearest = (sx: number, sy: number) => {
      let best: number | null = null, bestDistance = 24 * 24;
      atlas.stars.forEach((star, i) => {
        if (!state.unveil && !state.placed.lit.has(i) && !state.placed.taught.has(i) && !state.placed.near.has(i)) return;
        const [x, y] = toScreen(state, star.x, star.y), d = (x - sx) ** 2 + (y - sy) ** 2;
        if (d < bestDistance) { bestDistance = d; best = i; }
      });
      return best;
    };
    const zoomAt = (sx: number, sy: number, factor: number) => {
      const [wx, wy] = toWorld(state, sx, sy), k = Math.max(0.3, Math.min(5, state.view.k * factor));
      state.view = { k, x: (sx - state.width / 2) / k - wx, y: (sy - state.height / 2) / k - wy };
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      state.flight = null;
      scheduleDraw.current();
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) {
        const [x, y] = local(e), hover = nearest(x, y);
        if (state.hover !== hover) { state.hover = hover; scheduleDraw.current(); }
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
      state.view = { ...state.view, x: state.view.x + (e.clientX - previous.x) / state.view.k, y: state.view.y + (e.clientY - previous.y) / state.view.k };
      moved += Math.abs(e.clientX - previous.x) + Math.abs(e.clientY - previous.y);
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      if (e.type === "pointerup" && pointers.size === 1 && moved < 8) { const [x, y] = local(e); setSelected(nearest(x, y)); }
      pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null;
      scheduleDraw.current();
    };
    const leave = () => {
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
  }, []);

  const focus = (i: number) => { setSelected(i); flyTo({ x: -atlas.stars[i].x, y: -atlas.stars[i].y, k: Math.max(live.current.view.k, 1.4) }, 700); };
  const zoom = (factor: number) => flyTo({ ...live.current.view, k: Math.max(0.3, Math.min(5, live.current.view.k * factor)) }, 350);
  const toggleUnveil = () => {
    const next = !unveil; setUnveil(next);
    flyTo(next ? fitView(atlas, [], live.current.width, live.current.height) : fitView(atlas, [...placed.lit.keys()], live.current.width, live.current.height), 900);
  };
  const counts = { lit: 0, sealed: 0, seen: 0 };
  for (const topic of placed.lit.values()) counts[topic.state === "did-it" ? "lit" : topic.state === "practising" ? "sealed" : "seen"]++;

  const star = selected === null ? null : atlas.stars[selected];
  const [lookupCourse] = useState(createStarCourseLookup);
  const packId = star && linkedPacks[star.id];
  const topic = selected === null ? undefined : placed.lit.get(selected);
  const taughtHere = selected === null ? undefined : placed.taught.get(selected);
  const name = star ? topicLabel(star.id, topic?.name ?? star.id) : "";
  const links = (indices: number[], title: string) => indices.length ? <div className="star-atlas-links">
    <h4>{title}</h4>
    <div>{indices.slice(0, 8).map(i => <button key={i} type="button" onClick={() => focus(i)}>
      {topicLabel(atlas.stars[i].id, placed.lit.get(i)?.name ?? atlas.stars[i].id)}{placed.lit.get(i)?.state === "did-it" ? " ✦" : ""}
    </button>)}</div>
  </div> : null;

  return <section className="star-atlas" aria-label={tr("星图")}>
    <canvas ref={canvasRef} className="star-atlas-sky" role="img"
      aria-label={tr("数之星域：点亮 {{v0}} 颗，正在破印 {{v1}} 颗，显现 {{v2}} 颗。拖动平移，滚轮或双指缩放，点击星辰查看详情。", { v0: counts.lit, v1: counts.sealed, v2: counts.seen })} />
    <div className="star-atlas-top">
      <div className="star-atlas-title"><span>{tr("Star Atlas Academy")}</span><strong>{tr("数之星域")}</strong></div>
      <div className="star-atlas-tally" aria-live="polite">
        <span className="lit"><b>{counts.lit}</b>{tr("点亮")}</span><span><b>{counts.sealed}</b>{tr("正在破印")}</span><span><b>{counts.seen}</b>{tr("显现")}</span>
        {placed.taught.size > 0 && <span className="taught"><b>{placed.taught.size}</b>{tr("讲过")}</span>}
      </div>
      <button type="button" className="star-atlas-chip" aria-pressed={unveil} onClick={toggleUnveil}>{unveil ? tr("恢复迷雾") : tr("揭开全部迷雾")}</button>
    </div>
    <div className="star-atlas-zoom">
      <button type="button" aria-label={tr("放大")} onClick={() => zoom(1.5)}>+</button>
      <button type="button" aria-label={tr("缩小")} onClick={() => zoom(1 / 1.5)}>−</button>
      <button type="button" aria-label={tr("回到我点亮的星辰")} onClick={() => home()}>✦</button>
    </div>
    {star && <div className="star-atlas-card" role="dialog" aria-label={name}>
      <button type="button" className="star-atlas-close" aria-label={tr("关闭")} onClick={() => setSelected(null)}>×</button>
      <h3>{name}</h3>
      {topic && topic.name !== name && <p className="star-atlas-en">{topic.name}</p>}
      <span className={`star-atlas-state is-${topic?.state ?? "mist"}`}>{topic ? STATE_TEXT[topic.state] : tr("迷雾中")}</span>
      {packId && <StarCourse key={star.id} packId={packId} lookup={lookupCourse} />}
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
      {topic?.state === "did-it" && <p className="star-atlas-note">{(topic.evidence.worksheet_correct ?? 0) > 0
        ? tr("在练习卷中答对过。点亮的星辰不会熄灭，也不等于已经掌握。")
        : tr("“做出来过”表示不看提示做对过，不等于已经掌握。点亮的星辰不会熄灭。")}</p>}
      {taughtHere && <p className="star-atlas-note">{tr("外圈的青色光环：你讲过这颗星，并把课保存在了“我的课”里。")}</p>}
      {!topic && !taughtHere && <p className="star-atlas-note">{placed.near.has(selected!) ? tr("它就在你去过的星辰旁边，迷雾已经变薄。") : tr("这片星空还被迷雾遮着。")}</p>}
      {onAsk && <div className="star-atlas-asks" role="group" aria-label={tr("在新白板上问问")}>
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
    </div>}
  </section>;
}
