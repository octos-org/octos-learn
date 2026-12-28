import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { createHistoryHandler } from "./server.mjs";
import { queryLearningMap } from "./map-progress.mjs";
import { queryMonthlyReport, queryWeeklyReport, weekStartOf } from "./weekly-report.mjs";
import { HistoryStore } from "./store.mjs";
import { answerKeys, composeSheet, publicWorksheet } from "./worksheet-packs.mjs";
import { BANK_ID, QUESTIONS, TOPICS, build, instances } from "./worksheet-bank/index.mjs";
import { WARM_UPS } from "./worksheet-bank/warm-ups.mjs";
import { ReportCommentStore } from "./report-comments.mjs";
import { chooseTitle, currentTitle, evaluateAchievements, projectAchievements } from "./achievements.mjs";
import { validateHistoryEvent } from "./event-contract.mjs";
import { checkNumericAnswer, parseNumericAnswer } from "./numeric-answer.mjs";

let root, store, handler, server, base;
const call = async (path, method = "GET", body, who = "alice", headers = {}) => {
  const response = await fetch(`${base}/api/learn/history/worksheets${path}`, {
    method, headers: { authorization: `Bearer ${who}`, "content-type": "application/json", "x-learning-owner": who, ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, text, body: JSON.parse(text) };
};
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "learn-worksheets-"));
  store = new HistoryStore(join(root, "history.sqlite"));
  handler = createHistoryHandler({ store, worksheets: true, fetchImpl: async (_url, options) => {
    const owner = options.headers.authorization?.replace("Bearer ", "");
    return ["alice", "bob"].includes(owner) ? Response.json({ profile: { id: owner } }) : Response.json({}, { status: 401 });
  } });
  server = createServer(async (request, response) => { if (!await handler(request, response)) { response.writeHead(404); response.end(); } });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => { await new Promise(resolve => server.close(resolve)); store.close(); await rm(root, { recursive: true, force: true }); });

const start = (who = "alice", session_id = "learn-board") => call("", "POST", { session_id, pack_id: "prototype-three", language: "zh-CN" }, who);
const stroke = (stroke_id, item_id, region = "answer") => ({ stroke_id, item_id, region, paths: [{ d: "M1 2Q3,4 5,6", fill: "none", stroke: "#174f49", stroke_width: 4 }] });
const ink = (...strokes) => ({ format: "octos.worksheet-ink", version: 1, strokes });
const submit = (worksheetId, body, who) => call(`/${worksheetId}/submissions`, "POST", { submission_id: "sub-1", choices: {}, ink: ink(), ...body }, who);
const reading = (worksheet_id, items, submission_id = "sub-1") => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id, submission_id, items });
const read = (worksheetId, items) => call(`/${worksheetId}/submissions/sub-1/transcription`, "POST", reading(worksheetId, items));
const status = (response, itemId) => response.body.submission.results.find(result => result.item_id === itemId).status;
const count = table => store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

const SHEET = ["mode", "source_worksheet_id", "focus_family_id", "focus_topic", "tower_floor", "format", "version", "worksheet_id", "session_id", "pack_id", "pack_version", "language", "title", "created_at", "frame", "header", "footer", "pages", "overview", "sections", "items"];
const ITEM = ["item_id", "label", "section_id", "kind", "prompt", "diagram", "choices", "answer_format", "blanks", "item_bbox", "prompt_bbox", "choices_bbox", "answer_bbox", "scratch_bbox", "result_bbox"];
const RESULT = ["item_id", "status", "source", "recognized_text", "recognized_texts", "confidence", "lesson_turn_id", "revision", "explanation", "expected_answer"];
/**
 * A worksheet has the fields that are meant for the page and no other, down to its boxes, which are only measures. What
 * is in the fields is not compared with the answers: a box may well be 200 wide where 200 is right.
 */
function assertPublic(worksheet) {
  const only = (value, fields) => assert.deepEqual(Object.keys(value).filter(key => !fields.includes(key)), []);
  const box = value => { assert.deepEqual(Object.keys(value).sort(), ["height", "width", "x", "y"]); assert.ok(Object.values(value).every(Number.isFinite)); };
  only(worksheet, SHEET);
  [worksheet.frame, worksheet.header, worksheet.footer, worksheet.overview].forEach(box);
  for (const page of worksheet.pages) { only(page, ["page_id", "section_id", "bbox"]); box(page.bbox); }
  for (const section of worksheet.sections ?? []) { only(section, ["section_id", "title", "bbox"]); box(section.bbox); }
  for (const item of worksheet.items) {
    only(item, ITEM);
    for (const choice of item.choices ?? []) only(choice, ["choice_id", "text"]);
    [item.item_bbox, item.prompt_bbox, item.kind === "choice" ? item.choices_bbox : item.answer_bbox, item.scratch_bbox, item.result_bbox].forEach(box);
  }
}
/** Results name nothing private either, and only a settled one is explained. */
function assertResultsPublic(results) {
  for (const result of results) {
    assert.deepEqual(Object.keys(result).filter(key => !RESULT.includes(key)), []);
    assert.equal("expected_answer" in result, ["incorrect", "unanswered"].includes(result.status), result.item_id);
    assert.equal("explanation" in result, ["correct", "incorrect", "unanswered"].includes(result.status), result.item_id);
  }
}

test("only settled mistakes and blanks disclose a display answer after submission", async () => {
  const created = await start();
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.worksheet.items.map(item => item.kind), ["choice", "fill_blank", "calculation"]);
  assertPublic(created.body.worksheet);
  assert.doesNotMatch(created.text, /expected_answer/u);
  const again = await start();
  assert.equal(again.body.worksheet.worksheet_id, created.body.worksheet.worksheet_id);
  assert.deepEqual((await call("?session_id=learn-board")).body.worksheet, created.body.worksheet);
  assert.equal(count("worksheet_answer_keys"), 3);
  const id = created.body.worksheet.worksheet_id;
  const submitted = await submit(id, { choices: { q1: "a" }, ink: ink(stroke("s1", "q2")) });
  assertResultsPublic(submitted.body.submission.results);
  assert.deepEqual(submitted.body.submission.results.map(result => result.expected_answer), ["6", undefined, "35"]);
  assert.deepEqual(submitted.body.submission.results.map(result => Boolean(result.explanation)), [true, false, true]);
  const graded = await read(id, [{ item_id: "q2", status: "read", text: "41", confidence: "high" }]);
  assert.equal(status(graded, "q2"), "incorrect");
  assert.match(graded.body.submission.results[1].explanation, /50 - 36 = 14/u);
  assertResultsPublic(graded.body.submission.results);
  assert.equal(graded.body.submission.results[1].expected_answer, "14");
});

const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width + 1e-6 && a.y + a.height <= b.y + b.height + 1e-6;
const apart = (a, b) => a.x + a.width <= b.x + 1e-6 || b.x + b.width <= a.x + 1e-6 || a.y + a.height <= b.y || b.y + b.height <= a.y;
const allApart = boxes => boxes.forEach((box, index) => boxes.slice(index + 1).forEach(other => assert.ok(apart(box, other), JSON.stringify([box, other]))));
/** The part of a page the app's bars, its title and its score leave free. */
const free = ({ bbox }) => ({ x: bbox.x + 12, y: bbox.y + 88, width: 936, height: 396 });
const pageOf = (pages, box) => pages.findIndex(page => inside(box, free(page)));

/** Every page one TV screen, the bars left free on all of them, and nothing over anything else. */
function assertPages({ pages, overview, items, frame, sections = [] }) {
  pages.forEach(({ bbox }, at) => assert.deepEqual(bbox, { x: 0, y: at * 600, width: 960, height: 540 }));
  assert.deepEqual(frame, { x: 0, y: 0, width: 960, height: pages.length * 600 - 60 });
  allApart([...items.map(item => item.item_bbox), overview]);
  assert.equal(pageOf(pages, overview), pages.length - 1);
  // In the order they are numbered in, and no page without anything on it.
  const on = items.map(item => pageOf(pages, item.item_bbox));
  assert.ok(on.every((page, at) => page >= 0 && page >= (on[at - 1] ?? 0)));
  assert.deepEqual([...new Set([...on, pages.length - 1])], pages.map((_, at) => at));
  items.forEach((item, at) => assert.equal(pages[on[at]].section_id, item.section_id));
  for (const section of sections) assert.ok(inside(section.bbox, pages.find(page => page.section_id === section.section_id).bbox));
  for (const item of items) {
    const parts = [item.prompt_bbox, item.kind === "choice" ? item.choices_bbox : item.answer_bbox, item.scratch_bbox, item.result_bbox];
    parts.forEach(part => assert.ok(inside(part, item.item_bbox)));
    allApart(parts);
    assert.ok(item.scratch_bbox.width >= 150 && item.scratch_bbox.height >= 107, item.item_id);
  }
}

test("every question of the bank has its boxes on a page, apart from each other", () => {
  // Every kind of warm-up, in even and odd numbers, with the widest numbers there are.
  const some = WARM_UPS.flatMap(family => [build(family, instances(family)[0]), build(family, instances(family).at(-1))]), sizes = [1, 3, 10, 14];
  const sheets = [composeSheet({ pack_id: "prototype-three", language: "zh-CN" }, {})];
  for (let at = 0; at < QUESTIONS.length; at += 5) sheets.push({ questions: QUESTIONS.slice(at, at + 5).map(family => build(family, instances(family).at(-1))) });
  for (const sheet of [...sheets, ...sheets.map(({ questions }, at) => ({ language: "zh-CN", questions, warm_ups: some.slice(0, sizes[at % sizes.length]) }))]) assertPages(publicWorksheet(sheet, {}));
});

test("any numbers of warm-ups and questions fill their pages: five and two to a page, and a look over all of it at the end", () => {
  const question = (index, change = {}) => ({ kind: "calculation", answer_format: "number", accepted: [["7"]], prompt: `${index} + 4 = ?`, explanation: "7", ...change });
  const choice = index => question(index, { kind: "choice", options: ["6", "7"], answer: "7" });
  for (let warm = 0; warm <= 20; warm += 1) for (let main = 1; main <= 20; main += 1) {
    const { items, pages, overview, ...sheet } = publicWorksheet({ language: "zh-CN", warm_ups: Array.from({ length: warm }, (_, at) => question(at)), questions: Array.from({ length: main }, (_, at) => at % 2 ? choice(at) : question(at)) }, {});
    assertPages({ items, pages, overview, ...sheet });
    const filled = Object.values(Object.groupBy(items, item => pageOf(pages, item.item_bbox))).map(on => on.length), full = (count, size) => Array.from({ length: Math.ceil(count / size) }, (_, at) => Math.min(size, count - at * size));
    assert.deepEqual(filled, [...full(warm, 5), ...full(main, 2)], `${warm} and ${main}`);
    // Under the last question when there is room for it, else on a page of its own.
    assert.deepEqual([pages.length - filled.length, overview.height], main % 2 ? [0, 193] : [1, 396]);
    const rows = Object.values(Object.groupBy(items.slice(0, 5).filter(item => item.section_id === "warm_up"), item => item.item_bbox.y)).map(row => row.length);
    assert.deepEqual(rows, [[], [1], [2], [3], [2, 2], [3, 2]][Math.min(warm, 5)]);
  }
});

test("choices are graded at submission, scratch work is not an answer, and written answers wait for a reading", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  const submitted = await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q2"), stroke("s2", "q3", "scratch")) });
  assert.deepEqual(["q1", "q2", "q3"].map(item => status(submitted, item)), ["correct", "pending", "unanswered"]);
  assert.equal(submitted.body.submission.grading, "open");
});

test("work beside a choice is kept with it; it has no box for an answer, and before there were pages none at all", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  assert.equal((await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q1")) })).status, 400);
  const kept = await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q1", "scratch")) });
  assert.deepEqual([kept.status, status(kept, "q1"), kept.body.submission.ink.strokes.map(({ item_id, region }) => [item_id, region])], [200, "correct", [["q1", "scratch"]]]);
  const row = store.db.prepare("SELECT public_json FROM worksheets").get(), old = JSON.parse(row.public_json);
  delete old.items[0].scratch_bbox;
  store.db.prepare("DELETE FROM worksheet_submissions").run();
  store.db.prepare("UPDATE worksheets SET public_json=?").run(JSON.stringify(old));
  assert.equal((await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q1", "scratch")) })).status, 400);
});

test("submitting is idempotent; changed contents or a second submission are refused and change nothing", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  const body = { choices: { q1: "b" }, ink: ink(stroke("s1", "q2")) };
  const first = await submit(id, body);
  assert.deepEqual((await submit(id, body)).body, first.body);
  assert.equal((await submit(id, { ...body, choices: { q1: "a" } })).status, 409);
  assert.equal((await submit(id, { ...body, submission_id: "sub-2" })).status, 409);
  assert.deepEqual((await call("?session_id=learn-board")).body, first.body);
  assert.equal(count("worksheet_submissions"), 1);
});

test("a certain reading is graded by value; an uncertain or unreadable one is confirmed by the learner, not marked wrong", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  await submit(id, { ink: ink(stroke("s1", "q2"), stroke("s2", "q3")) });
  const first = await read(id, [{ item_id: "q2", status: "read", text: "１４", confidence: "high" }, { item_id: "q3", status: "read", text: "85", confidence: "low" }]);
  assert.deepEqual([status(first, "q2"), status(first, "q3")], ["correct", "unclear"]);
  // The same reading again, or a later one, never changes a settled or waiting item.
  assert.deepEqual((await read(id, [{ item_id: "q2", status: "read", text: "99", confidence: "high" }, { item_id: "q3", status: "read", text: "85", confidence: "high" }])).body, first.body);
  const revision = first.body.submission.results[2].revision;
  const confirm = text => call(`/${id}/submissions/sub-1/confirmations`, "POST", { item_id: "q3", text, revision });
  const unreadable = await confirm("三十五");
  assert.equal(unreadable.body.unreadable, true);
  assert.equal(status(unreadable, "q3"), "unclear");
  assertResultsPublic(unreadable.body.submission.results);
  const confirmed = await confirm(" 35 ");
  assert.equal(status(confirmed, "q3"), "correct");
  assert.equal(confirmed.body.submission.grading, "complete");
  assert.deepEqual((await confirm("35")).body, confirmed.body);
  assert.equal((await confirm("36")).status, 409);
});

test("a failed reading keeps the ink and can be tried again; a reading for another submission is refused", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  const submitted = await submit(id, { ink: ink(stroke("s1", "q2")) });
  const failed = await read(id, [{ item_id: "q2", status: "service_error" }]);
  assert.equal(status(failed, "q2"), "service_error");
  assertResultsPublic(failed.body.submission.results);
  assert.deepEqual(failed.body.submission.ink, submitted.body.submission.ink);
  assert.equal(status(await read(id, [{ item_id: "q2", status: "read", text: "14", confidence: "high" }]), "q2"), "correct");
  assert.equal((await call(`/${id}/submissions/sub-1/transcription`, "POST", reading(id, [], "sub-9"))).status, 409);
  assert.equal((await call(`/${id}/submissions/sub-9/transcription`, "POST", reading(id, [], "sub-9"))).status, 409);
});

