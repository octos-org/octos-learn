import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InkDocumentRecord, InkRuntime } from "octos-lesson-language/ink-runtime";
import { mergeSubmission, unansweredItems, worksheetRegionAt, worksheetScores, type Worksheet, type WorksheetItem } from "./worksheet-contract";
import { answerCrops, planComposite } from "./worksheet-composite";
import { markBoardDeleted } from "../deleted-boards";
import { WorksheetAccountChanged, WorksheetApi, isWorksheetRefusal } from "./worksheet-api";
import { hasWorksheetDraft, loadWorksheetDraft, removeWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import { quizHref, requestedWorksheet } from "./worksheet-entry";
import { footerBox, itemView, resultCovers, sheetHeight } from "./worksheet-geometry";
import { inkFixture, submittedFixture, worksheetFixture } from "./worksheet-fixture";
import { trackWorksheetInk, worksheetInkClosing, worksheetInkStore, type WorksheetInkLedger } from "./worksheet-ink";
import { worksheetLessonContext, worksheetLessonRequest } from "./worksheet-lesson";
import { failedTranscription, parseTranscription, transcriptionRequest } from "./worksheet-transcription";

const sheet = worksheetFixture();

describe("worksheet boxes", () => {
  it("gives a point to the box it is in and to no other", () => {
    expect(worksheetRegionAt(sheet, { x: 41, y: 421 })).toEqual({ item_id: "b", region: "answer" });
    expect(worksheetRegionAt(sheet, { x: 401, y: 700 })).toEqual({ item_id: "b", region: "scratch" });
    expect(worksheetRegionAt(sheet, { x: 370, y: 500 })).toBeNull();
    expect(worksheetRegionAt(sheet, { x: 100, y: 200 })).toBeNull();
  });
  it("counts a question with scratch work only as unanswered", () => {
    expect(unansweredItems(sheet, {}, [])).toEqual(["a", "b"]);
    expect(unansweredItems(sheet, { a: "x" }, ["b"])).toEqual([]);
  });
});

describe("worksheet entry", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("opens a known pack only where the prototype is enabled", () => {
    vi.stubEnv("DEV", true);
    expect(requestedWorksheet("?worksheet=prototype")).toEqual({ pack_id: "prototype-three" });
    expect(requestedWorksheet("?worksheet=toString")).toBeUndefined();
    expect(requestedWorksheet("")).toBeUndefined();
    const choice = { size: 5, style: "foundation", topic: "queues" } as const;
    for (const warm_up of [true, false]) expect(requestedWorksheet(new URL(quizHref({ ...choice, warm_up }), "http://learn.test").search)).toEqual({ pack_id: "cn-g2-spring-math", ...choice, warm_up });
    expect(requestedWorksheet("?worksheet=quiz&size=5&style=foundation&topic=queues")).toMatchObject({ warm_up: true });
    for (const bad of ["size=6&style=thinking&topic=mixed", "size=5&style=olympiad&topic=mixed", "size=5&style=thinking&topic=toString", "style=thinking&topic=mixed"]) expect(requestedWorksheet(`?worksheet=quiz&${bad}`), bad).toBeUndefined();
    vi.stubEnv("DEV", false);
    expect(requestedWorksheet("?worksheet=prototype")).toBeUndefined();
    vi.stubEnv("VITE_ENABLE_WORKSHEET_PROTOTYPE", "true");
    expect(requestedWorksheet("?worksheet=prototype")).toEqual({ pack_id: "prototype-three" });
  });
});

