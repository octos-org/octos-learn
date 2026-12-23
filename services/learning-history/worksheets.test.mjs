import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createHistoryHandler } from "./server.mjs";
import { HistoryStore } from "./store.mjs";
import { answerKeys, worksheetPack } from "./worksheet-packs.mjs";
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

/** Every key and value in a payload, to look for an answer anywhere in it. */
function* walk(value) {
  if (Array.isArray(value)) for (const item of value) yield* walk(item);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { yield ["key", key]; yield* walk(item); }
  else yield ["value", value];
}
function assertNoAnswers(body) {
  const keys = answerKeys(worksheetPack("prototype-three"));
  const numbers = keys.flatMap(({ key }) => key.kind === "numeric" ? [key.completion.answer] : []);
  for (const [kind, value] of walk(body)) {
    if (kind === "key") assert.ok(!["key", "keys", "answer", "answers", "expected", "completion", "accepted_answers", "correct_choice", "solution", "token"].includes(value), `field ${value}`);
    else assert.ok(!numbers.includes(String(value)), `value ${value}`);
  }
}

test("a worksheet is created once per board and nothing sent before or after submission carries an answer", async () => {
  const created = await start();
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.worksheet.items.map(item => item.kind), ["choice", "fill_blank", "calculation"]);
  assertNoAnswers(created.body);
  const again = await start();
  assert.equal(again.body.worksheet.worksheet_id, created.body.worksheet.worksheet_id);
  assert.deepEqual((await call("?session_id=learn-board")).body.worksheet, created.body.worksheet);
  assert.equal(count("worksheet_answer_keys"), 3);
  const id = created.body.worksheet.worksheet_id;
  const submitted = await submit(id, { choices: { q1: "a" }, ink: ink(stroke("s1", "q2")) });
  assertNoAnswers(submitted.body);
  const graded = await read(id, [{ item_id: "q2", status: "read", text: "41", confidence: "high" }]);
  assert.equal(status(graded, "q2"), "incorrect");
  assertNoAnswers(graded.body);
});

test("boxes of a written question never overlap, and lie inside their question and the frame", () => {
  const { frame, items, header, footer } = worksheetPack("prototype-three");
  const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
  const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  const blocks = [header, ...items.map(item => item.item_bbox), footer];
  blocks.forEach((block, index) => { assert.ok(inside(block, frame)); blocks.slice(index + 1).forEach(other => assert.ok(apart(block, other))); });
  for (const item of items.filter(candidate => candidate.kind !== "choice")) {
    assert.ok(inside(item.answer_bbox, item.item_bbox) && inside(item.scratch_bbox, item.item_bbox));
    assert.ok(apart(item.answer_bbox, item.scratch_bbox));
  }
});

test("choices are graded at submission, scratch work is not an answer, and written answers wait for a reading", async () => {
  const id = (await start()).body.worksheet.worksheet_id;
  const submitted = await submit(id, { choices: { q1: "b" }, ink: ink(stroke("s1", "q2"), stroke("s2", "q3", "scratch")) });
  assert.deepEqual(["q1", "q2", "q3"].map(item => status(submitted, item)), ["correct", "pending", "unanswered"]);
  assert.equal(submitted.body.submission.grading, "open");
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
  const confirm = text => call(`/${id}/submissions/sub-1/confirmations`, "POST", { item_id: "q3", text });
  const unreadable = await confirm("三十五");
  assert.equal(unreadable.body.unreadable, true);
  assert.equal(status(unreadable, "q3"), "unclear");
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
