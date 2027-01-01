import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setLocale, withLocale } from "@/i18n";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { showcaseEntry } from "@/test/showcase-catalog";
import { resetEmbeddedCoursePackCatalogCache } from "../../course-pack/course-pack-catalog";
import type { LearningMapTopic } from "../../history/history-api";
import { createCoursePackLearningInstance } from "../../learning-session-store";
import cnRaw from "./cn-math.json?raw";
import { ConeSky, type ConeControls } from "./cone-sky";
import { layoutCone, frameCone, framePath } from "./cone-layout";
import { buildAtlas, readCurriculum, traceRoots } from "./atlas-model";
import { courseRay, igniteDuration, paintAtlas, paintCone, toScreen } from "./paint-atlas";
import { StarAtlas } from "./star-atlas";

const installed = vi.hoisted(() => vi.fn(async () => [] as { identity: string; archiveSha256: string }[]));
vi.mock("../../course-pack/course-pack-store", () => ({ listInstalledCoursePacks: installed }));

vi.mock("./paint-atlas", async (original) => {
  const module = await original<typeof import("./paint-atlas")>();
  return { ...module, paintCone: vi.fn(module.paintCone), paintAtlas: vi.fn() };
});

const topics: LearningMapTopic[] = buildAtlas().stars.slice(0, 10).map(({ id }) => ({
  topic_id: id, subject: "Mathematics", domain: "Algebra", name: id, state: "explored",
  evidence: { played_beats: 1, runs: 1, task_attempts: 0, unassisted_successes: 0,
    assisted_successes: 0, days: [], first_at: null, last_at: null },
}));
const frames = new Map<number, FrameRequestCallback>();
const transform = vi.fn();
let resize: () => void;
let now: number;
const atlas = (data = topics) => <MemoryRouter><StarAtlas topics={data} /></MemoryRouter>;

function tick(time = now + 16) {
  expect(frames.size).toBe(1);
  const [callback] = frames.values();
  frames.clear();
  now = time;
  const count = vi.mocked(paintAtlas).mock.calls.length;
  callback(now);
  expect(paintAtlas).toHaveBeenCalledTimes(count + 1);
  return vi.mocked(paintAtlas).mock.calls[count][2];
}

beforeEach(() => {
  localStorage.clear();
  resetEmbeddedCoursePackCatalogCache();
  document.documentElement.dataset.runtimePlatform = "android";
  now = 0;
  let id = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("devicePixelRatio", 4);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => frames.delete(handle));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(960);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(540);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ setTransform: transform } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  setLocale("zh-CN", false);
  resetEmbeddedCoursePackCatalogCache();
  frames.clear();
  delete document.documentElement.dataset.runtimePlatform;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function openStar(id: string) {
  const { container } = render(atlas([{ ...topics[0], topic_id: id, name: id }]));
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  tick(2400);
  selectCenter();
}

function selectCenter() {
  const canvas = screen.getByRole("img");
  for (const type of ["pointerdown", "pointerup"]) {
    fireEvent(canvas, Object.assign(new MouseEvent(type, { clientX: 480, clientY: 270 }), { pointerId: 1 }));
  }
  expect(screen.getByRole("dialog")).toBeTruthy();
}

function reopenStar() {
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  selectCenter();
}

function sendPointer(canvas: HTMLCanvasElement, type: string, clientX: number, clientY: number) {
  fireEvent(canvas, Object.assign(new MouseEvent(type, { clientX, clientY }), { pointerId: 1 }));
}

function tap(canvas: HTMLCanvasElement, x: number, y: number) {
  sendPointer(canvas, "pointerdown", x, y);
  sendPointer(canvas, "pointerup", x, y);
}

it("slides an obscured star beside the card without zooming, then returns to the first overview after another pick", () => {
  const { container } = render(<MemoryRouter><StarAtlas guest topics={[]} /></MemoryRouter>);
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  const model = buildAtlas();
  const i = model.byId.get("cn:math:g6:direct-inverse-proportion")!;
  const star = model.stars[i];
  const initial = tick();
  const [x, y] = toScreen(initial, star.x, star.y);
  expect(x).toBeGreaterThan(initial.width - 402);
  tap(canvas, x, y);
  const midway = tick(now + 160);
  expect(midway.selected).toBe(i);
  const midwayX = toScreen(midway, star.x, star.y)[0];
  const moved = tick(now + 400);
  const [newX, newY] = toScreen(moved, star.x, star.y);
  expect(newX).toBeLessThan(moved.width - 402 - 72);
  expect(newX).toBeLessThan(midwayX);
  expect(midwayX).toBeLessThan(x);
  expect(newY).toBeCloseTo(y);
  expect(moved.view.k).toBe(initial.view.k);
  expect(frames.size).toBe(0);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: model.stars[0].id } });
  expect(tick(now + 650).selected).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  const back = tick(now + 400);
  expect(back.selected).toBeNull();
  expect(back.view.x).toBeCloseTo(initial.view.x);
  expect(back.view.y).toBeCloseTo(initial.view.y);
  expect(back.view.k).toBeCloseTo(initial.view.k);
  expect(frames.size).toBe(0);
});

