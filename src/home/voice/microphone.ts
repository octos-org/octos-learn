import { tr } from "@/i18n";
import { describeNativeCaptureFailure } from "./capture-errors";
// Keep the microphone constraints shared by Silero VAD and the private-ASR
// adapter. The browser owns acoustic processing; the same physical capture is
// cloned for VAD while Agora publishes the original track.
export const MIC_CONSTRAINTS_WITH_ALL_SYSTEM_AEC = {
  channelCount: 1,
  echoCancellation: "all",
  autoGainControl: true,
  noiseSuppression: true,
} as unknown as MediaTrackConstraints;

const MIC_CONSTRAINTS_WITH_BOOLEAN_AEC: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  autoGainControl: true,
  noiseSuppression: true,
};

type AndroidAudioBridge = {
  hasMicrophonePermission?: () => boolean;
  requestMicrophonePermission?: () => void;
  describeInputDevices?: () => string;
  prepareForVoiceCapture?: () => string;
  startVoiceCapture?: () => string;
  stopVoiceCapture?: () => void;
  startPrivateAsr?: (
    appId: string,
    channel: string,
    token: string,
    uid: number,
  ) => string;
  setPrivateAsrListening?: (listening: boolean) => string;
  stopPrivateAsr?: () => void;
  describePrivateAsr?: () => string;
};

declare global {
  interface Window {
    OctosNativeAudio?: AndroidAudioBridge;
  }
}

function nativeAudioBridge(): AndroidAudioBridge | undefined {
  return typeof window === "undefined" ? undefined : window.OctosNativeAudio;
}

export const NATIVE_AUDIO_EVENT = "octos-native-audio";
export const NATIVE_MICROPHONE_PERMISSION_EVENT = "octos-native-microphone-permission";
let microphonePermissionPending: Promise<void> | null = null;

/** AudioRecord bypasses getUserMedia, so it must request Android permission itself. */
export function ensureNativeMicrophonePermission(): Promise<void> {
  const bridge = nativeAudioBridge();
  if (!bridge?.requestMicrophonePermission || bridge.hasMicrophonePermission?.()) {
    return Promise.resolve();
  }
  if (microphonePermissionPending) return microphonePermissionPending;
  const request = new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      window.removeEventListener(NATIVE_MICROPHONE_PERMISSION_EVENT, onResult);
      if (error) reject(error);
      else resolve();
    };
    const onResult = (event: Event) => {
      const { granted } = (event as CustomEvent<{ granted: boolean }>).detail;
      finish(granted ? undefined : new Error(tr("请在系统权限中允许 Octos Learn 使用麦克风")));
    };
    const timer = setTimeout(() => finish(new Error(tr("麦克风授权等待超时，请重试"))), 120_000);
    window.addEventListener(NATIVE_MICROPHONE_PERMISSION_EVENT, onResult);
    try {
      bridge.requestMicrophonePermission!();
    } catch (error) {
      finish(new Error(microphoneErrorMessage(error)));
    }
  });
  const pending = request.finally(() => {
    if (microphonePermissionPending === pending) microphonePermissionPending = null;
  });
  microphonePermissionPending = pending;
  return pending;
}

export interface NativeAudioEventDetail {
  type:
    | "speech-start"
    | "utterance"
    | "misfire"
    | "error"
    | "private-asr-error";
  sampleRate?: number;
  device?: string;
  /** For "error": a NativeCaptureFailure. */
  code?: string;
  message?: string;
  wavBase64?: string;
}

interface NativeCaptureResult {
  ok?: boolean;
  /** When not ok: a NativeCaptureFailure. */
  code?: string;
  error?: string;
  device?: string;
  sampleRate?: number;
}

export interface NativePrivateAsrCredentials {
  appId: string;
  channel: string;
  token: string;
  uid: number;
}

export interface NativePrivateAsrResult {
  ok?: boolean;
  error?: string;
  state?: string;
  joined?: boolean;
  listening?: boolean;
  framesPushed?: number;
}

export function nativeAudioCaptureAvailable(): boolean {
  const bridge = nativeAudioBridge();
  return typeof bridge?.startVoiceCapture === "function"
    && typeof bridge.stopVoiceCapture === "function";
}

export function nativePrivateAsrAvailable(): boolean {
  const bridge = nativeAudioBridge();
  return typeof bridge?.startPrivateAsr === "function"
    && typeof bridge.setPrivateAsrListening === "function"
    && typeof bridge.stopPrivateAsr === "function";
}