test("invalid submissions are refused: unknown boxes, repeated strokes, markup, extra fields", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  const bad = [
    { ink: ink(stroke("s1", "q9")) }, { ink: ink(stroke("s1", "q1")) }, { ink: ink(stroke("s1", "q2", "margin")) },
    { ink: ink(stroke("s1", "q2"), stroke("s1", "q2")) }, { choices: { q1: "z" } }, { choices: { q2: "a" } },
    { ink: ink({ ...stroke("s1", "q2"), paths: [{ d: "M0 0\"/><script>", fill: "none", stroke: "#000000", stroke_width: 1 }] }) },
    { ink: ink({ ...stroke("s1", "q2"), paths: [{ d: "M0 0", fill: "url(#x)", stroke: "#000000", stroke_width: 1 }] }) },
    { owner: "bob" },
  ];
  for (const body of bad) assert.equal((await submit(id, body)).status, 400, JSON.stringify(body));
  assert.equal(count("worksheet_submissions"), 0);
  assert.equal((await call("", "POST", { session_id: "learn-board", pack_id: "unknown", language: "zh-CN" })).status, 400);
});

test("a lesson is linked to a graded item only", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  await submit(id, { choices: { q1: "a" }, ink: ink(stroke("s1", "q2")) });
  const link = item_id => call(`/${id}/submissions/sub-1/lessons`, "POST", { item_id, turn_id: "turn-1" });
  assert.equal((await link("q1")).body.submission.results[0].lesson_turn_id, "turn-1");
  assert.equal((await link("q2")).status, 409);
});

test("another account sees and changes nothing", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  assert.equal((await call("?session_id=learn-board", "GET", undefined, "bob")).body.worksheet, null);
  assert.equal((await submit(id, {}, "bob")).status, 400);
  assert.equal((await call("?session_id=learn-board", "GET", undefined, "alice", { "x-learning-owner": "bob" })).status, 409);
  assert.equal((await call("?session_id=learn-board", "GET", undefined, "mallory")).status, 401);
});

test("work named for one account is not taken under another's login, nor work that names none", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  await start("bob");
  const sent = { submission_id: "sub-1", choices: { q1: "a" }, ink: ink() };
  assert.equal((await call(`/${id}/submissions`, "POST", sent, "bob", { "x-learning-owner": "alice" })).status, 409);
  const { status: unnamed } = await fetch(`${base}/api/learn/history/worksheets/${id}/submissions`, { method: "POST", headers: { authorization: "Bearer alice", "content-type": "application/json" }, body: JSON.stringify(sent) });
  assert.equal(unnamed, 400);
  assert.equal(count("worksheet_submissions"), 0);
});

test("the routes do not exist unless they are turned on", async () => {
  const off = createHistoryHandler({ store, fetchImpl: async () => Response.json({ profile: { id: "alice" } }) });
  const plain = createServer((request, response) => void off(request, response));
  await new Promise(resolve => plain.listen(0, "127.0.0.1", resolve));
  try {
    const ask = (path, body) => fetch(`http://127.0.0.1:${plain.address().port}/api/learn/history/worksheets${path}`, { method: body ? "POST" : "GET", headers: { authorization: "Bearer alice", "x-learning-owner": "alice" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await ask("?session_id=learn-board")).status, 404);
    assert.equal((await ask("", { session_id: "learn-board", pack_id: "prototype-three", language: "zh-CN" })).status, 404);
    assert.equal(count("worksheets"), 0);
  } finally { await new Promise(resolve => plain.close(resolve)); }
});

test("an account can list the boards that hold its worksheets, and nothing of what is on them", async () => {
  await start(); await start("alice", "learn-second"); await start("bob", "learn-other");
  const { body } = await call("");
  assert.deepEqual(body.boards.map(board => board.session_id), ["learn-second", "learn-board"]);
  for (const board of body.boards) assert.deepEqual(Object.keys(board), ["session_id", "title", "created_at"]);
  store.deleteSession("alice", "learn-second");
  assert.deepEqual((await call("")).body.boards.map(board => board.session_id), ["learn-board"]);
});

test("deleting the board deletes its worksheet, answers, ink and results, and a late request cannot bring it back", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  await start("bob");
  await submit(id, { choices: { q1: "a" }, ink: ink(stroke("s1", "q2")) });
  store.deleteSession("alice", "learn-board");
  assert.deepEqual(["worksheets", "worksheet_answer_keys", "worksheet_submissions", "worksheet_results"].map(count), [1, 3, 0, 0]);
  assert.equal((await submit(id, {})).status, 400);
  assert.equal((await start()).status, 409);
  assert.ok((await call("?session_id=learn-board", "GET", undefined, "bob")).body.worksheet);
});

test("the number check is the pinned lesson package's own, unchanged", async () => {
  const main = createRequire(import.meta.url).resolve("octos-lesson-language");
  const pinned = await readFile(join(dirname(main), "numeric-answer.js"), "utf8");
  const copy = await readFile(new URL("./numeric-answer.mjs", import.meta.url), "utf8");
  assert.equal(copy.split("\n").slice(2).join("\n"), pinned);
  assert.equal(parseNumericAnswer("1 1/2").value, 1.5);
  assert.equal(checkNumericAnswer({ kind: "numeric_answer", answer: "14" }, "14.0").succeeded, true);
});

const quiz = (session_id = "learn-board", change = {}, who = "alice") => call("", "POST", { session_id, pack_id: BANK_ID, language: "zh-CN", question_count: 5, style: "thinking", topic: "mixed", ...change }, who);
const keysOf = id => Object.fromEntries(store.db.prepare("SELECT item_id,key_json FROM worksheet_answer_keys WHERE worksheet_id=?").all(id).map(row => [row.item_id, JSON.parse(row.key_json)]));
/** Puts one question of the bank on a board, and gives back its worksheet. */
function sheetOf(session_id, ...familyIds) {
  const questions = familyIds.map(name => { const family = QUESTIONS.find(candidate => candidate.family_id === name); return build(family, instances(family)[0]); });
  const sheet = { pack_id: BANK_ID, pack_version: "test", language: "zh-CN", title: "测试", questions }, worksheetId = `sheet-${session_id}`, createdAt = store.now();
  const worksheet = publicWorksheet(sheet, { worksheetId, sessionId: session_id, createdAt });
  store.db.prepare("INSERT INTO worksheets(owner,worksheet_id,session_id,pack_id,pack_version,public_json,created_at) VALUES('alice',?,?,?,?,?,?)").run(worksheetId, session_id, BANK_ID, "test", JSON.stringify(worksheet), createdAt);
  for (const { item_id, key } of answerKeys(sheet)) store.db.prepare("INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice',?,?,?)").run(worksheetId, item_id, JSON.stringify(key));
  return { id: worksheetId, worksheet, questions };
}
const confirm = (id, item_id, revision, written, submission = "sub-1") => call(`/${id}/submissions/${submission}/confirmations`, "POST", { item_id, revision, ...written });
const resultOf = (response, itemId) => response.body.submission.results.find(result => result.item_id === itemId);

test("a quiz has five questions from the bank, says nothing of their answers, and remembers what was asked for", async () => {
  store.saveLearnerProfile("alice", { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" }, 0);
  const created = await quiz();
  assert.equal(created.status, 200);
  const { worksheet } = created.body;
  assert.equal(worksheet.items.length, 5);
  assert.deepEqual([worksheet.title, worksheet.pack_id, worksheet.language], ["综合小测", BANK_ID, "zh-CN"]);
  assertPublic(worksheet);
  assert.doesNotMatch(created.text, /[a-z]+-[a-z]+-[a-z]+:|interval-|queue-|pattern-/u);
  assert.deepEqual(JSON.parse(store.db.prepare("SELECT request_json FROM worksheets").get().request_json), { pack_id: BANK_ID, language: "zh-CN", question_count: 5, style: "thinking", topic: "mixed", profile_revision: 1 });
  for (const key of Object.values(keysOf(worksheet.worksheet_id))) for (const field of ["family_id", "instance_id", "params", "topic", "level", "taxonomy_topic_id", "rubric_version", "explanation"]) assert.ok(field in key, field);
  // Asking again for this board is not a way to get other questions.
  assert.deepEqual((await quiz("learn-board", { topic: "queues" })).body, created.body);
  assert.equal((await quiz("learn-ten", { question_count: 10 })).body.worksheet.items.length, 10);
});

test("a quiz of one topic keeps to it; a request it cannot be made from is refused", async () => {
  for (const topic of Object.keys(TOPICS)) {
    const { worksheet } = (await quiz(`learn-${topic}`, { topic, style: "foundation", diagrams: true })).body;
    assert.equal(worksheet.title, `${TOPICS[topic]}小测`);
    assert.ok(Object.values(keysOf(worksheet.worksheet_id)).every(key => key.topic === topic));
  }
  for (const change of [{ question_count: 0 }, { question_count: 21 }, { question_count: 5.5 }, { question_count: "5" }, { question_count: undefined }, { size: 5 }, { style: "olympiad" }, { topic: "constructor" }, { topic: undefined }, { answers: true }, { language: "fr" }, { warm_up: true }, { warmup_count: -1 }, { warmup_count: 21 }, { warmup_count: 2.5 }, { warmup_count: "3" }, { warmup_count: null }]) assert.equal((await quiz("learn-bad", change)).status, 400, JSON.stringify(change));
  assert.equal((await call("", "POST", { session_id: "learn-bad", pack_id: "prototype-three", language: "zh-CN", question_count: 5 })).status, 400);
});

test("a question answered wrong comes back in the next quiz with other numbers; nobody else's questions count", async () => {
  const { id, questions } = sheetOf("learn-first", "queue-between", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: "1", confidence: "high" }, { item_id: "q2", status: "read", text: "1", confidence: "low" }]);
  for (let turn = 1; turn <= 6; turn += 1) {
    const keys = Object.values(keysOf((await quiz(`learn-next-${turn}`)).body.worksheet.worksheet_id));
    const back = keys.filter(key => key.family_id === "queue-between");
    assert.equal(back.length, 1);
    assert.notEqual(back[0].instance_id, questions[0].instance_id);
  }
  const bobs = await Promise.all([1, 2, 3, 4, 5, 6].map(turn => quiz(`learn-bob-${turn}`, {}, "bob")));
  assert.ok(bobs.some(({ body }) => !Object.values(keysOf(body.worksheet.worksheet_id)).some(key => key.family_id === "queue-between")));
});

test("settled rows name each blank and a correction removes the answer", async () => {
  const { id, questions } = sheetOf("learn-rows", "divide-share", "divide-share");
  const submitted = await submit(id, { ink: ink(stroke("s1", "q1")) });
  const display = ([each, left]) => `每人：${each}，还剩：${left}`;
  assert.equal(resultOf(submitted, "q2").expected_answer, display(questions[1].accepted[0]));
  const graded = await read(id, [{ item_id: "q1", status: "read", texts: ["99", "99"], confidence: "high" }]);
  assert.equal(resultOf(graded, "q1").expected_answer, display(questions[0].accepted[0]));
  const corrected = await confirm(id, "q1", 2, { texts: questions[0].accepted[0] });
  assert.equal(status(corrected, "q1"), "correct");
  assertResultsPublic(corrected.body.submission.results);
});

test("a row is right only when every blank is; any one of several right answers will do; the question's own unit is no mistake", async () => {
  const { id, questions, worksheet } = sheetOf("learn-kinds", "divide-share", "equal-groups", "interval-path-length", "interval-saw-time", "snail-in-the-well");
  assert.deepEqual([worksheet.items[0].answer_format, worksheet.items[0].blanks], ["row", ["每人", "还剩"]]);
  await submit(id, { ink: ink(...[1, 2, 3, 4, 5].map(n => stroke(`s${n}`, `q${n}`))) });
  const [each, left] = questions[0].accepted[0];
  assert.equal((await read(id, [{ item_id: "q1", status: "read", text: "3 2", confidence: "high" }])).status, 400);
  assert.equal((await read(id, [{ item_id: "q1", status: "read", texts: ["3"], confidence: "high" }])).status, 400);
  const graded = await read(id, [
    { item_id: "q1", status: "read", texts: [each, String(Number(left) + 1)], confidence: "high" }, { item_id: "q2", status: "read", text: "6人", confidence: "high" },
    { item_id: "q3", status: "read", text: `${questions[2].accepted[0][0]} 米`, confidence: "high" }, { item_id: "q4", status: "read", text: `${questions[3].accepted[0][0]}分`, confidence: "high" },
    { item_id: "q5", status: "read", text: "第3天", confidence: "high" },
  ]);
  assert.deepEqual(["q1", "q2", "q3", "q4", "q5"].map(item => status(graded, item)), ["incorrect", "correct", "correct", "correct", "correct"]);
  assert.deepEqual(resultOf(graded, "q1").recognized_texts, [each, String(Number(left) + 1)]);
  const right = await confirm(id, "q1", resultOf(graded, "q1").revision, { texts: [each, left] });
  assert.equal(status(right, "q1"), "correct");
});

