import { expect, it } from "vitest";
import { withLocale } from "@/i18n";
import { topicLabel } from "../taxonomy-labels";
import { buildAtlas, fitCircle } from "./atlas-model";
import { paintAtlas, STAGE_TITLE, stageReach } from "./paint-atlas";

const atlas = buildAtlas(), inset = 72;
/** Every text painted on a screen of this size, at this many times the zoom of its primary overview. */
function painted(width: number, height: number, closer: number) {
  const texts: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (own, key: string) => key in own ? own[key] : key === "measureText" ? (text: string) => ({ width: text.length * 13 })
      : key === "createRadialGradient" ? () => ({ addColorStop() {} }) : key === "fillText" ? (text: string) => { texts.push(text); } : () => {},
    set: (own, key: string, value) => { own[key] = value; return true; },
  });
  const view = fitCircle(stageReach(atlas, 0), width, height - inset - STAGE_TITLE);
  withLocale("zh-CN", () => paintAtlas(ctx as unknown as CanvasRenderingContext2D, atlas, {
    view: { ...view, k: view.k * closer }, width, height, inset, time: 0, reduceMotion: true, scope: "primary",
    lit: new Map(), near: new Set(), unveil: true, selected: null, hover: null, igniteFrom: null,
  }));
  return texts;
}

it("names the domains and not the topics in the overview, however large the screen", () => {
  const topics = withLocale("zh-CN", () => new Set(atlas.stars.map(star => topicLabel(star.id, star.id))));
  for (const [width, height] of [[960, 494], [1440, 836], [1920, 1016], [2560, 1376], [3840, 2096]]) {
    const texts = painted(width, height, 1), at = `${width}×${height}`;
    expect(texts.filter(text => topics.has(text)), at).toEqual([]);
    expect(texts, at).toEqual(expect.arrayContaining(["数与运算", "方程与函数", "平面几何", "立体与解析几何", "统计与概率", "思维专题"]));
  }
  expect(painted(1920, 1016, 1.5).filter(text => topics.has(text)).length).toBeGreaterThan(10);
});