it("keeps a visible star still, then restores a manually panned and zoomed view on Escape", () => {
  const { container } = render(atlas(topics.slice(0, 1)));
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  const initial = tick(2400);
  tap(canvas, 480, 270);
  expect(tick().view).toEqual(initial.view);
  expect(frames.size).toBe(0);
  tap(canvas, 10, 10);
  expect(tick().selected).toBeNull();
  sendPointer(canvas, "pointerdown", 480, 270);
  sendPointer(canvas, "pointermove", 710, 270);
  sendPointer(canvas, "pointerup", 710, 270);
  fireEvent.wheel(canvas, { clientX: 710, clientY: 270, deltaY: 140 });
  const manual = tick();
  tap(canvas, 710, 270);
  const moved = tick(now + 400);
  expect(moved.selected).toBe(0);
  expect(moved.view.x).toBeLessThan(manual.view.x);
  expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  const back = tick(now + 400);
  expect(back.selected).toBeNull();
  expect(back.view.x).toBeCloseTo(manual.view.x);
  expect(back.view.y).toBeCloseTo(manual.view.y);
  expect(back.view.k).toBeCloseTo(manual.view.k);
  expect(frames.size).toBe(0);
});

it("places a tapped star above the phone sheet and restores the sky on a blank tap with reduced motion", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(360);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(460);
  const { container } = render(<MemoryRouter><StarAtlas guest topics={[]} /></MemoryRouter>);
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  const model = buildAtlas();
  const i = model.byId.get("cn:math:g6:map-scales")!;
  const star = model.stars[i];
  const first = tick();
  const [x, y] = toScreen(first, star.x, star.y);
  expect(y).toBeGreaterThan(first.height / 2);
  tap(canvas, x, y);
  const selected = tick();
  const newY = toScreen(selected, star.x, star.y)[1];
  expect(selected.selected).toBe(i);
  expect(newY).toBeGreaterThan(72);
  expect(newY + 48).toBeLessThan(selected.height / 2);
  expect(selected.view.k).toBe(first.view.k);
  expect(frames.size).toBe(0);
  // Anywhere well clear of every star.
  const points = model.stars.map(({ x, y }) => toScreen(selected, x, y));
  const blank = Array.from({ length: 2000 }, (_, n) => [n % 40 * 9 + 4, Math.floor(n / 40) * 4 + 4])
    .find(([bx, by]) => points.every(([px, py]) => Math.hypot(px - bx, py - by) > 25))!;
  tap(canvas, blank[0], blank[1]);
  const back = tick();
  expect(back.selected).toBeNull();
  expect(back.view).toEqual(first.view);
  expect(frames.size).toBe(0);
});

const tree = { ...showcaseEntry("g3-tree-planting", "1.0.0"), title: "植树问题三大情形：为什么棵数有时加 1、有时减 1？" };
const treeStar = "cn:math:g3:tree-planting";
const embeddedUrl = tree.archiveUrl.replace("/api/learn/course-packs", "/course-packs/embedded");
const catalogResponse = (packs: unknown[]) => Response.json({ schemaVersion: 1, generatedAt: "local", packs });

