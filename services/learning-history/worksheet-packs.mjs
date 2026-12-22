// Worksheet content, private to this service. A worksheet sent to the page is built field by field from here
// (publicWorksheet), so an answer cannot reach it by being added to an item later.

/** World coordinates on the board. A worksheet keeps the coordinates it was created with. */
const FRAME = { x: 0, y: 0, width: 1000, height: 1380 };
const HEADER = { x: 32, y: 24, width: 936, height: 80 };
const FOOTER = { x: 32, y: 1282, width: 936, height: 74 };

const PROTOTYPE = {
  pack_id: "prototype-three",
  pack_version: "0.1.0",
  title: { "zh-CN": "小练习", "en-US": "Practice sheet" },
  frame: FRAME, header: HEADER, footer: FOOTER,
  items: [
    {
      item_id: "q1", label: "1", kind: "choice",
      prompt: { "zh-CN": "把 24 张贴纸平均分给 4 个同学，每人几张？", "en-US": "Share 24 stickers equally among 4 classmates. How many does each one get?" },
      choices: [{ choice_id: "a", text: "5" }, { choice_id: "b", text: "6" }, { choice_id: "c", text: "8" }, { choice_id: "d", text: "20" }],
      item_bbox: { x: 32, y: 120, width: 936, height: 230 },
      key: { kind: "choice", choice_id: "b" },
    },
    {
      item_id: "q2", label: "2", kind: "fill_blank",
      prompt: { "zh-CN": "36 + □ = 50，□ 里应该填几？", "en-US": "36 + □ = 50. What number goes in the box?" },
      item_bbox: { x: 32, y: 374, width: 936, height: 400 },
      answer_bbox: { x: 56, y: 474, width: 300, height: 200 },
      scratch_bbox: { x: 388, y: 474, width: 556, height: 276 },
      key: { kind: "numeric", completion: { kind: "numeric_answer", answer: "14" } },
    },
    {
      item_id: "q3", label: "3", kind: "calculation",
      prompt: { "zh-CN": "列竖式计算：63 − 28", "en-US": "Work it out in columns: 63 − 28" },
      item_bbox: { x: 32, y: 798, width: 936, height: 460 },
      answer_bbox: { x: 56, y: 898, width: 300, height: 200 },
      scratch_bbox: { x: 388, y: 898, width: 556, height: 336 },
      key: { kind: "numeric", completion: { kind: "numeric_answer", answer: "35" } },
    },
  ],
};

const PACKS = new Map([[PROTOTYPE.pack_id, PROTOTYPE]]);
export const worksheetPack = id => PACKS.get(id) ?? null;

const box = ({ x, y, width, height }) => ({ x, y, width, height });

/** Everything the page may know about a worksheet. Each field is named here on purpose. */
export function publicWorksheet(pack, { worksheetId, sessionId, language, createdAt }) {
  return {
    format: "octos.worksheet", version: 1,
    worksheet_id: worksheetId, session_id: sessionId,
    pack_id: pack.pack_id, pack_version: pack.pack_version,
    language, title: pack.title[language], created_at: createdAt,
    frame: box(pack.frame), header: box(pack.header), footer: box(pack.footer),
    items: pack.items.map(item => ({
      item_id: item.item_id, label: item.label, kind: item.kind, prompt: item.prompt[language],
      item_bbox: box(item.item_bbox),
      ...(item.kind === "choice"
        ? { choices: item.choices.map(choice => ({ choice_id: choice.choice_id, text: choice.text })) }
        : { answer_format: "number", answer_bbox: box(item.answer_bbox), scratch_bbox: box(item.scratch_bbox) }),
    })),
  };
}
export const answerKeys = pack => pack.items.map(item => ({ item_id: item.item_id, key: item.key }));
