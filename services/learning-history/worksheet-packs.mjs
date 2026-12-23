// Worksheet content, private to this service. A worksheet sent to the page is built field by field from here
// (`publicWorksheet`), so an answer cannot reach it by being added to a question later.
import { QUESTION_COUNT, WARM_UP_COUNT, isCount } from "./worksheet-request.mjs";
import { BANK_ID, BANK_VERSION, MIXED, STYLES, TOPICS, pickQuestions, pickWarmUps } from "./worksheet-bank/index.mjs";

const MARGIN = 32, WIDTH = 936, INSET = 24, GAP = 24;
const HEADER = { x: MARGIN, y: 24, width: WIDTH, height: 80 };
const FOOTER_HEIGHT = 74;
const ANSWER_HEIGHT = 200, SCRATCH_HEIGHT = 230, CHOICE_HEIGHT = 76;
const HEADING_HEIGHT = 44;
/** One of two short questions side by side. The page makes room for its result itself, once there is one. */
const CELL = { gap: 16, inset: 16, prompt: 56, answer: 190, height: 130, bottom: 12, text: 9 };
/** Kept free under every question for its result and explanation, so that nothing moves once there is ink. */
export const RESULT_HEIGHT = 176;

/** How high a prompt is when set in the page's size: 38 a line, about 24 Chinese characters to a line. */
const textWidth = text => [...text].reduce((sum, character) => sum + (character.charCodeAt(0) < 256 ? .58 : 1), 0);
const promptHeight = text => Math.max(84, Math.ceil(textWidth(text) / 23.5) * 38 + 20);
/** One number to write, and a prompt of one line. */
const fitsCell = question => question.kind !== "choice" && !question.blanks && textWidth(question.prompt) <= CELL.text;

/**
 * Boxes in board coordinates, one question under another; in a part with `pairs`, short ones two to a row. A worksheet
 * keeps the coordinates it was created with.
 */
function layout(sections) {
  let y = HEADER.y + HEADER.height + 16;
  const placed = sections.map(section => {
    const heading = section.title === undefined ? undefined : { x: MARGIN, y, width: WIDTH, height: HEADING_HEIGHT };
    if (heading) y += HEADING_HEIGHT + 8;
    /** The left one of a row that is still open. */
    let left = null;
    const boxes = section.questions.map(question => {
      if (section.pairs && fitsCell(question)) {
        const width = (WIDTH - CELL.gap) / 2, height = CELL.prompt + CELL.height + CELL.bottom, right = left;
        const item_bbox = { x: right ? MARGIN + width + CELL.gap : MARGIN, y: right ? right.y : y, width, height };
        left = right ? null : item_bbox;
        if (left) y += height + CELL.gap;
        const x = item_bbox.x + CELL.inset, top = item_bbox.y + CELL.prompt;
        return { compact: true, item_bbox, answer_bbox: { x, y: top, width: CELL.answer, height: CELL.height },
          scratch_bbox: { x: x + CELL.answer + 14, y: top, width: width - CELL.inset * 2 - CELL.answer - 14, height: CELL.height } };
      }
      left = null;
      const top = y + promptHeight(question.prompt) + 8, choice = question.kind === "choice";
      const height = top - y + (choice ? CHOICE_HEIGHT : SCRATCH_HEIGHT) + 12 + RESULT_HEIGHT;
      const item_bbox = { x: MARGIN, y, width: WIDTH, height };
      y += height + GAP;
      if (choice) return { item_bbox };
      const answerWidth = question.blanks ? Math.min(560, question.blanks.length * 220) : 300, x = MARGIN + INSET;
      return { item_bbox, answer_bbox: { x, y: top, width: answerWidth, height: ANSWER_HEIGHT },
        scratch_bbox: { x: x + answerWidth + 32, y: top, width: WIDTH - INSET * 2 - answerWidth - 32, height: SCRATCH_HEIGHT } };
    });
    return { heading, boxes };
  });
  const footer = { x: MARGIN, y, width: WIDTH, height: FOOTER_HEIGHT };
  return { frame: { x: 0, y: 0, width: MARGIN * 2 + WIDTH, height: footer.y + footer.height + 24 }, header: { ...HEADER }, footer, placed };
}

/**
 * A pack, one for each curriculum and stage of school:
 * - `stages`: whom it is written for, as a learner's profile names them. A pack without any is asked for by name only.
 * - `compose(request, context)`: the title and the questions, or null when the request is not one it can be made from.
 * - `warmUps({ count, ...context })`, optional: so many plain questions of that stage to begin with, in `language`.
 * `context` has this learner's earlier questions, the time, and the source of chance. Nothing outside the packs knows
 * what a warm-up asks.
 */
