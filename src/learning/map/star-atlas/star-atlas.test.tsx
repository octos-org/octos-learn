import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setLocale, withLocale } from "@/i18n";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { showcaseEntry } from "@/test/showcase-catalog";
import { resetEmbeddedCoursePackCatalogCache } from "../../course-pack/course-pack-catalog";
import type { LearningMapTopic } from "../../history/history-api";
import { buildAtlas } from "./atlas-model";
import { igniteDuration, paintAtlas } from "./paint-atlas";
import { StarAtlas } from "./star-atlas";

const installed = vi.hoisted(() => vi.fn(async () => [] as { identity: string; archiveSha256: string }[]));
vi.mock("../../course-pack/course-pack-store", () => ({ listInstalledCoursePacks: installed }));

vi.mock("./paint-atlas", async (original) => ({
  ...await original<typeof import("./paint-atlas")>(),
  paintAtlas: vi.fn(),
}));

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

const tree = { ...showcaseEntry("g3-tree-planting", "1.0.0"), title: "植树问题三大情形：为什么棵数有时加 1、有时减 1？" };
const treeStar = "cn:math:g3:tree-planting";
const embeddedUrl = tree.archiveUrl.replace("/api/learn/course-packs", "/course-packs/embedded");
const catalogResponse = (packs: unknown[]) => Response.json({ schemaVersion: 1, generatedAt: "local", packs });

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
  expect(link.getAttribute("href")).toBe("/course/g3-tree-planting?version=1.0.0&title=" + encodeURIComponent(tree.title));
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
    "/course/g3-tree-planting?version=1.0.0&title=" + encodeURIComponent("How many trees fit along a path?"));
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
    createRadialGradient: () => ({ addColorStop: noop }), fillRect: noop, fillText,
    beginPath: noop, arc: noop, fill: noop, stroke: noop,
  } as unknown as CanvasRenderingContext2D;
  // Each label extends 17px either side. AA blocks BB, which would otherwise hide CC.
  const chart = buildAtlas({ rings: [], domains: ["Algebra"], edges: [],
    topics: [["AA", 0, 0, -23, 0], ["BB", 0, 0, 0, 0], ["CC", 0, 0, 24, 0]] });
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
