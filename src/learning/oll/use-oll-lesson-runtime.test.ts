import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BrowserLessonSession } from "octos-lesson-language/web-runtime";
import { DeviceHistoryQueue } from "../history/device-queue";
import { LearningHistoryRecorder } from "../history/recorder";
import { LearningHistoryCoordinator, useLearningHistoryRecorder } from "../history/use-learning-history";
import { flushLearningDocumentWrites, learningDocument } from "../learning-document-store";
import source from "./fixtures/geometry-auxiliary-line-v2.canonical.jsonl?raw";
import { useOllLessonRuntime } from "./use-oll-lesson-runtime";

vi.mock("@/api/client", () => ({ getToken: () => "session" }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(["unmount", "exit"])("commits the last pause checkpoint on %s with no outstanding writes", async mode => {
  const queue = new DeviceHistoryQueue();
  const recorder = new LearningHistoryRecorder(mode, Promise.resolve({ owner: "alice", token: "session" }), queue);
  vi.spyOn(LearningHistoryCoordinator.prototype, "recorder").mockReturnValue(recorder);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const { result, unmount } = renderHook(() => {
    const history = useLearningHistoryRecorder(mode);
    return useOllLessonRuntime({
      source, storageKey: mode,
      history: { recorder: history.recorder!, forStep: () => undefined, forTask: () => undefined },
    });
  });
  await waitFor(() => expect(result.current).not.toBeNull());
  act(() => result.current!.nextBeat());
  await act(async () => recorder.flush());
  expect(result.current!.cursor).toBeGreaterThan(0);
  expect(recorder.getSnapshot().pendingWrites).toBe(0);

  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const commit = queue.commit.bind(queue);
  const commits = vi.spyOn(queue, "commit").mockImplementationOnce(async (...args) => {
    await blocked;
    await commit(...args);
  });
  const pause = vi.spyOn(BrowserLessonSession.prototype, "pause");
  if (mode === "unmount") unmount();
  else act(() => result.current!.pause());
  expect(pause).toHaveBeenCalledOnce();
  expect(recorder.getSnapshot().pendingWrites).toBe(1);
  const left = vi.fn();
  const exit = flushLearningDocumentWrites().then(left);
  await waitFor(() => expect(commits).toHaveBeenCalledOnce());
  expect(left).not.toHaveBeenCalled();
  await act(async () => { release(); await exit; });
  if (mode === "exit") unmount();
  expect(pause).toHaveBeenCalledOnce();
  expect(recorder.getSnapshot().pendingWrites).toBe(0);
  expect(left).toHaveBeenCalledOnce();
  expect(await learningDocument.load(mode)).toEqual(commits.mock.calls[0][2]![0].value);
});