describe("worksheet draft", () => {
  beforeEach(() => localStorage.clear());
  it("comes back for its own account and board only and refuses anything damaged", () => {
    const draft = { version: 1 as const, worksheet: sheet, choices: { a: "y" }, active_item_id: "b" };
    const key = "octos-learning-worksheet:v2:alice:learn-";
    saveWorksheetDraft("alice", draft);
    expect(loadWorksheetDraft("alice", "learn-sheet")).toEqual(draft);
    expect(loadWorksheetDraft("bob", "learn-sheet")).toBeNull();
    expect(loadWorksheetDraft("alice", "learn-other")).toBeNull();
    localStorage.setItem(`${key}other`, localStorage.getItem(`${key}sheet`)!);
    expect(loadWorksheetDraft("alice", "learn-other")).toBeNull();
    localStorage.setItem(`${key}sheet`, "{");
    expect(loadWorksheetDraft("alice", "learn-sheet")).toBeNull();
    saveWorksheetDraft("bob", draft);
    localStorage.setItem("octos-learning-worksheet:v1:learn-sheet", "{}");
    removeWorksheetDraft("alice", "learn-sheet");
    expect(localStorage.getItem("octos-learning-worksheet:v1:learn-sheet")).toBeNull();
    expect(loadWorksheetDraft("bob", "learn-sheet")).toEqual(draft);
    removeWorksheetDraft("bob", "learn-sheet");
    expect(hasWorksheetDraft("learn-sheet")).toBe(false);
    expect(hasWorksheetDraft("learn-other")).toBe(true);
  });
  it("is not written again for a deleted board", () => {
    markBoardDeleted("alice", "learn-gone");
    const draft = { version: 1 as const, worksheet: { ...sheet, session_id: "learn-gone" }, choices: {} };
    saveWorksheetDraft("alice", draft);
    expect(hasWorksheetDraft("learn-gone")).toBe(false);
    saveWorksheetDraft("bob", draft);
    expect(loadWorksheetDraft("bob", "learn-gone")).toEqual(draft);
  });
});

