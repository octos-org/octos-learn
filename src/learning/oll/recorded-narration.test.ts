import { act, cleanup, renderHook } from "@testing-library/react";
import { normalizeAuthoringLesson, type AuthoringLesson } from "octos-lesson-language";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useOllLessonRuntime } from "./use-oll-lesson-runtime";
import { useOllNarrationTts } from "./use-oll-narration-tts";
import { useOllStageNarration } from "./use-oll-stage-narration";

const caption = "读".repeat(45);
const source = normalizeAuthoringLesson({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "zh-CN", title: "Clock", goals: ["Look"] },
  steps: [{ key: "s", purpose: "Look", beats: [
    { key: "b", say: caption, actions: [
      { do: "write", as: "note", kind: "text", role: "problem", place: { relation: "new_region" },
        content: { text: "A".repeat(43) } },
      { do: "emphasize", target: "note", emphasis: "focus" },
      { do: "point", target: "note" },
    ] },
  ] }],
  close: { summary: "Done.", focus: ["note"] },
} as AuthoringLesson, { lessonId: "timing", boardId: "b", baseRevision: 0, regionIntent: "new_topic" })
  .map(event => JSON.stringify(event)).join("\n");

const durationMs = 9050;
const decode = vi.fn();
const audio = Object.assign(new Blob(["audio"]), { arrayBuffer: async () => new ArrayBuffer(1) });
const resolveAudio = () => audio;
const createBufferSource = () => ({
  playbackRate: { value: 1 }, onended: null as (() => void) | null,
  start: vi.fn(), stop: vi.fn(), connect: vi.fn(),
});
let clip: ReturnType<typeof createBufferSource>;

beforeEach(() => {
  vi.useFakeTimers();
  decode.mockResolvedValue({ duration: durationMs / 1000 });
  vi.stubGlobal("AudioContext", class {
    state = "running";
    get currentTime() { return performance.now() / 1000; }
    decodeAudioData = decode;
    createBufferSource() { return clip = createBufferSource(); }
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function play(speed: number) {
  const complete = vi.fn();
  const view = renderHook(({ speed }) => {
    const runtime = useOllLessonRuntime({
      source, storageKey: "recorded", transient: true, courseSpeed: speed, narrationTiming: "external",
    });
    const stage = useOllStageNarration(runtime);
    const narration = useOllNarrationTts({
      ...stage, enabled: true, recordedOnly: true, playbackRate: speed, recordingDurationMs: durationMs,
      onPlaybackComplete(id, key) {
        complete();
        stage.onPlaybackComplete(id, key);
      },
      text: runtime?.activeSpeech ?? "", narrationId: runtime?.currentBeatId, resolveAudio,
      playing: Boolean(runtime?.playing && runtime.activeSpeech && !runtime.speechDone),
    });
    return { runtime, narration };
  }, { initialProps: { speed } });
  await act(async () => {});
  act(() => view.result.current.runtime!.play());
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(view.result.current.runtime!.activeSpeech).toBe(caption);
  return { ...view, complete };
}

it.each([.75, 1, 1.25, 1.5, 2])("keeps the actual OLL pointing cue and speech end aligned at %s×", async speed => {
  const { result, complete } = await play(speed);
  expect(clip.playbackRate.value).toBe(speed);
  const end = durationMs / clip.playbackRate.value;
  // The two board actions occupy about 85% of the speech phase before teacher.point.
  const cue = Math.round(end * .85);
  await act(() => vi.advanceTimersByTimeAsync(cue - 30));
  expect(result.current.runtime!.currentOperation?.action?.op).toBe("board.emphasize");
  await act(() => vi.advanceTimersByTimeAsync(60));
  expect(result.current.runtime!.currentOperation?.action?.op).toBe("teacher.point");
  await act(() => vi.advanceTimersByTimeAsync(end - cue - 30));
  expect(complete).not.toHaveBeenCalled();
  act(() => clip.onended!());
  expect(complete).toHaveBeenCalledOnce();
  // Allow the runtime's phase.end slot (50 ms at 1×) and one frame.
  await act(() => vi.advanceTimersByTimeAsync(50 / speed + 20));
  expect(result.current.runtime!.speechDone).toBe(true);
  expect(result.current.runtime!.activeSpeech).toBe("");
});

it("resumes the decoder at the media offset after changing speed mid-beat", async () => {
  const { result, rerender } = await play(1);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  const first = clip;
  rerender({ speed: 2 });
  expect(clip).toBe(first);
  expect(clip.playbackRate.value).toBe(2);
  await act(() => vi.advanceTimersByTimeAsync(1500));
  act(() => result.current.runtime!.pause());
  await act(() => vi.advanceTimersByTimeAsync(5000));
  await act(async () => result.current.runtime!.play());
  expect(clip).not.toBe(first);
  expect(clip.start).toHaveBeenCalledWith(0, 4);
  expect(clip.playbackRate.value).toBe(2);
});

it("keeps a 45-character caption through decode failure and resumes at the changed rate", async () => {
  decode.mockRejectedValue(new Error("decode"));
  const { result, rerender, complete } = await play(1);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  rerender({ speed: 2 });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  act(() => result.current.runtime!.pause());
  await act(() => vi.advanceTimersByTimeAsync(10000));
  expect(result.current.runtime!.activeSpeech).toBe(caption);
  act(() => result.current.runtime!.play());
  await act(() => vi.advanceTimersByTimeAsync(2524));
  expect(result.current.narration.error).toBeNull();
  expect(result.current.runtime!.activeSpeech).toBe(caption);
  expect(result.current.runtime!.speechDone).toBe(false);
  expect(complete).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(complete).toHaveBeenCalledOnce();
  await act(() => vi.advanceTimersByTimeAsync(70));
  expect(result.current.runtime!.speechDone).toBe(true);
});
