/**
 * audio-playback unit tests.
 *
 * The load-bearing contract: `playAudioBlob(blob, onEnded)`'s `onEnded`
 * callback fires EXACTLY ONCE for every started clip — on natural end,
 * on interrupt via `stopAudio()`, and on supersede by a newer clip.
 * `use-voice-conversation.ts`'s `playOne` resolves its await inside that
 * callback; if an interrupt orphans it, the reply drain loop's
 * `playingRef` stays latched true and every later reply is silenced
 * until the user leaves /voice.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEDIA_SEEK_TIMEOUT_MS, playAudioBlob, stopAudio, unlockAudio, type AudioPlaybackClock } from "./audio-playback";

class FakeSource {
  playbackRate = { value: 1 };
  buffer: unknown = null;
  onended: ((ev: Event) => void) | null = null;
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

const sources: FakeSource[] = [];
const contexts: FakeAudioContext[] = [];
const mediaElements: FakeMediaElement[] = [];
const OriginalAudio = globalThis.Audio;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

class FakeMediaElement {
  currentTime = 0;
  duration = NaN;
  readyState = 0;
  seekable: { length: number; start(index: number): number; end(index: number): number } = { length: 0, start: () => 0, end: () => 0 };
  preload = "";
  src = "";
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  play = vi.fn(async () => {});
  pause = vi.fn();
  listeners = new Map<string, Set<() => void>>();
  addEventListener(name: string, listener: () => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(listener);
  }
  removeEventListener(name: string, listener: () => void) { this.listeners.get(name)?.delete(listener); }
  fire(name: string) { for (const listener of [...(this.listeners.get(name) ?? [])]) listener(); }
  constructor() {
    mediaElements.push(this);
  }
}

class FakeAudioContext {
  state = "running";
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => {});
  setSinkId = vi.fn(async () => {});
  decodeAudioData = vi.fn(async () => ({ duration: 4 }) as AudioBuffer);
  constructor() {
    contexts.push(this);
  }
  createBufferSource() {
    const s = new FakeSource();
    sources.push(s);
    return s;
  }
}

// NB: audio-playback caches its module-level AudioContext on first use, so
// the stub must be in place before the first `playAudioBlob` call and the
// same fake instance is shared by every test in this file (it is stateless;
// per-clip state lives on the FakeSource entries in `sources`).
vi.stubGlobal("AudioContext", FakeAudioContext);

function makeBlob(): Blob {
  const blob = new Blob(["x"]);
  if (typeof blob.arrayBuffer !== "function") {
    // Older jsdom Blobs lack arrayBuffer(); provide the minimal surface.
    (blob as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer =
      async () => new ArrayBuffer(1);
  }
  return blob;
}

beforeEach(() => {
  // Drain any clip a previous test left playing, THEN forget its source.
  stopAudio();
  sources.length = 0;
  mediaElements.length = 0;
  contexts[0]?.setSinkId.mockClear();
  contexts[0]?.decodeAudioData.mockClear();
  delete document.documentElement.dataset.runtimePlatform;
});

afterEach(() => {
  delete document.documentElement.dataset.runtimePlatform;
  vi.stubGlobal("Audio", OriginalAudio);
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: originalCreateObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: originalRevokeObjectURL,
  });
});

describe("playAudioBlob / stopAudio", () => {
  it("exposes source-owned AudioContext time and invalidates a superseded clock", async () => {
    unlockAudio(); contexts[0].currentTime = 42;
    let clock: AudioPlaybackClock | undefined;
    const ended = vi.fn();
    await playAudioBlob(makeBlob(), ended, undefined, (value) => { clock = value; });
    contexts[0].currentTime = 43.25;
    expect(clock?.read()).toEqual({ positionMs: 1250, durationMs: 4000 });
    expect(clock?.read()).toEqual({ positionMs: 1250, durationMs: 4000 });
    await playAudioBlob(makeBlob(), vi.fn());
    expect(clock?.read()).toBeNull(); expect(ended).toHaveBeenCalledOnce();
  });

  it("does not let a failing view observer break audio, and invalidates aborted clocks", async () => {
    const ended = vi.fn();
    await expect(playAudioBlob(makeBlob(), ended, undefined, () => { throw new Error("view failed"); })).resolves.toBe(true);
    stopAudio(); expect(ended).toHaveBeenCalledOnce();
    let clock: AudioPlaybackClock | undefined;
    const controller = new AbortController();
    await playAudioBlob(makeBlob(), vi.fn(), controller.signal, (value) => { clock = value; });
    controller.abort(); expect(clock?.read()).toBeNull();
  });
  it("rebinds the long-lived AudioContext to the current default output", async () => {
    unlockAudio();
    expect(contexts[0].setSinkId).toHaveBeenCalledWith("");

    contexts[0].setSinkId.mockClear();
    await playAudioBlob(makeBlob(), vi.fn());
    expect(contexts[0].setSinkId).toHaveBeenCalledWith("");
  });

  it("fires onEnded when the clip ends naturally, and a later stopAudio does not re-fire it", async () => {
    const onEnded = vi.fn();
    await expect(playAudioBlob(makeBlob(), onEnded)).resolves.toBe(true);
    expect(sources).toHaveLength(1);
    expect(onEnded).not.toHaveBeenCalled();

    // Browser fires `ended` when playback finishes.
    sources[0].onended?.(new Event("ended"));
    expect(onEnded).toHaveBeenCalledTimes(1);

    stopAudio();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("stopAudio (interrupt) fires the in-flight clip's onEnded so awaiting callers resolve", async () => {
    // THE bug: an interrupt mid-playback nulled `onended` before stop(), so
    // `playOne`'s promise never resolved and the voice drain loop wedged —
    // no subsequent reply audio ever played.
    const onEnded = vi.fn();
    await playAudioBlob(makeBlob(), onEnded);

    stopAudio();
    expect(sources[0].stop).toHaveBeenCalledTimes(1);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("does not double-fire onEnded when the browser's late `ended` event lands after an interrupt", async () => {
    const onEnded = vi.fn();
    await playAudioBlob(makeBlob(), onEnded);

    stopAudio();
    expect(onEnded).toHaveBeenCalledTimes(1);

    // Per spec, stop() makes the source fire `ended` asynchronously — the
    // handler must have been detached so the interrupt's own invocation
    // stays the only one.
    sources[0].onended?.(new Event("ended"));
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("starting a new clip supersedes the previous one and fires its onEnded exactly once", async () => {
    const first = vi.fn();
    const second = vi.fn();
    await playAudioBlob(makeBlob(), first);
    await playAudioBlob(makeBlob(), second);

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    // The second clip still completes normally.
    sources[1].onended?.(new Event("ended"));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("keeps the stage clock continuous across changes of recorded lesson speed", async () => {
    let clock!: AudioPlaybackClock;
    const ctx = contexts[0];
    const start = ctx.currentTime;
    await playAudioBlob(makeBlob(), vi.fn(), undefined, value => { clock = value; });
    ctx.currentTime = start + 1;
    clock.setRate?.(1.5);
    expect(sources[0].playbackRate.value).toBe(1.5);
    expect(clock.read()?.positionMs).toBeCloseTo(1000);
    ctx.currentTime += 1;
    expect(clock.read()?.positionMs).toBeCloseTo(2500);
    clock.setRate?.(.75);
    ctx.currentTime += 1;
    expect(clock.read()?.positionMs).toBeCloseTo(3250);
  });

  it("stopAudio is a no-op when nothing is playing", () => {
    expect(() => stopAudio()).not.toThrow();
  });

  it("does not start decoded audio after its request is cancelled", async () => {
    let finishDecode!: (buffer: AudioBuffer) => void;
    contexts[0].decodeAudioData.mockImplementationOnce(
      () => new Promise<AudioBuffer>((resolve) => {
        finishDecode = resolve;
      }),
    );
    const controller = new AbortController();
    const playback = playAudioBlob(makeBlob(), vi.fn(), controller.signal);
    await vi.waitFor(() => expect(finishDecode).toBeTypeOf("function"));

    controller.abort();
    finishDecode({} as AudioBuffer);

    await expect(playback).resolves.toBe(false);
    expect(sources).toHaveLength(0);
  });

  it("uses Android's media pipeline without Web Audio decoding in the APK", async () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const createObjectURL = vi.fn(() => "blob:lesson-audio");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("Audio", FakeMediaElement);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });

    const onEnded = vi.fn();
    await expect(playAudioBlob(makeBlob(), onEnded)).resolves.toBe(true);
    expect(mediaElements).toHaveLength(1);
    expect(mediaElements[0].play).toHaveBeenCalledOnce();
    expect(contexts[0].decodeAudioData).not.toHaveBeenCalled();

    mediaElements[0].onended?.();
    expect(onEnded).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:lesson-audio");
  });
  it("reads HTML media seek/rate positions directly and invalidates its ended clock", async () => {
    document.documentElement.dataset.runtimePlatform = "android";
    vi.stubGlobal("Audio", FakeMediaElement);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:clock-test" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    let clock: AudioPlaybackClock | undefined;
    await playAudioBlob(makeBlob(), vi.fn(), undefined, (value) => { clock = value; });
    expect(clock?.read()).toBeNull();
    mediaElements[0].duration = 4; mediaElements[0].currentTime = 2.5;
    expect(clock?.read()).toEqual({ positionMs: 2500, durationMs: 4000 });
    mediaElements[0].currentTime = .5;
    expect(clock?.read()?.positionMs).toBe(500);
    mediaElements[0].onended?.(); expect(clock?.read()).toBeNull();
  });

  describe("starting part way (North Star M2)", () => {
    it("Web Audio starts at the offset, its clock counts from there, and it says where it started", async () => {
      unlockAudio(); contexts[0].currentTime = 10;
      let clock: AudioPlaybackClock | undefined;
      const started = vi.fn();
      await expect(playAudioBlob(makeBlob(), vi.fn(), undefined, (value) => { clock = value; }, { offsetMs: 1500, onStarted: started })).resolves.toBe(true);
      expect(sources[0].start).toHaveBeenCalledWith(0, 1.5);
      expect(started).toHaveBeenCalledWith(1500);
      contexts[0].currentTime = 11;
      expect(clock?.read()).toEqual({ positionMs: 2500, durationMs: 4000 });
    });

    it("Web Audio asked to start at or past its end plays nothing, says where it was asked, and ends after it started", async () => {
      vi.useFakeTimers();
      try {
        const ended = vi.fn();
        const started = vi.fn();
        await expect(playAudioBlob(makeBlob(), ended, undefined, undefined, { offsetMs: 4000, onStarted: started })).resolves.toBe(true);
        expect(sources).toHaveLength(0);
        expect(started).toHaveBeenCalledWith(4000);
        expect(ended).not.toHaveBeenCalled();
        vi.runAllTimers();
        expect(ended).toHaveBeenCalledOnce();
      } finally { vi.useRealTimers(); }
    });

    afterEach(() => stopAudio()); // before the outer afterEach restores URL

    function androidMedia() {
      document.documentElement.dataset.runtimePlatform = "android";
      vi.stubGlobal("Audio", FakeMediaElement);
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:seek-test" });
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    }

    it("Android waits for metadata, checks the seekable range, seeks, then plays", async () => {
      androidMedia();
      const started = vi.fn();
      const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      const media = mediaElements[0]!;
      expect(media.play).not.toHaveBeenCalled();
      media.readyState = 1; media.duration = 5; media.seekable = { length: 1, start: () => 0, end: () => 5 };
      media.fire("loadedmetadata");
      await vi.waitFor(() => expect(media.listeners.get("seeked")?.size).toBe(1));
      expect(media.currentTime).toBe(2);
      expect(media.play).not.toHaveBeenCalled();
      media.fire("seeked");
      await expect(playback).resolves.toBe(true);
      expect(media.play).toHaveBeenCalledOnce();
      expect(started).toHaveBeenCalledWith(2000);
    });

    it("Android starts from 0 when the offset is not seekable", async () => {
      androidMedia();
      const started = vi.fn();
      const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      const media = mediaElements[0]!;
      media.readyState = 1; media.duration = 5;
      media.fire("loadedmetadata");
      await expect(playback).resolves.toBe(true);
      expect(media.currentTime).toBe(0);
      expect(started).toHaveBeenCalledWith(0);
    });

    it("Android starts from 0 when the seek does not finish in time", async () => {
      androidMedia();
      vi.useFakeTimers();
      try {
        const started = vi.fn();
        const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
        await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
        const media = mediaElements[0]!;
        media.readyState = 1; media.duration = 5; media.seekable = { length: 1, start: () => 0, end: () => 5 };
        media.fire("loadedmetadata");
        await vi.waitFor(() => expect(media.listeners.get("seeked")?.size).toBe(1));
        await vi.advanceTimersByTimeAsync(MEDIA_SEEK_TIMEOUT_MS + 1);
        await expect(playback).resolves.toBe(true);
        expect(media.currentTime).toBe(0);
        expect(started).toHaveBeenCalledWith(0);
      } finally { vi.useRealTimers(); }
    });

    it("Android starts from 0, and says so, when the seek lands elsewhere", async () => {
      androidMedia();
      const started = vi.fn();
      const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      const media = mediaElements[0]!;
      media.readyState = 1; media.duration = 5; media.seekable = { length: 1, start: () => 0, end: () => 5 };
      media.fire("loadedmetadata");
      await vi.waitFor(() => expect(media.listeners.get("seeked")?.size).toBe(1));
      media.currentTime = 3.4; // the element lands on another frame
      media.fire("seeked");
      await expect(playback).resolves.toBe(true);
      expect(media.currentTime).toBe(0);
      expect(started).toHaveBeenCalledWith(0);
    });

    it("Android cancelled while it waits for metadata does not play", async () => {
      androidMedia();
      const controller = new AbortController();
      const started = vi.fn();
      const playback = playAudioBlob(makeBlob(), vi.fn(), controller.signal, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      controller.abort();
      await expect(playback).resolves.toBe(false);
      expect(mediaElements[0]!.play).not.toHaveBeenCalled();
      expect(started).not.toHaveBeenCalled();
    });

    it("a clip past its end, stopped before its end runs, ends at once and once; its request aborted, it is dropped (review of #321)", async () => {
      vi.useFakeTimers();
      try {
        const ended = vi.fn();
        await expect(playAudioBlob(makeBlob(), ended, undefined, undefined, { offsetMs: 4000 })).resolves.toBe(true);
        stopAudio();
        expect(ended).toHaveBeenCalledOnce();
        vi.runAllTimers();
        expect(ended).toHaveBeenCalledOnce();
        const dropped = vi.fn();
        const controller = new AbortController();
        await expect(playAudioBlob(makeBlob(), dropped, controller.signal, undefined, { offsetMs: 9000 })).resolves.toBe(true);
        controller.abort();
        vi.runAllTimers();
        stopAudio();
        expect(dropped).not.toHaveBeenCalled();
      } finally { vi.useRealTimers(); }
    });

    it("Android stopped while it waits for metadata stops waiting at once: no listener or timeout left (review of #321)", async () => {
      androidMedia();
      vi.useFakeTimers();
      try {
        const started = vi.fn();
        const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
        await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
        const media = mediaElements[0]!;
        stopAudio();
        await expect(playback).resolves.toBe(false);
        expect(media.listeners.get("loadedmetadata")?.size).toBe(0);
        expect(media.listeners.get("error")?.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        expect(media.play).not.toHaveBeenCalled();
        expect(started).not.toHaveBeenCalled();
      } finally { vi.useRealTimers(); }
    });

    it("Android whose seek cannot be asked for starts from 0 and leaves no seek listener (review of #321)", async () => {
      androidMedia();
      const started = vi.fn();
      const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      const media = mediaElements[0]!;
      media.readyState = 1; media.duration = 5; media.seekable = { length: 1, start: () => 0, end: () => 5 };
      Object.defineProperty(media, "currentTime", { configurable: true, get: () => 0, set: () => { throw new Error("not seekable now"); } });
      media.fire("loadedmetadata");
      await expect(playback).resolves.toBe(true);
      expect(media.listeners.get("seeked")?.size ?? 0).toBe(0);
      expect(started).toHaveBeenCalledWith(0);
    });

    it("Android replaced while it starts does not say it started (review of #321)", async () => {
      androidMedia();
      const started = vi.fn();
      let release: (() => void) | undefined;
      const playback = playAudioBlob(makeBlob(), vi.fn(), undefined, undefined, { offsetMs: 2000, onStarted: started });
      await vi.waitFor(() => expect(mediaElements[0]?.listeners.get("loadedmetadata")?.size).toBe(1));
      const media = mediaElements[0]!;
      media.play.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
      media.readyState = 1; media.duration = 5;
      media.fire("loadedmetadata");
      await vi.waitFor(() => expect(media.play).toHaveBeenCalledOnce());
      stopAudio();
      release?.();
      await expect(playback).resolves.toBe(false);
      expect(started).not.toHaveBeenCalled();
    });
  });
});