describe("worksheet service", () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem("octos_session_token", "token-a"); });
  const open = (answer: () => Promise<Response>) => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => answer());
    return { fetcher, api: new WorksheetApi({ owner: "alice", token: "token-a" }, fetcher as unknown as typeof fetch) };
  };
  it("names its account in every request and takes answers of that account only", async () => {
    const { api, fetcher } = open(async () => Response.json({ profile_id: "alice", worksheet: null, submission: null }));
    await api.forSession("learn-sheet");
    await api.submit("w", { submission_id: "s", choices: {}, ink: inkFixture() });
    for (const [, init] of fetcher.mock.calls) expect(init.headers).toMatchObject({ Authorization: "Bearer token-a", "X-Learning-Owner": "alice" });
    await expect(open(async () => Response.json({ profile_id: "bob", worksheet: null, submission: null })).api.forSession("learn-sheet")).rejects.toBeInstanceOf(WorksheetAccountChanged);
  });
  it("sends nothing, and uses no late answer, once another account is signed in", async () => {
    let arrive!: (response: Response) => void;
    const { api, fetcher } = open(() => new Promise((resolve) => { arrive = resolve; }));
    const late = api.forSession("learn-sheet");
    localStorage.setItem("octos_session_token", "token-b");
    arrive(Response.json({ profile_id: "alice", worksheet: sheet, submission: null }));
    await expect(late).rejects.toBeInstanceOf(WorksheetAccountChanged);
    await expect(api.forSession("learn-sheet")).rejects.toBeInstanceOf(WorksheetAccountChanged);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("tells a refusal from a delivery that is uncertain", async () => {
    const failure = (status: number) => open(async () => new Response("{}", { status })).api.forSession("learn-sheet").catch((error: unknown) => error);
    for (const status of [400, 404, 413, 422]) expect(isWorksheetRefusal(await failure(status)), String(status)).toBe(true);
    for (const status of [401, 403, 408, 409, 429, 500, 502, 503]) expect(isWorksheetRefusal(await failure(status)), String(status)).toBe(false);
    expect(isWorksheetRefusal(new TypeError("network"))).toBe(false);
    // Too large to send: refused without a request whose failure would look like a lost connection.
    const { api, fetcher } = open(async () => Response.json({}));
    const ink = inkFixture(["s1", "b", "answer"]);
    ink.strokes[0]!.paths[0]!.d = "M1,1".repeat(3 * 1024 * 1024);
    expect(isWorksheetRefusal(await api.submit("w", { submission_id: "s", choices: {}, ink }).catch((error: unknown) => error))).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("worksheet results", () => {
  const of = (a: string, revisionA: number, b: string, revisionB: number, lesson?: string) => submittedFixture([{ item_id: "a", status: a, revision: revisionA, ...(lesson ? { lesson_turn_id: lesson } : {}) }, { item_id: "b", status: b, revision: revisionB }] as never).submission!;
  const statuses = (submission: ReturnType<typeof of>) => submission.results.map((result) => result.status);
  it("come out the same whichever answer arrives first", () => {
    // The second question was marked wrong from a misreading, then put right.
    const answers = [of("correct", 3, "incorrect", 2), of("correct", 3, "correct", 3), of("unclear", 2, "incorrect", 2), of("pending", 1, "pending", 1)];
    for (const order of [answers, [...answers].reverse(), [answers[1]!, answers[3]!, answers[0]!, answers[2]!]]) {
      const merged = order.reduce<ReturnType<typeof of> | null>((known, next) => mergeSubmission(known, next), null)!;
      expect(statuses(merged)).toEqual(["correct", "correct"]);
      expect(merged.grading).toBe("complete");
    }
  });
  it("keep the lesson the page linked, and move a failed reading on", () => {
    expect(mergeSubmission(of("correct", 1, "service_error", 2, "turn-2"), of("correct", 1, "unclear", 3, "turn-1")).results).toMatchObject([{ lesson_turn_id: "turn-2" }, { status: "unclear" }]);
  });
});

describe("worksheet reading contract", () => {
  const submission = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending" }]).submission!;
  const request = transcriptionRequest(sheet, submission, ["a", "b"]);
  const reply = (items: unknown) => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id: "sheet-1", submission_id: "sub-1", items });
  it("names only written questions, by label and answer format", () => {
    expect(request.items).toEqual([{ item_id: "b", label: "2", answer_format: "number" }]);
  });
  it("keeps the named fields of a matching reply", () => {
    expect(parseTranscription(reply([{ item_id: "b", status: "read", text: " 42 ", confidence: "high", correct: true }]), request).items)
      .toEqual([{ item_id: "b", status: "read", text: "42", confidence: "high" }]);
    expect(parseTranscription(reply([{ item_id: "b", status: "service_error", text: "42" }]), request).items).toEqual([{ item_id: "b", status: "service_error" }]);
    expect(parseTranscription(failedTranscription(request), request).items[0]!.status).toBe("service_error");
  });
  it("asks for a row by its number of parts, and takes one text for each of them", () => {
    const row = structuredClone(sheet);
    Object.assign(row.items[1]!, { answer_format: "row", blanks: ["每人", "还剩"] });
    const asked = transcriptionRequest(row, submission, ["b"]);
    expect(asked.items).toEqual([{ item_id: "b", label: "2", answer_format: "row", blanks: 2 }]);
    expect(parseTranscription(reply([{ item_id: "b", status: "read", texts: ["3", " 2"], confidence: "high" }]), asked).items).toEqual([{ item_id: "b", status: "read", texts: ["3", "2"], confidence: "high" }]);
    for (const bad of [{ text: "3 2" }, { texts: ["3"] }, { texts: ["3", ""] }]) expect(() => parseTranscription(reply([{ item_id: "b", status: "read", confidence: "high", ...bad }]), asked)).toThrow();
    const [crop] = answerCrops(row, inkFixture(["s1", "b", "answer"]), ["b"], () => null);
    expect(crop!.dividers).toEqual([190]);
    expect(worksheetLessonContext(row.items[1]!, { item_id: "b", status: "incorrect", revision: 2, recognized_texts: ["3", "2"], explanation: "每人 4 颗。" }, {})).toContain("学生的答案：每人 3，还剩 2");
  });
  it("takes no answer from the names of a row that was left empty", () => {
    const row = structuredClone(sheet.items[1]!);
    Object.assign(row, { answer_format: "row", blanks: ["红队", "蓝队"] });
    for (const texts of [undefined, ["", " "]]) {
      const context = worksheetLessonContext(row, { item_id: "b", status: "unanswered", revision: 1, ...(texts ? { recognized_texts: texts } : {}) }, {});
      expect(context).toContain("学生没有作答。");
      expect(context).not.toContain("红队");
    }
  });
  it("refuses a reply to anything else", () => {
    for (const bad of [null, { ...reply([]), submission_id: "sub-2" }, reply([]), reply([{ item_id: "a", status: "unclear" }]),
      reply([{ item_id: "b", status: "read", text: "42" }]), reply([{ item_id: "b", status: "read", confidence: "high" }]),
      reply([{ item_id: "b", status: "unclear" }, { item_id: "b", status: "unclear" }])]) {
      expect(() => parseTranscription(bad, request)).toThrow();
    }
  });
});

describe("worksheet composite", () => {
  const none = () => null;
  it("cuts answer boxes only, grown to a stroke that left its box", () => {
    const ink = inkFixture(["s1", "b", "answer"], ["s2", "b", "scratch"]);
    const [crop] = answerCrops(sheet, ink, ["a", "b"], () => ({ x: 30, y: 430, width: 100, height: 50 }));
    expect(crop!.strokes.map((stroke) => stroke.stroke_id)).toEqual(["s1"]);
    expect(crop!.source).toEqual({ x: 30, y: 420, width: 310, height: 200 });
    expect(answerCrops(sheet, inkFixture(["s2", "b", "scratch"]), ["b"], none)).toEqual([]);
  });
  it("stacks labelled rows that never touch and keeps the image within its limit", () => {
    const [crop] = answerCrops(sheet, inkFixture(["s1", "b", "answer"]), ["b"], none);
    for (const count of [1, 3, 9, 20]) {
      const plan = planComposite(Array.from({ length: count }, (_, index) => ({ ...crop!, item_id: `i${index}`, label: String(index + 1) })));
      expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(2400);
      plan.cells.forEach((cell, index) => {
        expect(cell.image.x).toBeGreaterThan(cell.label_box.x + cell.label_box.width);
        expect(cell.frame.x + cell.frame.width).toBeLessThanOrEqual(plan.width);
        if (index) expect(cell.frame.y).toBeGreaterThan(plan.cells[index - 1]!.frame.y + plan.cells[index - 1]!.frame.height);
      });
    }
  });
});

describe("worksheet lesson request", () => {
  it("shows the question asked and tells the lesson what the learner answered", () => {
    const [choice, written] = sheet.items;
    expect(worksheetLessonRequest(written!)).toBe("请讲解练习第 2 题：50 − 8");
    const wrong = worksheetLessonContext(written!, { item_id: "b", status: "incorrect", revision: 2, recognized_text: "43", explanation: "50 - 8 = 42。" }, {});
    expect(wrong).toContain("学生的答案：43");
    expect(wrong).toContain("不正确");
    expect(wrong).not.toContain("42");
    expect(worksheetLessonContext(choice!, { item_id: "a", status: "correct" }, { a: "x" })).toContain("学生的答案：7");
    expect(worksheetLessonContext(written!, { item_id: "b", status: "unanswered", revision: 1 }, {})).toContain("学生没有作答。");
  });
});

describe("worksheet ink", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); delete (window as { OctosNativeInk?: unknown }).OctosNativeInk; delete (window as { __octosNativeInkBatch?: unknown }).__octosNativeInkBatch; document.body.innerHTML = ""; });

  /** An ink runtime reduced to what the tracker reads: strokes appear while the pointer's end is handled. */
  function setup(native = false, restoring = false) {
    const viewport = document.createElement("div");
    document.body.append(viewport);
    document.elementFromPoint = () => viewport;
    const ledger: WorksheetInkLedger = new Map();
    const strokes = new Map<string, SVGGElement>();
    let restored!: () => void, broken!: (cause: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { restored = resolve; broken = reject; });
    ready.catch(() => undefined);
    if (!restoring) restored();
    let changed = new Set<string>(), removed: string[] = [], first = true;
    const listeners = new Set<(state: unknown) => void>();
    const state = { mode: "draw", content_revision: 1 };
    const changes = () => { state.content_revision += 1; listeners.forEach((listener) => listener({ ...state })); };
    const add = (id: string, drawnAt: string, d = "M1,2L3,4") => {
      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.innerHTML = `<path d="${d}" fill="none" stroke="#000" stroke-width="3" data-octos-ink-drawn-at="${drawnAt}"></path>`;
      strokes.set(id, group); changed.add(id); changes();
    };
    const runtime = {
      ready,
      get state() { return { ...state }; },
      subscribe(listener: (value: unknown) => void) { listeners.add(listener); listener({ ...state }); return () => listeners.delete(listener); },
      saveNow: vi.fn(async () => undefined),
      getVectorInkUpdate() {
        const ids = first ? [...strokes.keys()] : [...changed];
        const update = { kind: first ? "full" : "delta", revision: state.content_revision, upsert: ids.flatMap((id, index) => strokes.has(id) ? [{ id, z_index: [...strokes.keys()].indexOf(id) + index * 0, element: strokes.get(id)! }] : []), remove_ids: removed, ...(first ? { root: document.createElementNS("http://www.w3.org/2000/svg", "svg") } : {}) };
        first = false; changed = new Set(); removed = [];
        return update;
      },
    };
    const committed: string[] = [];
    const cancel = vi.fn();
    if (native) Object.assign(window, { OctosNativeInk: { cancel }, __octosNativeInkBatch: (batch: { action: string; pointerId: number }) => { if (batch.action === "up") { committed.push(`n${batch.pointerId}`); add(`n${batch.pointerId}`, String(batch.pointerId)); } } });
    const onRefused = vi.fn(), onAnswered = vi.fn(), onActiveItem = vi.fn();
    const tracker = trackWorksheetInk({ ink: runtime as unknown as InkRuntime, view: { viewportToBoard: (point) => point }, viewport, worksheet: sheet, ledger, onRefused, onAnswered, onActiveItem });
    cleanups.push(() => tracker.destroy());
    let count = 0;
    // Like the runtime, which keeps a cancelled stroke; every stroke here is drawn within one millisecond.
    for (const type of ["pointerup", "pointercancel"]) viewport.addEventListener(type, () => add(`s${++count}`, "1000", `M${count},2L${count},4`));
    const send = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
      viewport.dispatchEvent(event);
      return event;
    };
    const erase = (id: string) => { strokes.delete(id); removed.push(id); changes(); };
    /** One change that takes strokes away and leaves pieces of them. */
    const cut = (ids: string[], pieces: [string, string][]) => {
      ids.forEach((id) => { strokes.delete(id); removed.push(id); });
      pieces.forEach(([id, d]) => { const group = document.createElementNS("http://www.w3.org/2000/svg", "g"); group.innerHTML = `<path d="${d}" fill="none" stroke="#000" stroke-width="3"></path>`; strokes.set(id, group); changed.add(id); });
      changes();
    };
    return { cut, restored, broken, tracker, ledger, runtime, add, erase, send, onRefused, onAnswered, onActiveItem, committed, cancel };
  }

  it("keeps the box a stroke started in, wherever it ends", async () => {
    const probe = setup();
    probe.send("pointerdown", 60, 450);
    probe.send("pointerup", 700, 500);
    probe.send("pointerdown", 700, 500);
    probe.send("pointerup", 60, 450);
    expect([...probe.ledger].map(([id, owner]) => [id, owner.item_id, owner.region])).toEqual([["s1", "b", "answer"], ["s2", "b", "scratch"]]);
    expect(probe.onActiveItem).toHaveBeenCalledWith("b");
    expect(probe.onAnswered).toHaveBeenLastCalledWith(["b"]);
    const frozen = await probe.tracker.freeze();
    expect(probe.runtime.saveNow).toHaveBeenCalled();
    expect(frozen.strokes).toEqual([
      { stroke_id: "s1", item_id: "b", region: "answer", paths: [{ d: "M1,2L1,4", fill: "none", stroke: "#000", stroke_width: 3 }] },
      { stroke_id: "s2", item_id: "b", region: "scratch", paths: [{ d: "M2,2L2,4", fill: "none", stroke: "#000", stroke_width: 3 }] },
    ]);
  });
  it("stops a stroke that starts outside every box before the editor sees it", () => {
    const probe = setup();
    const reached = vi.fn();
    document.body.firstElementChild!.addEventListener("pointerdown", reached);
    const event = probe.send("pointerdown", 370, 500);
    expect(event.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    expect(probe.onRefused).toHaveBeenCalledTimes(1);
    expect(probe.ledger.size).toBe(0);
  });
  it("gives pieces the eraser leaves to their stroke's owner, and leaves unknown ink out", async () => {
    const probe = setup();
    probe.send("pointerdown", 60, 450);
    probe.send("pointerup", 60, 460);
    probe.send("pointerdown", 700, 500);
    probe.send("pointerup", 700, 510);
    // Both cut in one sweep, although they were drawn in the same millisecond.
    probe.cut(["s1", "s2"], [["right", "M2,2L2,3"], ["left", "M1,3L1,4"]]);
    probe.add("unknown", "1000");
    expect(probe.ledger.get("left")).toEqual({ item_id: "b", region: "answer" });
    expect(probe.ledger.get("right")).toEqual({ item_id: "b", region: "scratch" });
    expect((await probe.tracker.freeze()).strokes.map((stroke) => stroke.stroke_id)).toEqual(["right", "left"]);
  });
  it("hands in a cancelled stroke, since the editor still shows it", async () => {
    const probe = setup();
    probe.send("pointerdown", 700, 500);
    probe.send("pointercancel", 700, 510);
    expect((await probe.tracker.freeze()).strokes).toMatchObject([{ stroke_id: "s1", region: "scratch" }]);
  });
  it("gives nothing to hand in until the saved ink is back, nor if it cannot be read", async () => {
    const probe = setup(false, true), done = vi.fn();
    const freezing = probe.tracker.freeze().then((ink) => { done(); return ink; });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(done).not.toHaveBeenCalled();
    probe.ledger.set("old", { item_id: "b", region: "answer" });
    probe.add("old", "1");
    probe.restored();
    expect((await freezing).strokes.map((stroke) => stroke.stroke_id)).toEqual(["old"]);
    const lost = setup(false, true);
    lost.broken(new Error("unreadable"));
    await expect(lost.tracker.freeze()).rejects.toThrow("unreadable");
    expect(lost.runtime.saveNow).not.toHaveBeenCalled();
  });
  it("still hands every update to the Android mirror, once", () => {
    const probe = setup();
    probe.send("pointerdown", 60, 450);
    probe.send("pointerup", 60, 460);
    expect(probe.runtime.getVectorInkUpdate()).toMatchObject({ kind: "full", upsert: [{ id: "s1" }], remove_ids: [] });
    probe.add("s9", "t9");
    probe.erase("s1");
    expect(probe.runtime.getVectorInkUpdate()).toMatchObject({ kind: "delta", upsert: [{ id: "s9" }], remove_ids: ["s1"] });
    expect(probe.runtime.getVectorInkUpdate()).toMatchObject({ kind: "delta", upsert: [], remove_ids: [] });
  });
  it("owns or refuses the APK's native strokes the same way", () => {
    const probe = setup(true);
    const batch = (action: string, pointerId: number, x: number, y: number) =>
      (window as unknown as { __octosNativeInkBatch(value: unknown): void }).__octosNativeInkBatch({ action, pointerId, points: [{ x, y }] });
    batch("down", 1, 60, 450); batch("up", 1, 60, 460);
    batch("down", 2, 370, 500); batch("move", 2, 60, 450); batch("up", 2, 60, 460);
    expect(probe.committed).toEqual(["n1"]);
    expect(probe.cancel).toHaveBeenCalledWith(2);
    expect(probe.ledger.get("n1")).toMatchObject({ item_id: "b", region: "answer" });
    expect(probe.onRefused).toHaveBeenCalledTimes(1);
    // One the APK cancels is dropped by the runtime, and leaves nothing for the next stroke.
    batch("down", 3, 60, 450); batch("cancel", 3, 60, 460);
    batch("down", 4, 700, 500); batch("up", 4, 700, 510);
    expect(probe.ledger.get("n4")).toEqual({ item_id: "b", region: "scratch" });
    expect(probe.ledger.has("n3")).toBe(false);
  });
  it("stores owners with the ink, and opens a document only after its last save", async () => {
    const records = new Map<string, InkDocumentRecord>();
    const base = { load: async (key: string) => records.get(key) ?? null, save: async (key: string, record: InkDocumentRecord) => { records.set(key, record); } };
    await worksheetInkStore(base, new Map([["s1", { item_id: "b", region: "answer" as const }]])).save("k", { svg: "<svg/>" } as InkDocumentRecord);
    let finish!: () => void;
    worksheetInkClosing("k", new Promise<void>((resolve) => { finish = resolve; }));
    const ledger: WorksheetInkLedger = new Map();
    const loaded = vi.fn();
    const loading = Promise.resolve(worksheetInkStore(base, ledger).load("k")).then(loaded);
    await Promise.resolve();
    expect(loaded).not.toHaveBeenCalled();
    finish();
    await loading;
    expect(ledger.get("s1")).toEqual({ item_id: "b", region: "answer" });
  });
});

