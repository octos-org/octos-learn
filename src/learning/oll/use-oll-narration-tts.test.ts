import { setLocale, tr } from "@/i18n";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCoursePackNarration } from "../course-pack/use-course-pack";
import { useOllNarrationTts } from "./use-oll-narration-tts";
import { configureNativeTts } from "@/home/voice/native-tts";
import { ServiceError } from "@/byok/providers";

const mocks = vi.hoisted(() => ({
  synthesizeSpeech: vi.fn(),
  route: "backend",
  playPrivateSpeech: vi.fn(),
  markPrivateTtsFailed: vi.fn(),
  playAudioBlob: vi.fn(),
  stopAudio: vi.fn(),
}));

vi.mock("@/api/voice", () => ({
  synthesizeSpeech: mocks.synthesizeSpeech,
  synthesizeCloudSpeech: mocks.synthesizeSpeech,
}));
vi.mock("@/api/voice-routing", () => ({
  getVoiceRouting: vi.fn(async () => ({ tts: mocks.route })),
  peekVoiceRouting: vi.fn(() => ({ tts: mocks.route })),
  markPrivateTtsFailed: mocks.markPrivateTtsFailed,
}));
vi.mock("@/home/voice/private-tts", () => ({ playPrivateSpeech: mocks.playPrivateSpeech }));
vi.mock("@/home/voice/audio-playback", () => ({
  playAudioBlob: mocks.playAudioBlob,
  stopAudio: mocks.stopAudio,
}));

