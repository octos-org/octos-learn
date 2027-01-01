import assert from "node:assert/strict";
import test from "node:test";
import { isValidTopicId, isValidSuggestionId, topicCatalog } from "./topic-catalog.mjs";
import { validateAnalysisResult } from "./topic-analysis.mjs";

const catalog = topicCatalog();
const slope = "cn:math:g8:linear-functions";
const legacy = "mt_WBdHkc2HTf";

test("native and legacy topic IDs stay unambiguous inside suggestion IDs", () => {
  for (const topic of catalog.list()) assert.ok(isValidTopicId(topic.id), topic.id);
  const ids = [slope, "cn:it:g12:unit-2", legacy, "mt_" + "-".repeat(64)];
  for (const id of ids) {
    assert.ok(isValidTopicId(id));
    for (const target of ["", ...ids]) assert.ok(isValidSuggestionId(`foundation:${id}:${target}`));
  }
  for (const id of [null, [legacy], "mt_", "mt_" + "a".repeat(65), "cn:math:g01:abc", "cn:math:g13:abc",
    "cn:other:g8:abc", "cn:math:g1:a--b", "cn:math:g2:X", slope + ":"]) assert.equal(isValidTopicId(id), false);
  for (const id of [`continue:${slope}`, `other:${slope}:`, `next:${slope}:${legacy}:`, `next:${slope}::${legacy}`]) {
    assert.equal(isValidSuggestionId(id), false);
  }
});

test("canonical lookup is separate from alias resolution and enabled membership", () => {
  assert.equal(catalog.has(legacy), false);
  assert.equal(catalog.hasEnabled(legacy), false);
  assert.equal(catalog.isEnabled(legacy), true);
  assert.equal(catalog.resolveId(legacy), slope);
  assert.equal(catalog.resolveId("mt_unknown"), "mt_unknown");
  assert.deepEqual(catalog.read([legacy]), []);
  assert.deepEqual(catalog.read([legacy, slope, "mt_-3udyo6VyB"], { resolveLegacy: true }), catalog.read([slope]));
  assert.ok(catalog.list().every(topic => Object.isFrozen(topic) && Object.isFrozen(topic.subskills[0])));
  assert.equal(catalog.list({ includeDisabled: true }).length, catalog.metadata.topic_count);
  assert.equal(catalog.list({ includeDisabled: false }).length, catalog.metadata.enabled_topic_count);
  assert.deepEqual([...catalog.enabledSubjects], ["Mathematics"]);
});

// Same first-place cases as learning-coach's topic-analysis tests.
test("bilingual queries rank the intended enabled topic first", () => {
  for (const [expected, queries] of [
    [slope, ["斜率", "一次函数", "求斜率", "如何求斜率？", "slope of a line", "slope", "gradient", "两点作图", "Two point graphs", "斜率 SLOPE"]],
    ["cn:math:g1:additive-comparison", ["比较求差", "连续两问"]],
    ["cn:math:g2:cardinal-directions", ["东南西北", "四个方向"]],
    ["cn:math:g3:number-codes", ["数字编码", "用数字编码表示日期"]],
    ["cn:math:g4:triangle-classification", ["三角形分类", "按边分类"]],
    ["cn:math:g4:day-trip", ["旅游计划"]],
    ["cn:math:g6:water-survey", ["节水方案"]],
    ["cn:math:g6:lunch-survey", ["营养午餐", "读图比较营养午餐方案"]],
    ["cn:math:g2:corners", ["两点之间线段最短", "用无刻度直尺和圆规作等长线段"]],
    ["cn:math:g4:wide-product", ["计算器", "用计算器核查"]],
    ["cn:math:g4:bar-charts", ["复式条形图"]],
    ["cn:math:g5:polygon", ["平行四边形面积", "画对应高"]],
    ["cn:math:g5:factors", ["最大公因数", "最小公倍数"]],
    ["cn:math:g5:sliding-curtain", ["拉窗帘"]],
    ["cn:math:g8:pythagorean-theorem", ["勾股定理"]],
    ["cn:math:g9:inscribed-angle", ["圆周角"]],
    ["cn:math:g5:fraction-sums", ["分数加减"]],
    ["cn:math:g6:circle", ["circle", "圆"]],
    ["cn:math:g6:ratios", ["比", "比？", "ratio"]],
    ["cn:math:g3:fractions", ["fractions"]],
    ["cn:math:g3:perimeter", ["perimeter"]],
    ["cn:math:g9:quadratic-functions", ["quadratic"]],
  ]) {
    for (const query of queries) {
      const hits = catalog.search(query);
      assert.equal(hits[0]?.id, expected, query);
      assert.ok(hits.every(topic => topic.subject === "Mathematics"), query);
    }
  }
});

test("punctuation, stop words and weak fragments respect Coach search boundaries", () => {
  assert.deepEqual(catalog.search("比？"), catalog.search("比"));
  assert.deepEqual(catalog.search("“ratio,”"), catalog.search("ratio"));
  for (const query of ["", "？", "a an the of", "《欧姆定律》"]) assert.deepEqual(catalog.search(query), []);
  assert.equal(catalog.search("《欧姆定律》", 1, { includeDisabled: true })[0].id, "cn:phys:g9:ohm");
  for (const limit of [null, 0, -1, 1.5, 13, "1", NaN]) assert.throws(() => catalog.search("比", limit), /Invalid topic search/);
});

test("disabled subjects are available for explicit catalog inspection only", () => {
  const input = { input_sha256: "input", units: [{ unit_id: "q", content: "学习内容" }] };
  const result = topic_id => ({ schema: 1, input_sha256: "input", units: [
    { unit_id: "q", status: "mapped", topics: [{ topic_id, quote: "学习" }], reason: "test" },
  ] });
  assert.deepEqual(validateAnalysisResult(input, result(slope)), result(slope));
  assert.throws(() => validateAnalysisResult(input, result(legacy)), /catalog reference/);
  for (const [query, subject] of [["欧姆定律", "Physics"], ["光合作用", "Biology"], ["鸦片战争", "History"]]) {
    assert.deepEqual(catalog.search(query), []);
    const [topic] = catalog.search(query, 8, { includeDisabled: true });
    assert.equal(topic.subject, subject);
    assert.ok(catalog.has(topic.id));
    assert.equal(catalog.isSubjectEnabled(subject), false);
    assert.equal(catalog.isEnabled(topic.id), false);
    assert.throws(() => validateAnalysisResult(input, result(topic.id)), /catalog reference/);
  }
});
