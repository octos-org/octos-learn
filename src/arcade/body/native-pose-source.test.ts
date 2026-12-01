import { afterEach, describe, expect, it, vi } from "vitest";
import type { PoseFrame } from "./pose";
import { CameraPoseSource } from "./camera-pose-source";
import { createPoseSource, decodePose, NATIVE_POSE_EVENT, NATIVE_START_TIMEOUT_MS, NativePoseSource, type NativePoseApi, type NativePoseEvent } from "./native-pose-source";

function fakeApp(available = true) {
  const started: Array<Record<string, unknown>> = [];
  const stopped: number[] = [];
  const api: NativePoseApi = {
    describe: () => JSON.stringify({ available, cameras: available ? 1 : 0 }),
    start: json => started.push(JSON.parse(json) as Record<string, unknown>),
    stop: session => stopped.push(session),
  };
  return { api, started, stopped };
}

const send = (detail: NativePoseEvent) => window.dispatchEvent(new CustomEvent(NATIVE_POSE_EVENT, { detail }));

function listen() {
  const states: string[] = [];
  const frames: PoseFrame[] = [];
  const errors: string[] = [];
  return { states, frames, errors, callbacks: { onState: (s: string) => states.push(s), onFrame: (f: PoseFrame) => frames.push(f), onError: (e: string) => errors.push(e) } };
}

describe("the Android app's pose source", () => {
  afterEach(() => {
    delete window.OctosNativePose;
    vi.restoreAllMocks();
  });

  it("asks the app for a session and turns its frames into landmarks timed on the page's clock", async () => {
    const { api, started } = fakeApp();
    const source = new NativePoseSource(api, { numPoses: 2, fps: 15 });
    const seen = listen();
    await source.start(seen.callbacks);
    const session = started[0].session as number;
    expect(started[0]).toEqual({ session, numPoses: 2, fps: 15, fresh: false });
    vi.spyOn(performance, "now").mockReturnValue(1000);
    send({ type: "state", session, state: "loading" });
    send({ type: "state", session, state: "running", delegate: "gpu", coldMs: 900 });
    send({ type: "frame", session, ageMs: 40, width: 640, height: 480, processingMs: 45.5, poses: [[0.5, 0.25, -0.1, 0.9, 0.4, 0.3, 0, 0.2]] });
    expect(seen.states).toEqual(["loading", "running"]);
    expect(seen.frames).toEqual([{ timeMs: 960, width: 640, height: 480, processingMs: 45.5, delegate: "GPU", runtime: "native", poses: [[{ x: 0.5, y: 0.25, z: -0.1, visibility: 0.9 }, { x: 0.4, y: 0.3, z: 0, visibility: 0.2 }]] }]);
  });

  it("reports the CPU when the app's GPU delegate did not start", async () => {
    const { api, started } = fakeApp();
    const source = new NativePoseSource(api);
    const seen = listen();
    await source.start(seen.callbacks);
    const session = started[0].session as number;
    send({ type: "state", session, state: "running", delegate: "cpu" });
    send({ type: "frame", session, ageMs: 0, width: 640, height: 480, processingMs: 120, poses: [] });
    expect(seen.frames.map(frame => frame.delegate)).toEqual(["CPU"]);
  });

  it("ignores another session's events and stops the app's session when stopped or on an error", async () => {
    const { api, started, stopped } = fakeApp();
    const source = new NativePoseSource(api);
    const seen = listen();
    await source.start(seen.callbacks);
    const first = started[0].session as number;
    await source.start(seen.callbacks);
    const second = started[1].session as number;
    expect(stopped).toEqual([first]);
    send({ type: "frame", session: first, ageMs: 0, width: 640, height: 480, processingMs: 1, poses: [] });
    expect(seen.frames).toHaveLength(0);
    send({ type: "error", session: second, code: "permission_denied" });
    expect(seen.errors).toEqual(["permission_denied"]);
    expect(stopped).toEqual([first, second]);
    send({ type: "frame", session: second, ageMs: 0, width: 640, height: 480, processingMs: 1, poses: [] });
    expect(seen.frames).toHaveLength(0);
  });

  it("gives up on a start the app never answers, as the web worker does, but not on one that runs", async () => {
    vi.useFakeTimers();
    try {
      const { api, started, stopped } = fakeApp();
      const slow = new NativePoseSource(api);
      const seen = listen();
      await slow.start(seen.callbacks);
      vi.advanceTimersByTime(NATIVE_START_TIMEOUT_MS);
      expect(seen.errors).toEqual(["model_failed"]);
      expect(stopped).toEqual([started[0].session]);

      const running = new NativePoseSource(api);
      const ok = listen();
      await running.start(ok.callbacks);
      const session = started[1].session as number;
      // No limit while Android's camera dialog waits for an answer; each step restarts the clock.
      send({ type: "state", session, state: "permission" });
      vi.advanceTimersByTime(NATIVE_START_TIMEOUT_MS * 2);
      send({ type: "state", session, state: "loading" });
      vi.advanceTimersByTime(NATIVE_START_TIMEOUT_MS - 1);
      send({ type: "state", session, state: "running" });
      vi.advanceTimersByTime(NATIVE_START_TIMEOUT_MS * 2);
      expect(ok.errors).toEqual([]);
      expect(ok.states).toEqual(["loading", "running"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the app's camera when the app has one, else the browser's", () => {
    expect(createPoseSource()).toBeInstanceOf(CameraPoseSource);
    window.OctosNativePose = fakeApp(false).api;
    expect(createPoseSource()).toBeInstanceOf(CameraPoseSource);
    window.OctosNativePose = fakeApp(true).api;
    expect(createPoseSource()).toBeInstanceOf(NativePoseSource);
  });

  it("reads flat points from the app", () => {
    expect(decodePose([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([{ x: 1, y: 2, z: 3, visibility: 4 }, { x: 5, y: 6, z: 7, visibility: 8 }]);
  });
});