describe("useOllNarrationTts", () => {
  beforeEach(() => {
    mocks.route = "backend";
    mocks.playPrivateSpeech.mockReset();
    mocks.markPrivateTtsFailed.mockReset();
    mocks.synthesizeSpeech.mockReset();
    mocks.playAudioBlob.mockReset();
    mocks.stopAudio.mockReset();
    mocks.synthesizeSpeech.mockResolvedValue(
      new Blob(["audio"], { type: "audio/wav" }),
    );
    mocks.playAudioBlob.mockResolvedValue(true);
  });

  afterEach(() => {
    delete window.OctosNativeTts;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(["missing", "decode", "unplayable", "resolver"])("continues with captions and zero narration alerts for %s guest audio", async failure => {
    vi.useFakeTimers();
    const complete = vi.fn();
    const start = vi.fn();
    if (failure === "decode") mocks.playAudioBlob.mockRejectedValue(new Error("decode"));
    if (failure === "unplayable") mocks.playAudioBlob.mockResolvedValue(false);
    const resolveAudio = () => {
      if (failure === "resolver") throw new Error("recording unavailable");
      return failure === "missing" ? null : new Blob(["audio"]);
    };
    const alerts: string[] = [];
    const { unmount } = renderHook(() => {
      const state = useOllNarrationTts({
        enabled: true, playing: true, recordedOnly: true, narrationId: "recorded", text: "a".repeat(45),
        resolveAudio, onPlaybackStart: start, onPlaybackComplete: complete,
      });
      if (state.error) alerts.push(state.error);
    });
    await act(() => vi.advanceTimersByTimeAsync(7199));
    expect(start).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(complete).toHaveBeenCalledOnce();
    expect(alerts).toHaveLength(0);
    if (failure === "decode" || failure === "unplayable") expect(mocks.playAudioBlob).toHaveBeenCalledOnce();
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(mocks.playPrivateSpeech).not.toHaveBeenCalled();
    unmount();
  });

  it("plays both guest recordings around a missing beat with only a caption clock in between", async () => {
    vi.useFakeTimers();
    mocks.route = "cloud";
    const complete = vi.fn();
    const segments = ["first", "last"].map(beatId => ({ beatId, file: beatId + ".mp3", durationMs: 1250 }));
    const source = { isEmbedded: true, pack: {
      files: new Map(segments.map(({ file }, i) => [file, new Uint8Array(i + 1)])),
      manifest: { files: [], narration: { segments } },
    } } as never;
    const view = renderHook((id: string) => {
      const track = useCoursePackNarration(source, "alan", id, true);
      return useOllNarrationTts({
        enabled: true, playing: true, recordedOnly: true, narrationId: id, text: "请观察。",
        resolveAudio: track.resolveAudio, recordingDurationMs: track.recordingDurationMs, onPlaybackComplete: complete,
      });
    }, { initialProps: "first" });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mocks.playAudioBlob.mock.calls[0][0].size).toBe(1);
    act(() => mocks.playAudioBlob.mock.calls[0][1]());
    view.rerender("missing");
    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(complete.mock.calls).toEqual([["first"]]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(complete.mock.calls).toEqual([["first"], ["missing"]]);
    view.rerender("last");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mocks.playAudioBlob.mock.calls.map(([audio]) => audio.size)).toEqual([1, 2]);
    act(() => mocks.playAudioBlob.mock.calls[1][1]());
    expect(complete).toHaveBeenLastCalledWith("last");
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(mocks.playPrivateSpeech).not.toHaveBeenCalled();
    view.unmount();
  });

  it("cancels a failed recording's caption timer on pause, seek and unmount", async () => {
    vi.useFakeTimers();
    mocks.playAudioBlob.mockRejectedValue(new Error("decode"));
    const complete = vi.fn();
    const resolveAudio = () => new Blob(["audio"]);
    const { rerender, unmount } = renderHook(({ playing, playbackKey, playbackRate }) => useOllNarrationTts({
      enabled: true, playing, playbackKey, playbackRate, recordedOnly: true, narrationId: "beat",
      recordingDurationMs: 9050, text: "a".repeat(45), resolveAudio, onPlaybackComplete: complete,
    }), { initialProps: { playing: true, playbackKey: 1, playbackRate: 2 } });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    rerender({ playing: false, playbackKey: 2, playbackRate: 2 });
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(complete).not.toHaveBeenCalled();
    rerender({ playing: true, playbackKey: 2, playbackRate: 2 });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    rerender({ playing: true, playbackKey: 3, playbackRate: 2 });
    await act(() => vi.advanceTimersByTimeAsync(4524));
    expect(complete).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(complete).toHaveBeenCalledExactlyOnceWith("beat", 3);
    rerender({ playing: true, playbackKey: 4, playbackRate: 1 });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    unmount();
    await vi.advanceTimersByTimeAsync(10000);
    expect(complete).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps active audio stable on a UI switch and prefetches the next course in its own language", async () => {
    setLocale("en-US", false);
    let started: ((value: boolean) => void) | undefined;
    mocks.playAudioBlob.mockImplementationOnce(() => new Promise<boolean>(resolve => { started = resolve; }));
    const { rerender, unmount } = renderHook(
      (props: { text: string; narrationId: string; language: string; upcomingText: string; upcomingNarrationId?: string; upcomingLanguage?: string }) =>
        useOllNarrationTts({ enabled: true, playing: true, prefetchEnabled: true, ...props }),
      { initialProps: { text: "Draw a circle.", narrationId: "english", language: "en-US", upcomingText: "再看圆心。", upcomingNarrationId: "chinese", upcomingLanguage: "zh-CN" } },
    );
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(mocks.synthesizeSpeech).toHaveBeenLastCalledWith("Draw a circle.", expect.any(AbortSignal), null, "en-US");
    act(() => setLocale("zh-CN", false));
    rerender({ text: "Draw a circle.", narrationId: "english", language: "en-US", upcomingText: "再看圆心。", upcomingNarrationId: "chinese", upcomingLanguage: "zh-CN" });
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
    act(() => started?.(true));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2));
    expect(mocks.synthesizeSpeech).toHaveBeenLastCalledWith("再看圆心。", expect.any(AbortSignal), null, "zh-CN");
    rerender({ text: "再看圆心。", narrationId: "chinese", language: "zh-CN", upcomingText: "" });
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(2));
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("keeps current audio when startup prewarm metadata clears and the next course language changes", async () => {
    let audioSignal: AbortSignal | undefined;
    mocks.playAudioBlob.mockImplementation(async (_blob: Blob, _ended: unknown, signal: AbortSignal) => { audioSignal = signal; return true; });
    const { rerender } = renderHook((props: { prewarmLanguage?: string; upcomingLanguage?: string }) => useOllNarrationTts({
      enabled: true, playing: true, text: "The slope is two.", narrationId: "active-language-clip", language: "en-US", ...props,
    }), { initialProps: { prewarmLanguage: "en-US", upcomingLanguage: "en-US" } });
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(audioSignal?.aborted).toBe(false);
    rerender({ prewarmLanguage: undefined, upcomingLanguage: "zh-CN" });
    await act(async () => undefined);
    expect(audioSignal?.aborted).toBe(false);
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
    expect(mocks.playAudioBlob).toHaveBeenCalledOnce();
  });

  it("reuses next audio when only localized voice display names change", async () => {
    const { rerender } = renderHook(({ name }: { name: string }) => useOllNarrationTts({
      enabled: true, playing: true, prefetchEnabled: true, text: "First.", narrationId: "voice-label-first", language: "en-US",
      upcomingText: "Next.", upcomingNarrationId: "voice-label-next", upcomingLanguage: "en-US",
      voices: { "seed-tts-2.0": { id: "same-speaker", name } } as never,
      upcomingVoices: { "seed-tts-2.0": { id: "same-speaker", name } } as never,
    }), { initialProps: { name: "知性女声 2.0" } });
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2));
    rerender({ name: "Expressive female voice 2.0" });
    await act(async () => undefined);
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2);
    expect(mocks.playAudioBlob).toHaveBeenCalledOnce();
  });

  it("prefers receive-only private TTS over cloud and native synthesis", async () => {
    mocks.route = "private"; mocks.playPrivateSpeech.mockResolvedValue(true);
    renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "私有旁白", narrationId: "private-1" }));
    await waitFor(() => expect(mocks.playPrivateSpeech).toHaveBeenCalledOnce());
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
  });

  it("falls back to cloud when private TTS fails before playback", async () => {
    mocks.route = "private"; mocks.playPrivateSpeech.mockRejectedValue(new Error("bridge offline"));
    renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "降级旁白", narrationId: "fallback-1" }));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(mocks.markPrivateTtsFailed).toHaveBeenCalledOnce();
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
  });

  it("falls back on a private TTS error after playback has started", async () => {
    mocks.route = "private"; mocks.playPrivateSpeech.mockResolvedValue(true);
    renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "播放中断", narrationId: "fallback-2" }));
    await waitFor(() => expect(mocks.playPrivateSpeech).toHaveBeenCalledOnce());
    act(() => mocks.playPrivateSpeech.mock.calls[0][3](new Error("disconnected")));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
  });

  it("OLL-TCH-002 uses the profile-backed speech synthesis path", async () => {
    const onSpeakingChange = vi.fn();
    const onPlaybackStart = vi.fn();
    const onPlaybackComplete = vi.fn();
    renderHook(() =>
      useOllNarrationTts({
        enabled: true,
        playing: true,
        text: "先从三出发。",
        narrationId: "beat-1",
        onSpeakingChange,
        onPlaybackStart,
        onPlaybackComplete,
      }),
    );

    await waitFor(() =>
      expect(mocks.synthesizeSpeech).toHaveBeenCalledWith(
        "先从三出发。",
        expect.any(AbortSignal),
        null, undefined,
      ),
    );
    await waitFor(() =>
      expect(mocks.playAudioBlob).toHaveBeenCalledTimes(1),
    );
    expect(onSpeakingChange).toHaveBeenLastCalledWith(true);
    expect(onPlaybackStart).toHaveBeenCalledWith("beat-1");
    const onEnded = mocks.playAudioBlob.mock.calls[0]?.[1] as
      | (() => void)
      | undefined;
    act(() => onEnded?.());
    expect(onSpeakingChange).toHaveBeenLastCalledWith(false);
    expect(onPlaybackComplete).toHaveBeenCalledOnce();
    expect(onPlaybackComplete).toHaveBeenCalledWith("beat-1");
  });

  it("continues narration through server synthesis after native credentials are disabled", async () => {
    let configured = true;
    const nativePlay = vi.fn();
    mocks.route = "cloud";
    window.OctosNativeTts = {
      configure: (raw) => {
        configured = JSON.parse(raw).enabled;
        return JSON.stringify({ ok: true });
      },
      isConfigured: () => configured,
      play: nativePlay,
      stop: vi.fn(),
    };
    expect(configureNativeTts({ version: 1, enabled: false })).toBe(true);
    mocks.route = "backend";
    const onPlaybackComplete = vi.fn();
    renderHook(() => useOllNarrationTts({
      enabled: true,
      playing: true,
      text: "Continue the narration.",
      narrationId: "platform-disabled",
      onPlaybackComplete,
    }));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledWith(
      "Continue the narration.", expect.any(AbortSignal), null, undefined,
    ));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(nativePlay).not.toHaveBeenCalled();
    act(() => mocks.playAudioBlob.mock.calls[0][1]());
    expect(onPlaybackComplete).toHaveBeenCalledWith("platform-disabled");
  });

  it("plays verified packaged narration without contacting either TTS provider", async () => {
    const audio = new Blob(["packaged-audio"], { type: "audio/mpeg" });
    const resolveAudio = vi.fn(() => audio);
    const nativePlay = vi.fn(() => JSON.stringify({ ok: true }));
    mocks.route = "cloud";
    window.OctosNativeTts = {
      isConfigured: () => true,
      prefetch: vi.fn(() => JSON.stringify({ ok: true })),
      play: nativePlay,
      cancel: vi.fn(),
      stop: vi.fn(),
    };

    renderHook(() => useOllNarrationTts({
      enabled: true,
      playing: true,
      text: "Packaged narration.",
      narrationId: "pack-beat-1",
      prefetchEnabled: true,
      upcomingText: "No provider prefetch.",
      upcomingNarrationId: "pack-beat-2",
      resolveAudio,
    }));

    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledWith(
      audio,
      expect.any(Function),
      expect.any(AbortSignal),
    ));
    expect(resolveAudio).toHaveBeenCalledWith(
      "pack-beat-1",
      "Packaged narration.",
      expect.any(AbortSignal),
    );
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(nativePlay).not.toHaveBeenCalled();
  });

  it("publishes a packaged clip clock, clears it on pause, and ignores late clock publication", async () => {
    const clock = { read: () => ({ positionMs: 500, durationMs: 4000 }) };
    let publish: ((value: typeof clock) => void) | undefined;
    mocks.playAudioBlob.mockImplementation(async (_audio: Blob, _ended: () => void, _signal: AbortSignal, observer?: typeof publish) => {
      publish = observer; observer?.(clock); return true;
    });
    const onMediaClock = vi.fn(), resolveAudio = () => new Blob(["verified"]);
    const { rerender } = renderHook(({ playing }) => useOllNarrationTts({ enabled: true, playing, text: "Packaged.", narrationId: "clock-beat", resolveAudio, onMediaClock }), { initialProps: { playing: true } });
    await waitFor(() => expect(onMediaClock).toHaveBeenCalledWith("clock-beat", clock));
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    rerender({ playing: false });
    expect(onMediaClock).toHaveBeenLastCalledWith("clock-beat", null);
    const count = onMediaClock.mock.calls.length;
    act(() => publish?.(clock)); expect(onMediaClock).toHaveBeenCalledTimes(count);
  });

  it("does not call paid speech when a strict offline package resolver refuses missing narration", async () => {
    const onPlaybackComplete = vi.fn();
    renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "Missing clip.", narrationId: "strict-offline",
      resolveAudio: async () => { throw new Error("Missing verified packaged narration"); }, onPlaybackComplete }));
    await waitFor(() => expect(onPlaybackComplete).toHaveBeenCalledWith("strict-offline"));
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled(); expect(mocks.playAudioBlob).not.toHaveBeenCalled();
  });

  it.each([true, false])("keeps native 1× playback on older Android bridges with recordedOnly=%s", async recordedOnly => {
    let requestId = "";
    const playAudio = vi.fn((id: string) => {
      requestId = id;
      return JSON.stringify({ ok: true });
    });
    mocks.route = "cloud";
    window.OctosNativeTts = { playAudio };
    const resolveAudio = () => new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" });
    const onPlaybackStart = vi.fn();
    const onPlaybackComplete = vi.fn();
    renderHook(() => useOllNarrationTts({
      enabled: true,
      playing: true,
      recordedOnly, adjustableRecording: false, playbackRate: 1,
      text: "Packaged narration.",
      narrationId: "pack-beat-native",
      resolveAudio, onPlaybackStart, onPlaybackComplete,
    }));

    await waitFor(() => expect(playAudio).toHaveBeenCalledOnce());
    expect(mocks.playAudioBlob).not.toHaveBeenCalled();
    act(() => window.__octosNativeTtsEvent?.(JSON.stringify({ requestId, type: "started" })));
    await waitFor(() => expect(onPlaybackStart).toHaveBeenCalledWith("pack-beat-native"));
    act(() => window.__octosNativeTtsEvent?.(JSON.stringify({ requestId, type: "ended" })));
    expect(onPlaybackComplete).toHaveBeenCalledWith("pack-beat-native");
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
  });

  it("reports preparation until audio really starts", async () => {
    let resolveSpeech: ((audio: Blob) => void) | undefined;
    mocks.synthesizeSpeech.mockImplementation(() =>
      new Promise<Blob>((resolve) => {
        resolveSpeech = resolve;
      })
    );
    const onPlaybackStart = vi.fn();
    const { result } = renderHook(() =>
      useOllNarrationTts({
        enabled: true,
        playing: true,
        text: "请稍等一下。",
        narrationId: "beat-preparing",
        onPlaybackStart,
      }),
    );

    await waitFor(() => expect(result.current.preparing).toBe(true));
    expect(onPlaybackStart).not.toHaveBeenCalled();
    act(() => resolveSpeech?.(new Blob(["prepared-audio"])));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    await waitFor(() => expect(result.current.preparing).toBe(false));
    expect(onPlaybackStart).toHaveBeenCalledWith("beat-preparing");
  });

  it("prewarms the first narration before the Runtime reaches its speech boundary", async () => {
    const firstAudio = new Blob(["prewarmed-first"]);
    mocks.synthesizeSpeech.mockResolvedValue(firstAudio);
    const { rerender } = renderHook(
      ({ playing, text, narrationId }) => useOllNarrationTts({
        enabled: true,
        playing,
        text,
        narrationId,
        prefetchEnabled: true,
        prewarmText: "第一段旁白。",
        prewarmNarrationId: "beat-1",
      }),
      {
        initialProps: {
          playing: false,
          text: "",
          narrationId: undefined as string | undefined,
        },
      },
    );

    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledWith(
      "第一段旁白。",
      expect.any(AbortSignal),
      null, undefined,
    ));
    expect(mocks.playAudioBlob).not.toHaveBeenCalled();

    rerender({
      playing: true,
      text: "第一段旁白。",
      narrationId: "beat-1",
    });
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledWith(
      firstAudio,
      expect.any(Function),
      expect.any(AbortSignal),
    ));
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(1);
  });

  it("does not prewarm narration through a legacy platform credential", async () => {
    const prefetch = vi.fn();
    window.OctosNativeTts = { isConfigured: () => true, prefetch, play: vi.fn() };
    mocks.route = "cloud";
    renderHook(() => useOllNarrationTts({ enabled: true, playing: false, text: "", prefetchEnabled: true, prewarmText: "narration", prewarmNarrationId: "beat-1" }));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalled());
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("does not restart synthesis when callback identities change during playback", async () => {
    let finishPlayback: (() => void) | undefined;
    mocks.playAudioBlob.mockImplementation(
      (_audio: Blob, onEnded: () => void) => {
        finishPlayback = onEnded;
        return Promise.resolve(true);
      },
    );
    const starts: string[] = [];
    const completions: string[] = [];
    const { result } = renderHook(() =>
      useOllNarrationTts({
        enabled: true,
        playing: true,
        text: "只合成一次。",
        narrationId: "beat-stable",
        onSpeakingChange: () => undefined,
        onPlaybackStart: (beatId) => starts.push(beatId),
        onPlaybackComplete: (beatId) => completions.push(beatId),
      }),
    );

    await waitFor(() => expect(result.current.preparing).toBe(false));
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(1);
    expect(mocks.playAudioBlob).toHaveBeenCalledTimes(1);
    expect(starts).toEqual(["beat-stable"]);

    act(() => finishPlayback?.());
    expect(completions).toEqual(["beat-stable"]);
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(1);
  });

  it("prefetches the next Beat once and reuses it for playback", async () => {
    const firstAudio = new Blob(["first"]);
    const secondAudio = new Blob(["second"]);
    let resolvePlaybackStart: ((started: boolean) => void) | undefined;
    mocks.playAudioBlob.mockImplementationOnce(() =>
      new Promise<boolean>((resolve) => {
        resolvePlaybackStart = resolve;
      })
    );
    mocks.synthesizeSpeech.mockImplementation((text: string) =>
      Promise.resolve(text === "第二段。" ? secondAudio : firstAudio)
    );
    const { rerender } = renderHook(
      ({ text, narrationId, upcomingText, upcomingNarrationId }) =>
        useOllNarrationTts({
          enabled: true,
          playing: true,
          text,
          narrationId,
          prefetchEnabled: true,
          upcomingText,
          upcomingNarrationId,
        }),
      {
        initialProps: {
          text: "第一段。",
          narrationId: "beat-1",
          upcomingText: "第二段。",
          upcomingNarrationId: "beat-2" as string | undefined,
        },
      },
    );

    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(1);
    act(() => resolvePlaybackStart?.(true));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2));
    rerender({
      text: "第二段。",
      narrationId: "beat-2",
      upcomingText: "",
      upcomingNarrationId: undefined,
    });
    await waitFor(() =>
      expect(mocks.playAudioBlob).toHaveBeenCalledWith(
        secondAudio,
        expect.any(Function),
        expect.any(AbortSignal),
      ),
    );
    expect(
      mocks.synthesizeSpeech.mock.calls.filter(([text]) => text === "第二段。"),
    ).toHaveLength(1);
  });

  it("prefetches a beat from another teacher's lesson in that teacher's voice and plays it without synthesizing again", async () => {
    const alanVoices = { "seed-tts-2.0": { id: "alan-voice" } };
    const sufeiVoices = { "seed-tts-2.0": { id: "sufei-voice" } };
    let resolvePlaybackStart: ((started: boolean) => void) | undefined;
    mocks.playAudioBlob.mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolvePlaybackStart = resolve; }));
    const { rerender } = renderHook(
      (props: { text: string; narrationId: string; voices: typeof alanVoices; upcomingText: string; upcomingNarrationId?: string; upcomingVoices?: typeof alanVoices }) =>
        useOllNarrationTts({ enabled: true, playing: true, prefetchEnabled: true, ...props }),
      { initialProps: { text: "阿澜的最后一句。", narrationId: "alan-last", voices: alanVoices,
        upcomingText: "苏绯的第一句。", upcomingNarrationId: "sufei-first", upcomingVoices: sufeiVoices } },
    );
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    act(() => resolvePlaybackStart?.(true));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(2));
    expect(mocks.synthesizeSpeech).toHaveBeenLastCalledWith("苏绯的第一句。", expect.any(AbortSignal), sufeiVoices, undefined);
    rerender({ text: "苏绯的第一句。", narrationId: "sufei-first", voices: sufeiVoices, upcomingText: "" });
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(2));
    expect(mocks.synthesizeSpeech.mock.calls.filter(([text]) => text === "苏绯的第一句。")).toHaveLength(1);
  });

  it("keeps the voice a playing clip started with when the teacher becomes known mid-sentence", async () => {
    const onPlaybackEnd = vi.fn();
    let finish: (() => void) | undefined;
    mocks.playAudioBlob.mockImplementation((_audio: Blob, onEnded: () => void) => { finish = onEnded; return Promise.resolve(true); });
    const { rerender } = renderHook(
      ({ voices }: { voices: { "seed-tts-2.0": { id: string } } | null }) =>
        useOllNarrationTts({ enabled: true, playing: true, text: "第一句。", narrationId: "beat-1", voices, onPlaybackEnd }),
      { initialProps: { voices: null as { "seed-tts-2.0": { id: string } } | null } },
    );
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    rerender({ voices: { "seed-tts-2.0": { id: "doudou-voice" } } });
    await act(async () => {});
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
    expect(mocks.playAudioBlob).toHaveBeenCalledOnce();
    expect(onPlaybackEnd).not.toHaveBeenCalledWith("beat-1", "cancelled");
    act(() => finish?.());
    expect(onPlaybackEnd).toHaveBeenCalledWith("beat-1", "ended");
  });

  it("waits for the teacher's voice before speaking or prewarming, and starts once it is known", async () => {
    const voices = { "seed-tts-2.0": { id: "sufei-voice" } };
    const onPlaybackEnd = vi.fn();
    const { rerender } = renderHook(
      ({ voicePending, voices: current }: { voicePending: boolean; voices: typeof voices | null }) =>
        useOllNarrationTts({ enabled: true, playing: true, text: "第一句。", narrationId: "beat-1", prefetchEnabled: true,
          prewarmText: "第一句。", prewarmNarrationId: "beat-1", voices: current, voicePending, onPlaybackEnd }),
      { initialProps: { voicePending: true, voices: null as typeof voices | null } },
    );
    await act(async () => {});
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(onPlaybackEnd).not.toHaveBeenCalled();
    rerender({ voicePending: false, voices });
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
    expect(mocks.synthesizeSpeech).toHaveBeenCalledWith("第一句。", expect.any(AbortSignal), voices, undefined);
  });

  it("completes narration with audio off at once, even while the teacher's voice is still unknown", async () => {
    const onPlaybackEnd = vi.fn();
    renderHook(() => useOllNarrationTts({ enabled: false, playing: true, text: "第一句。", narrationId: "beat-1", voicePending: true, onPlaybackEnd }));
    await waitFor(() => expect(onPlaybackEnd).toHaveBeenCalledWith("beat-1", "disabled"));
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
  });

  it("ends a muted beat once, even when its teacher's voice becomes known right after", async () => {
    const onPlaybackEnd = vi.fn();
    const { rerender } = renderHook(
      ({ voicePending }: { voicePending: boolean }) =>
        useOllNarrationTts({ enabled: false, playing: true, text: "第一句。", narrationId: "beat-1", voicePending, onPlaybackEnd,
          voices: voicePending ? null : { "seed-tts-2.0": { id: "sufei-voice" } } }),
      { initialProps: { voicePending: true } },
    );
    await waitFor(() => expect(onPlaybackEnd).toHaveBeenCalledWith("beat-1", "disabled"));
    rerender({ voicePending: false });
    await act(async () => {});
    expect(onPlaybackEnd).toHaveBeenCalledOnce();
  });

  it("prewarms the first sentence in its own lesson's voice", async () => {
    const warm = { "seed-tts-2.0": { id: "sufei-voice" } };
    renderHook(() => useOllNarrationTts({ enabled: true, playing: false, text: "", prefetchEnabled: true,
      prewarmText: "苏绯的第一句。", prewarmNarrationId: "sufei-1", voices: { "seed-tts-2.0": { id: "alan-voice" } }, prewarmVoices: warm }));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledWith("苏绯的第一句。", expect.any(AbortSignal), warm, undefined));
  });

  it("cancels stale synthesis and playback when the Beat changes", async () => {
    let firstSignal: AbortSignal | undefined;
    const onPlaybackComplete = vi.fn();
    mocks.synthesizeSpeech.mockImplementation(
      (_text: string, signal: AbortSignal) => {
        firstSignal ??= signal;
        return Promise.resolve(new Blob(["audio"]));
      },
    );
    const { rerender } = renderHook(
      ({ text, narrationId }) =>
        useOllNarrationTts({
          enabled: true,
          playing: true,
          text,
          narrationId,
          onPlaybackComplete,
        }),
      { initialProps: { text: "第一段。", narrationId: "beat-1" } },
    );

    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(1));
    const staleOnEnded = mocks.playAudioBlob.mock.calls[0]?.[1] as
      | (() => void)
      | undefined;
    rerender({ text: "第二段。", narrationId: "beat-2" });

    expect(firstSignal?.aborted).toBe(true);
    expect(mocks.stopAudio).toHaveBeenCalled();
    act(() => staleOnEnded?.());
    expect(onPlaybackComplete).not.toHaveBeenCalledWith("beat-1");
    await waitFor(() =>
      expect(mocks.synthesizeSpeech).toHaveBeenLastCalledWith(
        "第二段。",
        expect.any(AbortSignal),
        null, undefined,
      ),
    );
  });

  it("R-007 keeps visible narration independent when provider synthesis fails", async () => {
    mocks.synthesizeSpeech.mockRejectedValue(new Error("provider down"));
    const onPlaybackComplete = vi.fn();
    const { result, rerender } = renderHook(
      ({ playing, text, narrationId }) => useOllNarrationTts({
        enabled: true,
        playing,
        text,
        narrationId,
        onPlaybackComplete,
      }),
      {
        initialProps: {
          playing: true,
          text: "旁白仍然可见。",
          narrationId: "beat-failed" as string | undefined,
        },
      },
    );

    await waitFor(() =>
      expect(result.current.error).toBe(
        tr("课程语音暂时不可用，旁白仍会显示。"),
      ),
    );
    expect(mocks.playAudioBlob).not.toHaveBeenCalled();
    expect(onPlaybackComplete).toHaveBeenCalledWith("beat-failed");

    rerender({ playing: false, text: "", narrationId: undefined });
    expect(result.current.error).toBe(
      tr("课程语音暂时不可用，旁白仍会显示。"),
    );

    mocks.synthesizeSpeech.mockResolvedValue(
      new Blob(["audio"], { type: "audio/wav" }),
    );
    rerender({
      playing: true,
      text: "下一段恢复语音。",
      narrationId: "beat-recovered",
    });
    await waitFor(() => expect(result.current.error).toBeNull());
  });

  it("shows sanitized configuration failures and does not retry a failed prewarm", async () => {
    mocks.route = "cloud";
    mocks.synthesizeSpeech.mockRejectedValue(new ServiceError("resource_not_enabled", "尚未保存课程音色。请在 Voice 设置中选择音色并保存，然后重新播放课程。"));
    const onPlaybackComplete = vi.fn();
    const { result, rerender } = renderHook(({ playing }) => useOllNarrationTts({
      enabled: true, playing, text: playing ? "课程旁白" : "", narrationId: playing ? "beat-missing-voice" : undefined,
      prefetchEnabled: true, prewarmText: "课程旁白", prewarmNarrationId: "beat-missing-voice", onPlaybackComplete,
    }), { initialProps: { playing: false } });
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce());
    rerender({ playing: true });
    await waitFor(() => expect(result.current.error).toContain("尚未保存课程音色"));
    expect(mocks.synthesizeSpeech).toHaveBeenCalledOnce();
    expect(mocks.playAudioBlob).not.toHaveBeenCalled();
    expect(onPlaybackComplete).toHaveBeenCalledWith("beat-missing-voice");
  });

  it("releases disabled narration but keeps paused narration pending", () => {
    const onPlaybackComplete = vi.fn();
    const { rerender } = renderHook(
      ({ enabled, playing }) =>
        useOllNarrationTts({
          enabled,
          playing,
          text: "不应朗读。",
          narrationId: "beat-disabled",
          onPlaybackComplete,
        }),
      { initialProps: { enabled: false, playing: true } },
    );
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(onPlaybackComplete).toHaveBeenCalledWith("beat-disabled");

    onPlaybackComplete.mockClear();
    act(() => rerender({ enabled: true, playing: false }));
    expect(mocks.synthesizeSpeech).not.toHaveBeenCalled();
    expect(mocks.stopAudio).toHaveBeenCalled();
    expect(onPlaybackComplete).not.toHaveBeenCalled();
  });

  it("falls back to live TTS when packaged audio is missing for dynamic follow-up beats", async () => {
    const liveAudio = new Blob(["live-synthesized-audio"], { type: "audio/mpeg" });
    mocks.synthesizeSpeech.mockResolvedValue(liveAudio);
    const resolveAudio = vi.fn(() => null);

    const { result } = renderHook(() =>
      useOllNarrationTts({
        enabled: true,
        playing: true,
        text: "这是小模型即时生成的追问课程讲解。",
        narrationId: "dynamic-followup-beat-1",
        resolveAudio,
      }),
    );

    await waitFor(() => expect(resolveAudio).toHaveBeenCalledWith(
      "dynamic-followup-beat-1",
      "这是小模型即时生成的追问课程讲解。",
      expect.any(AbortSignal),
    ));
    await waitFor(() => expect(mocks.synthesizeSpeech).toHaveBeenCalledWith(
      "这是小模型即时生成的追问课程讲解。",
      expect.any(AbortSignal), null, undefined,
    ));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledWith(
      liveAudio,
      expect.any(Function),
      expect.any(AbortSignal),
    ));
    expect(result.current.error).toBeNull();
  });
  it("reports disabled, ended, failed and cancelled narration separately without changing Runtime completion behavior", async () => {
    const end = vi.fn(), complete = vi.fn();
    const disabled = renderHook(() => useOllNarrationTts({ enabled: false, playing: true, text: "图文旁白", narrationId: "disabled", onPlaybackEnd: end, onPlaybackComplete: complete }));
    expect(end).toHaveBeenCalledWith("disabled", "disabled"); disabled.unmount();
    const played = renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "正常旁白", narrationId: "ended", onPlaybackEnd: end, onPlaybackComplete: complete }));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
    act(() => mocks.playAudioBlob.mock.calls[0][1]()); played.unmount();
    expect(end).toHaveBeenCalledWith("ended", "ended");
    mocks.synthesizeSpeech.mockRejectedValueOnce(new Error("private provider detail"));
    const failed = renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "失败旁白", narrationId: "failed", onPlaybackEnd: end, onPlaybackComplete: complete }));
    await waitFor(() => expect(end).toHaveBeenCalledWith("failed", "failed")); failed.unmount();
    const interrupted = renderHook(() => useOllNarrationTts({ enabled: true, playing: true, text: "取消旁白", narrationId: "cancelled", onPlaybackEnd: end, onPlaybackComplete: complete }));
    await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(2)); interrupted.unmount();
    expect(end).toHaveBeenCalledWith("cancelled", "cancelled");
    expect(complete).not.toHaveBeenCalledWith("cancelled"); expect(end).toHaveBeenCalledTimes(4);
  });


  describe("stage clock (North Star M2)", () => {
    it("a seek within the same Beat (a new playback key) plays the clip again and completes it again, even after it ended", async () => {
      const onPlaybackStart = vi.fn();
      const onPlaybackComplete = vi.fn();
      const { rerender } = renderHook(({ playbackKey }) => useOllNarrationTts({
        enabled: true, playing: true, text: "Same beat.", narrationId: "same-beat", playbackKey, onPlaybackStart, onPlaybackComplete,
      }), { initialProps: { playbackKey: 1 } });
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
      await waitFor(() => expect(onPlaybackStart).toHaveBeenCalledWith("same-beat", { offsetMs: 0, playbackKey: 1 }));
      act(() => (mocks.playAudioBlob.mock.calls[0]![1] as () => void)());
      expect(onPlaybackComplete).toHaveBeenLastCalledWith("same-beat", 1);
      // Seek back in the same Beat while playing: before, the ended ref kept this narration id and swallowed it.
      rerender({ playbackKey: 2 });
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(onPlaybackStart).toHaveBeenLastCalledWith("same-beat", { offsetMs: 0, playbackKey: 2 }));
      act(() => (mocks.playAudioBlob.mock.calls[1]![1] as () => void)());
      expect(onPlaybackComplete).toHaveBeenCalledTimes(2);
      expect(onPlaybackComplete).toHaveBeenLastCalledWith("same-beat", 2);
    });

    it("a clip of an earlier playback key ending late completes nothing", async () => {
      const onPlaybackComplete = vi.fn();
      const { rerender } = renderHook(({ playbackKey }) => useOllNarrationTts({
        enabled: true, playing: true, text: "Stale.", narrationId: "stale-beat", playbackKey, onPlaybackComplete,
      }), { initialProps: { playbackKey: 4 } });
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
      const staleEnd = mocks.playAudioBlob.mock.calls[0]![1] as () => void;
      rerender({ playbackKey: 5 });
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledTimes(2));
      act(() => staleEnd());
      expect(onPlaybackComplete).not.toHaveBeenCalled();
    });

    it("reads where the clip starts once, as it starts, and reports where it actually started", async () => {
      let offset = 1_200;
      const readStartOffsetMs = vi.fn(() => offset);
      const onPlaybackStart = vi.fn();
      mocks.playAudioBlob.mockImplementation(async (_audio: Blob, _ended: () => void, _signal: AbortSignal, _clock: unknown, start?: { offsetMs: number; onStarted?: (ms: number) => void }) => {
        start?.onStarted?.(start.offsetMs);
        return true;
      });
      const { rerender } = renderHook(({ tick }) => useOllNarrationTts({
        enabled: true, playing: true, text: "Resume.", narrationId: "resume-beat", playbackKey: 3, readStartOffsetMs, onPlaybackStart,
        upcomingText: `next ${tick}`,
      }), { initialProps: { tick: 0 } });
      await waitFor(() => expect(onPlaybackStart).toHaveBeenCalledWith("resume-beat", { offsetMs: 1_200, playbackKey: 3 }));
      expect(mocks.playAudioBlob.mock.calls[0]![4]).toMatchObject({ offsetMs: 1_200 });
      expect(mocks.playAudioBlob.mock.calls[0]![4]).not.toHaveProperty("onGestureWait");
      // The stage moves on while the clip plays: no restart.
      offset = 3_000;
      rerender({ tick: 1 });
      await act(async () => undefined);
      expect(mocks.playAudioBlob).toHaveBeenCalledOnce();
      expect(readStartOffsetMs).toHaveBeenCalledOnce();
    });

    it("gives the stage every web clip's clock, synthesized ones too, with its playback key, and clears it on pause", async () => {
      const clock = { read: () => ({ positionMs: 100, durationMs: 3000 }) };
      mocks.playAudioBlob.mockImplementation(async (_audio: Blob, _ended: () => void, _signal: AbortSignal, observer?: (value: typeof clock) => void) => {
        observer?.(clock); return true;
      });
      const onStageClock = vi.fn();
      const onMediaClock = vi.fn();
      const { rerender } = renderHook(({ playing }) => useOllNarrationTts({
        enabled: true, playing, text: "Synthesized.", narrationId: "clock-synth", playbackKey: 7, onStageClock, onMediaClock,
      }), { initialProps: { playing: true } });
      await waitFor(() => expect(onStageClock).toHaveBeenCalledWith("clock-synth", clock, 7));
      expect(onMediaClock).not.toHaveBeenCalledWith("clock-synth", clock); // mouth tracks stay packaged-only
      rerender({ playing: false });
      expect(onStageClock).toHaveBeenLastCalledWith("clock-synth", null, 7);
    });

    it("a packaged clip on Android's MediaPlayer cannot start part way: it reports 0", async () => {
      let requestId = "";
      const playAudio = vi.fn((id: string) => { requestId = id; return JSON.stringify({ ok: true }); });
      mocks.route = "cloud";
      window.OctosNativeTts = { playAudio };
      const onPlaybackStart = vi.fn();
      renderHook(() => useOllNarrationTts({
        enabled: true, playing: true, text: "Native.", narrationId: "native-resume", playbackKey: 2,
        readStartOffsetMs: () => 2_500, onPlaybackStart,
        resolveAudio: () => new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }),
      }));
      await waitFor(() => expect(playAudio).toHaveBeenCalledOnce());
      act(() => window.__octosNativeTtsEvent?.(JSON.stringify({ requestId, type: "started" })));
      await waitFor(() => expect(onPlaybackStart).toHaveBeenCalledWith("native-resume", { offsetMs: 0, playbackKey: 2 }));
      expect(mocks.playAudioBlob).not.toHaveBeenCalled();
    });

    it("muted mid-clip, the lesson is still told the narration is done (review of #321: it waited forever)", async () => {
      const onPlaybackEnd = vi.fn();
      const onPlaybackComplete = vi.fn();
      const { rerender } = renderHook(({ enabled }) => useOllNarrationTts({
        enabled, playing: true, text: "Muted part way.", narrationId: "muted", playbackKey: 4, onPlaybackEnd, onPlaybackComplete,
      }), { initialProps: { enabled: true } });
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
      rerender({ enabled: false });
      await waitFor(() => expect(onPlaybackComplete).toHaveBeenCalledWith("muted", 4));
      expect(onPlaybackComplete).toHaveBeenCalledOnce();
      // History records the playback's end once: the cancel, not a second "disabled".
      expect(onPlaybackEnd).toHaveBeenCalledOnce();
      expect(onPlaybackEnd).toHaveBeenCalledWith("muted", "cancelled");
    });

    it("a cloud fallback after LiveKit speech started at 0 and failed starts where the stage now stands, not the old offset", async () => {
      mocks.route = "private"; mocks.playPrivateSpeech.mockResolvedValue(true);
      let offset = 4_000;
      const onPlaybackStart = vi.fn((_id: string, start?: { offsetMs: number }) => { if (start?.offsetMs === 0) offset = 600; });
      renderHook(() => useOllNarrationTts({
        enabled: true, playing: true, text: "Resumed through LiveKit.", narrationId: "livekit-resume", playbackKey: 3,
        readStartOffsetMs: () => offset, onPlaybackStart,
      }));
      await waitFor(() => expect(onPlaybackStart).toHaveBeenCalledWith("livekit-resume", { offsetMs: 0, playbackKey: 3 }));
      act(() => mocks.playPrivateSpeech.mock.calls[0][3](new Error("disconnected")));
      await waitFor(() => expect(mocks.playAudioBlob).toHaveBeenCalledOnce());
      expect(mocks.playAudioBlob.mock.calls[0][4]).toMatchObject({ offsetMs: 600 });
    });
  });
});
