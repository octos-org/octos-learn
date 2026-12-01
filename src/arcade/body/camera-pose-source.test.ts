import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraPoseSource } from "./camera-pose-source";

/** A stand-in for the pose worker: records what it is sent and replies when told to. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(): void {}
  terminate(): void {
    this.terminated = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

function listen() {
  const errors: string[] = [];
  return { errors, onState: () => undefined, onFrame: () => undefined, onError: (error: string) => errors.push(error) };
}

describe("the page's pose worker, kept between rounds", () => {
  const sources: CameraPoseSource[] = [];
  const start = async () => {
    const source = new CameraPoseSource();
    sources.push(source);
    const seen = listen();
    await source.start(seen);
    return { source, seen };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWorker.made = [];
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [], getVideoTracks: () => [] })) },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  });

  afterEach(() => {
    for (const source of sources.splice(0)) source.stop();
    // Lets any kept worker's idle time run out, so the next test starts with none.
    vi.advanceTimersByTime(130_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("keeps a warm worker for the next round", async () => {
    const { source } = await start();
    FakeWorker.made[0].reply({ type: "ready", coldMs: 900, delegate: "CPU" });
    source.stop();
    await start();
    expect(FakeWorker.made).toHaveLength(1);
  });

  it("starts a new worker after one whose model never loaded", async () => {
    const { seen } = await start();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(seen.errors).toEqual(["model_failed"]);
    expect(FakeWorker.made[0].terminated).toBe(true);
    await start();
    expect(FakeWorker.made).toHaveLength(2);
  });

  it("does not keep a worker whose model failed while no round was listening", async () => {
    const { source } = await start();
    source.stop();
    FakeWorker.made[0].reply({ type: "error", code: "model_failed" });
    await start();
    expect(FakeWorker.made).toHaveLength(2);
    expect(FakeWorker.made[0].terminated).toBe(true);
  });
});