test("a number read wrongly with confidence can be put right once; the later word counts, in whatever order requests arrive", async () => {
  const { id, questions } = sheetOf("learn-misread", "queue-total");
  const answer = questions[0].accepted[0][0];
  await submit(id, { ink: ink(stroke("s1", "q1")) });
  const wrong = await read(id, [{ item_id: "q1", status: "read", text: `${answer}1`, confidence: "high" }]), { revision } = resultOf(wrong, "q1");
  assert.equal(status(wrong, "q1"), "incorrect");
  // Made for a state the learner is no longer looking at.
  assert.equal((await confirm(id, "q1", revision - 1, { text: answer })).status, 409);
  assert.equal((await confirm(id, "q1", revision, { text: "" })).body.unreadable, true);
  const right = await confirm(id, "q1", revision, { text: answer });
  assert.deepEqual([status(right, "q1"), resultOf(right, "q1").source, resultOf(right, "q1").revision], ["correct", "learner", revision + 1]);
  // Sent again because its answer was lost; then another one that was on its way, and the reading again.
  assert.deepEqual((await confirm(id, "q1", revision, { text: answer })).body, right.body);
  assert.equal((await confirm(id, "q1", revision, { text: "99" })).status, 409);
  assert.equal((await confirm(id, "q1", revision + 1, { text: "99" })).status, 409);
  assert.deepEqual((await read(id, [{ item_id: "q1", status: "read", text: "99", confidence: "high" }])).body, right.body);
});

test("without a reader the learner types what they wrote, and it is graded", async () => {
  const { id, questions } = sheetOf("learn-typed", "queue-total", "queue-between");
  const submitted = await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  assert.equal(status(await confirm(id, "q1", resultOf(submitted, "q1").revision, { text: questions[0].accepted[0][0] }), "q1"), "correct");
  const failed = await read(id, [{ item_id: "q2", status: "service_error" }]);
  assert.equal(resultOf(failed, "q2").explanation, undefined);
  assert.equal(status(await confirm(id, "q2", resultOf(failed, "q2").revision, { text: "0" }), "q2"), "incorrect");
});

test("a database from before revisions is brought up to date", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q2")) });
  store.db.exec("ALTER TABLE worksheet_results DROP COLUMN corrected_misread; ALTER TABLE worksheet_results DROP COLUMN revision; ALTER TABLE worksheet_results DROP COLUMN recognized_texts; ALTER TABLE worksheets DROP COLUMN request_json");
  store.close();
  store = new HistoryStore(join(root, "history.sqlite"));
  const again = createHistoryHandler({ store, worksheets: true, fetchImpl: async () => Response.json({ profile: { id: "alice" } }) });
  handler = again;
  const known = (await call("?session_id=learn-board")).body.submission.results[1];
  assert.deepEqual([known.status, known.revision], ["pending", 0]);
  assert.equal(store.db.prepare("SELECT sum(corrected_misread) AS total FROM worksheet_results").get().total, 0);
  assert.equal(status(await confirm(id, "q2", 0, { text: "14" }), "q2"), "correct");
});

test("warm-ups come before the questions in a part of their own, and are answered and marked like them", async () => {
  store.saveLearnerProfile("alice", { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" }, 0);
  const { worksheet } = (await quiz("learn-board", { warmup_count: 3 })).body, { worksheet_id: id } = worksheet;
  assertPublic(worksheet);
  assert.deepEqual(worksheet.sections.map(({ section_id, title }) => [section_id, title]), [["warm_up", "热身"], ["main", "正卷"]]);
  assert.deepEqual(worksheet.items.map(({ section_id, item_id, label }) => [section_id, item_id, label]), [
    ...[1, 2, 3].map(n => ["warm_up", `w${n}`, `热身 ${n}`]), ...[1, 2, 3, 4, 5].map(n => ["main", `q${n}`, String(n)])]);
  const keys = keysOf(id);
  assert.ok(["w1", "w2", "w3"].every(item => keys[item].topic === "arithmetic" && keys[item].section_id === "warm_up" && keys[item].pack_id === BANK_ID));
  assert.ok(["q1", "q2", "q3", "q4", "q5"].every(item => Object.hasOwn(TOPICS, keys[item].topic) && keys[item].section_id === "main"));
  await submit(id, { ink: ink(stroke("s1", "w1"), stroke("s2", "w2"), stroke("s3", "w3", "scratch")) });
  const graded = await read(id, [{ item_id: "w1", status: "read", text: keys.w1.accepted[0][0], confidence: "high" }, { item_id: "w2", status: "read", text: "1", confidence: "high" }]);
  assert.deepEqual(["w1", "w2", "w3"].map(item => status(graded, item)), ["correct", "incorrect", "unanswered"]);
  assert.equal(resultOf(graded, "w2").explanation, keys.w2.explanation);
  assertResultsPublic(graded.body.submission.results);
  // Left out when they are not wanted, or not mentioned; then nothing is divided.
  for (const [board, change] of [["learn-plain", { warmup_count: 0 }], ["learn-silent", {}]]) {
    const plain = (await quiz(board, change)).body.worksheet;
    assert.deepEqual([plain.items.length, "sections" in plain, plain.items[0].label, "section_id" in plain.items[0]], [5, false, "1", false]);
  }
});

test("a sheet has as many warm-ups and questions as were asked for", async () => {
  for (const [warmup_count, question_count, topic] of [[0, 1, "mixed"], [0, 20, "queues"], [1, 5, "mixed"], [10, 5, "mixed"], [20, 10, "patterns"], [20, 20, "reasoning"]]) {
    const board = `learn-${warmup_count}-${question_count}`, response = await quiz(board, { warmup_count, question_count, topic }), { worksheet } = response.body;
    assert.equal(response.status, 200, board);
    assertPublic(worksheet);
    const warm = worksheet.items.filter(item => item.section_id === "warm_up"), main = worksheet.items.slice(warm.length);
    assert.deepEqual([warm.length, main.length, main.at(-1).label], [warmup_count, question_count, String(question_count)]);
    assert.equal("sections" in worksheet, warmup_count > 0);
    assertPages(worksheet);
    const keys = Object.values(keysOf(worksheet.worksheet_id));
    assert.equal(new Set(keys.map(key => key.instance_id)).size, warmup_count + question_count);
    for (const key of keys) assert.ok(!response.text.includes(key.explanation) && !response.text.includes(key.family_id));
  }
});

test("only a short question with one number to write shares a row", () => {
  const question = (prompt, change = {}) => ({ family_id: "x", instance_id: prompt, kind: "calculation", answer_format: "number", accepted: [["7"]], prompt, explanation: "7", ...change });
  const warm_ups = [question("3 + 4 = ?"), question("一道要读两遍才明白的、很长很长的热身题"), question("5 + 2 = ?"), question("6 + 1 = ?"), question("选一个", { kind: "choice", options: ["7", "8"], answer: "7" }), question("分一分", { answer_format: "row", blanks: ["每人", "还剩"] }), question("9 - 2 = ?")];
  const sheet = publicWorksheet({ language: "zh-CN", warm_ups, questions: [question("1 + 6 = ?")] }, {});
  assertPages(sheet);
  assert.deepEqual(sheet.items.map(item => item.item_bbox.width === 936), [false, true, false, false, true, true, false, true]);
  assert.equal(sheet.items[2].item_bbox.y, sheet.items[3].item_bbox.y);
});

test("which warm-ups a sheet has is the business of the pack for the learner's own stage", () => {
  const question = (family_id, prompt) => ({ family_id, instance_id: family_id, kind: "calculation", answer_format: "number", accepted: [["7"]], prompt, explanation: "7" });
  const pack = (pack_id, grade_term, language, warmUps, region_curriculum = "cn_mainland") => ({ pack_id, pack_version: "1", language, stages: [{ region_curriculum, grade_term }],
    compose: ({ language: _page, ...rest }) => Object.keys(rest).length ? null : { language, title: pack_id, questions: [question(`${pack_id}-main`, "?")] }, ...(warmUps ? { warmUps: ({ count }) => warmUps.slice(0, count).map(name => question(name, name)) } : {}) });
  const packs = [pack("second", "primary_2_spring", "zh-CN", ["a", "b", "c"]), pack("fourth", "primary_4_autumn", "zh-CN", ["x"]), pack("bare", "primary_5_autumn", "zh-CN"), pack("us", "primary_4_autumn", "en-US", ["u", "v"], "us_ccss")];
  const warmUps = (pack_id, region_curriculum, grade_term) => composeSheet({ pack_id, language: "zh-CN", warmup_count: 3 }, { profile: grade_term ? { region_curriculum, grade_term } : null }, packs).warm_ups.map(({ family_id, pack_id: from }) => `${from}:${family_id}`);
  assert.deepEqual(warmUps("second", "cn_mainland", "primary_2_spring"), ["second:a", "second:b", "second:c"]);
  // Another number of them, from another pack, and nothing else had to change.
  assert.deepEqual(warmUps("second", "cn_mainland", "primary_4_autumn"), ["fourth:x"]);
  // No profile, a stage no pack is for, a pack without any, or one in another language: the sheet's own pack.
  assert.deepEqual(warmUps("second"), ["second:a", "second:b", "second:c"]);
  assert.deepEqual(warmUps("second", "uk_national", "primary_2_spring"), ["second:a", "second:b", "second:c"]);
  assert.deepEqual(warmUps("second", "cn_mainland", "primary_5_autumn"), ["second:a", "second:b", "second:c"]);
  assert.deepEqual(warmUps("second", "us_ccss", "primary_4_autumn"), ["second:a", "second:b", "second:c"]);
  assert.deepEqual(warmUps("bare", "cn_mainland", "primary_5_autumn"), []);
  const us = publicWorksheet(composeSheet({ pack_id: "us", language: "zh-CN", warmup_count: 3 }, { profile: { region_curriculum: "us_ccss", grade_term: "primary_4_autumn" } }, packs), {});
  assert.deepEqual([us.sections.map(section => section.title), us.items.map(item => item.label)], [["Warm-up", "Main questions"], ["Warm-up 1", "Warm-up 2", "1"]]);
});

test("no worksheet carries anything private, whatever its numbers happen to be", async () => {
  let seed = 1;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let turn = 0; turn < 150; turn += 1) {
    const sheet = composeSheet({ pack_id: BANK_ID, language: "zh-CN", question_count: 1 + turn % 20, style: "thinking", topic: "mixed", warmup_count: turn % 21 }, { history: [], now: Date.parse("2026-12-23T08:00:00Z"), random });
    const worksheet = publicWorksheet(sheet, { worksheetId: "sheet", sessionId: "learn-board", createdAt: "2026-01-01T00:00:00.000Z" }), text = JSON.stringify(worksheet);
    assertPublic(worksheet);
    for (const { key } of answerKeys(sheet)) { assert.ok(!text.includes(key.family_id)); assert.ok(!text.includes(key.explanation)); }
  }
});

test("worksheets from before the question bank are still marked, by reading and by hand", async () => {
  store.close();
  const file = join(root, "legacy.sqlite"), before = new DatabaseSync(file);
  before.exec(await readFile(new URL("./worksheets-legacy.fixture.sql", import.meta.url), "utf8"));
  before.close();
  const reopen = () => {
    store = new HistoryStore(file);
    handler = createHistoryHandler({ store, worksheets: true, fetchImpl: async () => Response.json({ profile: { id: "alice" } }) });
  };
  reopen();
  const known = await call("?session_id=learn-legacy"), { worksheet_id: id } = known.body.worksheet;
  assert.deepEqual(known.body.submission.results.map(({ item_id, status: state, revision }) => [item_id, state, revision]), [["q1", "correct", 0], ["q2", "pending", 0], ["q3", "unclear", 0]]);
  const graded = await read(id, [{ item_id: "q2", status: "read", text: "14", confidence: "high" }]);
  assert.equal(graded.status, 200, graded.text);
  assert.equal(status(graded, "q2"), "correct");
  const confirmed = await confirm(id, "q3", 0, { text: "35" });
  assert.deepEqual([confirmed.status, status(confirmed, "q3"), confirmed.body.submission.grading], [200, "correct", "complete"]);
  // One that was still open is handed in and marked too, also after the database was opened a second time.
  store.close();
  reopen();
  const open = (await call("?session_id=learn-legacy-open")).body.worksheet.worksheet_id;
  await call(`/${open}/submissions`, "POST", { submission_id: "sub-2", choices: {}, ink: ink(stroke("s1", "q3")) });
  const wrong = await call(`/${open}/submissions/sub-2/transcription`, "POST", reading(open, [{ item_id: "q3", status: "read", text: "45", confidence: "high" }], "sub-2"));
  assert.deepEqual([wrong.status, status(wrong, "q3")], [200, "incorrect"]);
  const keys = Object.values(keysOf(open));
  assert.ok(keys.every(key => !("completion" in key)));
  assert.deepEqual(keys.map(key => key.accepted), [undefined, [["14"]], [["35"]]]);
});

/** Hands a sheet in and answers it through the learner's own word: `right` of its questions with the right answer, the rest with a wrong one. */
async function finish(worksheet, right, who = "alice") {
  const id = worksheet.worksheet_id, keys = keysOf(id), choices = {}, written = [];
  worksheet.items.forEach((item, index) => {
    const key = keys[item.item_id], good = index < right;
    if (item.kind === "choice") choices[item.item_id] = good ? key.choice_id : item.choices.find(choice => choice.choice_id !== key.choice_id).choice_id;
    else written.push({ item_id: item.item_id, status: "read", confidence: "high", ...(item.answer_format === "row" ? { texts: good ? key.accepted[0] : key.accepted[0].map(() => "199") } : { text: good ? key.accepted[0][0] : "199" }) });
  });
  const submission = `sub-${id}`;
  let done = await call(`/${id}/submissions`, "POST", { submission_id: submission, choices, ink: ink(...written.map(({ item_id }) => stroke(`s-${item_id}`, item_id))) }, who);
  if (written.length) done = await call(`/${id}/submissions/${submission}/transcription`, "POST", reading(id, written, submission), who);
  assert.equal(done.status, 200, done.text);
  return { id, submission, results: done.body.submission.results, cleared: done.body.submission.tower_cleared };
}
const special = (session_id, body, who = "alice") => call("", "POST", { session_id, pack_id: BANK_ID, language: "zh-CN", ...body }, who);
const drill = (session_id, source_worksheet_id, source_item_id, change = {}, who) => special(session_id, { mode: "drill", source_worksheet_id, source_item_id, ...change }, who);
const tower = (session_id, tower_floor, change = {}, who) => special(session_id, { mode: "tower", tower_floor, ...change }, who);
const settledEvents = (who = "alice") => store.db.prepare("SELECT body FROM events WHERE owner=? AND kind='worksheet_settled' ORDER BY seq").all(who).map(row => JSON.parse(row.body));

test("only clients that opt into diagrams get them on quizzes, tower floors and drills", async () => {
  // A missed level-3 diagram is eligible for every style and the first floor, even on another device.
  const { id, worksheet } = sheetOf("missed-diagram", "geo-count-triangles-fan");
  await finish(worksheet, 0);
  for (const capability of [{}, { diagrams: false }, { diagrams: true }]) {
    const enabled = capability.diagrams === true, suffix = String(capability.diagrams);
    const check = response => {
      assert.equal(response.status, 200, response.text);
      const sheet = response.body.worksheet;
      assert.equal(sheet.items.some(item => "diagram" in item), enabled);
      assert.equal(Object.values(keysOf(sheet.worksheet_id)).some(key => key.topic === "geometry"), enabled);
    };
    for (const style of ["foundation", "thinking", "challenge"]) {
      check(await quiz(`mixed-${style}-${suffix}`, { ...capability, style, question_count: 20, warmup_count: 3 }));
    }
    check(await tower(`tower-${suffix}`, 1, capability));
    check(await drill(`drill-${suffix}`, id, "q1", capability));
    const geometry = await quiz(`geometry-${suffix}`, { ...capability, topic: "geometry" });
    assert.equal(geometry.status, enabled ? 200 : 400);
    if (enabled) assert.ok(geometry.body.worksheet.items.every(item => item.diagram));
  }
  for (const diagrams of [null, 1, "true", []]) assert.equal((await quiz("bad-flag", { diagrams })).status, 400);
  assert.deepEqual((await call("?session_id=missed-diagram")).body.worksheet, worksheet);
  const old = (await quiz("same-board")).body.worksheet;
  assert.deepEqual((await quiz("same-board", { diagrams: true })).body.worksheet, old);
});

test("geometry answers accept centimetres and square centimetres only in the requested dimension", async () => {
  const { id } = sheetOf("metric-units", ...Array(4).fill("geo-perimeter-stair"), ...Array(4).fill("geo-grid-area-composite"),
    "geo-perimeter-joined-squares", "geo-perimeter-cut-strips");
  const answers = ["26cm", "26厘米", "26cm²", "26cm2", "6cm²", "6cm2", "6平方厘米", "6cm", "12cm", "46cm"];
  const items = answers.map((text, index) => ({ item_id: `q${index + 1}`, text, confidence: "high", status: "read" }));
  await submit(id, { ink: ink(...items.map(({ item_id }) => stroke(item_id, item_id))) });
  const graded = await read(id, items);
  for (const { item_id, text } of items) assert.equal(status(graded, item_id), ["q3", "q4", "q8"].includes(item_id) ? "unclear" : "correct", text);
});

test("geometry survives storage, grading, topic reporting and a drill on the missed diagram", async () => {
  const { worksheet, id, questions } = sheetOf("geometry-sheet", ...QUESTIONS.filter(f => f.topic === "geometry").map(f => f.family_id));
  assertPublic(worksheet);
  const saved = (await call("?session_id=geometry-sheet")).body.worksheet;
  assert.deepEqual(saved.items.map(item => item.diagram), questions.map(q => q.diagram));
  const { results } = await finish(saved, 13);
  assert.equal(results.length, 14);
  for (const result of results) assert.equal(result.status, result.item_id === "q14" ? "incorrect" : "correct");
  const [{ data }] = settledEvents();
  assert.deepEqual(data.topic_correct, { geometry: 13 });
  assert.equal(Object.values(data.topic_results).reduce((sum, result) => sum + result.attempted, 0), 14);
  assert.ok(data.topic_results["cn:math:g3:seconds"].correct);
  const practice = (await drill("geometry-repeat", id, "q14", { diagrams: true })).body.worksheet;
  assert.equal(practice.focus_topic, "geometry");
  assert.ok(practice.items.every(item => item.diagram));
  assert.notEqual(practice.items[0].prompt, saved.items[13].prompt);
});

test("practice on a wrong question: one retry and three other families of its topic, and what it is for is kept", async () => {
  const { id, questions } = sheetOf("learn-source", "interval-two-sides", "interval-circle", "same-colour-balls");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: "1", confidence: "high" }, { item_id: "q2", status: "read", text: "1", confidence: "low" }]);
  const made = await drill("learn-drill", id, "q1"), { worksheet } = made.body;
  assert.equal(made.status, 200, made.text);
  assertPublic(worksheet);
  assertPages(worksheet);
  assert.deepEqual([worksheet.mode, worksheet.source_worksheet_id, worksheet.focus_family_id, worksheet.focus_topic, worksheet.title, worksheet.sections], ["drill", id, "interval-two-sides", "intervals", "同类练习 · 间隔与植树", undefined]);
  const keys = Object.values(keysOf(worksheet.worksheet_id));
  assert.equal(keys.length, 4);
  assert.equal(keys[0].family_id, "interval-two-sides");
  assert.equal(new Set(keys.map(key => key.family_id)).size, 4);
  assert.ok(keys.every(key => key.topic === "intervals" && key.instance_id !== questions[0].instance_id));
  assert.equal(new Set(keys.map(key => key.instance_id)).size, 4);
  // Asked again after a lost reply, the board has the same sheet; it is there on the next opening too.
  assert.equal((await drill("learn-drill", id, "q1")).body.worksheet.worksheet_id, worksheet.worksheet_id);
  assert.deepEqual((await call("?session_id=learn-drill")).body.worksheet, worksheet);
  // One of a kind: others of its topic.
  const others = Object.values(keysOf((await drill("learn-drill-balls", id, "q3")).body.worksheet.worksheet_id));
  assert.ok(others.every(key => key.topic === "reasoning" && key.kind !== "calculation" && key.family_id !== "same-colour-balls"));
  // Only from a marked question of one's own, and with nothing else asked for.
  for (const [item, change, who] of [["q2"], ["q9"], ["constructor"], ["q1", {}, "bob"], ["q1", { question_count: 5 }], ["q1", { warmup_count: 3 }], ["q1", { tower_floor: 1 }], ["q1", { focus: { family_id: "queue-total" } }], ["q1", { source_worksheet_id: "nowhere" }], ["q1", { mode: "constructor" }], ["q1", { source_item_id: undefined }]])
    assert.equal((await drill("learn-refused", id, item, change, who)).status, 400, JSON.stringify([item, change, who]));
});

