import { expect, it, vi } from "vitest";
import { withLocale } from "@/i18n";
import config from "../../../data/cn-k12-taxonomy/config.json";
import { DOMAIN_LABELS, SUBJECT_LABELS, topicLabel } from "./taxonomy-labels";
import { topicDraft } from "./topic-prompts";
import { buildAtlas } from "./star-atlas/atlas-model";
import { paintAtlas } from "./star-atlas/paint-atlas";

it("localizes every configured subject and domain when the locale changes", () => {
  const subjects = Object.entries(config.subjects);
  expect(subjects).toHaveLength(10);
  for (const locale of ["zh-CN", "en-US"] as const) {
    withLocale(locale, () => {
      const label = locale === "zh-CN" ? "nameZh" : "nameEn";
      expect(SUBJECT_LABELS).toEqual(Object.fromEntries(subjects.map(([key, item]) => [key, item[label]])));
      expect(DOMAIN_LABELS).toEqual(Object.fromEntries(subjects.flatMap(([, item]) => item.domains.map(d => [d.key, d[label]]))));
    });
  }
});

it("resolves legacy award and draft IDs in both languages", async () => {
  const old = "mt_WBdHkc2HTf";
  expect(topicLabel(old, "fallback", "zh-CN")).toBe("一次函数的图像与性质");
  expect(topicLabel(old, "fallback", "en-US")).toBe("Linear Functions, Slope and Intercept");
  expect(await topicDraft(old, "fallback", "try")).toBe(await topicDraft("cn:math:g8:linear-functions", "fallback", "try"));
});

it("paints three school orbits with a visible label on each in the overview", () => {
  const atlas = buildAtlas();
  const width = 1000, height = 800, k = 0.5;
  const labels = new Map<string, [number, number]>();
  const orbits: [number, number][] = [];
  // The rings are engraved as paths in map units and scaled onto the screen.
  let scale = 1;
  class Path { ellipses: [number, number][] = []; moveTo() {} lineTo() {} closePath() {} arc(_x: number, _y: number, r: number) { this.ellipses.push([r, r]); } }
  vi.stubGlobal("Path2D", Path);
  const noop = () => {};
  const ctx = {
    createRadialGradient: () => ({ addColorStop: noop }), clearRect: noop, fillRect: noop, fill: noop, save: noop, restore: noop,
    translate: noop, rotate: noop, moveTo: noop, lineTo: noop, closePath: noop, strokeText: noop, beginPath: noop, arc: noop, setLineDash: noop, scale: (by: number) => { scale *= by; }, drawImage: noop,
    measureText: (text: string) => ({ width: text.length * 13 }),
    stroke(path?: Path) { for (const [rx, ry] of path?.ellipses ?? []) orbits.push([rx * scale, ry * scale]); },
    fillText(text: string, x: number, y: number) { labels.set(text, [x, y]); },
  };
  withLocale("zh-CN", () => paintAtlas(ctx as unknown as CanvasRenderingContext2D, atlas, {
    view: { x: 0, y: 0, k }, width, height, time: 0, reduceMotion: true,
    lit: new Map(), near: new Set(), unveil: false, selected: null, hover: null, igniteFrom: null,
  }));
  vi.unstubAllGlobals();
  ["启明部 · 小学", "星辉部 · 初中", "星穹部 · 高中"].forEach((label, i) => {
    const ring = orbits.filter(([rx]) => Math.abs(rx - atlas.rings[i] * k) < .01);
    expect(ring).toHaveLength(1);
    const [rx, ry] = ring[0];
    expect(ry).toBe(rx);
    expect(labels.has(label)).toBe(true);
    const [x, y] = labels.get(label)!;
    // Each name stands just outside its own orbit, and nearer to it than to any other.
    const away = atlas.rings.map(r => Math.hypot(x - width / 2, y - height / 2) - r * k);
    expect(away[i]).toBeGreaterThanOrEqual(0);
    expect(Math.min(...away.map(Math.abs))).toBe(Math.abs(away[i]));
  });
});