it("starts guests at all 137 primary stars without inflating progress, and provides all 252 in the picker", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  render(<MemoryRouter><StarAtlas guest topics={[]} /></MemoryRouter>);
  const model = buildAtlas();
  const first = tick();
  expect(first.unveil).toBe(true);
  // The whole primary ring is in view, centred, and as large as the open part of the screen allows.
  const reach = model.rings[0] * first.view.k;
  expect(first.view.x).toBeCloseTo(0);
  expect(Math.min(first.width, first.height) / 2 - reach).toBeGreaterThan(0);
  expect(reach * 2 / Math.min(first.width, first.height)).toBeGreaterThan(.8);
  expect(first.lit.size).toBe(0);
  expect(first.courseMarks?.size).toBe(68);
  const picker = screen.getByRole("combobox", { name: "定位知识点" }) as HTMLSelectElement;
  expect(picker.querySelectorAll("optgroup")).toHaveLength(12);
  expect(picker.querySelectorAll("optgroup option")).toHaveLength(252);
  expect(picker.querySelector('option[value="cn:math:g3:seconds"]')?.parentElement?.getAttribute("label")).toBe("二年级");
  expect(picker.querySelector('option[value="cn:math:g5:loop-trees"]')?.textContent).toContain("关联复习");
  const toggle = screen.getByRole("switch", { name: "找精品课" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(first.findCourses).toBe(false);
  fireEvent.click(toggle);
  const finding = tick();
  expect(finding.courseMarks).toBe(first.courseMarks);
  expect(finding.findCourses).toBe(true);
  expect(finding.view).toEqual(first.view);
  expect(finding.lit).toBe(first.lit);
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  expect(picker.querySelectorAll("optgroup option")).toHaveLength(252);
  expect(picker.querySelector('option[value="cn:math:g5:loop-trees"]')?.textContent).toContain("关联复习");
  fireEvent.click(toggle);
  expect(tick().findCourses).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "全图 · 252" }));
  expect(tick(now + 601).view.k).toBeLessThan(first.view.k);
  fireEvent.click(screen.getByRole("button", { name: "小学 · 137" }));
  expect(tick(now + 601).view.k).toBeCloseTo(first.view.k);
  fireEvent.click(screen.getByRole("button", { name: "恢复迷雾" }));
  expect(tick(now + 901).unveil).toBe(false);
  const primaryButton = screen.getByRole("button", { name: "小学 · 137" });
  primaryButton.focus();
  fireEvent.keyDown(primaryButton, { key: "ArrowRight" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "全图 · 252" }));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(picker);
  fireEvent.change(picker, { target: { value: model.stars[0].id } });
  const focused = tick(now + 601);
  expect(focused.unveil).toBe(true);
  expect(focused.selected).toBe(0);
  expect(focused.lit.size).toBe(0);
  const [x, y] = toScreen(focused, model.stars[0].x, model.stars[0].y);
  expect(x).toBeLessThan(focused.width / 2);
  fireEvent.click(screen.getByRole("button", { name: "放大" }));
  const zoomed = tick(now + 351);
  expect(zoomed.view.k).toBeGreaterThan(focused.view.k);
  const [zoomX, zoomY] = toScreen(zoomed, model.stars[0].x, model.stars[0].y);
  expect(zoomX).toBeCloseTo(x);
  expect(zoomY).toBeCloseTo(y);
  expect(screen.getByRole("dialog").textContent).toContain("未探索");
  fireEvent.keyDown(picker, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(picker);
  expect(fetcher).not.toHaveBeenCalled();
  expect(installed).not.toHaveBeenCalled();
  act(() => setLocale("en-US", false));
  expect(screen.getByRole("combobox", { name: "Find a topic" })).toBe(picker);
  expect(picker.querySelector('option[value="cn:math:g3:seconds"]')?.parentElement?.getAttribute("label")).toBe("Grade 2");
});

it("opens an approved hosted lesson in the same tab from either a guest deep link or its review star", async () => {
  const release = { ...tree, capabilities: { ...tree.capabilities, liveAi: "none" } };
  const fetcher = vi.fn(async (url: string) => {
    if (url === tree.archiveUrl) return new Response(null);
    return catalogResponse(url.includes("/embedded/") ? [] : [release]);
  });
  vi.stubGlobal("fetch", fetcher);
  const topic = { ...topics[0], topic_id: treeStar, state: "did-it" as const };
  render(<MemoryRouter initialEntries={["/atlas?star=" + encodeURIComponent(treeStar)]}>
    <StarAtlas guest topics={[topic]} onAsk={vi.fn()} />
  </MemoryRouter>);
  const link = await screen.findByRole("link", { name: "观看互动精品课 →" });
  fireEvent.keyDown(screen.getByRole("switch"), { key: "ArrowDown" });
  expect(document.activeElement).toBe(link);
  expect(link.hasAttribute("target")).toBe(false);
  expect(link.getAttribute("href")).toBe("/course/g3-tree-planting?version=1.0.0&title=" + encodeURIComponent(tree.title));
  expect(screen.getByRole("link", { name: "查看这颗星的学习依据 →" }).getAttribute("href")).toContain(encodeURIComponent(treeStar));
  expect(screen.queryByRole("group", { name: "在新白板上问问" })).toBeNull();
  expect(screen.getByRole("dialog").textContent).not.toContain("不会熄灭");
  const initial = tick(now + 2400);
  const model = buildAtlas();
  expect(initial.selected).toBe(model.byId.get(treeStar));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "cn:math:g5:loop-trees" } });
  const review = await screen.findByRole("link", { name: "回顾相关精品课 →" });
  expect(review.getAttribute("href")).toBe(link.getAttribute("href"));
  const focused = tick(now + 601);
  expect(focused.lit.size).toBe(1);
  expect(focused.lit.has(focused.selected!)).toBe(false);
  expect(screen.getByRole("dialog").textContent).toContain("未探索");
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith(".ocpack"))).toHaveLength(1);
  expect(installed).not.toHaveBeenCalled();
});

it("rejects a hosted release needing live services before a guest archive probe", async () => {
  const fetcher = vi.fn(async (url: string) => catalogResponse(url.includes("/embedded/") ? [] : [tree]));
  vi.stubGlobal("fetch", fetcher);
  render(<MemoryRouter initialEntries={["/atlas?star=" + encodeURIComponent(treeStar)]}>
    <StarAtlas guest topics={[]} />
  </MemoryRouter>);
  await screen.findByText("这节课暂时无法打开");
  expect(screen.queryByRole("link")).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith(".ocpack"))).toBe(false);
  expect(installed).not.toHaveBeenCalled();
});