test("challenge warm-ups require two operations and support settlement, mistakes and drills", async () => {
  const warm = async style => (await quiz(`warm-${style}`, { style, warmup_count: 20 })).body.worksheet;
  const foundation = await warm("foundation"), challenge = await warm("challenge");
  const sums = sheet => sheet.items.filter(item => item.section_id === "warm_up").map(item => item.prompt);
  assert.ok(sums(foundation).some(prompt => /^\d+ [×÷] \d+ =/u.test(prompt)));
  assert.equal(sums(challenge).length, 20);
  assert.equal(challenge.pages.filter(page => page.section_id === "warm_up").length, 4);
  for (const prompt of sums(challenge)) assert.equal(prompt.match(/[-+×÷]/gu).length, 2, prompt);
  const { id } = await finish(challenge, 0);
  const wrong = keysOf(id).w20;
  assert.match(wrong.family_id, /^warm-up-missing-/u);
  const made = (await drill("warm-boxes", id, "w20")).body.worksheet;
  assert.ok(made.items.every(item => item.prompt.includes("□")));
  assert.ok((await mistakes()).open.some(row => row.family_id === wrong.family_id));
});

test("practice on a wrong warm-up is four sums of its kind; a question from before the bank leads to sums too", async () => {
  const { worksheet } = (await quiz("learn-warm", { warmup_count: 3 })).body, { id } = await finish(worksheet, 0), wrong = keysOf(id).w2;
  const made = (await drill("learn-warm-drill", id, "w2")).body.worksheet, keys = Object.values(keysOf(made.worksheet_id));
  assertPages(made);
  assert.deepEqual([made.title, made.focus_topic, made.focus_family_id, made.items.length, made.pages.length], ["同类练习 · 口算", "arithmetic", wrong.family_id, 4, 2]);
  assert.ok(keys.every(key => key.family_id === wrong.family_id && key.instance_id !== wrong.instance_id));
  const old = await start("alice", "learn-old"), before = old.body.worksheet.worksheet_id;
  await submit(before, { submission_id: "sub-old" });
  const sums = (await drill("learn-old-drill", before, "q2")).body.worksheet;
  assert.deepEqual([sums.mode, sums.focus_topic, "focus_family_id" in sums, sums.items.length], ["drill", "arithmetic", false, 4]);
});

test("an unknown result cannot start a drill, but an existing drill still opens", async () => {
  const { id } = sheetOf("learn-source", "interval-two-sides");
  await submit(id);
  const made = await drill("learn-practice", id, "q1");
  assert.equal(made.status, 200);
  store.db.prepare("UPDATE worksheet_results SET status='obsolete' WHERE worksheet_id=? AND item_id='q1'").run(id);
  assert.equal((await drill("learn-new", id, "q1")).status, 400);
  assert.deepEqual((await drill("learn-practice", id, "q1")).body.worksheet, made.body.worksheet);
});

test("tower progress and history both require distinct questions with a settled result for each", async () => {
  const damage = {
    duplicate: "UPDATE worksheets SET public_json=json_set(public_json,'$.items[1].item_id',json_extract(public_json,'$.items[0].item_id')) WHERE worksheet_id=?",
    incomplete: "DELETE FROM worksheet_results WHERE worksheet_id=? AND item_id<>'q1'",
    unsettled: "UPDATE worksheet_results SET status='pending' WHERE worksheet_id=? AND item_id='q2'",
  };
  for (const [name, sql] of Object.entries(damage)) {
    const { id } = await finish((await tower(`learn-${name}`, 1)).body.worksheet, 4);
    assert.ok(store.db.prepare(sql).run(id).changes > 0);
    assert.equal((await tower(`learn-next-${name}`, 2)).status, 400, name);
  }
  // A matching result still cannot identify a question with a blank ID.
  const { id } = await finish((await tower("learn-blank", 1)).body.worksheet, 4);
  store.db.prepare("UPDATE worksheet_results SET item_id='' WHERE worksheet_id=? AND item_id='q1'").run(id);
  store.db.prepare("UPDATE worksheets SET public_json=json_set(public_json,'$.items[0].item_id','') WHERE worksheet_id=?").run(id);
  assert.equal((await tower("learn-next-blank", 2)).status, 400);
  // Rebuild the history from the same stored papers.
  for (const table of ["events", "receipts", "changes"]) store.db.prepare(`DELETE FROM ${table}`).run();
  store.close();
  store = new HistoryStore(join(root, "history.sqlite"));
  assert.deepEqual(settledEvents(), []);
});

test("the tower opens floor by floor, and a floor not cleared is asked again with new questions", async () => {
  assert.equal((await tower("learn-too-high", 2)).status, 400);
  const first = (await tower("learn-floor-1", 1)).body.worksheet;
  assertPublic(first);
  assertPages(first);
  assert.deepEqual([first.mode, first.tower_floor, first.title, first.items.length, first.sections], ["tower", 1, "爬塔 · 第 1 层", 4, undefined]);
  assert.deepEqual(Object.values(keysOf(first.worksheet_id)).map(key => key.level), [2, 3, 3, 4]);
  // Three of four are 75: not enough.
  assert.equal((await finish(first, 3)).cleared, 0);
  assert.equal((await tower("learn-too-high", 2)).status, 400);
  const again = (await tower("learn-floor-1-again", 1)).body.worksheet, asked = new Set(Object.values(keysOf(first.worksheet_id)).map(key => key.instance_id));
  assert.ok(Object.values(keysOf(again.worksheet_id)).every(key => !asked.has(key.instance_id)));
  assert.equal((await finish(again, 4)).cleared, 1);
  const levels = [[3, 3, 4, 4], [3, 4, 4, 5], [4, 4, 5, 5], [4, 5, 5, 5], [4, 5, 5, 5]];
  for (let floor = 2; floor <= 6; floor += 1) {
    assert.equal((await tower(`learn-skip-${floor}`, floor + 1)).status, 400);
    const { worksheet } = (await tower(`learn-floor-${floor}`, floor)).body;
    assert.deepEqual([worksheet.tower_floor, Object.values(keysOf(worksheet.worksheet_id)).map(key => key.level)], [floor, levels[floor - 2]]);
    assert.equal((await finish(worksheet, 4)).cleared, floor);
  }
  // It is one learner's tower, a lower floor may be climbed again, and it is still as high after the service was started anew.
  assert.equal((await tower("learn-bob", 2, {}, "bob")).status, 400);
  assert.equal((await tower("learn-lower", 1)).status, 200);
  const file = join(root, "history.sqlite");
  store.close(); store = new HistoryStore(file);
  handler = createHistoryHandler({ store, worksheets: true, fetchImpl: async (_url, options) => Response.json({ profile: { id: options.headers.authorization.replace("Bearer ", "") } }) });
  assert.equal((await tower("learn-floor-7", 7)).status, 200);
  assert.equal((await call("?session_id=learn-floor-3")).body.submission.tower_cleared, 6);
  for (const change of [{ tower_floor: 0 }, { tower_floor: "1" }, { tower_floor: 1.5 }, { tower_floor: undefined }, { style: "challenge" }, { topic: "queues" }, { question_count: 4 }, { warmup_count: 1 }]) assert.equal((await tower("learn-bad", 1, change)).status, 400, JSON.stringify(change));
});

test("what a sheet is for is said by its name alone: a list with the name in it opens no floor and no practice", async () => {
  const { id } = sheetOf("learn-source", "interval-two-sides");
  await submit(id, {});
  for (const mode of [["tower"], ["drill"], [["tower"]], { tower: 1 }, null, 1, "", "Tower", "constructor"])
    for (const body of [{ tower_floor: 5 }, { tower_floor: 1 }, { source_worksheet_id: id, source_item_id: "q1" }]) assert.equal((await special("learn-odd", { mode, ...body })).status, 400, JSON.stringify([mode, body]));
  for (const topic of [["queues"], ["mixed"], "constructor"]) assert.equal((await quiz("learn-odd", { topic })).status, 400, JSON.stringify(topic));
  assert.equal((await call("?session_id=learn-odd")).body.worksheet, null);
});

