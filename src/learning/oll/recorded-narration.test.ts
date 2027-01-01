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
let clip: Recording;
class Recording extends EventTarget {
  duration = durationMs / 1000;
  readyState = 4;
  seekable = { length: 1, start: () => 0, end: () => this.duration };
  preservesPitch = false;
  onended: (() => void) | null = null;
  private position = 0;
  private anchor: number | null = null;
  private rate = 1;
  get currentTime() {
    return this.position + (this.anchor === null ? 0 : (performance.now() - this.anchor) * this.rate / 1000);
  }
  set currentTime(seconds: number) {
    this.position = seconds;
    if (this.anchor !== null) this.anchor = performance.now();
    this.dispatchEvent(new Event("seeked"));
  }
  get playbackRate() { return this.rate; }
  set playbackRate(rate: number) {
    this.position = this.currentTime;
    if (this.anchor !== null) this.anchor = performance.now();
    this.rate = rate;
  }
  play = vi.fn(async () => {
    await decode();
    this.anchor = performance.now();
  });
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  src = "";
  load() { this.position = 0; }
  pause() {
    this.position = this.currentTime;
    this.anchor = null;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  decode.mockResolvedValue(undefined);
  clip?.play.mockClear();
  vi.stubGlobal("Audio", vi.fn(() => {
    clip = new Recording();
    return clip;
  }));
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL() { return "blob:recorded"; }
    static revokeObjectURL() {}
  });
});
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.runtimePlatform;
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
      ...stage, enabled: true, recordedOnly: true, adjustableRecording: true, playbackRate: speed, recordingDurationMs: durationMs,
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

it.each([.75, .85, 1, 1.25, 1.5, 2])("keeps the actual OLL pointing cue and speech end aligned at %s×", async speed => {
  const { result, complete } = await play(speed);
  expect(result.current.narration.waitingForGesture).toBe(false);
  expect(clip.playbackRate).toBe(speed);
  expect(clip.preservesPitch).toBe(true);
  const end = durationMs / clip.playbackRate;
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

it("offers one gesture to release blocked recorded playback without restarting the beat", async () => {
  decode.mockRejectedValueOnce(new DOMException("gesture required", "NotAllowedError"));
  const { result, complete } = await play(.85);
  const original = clip;
  const beat = result.current.runtime!.currentBeatId;
  expect(result.current.narration).toMatchObject({ waitingForGesture: true, preparing: false, recordingUnavailable: false });
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(complete).not.toHaveBeenCalled();
  await act(async () => {
    document.dispatchEvent(new Event("click"));
    document.dispatchEvent(new Event("keydown"));
  });
  expect(result.current.narration.waitingForGesture).toBe(false);
  expect(result.current.runtime!.currentBeatId).toBe(beat);
  expect(clip).toBe(original);
  expect(clip.play).toHaveBeenCalledTimes(2);
  expect(clip.playbackRate).toBe(.85);
  act(() => clip.onended!());
  expect(complete).toHaveBeenCalledOnce();
});

it("keeps the beat blocked across Safari denials even with sticky page activation", async () => {
  vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
  const denied = new DOMException("gesture required", "NotAllowedError");
  decode.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied);
  const { result, complete } = await play(1);
  for (const gesture of ["click", "keydown"]) {
    expect(result.current.narration).toMatchObject({ waitingForGesture: true, recordingUnavailable: false });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(complete).not.toHaveBeenCalled();
    await act(async () => { document.dispatchEvent(new Event(gesture)); });
  }
  expect(result.current.narration.waitingForGesture).toBe(false);
  expect(clip.play).toHaveBeenCalledTimes(3);
  act(() => clip.onended!());
  expect(complete).toHaveBeenCalledOnce();
});

it.each(["pause", "seek", "unmount"])("discards a blocked recording on %s before a later gesture", async action => {
  decode.mockRejectedValueOnce(new DOMException("gesture required", "NotAllowedError"));
  const { result, unmount } = await play(.85);
  const blocked = clip;
  expect(result.current.narration.waitingForGesture).toBe(true);
  if (action === "unmount") unmount();
  else {
    const runtime = result.current.runtime!;
    act(() => action === "pause" ? runtime.pause() : runtime.viewStep(runtime.outline[0].steps[0].id));
    expect(result.current.narration.waitingForGesture).toBe(false);
  }
  await act(async () => { document.dispatchEvent(new Event("click")); });
  expect(blocked.play).toHaveBeenCalledOnce();
});

it.each(["web", "android"])("resumes the %s decoder at the media offset after changing speed mid-beat", async platform => {
  const playAudio = vi.fn();
  if (platform === "android") {
    document.documentElement.dataset.runtimePlatform = platform;
    vi.stubGlobal("OctosNativeTts", { playAudio });
  }
  const { result, rerender } = await play(.85);
  expect(clip.playbackRate).toBe(.85);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  const first = clip;
  rerender({ speed: 1 });
  expect(clip).toBe(first);
  expect(clip.playbackRate).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  rerender({ speed: 2 });
  expect(clip).toBe(first);
  expect(clip.playbackRate).toBe(2);
  await act(() => vi.advanceTimersByTimeAsync(1500));
  act(() => result.current.runtime!.pause());
  await act(() => vi.advanceTimersByTimeAsync(5000));
  await act(async () => result.current.runtime!.play());
  expect(clip).toBe(first);
  expect(clip.play).toHaveBeenCalledTimes(2);
  expect(clip.currentTime).toBeCloseTo(4.85);
  expect(clip.playbackRate).toBe(2);
  expect(clip.preservesPitch).toBe(true);
  expect(playAudio).not.toHaveBeenCalled();
});

it("keeps a 45-character caption through decode failure and resumes at the changed rate", async () => {
  decode.mockRejectedValue(new Error("decode"));
  const { result, rerender, complete } = await play(1);
  expect(result.current.narration.recordingUnavailable).toBe(true);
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

it.each([0.85, 1])("reports a failed WebView clip and times its caption at %s× without restarting native audio", async speed => {
  const playAudio = vi.fn();
  vi.stubGlobal("OctosNativeTts", { playAudio });
  decode.mockRejectedValue(new Error("decode"));
  const { result, complete } = await play(speed);
  expect(result.current.narration.recordingUnavailable).toBe(true);
  expect(result.current.narration.waitingForGesture).toBe(false);
  const end = Math.floor(durationMs / speed);
  await act(() => vi.advanceTimersByTimeAsync(end - 1));
  expect(result.current.runtime!.activeSpeech).toBe(caption);
  expect(complete).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(2));
  expect(complete).toHaveBeenCalledOnce();
  expect(playAudio).not.toHaveBeenCalled();
});
