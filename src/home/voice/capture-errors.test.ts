import { describe, expect, it } from "vitest";
import { describeCameraError, describeCaptureError } from "./capture-errors";
describe("capture failure guidance", () => {
  it("distinguishes denied permission from missing or busy input devices", () => {
    expect(describeCaptureError(new DOMException("denied", "NotAllowedError"))).toContain("麦克风权限没有打开");
    expect(describeCaptureError(new DOMException("none", "NotFoundError"))).toContain("没有找到麦克风");
    expect(describeCaptureError(new DOMException("busy", "NotReadableError"))).toContain("其他应用");
  });
  it("does not mislabel an ONNX/runtime failure as a permission error", () => {
    const value = describeCaptureError(new Error("Failed to fetch /vad/silero_vad_v5.onnx"));
    expect(value).toContain("silero_vad_v5.onnx");
    expect(value).not.toContain("权限");
  });
  it("tells a missing camera from a blocked or busy one", () => {
    expect(describeCameraError(new DOMException("none", "NotFoundError"))).toContain("没有找到摄像头");
    expect(describeCameraError(new DOMException("denied", "NotAllowedError"))).toContain("摄像头权限没有打开");
    expect(describeCameraError(new DOMException("busy", "NotReadableError"))).toContain("摄像头打不开");
  });
});