test("when the board that cleared a floor is deleted, the tower is as high as what is left, and that is the later word", async () => {
  const done = [];
  for (const floor of [1, 2]) done.push(await finish((await tower(`learn-floor-${floor}`, floor)).body.worksheet, 4));
  const retry = await finish((await tower("learn-floor-3", 3)).body.worksheet, 0), at = async () => { const { tower_cleared, tower_revision } = (await call("?session_id=learn-floor-3")).body.submission; return [tower_cleared, tower_revision]; };
  assert.equal(retry.cleared, 2);
  const [before, revision] = await at();
  store.deleteSession("alice", "learn-floor-2");
  const [after, later] = await at();
  assert.deepEqual([before, after, later > revision], [2, 1, true]);
  assert.equal((await tower("learn-floor-3-again", 3)).status, 400);
  assert.equal((await tower("learn-floor-2-again", 2)).status, 200);
});

test("practice starts from a question that is wrong, and stays there when that one is put right", async () => {
  const { id, questions } = sheetOf("learn-source", "interval-two-sides", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: "199", confidence: "high" }, { item_id: "q2", status: "read", text: questions[1].accepted[0][0], confidence: "high" }]);
  assert.equal((await drill("learn-right", id, "q2")).status, 400);
  assert.equal((await drill("learn-open", id, "q3")).status, 200);
  const made = (await drill("learn-drill", id, "q1")).body.worksheet;
  assert.equal((await confirm(id, "q1", 2, { text: questions[0].accepted[0][0] })).status, 200);
  assert.deepEqual((await drill("learn-drill", id, "q1")).body.worksheet, made);
  assert.deepEqual((await call("?session_id=learn-drill")).body.worksheet, made);
  assert.equal((await drill("learn-late", id, "q1")).status, 400);
});

test("a question of long ago is not the first one of its own practice", async () => {
  const { id, questions } = sheetOf("learn-source", "interval-two-sides");
  await submit(id, {});
  store.db.prepare("UPDATE worksheets SET created_at='2020-01-01T00:00:00.000Z' WHERE worksheet_id=?").run(id);
  const { worksheet: warm } = (await quiz("learn-warm", { warmup_count: 3 })).body, wrong = keysOf((await finish(warm, 0)).id).w1;
  store.db.prepare("UPDATE worksheets SET created_at='2020-01-01T00:00:00.000Z' WHERE worksheet_id=?").run(warm.worksheet_id);
  for (let n = 0; n < 12; n += 1) {
    for (const [source, item, itself] of [[id, "q1", questions[0].instance_id], [warm.worksheet_id, "w1", wrong.instance_id]])
      assert.ok(Object.values(keysOf((await drill(`learn-drill-${item}-${n}`, source, item)).body.worksheet.worksheet_id)).every(key => key.instance_id !== itself));
  }
});

test("a ten-question challenge sheet doubles the level mix", async () => {
  const keys = Object.values(keysOf((await quiz("learn-hard", { style: "challenge", question_count: 10 })).body.worksheet.worksheet_id));
  assert.deepEqual(keys.map(key => key.level), [3, 3, 4, 4, 4, 4, 5, 5, 5, 5]);
  assert.ok(keys.every(key => key.kind !== "calculation"));
});

const awards = (who = "alice") => Object.fromEntries(evaluateAchievements(store, who).achievements.map(item => [item.achievement_id, item]));

test("a settled sheet is recorded once with its score; a reading put right that makes it better is recorded beside it", async () => {
  store.chooseTeacher("alice", "sufei");
  const { id, questions } = sheetOf("learn-settled", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  assert.equal(settledEvents().length, 0, "still being read");
  const [first, second] = questions.map(question => question.accepted[0][0]);
  const half = [{ item_id: "q1", status: "read", text: first, confidence: "high" }, { item_id: "q2", status: "read", text: "199", confidence: "high" }];
  await read(id, half);
  assert.deepEqual(settledEvents().map(({ id: event, run_id, session_id, data }) => [event, run_id, session_id, data]),
    [[`worksheet:${id}:50`, `worksheet:${id}`, "learn-settled", { worksheet_id: id, mode: "regular", percent: 50, correct: 1, questions: 2, teacher_id: "sufei", topic_correct: { queues: 1 }, warm_up_perfect: false, learner_corrections: 0, attempted: 2,
      family_outcomes: { "queue-total": { correct: 1, incorrect: 0 }, "interval-circle": { correct: 0, incorrect: 1 } },
      topic_results: { "cn:math:g1:queue": { attempted: 1, correct: 1 }, "cn:math:g5:loop-trees": { attempted: 1, correct: 0 } } }]]);
  const before = awards();
  assert.deepEqual([before["worksheet-first"].new, before["worksheet-first"].teacher_id, "worksheet-perfect" in before], [true, "sufei", false]);
  // The same again, and a correction that is still wrong: nothing more to record.
  await read(id, half);
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  assert.equal(settledEvents().length, 1);
  assert.equal((await confirm(id, "q2", 2, { text: second })).status, 200);
  await confirm(id, "q2", 2, { text: second });
  assert.deepEqual(settledEvents().map(event => event.data.percent), [50, 100]);
  assert.deepEqual(settledEvents()[1].data.topic_correct, { queues: 1, intervals: 1 });
  assert.equal(settledEvents()[1].data.learner_corrections, 1);
  const after = awards();
  assert.deepEqual([after["worksheet-perfect"].new, after["worksheet-first"].new, after["worksheet-first"].evidence_event_id], [true, false, `worksheet:${id}:50`]);
  assert.ok(Object.values(awards()).every(item => !item.new));
  assert.deepEqual(evaluateAchievements(store, "alice").progress.find(item => item.achievement_id === "worksheet-ten"), { achievement_id: "worksheet-ten", current: 1, target: 10 });
  assert.deepEqual(settledEvents("bob"), []);
});

test("a correction clears a floor of the tower and a drill, and awards each once", async () => {
  const { worksheet } = (await tower("learn-floor", 1)).body, keys = keysOf(worksheet.worksheet_id);
  const at = worksheet.items.findIndex(item => item.kind !== "choice"), item = worksheet.items[at];
  // Everything right but one written answer that was misread.
  worksheet.items.push(...worksheet.items.splice(at, 1));
  const { id, submission, results, cleared } = await finish(worksheet, 3);
  assert.deepEqual([cleared, "worksheet-tower-1" in awards()], [0, false]);
  const right = item.answer_format === "row" ? { texts: keys[item.item_id].accepted[0] } : { text: keys[item.item_id].accepted[0][0] };
  const practice = (await drill("learn-practice", id, item.item_id)).body.worksheet;
  const put = await confirm(id, item.item_id, results.find(result => result.item_id === item.item_id).revision, right, submission);
  assert.equal(put.body.submission.tower_cleared, 1);
  assert.deepEqual([awards()["worksheet-tower-1"].new, awards()["worksheet-tower-1"].new], [true, false]);
  assert.equal((await tower("learn-next-floor", 2)).status, 200);
  await finish(practice, 4);
  assert.equal(awards()["worksheet-drill-win"].new, true);
  // The board is deleted: what it was the evidence for goes with it, as for lessons.
  store.deleteSession("alice", "learn-practice");
  assert.equal("worksheet-drill-win" in awards(), false);
});

test("ten sheets are ten there still are: a deleted one takes the medal and its title along, or another takes its place quietly", async () => {
  store.now = () => "2026-06-02T12:00:00.000Z";
  const ten = () => awards()["worksheet-ten"];
  const mark = async n => { const { id } = sheetOf(`learn-ten-${n}`, "queue-total"); await submit(id, { submission_id: `sub-${id}` }); };
  for (let n = 1; n <= 10; n += 1) await mark(n);
  assert.equal(ten().new, true);
  chooseTitle(store, "alice", "worksheet-ten");
  await mark(11);
  // Same-time settlements are sequenced, including sheet 10 after sheet 9.
  const order = settledEvents(), boardOf = event => event.session_id;
  assert.deepEqual([ten().new, ten().evidence_event_id], [false, order[9].id]);
  // The tenth of eleven: the eleventh is the tenth now, and nobody is told a second time.
  store.deleteSession("alice", boardOf(order[9]));
  assert.deepEqual([ten().new, ten().evidence_event_id, ten().earned_at], [false, order[10].id, order[10].occurred_at]);
  assert.equal(currentTitle(store, "alice").id, "worksheet-ten");
  // One that is not the evidence itself: only nine are left.
  store.deleteSession("alice", boardOf(order[2]));
  const now = evaluateAchievements(store, "alice");
  assert.equal(now.achievements.some(item => item.achievement_id === "worksheet-ten"), false);
  assert.deepEqual(now.progress.find(item => item.achievement_id === "worksheet-ten"), { achievement_id: "worksheet-ten", current: 9, target: 10 });
  assert.notEqual(now.title.id, "worksheet-ten");
  // The first one deleted: the medal for a first sheet stays with the next, without another ceremony.
  store.deleteSession("alice", boardOf(order[0]));
  assert.deepEqual([awards()["worksheet-first"].new, awards()["worksheet-first"].evidence_event_id], [false, order[1].id]);
  await mark(12); await mark(13);
  assert.equal(ten().new, true);
});

test("damaged sheets from before are left out one by one, and the others and the service are not kept waiting", async () => {
  const good = (await finish((await quiz("learn-good")).body.worksheet, 5)).id;
  const damage = { malformed: "UPDATE worksheets SET public_json='{\"items\":[' WHERE worksheet_id=?", nothing: "UPDATE worksheets SET public_json='null' WHERE worksheet_id=?", itemless: "UPDATE worksheets SET public_json='{}' WHERE worksheet_id=?",
    orphan: "DELETE FROM worksheets WHERE worksheet_id=?", incomplete: "DELETE FROM worksheet_results WHERE worksheet_id=? AND item_id='q2'", unanswered: "DELETE FROM worksheet_results WHERE worksheet_id=?",
    listed: "UPDATE worksheets SET public_json=json_set(public_json,'$.mode',json('[\"tower\"]'),'$.tower_floor',5) WHERE worksheet_id=?", key: "UPDATE worksheet_answer_keys SET key_json='{' WHERE worksheet_id=?" };
  const ids = {};
  for (const name of Object.keys(damage)) ids[name] = (await finish((await quiz(`learn-${name}`)).body.worksheet, 5)).id;
  const last = (await finish((await quiz("learn-last")).body.worksheet, 4)).id;
  for (const table of ["events", "receipts", "changes"]) store.db.prepare(`DELETE FROM ${table}`).run();
  for (const [name, sql] of Object.entries(damage)) store.db.prepare(sql).run(ids[name]);
  // Whoever is chosen now need not be who marked them.
  store.chooseTeacher("alice", "sufei");
  // The database itself failing is not taken for a damaged sheet: the service does not start, and nothing is half done.
  const file = join(root, "history.sqlite"), marked = () => settledEvents().map(event => event.id);
  store.db.exec("CREATE TRIGGER full BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'disk full'); END");
  store.close();
  assert.throws(() => new HistoryStore(file), /disk full/u);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM changes").get().n, 0);
  db.exec("DROP TRIGGER full"); db.close();
  store = new HistoryStore(file);
  // What is damaged is the answer key alone in one of them: its result is known, and it counts.
  assert.deepEqual(marked().sort(), [`worksheet:${good}:100`, `worksheet:${ids.key}:100`, `worksheet:${last}:80`].sort());
  assert.ok(settledEvents().every(event => !("teacher_id" in event.data)));
  assert.ok(Object.values(awards()).every(item => item.teacher_id === null));
  const plan = store.db.prepare("EXPLAIN QUERY PLAN SELECT 1 FROM receipts r WHERE r.owner='alice' AND r.run_id='worksheet:x'").all().map(row => row.detail).join();
  assert.match(plan, /receipts_owner_run \(owner=\? AND run_id=\?\)/u);
});

test("sheets marked before they were recorded count when the service starts, and only once", async () => {
  const { worksheet } = (await quiz("learn-earlier")).body, { id } = await finish(worksheet, 5);
  await quiz("learn-unfinished");
  const forget = () => { for (const table of ["events", "receipts", "changes"]) store.db.prepare(`DELETE FROM ${table}`).run(); };
  forget();
  // Another one is damaged: it is left out, and the service starts all the same.
  const { worksheet: damaged } = (await quiz("learn-damaged")).body;
  await finish(damaged, 5);
  forget();
  store.db.prepare("UPDATE worksheet_results SET updated_at='yesterday' WHERE worksheet_id=?").run(damaged.worksheet_id);
  const file = join(root, "history.sqlite");
  for (let start = 0; start < 2; start += 1) { store.close(); store = new HistoryStore(file); }
  assert.deepEqual(settledEvents().map(event => [event.id, event.occurred_at <= store.now()]), [[`worksheet:${id}:100`, true]]);
  // Taken out of the learning record by the learner: it is not put back.
  store.deleteRun("alice", `worksheet:${id}`);
  store.close(); store = new HistoryStore(file);
  assert.deepEqual(settledEvents(), []);
});

test("a device cannot report a worksheet as settled, and the record refuses one that does not add up", async () => {
  const event = data => ({ version: 1, id: "worksheet:w:100", kind: "worksheet_settled", occurred_at: "2026-12-23T08:00:00.000Z", device_id: "tv", session_id: "learn-board", run_id: "worksheet:w", data: { worksheet_id: "w", mode: "regular", percent: 100, correct: 4, questions: 4, ...data } });
  const sent = await fetch(`${base}/api/learn/history/events`, { method: "POST", headers: { authorization: "Bearer alice", "content-type": "application/json" }, body: JSON.stringify({ events: [event()] }) });
  assert.equal(sent.status, 403);
  assert.deepEqual(settledEvents(), []);
  assert.deepEqual(validateHistoryEvent(event()), event());
  assert.ok(validateHistoryEvent(event({ style: "foundation", topic_correct: { reasoning: 1, substitution: 3 }, learner_corrections: 4, warm_up_perfect: true })));
  assert.ok(validateHistoryEvent(event({ mode: "drill", source_explained: true })));
  const good = { attempted: 4, correct: 4 };
  assert.ok(validateHistoryEvent(event({ topic_results: { "cn:math:g1:queue": good } })));
  for (const topic_results of [null, [], new Date(), { queues: good }, { mt_: good }, { mt_a: { ...good, answer: "1" } },
    { mt_a: { attempted: 1 } }, { mt_a: { attempted: 0, correct: 0 } }, { mt_a: { attempted: 1, correct: 2 } },
    { mt_a: { attempted: 2, correct: 1 } }, { mt_a: { attempted: 1.5, correct: 1.5 } }, { mt_a: good, mt_b: good }]) {
    assert.throws(() => validateHistoryEvent(event({ topic_results })));
  }
  for (const data of [
    { attempted: 3 }, { attempted: 5 }, { attempted: null }, { style: "unknown" }, { style: ["challenge"] }, { topic_correct: null }, { topic_correct: [] }, { topic_correct: new Date() },
    { topic_correct: { arithmetic: 1 } }, { topic_correct: { intervals: 0 } }, { topic_correct: { patterns: 0.5 } },
    { topic_correct: { intervals: 2, equalizing: 3 } }, { learner_corrections: -1 }, { learner_corrections: 5 },
    { learner_corrections: 0.5 }, { warm_up_perfect: 1 }, { warm_up_perfect: true, correct: 0, percent: 0 },
    { source_explained: true }, { source_explained: "true", mode: "drill" },
  ]) assert.throws(() => validateHistoryEvent(event(data)), JSON.stringify(data));
  assert.ok(validateHistoryEvent(event({ mode: "tower", tower_floor: 2 })));
  for (const data of [{ worksheet_id: "x" }, { percent: 99 }, { correct: 5 }, { questions: 0, correct: 0 }, { mode: "other" }, { mode: "tower" }, { tower_floor: 1 }, { mode: "tower", tower_floor: 0 }, { teacher_id: "" }, { answers: "14" }]) assert.throws(() => validateHistoryEvent(event(data)), JSON.stringify(data));
});

test("settlement counts correct thinking questions separately from the actual warm-up section", async () => {
  const make = async (session, right) => {
    const { worksheet } = (await quiz(session, { style: "challenge", topic: "intervals", warmup_count: 2 })).body;
    await finish(worksheet, right);
    return settledEvents().at(-1).data;
  };
  const some = await make("warm-main", 5);
  assert.deepEqual([some.style, some.topic_correct, some.warm_up_perfect, some.learner_corrections],
    ["challenge", { intervals: 3 }, true, 0]);
  const missed = await make("warm-missed", 1);
  assert.deepEqual([missed.warm_up_perfect, missed.topic_correct], [false, {}]);
});

test("perfect drills require playback of the linked source turn before drill creation", async () => {
  store.now = () => "2026-01-01T10:00:00.000Z";
  const { worksheet } = (await quiz("source-lesson")).body;
  const { id, submission } = await finish(worksheet, 0);
  const link = async turn_id => {
    const linked = await call(`/${id}/submissions/${submission}/lessons`, "POST", { item_id: "q1", turn_id });
    assert.equal(linked.status, 200);
  };
  const playback = (turn, session = worksheet.session_id, reason) => store.appendOne("alice", validateHistoryEvent({
    version: 1, id: `play-${turn}-${session}-${reason ?? "beat"}`, occurred_at: store.now(), device_id: "device",
    session_id: session, ...(reason === "ended" ? {} : { question_id: turn }), run_id: `run-${turn}`, log_id: "playback",
    course: { kind: "generated", id: turn, version: turn },
    kind: reason ? "narration_ended" : "beat_completed",
    data: reason ? { beat_id: "b", reason } : { step_id: "s", beat_id: "b", presentation: "text" },
  }));
  const practice = async (board, item = "q1") => (await drill(board, id, item)).body.worksheet;
  const check = async (sheet, expected) => {
    await finish(sheet, 4);
    assert.equal(settledEvents().at(-1).data.source_explained, expected, sheet.session_id);
  };
  await link("unplayed");
  playback("other");
  playback("unplayed", "another-board");
  playback("unplayed", undefined, "cancelled");
  store.now = () => "2026-01-01T11:00:00.000Z";
  await check(await practice("no-playback"), false);
  const lateLink = await practice("link-later");
  await link("other");
  await check(lateLink, false);
  await check(await practice("wrong-item", "q2"), false);
  await link("later");
  const latePlayback = await practice("play-later");
  store.now = () => "2026-01-01T12:00:00.000Z";
  playback("later");
  await check(latePlayback, false);
  assert.ok(!("worksheet-learn-and-win" in awards()));
  playback("spoken", undefined, "ended");
  store.appendOne("alice", validateHistoryEvent({
    version: 1, id: "start-spoken", occurred_at: store.now(), device_id: "device", session_id: worksheet.session_id,
    question_id: "spoken", run_id: "run-spoken", kind: "question_submitted", data: { modality: "text", text: "Explain" },
  }));
  store.now = () => "2026-01-01T13:00:00.000Z";
  await check(await practice("played"), true);
  assert.ok(awards()["worksheet-learn-and-win"]);
  await link("spoken");
  await check(await practice("narrated"), true);
});

test("only changed, previously misread answers count toward Eagle Eye", async () => {
  const { id, questions } = sheetOf("corrections", ...Array(7).fill("queue-total"));
  const answer = questions[0].accepted[0][0];
  const items = questions.map((_, index) => `q${index + 1}`);
  await submit(id, { ink: ink(...items.map(item => stroke(item, item))) });
  await read(id, [
    { item_id: "q1", status: "unclear", text: answer },
    { item_id: "q2", status: "service_error" },
    ...items.slice(3).map(item_id => ({ item_id, status: "read", text: "199", confidence: "high" })),
  ]);
  for (const item of items) {
    const result = await confirm(id, item, item === "q3" ? 1 : 2, { text: item === "q4" ? "199" : answer });
    assert.equal(status(result, item), item === "q4" ? "incorrect" : "correct");
    if (item !== "q7") assert.ok(!("worksheet-eagle-eye" in awards()));
  }
  assert.deepEqual(settledEvents().map(event => event.data.learner_corrections), [0, 1, 2, 3]);
  assert.ok(awards()["worksheet-eagle-eye"]);
});

test("row answers accept bare numbers and only the units of each blank", async () => {
  const { id } = sheetOf("row-units", ...Array(4).fill("pattern-snake-grid"), ...Array(4).fill("substitution-excess-deficit"));
  const answers = [["第4行", "第4列"], ["4行", "4列"], ["4", "4"], ["4列", "4行"],
    ["4个", "9颗"], ["4人", "9颗"], ["4", "9"], ["4颗", "9人"]];
  const items = answers.map((texts, index) => ({ item_id: `q${index + 1}`, texts, confidence: "high", status: "read" }));
  await submit(id, { ink: ink(...items.map(({ item_id }) => stroke(item_id, item_id))) });
  const graded = await read(id, items);
  for (const { item_id } of items) assert.equal(status(graded, item_id), ["q4", "q8"].includes(item_id) ? "unclear" : "correct", item_id);
  assert.equal(status(await confirm(id, "q4", 2, { texts: ["第4行", "4列"] }), "q4"), "correct");
});

test("backfill keeps scores without valid requests or keys and omits unverifiable facts", async () => {
  for (const [session, request] of [["old", null], ["damaged", "{"]]) {
    const { worksheet } = (await quiz(session, { warmup_count: 2 })).body;
    const { id } = await finish(worksheet, 7);
    store.db.prepare("UPDATE worksheets SET request_json=? WHERE worksheet_id=?").run(request, id);
    store.db.prepare("DELETE FROM worksheet_answer_keys WHERE worksheet_id=?").run(id);
  }
  for (const table of ["events", "receipts", "changes"]) store.db.prepare(`DELETE FROM ${table}`).run();
  store.close();
  store = new HistoryStore(join(root, "history.sqlite"));
  assert.equal(settledEvents().length, 2);
  for (const { data } of settledEvents()) {
    assert.equal(data.percent, 100);
    for (const field of ["style", "topic_correct", "warm_up_perfect", "source_explained"]) assert.ok(!(field in data));
  }
});

test("historical SQLite sheets resolve private keys and family ids, excluding unanswered questions and later corrections", async () => {
  const { id, questions } = sheetOf("prior", "queue-total", "interval-circle", "same-colour-balls");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: questions[0].accepted[0][0], confidence: "high" },
    { item_id: "q2", status: "read", text: "199", confidence: "high" }]);
  const [event] = settledEvents();
  assert.equal(event.data.attempted, 2);
  assert.equal(Object.keys(event.data.topic_results).length, 2);
  const through = store.upperBound("alice"), weekStart = weekStartOf(event.occurred_at.slice(0, 10));
  const map = () => queryLearningMap(store, "alice", { through });
  const report = () => queryWeeklyReport(store, "alice", { through, weekStart });
  const initial = map(), original = report();
  assert.deepEqual([original.activity.worksheets, original.activity.worksheet_items, original.activity.worksheet_correct], [1, 2, 1]);
  // Simulate an installed database with one taxonomy-only and one family-only key.
  store.db.exec(`UPDATE events SET body=json_remove(body,'$.data.topic_results','$.data.attempted');
    UPDATE worksheet_answer_keys SET key_json=json_remove(key_json,'$.family_id') WHERE item_id='q1';
    UPDATE worksheet_answer_keys SET key_json=json_remove(key_json,'$.taxonomy_topic_id') WHERE item_id='q2';`);
  assert.deepEqual(map(), initial);
  assert.deepEqual(report(), original);
  assert.equal((await confirm(id, "q2", 2, { text: questions[1].accepted[0][0] })).status, 200);
  assert.deepEqual(map(), initial);
  assert.deepEqual(report(), original);
  const current = queryLearningMap(store, "alice");
  assert.deepEqual(current.topics.map(topic => [topic.state, topic.evidence.worksheets, topic.evidence.worksheet_correct]),
    [["did-it", 1, 1], ["did-it", 1, 1]]);
  // Both revisions might predate the upgrade. Even then the original snapshot is stable.
  store.db.exec("UPDATE events SET body=json_remove(body,'$.data.topic_results','$.data.attempted')");
  assert.deepEqual(map(), initial);
  assert.deepEqual(queryLearningMap(store, "alice"), current);
  store.db.exec("UPDATE worksheet_answer_keys SET key_json='{' WHERE item_id='q2'");
  assert.deepEqual(map().topics.map(t => t.topic_id), [questions[0].taxonomy_topic_id]);
  store.db.exec("DELETE FROM worksheet_results");
  assert.deepEqual(map().topics, []);
  assert.equal(report().activity.worksheets, 1);
  store.db.exec("UPDATE events SET body='{' WHERE kind='worksheet_settled'");
  assert.equal(report().activity.worksheets, 0);
});

