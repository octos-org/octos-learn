// Worksheet content, private to this service. A worksheet sent to the page is built field by field from here
// (`publicWorksheet`), so an answer cannot reach it by being added to a question later.
import { DRILL_COUNT, QUESTION_COUNT, WARM_UP_COUNT, isCount, isFloor, WORKSHEET_TOPICS, isWorksheetDiagram, isMode } from "./worksheet-request.mjs";
import { pickReview } from "./worksheet-bank/review.mjs";
import { BANK_ID, BANK_VERSION, MIXED, STYLES, TOPICS, pickAlike, pickFloor, pickQuestions, pickWarmUps, pickWarmUpsAlike } from "./worksheet-bank/index.mjs";

/**
 * A worksheet is a column of pages, each exactly one TV screen of board units, so that every page is shown at the same
 * scale. The top and bottom of a page stay free: the page's title and score, and the app's own bars, lie there.
 */
const PAGE = { width: 960, height: 540, gap: 60 };
const CONTENT = { x: 12, y: 88, width: 936, height: 396 };
/** A page holds two rows. */
const ROW = { height: 193, gap: 10 };
const CARD_GAP = 10;
const box = (x, y, width, height) => ({ x, y, width, height });

// Count spaces at their own advance so a spaced two-step sum still fits a short card.
const textWidth = text => [...text].reduce((sum, character) => sum + (character === " " ? .28 : character.charCodeAt(0) < 256 ? .58 : 1), 0);
/** A question for a card: one number to write, and a prompt of one line. */
const fitsCard = question => question.kind !== "choice" && !question.blanks && !question.diagram && textWidth(question.prompt) <= 9;

/** One of two or three questions side by side: the prompt, the boxes under it, and a line for the result. */
function card(x, y, width) {
  const answer = width < 400 ? 128 : 170;
  return {
    item_bbox: box(x, y, width, ROW.height), prompt_bbox: box(x + 8, y + 4, width - 16, 36),
    answer_bbox: box(x + 8, y + 40, answer, 107), scratch_bbox: box(x + 16 + answer, y + 40, width - 24 - answer, 107),
    result_bbox: box(x + 8, y + 152, width - 16, 36),
  };
}
/** A question across the page: the prompt on the left, the answer or the choices, and room to work it out. */
function wide(question, y) {
  const { x, width } = CONTENT, middle = x + 338, answer = Math.max(200, 120 * (question.blanks?.length ?? 0));
  return {
    item_bbox: box(x, y, width, ROW.height), prompt_bbox: box(x + 8, y + 4, 322, 146),
    [question.kind === "choice" ? "choices_bbox" : "answer_bbox"]: box(middle, y + 6, answer, 181),
    scratch_bbox: box(middle + answer + 8, y + 6, x + width - 8 - (middle + answer + 8), 181),
    result_bbox: box(x + 8, y + 153, 322, 36),
  };
}

/**
 * The questions of one part in rows, top to bottom. In a part of `cards` short ones stand side by side, up to three in
 * the upper row of a page and two in the lower one; four of them are two and two. Any other question has a row.
 */
function rowsOf({ cards, questions }) {
  const rows = [];
  for (let at = 0; at < questions.length;) {
    let short = 0;
    while (cards && short < 5 && at + short < questions.length && fitsCard(questions[at + short])) short += 1;
    const count = short === 0 ? 1 : Math.min(rows.length % 2 || short === 4 ? 2 : 3, short);
    rows.push({ cards: short > 0, questions: questions.slice(at, at + count) });
    at += count;
  }
  return rows;
}

