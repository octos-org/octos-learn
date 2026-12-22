import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useVoiceConversation, type VoiceConversationOptions } from "./use-voice-conversation";

// The real capture hook, microphone module and conversation state machine. Only
// the Android recorder and the recognition service are stand-ins.
const { transcribe } = vi.hoisted(() => ({ transcribe: vi.fn() }));
vi.mock("@ricky0123/vad-web", () => ({ MicVAD: { new: vi.fn() } }));
vi.mock("@/byok/providers", () => ({ availableService: () => true }));
vi.mock("@/byok/services", () => ({ getServiceStatus: () => ({ detail: "configured" }) }));
vi.mock("@/api/voice-routing", () => ({
  getVoiceRouting: vi.fn(async () => ({ asr: "cloud", cloudAsrAvailable: true, cloudAsrDetail: "" })),
  markPrivateAsrFailed: vi.fn(),
}));
vi.mock("@/api/cloud-asr", () => ({ transcribeCloudSpeech: transcribe }));
vi.mock("@/api/client", () => ({ buildApiHeaders: () => ({}), ensureSelectedProfileId: async () => "profile" }));
vi.mock("@/runtime/ui-protocol-runtime", () => ({ getActiveBridge: () => ({ getConnectionState: () => "connected" }) }));

const ok = JSON.stringify({ ok: true });
const emit = (detail: object) => window.dispatchEvent(new CustomEvent("octos-native-audio", { detail }));
const answerAfter = (ms: number, result: { status: "speech" | "no_speech"; transcript: string }) =>
  () => new Promise((resolve) => { setTimeout(() => resolve(result), ms); });
/** A recorder whose every start soon delivers a recording, as a stub input's noise does. */
const noisy = () => {
  setTimeout(() => { emit({ type: "speech-start" }); emit({ type: "utterance", wavBase64: btoa("RIFF") }); }, 500);
  return ok;
};

function openVoice(startRecorder: () => string, options: VoiceConversationOptions = {}) {
  const startVoiceCapture = vi.fn(startRecorder), stopVoiceCapture = vi.fn();
  window.OctosNativeAudio = { hasMicrophonePermission: () => true, requestMicrophonePermission: () => {}, startVoiceCapture, stopVoiceCapture };
  const states: string[] = [];
  const view = renderHook(() => {
    const voice = useVoiceConversation("session", undefined, undefined, { onAdmittedSpeech: async () => true, playReplyAudio: false, ...options });
    const now = voice.recognizing ? `${voice.state} (recognizing)` : voice.state;
    if (states.at(-1) !== now) states.push(now);
    return voice;
  });
  const wait = (ms: number) => act(async () => { for (let at = 0; at < ms; at += 100) await vi.advanceTimersByTimeAsync(100); });
  act(() => { void view.result.current.start(); });
  return { ...view, states, wait, startVoiceCapture, stopVoiceCapture };
}

describe("voice without a working microphone", () => {
  beforeEach(() => { vi.useFakeTimers(); transcribe.mockImplementation(answerAfter(400, { status: "no_speech", transcript: "" })); });
  afterEach(() => { vi.useRealTimers(); transcribe.mockReset(); delete window.OctosNativeAudio; });

  it("stops with a clear message when Android has no microphone", async () => {
    const voice = openVoice(() => JSON.stringify({ ok: false, code: "no_microphone", error: "AudioRecord 16000Hz/source-6" }));
    await voice.wait(20_000);
    expect(voice.states).toEqual(["idle", "starting", "error"]);
    expect(voice.startVoiceCapture).toHaveBeenCalledOnce();
    expect(voice.result.current).toMatchObject({ microphoneFailed: true, error: "没有找到麦克风。请接上麦克风后再试。" });
    voice.unmount();
  });

  it("gives up on a recorder that only delivers noise instead of recognizing it for ever", async () => {
    const voice = openVoice(noisy);
    await voice.wait(60_000);
    // Before: listening and thinking alternated without end, each round a paid request.
    expect(transcribe).toHaveBeenCalledTimes(4);
    expect(voice.startVoiceCapture).toHaveBeenCalledTimes(4);
    expect(voice.states.at(-1)).toBe("error");
    expect(voice.states).not.toContain("thinking");
    expect(voice.result.current.microphoneFailed).toBe(true);
    expect(voice.result.current.error).toContain("麦克风一直没有收到说话声");
    voice.unmount();
  });

  it("counts words the application ignored as noise too", async () => {
    transcribe.mockImplementation(answerAfter(100, { status: "speech", transcript: "嗯嗯" }));
    const onAdmittedSpeech = vi.fn(async () => "ignored" as const);
    const voice = openVoice(noisy, { onAdmittedSpeech, allowHesitationAdmission: true });
    await voice.wait(60_000);
    expect(onAdmittedSpeech).toHaveBeenCalledTimes(4);
    expect(voice.result.current.state).toBe("error");
    voice.unmount();
  });

  it("keeps listening through noise when the learner also speaks", async () => {
    let round = 0;
    transcribe.mockImplementation(async () => (round += 1) % 3 === 0 ? { status: "speech", transcript: "请讲解这个公式" } : { status: "no_speech", transcript: "" });
    const voice = openVoice(noisy);
    await voice.wait(15_000);
    expect(round).toBeGreaterThan(8);
    expect(voice.result.current).toMatchObject({ state: "listening", microphoneFailed: false, error: null });
    voice.unmount();
  });

  it.each([
    ["disconnected", "麦克风已断开"],
    ["no_signal", "麦克风没有声音"],
  ])("stops the recorder when it reports %s", async (code, message) => {
    const voice = openVoice(() => { setTimeout(() => emit({ type: "error", code, message: "raw" }), 200); return ok; });
    await voice.wait(20_000);
    expect(voice.states).toEqual(["idle", "starting", "listening", "error"]);
    expect(voice.stopVoiceCapture).toHaveBeenCalled();
    expect(voice.result.current.error).toContain(message);
    voice.unmount();
  });

  it("tries again, without the old message, once a microphone is there", async () => {
    let connected = false;
    const voice = openVoice(() => connected ? ok : JSON.stringify({ ok: false, code: "no_microphone" }));
    await voice.wait(1_000);
    act(() => voice.result.current.stop());
    expect(voice.result.current.error).toContain("没有找到麦克风");
    connected = true;
    act(() => { void voice.result.current.start(); });
    await voice.wait(1_000);
    expect(voice.result.current).toMatchObject({ state: "listening", microphoneFailed: false, error: null });
    voice.unmount();
  });
});