test("a blank worksheet settles without lighting a star or counting a question attempted", async () => {
  const { id } = sheetOf("blank", "queue-total");
  await submit(id, {});
  assert.equal(settledEvents()[0].data.attempted, 0);
  assert.deepEqual(queryLearningMap(store, "alice").topics, []);
});

test("legacy tied corrections follow the recorded categories, even when q2 was corrected before q1", async () => {
  const { id, questions } = sheetOf("tied", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, ["q1", "q2"].map(item_id => ({ item_id, status: "read", text: "199", confidence: "high" })));
  assert.equal((await confirm(id, "q2", 2, { text: questions[1].accepted[0][0] })).status, 200);
  const through = store.upperBound("alice");
  const expected = queryLearningMap(store, "alice", { through }).topics;
  assert.deepEqual(settledEvents()[1].data.topic_correct, { intervals: 1 });
  assert.equal((await confirm(id, "q1", 2, { text: questions[0].accepted[0][0] })).status, 200);
  store.db.exec(`UPDATE events SET body=json_remove(body,'$.data.topic_results','$.data.attempted');
    UPDATE worksheet_results SET updated_at=(SELECT occurred_at FROM events ORDER BY seq LIMIT 1 OFFSET 1)`);
  assert.deepEqual(queryLearningMap(store, "alice", { through }).topics, expected);
  // Without even a category breakdown there is no basis to pick a star.
  store.db.exec("UPDATE events SET body=json_remove(body,'$.data.topic_correct')");
  const weekStart = weekStartOf(settledEvents()[1].occurred_at.slice(0, 10));
  const { activity, topics } = queryWeeklyReport(store, "alice", { weekStart, through });
  assert.deepEqual([activity.worksheet_items, activity.worksheet_correct, topics], [2, 1, []]);
  // Two aliases of the same star remove the ambiguity, even without categories.
  store.db.exec(`UPDATE worksheet_answer_keys SET key_json=json_set(key_json, '$.taxonomy_topic_id',
    CASE item_id WHEN 'q1' THEN 'mt_UQnAFPs83F' ELSE 'mt_cChv2j_-Da' END)`);
  const combined = queryLearningMap(store, "alice", { through }).topics;
  assert.deepEqual(combined.map(t => [t.topic_id, t.evidence.worksheet_attempts, t.evidence.worksheet_correct]),
    [["cn:math:g2:column-sums", 2, 1]]);
});

test("a missing correct legacy row cannot erase an observed incorrect attempt", async () => {
  const { id, questions } = sheetOf("missing", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: questions[0].accepted[0][0], confidence: "high" },
    { item_id: "q2", status: "read", text: "199", confidence: "high" }]);
  const weekStart = weekStartOf(settledEvents()[0].occurred_at.slice(0, 10));
  store.db.exec(`UPDATE events SET body=json_remove(body,'$.data.topic_results','$.data.attempted');
    DELETE FROM worksheet_results WHERE item_id='q1'`);
  const { activity, topics } = queryWeeklyReport(store, "alice", { weekStart });
  assert.deepEqual([activity.worksheet_items, activity.worksheet_correct], [2, 1]);
  assert.deepEqual(topics.map(t => [t.topic_id, t.state_after]), [[questions[1].taxonomy_topic_id, "practising"]]);
});

const review = (session, change = {}) => special(session, { mode: "review", ...change });
const mistakes = async (who = "alice") => (await call("/mistakes", "GET", undefined, who)).body;

