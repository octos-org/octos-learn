import { afterEach, describe, expect, it, vi } from "vitest";
import { IDBObjectStore } from "fake-indexeddb";
import type { InkDocumentRecord } from "octos-lesson-language/ink-runtime";
import { learningDocument } from "./learning-document-store";
import { createInkReplay, isCurrentInkMergeCompletion } from "./ink-replay";

describe("ink replay", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  async function reopen(sessionId: string) {
    vi.resetModules();
    const documents = await import("./learning-document-store");
    await documents.initializeLearningDocuments();
    const { createInkReplay } = await import("./ink-replay");
    return { documents, replay: createInkReplay(sessionId) };
  }

  it("flushes both rapid replay starts even before the first new stroke", async () => {
    const session = "rapid-flush";
    const { replay, documents } = await reopen(session);
    replay.begin();
    replay.begin();
    await documents.flushLearningDocumentWrites();
    expect(documents.storedInkReplay(session)).toMatchObject({ run: 2, pending: [0, 1] });
    replay.begin();
    await documents.flushLearningDocumentWrites();
    expect(documents.storedInkReplay(session)).toMatchObject({ run: 3, pending: [0, 1, 2] });
  });

  it("recovers the exact chain and partial receipts when localStorage is full throughout replay", async () => {
    const session = "quota-replay";
    const base = "octos-learning-ink:v1:" + session;
    const first = base + ":replay:1";
    const target = base + ":replay:2";
    const quota = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const { replay, documents } = await reopen(session);
    await documents.learningDocument.save(base, { svg: "original" });
    replay.begin();
    await documents.learningDocument.save(first, { svg: "intermediate" });
    const second = replay.begin();
    await replay.store.save(target, { svg: "new" } as InkDocumentRecord);
    expect(quota).toHaveBeenCalled();
    const interrupted = await reopen(session);
    expect(interrupted.replay.snapshot()).toEqual(second);
    const merge = async (editor: typeof replay, source: string) => {
      const old = await editor.store.load("octos-learning-ink:v1:" + source);
      const current = await editor.store.load(target);
      await editor.store.save(target, { svg: current!.svg + "+" + old!.svg } as InkDocumentRecord);
    };
    await expect(interrupted.replay.mergeSources(second.target, async source => {
      if (source === session) throw new Error("interrupted");
      await merge(interrupted.replay, source);
    })).rejects.toThrow("interrupted");
    expect(await documents.learningDocument.load(first)).toBeDefined();
    const retry = await reopen(session);
    const resume = vi.fn((source: string) => merge(retry.replay, source));
    await retry.replay.mergeSources(second.target, resume);
    expect(resume.mock.calls).toEqual([[session]]);
    const finished = await reopen(session);
    expect(finished.replay.snapshot()).toEqual({ target: second.target, source: null });
    expect(await finished.replay.store.load(target)).toEqual({ svg: "new+intermediate+original" });
    expect(localStorage.length).toBe(0);
  });

  it("rolls back the SVG and cleanup on receipt failure and retries without importing twice", async () => {
    const session = "receipt-retry";
    const { replay, documents } = await reopen(session);
    const base = "octos-learning-ink:v1:" + session;
    const target = base + ":replay:1";
    await documents.learningDocument.save(base, { svg: "original" });
    const first = replay.begin();
    await replay.store.save(target, { svg: "new" } as InkDocumentRecord);
    const put = IDBObjectStore.prototype.put;
    const failure = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
      if (String(key).startsWith("octos-learning-ink-replay:")) throw new DOMException("full", "QuotaExceededError");
      return put.call(this, value, key);
    });
    const merge = vi.fn(async () => {
      await replay.store.load(base);
      await replay.store.save(target, { svg: "merged" } as InkDocumentRecord);
    });
    const complete = vi.fn();
    const restoring = replay.mergeSources(first.target, merge).then(complete);
    await vi.waitFor(() => expect(documents.learningStorageStatus.getSnapshot()).toContain("保存失败"));
    expect(complete).not.toHaveBeenCalled();
    expect(replay.snapshot()).toEqual(first);
    expect((await reopen(session)).replay.snapshot()).toEqual(first);
    expect(await documents.learningDocument.load(target)).toEqual({ svg: "new" });
    expect(await documents.learningDocument.load(base)).toBeDefined();
    failure.mockRestore();
    await documents.retryLearningDocumentWrites();
    await restoring;
    expect(complete).toHaveBeenCalledOnce();
    expect(merge).toHaveBeenCalledOnce();
    expect((await reopen(session)).replay.snapshot().source).toBeNull();
    expect(await documents.learningDocument.load(target)).toEqual({ svg: "merged" });
  });

  it("collects obsolete runs only at cumulative commit, preserving other boards, worksheets and newer runs", async () => {
    const session = "collect";
    const { replay, documents } = await reopen(session);
    const base = "octos-learning-ink:v1:" + session;
    const first = base + ":replay:1";
    const target = base + ":replay:2";
    const kept = [base + ":worksheet:owner:sheet", base + "-other:replay:1", base + ":replay:3"];
    for (const key of [base, first, target, ...kept]) await documents.learningDocument.save(key, { svg: key });
    replay.begin();
    const second = replay.begin();
    await replay.mergeSources(second.target, async source => {
      expect(await documents.learningDocument.load(first)).toBeDefined();
      expect(await documents.learningDocument.load(base)).toBeDefined();
      await replay.store.load("octos-learning-ink:v1:" + source);
      await replay.store.save(target, { svg: "merged:" + source } as InkDocumentRecord);
    });
    for (const key of [first, base]) {
      expect(documents.hasStoredInk(key)).toBe(false);
      expect(await documents.learningDocument.load(key)).toBeUndefined();
    }
    for (const key of [target, ...kept]) expect(await documents.learningDocument.load(key)).toBeDefined();
  });

  it("resumes only unmerged generations after a partial save and reload", async () => {
    const replay = createInkReplay("partial");
    await learningDocument.save("octos-learning-ink:v1:partial", { strokes: 1 });
    const first = replay.begin();
    const second = replay.begin();
    await learningDocument.save("octos-learning-ink:v1:" + first.target, { strokes: 2 });
    const merge = vi.fn(async (source: string) => {
      if (source === "partial") throw new Error("read failed");
    });
    await expect(replay.mergeSources(second.target, merge)).rejects.toThrow("read failed");
    expect(merge.mock.calls).toEqual([[first.target], ["partial"]]);
    expect(localStorage.getItem("octos-learning-ink-cumulative-run:v2:partial")).toBeNull();

    const reopened = createInkReplay("partial");
    const retry = vi.fn(async () => {});
    await reopened.mergeSources(second.target, retry);
    expect(retry.mock.calls).toEqual([["partial"]]);
    expect(createInkReplay("partial").snapshot().source).toBeNull();
  });

  it("carries a merge that committed during close into the next run exactly once", async () => {
    const replay = createInkReplay("closing");
    const first = replay.begin();
    const draining = replay.mergeSources(first.target, async () => {
      await learningDocument.save("octos-learning-ink:v1:" + first.target, { strokes: 3 });
    });
    const next = replay.begin();
    await draining;
    expect(localStorage.getItem("octos-learning-ink-cumulative-run:v2:closing")).toBeNull();
    const merge = vi.fn(async () => {});
    await replay.mergeSources(next.target, merge);
    expect(merge.mock.calls).toEqual([[first.target]]);
    expect(replay.snapshot().source).toBeNull();
  });

  it("does not let an older merge complete a newer replay", () => {
    expect(isCurrentInkMergeCompletion(
      "lesson",
      "lesson:replay:1",
      "lesson:replay:1",
      "lesson:replay:2",
    )).toBe(false);
    expect(isCurrentInkMergeCompletion(
      "lesson:replay:1",
      "lesson:replay:2",
      "lesson:replay:1",
      "lesson:replay:2",
    )).toBe(true);
  });
});