it("lets a viewer tap a star at the tip of its lesson flare", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => catalogResponse([])));
  render(<MemoryRouter><StarAtlas guest topics={[]} /></MemoryRouter>);
  const model = buildAtlas();
  const s = tick();
  const index = model.byId.get(treeStar)!;
  const star = model.stars[index];
  const [x, y] = toScreen(s, star.x, star.y);
  const offset = courseRay(s, index);
  expect(offset).toBeGreaterThan(0);
  const canvas = screen.getByRole("img") as HTMLCanvasElement;
  canvas.setPointerCapture = vi.fn();
  for (const type of ["pointerdown", "pointerup"]) {
    fireEvent(canvas, Object.assign(new MouseEvent(type, { clientX: x, clientY: y + offset }), { pointerId: 1 }));
  }
  expect(tick().selected).toBe(index);
  await screen.findByText("这节课暂时无法打开");
});

it("continues the most recent account instance matching the verified release digest", async () => {
  const { packId, version, archiveSha256 } = tree;
  const source = { packId, version, archiveSha256 };
  createCoursePackLearningInstance(source, tree.title, 1000);
  const latest = createCoursePackLearningInstance(source, tree.title, 2000);
  createCoursePackLearningInstance({ ...source, archiveSha256: "b".repeat(64) }, tree.title, 3000);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === tree.archiveUrl) return new Response(null);
    return catalogResponse(url.includes("/embedded/") ? [] : [tree]);
  }));
  openStar(treeStar);
  const link = await screen.findByRole("link", { name: "观看互动精品课 →" });
  expect(link.getAttribute("href")).toContain("&mode=learn&instance=" + latest.id);
});

it.each([
  ["cn:math:g5:loop-trees", "g3-tree-planting"],
  ["cn:math:g5:area-dissection", "g5-area-dissection"],
])("offers related practice from %s without treating the pack as a second direct course", async (id, pack) => {
  const entry = showcaseEntry(pack, "1.0.0");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === entry.archiveUrl) return new Response(null);
    return catalogResponse(url.includes("/embedded/") ? [] : [entry]);
  }));
  openStar(id);
  const link = await screen.findByRole("link", { name: "回顾相关精品课 →" });
  expect(link.getAttribute("href")).toContain(`/course/${pack}?version=1.0.0`);
  expect(screen.queryByRole("link", { name: "观看互动精品课 →" })).toBeNull();
  act(() => setLocale("en-US", false));
  expect(screen.getByRole("link", { name: "Review related lesson →" })).toBeTruthy();
});

it.each(["published", "embedded"])("opens the latest available %s lesson from the selected star", async source => {
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith(".ocpack")) return new Response(null, { status: source === "embedded" ? 206 : 200 });
    const local = url.includes("/embedded/");
    if (!local && source === "embedded") return new Response(null, { status: 404 });
    return catalogResponse(local === (source === "embedded") ? [tree, showcaseEntry(tree.packId)] : []);
  });
  vi.stubGlobal("fetch", fetcher);
  openStar(treeStar);
  const link = await screen.findByRole("link", { name: "观看互动精品课 →" });
  expect(link.getAttribute("href")).toBe("/course/g3-tree-planting?version=1.0.0&title=" + encodeURIComponent(tree.title) + "&mode=learn");
  if (source === "embedded") {
    expect(fetcher).toHaveBeenCalledWith(embeddedUrl, expect.objectContaining({ method: "GET", headers: { Range: "bytes=0-0" } }));
  } else {
    expect(fetcher).toHaveBeenCalledWith(tree.archiveUrl, expect.objectContaining({ method: "HEAD" }));
  }
  expect(screen.getByText("精品课就绪")).toBeTruthy();
  expect(tick().selected).not.toBeNull();
  expect(frames.size).toBe(0);
  reopenStar();
  await screen.findByText("精品课就绪");
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith(".ocpack"))).toHaveLength(1);
  act(() => setLocale("en-US", false));
  expect(screen.getByRole("link", { name: "Watch interactive lesson →" }).getAttribute("href")).toBe(
    "/course/g3-tree-planting?version=1.0.0&title=" + encodeURIComponent("How many trees fit along a path?") + "&mode=learn");
});

it.each([tree.archiveUrl, embeddedUrl])("hides a missing archive at %s and retries on reselection", async archive => {
  let missing = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url === archive) return new Response(null, { status: missing ? 404 : 200 });
    if (url.endsWith(".ocpack")) throw new Error("Wrong archive path");
    return catalogResponse(url.includes("/embedded/") && archive !== embeddedUrl ? [] : [tree]);
  });
  vi.stubGlobal("fetch", fetcher);
  openStar(treeStar);
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(archive, expect.anything()));
  expect(screen.queryByRole("link", { name: "观看互动精品课 →" })).toBeNull();
  expect(screen.queryByText("精品课就绪")).toBeNull();
  missing = false;
  reopenStar();
  await screen.findByRole("link", { name: "观看互动精品课 →" });
  expect(screen.getByText("精品课就绪")).toBeTruthy();
});

it("retries a transient live catalog error without remounting the atlas", async () => {
  let attempts = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("/embedded/")) return catalogResponse([]);
    if (url === tree.archiveUrl) return new Response(null);
    if (++attempts === 1) return new Response(null, { status: 503 });
    return catalogResponse([tree]);
  }));
  openStar(treeStar);
  await waitFor(() => expect(attempts).toBe(1));
  expect(screen.queryByText("精品课就绪")).toBeNull();
  reopenStar();
  await screen.findByText("精品课就绪");
  expect(attempts).toBe(2);
});

