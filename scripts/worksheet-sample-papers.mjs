// Writes sample quizzes from the worksheet bank, with answers and explanations, for a person to read through.
//
//   node scripts/worksheet-sample-papers.mjs OUTPUT.md [seed]
//
// It costs nothing: no model, no network, no account. The same seed gives the same papers. The five papers are what one
// learner would get in a row, so no family's numbers repeat between them.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { BANK_ID, BANK_VERSION, MIXED, QUESTIONS, TOPICS, instances, pickQuestions } from "../services/learning-history/worksheet-bank/index.mjs";
import { CURATED } from "../services/learning-history/worksheet-bank/curated.mjs";

const [output, seedText = "1"] = process.argv.slice(2);
if (!output || !/^\d+$/u.test(seedText)) { console.error("Usage: node scripts/worksheet-sample-papers.mjs OUTPUT.md [seed]"); process.exit(2); }
let state = Number(seedText);
/** Mulberry32: chance that can be repeated. */
const random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const PAPERS = [
  { style: "thinking", topic: MIXED }, { style: "thinking", topic: MIXED }, { style: "foundation", topic: MIXED },
  { style: "thinking", topic: "intervals" }, { style: "thinking", topic: "reasoning" },
];
const STYLE = { foundation: "夯实基础", thinking: "思维进阶" }, LEVEL = { 1: "★", 2: "★★", 3: "★★★" };
const answerOf = question => question.kind === "choice" ? question.answer
  : question.answer_format === "row" ? question.blanks.map((blank, index) => `${blank} ${question.accepted[0][index]}`).join("，")
    : question.accepted.map(([answer]) => answer).join(" 或 ") + (question.accepted.length > 1 ? "（写出一个就对）" : "");

const now = Date.parse("2026-03-02T10:00:00Z"), papers = [];
let history = [];
for (const [day, request] of PAPERS.entries()) {
  const at = now + day * 86_400_000, questions = pickQuestions({ size: 5, ...request, history, now: at, random });
  papers.push({ ...request, questions });
  history = [...questions.map(({ family_id, instance_id }) => ({ family_id, instance_id, status: "correct", created_at: new Date(at).toISOString() })), ...history];
}
const total = QUESTIONS.reduce((sum, family) => sum + instances(family).length, 0);
const text = [
  "# 样卷：二年级下学期 · 5 套小测，每套 5 题", "",
  `题库 \`${BANK_ID}\` ${BANK_VERSION}：${QUESTIONS.length - CURATED.length} 个参数化题族，${CURATED.length} 道精选题，一共能出 ${total} 道不同的题。由脚本生成（种子 ${seedText}），没有调用任何模型。`, "",
  "★ 是热身，★★ 要想一想，★★★ 是有挑战的题。答案和讲解都在每套题的后面，讲解就是交卷以后学生看到的那几句话。", "",
  ...papers.flatMap(({ style, topic, questions }, index) => [
    `## 第 ${index + 1} 套：${topic === MIXED ? "综合" : TOPICS[topic]}（${STYLE[style]}）`, "",
    ...questions.flatMap((question, at) => [
      `**${at + 1}.** ${question.prompt}（${TOPICS[question.topic]} ${LEVEL[question.level]}）`, "",
      ...(question.kind === "choice" ? [question.options.map((option, which) => `${"ABCD"[which]}. ${option}`).join("　　"), ""]
        : question.blanks ? [question.blanks.map(blank => `${blank}：______`).join("　　"), ""] : []),
    ]),
    "### 答案和讲解", "",
    ...questions.flatMap((question, at) => [`${at + 1}. **${answerOf(question)}**　${question.explanation}`]), "",
  ]),
  "## 看的时候可以留意", "",
  "- 题目读起来顺不顺，有没有哪句话学生会误会。", "- 每套的难度：太容易、刚好，还是太难。", "- 哪几题学生会觉得有意思，哪几题像普通口算。", "- 讲解是不是一看就懂，会不会太长。", "",
].join("\n");
await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, text);
console.log(`Wrote ${papers.length} papers, ${papers.length * 5} questions, to ${resolve(output)}`);