function parseNativePrivateAsrResult(raw: string): NativePrivateAsrResult {
  try {
    const result = JSON.parse(raw) as NativePrivateAsrResult;
    return result.ok
      ? result
      : {
          ...result,
          ok: false,
          error: result.error || tr("Android Agora 原生音频不可用"),
        };
  } catch (error) {
    return { ok: false, error: microphoneErrorMessage(error) };
  }
}

export function startNativePrivateAsr(
  credentials: NativePrivateAsrCredentials,
): NativePrivateAsrResult {
  const bridge = nativeAudioBridge();
  if (!nativePrivateAsrAvailable() || !bridge?.startPrivateAsr) {
    return { ok: false, error: tr("Android Agora 原生音频接口不可用") };
  }
  try {
    return parseNativePrivateAsrResult(bridge.startPrivateAsr(
      credentials.appId,
      credentials.channel,
      credentials.token,
      credentials.uid,
    ));
  } catch (error) {
    return { ok: false, error: microphoneErrorMessage(error) };
  }
}

export function setNativePrivateAsrListening(
  listening: boolean,
): NativePrivateAsrResult {
  const bridge = nativeAudioBridge();
  if (!nativePrivateAsrAvailable() || !bridge?.setPrivateAsrListening) {
    return { ok: false, error: tr("Android Agora 原生音频接口不可用") };
  }
  try {
    return parseNativePrivateAsrResult(
      bridge.setPrivateAsrListening(listening),
    );
  } catch (error) {
    return { ok: false, error: microphoneErrorMessage(error) };
  }
}

export function stopNativePrivateAsr(): void {
  try {
    nativeAudioBridge()?.stopPrivateAsr?.();
  } catch {
    // The Activity or native RTC engine may already be shutting down.
  }
}

/** Throws when Android lists no input that could be a microphone. */
export function prepareNativeAudioCapture(): void {
  const raw = nativeAudioBridge()?.prepareForVoiceCapture?.();
  let microphone: unknown;
  try {
    microphone = (JSON.parse(raw ?? "") as { microphone?: unknown } | null)?.microphone;
  } catch {
    return; // An unreadable device list proves nothing; starting the recorder decides.
  }
  if (microphone === false) throw new Error(describeNativeCaptureFailure("no_microphone", undefined));
}

export function startNativeAudioCapture(): NativeCaptureResult {
  const bridge = nativeAudioBridge();
  if (!bridge?.startVoiceCapture) {
    return { ok: false, error: tr("Android 原生麦克风接口不可用") };
  }
  try {
    const raw = bridge.startVoiceCapture();
    const result = JSON.parse(raw) as NativeCaptureResult;
    return result.ok
      ? result
      : { ...result, ok: false, error: describeNativeCaptureFailure(result.code, result.error) };
  } catch (error) {
    return { ok: false, error: microphoneErrorMessage(error) };
  }
}

export function stopNativeAudioCapture(): void {
  try {
    nativeAudioBridge()?.stopVoiceCapture?.();
  } catch {
    // Android may already be tearing down the Activity or disconnected input.
  }
}

export function decodeNativeWav(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function microphoneErrorMessage(error: unknown): string {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

async function applyCompatibleAcousticProcessing(stream: MediaStream): Promise<void> {
  const track = stream.getAudioTracks?.()[0];
  if (!track || typeof track.applyConstraints !== "function") return;
  try {
    await track.applyConstraints(MIC_CONSTRAINTS_WITH_BOOLEAN_AEC);
  } catch {
    // Opening a real input is more important than optional acoustic processing
    // on Android 8 vendor WebViews. The browser's audio:true defaults remain in
    // effect when these best-effort constraints are unsupported.
  }
}

async function enumerateAudioInputs(): Promise<MediaDeviceInfo[]> {
  if (typeof navigator.mediaDevices.enumerateDevices !== "function") return [];
  try {
    return (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .sort((left, right) => {
        const leftUsb = /usb|camera|webcam/i.test(left.label) ? 1 : 0;
        const rightUsb = /usb|camera|webcam/i.test(right.label) ? 1 : 0;
        return rightUsb - leftUsb;
      });
  } catch {
    return [];
  }
}

async function openMicrophone(audio: boolean | MediaTrackConstraints): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio });
}

let nativeStreamInstance: { stream: MediaStream; ctx: AudioContext } | null = null;

