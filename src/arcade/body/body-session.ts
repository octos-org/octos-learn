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
  /** Where the model runs: the page's worker or the Android app. */
  runtime: "web" | "native" | null;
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

  constructor(source: PoseSource = createPoseSource()) {
    this.source = source;
    this.state = { status: "off", error: null, view: this.control.view(), fps: 0, processingMs: 0, runtime: null };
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
    this.set({ status: "starting", error: null, view: this.control.view() });
    void this.source.start({
      onState: state => this.set({ status: state === "running" ? this.control.view().phase : state }),
      onError: error => this.set({ status: "error", error }),
      onFrame: frame => {
        const events = this.control.update(frame);
        this.frameTimes.push(frame.timeMs);
        while (this.frameTimes.length && this.frameTimes[0] < frame.timeMs - 1000) this.frameTimes.shift();
        const view = this.control.view();
        this.set({ status: view.phase, view, fps: this.frameTimes.length, processingMs: frame.processingMs ?? 0, runtime: frame.runtime ?? null });
        for (const event of events) this.onEvent(event);
      },
    });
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
