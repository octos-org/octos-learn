import { tr } from "@/i18n";

/** Why the Android recorder has no usable sound. Set by NativeAudioBridge. */
export type NativeCaptureFailure =
  | "no_microphone"
  | "permission"
  | "start_failed"
  | "disconnected"
  | "no_signal";

const noMicrophone = () => tr("没有找到麦克风。请接上麦克风后再试。");
const microphoneBlocked = () => tr("麦克风权限没有打开。请在系统或浏览器设置里允许使用麦克风后再试。");
const microphoneBusy = () => tr("麦克风打不开。请检查它是否正被其他应用使用，或重新插拔后再试。");
/** Sound keeps arriving, but none of it is speech. */
export const onlyNoiseMessage = () => tr("麦克风一直没有收到说话声，语音已停止。请检查麦克风是否接好后再试。");

/** A device's own message is kept only when the failure is not one we can explain. */
export function describeNativeCaptureFailure(code: string | undefined, detail: string | undefined): string {
  switch (code as NativeCaptureFailure | undefined) {
    case "no_microphone": return noMicrophone();
    case "permission": return microphoneBlocked();
    case "start_failed": return microphoneBusy();
    case "disconnected": return tr("麦克风已断开。请重新接上后再试。");
    case "no_signal": return tr("麦克风没有声音。请检查它是否接好或被静音后再试。");
    default: return detail || tr("Android 原生麦克风无法启动");
  }
}

function errorName(error: unknown): string {
  const name = error !== null && typeof error === "object" ? (error as { name?: unknown }).name : undefined;
  return typeof name === "string" ? name : "";
}
const blocked = (name: string) => name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError";
const missing = (name: string) => name === "NotFoundError" || name === "DevicesNotFoundError";
const busy = (name: string) => name === "NotReadableError" || name === "TrackStartError" || name === "AbortError";

/** Capture failures are local-device/runtime failures, not supplier authentication. */
export function describeCaptureError(error: unknown): string {
  const name = errorName(error);
  const detail = error !== null && typeof error === "object" ? (error as { message?: unknown }).message : undefined;
  const message = typeof detail === "string" ? detail : String(error);
  if (blocked(name)) return microphoneBlocked();
  if (missing(name)) return noMicrophone();
  if (busy(name)) return microphoneBusy();
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") return tr("这个麦克风不支持所需的录音设置，请换一个麦克风。");
  return tr("语音录音无法启动：{{v0}}", { v0: message || tr("未知的设备或音频错误") });
}

/** What to tell the learner when the camera button cannot open a camera. */
export function describeCameraError(error: unknown): string {
  const name = errorName(error);
  if (blocked(name)) return tr("摄像头权限没有打开。请在系统或浏览器设置里允许使用摄像头后再试。");
  if (missing(name)) return tr("没有找到摄像头。请接上摄像头后再试。");
  return tr("摄像头打不开。请检查它是否正被其他应用使用，或重新插拔后再试。");
}
export const cameraDisconnectedMessage = () => tr("摄像头已断开。请重新接上后再试。");