/** Null when this WebView cannot bridge the recorder. Throws when the recorder has no microphone. */
export function getNativeBridgedMicStream(): MediaStream | null {
  if (typeof window === "undefined") return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  if (
    nativeStreamInstance &&
    nativeStreamInstance.stream.getAudioTracks().some((track) => track.readyState === "live")
  ) {
    if (nativeStreamInstance.ctx.state === "suspended") {
      void nativeStreamInstance.ctx.resume();
    }
    return nativeStreamInstance.stream;
  }

  let failure: string | undefined;
  try {
    const ctx = new AudioContextClass({ sampleRate: 16000 });
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    if (typeof ctx.createMediaStreamDestination !== "function") return null;
    const destination = ctx.createMediaStreamDestination();
    let nextPlayTime = 0;

    (window as unknown as {
      __octosFeedPcm?: (base64Chunk: string, sampleRate: number) => void;
    }).__octosFeedPcm = (base64Chunk: string, sampleRate: number) => {
      try {
        if (ctx.state === "suspended") {
          void ctx.resume();
        }
        const binary = atob(base64Chunk);
        const len = binary.length / 2;
        const floatData = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          const low = binary.charCodeAt(i * 2);
          const high = binary.charCodeAt(i * 2 + 1);
          let s = (high << 8) | low;
          if (s >= 0x8000) s -= 0x10000;
          floatData[i] = s / 32768.0;
        }
        const audioBuf = ctx.createBuffer(1, len, sampleRate || 16000);
        audioBuf.copyToChannel(floatData, 0);

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.connect(destination);

        const now = ctx.currentTime;
        if (nextPlayTime < now || nextPlayTime > now + 0.2) {
          nextPlayTime = now;
        }
        src.start(nextPlayTime);
        nextPlayTime += audioBuf.duration;
      } catch (err) {
        console.warn("[voice] failed feeding native PCM chunk", err);
      }
    };

    const stream = destination.stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      const origStop = track.stop.bind(track);
      track.stop = () => {
        origStop();
        delete (window as unknown as { __octosFeedPcm?: unknown }).__octosFeedPcm;
        ctx.close().catch(() => undefined);
        if (nativeStreamInstance?.stream === stream) {
          nativeStreamInstance = null;
        }
      };
    }

    // A stream without a recorder behind it would look live and stay silent.
    const started = startNativeAudioCapture();
    if (started.ok) {
      nativeStreamInstance = { stream, ctx };
      return stream;
    }
    failure = started.error;
    track?.stop();
  } catch (err) {
    console.warn("[voice] failed creating native bridged mic stream", err);
    return null;
  }
  throw new Error(failure);
}

export async function getEchoCancelledMicStream(): Promise<MediaStream> {
  if (nativeAudioCaptureAvailable()) {
    await ensureNativeMicrophonePermission();
    const bridged = getNativeBridgedMicStream();
    if (bridged) return bridged;
  }
  const bridge = nativeAudioBridge();
  if (!bridge) {
    return openMicrophone(MIC_CONSTRAINTS_WITH_ALL_SYSTEM_AEC);
  }

  // Android 8 vendor WebViews can report a valid USB microphone yet fail to
  // create the source when given newer ConstrainDOMString values such as
  // echoCancellation: "all". Acquire the system-selected source with the
  // oldest, most compatible request first, then apply processing if supported.
  let lastError: unknown;
  try {
    const stream = await openMicrophone(true);
    await applyCompatibleAcousticProcessing(stream);
    return stream;
  } catch (error) {
    lastError = error;
  }

  let androidDevices = "";
  try {
    androidDevices = bridge.prepareForVoiceCapture?.()
      ?? bridge.describeInputDevices?.()
      ?? "";
  } catch {
    // A broken vendor bridge must not prevent WebView-only fallbacks.
  }
  await new Promise((resolve) => setTimeout(resolve, 120));

  const inputs = await enumerateAudioInputs();
  for (const input of inputs) {
    if (!input.deviceId) continue;
    try {
      const stream = await openMicrophone({
        deviceId: { exact: input.deviceId },
      });
      await applyCompatibleAcousticProcessing(stream);
      return stream;
    } catch (error) {
      lastError = error;
    }
  }

  for (const constraints of [MIC_CONSTRAINTS_WITH_BOOLEAN_AEC, true] as const) {
    try {
      const stream = await openMicrophone(constraints);
      await applyCompatibleAcousticProcessing(stream);
      return stream;
    } catch (error) {
      lastError = error;
    }
  }

  const webviewDevices = inputs.length > 0
    ? inputs.map((input) => input.label || tr("未命名输入设备")).join("、")
    : tr("WebView 未列出音频输入");
  const nativeDetail = androidDevices
    ? tr("；Android 设备：{{v0}}", { v0: androidDevices })
    : "";
  throw new Error(
    tr("无法启动麦克风（{{v0}}）；WebView 设备：{{v1}}{{v2}}", { v0: microphoneErrorMessage(lastError), v1: webviewDevices, v2: nativeDetail }),
  );
}