/** Boxes in board coordinates. A worksheet keeps the coordinates it was created with. */
function layout(sections) {
  const pages = [];
  const addPage = section_id => {
    pages.push({ page_id: `p${pages.length + 1}`, ...(section_id === undefined ? {} : { section_id }), bbox: box(0, pages.length * (PAGE.height + PAGE.gap), PAGE.width, PAGE.height) });
    return pages.at(-1).bbox.y + CONTENT.y;
  };
  const lower = ROW.height + ROW.gap;
  let open = null;
  const placed = sections.map(section => {
    let top = 0;
    const first = pages.length;
    const boxes = rowsOf(section).flatMap((row, index) => {
      if (index % 2 === 0) top = addPage(section.title === undefined ? undefined : section.section_id);
      const y = index % 2 ? top + lower : top, columns = row.questions.length === 3 ? 3 : 2;
      open = index % 2 ? null : top + lower;
      const width = (CONTENT.width - CARD_GAP * (columns - 1)) / columns;
      return row.questions.map((question, at) => row.cards ? card(CONTENT.x + at * (width + CARD_GAP), y, width) : wide(question, y));
    });
    return { heading: heading(pages[first].bbox), boxes };
  });
  // Everything at a glance before it is handed in: under the last question, else on a page of its own.
  const overview = open === null ? box(CONTENT.x, addPage(), CONTENT.width, CONTENT.height) : box(CONTENT.x, open, CONTENT.width, ROW.height);
  const last = pages.at(-1).bbox;
  return { pages, overview, placed, header: heading(pages[0].bbox), frame: box(0, 0, PAGE.width, last.y + last.height),
    footer: box(CONTENT.x, last.y + CONTENT.y + CONTENT.height, CONTENT.width, PAGE.height - CONTENT.y - CONTENT.height) };
}
/** Where a page says what it is: beside the pen tools, clear of the score at the top right. */
const heading = page => box(page.x + 328, page.y + 49, 440, 34);

/**
 * A pack, one for each curriculum and stage of school:
 * - `stages`: whom it is written for, as a learner's profile names them. A pack without any is asked for by name only.
 * - `compose(request, context)`: the title and the questions, or null when the request is not one it can be made from.
 * - `warmUps({ count, style, ...context })`, optional: so many plain questions of that stage to begin with, in `language`.
 * `context` has this learner's earlier questions, the time, and the source of chance; for practice on one question that
 * went wrong also `focus`, what is stored of that question. Nothing outside the packs knows what a warm-up asks.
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

/**
 * Practice on one question that went wrong: more of the same topic, without warm-ups. A warm-up, and a question from
 * before there was a bank, which was plain arithmetic too, leads to more sums.
 */
function drill({ source_worksheet_id, source_item_id, ...rest }, { focus, ...context }) {
  if (Object.keys(rest).length || !source_worksheet_id || !source_item_id || !focus) return null;
  const { family_id, instance_id } = focus, size = DRILL_COUNT, puzzles = pickAlike({ family_id, instance_id, size, ...context });
  const questions = puzzles ?? pickWarmUpsAlike({ family_id, instance_id, size, ...context }) ?? pickWarmUps({ count: size, ...context }), topic = puzzles ? focus.topic : "arithmetic";
  return { title: `同类练习 · ${TOPICS[topic] ?? "口算"}`, questions, cards: !puzzles, about: { mode: "drill", source_worksheet_id, ...(family_id ? { focus_family_id: family_id } : {}), focus_topic: topic } };
}
/** One floor of the tower. */
const tower = ({ tower_floor, ...rest }, { focus: _focus, ...context }) => Object.keys(rest).length || !isFloor(tower_floor) ? null
  : { title: `爬塔 · 第 ${tower_floor} 层`, questions: pickFloor({ floor: tower_floor, ...context }), about: { mode: "tower", tower_floor } };
function review({ question_count, ...rest }, { open = [], ...context }) {
  if (Object.keys(rest).length || (question_count !== undefined && !Number.isSafeInteger(question_count))) return null;
  const size = Math.max(1, Math.min(10, question_count ?? Math.min(Math.max(open.length, 4), 6)));
  return { title: "错题回炉卷", questions: pickReview({ open, size, ...context }), cards: true, about: { mode: "review" } };
}
const MODES = { drill, tower, review };

/** The bank is written in Chinese, so its sheets are, whatever the language of the page. */
const CN_G2_SPRING = {
  pack_id: BANK_ID, pack_version: BANK_VERSION, language: "zh-CN",
  stages: [{ region_curriculum: "cn_mainland", grade_term: "primary_2_spring" }],
  compose({ language: _page, mode, ...request }, context) {
    if (mode !== undefined) { const made = isMode(mode) ? MODES[mode](request, context) : null; return made && { language: "zh-CN", ...made }; }
    const { question_count, style, topic, ...rest } = request;
    return Object.keys(rest).length || !isCount(QUESTION_COUNT, question_count) || !STYLES.includes(style) || !(topic === MIXED || WORKSHEET_TOPICS.includes(topic)) ? null
      : { language: "zh-CN", title: `${topic === MIXED ? "综合" : TOPICS[topic]}小测`, questions: pickQuestions({ size: question_count, style, topic, ...context }) };
  },
  warmUps: pickWarmUps,
};

export const PACKS = Object.freeze([PROTOTYPE, CN_G2_SPRING]);

