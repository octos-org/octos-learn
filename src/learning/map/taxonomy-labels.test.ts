import { expect, it } from "vitest";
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

it("paints all three populated school rings in solid gold with their school labels", () => {
  const atlas = buildAtlas();
  const labels: string[] = [], strokes: [string, number[]][] = [];
  let dash: number[] = [];
  const ctx = {
    strokeStyle: "",
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {}, beginPath() {}, arc() {}, fill() {},
    setLineDash(value: number[]) { dash = value; },
    stroke() { strokes.push([this.strokeStyle, dash]); },
    fillText(text: string) { labels.push(text); },
  };
  withLocale("zh-CN", () => paintAtlas(ctx as unknown as CanvasRenderingContext2D, atlas, {
    view: { x: 0, y: 0, k: 1 }, width: 1000, height: 800, time: 0, reduceMotion: true,
    lit: new Map(), near: new Set(), unveil: false, selected: null, hover: null, igniteFrom: null,
  }));
  expect(labels.slice(0, 3)).toEqual(["启明部 · 小学", "星辉部 · 初中", "星穹部 · 高中"]);
  expect(strokes.slice(0, 3)).toEqual(Array(3).fill(["rgba(242,199,102,0.12)", []]));
});