const PROTOTYPE_QUESTIONS = language => [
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
];
const PROTOTYPE = {
  pack_id: "prototype-three", pack_version: "0.2.0", stages: [],
  compose: ({ language, ...rest }) => Object.keys(rest).length ? null
    : { language, title: { "zh-CN": "小练习", "en-US": "Practice sheet" }[language], questions: PROTOTYPE_QUESTIONS(language) },
};

/** The bank is written in Chinese, so its sheets are, whatever the language of the page. */
const CN_G2_SPRING = {
  pack_id: BANK_ID, pack_version: BANK_VERSION, language: "zh-CN",
  stages: [{ region_curriculum: "cn_mainland", grade_term: "primary_2_spring" }],
  compose: ({ language: _page, question_count, style, topic, ...rest }, context) =>
    Object.keys(rest).length || !isCount(QUESTION_COUNT, question_count) || !STYLES.includes(style) || !(topic === MIXED || Object.hasOwn(TOPICS, topic)) ? null
      : { language: "zh-CN", title: `${topic === MIXED ? "综合" : TOPICS[topic]}小测`, questions: pickQuestions({ size: question_count, style, topic, ...context }) },
  warmUps: pickWarmUps,
};

export const PACKS = Object.freeze([PROTOTYPE, CN_G2_SPRING]);

const writtenFor = (pack, profile) => pack.stages.some(stage => stage.region_curriculum === profile?.region_curriculum && stage.grade_term === profile?.grade_term);

/**
 * The questions of a new sheet, or null when the request is not one a sheet can be made from. Warm-ups come from the
 * pack written for the learner's own stage, else from the pack the sheet is made from; when neither has any, or only
 * in another language, the sheet begins with its questions.
 */
export function composeSheet({ pack_id, warmup_count = 0, ...request }, { profile = null, ...context }, packs = PACKS) {
  const pack = packs.find(candidate => candidate.pack_id === pack_id);
  if (!pack || !isCount(WARM_UP_COUNT, warmup_count)) return null;
  const made = pack.compose(request, context);
  if (!made) return null;
  const from = warmup_count > 0 && [...packs.filter(candidate => writtenFor(candidate, profile)), pack].find(candidate => candidate.warmUps && candidate.language === made.language);
  return { pack_id, pack_version: pack.pack_version, ...made, warm_ups: from ? from.warmUps({ ...context, count: warmup_count }).map(question => ({ ...question, pack_id: from.pack_id })) : [] };
}

const WARM_UP = { "zh-CN": "热身", "en-US": "Warm-up" }, MAIN = { "zh-CN": "正卷", "en-US": "Main questions" };
/** The parts of a sheet in order. Only a sheet that has warm-ups is divided, and only then do its parts have names. */
function sectionsOf({ language, questions, warm_ups = [] }) {
  const main = { section_id: "main", title: MAIN[language], questions, item: index => ({ item_id: `q${index + 1}`, label: String(index + 1) }) };
  if (!warm_ups.length) return [{ ...main, title: undefined }];
  const title = WARM_UP[language];
  return [{ section_id: "warm_up", title, pairs: true, questions: warm_ups, item: index => ({ item_id: `w${index + 1}`, label: `${title} ${index + 1}` }) }, main];
}
const choiceId = index => String.fromCharCode(97 + index);

/** Everything the page may know about a worksheet. Each field is named here on purpose. */
export function publicWorksheet(sheet, { worksheetId, sessionId, createdAt }) {
  const sections = sectionsOf(sheet), { frame, header, footer, placed } = layout(sections), divided = sections.length > 1;
  return {
    format: "octos.worksheet", version: 1,
    worksheet_id: worksheetId, session_id: sessionId, pack_id: sheet.pack_id, pack_version: sheet.pack_version,
    language: sheet.language, title: sheet.title, created_at: createdAt, frame, header, footer,
    ...(divided ? { sections: sections.map(({ section_id, title }, at) => ({ section_id, title, bbox: placed[at].heading })) } : {}),
    items: sections.flatMap(({ section_id, questions, item }, at) => questions.map((question, index) => ({
      ...item(index), ...(divided ? { section_id } : {}), kind: question.kind, prompt: question.prompt,
      ...(question.kind === "choice" ? { choices: question.options.map((text, option) => ({ choice_id: choiceId(option), text })) }
        : { answer_format: question.answer_format, ...(question.blanks ? { blanks: question.blanks } : {}) }),
      ...placed[at].boxes[index],
    }))),
  };
}

/** What stays here: the answer, how it is judged, the explanation, and which question of which pack it was. */
export const answerKeys = sheet => sectionsOf(sheet).flatMap(({ section_id, questions, item }) => questions.map((question, index) => {
  const { kind, prompt: _prompt, options, answer, ...key } = question;
  return { item_id: item(index).item_id, key: { ...key, section_id, kind, ...(kind === "choice" ? { choice_id: choiceId(options.indexOf(answer)) } : {}) } };
}));