const writtenFor = (pack, profile) => pack.stages.some(stage => stage.region_curriculum === profile?.region_curriculum && stage.grade_term === profile?.grade_term);

/**
 * The questions of a new sheet, or null when the request is not one a sheet can be made from. Warm-ups come from the
 * pack written for the learner's own stage, else from the pack the sheet is made from; when neither has any, or only
 * in another language, the sheet begins with its questions.
 */
export function composeSheet({ pack_id, warmup_count = 0, diagrams, ...request }, { profile = null, ...context }, packs = PACKS) {
  const pack = packs.find(candidate => candidate.pack_id === pack_id);
  if (!pack || !isCount(WARM_UP_COUNT, warmup_count) || request.mode !== undefined && warmup_count > 0) return null;
  if (diagrams !== undefined && typeof diagrams !== "boolean") return null;
  if (request.topic === "geometry" && diagrams !== true) return null;
  const made = pack.compose(request, { ...context, diagrams: diagrams === true });
  if (!made) return null;
  const from = warmup_count > 0 && [...packs.filter(candidate => writtenFor(candidate, profile)), pack].find(candidate => candidate.warmUps && candidate.language === made.language);
  return { pack_id, pack_version: pack.pack_version, ...made, warm_ups: from ? from.warmUps({ ...context, count: warmup_count, style: request.style }).map(question => ({ ...question, pack_id: from.pack_id })) : [] };
}

const WARM_UP = { "zh-CN": "热身", "en-US": "Warm-up" }, MAIN = { "zh-CN": "正卷", "en-US": "Main questions" };
/** The parts of a sheet in order. Only a sheet that has warm-ups is divided, and only then do its parts have names. */
function sectionsOf({ language, questions, warm_ups = [], cards = false }) {
  const main = { section_id: "main", title: MAIN[language], cards, questions, item: index => ({ item_id: `q${index + 1}`, label: String(index + 1) }) };
  if (!warm_ups.length) return [{ ...main, title: undefined }];
  const title = WARM_UP[language];
  return [{ section_id: "warm_up", title, cards: true, questions: warm_ups, item: index => ({ item_id: `w${index + 1}`, label: `${title} ${index + 1}` }) }, main];
}
const choiceId = index => String.fromCharCode(97 + index);

function publicDiagram(diagram) {
  if (!isWorksheetDiagram(diagram)) throw new TypeError("Invalid worksheet diagram");
  return diagram;
}

/** Everything the page may know about a worksheet. Each field is named here on purpose. */
export function publicWorksheet(sheet, { worksheetId, sessionId, createdAt }) {
  const sections = sectionsOf(sheet), { pages, overview, frame, header, footer, placed } = layout(sections), divided = sections.length > 1;
  return {
    format: "octos.worksheet", version: 1,
    worksheet_id: worksheetId, session_id: sessionId, pack_id: sheet.pack_id, pack_version: sheet.pack_version,
    language: sheet.language, title: sheet.title, created_at: createdAt,
    // What the sheet is for: nothing for an ordinary one, as for all from before there were others.
    ...Object.fromEntries(["mode", "source_worksheet_id", "focus_family_id", "focus_topic", "tower_floor"].filter(name => sheet.about?.[name] !== undefined).map(name => [name, sheet.about[name]])),
    frame, header, footer, pages, overview,
    ...(divided ? { sections: sections.map(({ section_id, title }, at) => ({ section_id, title, bbox: placed[at].heading })) } : {}),
    items: sections.flatMap(({ section_id, questions, item }, at) => questions.map((question, index) => ({
      ...item(index), ...(divided ? { section_id } : {}), kind: question.kind, prompt: question.prompt,
      ...(question.diagram ? { diagram: publicDiagram(question.diagram) } : {}),
      ...(question.kind === "choice" ? { choices: question.options.map((text, option) => ({ choice_id: choiceId(option), text })) }
        : { answer_format: question.answer_format, ...(question.blanks ? { blanks: question.blanks } : {}) }),
      ...placed[at].boxes[index],
    }))),
  };
}

/** What stays here: the answer, how it is judged, the explanation, and which question of which pack it was. */
export const answerKeys = sheet => sectionsOf(sheet).flatMap(({ section_id, questions, item }) => questions.map((question, index) => {
  const { kind, prompt: _prompt, diagram: _diagram, options, answer, ...key } = question;
  return { item_id: item(index).item_id, key: { ...key, section_id, kind, ...(kind === "choice" ? { choice_id: choiceId(options.indexOf(answer)) } : {}) } };
}));
