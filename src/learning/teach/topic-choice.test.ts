import { describe, expect, it } from "vitest";
import primary from "../../../data/cn-k12-taxonomy/subjects/mathematics-primary.json";
import secondary from "../../../data/cn-k12-taxonomy/subjects/mathematics-secondary.json";
import { TOPIC_NAME_CATALOGS, topicNameLabels } from "../map/taxonomy-labels";
import { searchStarTopics, topicFromChoice } from "./topic-choice";

const english = {
  "cn:math:g8:linear-functions": "Slope of a line",
  "cn:math:g8:proportional-functions": "Plotting Linear Graphs",
  "cn:math:g10:trigonometric-functions": "Sine and the unit circle",
};
const chinese = { "cn:math:g8:linear-functions": "直线的斜率", "cn:math:g8:proportional-functions": "画一次函数图像", "cn:math:g10:trigonometric-functions": "单位圆与正弦" };

describe("star topic search", () => {
  it.each([
    ["斜率", "cn:math:g8:linear-functions"],
    ["圆周率", "cn:math:g6:circle"],
    ["单位圆", "cn:math:g10:trigonometric-functions"],
    ["样本空间", "cn:math:g10:classical-probability"],
  ])("suggests the localized curriculum topic for %s", (query, starTopicId) => {
    const labels = topicNameLabels("zh-CN");
    const results = searchStarTopics(query, TOPIC_NAME_CATALOGS, labels, new Set());
    expect(results[0]).toMatchObject({ starTopicId, name: labels[starTopicId] });
  });

  it("suggests a topic that lists each Chinese math keyword in the source curriculum", () => {
    const topics = [...primary.topics, ...secondary.topics];
    const byId = new Map(topics.map(t => [t.id, t.keywords]));
    const keywords = new Set(topics.flatMap(t => t.keywords).filter(k => /\p{Script=Han}/u.test(k)));
    const labels = topicNameLabels("zh-CN");
    const lit = new Set<string>();
    const missing = [...keywords].filter(k => {
      const results = searchStarTopics(k, TOPIC_NAME_CATALOGS, labels, lit);
      return !results.some(result => byId.get(result.starTopicId)?.includes(k));
    });
    expect(missing).toEqual([]);
  });

  it("finds stars by name in any language and shows the learner's language", () => {
    expect(searchStarTopics("slope", [english, chinese], chinese, new Set())).toEqual([
      { starTopicId: "cn:math:g8:linear-functions", name: "直线的斜率", lit: false },
    ]);
    expect(searchStarTopics("斜率", [english, chinese], english, new Set(["cn:math:g8:linear-functions"]))).toEqual([
      { starTopicId: "cn:math:g8:linear-functions", name: "Slope of a line", lit: true },
    ]);
  });

  it("matches word prefixes and ranks lit stars first among equal matches", () => {
    const results = searchStarTopics("lin", [english], english, new Set(["cn:math:g8:proportional-functions"]));
    expect(results.map((result) => result.starTopicId)).toEqual(["cn:math:g8:proportional-functions", "cn:math:g8:linear-functions"]);
  });

  it("returns nothing for an empty query", () => {
    expect(searchStarTopics("  ", [english], english, new Set())).toEqual([]);
  });
});

describe("topic choice", () => {
  it("classifies a chosen star as lit or unlit", () => {
    expect(topicFromChoice({ kind: "star", starTopicId: "cn:math:g8:linear-functions", name: "Slope of a line", lit: true }))
      .toEqual({ text: "Slope of a line", type: "on_map_lit", starTopicId: "cn:math:g8:linear-functions" });
    expect(topicFromChoice({ kind: "star", starTopicId: "cn:math:g8:linear-functions", name: "Slope of a line", lit: false }).type).toBe("on_map_unlit");
  });

  it("classifies a free topic by whether the learner says it is math", () => {
    expect(topicFromChoice({ kind: "free", text: " Prime numbers in nature ", isMath: true }))
      .toEqual({ text: "Prime numbers in nature", type: "math_off_map" });
    expect(topicFromChoice({ kind: "free", text: "Dinosaurs", isMath: false }).type).toBe("other");
  });
});