it("accepts an installed release with the pinned digest without an archive request", async () => {
  installed.mockResolvedValueOnce([{ identity: tree.packId + "@" + tree.version, archiveSha256: tree.archiveSha256 }]);
  const fetcher = vi.fn(async (url: string) => catalogResponse(url.includes("/embedded/") ? [] : [tree]));
  vi.stubGlobal("fetch", fetcher);
  openStar(treeStar);
  await screen.findByText("精品课就绪");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("skips the catalog and link for a star with no course mapping", () => {
  const fetch = vi.fn(async () => catalogResponse([tree]));
  vi.stubGlobal("fetch", fetch);
  openStar(topics[0].topic_id);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: "观看互动精品课 →" })).toBeNull();
  expect(screen.queryByText("精品课就绪")).toBeNull();
});

it("does not advertise a mapped embedded lesson withdrawn from the live catalog", async () => {
  let publish!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { publish = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/embedded/") ? catalogResponse([tree]) : pending));
  openStar("cn:math:g3:tree-planting");
  await act(async () => publish(catalogResponse([])));
  expect(screen.queryByRole("link", { name: "观看互动精品课 →" })).toBeNull();
  expect(screen.queryByText("精品课就绪")).toBeNull();
});

it("caps Android at DPR 1, waits for ignition after flight, and releases a pending frame and canvas", () => {
  const { container, unmount } = render(atlas());
  const canvas = container.querySelector("canvas")!;
  expect([canvas.width, canvas.height]).toEqual([960, 540]);
  expect(transform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
  const opening = tick();
  const arrived = tick(2400);
  expect(arrived.view).not.toEqual(opening.view);
  expect(arrived.igniteFrom).toBe(0);
  expect(tick(igniteDuration(topics.length)).igniteFrom).toBeNull();
  expect(frames.size).toBe(0);
  resize();
  expect(frames.size).toBe(1);
  unmount();
  expect(frames.size).toBe(0);
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  fireEvent(document, new Event("visibilitychange"));
  expect(frames.size).toBe(0);
});

it("restores the DPR transform and repaints an idle atlas only while mounted", () => {
  delete document.documentElement.dataset.runtimePlatform;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { container, unmount } = render(atlas());
  const canvas = container.querySelector("canvas")!;
  const initial = tick();
  expect(frames.size).toBe(0);
  transform.mockClear();
  fireEvent(canvas, new Event("contextrestored"));
  expect(transform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  expect(tick().view).toEqual(initial.view);
  expect(frames.size).toBe(0);
  unmount();
  fireEvent(canvas, new Event("contextrestored"));
  expect(transform).toHaveBeenCalledTimes(1);
  expect(frames.size).toBe(0);
});

it("keeps a visible label when a one-pixel pan moves its indirect blocker offscreen", async () => {
  const { paintAtlas: paint } = await vi.importActual<typeof import("./paint-atlas")>("./paint-atlas");
  const fillText = vi.fn();
  const noop = () => {};
  const ctx = {
    createRadialGradient: () => ({ addColorStop: noop }), clearRect: noop, fillRect: noop, fillText,
    measureText: (label: string) => ({ width: label.length * 13 }),
    beginPath: noop, arc: noop, rect: noop, fill: noop, stroke: noop, strokeText: noop, moveTo: noop, quadraticCurveTo: noop,
  } as unknown as CanvasRenderingContext2D;
  // Names in a plate extend 23px either side, the plain one 17px. AA blocks BB, which would otherwise hide CC.
  const chart = buildAtlas({ rings: [], domains: ["Algebra"], edges: [[0, 2]],
    topics: [["AA", 0, 0, -29, 0], ["BB", 0, 0, 0, 0], ["CC", 0, 0, 24, 0]] });
  const labels = (pan: number) => {
    fillText.mockClear();
    paint(ctx, chart, {
      view: { x: -50 + pan, y: 0, k: 1 }, width: 100, height: 100, time: 0, reduceMotion: true,
      selected: 0, hover: 1, lit: new Map([[2, { ...topics[0], topic_id: "CC", name: "CC" }]]),
      near: new Set(), unveil: false, igniteFrom: null,
    });
    return fillText.mock.calls.map(([text]) => text);
  };
  expect(labels(0)).toContain("CC");
  const panned = labels(-1);
  expect(panned).toContain("CC");
  expect(panned).not.toContain("AA");
  expect(panned).not.toContain("BB");
});

it("wakes for hover, selection, pan, wheel, pinch, resize and updated topics, then sleeps", () => {
  const { container, rerender } = render(atlas(topics.slice(0, 1)));
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  const pointer = (type: string, x: number, pointerId = 1) => {
    fireEvent(canvas, Object.assign(new MouseEvent(type, { clientX: x, clientY: 270 }), { pointerId }));
  };
  const initial = tick(2400);
  expect(frames.size).toBe(0);
  pointer("pointermove", 480);
  expect(tick().hover).toBe(0);
  pointer("pointerleave", 480);
  expect(tick().hover).toBeNull();
  pointer("pointerdown", 480);
  pointer("pointerup", 480);
  expect(tick().selected).toBe(0);
  fireEvent.click(container.querySelector(".star-atlas-close")!);
  expect(tick().selected).toBeNull();
  expect(frames.size).toBe(0);

  pointer("pointerdown", 480);
  pointer("pointermove", 490);
  pointer("pointermove", 520);
  expect(tick().view.x).toBeCloseTo(initial.view.x + 40 / initial.view.k);
  pointer("pointerup", 520);
  expect(tick().selected).toBeNull();
  expect(frames.size).toBe(0);
  fireEvent.wheel(canvas, { clientX: 480, clientY: 270, deltaY: 100 });
  const zoomed = tick();
  expect(zoomed.view.k).toBeLessThan(initial.view.k);
  pointer("pointerdown", 480);
  pointer("pointerdown", 500, 2);
  pointer("pointermove", 510, 2);
  pointer("pointermove", 525, 2);
  pointer("pointercancel", 525, 2);
  pointer("pointerup", 480);
  expect(tick().view.k).toBeCloseTo(zoomed.view.k * 1.5);
  expect(frames.size).toBe(0);

  Object.defineProperty(canvas, "clientWidth", { value: 800 });
  resize();
  expect(tick().width).toBe(800);
  expect(canvas.width).toBe(800);
  rerender(atlas());
  expect(tick().lit.size).toBe(topics.length);
  expect(frames.size).toBe(0);
});

it("resumes a button flight on visibility change and stops after the final paint", () => {
  const { container } = render(atlas());
  tick(4000);
  fireEvent.click(container.querySelector(".star-atlas-chip")!);
  expect(tick().unveil).toBe(true);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  expect(frames.size).toBe(0);
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  tick(4900);
  expect(frames.size).toBe(0);
});

it("draws reduced motion desktop once per change, including instant zoom", () => {
  delete document.documentElement.dataset.runtimePlatform;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { container } = render(atlas());
  const first = tick();
  expect(first.igniteFrom).toBeNull();
  expect(frames.size).toBe(0);
  fireEvent.click(container.querySelector(".star-atlas-zoom button")!);
  expect(tick().view.k).toBeGreaterThan(first.view.k);
  expect(frames.size).toBe(0);
});

it("retains desktop DPR 2 and ambient animation after the opening", () => {
  delete document.documentElement.dataset.runtimePlatform;
  const { container } = render(atlas());
  const canvas = container.querySelector("canvas")!;
  expect([canvas.width, canvas.height]).toEqual([1920, 1080]);
  expect(tick(4000).reduceMotion).toBe(false);
  tick();
  expect(frames.size).toBe(1);
});

it("shows worksheet answers independently of lesson tasks and sleeps after selection", () => {
  const star = topics[0];
  const { container, rerender } = render(atlas([{ ...star, state: "did-it", evidence: {
    ...star.evidence, task_attempts: 2, worksheets: 2, worksheet_attempts: 7, worksheet_correct: 3,
  } }]));
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  tick(2400);
  for (const type of ["pointerdown", "pointerup"]) {
    fireEvent(canvas, Object.assign(new MouseEvent(type, { clientX: 480, clientY: 270 }), { pointerId: 1 }));
  }
  expect(tick().selected).toBe(0);
  const detail = container.querySelector('[role="dialog"] dl')!;
  expect(detail.textContent).toContain("练习卷做过 7 题（对 3 题）");
  expect(detail.textContent).toContain("练习作答2 次");
  const card = detail.closest('[role="dialog"]')!;
  expect(card.textContent).toContain("在练习卷中答对过");
  expect(card.textContent).not.toContain("表示不看提示做对过");
  expect(frames.size).toBe(0);
  withLocale("en-US", () => rerender(atlas([{ ...star, state: "did-it", evidence: {
    ...star.evidence, worksheet_attempts: 1, worksheet_correct: 1,
  } }])));
  expect(card.textContent).toContain("Answered correctly on a worksheet");
  expect(card.textContent).not.toMatch(/without help|without hints/);
  tick();
  expect(frames.size).toBe(0);
  rerender(atlas([{ ...star, state: "practising", evidence: { ...star.evidence, worksheet_attempts: 1 } }]));
  expect(detail.textContent).toContain("做过 1 题（对 0 题）");
  rerender(atlas([star]));
  expect(detail.textContent).not.toContain("练习卷");
  tick();
  expect(frames.size).toBe(0);
});

it("walks the stars with a remote control, opens one, and comes back to it", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { container } = render(<MemoryRouter><StarAtlas guest topics={[]} /></MemoryRouter>);
  const canvas = container.querySelector("canvas")!, model = buildAtlas();
  tick();
  canvas.focus();
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  const first = tick();
  expect(first.cursor).toBe(true);
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  const second = tick();
  expect(model.stars[second.hover!].x).toBeGreaterThan(model.stars[first.hover!].x);
  fireEvent.keyDown(canvas, { key: "Enter" });
  expect(tick().selected).toBe(second.hover);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.activeElement).toBe(canvas);
  expect(tick()).toMatchObject({ selected: null, hover: second.hover, cursor: true });
  for (let i = 0; i < 60 && document.activeElement === canvas; i++) fireEvent.keyDown(canvas, { key: "ArrowDown" });
  expect(document.activeElement?.closest(".star-atlas-controls")).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
  expect(document.activeElement).toBe(canvas);
});

function coneFrame(ms: number) {
  expect(frames.size).toBe(1);
  const [callback] = frames.values();
  frames.clear();
  now = ms;
  callback(now);
  return vi.mocked(paintCone).mock.calls.at(-1)![3];
}

it("stops the cone clock on reduced motion, including a switch during a selection flight", () => {
  delete document.documentElement.dataset.runtimePlatform;
  const atlas = readCurriculum(cnRaw), trace = traceRoots(atlas,atlas.byId.get("CNM-ATRI")!);
  const media = Object.assign(new EventTarget(), { matches:false });
  vi.stubGlobal("matchMedia", () => media);
  const controls = { current: null as ConeControls | null };
  const settings = { domain:null, scope:"all" as const, lit:new Map(), taught:new Map(), courseMarks:new Map() };
  const paint = vi.mocked(paintCone).mockReturnValue([]);
  const { unmount } = render(<ConeSky {...settings} atlas={atlas} trace={null} canvasRef={{ current:null }}
    controlsRef={controls} onPick={() => {}} />);
  coneFrame(16);
  controls.current!.update({ ...settings,trace });
  const moving = coneFrame(48);
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  const stopped = coneFrame(64);
  expect(stopped.time).toBe(moving.time);
  expect(stopped.camera.lift).toBe(1);
  expect(frames.size).toBe(0);
  controls.current!.zoom(1.1);
  expect(coneFrame(1000).time).toBe(stopped.time);
  expect(frames.size).toBe(0);
  media.matches = false;
  media.dispatchEvent(new Event("change"));
  expect(coneFrame(2000).time).toBe(stopped.time);
  expect(coneFrame(2016).time).toBeGreaterThan(stopped.time!);
  unmount();
  expect(frames.size).toBe(0);
  paint.mockRestore();
});

function recordCone() {
  const boxes: number[][] = [], paths: number[] = [];
  const waves: string[][] = [];
  vi.stubGlobal("Path2D", class {
    curves = 0;
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() { this.curves++; }
  });
  const methods = {
    measureText: (text: string) => ({ width:text.length * 14 }),
    createLinearGradient: () => {
      const stops: string[] = [];
      waves.push(stops);
      return { addColorStop: (_offset: number, color: string) => stops.push(color) };
    },
    createRadialGradient: () => ({ addColorStop() {} }),
    roundRect: (x:number,y:number,w:number,h:number) => boxes.push([x,y,x+w,y+h]),
    stroke: (p?: {curves:number}) => { if (p) paths.push(p.curves); },
  };
  const ctx = new Proxy(methods, {
    get: (obj,prop) => Reflect.get(obj,prop) ?? (() => {}),
  }) as unknown as CanvasRenderingContext2D;
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(ctx);
  return { ctx, boxes, paths, waves };
}

function mountCone() {
  const recorded = recordCone();
  const atlas = readCurriculum(cnRaw), trace = traceRoots(atlas,atlas.byId.get("CNM-ATRI")!);
  const controls = { current: null as ConeControls | null };
  const settings = { domain:null, scope:"all" as const, lit:new Map(), taught:new Map(), courseMarks:new Map() };
  const { container, unmount } = render(<ConeSky {...settings} atlas={atlas} trace={null} canvasRef={{ current:null }}
    controlsRef={controls} onPick={() => {}} />);
  const [canvas, labels] = container.querySelectorAll("canvas");
  canvas.setPointerCapture = vi.fn();
  return { ...recorded, controls, settings, trace, canvas, labels, unmount };
}

it("settles the Android 4K cone and its lineage, then releases both layers and every sprite", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(3840);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(2160);
  const { canvas, labels, controls, settings, trace, paths, waves, boxes, unmount } = mountCone();
  const first = coneFrame(0);
  expect([canvas.width,canvas.height,labels.width,labels.height]).toEqual([1280,720,1920,1080]);
  expect(frames.size).toBe(0);
  controls.current!.update({ ...settings, trace:null, domain:1 });
  expect(coneFrame(1000).camera.yaw).toBe(first.camera.yaw);
  expect(frames.size).toBe(0);
  controls.current!.update({ ...settings, trace });
  coneFrame(1016);
  expect(paintCone).toHaveBeenCalledTimes(2);
  expect(coneFrame(1033).camera.lift).toBeGreaterThan(0);
  const settled = coneFrame(1580);
  expect(settled.camera.lift).toBe(1);
  expect(settled.time).toBe(0);
  expect(paths.slice(-8).some(n => n > 0)).toBe(true);
  expect(boxes.length).toBeGreaterThan(0);
  expect(waves).toHaveLength(0);
  expect(frames.size).toBe(0);

  const layers = new Set(vi.mocked(HTMLCanvasElement.prototype.getContext).mock.contexts);
  expect(layers.has(canvas)).toBe(true);
  expect(layers.has(labels)).toBe(true);
  expect([...layers].some(c => c.width === 320)).toBe(true);
  expect([...layers].some(c => c.width === 96)).toBe(true);
  controls.current!.zoom(1.1);
  unmount();
  expect(frames.size).toBe(0);
  for (const layer of layers) expect([layer.width,layer.height]).toEqual([0,0]);
});

