import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useVoiceConversation, type VoiceConversationOptions } from "./use-voice-conversation";

// The real capture hook, microphone module and conversation state machine. Only
// the Android recorder and the recognition service are stand-ins.
const { transcribe, createVad } = vi.hoisted(() => ({ transcribe: vi.fn(), createVad: vi.fn() }));
vi.mock("@ricky0123/vad-web", () => ({ MicVAD: { new: createVad } }));
vi.mock("@/byok/providers", () => ({ availableService: () => true }));
vi.mock("@/byok/services", () => ({ getServiceStatus: () => ({ detail: "configured" }) }));
vi.mock("@/api/voice-routing", () => ({
  getVoiceRouting: vi.fn(async () => ({ asr: "cloud", cloudAsrAvailable: true, cloudAsrDetail: "" })),
  markPrivateAsrFailed: vi.fn(),
}));
vi.mock("@/api/cloud-asr", () => ({ transcribeCloudSpeech: transcribe }));
vi.mock("@/api/client", () => ({ buildApiHeaders: () => ({}), ensureSelectedProfileId: async () => "profile" }));
vi.mock("@/runtime/ui-protocol-send", () => ({ sendMessage: vi.fn(), admitVoiceMessage: vi.fn(), commitAdmittedVoiceMessage: vi.fn(), interruptActiveTurn: vi.fn() }));
vi.mock("@/runtime/ui-protocol-runtime", () => ({ getActiveBridge: () => ({ getConnectionState: () => "connected" }) }));

const ok = JSON.stringify({ ok: true });
const emit = (detail: object) => window.dispatchEvent(new CustomEvent("octos-native-audio", { detail }));
const answerAfter = (ms: number, result: { status: "speech" | "no_speech"; transcript: string }) =>
  () => new Promise((resolve) => { setTimeout(() => resolve(result), ms); });
/** A recorder whose every start delivers a recording after `ms`, as a stub input's noise does. */
const noiseEvery = (ms: number) => () => {
  setTimeout(() => { emit({ type: "speech-start" }); emit({ type: "utterance", wavBase64: btoa("RIFF") }); }, ms);
  return ok;
};
const noisy = noiseEvery(500);

function openVoice(startRecorder: () => string, options: VoiceConversationOptions = {}) {
  const startVoiceCapture = vi.fn(startRecorder), stopVoiceCapture = vi.fn();
  window.OctosNativeAudio = { hasMicrophonePermission: () => true, requestMicrophonePermission: () => {}, startVoiceCapture, stopVoiceCapture };
  const states: string[] = [];
  const view = renderHook(() => {
    const voice = useVoiceConversation("session", undefined, undefined, { onAdmittedSpeech: async () => true, playReplyAudio: false, ...options });
    const now = voice.answering ? `${voice.state} (answering)` : voice.state;
    if (states.at(-1) !== now) states.push(now);
    return voice;
  });
  // One act per step: React renders at the end of an act, and every state in between counts here.
  const wait = async (ms: number) => { for (let at = 0; at < ms; at += 100) await act(async () => { await vi.advanceTimersByTimeAsync(100); }); };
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
    expect(voice.states).not.toContain("thinking (answering)");
    expect(voice.result.current.microphoneFailed).toBe(true);
    expect(voice.result.current.error).toContain("麦克风一直没有收到说话声");
    voice.unmount();
  });

  it("gives up on continuous noise that fills every 20-second recording", async () => {
    // Android ends a recording at 20 s, so four of them never fall inside 30 s.
    const voice = openVoice(noiseEvery(20_000));
    await voice.wait(200_000);
    expect(transcribe).toHaveBeenCalledTimes(4);
    expect(voice.result.current).toMatchObject({ state: "error", microphoneFailed: true });
    voice.unmount();
  });

  it("starts the count again at recognized words, meant for the application or not", async () => {
    let round = 0;
    const heard = ["", "", "", "把电视关小一点", "", "", "", "嗯。"];
    transcribe.mockImplementation(async () => { const transcript = heard[round++]!; return { status: transcript ? "speech" : "no_speech", transcript }; });
    const voice = openVoice(noiseEvery(15_000), { onAdmittedSpeech: async () => "ignored", allowHesitationAdmission: true });
    await voice.wait(110_000);
    expect(voice.result.current).toMatchObject({ state: "listening", microphoneFailed: false });
    // A hesitation is what noise is often heard as: the fourth in a row without a word.
    await voice.wait(20_000);
    expect(round).toBe(8);
    expect(voice.result.current).toMatchObject({ state: "error", microphoneFailed: true });
    voice.unmount();
  });

  it("does not say it is answering while the application decides, nor when it ignores the words", async () => {
    transcribe.mockImplementation(answerAfter(300, { status: "speech", transcript: "这一步为什么" }));
    let decide!: (answer: "ignored") => void;
    const voice = openVoice(noisy, { onAdmittedSpeech: () => new Promise((resolve) => { decide = resolve; }) });
    await voice.wait(1_500);
    expect(voice.states.at(-1)).toBe("thinking");
    await act(async () => decide("ignored"));
    await voice.wait(300);
    expect(voice.states).toEqual(["idle", "starting", "listening", "thinking", "listening"]);
    voice.unmount();
  });

  it("says it is answering once recognized words are sent to the teacher", async () => {
    transcribe.mockImplementation(answerAfter(300, { status: "speech", transcript: "这一步为什么" }));
    const voice = openVoice(noisy, { onAdmittedSpeech: undefined });
    await voice.wait(1_500);
    expect(voice.states).toEqual(["idle", "starting", "listening", "thinking", "thinking (answering)"]);
    voice.unmount();
  });

  it("in a browser, restarts the microphone after an empty recording without a word of answering", async () => {
    transcribe.mockImplementation(answerAfter(300, { status: "no_speech", transcript: "" }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("")));
    createVad.mockImplementation(async (options: { onSpeechEnd: (audio: Float32Array) => void }) => {
      await new Promise((resolve) => { setTimeout(resolve, 700); }); // Loading the speech detector takes a while.
      return { start: async () => { setTimeout(() => options.onSpeechEnd(new Float32Array(16)), 500); }, pause: async () => {}, destroy: async () => {}, setOptions: () => {} };
    });
    const voice = openVoice(() => ok);
    act(() => voice.result.current.stop());
    delete window.OctosNativeAudio;
    act(() => { void voice.result.current.start(); });
    await voice.wait(4_000);
    expect(createVad.mock.calls.length).toBeGreaterThan(1);
    expect(voice.states).toContain("thinking");
    expect(voice.states.join()).not.toContain("answering");
    voice.unmount();
    vi.unstubAllGlobals();
  });

  it("ends every failed start the same way, however often the same failure returns", async () => {
    const voice = openVoice(() => JSON.stringify({ ok: false, code: "start_failed", error: "AudioRecord" }));
    await voice.wait(1_000);
    for (let attempt = 2; attempt <= 3; attempt += 1) {
      act(() => voice.result.current.stop());
      act(() => { void voice.result.current.start(); });
      expect(voice.result.current.state).toBe("starting");
      await voice.wait(1_000);
      expect(voice.startVoiceCapture).toHaveBeenCalledTimes(attempt);
      expect(voice.result.current).toMatchObject({ state: "error", microphoneFailed: true, startupDetail: null });
      expect(voice.result.current.error).toContain("麦克风打不开");
    }
    voice.unmount();
  });

  it("counts words the application ignored as noise too", async () => {
    transcribe.mockImplementation(answerAfter(100, { status: "speech", transcript: "谢谢观看" }));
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
