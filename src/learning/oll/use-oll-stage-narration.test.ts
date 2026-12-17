import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOllNarrationTts } from "./use-oll-narration-tts";
import { useOllStageNarration } from "./use-oll-stage-narration";

const mocks = vi.hoisted(() => ({ playAudioBlob: vi.fn(), stopAudio: vi.fn(), synthesizeSpeech: vi.fn() }));
vi.mock("@/api/voice", () => ({ synthesizeSpeech: mocks.synthesizeSpeech, synthesizeCloudSpeech: mocks.synthesizeSpeech }));
vi.mock("@/api/voice-routing", () => ({
  getVoiceRouting: vi.fn(async () => ({ tts: "backend" })),
  peekVoiceRouting: vi.fn(() => ({ tts: "backend" })),
  markPrivateTtsFailed: vi.fn(),
}));
vi.mock("@/home/voice/private-tts", () => ({ playPrivateSpeech: vi.fn() }));
vi.mock("@/home/voice/audio-playback", () => ({ playAudioBlob: mocks.playAudioBlob, stopAudio: mocks.stopAudio }));

function fakeRuntime(seekGeneration: number, offsetMs: number, speechDone = false) {
  return {
    seekGeneration, speechDone,
    startNarration: vi.fn(), completeNarration: vi.fn(), attachMediaClock: vi.fn(),
    readSpeechOffsetMs: vi.fn(() => offsetMs),
  };
}

/** A lesson page as the workspace and the Teach pages wire it: the adapter's fields passed to the narration hook. */
function usePage(runtime: ReturnType<typeof fakeRuntime>) {
  const stage = useOllStageNarration(runtime);
  return useOllNarrationTts({
    enabled: true, playing: !stage.speechDone, text: "Watch the bar grow.", narrationId: "beat-grow",
    onPlaybackStart: stage.onPlaybackStart, onPlaybackComplete: stage.onPlaybackComplete,
    playbackKey: stage.playbackKey, readStartOffsetMs: stage.readStartOffsetMs, onStageClock: stage.onStageClock,
  });
}

describe("useOllStageNarration (North Star M2: one adapter for every lesson page)", () => {
  beforeEach(() => {
    mocks.playAudioBlob.mockReset();
    mocks.synthesizeSpeech.mockReset();
    mocks.synthesizeSpeech.mockResolvedValue(new Blob(["audio"], { type: "audio/wav" }));
  });

  it("asks for the clip from where the stage stands, attaches its clock, and reports its start and end with the request it was for", async () => {
    let ended: (() => void) | undefined;
    const clock = { read: () => ({ positionMs: 1500, durationMs: 4000 }) };
    mocks.playAudioBlob.mockImplementation(async (_blob: Blob, onEnded: () => void, _signal: AbortSignal, onClock: (value: typeof clock) => void, start?: { offsetMs: number; onStarted?: (ms: number) => void }) => {
      ended = onEnded;
      onClock(clock);
      start?.onStarted?.(start.offsetMs);
      return true;
    });
    const runtime = fakeRuntime(7, 1500);
    renderHook(() => usePage(runtime));
    await waitFor(() => expect(runtime.startNarration).toHaveBeenCalledWith("beat-grow", { generation: 7, offsetMs: 1500 }));
    expect(mocks.playAudioBlob.mock.calls[0][4]).toMatchObject({ offsetMs: 1500 });
    expect(runtime.attachMediaClock).toHaveBeenCalledWith("beat-grow", 7, clock);
    ended?.();
    await waitFor(() => expect(runtime.completeNarration).toHaveBeenCalledWith("beat-grow", 7));
  });

  it("a clip that could only start from 0 says so: the stage rewinds its speech phase with it", async () => {
    mocks.playAudioBlob.mockImplementation(async (_blob: Blob, _ended: () => void, _signal: AbortSignal, _clock: unknown, start?: { onStarted?: (ms: number) => void }) => {
      start?.onStarted?.(0);
      return true;
    });
    const runtime = fakeRuntime(2, 3000);
    renderHook(() => usePage(runtime));
    await waitFor(() => expect(runtime.startNarration).toHaveBeenCalledWith("beat-grow", { generation: 2, offsetMs: 0 }));
  });

  it("a clip that has ended is not played again (an animation may run on past the voice)", async () => {
    mocks.playAudioBlob.mockResolvedValue(true);
    const runtime = fakeRuntime(3, 2000, true);
    renderHook(() => usePage(runtime));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.playAudioBlob).not.toHaveBeenCalled();
    expect(runtime.startNarration).not.toHaveBeenCalled();
  });
});