it("coalesces Android drag and wheel input at 33 ms and wakes only on changes", () => {
  const { canvas } = mountCone();
  const initial = coneFrame(0);
  sendPointer(canvas,"pointerdown",100,100);
  sendPointer(canvas,"pointermove",120,100);
  coneFrame(16);
  expect(paintCone).toHaveBeenCalledTimes(1);
  sendPointer(canvas,"pointermove",140,100);
  expect(coneFrame(33).camera.yaw).toBeCloseTo(initial.camera.yaw + 40*.007);
  expect(frames.size).toBe(0);
  sendPointer(canvas,"pointermove",160,100);
  sendPointer(canvas,"pointerup",160,100);
  expect(coneFrame(66).camera.yaw).toBeCloseTo(initial.camera.yaw + 60*.007);
  expect(frames.size).toBe(0);
  fireEvent.wheel(canvas, { deltaY:-100 });
  fireEvent.wheel(canvas, { deltaY:-100 });
  coneFrame(82);
  expect(paintCone).toHaveBeenCalledTimes(3);
  const midway = coneFrame(99);
  expect(midway.camera.scale).toBeGreaterThan(initial.camera.scale);
  expect(coneFrame(246).camera.scale).toBeGreaterThan(midway.camera.scale);
  expect(frames.size).toBe(0);
  resize();
  expect(coneFrame(500).camera.scale).toBe(initial.camera.scale);
  expect(frames.size).toBe(0);
});

