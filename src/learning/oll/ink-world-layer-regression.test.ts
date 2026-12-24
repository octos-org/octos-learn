import { describe, expect, it, vi } from "vitest";
import { InkRuntime } from "octos-lesson-language/ink-runtime";
import type { CameraSnapshot, CameraState } from "octos-lesson-language/web-runtime";

type RuntimeHarness = {
  options: { viewport: HTMLElement; deferHiddenEditorRender?: () => boolean };
  activePointers: Set<number>;
  modeValue: string;
  nativeInkBridge?: object;
  camera: CameraState;
  syncEditorCamera: (camera: CameraState) => void;
  editor: {
    display: { setDevicePixelRatio: ReturnType<typeof vi.fn> };
    queueRerender: ReturnType<typeof vi.fn>;
  };
  editorCamera: CameraState;
  appliedPixelRatio?: number;
  resetEditorViewport: ReturnType<typeof vi.fn>;
  syncNativeInkCapture: ReturnType<typeof vi.fn>;
};

const runtimeMethods = InkRuntime.prototype as unknown as {
  updateWorldLayer: (this: RuntimeHarness, snapshot: CameraSnapshot) => void;
  syncEditorCamera: RuntimeHarness["syncEditorCamera"];
};

function update(runtime: RuntimeHarness, camera: CameraState, settled = false) {
  const frame = { camera, settled, viewport: new DOMRect(0, 0, 960, 540) };
  runtimeMethods.updateWorldLayer.call(runtime, frame);
  return frame;
}

function createHarness(editorCamera: CameraState): RuntimeHarness {
  const viewport = document.createElement("div");
  return {
    options: { viewport },
    activePointers: new Set(),
    modeValue: "draw",
    camera: editorCamera,
    syncEditorCamera: runtimeMethods.syncEditorCamera,
    editor: {
      display: { setDevicePixelRatio: vi.fn() },
      queueRerender: vi.fn(async () => undefined),
    },
    editorCamera,
    resetEditorViewport: vi.fn(function (this: RuntimeHarness) { this.editorCamera = this.camera; }),
    syncNativeInkCapture: vi.fn(),
  };
}

describe("ink camera synchronization", () => {
  it("keeps native capture live while coalescing hidden draw renders", () => {
    const runtime = createHarness({ panX: 0, panY: 0, scale: 1 });
    runtime.options.deferHiddenEditorRender = () => true;
    runtime.nativeInkBridge = {};
    for (let frame = 1; frame <= 40; frame++) {
      const snapshot = update(runtime, { panX: frame * 15, panY: 0, scale: 1 });
      expect(runtime.syncNativeInkCapture.mock.calls.at(-1)![0]).toBe(snapshot);
    }
    expect(runtime.syncNativeInkCapture).toHaveBeenCalledTimes(40);
    expect(runtime.editor.queueRerender).not.toHaveBeenCalled();
    update(runtime, runtime.camera, true);
    expect(runtime.editorCamera.panX).toBe(600);
    expect(runtime.editor.queueRerender).toHaveBeenCalledOnce();
  });

  it.each(["select", "erase", "draw"])("keeps visible %s feedback live", (mode) => {
    const runtime = createHarness({ panX: 0, panY: 0, scale: 1 });
    runtime.options.deferHiddenEditorRender = () => true;
    runtime.modeValue = mode;
    if (mode !== "draw") runtime.nativeInkBridge = {};
    update(runtime, { panX: 15, panY: 0, scale: 1 });
    expect(runtime.editor.queueRerender).toHaveBeenCalledOnce();
  });

  it("redraws a fixed drawing surface at the board camera while panning", () => {
    const runtime = createHarness({ panX: 80, panY: 60, scale: 1 });

    update(runtime, { panX: -100, panY: -60, scale: 1 });

    expect(runtime.editorCamera).toEqual({ panX: -100, panY: -60, scale: 1 });
    expect(runtime.resetEditorViewport).toHaveBeenCalledOnce();
    expect(runtime.editor.queueRerender).toHaveBeenCalledOnce();
  });

  it("redraws at the zoom camera and screen DPR", () => {
    const runtime = createHarness({ panX: 80, panY: 60, scale: 1 });

    update(runtime, { panX: 20, panY: 10, scale: 1.25 });

    expect(runtime.editorCamera).toEqual({ panX: 20, panY: 10, scale: 1.25 });
    expect(runtime.resetEditorViewport).toHaveBeenCalledOnce();
    expect(runtime.editor.display.setDevicePixelRatio).toHaveBeenCalledWith(window.devicePixelRatio);
    expect(runtime.editor.queueRerender).toHaveBeenCalledOnce();
  });

  it("tracks consecutive camera frames without moving the editor root", () => {
    const runtime = createHarness({ panX: 0, panY: 0, scale: 1 });

    update(runtime, { panX: -40, panY: -20, scale: 1 });
    update(runtime, { panX: -80, panY: -40, scale: 1 });

    expect(runtime.editorCamera).toEqual({ panX: -80, panY: -40, scale: 1 });
    expect(runtime.resetEditorViewport).toHaveBeenCalledTimes(2);
    expect(runtime.editor.queueRerender).toHaveBeenCalledTimes(2);
  });
});
