import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InkDocumentRecord, InkRuntime } from "octos-lesson-language/ink-runtime";
import { isPaged, mergeSubmission, unansweredItems, worksheetPercent, worksheetRegionAt, worksheetScores, type Worksheet, type WorksheetItem } from "./worksheet-contract";
import { answerCrops, planComposite } from "./worksheet-composite";
import { markBoardDeleted } from "../deleted-boards";
import { NoOpenMistakes, WorksheetAccountChanged, WorksheetApi, isWorksheetRefusal } from "./worksheet-api";
import { hasWorksheetDraft, loadWorksheetDraft, removeWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import { requestedWorksheet, WORKSHEET_PARAMETERS, worksheetHref } from "./worksheet-entry";
import { footerBox, hasNext, isCentred, itemLift, itemsOnPage, itemView, leadsTo, nextStripView, pageInView, pageOfItem, resultCovers, seenThrough, sheetHeight, shownSheet, stripView } from "./worksheet-geometry";
import { inkFixture, pagedFixture, submittedFixture, worksheetFixture } from "./worksheet-fixture";
import { inkZonesBeside, trackWorksheetInk, worksheetInkClosing, worksheetInkStore, worksheetInkZones, type WorksheetInkLedger } from "./worksheet-ink";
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
    const choice = { style: "foundation", topic: "queues" } as const;
    for (const [warmup_count, question_count] of [[0, 1], [3, 5], [20, 20]] as const) {
      expect(requestedWorksheet(new URL(worksheetHref({ ...choice, warmup_count, question_count }), "http://learn.test").search)).toEqual({ pack_id: "cn-g2-spring-math", ...choice, warmup_count, question_count });
    }
    const counts = "question_count=5&warmup_count=3";
    for (const bad of [`${counts}&style=olympiad&topic=mixed`, `${counts}&style=thinking&topic=toString`, "style=thinking&topic=mixed", ...["question_count=0&warmup_count=3", "question_count=21&warmup_count=3", "question_count=5&warmup_count=21", "question_count=5&warmup_count=-1", "question_count=5&warmup_count=", "question_count=1e1&warmup_count=3"].map((some) => `${some}&style=thinking&topic=mixed`)]) expect(requestedWorksheet(`?worksheet=quiz&${bad}`), bad).toBeUndefined();
    const drill = { mode: "drill", source_worksheet_id: "sheet-1", source_item_id: "w2" } as const, tower = { mode: "tower", tower_floor: 12 } as const;
    for (const sheet of [drill, tower, { mode: "review" } as const, { mode: "review", question_count: 3 } as const]) {
      const url = new URL(worksheetHref(sheet), "http://learn.test");
      expect(requestedWorksheet(url.search)).toEqual({ pack_id: "cn-g2-spring-math", ...sheet });
      // Taken out of the address once the board is there.
      expect([...url.searchParams.keys()].filter((name) => !(WORKSHEET_PARAMETERS as readonly string[]).includes(name))).toEqual([]);
    }
    for (const bad of ["review&question_count=1.5", "drill&source=sheet-1", "drill&item=q1", "drill&source=a b&item=q1", "tower", "tower&floor=0", "tower&floor=1.5", "tower&floor=-1", "tower&floor=1e3", "tower&floor=99999999999999999999"]) expect(requestedWorksheet(`?worksheet=${bad}`), bad).toBeUndefined();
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
  it("advertises diagram support on every kind of new worksheet and leaves reopening unchanged", async () => {
    const { api, fetcher } = open(async () => Response.json({ profile_id: "alice", worksheet: null, submission: null }));
    for (const choice of [
      { style: "thinking", topic: "mixed", question_count: 5, warmup_count: 3 },
      { style: "challenge", topic: "geometry", question_count: 5, warmup_count: 0 },
      { mode: "tower", tower_floor: 1 },
      { mode: "drill", source_worksheet_id: "source", source_item_id: "q1" },
    ] as const) {
      const request = { pack_id: "cn-g2-spring-math", ...choice } as const;
      await api.create("learn-sheet", request, "zh-CN");
      expect(JSON.parse(String(fetcher.mock.lastCall![1].body))).toEqual({ session_id: "learn-sheet", language: "zh-CN", ...request, diagrams: true });
    }
    await api.forSession("learn-sheet");
    const [url, init] = fetcher.mock.lastCall!;
    expect(url.endsWith("?session_id=learn-sheet")).toBe(true);
    expect(init.body).toBeUndefined();
  });
  it("names its account in every request and takes answers of that account only", async () => {
    const { api, fetcher } = open(async () => Response.json({ profile_id: "alice", worksheet: null, submission: null }));
    await api.forSession("learn-sheet");
    await api.submit("w", { submission_id: "s", choices: {}, ink: inkFixture() });
    for (const [, init] of fetcher.mock.calls) expect(init.headers).toMatchObject({ Authorization: "Bearer token-a", "X-Learning-Owner": "alice" });
    await expect(open(async () => Response.json({ profile_id: "bob", worksheet: null, submission: null })).api.forSession("learn-sheet")).rejects.toBeInstanceOf(WorksheetAccountChanged);
  });
  it("loads only this account's mistakes and distinguishes an empty review from other conflicts", async () => {
    const { api, fetcher } = open(async () => Response.json({ profile_id: "alice", open_count: 0, cleared_count: 1, open: [] }));
    expect((await api.mistakes()).cleared_count).toBe(1);
    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching(/worksheets\/mistakes$/), expect.objectContaining({
      method: "GET", headers: { Authorization: "Bearer token-a", "X-Learning-Owner": "alice" },
    }));
    const review = (code: string) => open(async () => Response.json({ code }, { status: 409 })).api
      .create("learn-review", { pack_id: "cn-g2-spring-math", mode: "review" }, "zh-CN");
    await expect(review("no_open_mistakes")).rejects.toBeInstanceOf(NoOpenMistakes);
    await expect(review("other")).rejects.toMatchObject({ status: 409 });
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
  it("keep the floor of the tower from the later answer, also when it is a lower one", () => {
    const floor = (tower_cleared?: number, tower_revision?: number) => ({ ...of("correct", 1, "correct", 1), ...(tower_cleared === undefined ? {} : { tower_cleared }), ...(tower_revision === undefined ? {} : { tower_revision }) });
    // A board was deleted at 8. Whichever answer comes last, and once more after that.
    for (const order of [[[2, 7], [1, 8]], [[1, 8], [2, 7]], [[2, 7], [1, 8], [2, 7]]] as const) {
      const merged = order.map(([cleared, revision]) => floor(cleared, revision)).reduce((known, next) => mergeSubmission(known, next));
      expect([merged.tower_cleared, merged.tower_revision]).toEqual([1, 8]);
    }
    expect(mergeSubmission(floor(1, 8), floor(2, 9)).tower_cleared).toBe(2);
    // From a service that says nothing of it.
    expect(mergeSubmission(floor(3, 4), floor()).tower_cleared).toBe(3);
    expect(mergeSubmission(floor(), floor())).not.toHaveProperty("tower_cleared");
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
  it("puts many boxes side by side, in the sheet's order, apart, within the image's limit and large enough to read", () => {
    const [crop] = answerCrops(sheet, inkFixture(["s1", "b", "answer"]), ["b"], none);
    const of = (width: number, height: number) => ({ ...crop!, source: { x: 0, y: 0, width, height } });
    // Short warm-ups, and questions with one number or a row of two.
    const made = (warmUps: number, main: number) => [...Array.from({ length: warmUps }, () => of(190, 130)), ...Array.from({ length: main }, (_, index) => index % 5 === 4 ? of(440, 200) : of(300, 200))];
    const narrow = planComposite(Array.from({ length: 15 }, () => of(128, 106)));
    expect(narrow.height / narrow.width).toBeLessThan(2.2);
    expect(narrow.scale).toBe(2);
    for (const [warmUps, main, columns, least] of [[0, 1, 1, 2], [0, 5, 1, 2], [3, 5, 2, 1.9], [10, 5, 2, 1.8], [10, 6, 2, 1.8], [10, 10, 3, 1.4], [20, 10, 3, 1.2], [20, 20, 3, .9]] as const) {
      const crops = made(warmUps, main), what = `${warmUps} + ${main}`;
      const plan = planComposite(crops.map((one, index) => ({ ...one, item_id: `i${index}`, label: String(index + 1) })));
      expect(Math.max(plan.width, plan.height), what).toBeLessThanOrEqual(3072);
      expect(plan.scale, what).toBeGreaterThanOrEqual(least);
      expect(new Set(plan.cells.map((cell) => cell.frame.x)).size, what).toBe(columns);
      plan.cells.forEach((cell, index) => {
        expect(cell.label).toBe(String(index + 1));
        expect(cell.image.x).toBeGreaterThan(cell.label_box.x + cell.label_box.width);
        expect(cell.image.x + cell.image.width).toBeLessThan(cell.frame.x + cell.frame.width);
        expect(cell.frame.x + cell.frame.width).toBeLessThan(plan.width);
        expect(cell.frame.y + cell.frame.height).toBeLessThan(plan.height);
        for (const other of plan.cells.slice(index + 1)) {
          expect(other.frame.x >= cell.frame.x + cell.frame.width + 20 || other.frame.x + other.frame.width + 20 <= cell.frame.x || other.frame.y >= cell.frame.y + cell.frame.height + 20, what).toBe(true);
          // From left to right, then down.
          expect(other.frame.y > cell.frame.y || (other.frame.y === cell.frame.y && other.frame.x > cell.frame.x), what).toBe(true);
        }
      });
    }
  });
});

describe("worksheet lesson request", () => {
  it("gives the lesson the diagram without the solution or a bitmap", () => {
    const item: WorksheetItem = { ...sheet.items[1]!, prompt: "再过15分钟，钟面是几时几分？", diagram: { kind: "clock", hour: 11, minute: 55 } };
    const context = worksheetLessonContext(item, { item_id: "b", status: "unanswered", revision: 1, explanation: "12时10分" }, {});
    expect(context).toContain("钟面显示11时55分");
    expect(context).not.toContain("12时10分");
  });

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
  function setup(native = false, restoring = false, worksheet = sheet) {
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
    const from = new Map<number, string>();
    if (native) Object.assign(window, { OctosNativeInk: { cancel }, __octosNativeInkBatch: ({ action, pointerId, points: [{ x, y }] }: { action: string; pointerId: number; points: [{ x: number; y: number }] }) => {
      if (action === "down") from.set(pointerId, `M${x},${y}`);
      if (action === "up") { committed.push(`n${pointerId}`); add(`n${pointerId}`, String(pointerId), `${from.get(pointerId)}L${x},${y}`); }
    } });
    const nativeHandler = (window as Window & { __octosNativeInkBatch?: unknown }).__octosNativeInkBatch;
    const onAnswered = vi.fn(), onActiveItem = vi.fn();
    const tracker = trackWorksheetInk({ ink: runtime as unknown as InkRuntime, view: { viewportToBoard: (point) => point }, viewport, worksheet, ledger, onAnswered, onActiveItem });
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
    return { nativeHandler, cut, restored, broken, tracker, ledger, runtime, add, erase, send, onAnswered, onActiveItem, committed, cancel };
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
  it("leaves a press outside every box to the board, and a palm during a stroke does not change the question", () => {
    const probe = setup();
    const reached = vi.fn();
    document.body.firstElementChild!.addEventListener("pointerdown", reached);
    const event = probe.send("pointerdown", 370, 500);
    expect(event.defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
    expect(probe.onActiveItem).not.toHaveBeenCalled();
    expect(probe.ledger.size).toBe(0);
    probe.send("pointerdown", 60, 450);
    const palm = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, composed: true, clientX: 700, clientY: 500, button: 0 });
    Object.defineProperties(palm, { pointerId: { value: 2 }, pointerType: { value: "touch" } });
    document.body.firstElementChild!.dispatchEvent(palm);
    expect(probe.onActiveItem).toHaveBeenCalledTimes(1);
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
  it("preserves the runtime's native callback identity during tracking and teardown", () => {
    const probe = setup(true);
    const host = window as Window & { __octosNativeInkBatch?: unknown };
    expect(probe.nativeHandler).toBeTypeOf("function");
    expect(host.__octosNativeInkBatch).toBe(probe.nativeHandler);
    probe.tracker.destroy();
    expect(host.__octosNativeInkBatch).toBe(probe.nativeHandler);
  });
  it("owns the APK's native strokes the same way, and leaves one outside every box to the runtime", () => {
    const probe = setup(true);
    const batch = (action: string, pointerId: number, x: number, y: number) =>
      (window as unknown as { __octosNativeInkBatch(value: unknown): void }).__octosNativeInkBatch({ action, pointerId, points: [{ x, y }] });
    batch("down", 1, 60, 450); batch("up", 1, 60, 460);
    batch("down", 2, 370, 500); batch("move", 2, 60, 450); batch("up", 2, 60, 460);
    expect(probe.onActiveItem.mock.calls).toEqual([["b"]]);
    // The real runtime takes the second back (it is outside the zones); this one keeps it, and it is nobody's.
    expect(probe.committed).toEqual(["n1", "n2"]);
    expect(probe.ledger.has("n2")).toBe(false);
    expect(probe.ledger.get("n1")).toMatchObject({ item_id: "b", region: "answer" });
    // One the APK cancels is dropped by the runtime, and leaves nothing for the next stroke.
    batch("down", 3, 60, 450); batch("cancel", 3, 60, 460);
    batch("down", 4, 700, 500); batch("up", 4, 700, 510);
    expect(probe.ledger.get("n4")).toEqual({ item_id: "b", region: "scratch" });
    expect(probe.ledger.has("n3")).toBe(false);
  });
  it("follows the question in hand after a pinch the runtime took back, of which nothing more is told", () => {
    const probe = setup(true, false, pagedFixture());
    const batch = (action: string, pointerId: number, x: number, y: number) =>
      (window as unknown as { __octosNativeInkBatch(value: unknown): void }).__octosNativeInkBatch({ action, pointerId, points: [{ x, y }] });
    batch("down", 1, 60, 180);
    expect(probe.onActiveItem).not.toHaveBeenCalled();
    batch("down", 2, 60, 180); batch("up", 2, 80, 190);
    batch("down", 3, 530, 180); batch("up", 3, 550, 190);
    expect(probe.onActiveItem.mock.calls).toEqual([["w1"], ["w2"]]);
    expect([...probe.ledger]).toEqual([["n2", { item_id: "w1", region: "answer" }], ["n3", { item_id: "w2", region: "answer" }]]);
  });
  it("gives a native stroke to the box it lies in, however late it comes and wherever the board is by then", () => {
    const probe = setup(true);
    const batch = (action: string, pointerId: number, x: number, y: number) =>
      (window as unknown as { __octosNativeInkBatch(value: unknown): void }).__octosNativeInkBatch({ action, pointerId, points: [{ x, y }] });
    // Added once the page's own event has come, after another stroke's end.
    batch("down", 1, 370, 500);
    probe.add("late", "1", "M700,500L710,505");
    expect(probe.ledger.get("late")).toEqual({ item_id: "b", region: "scratch" });
    batch("cancel", 1, 370, 500);
    probe.add("next", "2", "M 60 450 Q 62 452 64 455");
    expect(probe.ledger.get("next")).toEqual({ item_id: "b", region: "answer" });
    expect(probe.onActiveItem.mock.calls).toEqual([["b"], ["b"]]);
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
  const written = (item_id: string, label: string, section_id: string, y: number) => ({ item_id, label, section_id, kind: "calculation" as const, prompt: "7 × 8 = ?", answer_format: "number" as const,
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
    expect(worksheetLessonRequest(w1)).toBe("请讲解练习“热身 1”：7 × 8 = ?");
    expect(worksheetLessonRequest(q1)).toBe("请讲解练习第 1 题：7 × 8 = ?");
  });
  it("shows the first question of a part together with the part's name", () => {
    expect(itemView(divided, w1, false).y).toBe(divided.header.y);
    expect(itemView(divided, w2, false).y).toBe(700);
    expect(itemView(divided, q1, false).y).toBe(1240);
    expect(itemView(divided, q1, true)).toEqual(q1.item_bbox);
  });
});

describe("a worksheet with short questions side by side", () => {
  const cell = (index: number): WorksheetItem => {
    const x = index % 2 ? 508 : 32, y = 172 + Math.floor(index / 2) * 214;
    return { item_id: `w${index + 1}`, label: `热身 ${index + 1}`, section_id: "warm_up", compact: true, kind: "calculation", prompt: "7 × 8 = ?", answer_format: "number",
      item_bbox: { x, y, width: 460, height: 198 }, answer_bbox: { x: x + 16, y: y + 56, width: 190, height: 130 }, scratch_bbox: { x: x + 220, y: y + 56, width: 224, height: 130 } };
  };
  const main = 172 + 3 * 214;
  const pairs: Worksheet = { ...sheet, frame: { x: 0, y: 0, width: 1000, height: main + 700 }, header: { x: 32, y: 24, width: 936, height: 80 }, footer: { x: 32, y: main + 600, width: 936, height: 74 },
    sections: [{ section_id: "warm_up", title: "热身", bbox: { x: 32, y: 120, width: 936, height: 44 } }, { section_id: "main", title: "正卷", bbox: { x: 32, y: main, width: 936, height: 44 } }],
    items: [0, 1, 2, 3, 4].map(cell).concat({ item_id: "q1", label: "1", section_id: "main", kind: "calculation", prompt: "?", answer_format: "number",
      item_bbox: { x: 32, y: main + 52, width: 936, height: 510 }, answer_bbox: { x: 56, y: main + 144, width: 300, height: 200 }, scratch_bbox: { x: 388, y: main + 144, width: 556, height: 230 } }) };
  const at = (shown: Worksheet, id: string) => shown.items.find((item) => item.item_id === id)!;
  it("is as it was written until it is handed in, and then opens for its results without moving what is below", () => {
    expect(shownSheet(pairs, false)).toBe(pairs);
    expect(shownSheet(sheet, true)).toBe(sheet);
    const shown = shownSheet(pairs, true);
    expect([shown.footer, at(shown, "q1"), shown.sections![1]]).toEqual([pairs.footer, at(pairs, "q1"), pairs.sections![1]]);
    expect(shown.frame.y + shown.frame.height).toBe(pairs.frame.height);
    expect(shown.frame.y - pairs.frame.y).toBe(shown.header.y - pairs.header.y);
    // Rows stay in their order, each with room under its boxes, and none reaches into the next.
    for (const [above, below] of [["w1", "w3"], ["w2", "w4"], ["w3", "w5"]] as const) expect(at(shown, above).item_bbox.y + at(shown, above).item_bbox.height).toBeLessThan(at(shown, below).item_bbox.y);
    expect(at(shown, "w5").item_bbox.y + at(shown, "w5").item_bbox.height).toBeLessThan(shown.sections![1]!.bbox.y);
    expect(at(shown, "w1").item_bbox.y).toBe(at(shown, "w2").item_bbox.y);
    for (const item of shown.items) {
      const before = at(pairs, item.item_id), lift = itemLift(pairs, item.item_id, true);
      if (item.kind === "choice" || before.kind === "choice") continue;
      // The ink goes with its box.
      expect(before.answer_bbox.y - lift).toBe(item.answer_bbox.y);
      expect(before.scratch_bbox.y - lift).toBe(item.scratch_bbox.y);
      expect(itemLift(pairs, item.item_id, false)).toBe(0);
    }
  });
  it("passes over no long question that stands between short ones", () => {
    const down = (item: WorksheetItem, dy: number, item_id = item.item_id): WorksheetItem => {
      const moved = <T extends { y: number }>(box: T) => ({ ...box, y: box.y + dy });
      return item.kind === "choice" ? item : { ...item, item_id, item_bbox: moved(item.item_bbox), answer_bbox: moved(item.answer_bbox), scratch_bbox: moved(item.scratch_bbox) };
    };
    // Two, a long one, then three, the last of them alone in its row.
    const long = { ...at(pairs, "q1"), section_id: "warm_up" };
    const mixed: Worksheet = { ...pairs, sections: pairs.sections!.map((section) => section.section_id === "main" ? { ...section, bbox: { ...section.bbox, y: section.bbox.y + 600 } } : section), items: [at(pairs, "w1"), at(pairs, "w2"), down(long, 386 - long.item_bbox.y, "w3"), ...[0, 1, 2].map((index) => down(cell(index), 748, `w${index + 4}`)), down(at(pairs, "q1"), 600)] };
    let shown: WorksheetItem | undefined = mixed.items[0];
    const visited: string[] = [];
    while (shown && visited.length < 9) {
      const { y, height } = itemView(mixed, shown, false), inView = mixed.items.filter((item) => item.item_bbox.y >= y && item.item_bbox.y < y + height);
      visited.push(inView.map((item) => item.item_id).join());
      shown = leadsTo(mixed, shown, (item) => inView.includes(item));
    }
    expect(visited).toEqual(["w1,w2", "w3", "w4,w5,w6", "q1"]);
  });
  it("leads on from the end of every row to the first question not in sight, however much that is", () => {
    expect(pairs.items.filter((item) => hasNext(pairs, item)).map((item) => item.item_id)).toEqual(["w2", "w4", "w5"]);
    const next = (from: string, seen: string[]) => leadsTo(pairs, at(pairs, from), (item) => seen.includes(item.item_id))?.item_id;
    expect(next("w2", ["w1", "w2"])).toBe("w3");
    expect(next("w2", ["w1", "w2", "w3", "w4"])).toBe("w5");
    expect(next("w2", ["w1", "w2", "w3", "w4", "w5"])).toBe("q1");
    expect(next("w4", [])).toBe("w5");
  });
  it("is shown at one scale from view to view, between the bars, and at the learner's own while the question fits", () => {
    const screen = { width: 960, height: 540 }, free = { x: 24, y: 92, width: 912, height: 380 };
    const views = pairs.items.map((item) => stripView(pairs, item, screen, free, .8));
    expect(new Set(views.map((view) => view.scale)).size).toBe(1);
    const cameraFor = ({ rect, scale }: { rect: { x: number; y: number; width: number; height: number }; scale: number }) => ({ scale, panX: screen.width / 2 - (rect.x + rect.width / 2) * scale, panY: screen.height / 2 - (rect.y + rect.height / 2) * scale });
    for (const [index, view] of views.entries()) {
      const seen = seenThrough(cameraFor(view), free), asked = itemView(pairs, pairs.items[index]!, false);
      expect(seen.x).toBeLessThanOrEqual(asked.x + 1e-6);
      expect(seen.y).toBeLessThanOrEqual(asked.y + 1e-6);
      expect(seen.y + seen.height).toBeGreaterThanOrEqual(asked.y + asked.height - 1e-6);
    }
    const step = (camera: { scale: number; panX: number; panY: number }, theirs: boolean) => nextStripView(pairs, at(pairs, "w2"), camera, theirs, screen, free, .8);
    const start = cameraFor(views[0]!);
    expect(step(start, false)).toMatchObject({ item: { item_id: "w5" }, scale: start.scale });
    // Larger, by the learner: the next is the one whose box is cut off there, and it comes at the size they chose.
    const larger = { scale: 1, panX: 0, panY: 92 - 172 };
    const moved = step(larger, true);
    expect(moved.scale).toBe(1);
    expect(moved.item.item_id).toBe("w3");
    // The answer box in sight is not the question: with its scratch box, or its lower edge, cut off it is still ahead.
    const beside = { scale: 1, panX: 24 - 508, panY: 92 - 172 }, w3 = at(pairs, "w3"), w5 = at(pairs, "w5");
    if (w3.kind === "choice") throw new Error("w3 is written");
    expect(nextStripView(pairs, at(pairs, "w1"), beside, true, screen, free, .8).item.item_id).toBe("w3");
    const cut = { ...screen, width: 32 + w3.scratch_bbox.x + 60 }, narrow = { ...free, x: 0, width: w3.scratch_bbox.x + 60, y: 0, height: 520 };
    expect(w3.answer_bbox.x + w3.answer_bbox.width).toBeLessThan(narrow.width);
    expect(nextStripView(pairs, at(pairs, "w2"), { scale: 1, panX: 0, panY: -w3.item_bbox.y }, true, cut, narrow, .8).item.item_id).toBe("w3");
    // Whole at the very edge it is seen, whatever the rounding.
    const { y, height } = w5.item_bbox, exact = { x: 0, y: 0, width: 960, height };
    expect(nextStripView(pairs, at(pairs, "w4"), { scale: 1, panX: 0, panY: -y - .3 }, true, screen, exact, .8).item.item_id).toBe("q1");
    // So large that no question fits: back to the worksheet's own.
    expect(step({ scale: 2.2, panX: 0, panY: -300 }, true).scale).toBe(start.scale);
  });
  it("shows two rows at a time", () => {
    const view = itemView(pairs, at(pairs, "w1"), false);
    expect(view).toEqual(itemView(pairs, at(pairs, "w4"), false));
    // From the part's name, without the title above it.
    expect([view.x, view.width, view.y]).toEqual([32, 936, pairs.sections![0]!.bbox.y]);
    expect(view.y + view.height).toBe(at(pairs, "w4").item_bbox.y + 198);
    expect(itemView(pairs, at(pairs, "w1"), false, 100).y).toBe(view.y - 100);
    expect(itemView(pairs, at(pairs, "w5"), false)).toEqual({ x: 32, width: 936, y: 600, height: 198 });
    expect(itemView(pairs, at(pairs, "w5"), false, 100)).toEqual({ x: 32, width: 936, y: 500, height: 298 });
    const shown = shownSheet(pairs, true);
    expect(itemView(shown, at(shown, "w2"), true, 100)).toEqual({ x: 32, width: 936, y: at(shown, "w2").item_bbox.y - 100, height: at(shown, "w2").item_bbox.height + 100 });
  });
});

it("keeps an older worksheet's boxes free of the button, though it has less room for results", () => {
  const last = { ...sheet.items[1]!, item_bbox: { x: 32, y: 798, width: 936, height: 460 }, answer_bbox: { x: 56, y: 898, width: 300, height: 200 }, scratch_bbox: { x: 388, y: 898, width: 556, height: 336 } } as WorksheetItem;
  const older: Worksheet = { ...sheet, frame: { x: 0, y: 0, width: 1000, height: 1380 }, footer: { x: 32, y: 1282, width: 936, height: 74 }, items: [sheet.items[0]!, last] };
  expect(footerBox(older, false).y).toBeGreaterThanOrEqual(898 + 336);
  expect(footerBox(older, false).y).toBeLessThanOrEqual(1282);
  expect(resultCovers(last)).toBe(true);
});

describe("a worksheet of pages", () => {
  const paged = pagedFixture();
  it("is told from an older one, which keeps its layout", () => {
    expect([isPaged(paged), isPaged(sheet), isPaged(null)]).toEqual([true, false, false]);
    expect(shownSheet(paged, true)).toBe(paged);
  });
  it("knows what is on a page, which page a question is on, and which one is in sight", () => {
    expect([0, 1, 2].map((page) => itemsOnPage(paged, page).map((item) => item.item_id))).toEqual([["w1", "w2"], ["q1", "q2"], []]);
    expect(["w2", "q2", "gone", undefined].map((id) => pageOfItem(paged, id))).toEqual([0, 1, 0, 0]);
    const screen = { x: 0, y: 0, width: 960, height: 540 }, at = (panX: number, panY: number, scale = 1) => pageInView(paged, seenThrough({ panX, panY, scale }, screen));
    expect([at(0, 0), at(0, -250), at(0, -350), at(0, -1200)]).toEqual([0, 0, 1, 2]);
    expect(at(-1500, 0)).toBeNull();
    // From far away more than one page is whole in sight: the first of them.
    expect(at(0, -120, .2)).toBe(1);
  });
  it("knows a page is where it was going only when it is in the middle of the screen", () => {
    const screen = { width: 960, height: 540 }, last = paged.pages[2]!;
    expect(isCentred(last, { panX: 0, panY: -1200, scale: 1 }, screen)).toBe(true);
    expect(isCentred(last, { panX: 0, panY: -1190, scale: 1 }, screen)).toBe(false);
    expect(isCentred(last, { panX: 160, panY: -1600, scale: 4 / 3 }, { width: 1600, height: 720 })).toBe(true);
  });
  it("has room to work beside a choice, which an older one has not", () => {
    expect(worksheetRegionAt(paged, { x: 600, y: 700 })).toEqual({ item_id: "q1", region: "scratch" });
    expect(worksheetRegionAt(paged, { x: 400, y: 700 })).toBeNull();
    expect(unansweredItems(paged, {}, ["w1", "w2", "q2"])).toEqual(["q1"]);
  });
  it("is marked out of 100 over the whole paper once every question is settled", () => {
    const results = (...states: ("correct" | "incorrect" | "unanswered" | "unclear")[]) => states.map((status, index) => ({ item_id: paged.items[index]!.item_id, status, revision: 1 }));
    expect(worksheetPercent(paged, results("correct", "correct", "correct", "correct"))).toBe(100);
    expect(worksheetPercent(paged, results("correct", "correct", "incorrect", "unanswered"))).toBe(50);
    expect(worksheetPercent(paged, results("correct", "correct", "correct", "unclear"))).toBeNull();
    expect(worksheetPercent(paged, results("correct", "correct"))).toBeNull();
    const eighths: Worksheet = { ...paged, items: Array.from({ length: 8 }, (_, index) => ({ ...paged.items[0]!, item_id: `i${index}` })) };
    expect(worksheetPercent(eighths, eighths.items.map(({ item_id }, index) => ({ item_id, status: index < 7 ? "correct" : "incorrect", revision: 1 })))).toBe(88);
  });

  const board = { left: 0, top: 0, right: 960, bottom: 540 };
  it("takes ink in its boxes only, where they are on the screen, in whole pixels inside them", () => {
    const zones = worksheetInkZones(paged, { panX: 0, panY: 0, scale: 1 }, board);
    expect(zones).toEqual([[20, 128, 190, 235], [198, 128, 467, 235], [493, 128, 663, 235], [671, 128, 940, 235]].map(([left, top, right, bottom]) => ({ left, top, right, bottom })));
    // Moved and at another size, on a board that does not begin at the corner of the page.
    expect(worksheetInkZones(paged, { panX: 10.5, panY: -400, scale: .5 }, { left: 100, top: 50, right: 1060, bottom: 590 }))
      .toEqual([{ left: 410, top: 50, right: 580, bottom: 87 }, { left: 286, top: 99, right: 405, bottom: 189 }, { left: 410, top: 99, right: 580, bottom: 189 }]);
    expect(worksheetInkZones(paged, { panX: 2000, panY: 0, scale: 1 }, board)).toEqual([]);
  });
  it("leaves the board's own ink the place beside it once it is handed in, and all of it when none of it is in sight", () => {
    expect(inkZonesBeside(paged, { panX: 0, panY: 0, scale: 1 }, board)).toEqual([]);
    expect(inkZonesBeside(paged, { panX: -900, panY: 0, scale: 1 }, board)).toEqual([{ left: 60, top: 0, right: 960, bottom: 540 }]);
    expect(inkZonesBeside(paged, { panX: -960, panY: 0, scale: 1 }, board)).toBeNull();
    // Whatever is partly paper is the paper's, down to a strip thinner than a pixel.
    expect(inkZonesBeside(paged, { panX: -899.6, panY: 0, scale: 1 }, board)).toEqual([{ left: 61, top: 0, right: 960, bottom: 540 }]);
    expect(inkZonesBeside(paged, { panX: -959.6, panY: 0, scale: 1 }, board)).toEqual([{ left: 1, top: 0, right: 960, bottom: 540 }]);
    expect(inkZonesBeside(paged, { panX: 959.6, panY: 10.4, scale: 1 }, board)).toEqual([{ left: 0, top: 0, right: 960, bottom: 10 }, { left: 0, top: 10, right: 959, bottom: 540 }]);
  });
});

it("attaches one complete tree for unread answer bounds and preserves padding and crop order", () => {
  const sheet = pagedFixture();
  const ink = inkFixture(["1", "w2", "answer"], ["2", "w1", "scratch"], ["3", "w1", "answer"], ["4", "q2", "answer"]);
  ink.strokes[0]!.paths[0]!.stroke = "none";
  const roots = new Set<Node>();
  const read = vi.fn(function (this: SVGElement) {
    expect(this.isConnected).toBe(true);
    expect(this.parentElement!.childElementCount).toBe(2);
    roots.add(this.parentElement!);
    return { x: 0, y: 1, width: 10, height: 20 };
  });
  Object.defineProperty(SVGElement.prototype, "getBBox", { configurable: true, value: read });
  try {
    const crops = answerCrops(sheet, ink, ["w2", "w1"]);
    expect(crops.map((crop) => crop.strokes[0]!.stroke_id)).toEqual(["3", "1"]);
    expect(crops.map((crop) => crop.source)).toEqual([
      { x: -2, y: -1, width: 192, height: 236 }, { x: 0, y: 1, width: 663, height: 234 },
    ]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(roots.size).toBe(1);
    expect([...roots][0]!.isConnected).toBe(false);
  } finally { Reflect.deleteProperty(SVGElement.prototype, "getBBox"); }
});