it("keeps desktop yaw, ambient time and lineage pulses running on consecutive 60 Hz frames", () => {
  delete document.documentElement.dataset.runtimePlatform;
  const { controls, settings, trace, waves, unmount } = mountCone();
  const yaw = coneFrame(100).camera.yaw;
  const next = coneFrame(100 + 1000/60);
  expect(next.camera.yaw).toBeCloseTo(yaw + .000047*1000/60, 8);
  expect(next.time).toBeCloseTo(1/60, 8);
  controls.current!.update({ ...settings, trace });
  expect(coneFrame(800).camera.lift).toBe(1);
  const count = waves.length;
  expect(count).toBeGreaterThan(0);
  coneFrame(800 + 1000/60);
  expect(waves.length).toBeGreaterThan(count);
  expect(frames.size).toBe(1);
  unmount();
  expect(frames.size).toBe(0);
});

it("picks only displayed stars, paints back to front and keeps trace labels apart", () => {
  const atlas = readCurriculum(cnRaw), cone = layoutCone(atlas);
  const frame = { width: 1280, height: 656, inset: 72 };
  const scene = { ...frame, camera: frameCone(cone,frame,false), primary: false, domain: null, trace: null,
    hover: null, lit: new Map(), taught: new Map(), courseMarks: new Map() };
  const { ctx, boxes, paths, waves } = recordCone();
  const dots = paintCone(ctx,atlas,cone,scene);
  expect(dots).toHaveLength(794);
  expect(dots.every((p,i) => !i || p.depth >= dots[i-1].depth)).toBe(true);
  expect(paintCone(ctx,atlas,cone,{...scene,primary:true})).toHaveLength(264);
  expect(paintCone(ctx,atlas,cone,{...scene,domain:1})).toHaveLength(294);
  const selected = atlas.byId.get("CNM-ATRI")!, trace = traceRoots(atlas,selected);
  const camera = framePath(cone,frame,[...trace.active],0,selected);
  paintCone(ctx,atlas,cone,{...scene,camera,trace});
  const before = cone.edges.filter(edge => edge.b === selected || trace.ancestors.has(edge.b));
  const after = cone.edges.filter(edge => edge.a === selected);
  expect(waves.length).toBeGreaterThan(0);
  expect(waves.length).toBeLessThan(before.length + after.length);
  for (const stops of waves) {
    expect(stops.map(color => Number(color.slice(color.lastIndexOf(",")+1,-1)))).toEqual([0,.14,.34,.10,0]);
  }
  // Two passes per direction, the halo and the core, each split by strength.
  const counts = (edges: typeof before) => [false,true].map(soft => edges.filter(e => e.soft === soft).length);
  expect(paths.slice(-8)).toEqual([...counts(before),...counts(before),...counts(after),...counts(after)]);
  expect(boxes.length).toBeGreaterThan(6);
  for (const [i,[l,t,r,b]] of boxes.entries()) {
    expect(boxes.slice(i+1).some(([x,y,u,v]) => l<u && r>x && t<v && b>y)).toBe(false);
  }
});