test("the book is owner scoped and ignores blanks, pending readings, misreads and unknown families", async () => {
  const empty = { profile_id: "alice", open_count: 0, cleared_count: 0, open: [] };
  const { id, questions } = sheetOf("learn-read", "interval-circle", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  assert.deepEqual(await mistakes(), empty);
  await read(id, [{ item_id: "q1", status: "read", text: "199", confidence: "high" }, { item_id: "q2", status: "unclear" }]);
  assert.equal((await mistakes()).open_count, 1);
  await confirm(id, "q1", 2, { text: questions[0].accepted[0][0] });
  assert.deepEqual(await mistakes(), empty);
  await confirm(id, "q2", 2, { text: "199" });
  const { open } = await mistakes();
  assert.deepEqual(open, [{ family_id: "queue-total", topic: "queues", level: questions[1].level, taxonomy_topic_id: questions[1].taxonomy_topic_id,
    section_id: "main", missed_count: 1, last_missed_at: settledEvents()[0].occurred_at, last_missed_worksheet_id: id,
    last_missed_item_id: "q2", session_id: "learn-read", sample_prompt: questions[1].prompt }]);
  assert.deepEqual(await mistakes("bob"), { ...empty, profile_id: "bob" });
  assert.equal((await special("other", { mode: "review" }, "bob")).status, 409);
  store.db.prepare("UPDATE worksheet_answer_keys SET key_json=? WHERE item_id='q2'").run('{"family_id":"retired"}');
  assert.deepEqual(await mistakes(), empty);
});

test("a missed geometry diagram needs a capable review client and clears on a fresh correct answer", async () => {
  const family = "geo-count-triangles-fan";
  const { worksheet, questions } = sheetOf("geometry-miss", family);
  await finish(worksheet, 0);
  const book = await mistakes();
  assert.deepEqual(book.open.map(entry => [entry.family_id, entry.topic]), [[family, "geometry"]]);
  for (const capability of [{}, { diagrams: false }]) {
    const result = await review("geometry-review", capability);
    assert.deepEqual([result.status, result.body.code], [409, "no_open_mistakes"]);
  }
  assert.deepEqual(await mistakes(), book);
  const result = await review("geometry-review", { diagrams: true, question_count: 1 });
  assert.equal(result.status, 200);
  const sheet = result.body.worksheet, key = keysOf(sheet.worksheet_id).q1;
  assert.deepEqual([sheet.mode, key.family_id, sheet.items[0].diagram.kind], ["review", family, "triangles_fan"]);
  assert.notEqual(key.instance_id, questions[0].instance_id);
  assert.notDeepEqual(sheet.items[0].diagram, worksheet.items[0].diagram);
  assert.equal((await review("geometry-review")).status, 409);
  await finish(sheet, 1);
  assert.deepEqual(await mistakes(), { profile_id: "alice", open_count: 0, cleared_count: 1, open: [] });
});

test("text reviews skip diagram mistakes before applying the question limit", async () => {
  await finish(sheetOf("text", "queue-total").worksheet, 0);
  await finish(sheetOf("diagram", "geo-count-triangles-fan").worksheet, 0);
  const sheet = (await review("mixed-review", { question_count: 1 })).body.worksheet;
  assert.equal(keysOf(sheet.worksheet_id).q1.family_id, "queue-total");
  assert.ok(!sheet.items[0].diagram);
  await finish(sheet, 1);
  assert.deepEqual((await mistakes()).open.map(entry => entry.topic), ["geometry"]);
});

test("fresh review questions stay in the missed families, including warm-ups, with no warm-up section", async () => {
  const none = await review("learn-review");
  assert.deepEqual([none.status, none.body], [409, { error: "No open mistakes to review", code: "no_open_mistakes" }]);
  const original = (await quiz("learn-original", { warmup_count: 1, question_count: 1 })).body.worksheet;
  await finish(original, 0);
  const book = await mistakes();
  assert.equal(book.open_count, 2);
  assert.deepEqual(book.open.map(row => row.section_id).sort(), ["main", "warm_up"]);
  const used = new Set(Object.values(keysOf(original.worksheet_id)).map(key => key.instance_id));
  const made = (await review("learn-review")).body.worksheet;
  for (const sheet of [made, (await review("learn-more")).body.worksheet]) {
    assert.deepEqual([sheet.title, sheet.mode, sheet.sections, sheet.items.length], ["错题回炉卷", "review", undefined, 4]);
    const keys = sheet.items.map(item => keysOf(sheet.worksheet_id)[item.item_id]);
    assert.deepEqual(keys.map(key => key.family_id), [...book.open, ...book.open].map(entry => entry.family_id));
    for (const key of keys) {
      assert.ok(!used.has(key.instance_id), key.instance_id);
      used.add(key.instance_id);
      assert.equal(key.section_id, "main");
    }
    assert.doesNotMatch(JSON.stringify(sheet), /instance_id|family_id|accepted|explanation/u);
  }
  for (const bad of [{ warmup_count: 1 }, { style: "thinking" }, { question_count: "1" }, { question_count: 1.1 }, { tower_floor: 1 }]) {
    assert.equal((await review("learn-invalid", bad)).status, 400);
  }
  await finish(made, 4);
  assert.deepEqual(await mistakes(), { profile_id: "alice", open_count: 0, cleared_count: 2, open: [] });
  assert.equal((await review("learn-review")).body.worksheet.worksheet_id, made.worksheet_id);
  assert.equal((await review("learn-done")).status, 409);
  const event = settledEvents().at(-1);
  assert.equal(event.data.mode, "review");
  assert.deepEqual(event.data.family_outcomes, Object.fromEntries(book.open.map(row => [row.family_id, { correct: 2, incorrect: 0 }])));
  assert.ok(!("cleared_mistakes" in event.data || "remaining_open_mistakes" in event.data));
  assert.ok(awards()["mistake-first-clear"]);
  assert.equal(awards()["mistake-zero"].evidence_event_id, event.id);
  store.deleteSession("alice", "learn-review");
  assert.deepEqual(await mistakes(), book);
  assert.equal(awards()["mistake-zero"], undefined);
});

test("a family reopens, counts all misses and clears only on a later paper, including ordinary practice", async () => {
  let clock = Date.parse("2026-12-01T00:00:00Z");
  store.now = () => new Date(clock++).toISOString();
  const grade = (session, n, ...names) => finish(sheetOf(session, ...names).worksheet, n);
  await grade("learn-a", 0, "queue-total", "queue-total", "clock-strikes");
  assert.deepEqual((await mistakes()).open.map(entry => [entry.family_id, entry.missed_count]), [["clock-strikes", 1], ["queue-total", 2]]);
  await grade("learn-b", 1, "queue-total");
  assert.equal((await mistakes()).cleared_count, 1);
  assert.equal(awards()["mistake-first-clear"], undefined);
  const one = (await review("learn-single")).body.worksheet;
  assert.equal(new Set(one.items.map(item => item.prompt)).size, 2);
  await finish(one, 1);
  assert.equal((await mistakes()).open[0].missed_count, 2);
  assert.equal(awards()["mistake-zero"], undefined);
  await grade("learn-c", 0, "queue-total");
  assert.deepEqual((await mistakes()).open.map(entry => entry.missed_count), [3, 2]);
  assert.equal((await mistakes()).cleared_count, 0);
  await grade("learn-d", 2, "queue-total", "clock-strikes");
  assert.equal((await mistakes()).cleared_count, 2);
  assert.equal(awards()["mistake-zero"], undefined);
});

test("review limits the first pass to ten families and the default to six", async () => {
  const names = QUESTIONS.slice(0, 12).map(f => f.family_id);
  await finish(sheetOf("learn-many", ...names).worksheet, 0);
  const { open } = await mistakes();
  for (const [request, length] of [[{}, 6], [{ question_count: 0 }, 1], [{ question_count: 30 }, 10]]) {
    const sheet = (await review("learn-count-" + length, request)).body.worksheet;
    const keys = keysOf(sheet.worksheet_id);
    assert.deepEqual(sheet.items.map(item => keys[item.item_id].family_id), open.slice(0, length).map(entry => entry.family_id));
  }
});

test("settlement rejects malformed, duplicate and impossible mistake facts", () => {
  const gain = { family_id: "queue-total", source_worksheet_id: "original" };
  const event = data => validateHistoryEvent({ version: 1, id: "worksheet:w:100", run_id: "worksheet:w", session_id: "learn-w",
    device_id: "worksheets", occurred_at: store.now(), kind: "worksheet_settled",
    data: { worksheet_id: "w", mode: "review", questions: 2, correct: 2, percent: 100, cleared_mistakes: [gain], remaining_open_mistakes: 0, ...data } });
  assert.ok(event({}));
  for (const cleared_mistakes of [null, {}, [gain,gain], [{...gain, answer: "3"}], [{}], [{ ...gain, family_id: [] }], [gain, {...gain, family_id:"b"}, {...gain, family_id:"c"}]]) {
    assert.throws(() => event({ cleared_mistakes }));
  }
  for (const data of [{ mode: "regular" }, { warm_up_perfect: true }, { remaining_open_mistakes: -1 }, { remaining_open_mistakes: 0.1 }]) assert.throws(() => event(data));
});

test("a graded item can earn a clear while another item on the original is still pending", async () => {
  const { id } = sheetOf("learn-pending", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: "199", confidence: "high" }]);
  assert.equal(settledEvents().length, 0);
  const sheet = (await review("learn-clear-pending")).body.worksheet;
  await finish(sheet, sheet.items.length);
  assert.equal((await mistakes()).open_count, 0);
  assert.equal(awards()["mistake-zero"].evidence_event_id, settledEvents()[0].id);
  // A pre-upgrade snapshot has no status column and recorded only misses.
  store.db.exec("ALTER TABLE worksheet_pending_misses DROP COLUMN status");
  store.close();
  store = new HistoryStore(join(root, "history.sqlite"));
  assert.equal(awards()["mistake-zero"].evidence_event_id, settledEvents()[0].id);
});

test("correcting the review reading clears its source once and preserves the first score's snapshot", async () => {
  const source = sheetOf("learn-source", "queue-total");
  await finish(source.worksheet, 0);
  const sheet = (await review("learn-corrected", { question_count: 1 })).body.worksheet;
  const { id, submission } = await finish(sheet, 0);
  assert.equal((await mistakes()).open[0].missed_count, 2);
  const before = settledEvents().at(-1).data;
  const through = store.upperBound("alice");
  assert.deepEqual(before.family_outcomes, { "queue-total": { correct: 0, incorrect: 1 } });
  const fix = () => confirm(id, "q1", 2, { text: keysOf(id).q1.accepted[0][0] }, submission);
  await fix();
  await fix();
  assert.deepEqual(settledEvents().slice(1).map(e => e.data.family_outcomes["queue-total"]), [{ correct: 0, incorrect: 1 }, { correct: 1, incorrect: 0 }]);
  assert.deepEqual(mistakeAwards(through), []);
  assert.equal((await mistakes()).cleared_count, 1);
  assert.ok(awards()["mistake-zero"].new);
  assert.equal(awards()["mistake-zero"].new, false);
});

const mistakeAwards = through => projectAchievements(store, "alice", { through }).awards.filter(a => a.achievement_id.startsWith("mistake-"));

test("family snapshots accept every bank family and reject unknown, ungraded and impossible counts", () => {
  const validate = family_outcomes => validateHistoryEvent({ version: 1, id: "e", run_id: "worksheet:w", session_id: "board",
    device_id: "worksheets", occurred_at: store.now(), kind: "worksheet_settled",
    data: { worksheet_id: "w", mode: "review", questions: 4, attempted: 3, correct: 2, percent: 50, family_outcomes } });
  const good = { correct: 1, incorrect: 1 };
  for (const family of [...QUESTIONS, ...WARM_UPS]) assert.ok(validate({ [family.family_id]: good }));
  for (const value of [null, [], { unknown: good }, { "queue-total": good, doubling: good }]) assert.throws(() => validate(value));
  for (const counts of [null, [], {}, { correct: 0, incorrect: 0 }, { ...good, extra: 1 }, { ...good, incorrect: -1 },
    { ...good, correct: 0.5 }, { ...good, correct: 3 }, { ...good, incorrect: 2 }]) assert.throws(() => validate({ doubling: counts }));
});

test("confirming Q2 cannot clear its incorrect sibling on the same review", async () => {
  await finish(sheetOf("learn-miss", "queue-total").worksheet, 0);
  const sheet = (await review("learn-retry")).body.worksheet;
  assert.equal(sheet.items.length, 2);
  const { id, submission } = await finish(sheet, 0);
  const result = await confirm(id, "q2", 2, { text: keysOf(id).q2.accepted[0][0] }, submission);
  assert.equal(status(result, "q2"), "correct");
  assert.equal(status(result, "q1"), "incorrect");
  const book = await mistakes();
  assert.deepEqual([book.open_count, book.cleared_count, book.open[0].last_missed_item_id], [1, 0, "q1"]);
  assert.deepEqual(mistakeAwards(), []);
  assert.ok(!Object.keys(awards()).some(id => id.startsWith("mistake-")));
});

test("same-millisecond papers follow creation order, including a later edit of 199 to 198", async () => {
  store.now = () => "2026-06-01T00:00:00.000Z";
  const sources = [];
  for (let i = 0; i < 8; i++) {
    const source = sheetOf("learn-same-" + i, "queue-total");
    sources.push(await finish(source.worksheet, 0));
    const sheet = (await review("learn-perfect-" + i)).body.worksheet;
    await finish(sheet, sheet.items.length);
    assert.equal((await mistakes()).cleared_count, 1);
    assert.equal(mistakeAwards().length, 2);
  }
  store.now = () => "2026-06-09T00:00:00.000Z";
  const { id, submission } = sources.at(-1);
  const result = await confirm(id, "q1", 2, { text: "198" }, submission);
  assert.equal(status(result, "q1"), "incorrect");
  assert.deepEqual(await mistakes(), { profile_id: "alice", open_count: 0, cleared_count: 1, open: [] });
  assert.equal((await review("learn-empty")).status, 409);
});

test("a revised old review cannot earn zero from a later ordinary practice paper", async () => {
  await finish(sheetOf("learn-both", "queue-total", "interval-circle").worksheet, 0);
  const sheet = (await review("learn-partial", { question_count: 1 })).body.worksheet;
  const { id, submission } = await finish(sheet, 0);
  const other = keysOf(id).q1.family_id === "queue-total" ? "interval-circle" : "queue-total";
  await finish(sheetOf("learn-ordinary", other).worksheet, 1);
  const through = store.upperBound("alice");
  assert.equal((await confirm(id, "q1", 2, { text: keysOf(id).q1.accepted[0][0] }, submission)).status, 200);
  assert.equal((await mistakes()).open_count, 0);
  assert.deepEqual(mistakeAwards(through), []);
  assert.deepEqual(mistakeAwards().map(a => a.achievement_id), ["mistake-first-clear"]);
  assert.equal(awards()["mistake-zero"], undefined);
  // Reconstruct old settlements from their own scores even with stale legacy balances.
  store.db.exec(`UPDATE events SET body=json_remove(body,'$.data.family_outcomes');
    UPDATE events SET body=json_set(body,'$.data.cleared_mistakes',json('[]'),'$.data.remaining_open_mistakes',0)
    WHERE json_extract(body,'$.data.mode')='review'`);
  assert.deepEqual(mistakeAwards(through), []);
  assert.deepEqual(mistakeAwards().map(a => a.achievement_id), ["mistake-first-clear"]);
});

