import { describe, expect, it } from "vitest";
import { FrameWatchdog, isWeakDevice, lowerTier, poseDelegate, startTier, targetFps } from "./quality";

const TV = { renderer: "Mali-G52", cores: 4, devicePixelRatio: 4 };
const MAC = { renderer: "ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)", cores: 10, devicePixelRatio: 2 };

describe("device classes", () => {
  it("treats the TV, small Adrenos and software rendering as weak, and laptops as not", () => {
    expect(isWeakDevice(TV)).toBe(true);
    expect(isWeakDevice({ renderer: "Adreno (TM) 506", cores: 8, devicePixelRatio: 2 })).toBe(true);
    expect(isWeakDevice({ renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", cores: 8, devicePixelRatio: 1 })).toBe(true);
    expect(isWeakDevice(MAC)).toBe(false);
    expect(isWeakDevice({ renderer: "Adreno (TM) 740", cores: 8, devicePixelRatio: 3 })).toBe(false);
  });

  it("falls back to the TV shape when the GPU is unnamed", () => {
    expect(isWeakDevice({ renderer: null, cores: 4, devicePixelRatio: 4 })).toBe(true);
    expect(isWeakDevice({ renderer: null, cores: 8, devicePixelRatio: 4 })).toBe(false);
    expect(isWeakDevice({ renderer: null, cores: 4, devicePixelRatio: 1 })).toBe(false);
  });

  it("starts the TV at its own tier and other weak devices low, at 30 fps, with the pose model on the GPU", () => {
    expect([startTier(TV), targetFps(TV), poseDelegate(TV)]).toEqual(["tv", 30, "GPU"]);
    expect(startTier({ renderer: "Mali-G52", cores: 8, devicePixelRatio: 1.25 })).toBe("low");
    expect([startTier(MAC), targetFps(MAC), poseDelegate(MAC)]).toEqual(["medium", 60, "CPU"]);
  });

  it("steps down one tier at a time and stops at the bottom", () => {
    expect(lowerTier("high")).toBe("medium");
    expect(lowerTier("medium")).toBe("low");
    expect(lowerTier("low")).toBe("tv");
    expect(lowerTier("tv")).toBeNull();
  });
});

describe("the frame watchdog", () => {
  const feed = (watchdog: FrameWatchdog, fps: number, seconds: number, from = 0) => {
    const drops: number[] = [];
    const step = 1000 / fps;
    for (let t = from; t <= from + seconds * 1000; t += step) if (watchdog.frame(t)) drops.push(Math.round(t));
    return drops;
  };

  it("never drops while the frame rate holds", () => {
    expect(feed(new FrameWatchdog(30), 29, 20)).toEqual([]);
  });

  it("drops once after 3 s below 85% of the target, then watches again from the start", () => {
    const drops = feed(new FrameWatchdog(30), 14, 7);
    expect(drops.length).toBe(2);
    expect(drops[0]).toBeGreaterThanOrEqual(3000);
    expect(drops[1] - drops[0]).toBeGreaterThanOrEqual(3000);
  });

  it("does not count a pause: a long gap starts the watch over", () => {
    const watchdog = new FrameWatchdog(30);
    expect(feed(watchdog, 14, 2.5)).toEqual([]);
    expect(feed(watchdog, 14, 2.5, 10_000)).toEqual([]);
  });
});
