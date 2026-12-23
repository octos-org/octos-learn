// Worksheet content, private to this service. A worksheet sent to the page is built field by field from here
// (`publicWorksheet`), so an answer cannot reach it by being added to a question later.
import { WORKSHEET_SIZES } from "./worksheet-request.mjs";
import { BANK_ID, BANK_VERSION, MIXED, STYLES, TOPICS, pickQuestions } from "./worksheet-bank/index.mjs";

const MARGIN = 32, WIDTH = 936, INSET = 24, GAP = 24;
const HEADER = { x: MARGIN, y: 24, width: WIDTH, height: 80 };
const FOOTER_HEIGHT = 74;
const ANSWER_HEIGHT = 200, SCRATCH_HEIGHT = 230, CHOICE_HEIGHT = 76;
/** Kept free under every question for its result and explanation, so that nothing moves once there is ink. */
export const RESULT_HEIGHT = 176;

/** How high a prompt is when set in the page's size: 38 a line, about 24 Chinese characters to a line. */
function promptHeight(text) {
  const width = [...text].reduce((sum, character) => sum + (character.charCodeAt(0) < 256 ? .58 : 1), 0);
  return Math.max(84, Math.ceil(width / 23.5) * 38 + 20);
}

/** Boxes in board coordinates, one question under another. A worksheet keeps the coordinates it was created with. */
function layout(questions) {
  let y = HEADER.y + HEADER.height + 16;
  const boxes = questions.map(question => {
    const top = y + promptHeight(question.prompt) + 8, choice = question.kind === "choice";
    const height = top - y + (choice ? CHOICE_HEIGHT : SCRATCH_HEIGHT) + 12 + RESULT_HEIGHT;
    const item_bbox = { x: MARGIN, y, width: WIDTH, height };
    y += height + GAP;
    if (choice) return { item_bbox };
    const answerWidth = question.blanks ? Math.min(560, question.blanks.length * 220) : 300, x = MARGIN + INSET;
    return { item_bbox, answer_bbox: { x, y: top, width: answerWidth, height: ANSWER_HEIGHT },
      scratch_bbox: { x: x + answerWidth + 32, y: top, width: WIDTH - INSET * 2 - answerWidth - 32, height: SCRATCH_HEIGHT } };
  });
  const footer = { x: MARGIN, y, width: WIDTH, height: FOOTER_HEIGHT };
  return { frame: { x: 0, y: 0, width: MARGIN * 2 + WIDTH, height: footer.y + footer.height + 24 }, header: { ...HEADER }, footer, boxes };
}

const PROTOTYPE = {
  pack_id: "prototype-three", pack_version: "0.2.0",
  title: { "zh-CN": "小练习", "en-US": "Practice sheet" },
  questions: language => [
    {
      kind: "choice", options: ["5", "6", "8", "20"], answer: "6",
      prompt: { "zh-CN": "把 24 张贴纸平均分给 4 个同学，每人几张？", "en-US": "Share 24 stickers equally among 4 classmates. How many does each one get?" }[language],
      explanation: { "zh-CN": "平均分成 4 份，用除法。24 ÷ 4 = 6，每人 6 张。", "en-US": "Sharing equally among 4 is division. 24 ÷ 4 = 6, so each one gets 6." }[language],
    },
    {
      kind: "fill_blank", answer_format: "number", accepted: [["14"]],
      prompt: { "zh-CN": "36 + □ = 50，□ 里应该填几？", "en-US": "36 + □ = 50. What number goes in the box?" }[language],
      explanation: { "zh-CN": "从总数里去掉知道的那一部分。50 - 36 = 14，所以填 14。", "en-US": "Take the part you know away from the whole. 50 - 36 = 14, so it is 14." }[language],
    },
    {
      kind: "calculation", answer_format: "number", accepted: [["35"]],
      prompt: { "zh-CN": "列竖式计算：63 - 28", "en-US": "Work it out in columns: 63 - 28" }[language],
      explanation: { "zh-CN": "个位 3 不够减 8，从十位借 1。13 - 8 = 5，5 - 2 = 3，结果是 35。", "en-US": "3 ones are not enough to take 8 away, so borrow a ten. 13 - 8 = 5 and 5 - 2 = 3, which makes 35." }[language],
    },
  ],
};

/**
 * The questions of a new sheet, or null when the request is not one a sheet can be made from. The bank is written in
 * Chinese, so its sheets are, whatever the language of the page.
 */
export function composeSheet({ pack_id, language, size, style, topic }, { history, now, random }) {
  if (pack_id === PROTOTYPE.pack_id) {
    if (size !== undefined || style !== undefined || topic !== undefined) return null;
    return { pack_id, pack_version: PROTOTYPE.pack_version, language, title: PROTOTYPE.title[language], questions: PROTOTYPE.questions(language) };
  }
  if (pack_id !== BANK_ID || !WORKSHEET_SIZES.includes(size) || !STYLES.includes(style) || !(topic === MIXED || Object.hasOwn(TOPICS, topic))) return null;
  return { pack_id, pack_version: BANK_VERSION, language: "zh-CN", title: `${topic === MIXED ? "综合" : TOPICS[topic]}小测`,
    questions: pickQuestions({ size, style, topic, history: history(), now, random }) };
}

const itemId = index => `q${index + 1}`;
const choiceId = index => String.fromCharCode(97 + index);

/** Everything the page may know about a worksheet. Each field is named here on purpose. */
export function publicWorksheet(sheet, { worksheetId, sessionId, createdAt }) {
  const { frame, header, footer, boxes } = layout(sheet.questions);
  return {
    format: "octos.worksheet", version: 1,
    worksheet_id: worksheetId, session_id: sessionId, pack_id: sheet.pack_id, pack_version: sheet.pack_version,
    language: sheet.language, title: sheet.title, created_at: createdAt, frame, header, footer,
    items: sheet.questions.map((question, index) => ({
      item_id: itemId(index), label: String(index + 1), kind: question.kind, prompt: question.prompt,
      ...(question.kind === "choice" ? { choices: question.options.map((text, at) => ({ choice_id: choiceId(at), text })) }
        : { answer_format: question.answer_format, ...(question.blanks ? { blanks: question.blanks } : {}) }),
      ...boxes[index],
    })),
  };
}

/** What stays here: the answer, how it is judged, the explanation, and which question of the bank it was. */
export const answerKeys = sheet => sheet.questions.map((question, index) => {
  const { kind, prompt: _prompt, options, answer, ...key } = question;
  return { item_id: itemId(index), key: { ...key, kind, ...(kind === "choice" ? { choice_id: choiceId(options.indexOf(answer)) } : {}) } };
});