test("run deletion removes a source from both book and review only for its owner", async () => {
  const { id } = await finish(sheetOf("learn-delete", "queue-total").worksheet, 0);
  store.deleteRun("bob", `worksheet:${id}`);
  assert.equal((await mistakes()).open_count, 1);
  store.deleteRun("alice", `worksheet:${id}`);
  assert.deepEqual(await mistakes(), { profile_id: "alice", open_count: 0, cleared_count: 0, open: [] });
  assert.equal((await review("learn-deleted")).body.code, "no_open_mistakes");
});

for (const source of ["pending", "drill"]) for (const state of ["leased", "completed"]) {
  test(`deleting a ${source} source withdraws all-clear and invalidates a ${state} later-week comment`, async () => {
    store.now = () => "2026-05-20T12:00:00.000Z";
    const original = sheetOf("learn-evidence", "queue-total", "interval-circle");
    let deleted;
    if (source === "pending") {
      await submit(original.id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
      await read(original.id, [{ item_id: "q1", status: "read", text: "199", confidence: "high" }]);
      assert.equal(settledEvents().length, 0);
      deleted = original.id;
    } else {
      await finish(original.worksheet, 0);
      const practice = (await drill("learn-drill-evidence", original.id, "q1")).body.worksheet;
      await finish(practice, practice.items.length);
      deleted = practice.worksheet_id;
    }
    assert.equal((await mistakes()).open_count, 1);
    store.now = () => "2026-06-02T12:00:00.000Z";
    const sheet = (await review("learn-last")).body.worksheet;
    await finish(sheet, sheet.items.length);
    const zero = mistakeAwards().find(a => a.achievement_id === "mistake-zero");
    const runId = `worksheet:${deleted}`;
    assert.deepEqual(new Set(zero.run_ids), new Set([`worksheet:${original.id}`, runId, `worksheet:${sheet.worksheet_id}`]));
    const report = () => queryWeeklyReport(store, "alice", { weekStart: "2026-06-01" });
    const before = report();
    assert.ok(awards()["mistake-zero"]);
    store.now = () => "2026-06-08T12:00:00.000Z";
    const comments = new ReportCommentStore(store);
    const [task] = comments.claim("alice", 0).tasks;
    assert.ok(JSON.parse(store.db.prepare("SELECT run_ids FROM report_comment_jobs WHERE id=?").get(task.id).run_ids).includes(runId));
    const execution = { session_id: "learn-report-0123456789abcdef0123456789abcdef#peer-report-1", turn_id: "11111111-2222-3333-4444-555555555555" };
    assert.ok(comments.execution("alice", task.id, task.lease_id, execution).recorded);
    const complete = () => comments.complete("alice", task.id, task.lease_id, { schema: 1, input_sha256: task.input.input_sha256, comment: "这周又完成了一份练习卷。" });
    if (state === "completed") assert.ok(complete().recorded);
    if (state === "leased") store.deleteRun("alice", runId);
    else store.deleteSession("alice", source === "pending" ? "learn-evidence" : "learn-drill-evidence");
    assert.equal(comments.job("alice", task.id), null);
    assert.equal(complete().recorded, false);
    assert.notEqual(report().report_sha256, before.report_sha256);
    assert.ok(!report().achievements.some(a => a.achievement_id === "mistake-zero"));
    assert.equal(awards()["mistake-zero"], undefined);
  });
}

test("a source settling after its review retains its paper position and the earlier cursor's pending evidence", async () => {
  store.now = () => "2026-06-02T09:00:00.000Z";
  const { id } = sheetOf("learn-late", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  const wrong = item_id => ({ item_id, status: "read", text: "199", confidence: "high" });
  await read(id, [wrong("q1")]);
  const sheet = (await review("learn-early")).body.worksheet;
  await finish(sheet, sheet.items.length);
  const through = store.upperBound("alice");
  const initial = mistakeAwards(through);
  assert.deepEqual(initial.map(a => a.achievement_id), ["mistake-first-clear", "mistake-zero"]);
  assert.deepEqual(initial[1].run_ids, [`worksheet:${id}`, `worksheet:${sheet.worksheet_id}`]);
  await read(id, [wrong("q2")]);
  assert.deepEqual((await mistakes()).open.map(row => row.family_id), ["interval-circle"]);
  assert.deepEqual(mistakeAwards().map(a => a.achievement_id), ["mistake-first-clear"]);
  assert.deepEqual(mistakeAwards(through), initial);
});

test("a May 29 partial review keeps first-clear in May when the June 2 correction earns zero", async () => {
  const may = "2026-05-29T12:00:00.000Z", june = "2026-06-02T12:00:00.000Z";
  store.now = () => may;
  await finish(sheetOf("learn-may", "queue-total", "interval-circle").worksheet, 0);
  const sheet = (await review("learn-partial", { question_count: 2 })).body.worksheet;
  const { id, submission } = await finish(sheet, 1);
  const first = settledEvents().at(-1);
  assert.equal(first.data.percent, 50);
  const week = () => queryWeeklyReport(store, "alice", { weekStart: "2026-05-25" });
  const month = () => queryMonthlyReport(store, "alice", { month: "2026-05" });
  const before = week(), digest = month().report_sha256;
  assert.equal(awards()["mistake-first-clear"].earned_at, may);

  store.now = () => june;
  assert.equal((await confirm(id, "q2", 2, { text: keysOf(id).q2.accepted[0][0] }, submission)).status, 200);
  assert.equal(settledEvents().at(-1).data.percent, 100);
  assert.equal(week().report_sha256, before.report_sha256);
  assert.equal(month().report_sha256, digest);
  assert.deepEqual(mistakeAwards(before.through).map(a => a.event.id), [first.id]);
  const after = awards();
  assert.equal(after["mistake-first-clear"].evidence_event_id, first.id);
  assert.equal(after["mistake-first-clear"].earned_at, may);
  assert.equal(after["mistake-zero"].earned_at, june);
});

test("correcting the first review on June 2 preserves the second review's May 29 clear, reports and comment", async () => {
  const may = "2026-05-29T12:00:00.000Z", june = "2026-06-02T12:00:00.000Z";
  store.now = () => may;
  await finish(sheetOf("learn-may", "queue-total", "interval-circle").worksheet, 0);
  const first = (await review("learn-first", { question_count: 2 })).body.worksheet;
  const { id, submission } = await finish(first, 0);
  const second = (await review("learn-second", { question_count: 2 })).body.worksheet;
  await finish(second, 1);
  const [, failed, cleared] = settledEvents();
  assert.deepEqual([failed.data.percent, cleared.data.percent], [0, 50]);
  assert.equal(awards()["mistake-first-clear"].evidence_event_id, cleared.id);

  store.now = () => june;
  const week = () => queryWeeklyReport(store, "alice", { weekStart: "2026-05-25" });
  const month = () => queryMonthlyReport(store, "alice", { month: "2026-05" });
  const beforeWeek = week(), beforeMonth = month();
  const comments = new ReportCommentStore(store);
  const [task] = comments.claim("alice", 0).tasks;
  const execution = { session_id: "learn-report-0123456789abcdef0123456789abcdef#peer-report-1", turn_id: "11111111-2222-3333-4444-555555555555" };
  assert.ok(comments.execution("alice", task.id, task.lease_id, execution).recorded);
  const comment = "这周又完成了一份练习卷。";
  assert.ok(comments.complete("alice", task.id, task.lease_id, { schema: 1, input_sha256: task.input.input_sha256, comment }).recorded);
  assert.equal(comments.commentFor("alice", beforeWeek, task.teacher_id), comment);

  // Correct the family the second review missed, so both clears qualify.
  const missed = keysOf(second.worksheet_id).q2.family_id;
  const [item, key] = Object.entries(keysOf(id)).find(([, value]) => value.family_id === missed);
  assert.equal((await confirm(id, item, 2, { text: key.accepted[0][0] }, submission)).status, 200);
  assert.equal(settledEvents().at(-1).data.percent, 50);
  const award = awards()["mistake-first-clear"];
  assert.equal(award.earned_at, may);
  assert.equal(award.evidence_event_id, cleared.id);
  const afterWeek = week(), afterMonth = month();
  assert.equal(afterWeek.report_sha256, beforeWeek.report_sha256);
  assert.equal(afterMonth.report_sha256, beforeMonth.report_sha256);
  assert.deepEqual(afterWeek.achievements, beforeWeek.achievements);
  assert.deepEqual(afterMonth.achievements, beforeMonth.achievements);
  assert.equal(comments.commentFor("alice", afterWeek, task.teacher_id), comment);
  assert.deepEqual(comments.claim("alice", 0).tasks, []);
});

test("an unfinished drill already cleared the sole family before a later review", async () => {
  store.now = () => "2026-06-01T12:00:00.000Z";
  const { id } = await finish(sheetOf("learn-source", "interval-circle").worksheet, 0);
  const practice = (await drill("learn-practice", id, "q1")).body.worksheet;
  const sheet = (await review("learn-review")).body.worksheet;
  const drillId = practice.worksheet_id;
  const sibling = practice.items.slice(1).find(item => item.answer_bbox).item_id;
  const submitted = await submit(drillId, { ink: ink(stroke("s1", "q1"), stroke("s2", sibling)) });
  assert.equal(submitted.status, 200, submitted.text);
  const graded = await read(drillId, [{ item_id: "q1", status: "read", text: keysOf(drillId).q1.accepted[0][0], confidence: "high" }]);
  assert.equal(status(graded, "q1"), "correct");
  assert.equal(keysOf(drillId).q1.family_id, "interval-circle");
  assert.equal((await mistakes()).open_count, 0);
  await finish(sheet, sheet.items.length);
  assert.equal(settledEvents().length, 2);
  const through = store.upperBound("alice");
  assert.deepEqual(mistakeAwards(through), []);
  const answer = keysOf(drillId)[sibling].accepted[0];
  await read(drillId, [{ item_id: sibling, status: "read", confidence: "high",
    ...(answer.length > 1 ? { texts: answer } : { text: answer[0] }) }]);
  assert.equal(settledEvents().length, 3);
  assert.deepEqual(mistakeAwards(through), []);
});

test("a legacy pending source edited from 199 to 198 keeps the earlier medals and weekly digest", async () => {
  store.now = () => "2026-05-29T12:00:00.000Z";
  const { id } = sheetOf("learn-pending", "queue-total", "interval-circle");
  await submit(id, { ink: ink(stroke("s1", "q1"), stroke("s2", "q2")) });
  await read(id, [{ item_id: "q1", status: "read", text: "199", confidence: "high" }]);
  const sheet = (await review("learn-review")).body.worksheet;
  await finish(sheet, sheet.items.length);
  store.db.prepare(`UPDATE events SET body=json_set(json_remove(body,'$.data.family_outcomes'),
    '$.data.cleared_mistakes',json(?),'$.data.remaining_open_mistakes',0)`)
    .run(JSON.stringify([{ family_id: "queue-total", source_worksheet_id: id }]));
  store.db.exec("DELETE FROM worksheet_pending_misses; UPDATE worksheet_results SET first_graded_at=NULL");
  const through = store.upperBound("alice");
  const report = () => queryWeeklyReport(store, "alice", { weekStart: "2026-05-25", through });
  const before = report(), medals = mistakeAwards(through);
  assert.deepEqual(medals.map(a => a.achievement_id), ["mistake-first-clear", "mistake-zero"]);
  store.now = () => "2026-06-02T12:00:00.000Z";
  assert.equal(status(await confirm(id, "q1", 2, { text: "198" }), "q1"), "incorrect");
  assert.deepEqual(mistakeAwards(through), medals);
  assert.equal(report().report_sha256, before.report_sha256);
  // A new grade on the same old paper is different from editing an existing miss.
  assert.equal(status(await read(id, [{ item_id: "q2", status: "read", text: "199", confidence: "high" }]), "q2"), "incorrect");
  assert.deepEqual(mistakeAwards(through), medals);
  assert.equal(report().report_sha256, before.report_sha256);
  assert.deepEqual(mistakeAwards().map(a => a.achievement_id), ["mistake-first-clear"]);
});

test("deleting an unrelated April source preserves the completed June first-clear comment", async () => {
  store.now = () => "2026-04-20T12:00:00.000Z";
  const april = await finish(sheetOf("learn-april", "clock-strikes").worksheet, 0);
  await finish(sheetOf("learn-clear", "clock-strikes").worksheet, 1);
  // Keep worksheet-count milestones out of the week under test even after deletion.
  for (let i = 0; i < 3; i++) await finish(sheetOf("learn-extra-" + i, "clock-strikes").worksheet, 1);
  store.now = () => "2026-05-29T12:00:00.000Z";
  const source = await finish(sheetOf("learn-may", "queue-total", "interval-circle").worksheet, 0);
  store.now = () => "2026-06-02T12:00:00.000Z";
  const sheet = (await review("learn-june", { question_count: 2 })).body.worksheet;
  await finish(sheet, 1);
  const report = () => queryWeeklyReport(store, "alice", { weekStart: "2026-06-01" });
  const before = report(), [first] = mistakeAwards();
  assert.equal(first.achievement_id, "mistake-first-clear");
  store.now = () => "2026-06-08T12:00:00.000Z";
  const comments = new ReportCommentStore(store);
  const [task] = comments.claim("alice", 0).tasks;
  const execution = { session_id: "learn-report-0123456789abcdef0123456789abcdef#peer-report-1", turn_id: "11111111-2222-3333-4444-555555555555" };
  assert.ok(comments.execution("alice", task.id, task.lease_id, execution).recorded);
  const comment = "这周又完成了一份练习卷。";
  assert.ok(comments.complete("alice", task.id, task.lease_id, { schema: 1, input_sha256: task.input.input_sha256, comment }).recorded);
  store.deleteRun("alice", "worksheet:" + april.id);
  assert.equal(report().report_sha256, before.report_sha256);
  assert.deepEqual(report().achievements, before.achievements);
  assert.equal(comments.commentFor("alice", report(), task.teacher_id), comment);
  assert.deepEqual(first.run_ids, ["worksheet:" + source.id, "worksheet:" + sheet.worksheet_id]);
});
