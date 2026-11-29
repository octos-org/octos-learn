// Quality on this device (plan §7.10): the tier a round starts at, chosen from
// what the device reports about itself, and a watchdog that drops one tier
// when the frame rate stays low. Weak devices (the TV's Mali GPU, phones,
// low-end Chromebooks, software rendering) also get the lighter sound room
// (plan §5.9) and run the pose model on the GPU (plan §7.6).

import type { QualityTier } from "./notebook-kit";

export interface DeviceProbe {
  /** The GPU's renderer string, when the browser reveals it. */
  renderer: string | null;
  cores: number;
  devicePixelRatio: number;
}

/** GPUs of TVs, phones and low-end Chromebooks, and software renderers. */
const WEAK_GPU = /mali|powervr|videocore|adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d|swiftshader|llvmpipe|software/i;

/** A big panel at a high pixel ratio driven by a small processor: the TV, even when the GPU is unnamed. */
export function isTvClass(probe: DeviceProbe): boolean {
  return probe.cores > 0 && probe.cores <= 4 && probe.devicePixelRatio >= 3;
}

/** A device the notebook look cannot run at full size (measured on the TV, 2026-11-29). */
export function isWeakDevice(probe: DeviceProbe): boolean {
  if (probe.renderer && WEAK_GPU.test(probe.renderer)) return true;
  return isTvClass(probe);
}

/** The tier a round starts at; the watchdog may lower it. */
export function startTier(probe: DeviceProbe): QualityTier {
  if (isTvClass(probe)) return "tv";
  return isWeakDevice(probe) ? "low" : "medium";
}

/** Frames per second the watchdog holds the round to (plan §7.10). */
export function targetFps(probe: DeviceProbe): number {
  return isWeakDevice(probe) ? 30 : 60;
}

/**
 * Where the pose model runs (plan §7.6). On the TV the CPU path took about
 * 990 ms a frame and the GPU path about 155 ms; on a laptop the CPU path is
 * about 10 ms and leaves the GPU to the game.
 */
export function poseDelegate(probe: DeviceProbe): "GPU" | "CPU" {
  return isWeakDevice(probe) ? "GPU" : "CPU";
}

const TIERS: readonly QualityTier[] = ["high", "medium", "low", "tv"];

/** The next tier down, or null at the bottom. */
export function lowerTier(tier: QualityTier): QualityTier | null {
  const index = TIERS.indexOf(tier);
  return index >= 0 && index < TIERS.length - 1 ? TIERS[index + 1] : null;
}

let probed: DeviceProbe | null = null;

/** What this device reports (read once; a throwaway WebGL context gives the GPU's name). */
export function probeDevice(): DeviceProbe {
  if (probed) return probed;
  let renderer: string | null = null;
  try {
    const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    renderer = gl ? String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    renderer = null;
  }
  probed = {
    renderer,
    cores: typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 0 : 0,
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
  };
  return probed;
}

/**
 * Drops one tier when the frame rate stays below 85% of the target for 3 s
 * (plan §7.10). Fed with animation-frame timestamps while a round is running;
 * a gap of over a second (the page was hidden or paused) starts it over.
 */
export class FrameWatchdog {
  private frames: number[] = [];
  private since = -1;
  private readonly target: number;
  private readonly windowMs: number;
  private readonly ratio: number;

  constructor(target: number, windowMs = 3000, ratio = 0.85) {
    this.target = target;
    this.windowMs = windowMs;
    this.ratio = ratio;
  }

  /** Returns true when the tier should drop; the watch then starts over. */
  frame(now: number): boolean {
    const last = this.frames[this.frames.length - 1];
    if (last !== undefined && now - last > 1000) this.reset();
    if (this.since < 0) this.since = now;
    this.frames.push(now);
    while (this.frames.length > 1 && this.frames[0] < now - this.windowMs) this.frames.shift();
    if (now - this.since < this.windowMs || this.frames.length < 2) return false;
    const fps = (this.frames.length - 1) / ((now - this.frames[0]) / 1000);
    if (fps >= this.target * this.ratio) return false;
    this.reset();
    return true;
  }

  reset(): void {
    this.frames = [];
    this.since = -1;
  }
}
