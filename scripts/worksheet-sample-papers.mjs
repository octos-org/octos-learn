// Writes sample quizzes from the worksheet bank, with answers and explanations, for a person to read through.
//
//   node scripts/worksheet-sample-papers.mjs OUTPUT.md [seed]
//
// It costs nothing: no model, no network, no account. The same seed gives the same papers. The five papers are what one
// learner would get in a row, so no family's numbers repeat between them.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { BANK_ID, BANK_VERSION, MIXED, QUESTIONS, TOPICS, instances } from "../services/learning-history/worksheet-bank/index.mjs";
import { CURATED } from "../services/learning-history/worksheet-bank/curated.mjs";
import { WARM_UPS } from "../services/learning-history/worksheet-bank/warm-ups.mjs";
import { describeWorksheetDiagram } from "../services/learning-history/worksheet-request.mjs";
import { composeSheet, publicWorksheet } from "../services/learning-history/worksheet-packs.mjs";

const [output, seedText = "1"] = process.argv.slice(2);
if (!output || !/^\d+$/u.test(seedText)) { console.error("Usage: node scripts/worksheet-sample-papers.mjs OUTPUT.md [seed]"); process.exit(2); }
/** Mulberry32: chance that can be repeated. */
const chance = state => () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const PAPERS = [
  { style: "thinking", topic: MIXED }, { style: "thinking", topic: MIXED }, { style: "foundation", topic: MIXED },
  { style: "thinking", topic: "intervals" }, { style: "challenge", topic: MIXED },
];
const STYLE = { foundation: "夯实基础", thinking: "思维进阶", challenge: "奥赛挑战" }, LEVEL = { 1: "★", 2: "★★", 3: "★★★", 4: "★★★★", 5: "★★★★★" };
const answerOf = question => question.kind === "choice" ? question.answer
  : question.answer_format === "row" ? question.blanks.map((blank, index) => `${blank} ${question.accepted[0][index]}`).join("，")
    : question.accepted.map(([answer]) => answer).join(" 或 ") + (question.accepted.length > 1 ? "（写出一个就对）" : "");

const now = Date.parse("2026-03-02T10:00:00Z"), papers = [];
// Warm-ups have a chance of their own, so that with and without them the questions of a seed are the same.
const forQuestions = chance(Number(seedText)), forWarmUps = chance(Number(seedText) + 1_000_000);
const profile = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring" };
let history = [];
for (const [day, request] of PAPERS.entries()) {
  const at = now + day * 86_400_000, context = { profile, history, now: at }, asked = { pack_id: BANK_ID, diagrams: true, language: "zh-CN", question_count: 5, ...request };
  const { questions } = composeSheet(asked, { ...context, random: forQuestions }), { warm_ups } = composeSheet({ ...asked, warmup_count: 3 }, { ...context, random: forWarmUps });
  const sheet = { language: "zh-CN", questions, warm_ups }, { sections, items } = publicWorksheet(sheet, {});
  papers.push({ ...request, sections, questions: [...warm_ups, ...questions].map((question, index) => ({ ...question, label: items[index].label, section_id: items[index].section_id })) });
  history = [...[...warm_ups, ...questions].map(({ family_id, instance_id }) => ({ family_id, instance_id, status: "correct", created_at: new Date(at).toISOString() })), ...history];
}
const total = QUESTIONS.reduce((sum, family) => sum + instances(family).length, 0);
const text = [
  "# 样卷：二年级下学期 · 5 套小测，每套热身 3 题，正卷 5 题", "",
  `题库 \`${BANK_ID}\` ${BANK_VERSION}：${QUESTIONS.length - CURATED.length} 个参数化题族，${CURATED.length} 道精选题，正卷一共能出 ${total} 道不同的题。热身另有 ${WARM_UPS.length} 种口算，能出 ${WARM_UPS.reduce((sum, family) => sum + instances(family).length, 0)} 道。由脚本生成（种子 ${seedText}），没有调用任何模型。`, "",
  "热身是本学期的口算，不算进正卷的题数。出卷时热身可以填 0 到 20 题，正卷 1 到 20 题，这里是默认的 3 加 5。正卷里 ★ 是基础题，★★ 要想一想，★★★ 是有挑战的题。答案和讲解都在每套题的后面，讲解就是交卷以后学生看到的那几句话。", "",
  ...papers.flatMap(({ style, topic, sections, questions }, index) => [
    `## 第 ${index + 1} 套：${topic === MIXED ? "综合" : TOPICS[topic]}（${STYLE[style]}）`, "",
    ...sections.flatMap(section => [`### ${section.title}`, "", ...questions.filter(question => question.section_id === section.section_id).flatMap(question => [
      `**${question.label}.** ${question.prompt}${Object.hasOwn(TOPICS, question.topic) ? `（${TOPICS[question.topic]} ${LEVEL[question.level]}）` : ""}`, "",
      ...(question.diagram ? [describeWorksheetDiagram(question.diagram), ""] : []),
      ...(question.kind === "choice" ? [question.options.map((option, which) => `${"ABCD"[which]}. ${option}`).join("　　"), ""]
        : question.blanks ? [question.blanks.map(blank => `${blank}：______`).join("　　"), ""] : []),
    ])]),
    "### 答案和讲解", "",
    ...questions.map(question => `- ${question.label}. **${answerOf(question)}**　${question.explanation}`), "",
  ]),
  "## 看的时候可以留意", "",
  "- 题目读起来顺不顺，有没有哪句话学生会误会。", "- 热身题够不够轻松，能不能很快做完。", "- 每套的难度：太容易、刚好，还是太难。", "- 哪几题学生会觉得有意思，哪几题像普通口算。", "- 讲解是不是一看就懂，会不会太长。", "",
].join("\n");
await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, text);
console.log(`Wrote ${papers.length} papers, ${papers.reduce((sum, paper) => sum + paper.questions.length, 0)} questions, to ${resolve(output)}`);
