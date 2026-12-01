// One body-input session for a round (plan §7.6): the camera and pose worker
// feeding the body control, with a small store the round screen subscribes
// to. The page connects the control's events to the round engine.

import { BodyControl, type BodyEvent, type BodyView } from "./body-control";
import type { PoseSource, PoseSourceError } from "./camera-pose-source";
import { createPoseSource } from "./native-pose-source";

export type BodyStatus = "off" | "starting" | "loading" | "calibrating" | "playing" | "error";

export interface BodySessionState {
  status: BodyStatus;
  error: PoseSourceError | null;
  view: BodyView;
  /** Frames the model returned in the last second, and its time per frame. */
  fps: number;
  processingMs: number;
  /** Where the model runs: the page's worker or the Android app, on the GPU or the CPU. */
  runtime: "web" | "native" | null;
  delegate: "GPU" | "CPU" | null;
}

/** The model's last seconds, for the developer's perf log: time per frame and how often a person was found. */
export interface PoseStats {
  frames: number;
  p50Ms: number;
  p90Ms: number;
  /** Share of frames with at least one person, 0-1. */
  seen: number;
}

type Listener = (state: BodySessionState) => void;

export class BodySession {
  private readonly control = new BodyControl();
  private readonly source: PoseSource;
  private onEvent: (event: BodyEvent) => void = () => undefined;
  private readonly listeners = new Set<Listener>();
  private state: BodySessionState;
  private started = false;
  private frameTimes: number[] = [];
  private recent: Array<{ at: number; ms: number; seen: boolean }> = [];

  constructor(source: PoseSource = createPoseSource()) {
    this.source = source;
    this.state = { status: "off", error: null, view: this.control.view(), fps: 0, processingMs: 0, runtime: null, delegate: null };
  }

  /** Where the control's events go (the round connects them to its engine). */
  setHandler(onEvent: (event: BodyEvent) => void): void {
    this.onEvent = onEvent;
  }

  get status(): BodyStatus {
    return this.state.status;
  }

  snapshot(): BodySessionState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Opens the camera. After the first time, the child is calibrated again. */
  start(): void {
    if (this.started) this.control.recalibrate();
    this.started = true;
    this.frameTimes = [];
    this.recent = [];
    this.set({ status: "starting", error: null, view: this.control.view() });
    void this.source.start({
      onState: state => this.set({ status: state === "running" ? this.control.view().phase : state }),
      onError: error => this.set({ status: "error", error }),
      onFrame: frame => {
        const events = this.control.update(frame);
        this.frameTimes.push(frame.timeMs);
        while (this.frameTimes.length && this.frameTimes[0] < frame.timeMs - 1000) this.frameTimes.shift();
        this.recent.push({ at: frame.timeMs, ms: frame.processingMs ?? 0, seen: frame.poses.length > 0 });
        while (this.recent.length && this.recent[0].at < frame.timeMs - 5000) this.recent.shift();
        const view = this.control.view();
        this.set({ status: view.phase, view, fps: this.frameTimes.length, processingMs: frame.processingMs ?? 0, runtime: frame.runtime ?? null, delegate: frame.delegate ?? null });
        for (const event of events) this.onEvent(event);
      },
    });
  }

  /** Time per frame over the last 5 s, and how often a person was in view. */
  poseStats(): PoseStats {
    const times = this.recent.map(entry => entry.ms).sort((a, b) => a - b);
    const at = (share: number) => (times.length ? Math.round(times[Math.min(times.length - 1, Math.floor(share * times.length))]) : 0);
    return { frames: times.length, p50Ms: at(0.5), p90Ms: at(0.9), seen: times.length ? this.recent.filter(entry => entry.seen).length / times.length : 0 };
  }

  /** Closes the camera (round over, page hidden or left). */
  stop(): void {
    this.source.stop();
    if (this.state.status !== "off") this.set({ status: "off" });
  }

  /** A new item was shown. */
  newItem(): void {
    this.control.newItem();
    this.set({ view: this.control.view() });
  }

  private set(patch: Partial<BodySessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener(this.state);
  }
}