describe("the question bank", () => {
  it("is never part of the page: no source file reaches the questions, answers or grading", () => {
    const files = import.meta.glob("/src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(500);
    const reaching = Object.entries(files).filter(([, text]) => /(?:from|import)\s*\(?\s*["'][^"']*(?:worksheet-bank|worksheet-packs|\/worksheets\.mjs)/u.test(text)).map(([file]) => file);
    expect(reaching).toEqual([]);
  });
});

describe("what the camera shows of a worksheet", () => {
  const [first, last] = [sheet.items[0]!, sheet.items.at(-1)!];
  const end = (box: { y: number; height: number }) => box.y + box.height;
  it("leaves out the empty place for results until it is handed in, and keeps the button with the last question", () => {
    expect(itemView(sheet, first, false).y).toBe(sheet.header.y);
    expect(end(itemView(sheet, first, false))).toBe(end(first.item_bbox) - 176);
    expect(end(itemView(sheet, last, false))).toBe(end(footerBox(sheet, false)));
    expect(footerBox(sheet, false).y).toBe(end(last.item_bbox) - 176);
    expect(itemView(sheet, last, true)).toEqual(last.item_bbox);
    expect(footerBox(sheet, true)).toEqual(sheet.footer);
    expect(sheetHeight(sheet, true)).toBe(sheet.frame.height);
  });
});

describe("a worksheet with warm-ups", () => {
  const box = (y: number, height: number) => ({ x: 20, y, width: 960, height });
  const written = (item_id: string, label: string, section_id: string, y: number) => ({ item_id, label, section_id, kind: "calculation" as const, prompt: "算一算：7 × 8", answer_format: "number" as const,
    item_bbox: box(y, 520), answer_bbox: { x: 40, y: y + 92, width: 300, height: 200 }, scratch_bbox: { x: 400, y: y + 92, width: 540, height: 240 } });
  const divided: Worksheet = { ...sheet, frame: { x: 0, y: 0, width: 1000, height: 1920 }, footer: box(1820, 80),
    sections: [{ section_id: "warm_up", title: "热身", bbox: box(120, 44) }, { section_id: "main", title: "正卷", bbox: box(1240, 44) }],
    items: [written("w1", "热身 1", "warm_up", 172), written("w2", "热身 2", "warm_up", 700), written("q1", "1", "main", 1292)] };
  const [w1, w2, q1] = divided.items as [WorksheetItem, WorksheetItem, WorksheetItem];
  const settled = (item_id: string, status: "correct" | "incorrect" | "unanswered") => ({ item_id, status, revision: 1 });

  it("counts each part for itself, and an undivided one as a whole", () => {
    expect(worksheetScores(divided, [settled("w1", "correct"), settled("w2", "unanswered"), settled("q1", "correct")])).toEqual([{ title: "热身", right: 1, total: 2 }, { title: "正卷", right: 1, total: 1 }]);
    expect(worksheetScores(sheet, [settled("a", "correct"), settled("b", "incorrect")])).toEqual([{ title: undefined, right: 1, total: 2 }]);
  });
  it("tells the reader each question by its place, in the request and in the image, whatever it is called on the page", () => {
    const submission = { ...submittedFixture([{ item_id: "w1", status: "pending" }]).submission!, ink: inkFixture(["s1", "w1", "answer"], ["s2", "w2", "answer"], ["s3", "q1", "answer"]) };
    const labels = transcriptionRequest(divided, submission, ["w2", "q1"]).items.map((item) => item.label);
    expect(labels).toEqual(["2", "3"]);
    expect(answerCrops(divided, submission.ink, ["w2", "q1"], () => null).map((crop) => crop.label)).toEqual(labels);
    for (const label of labels) expect(label).toMatch(/^[A-Za-z0-9]{1,4}$/u);
  });
  it("is asked about by name", () => {
    expect(worksheetLessonRequest(w1)).toBe("请讲解练习“热身 1”：算一算：7 × 8");
    expect(worksheetLessonRequest(q1)).toBe("请讲解练习第 1 题：算一算：7 × 8");
  });
  it("shows the first question of a part together with the part's name", () => {
    expect(itemView(divided, w1, false).y).toBe(divided.header.y);
    expect(itemView(divided, w2, false).y).toBe(700);
    expect(itemView(divided, q1, false).y).toBe(1240);
    expect(itemView(divided, q1, true)).toEqual(q1.item_bbox);
  });
});

it("keeps an older worksheet's boxes free of the button, though it has less room for results", () => {
  const last = { ...sheet.items[1]!, item_bbox: { x: 32, y: 798, width: 936, height: 460 }, answer_bbox: { x: 56, y: 898, width: 300, height: 200 }, scratch_bbox: { x: 388, y: 898, width: 556, height: 336 } } as WorksheetItem;
  const older: Worksheet = { ...sheet, frame: { x: 0, y: 0, width: 1000, height: 1380 }, footer: { x: 32, y: 1282, width: 936, height: 74 }, items: [sheet.items[0]!, last] };
  expect(footerBox(older, false).y).toBeGreaterThanOrEqual(898 + 336);
  expect(footerBox(older, false).y).toBeLessThanOrEqual(1282);
  expect(resultCovers(last)).toBe(true);
});
