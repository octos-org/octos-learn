import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InkDocumentRecord, InkRuntime } from "octos-lesson-language/ink-runtime";
import { unansweredItems, worksheetRegionAt } from "./worksheet-contract";
import { answerCrops, planComposite } from "./worksheet-composite";
import { hasWorksheetDraft, loadWorksheetDraft, removeWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import { requestedWorksheetPack } from "./worksheet-entry";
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
    expect(requestedWorksheetPack("?worksheet=prototype")).toBe("prototype-three");
    expect(requestedWorksheetPack("?worksheet=toString")).toBeUndefined();
    expect(requestedWorksheetPack("")).toBeUndefined();
    vi.stubEnv("DEV", false);
    expect(requestedWorksheetPack("?worksheet=prototype")).toBeUndefined();
    vi.stubEnv("VITE_ENABLE_WORKSHEET_PROTOTYPE", "true");
    expect(requestedWorksheetPack("?worksheet=prototype")).toBe("prototype-three");
  });
});

describe("worksheet draft", () => {
  beforeEach(() => localStorage.clear());
  it("comes back for its own board only and refuses anything damaged", () => {
    const draft = { version: 1 as const, worksheet: sheet, choices: { a: "y" }, active_item_id: "b" };
    saveWorksheetDraft(draft);
    expect(loadWorksheetDraft("learn-sheet")).toEqual(draft);
    expect(loadWorksheetDraft("learn-other")).toBeNull();
    localStorage.setItem("octos-learning-worksheet:v1:learn-other", localStorage.getItem("octos-learning-worksheet:v1:learn-sheet")!);
    expect(loadWorksheetDraft("learn-other")).toBeNull();
    localStorage.setItem("octos-learning-worksheet:v1:learn-sheet", "{");
    expect(loadWorksheetDraft("learn-sheet")).toBeNull();
    removeWorksheetDraft("learn-sheet");
    expect(hasWorksheetDraft("learn-sheet")).toBe(false);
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
    const wrong = worksheetLessonContext(written!, { item_id: "b", status: "incorrect", recognized_text: "43" }, {});
    expect(wrong).toContain("学生的答案：43");
    expect(wrong).toContain("不正确");
    expect(wrong).not.toContain("42");
    expect(worksheetLessonContext(choice!, { item_id: "a", status: "correct" }, { a: "x" })).toContain("学生的答案：7");
    expect(worksheetLessonContext(written!, { item_id: "b", status: "unanswered" }, {})).toContain("学生没有作答。");
  });
});

describe("worksheet ink", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); delete (window as { OctosNativeInk?: unknown }).OctosNativeInk; delete (window as { __octosNativeInkBatch?: unknown }).__octosNativeInkBatch; document.body.innerHTML = ""; });

  /** An ink runtime reduced to what the tracker reads: strokes appear while the pointer's end is handled. */
  function setup(native = false) {
    const viewport = document.createElement("div");
    document.body.append(viewport);
    document.elementFromPoint = () => viewport;
    const ledger: WorksheetInkLedger = new Map();
    const strokes = new Map<string, SVGGElement>();
    let changed = new Set<string>(), removed: string[] = [], first = true;
    const listeners = new Set<(state: unknown) => void>();
    const state = { mode: "draw", content_revision: 1 };
    const changes = () => { state.content_revision += 1; listeners.forEach((listener) => listener({ ...state })); };
    const add = (id: string, drawnAt: string) => {
      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.innerHTML = `<path d="M1,2L3,4" fill="none" stroke="#000" stroke-width="3" data-octos-ink-drawn-at="${drawnAt}"></path>`;
      strokes.set(id, group); changed.add(id); changes();
    };
    const runtime = {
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
    viewport.addEventListener("pointerup", () => add(`s${++count}`, `t${count}`));
    const send = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" } });
      viewport.dispatchEvent(event);
      return event;
    };
    const erase = (id: string) => { strokes.delete(id); removed.push(id); changes(); };
    return { tracker, ledger, runtime, add, erase, send, onRefused, onAnswered, onActiveItem, committed, cancel };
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
      { stroke_id: "s1", item_id: "b", region: "answer", paths: [{ d: "M1,2L3,4", fill: "none", stroke: "#000", stroke_width: 3 }] },
      { stroke_id: "s2", item_id: "b", region: "scratch", paths: [{ d: "M1,2L3,4", fill: "none", stroke: "#000", stroke_width: 3 }] },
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
    probe.erase("s1");
    probe.add("piece", "t1");
    probe.add("unknown", "elsewhere");
    expect(probe.ledger.get("piece")).toMatchObject({ item_id: "b", region: "answer" });
    expect((await probe.tracker.freeze()).strokes.map((stroke) => stroke.stroke_id)).toEqual(["piece"]);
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
