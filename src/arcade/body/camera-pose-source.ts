// The camera and the pose worker for body input (plan §7.6, §8). The camera
// starts only when the child presses Start on a body round, and stops when
// the round ends, the page is hidden or left, or the track ends. The video is
// never shown: the child sees a doodle figure drawn from the landmarks.

import type { PoseFrame } from "./pose";
import type { PoseDelegate, PoseWorkerReply } from "./pose.worker";

export type PoseSourceState = "starting" | "loading" | "running";
export type PoseSourceError = "camera_unavailable" | "permission_denied" | "model_failed" | "unsupported";

export interface PoseSourceCallbacks {
  onState(state: PoseSourceState): void;
  onFrame(frame: PoseFrame): void;
  onError(error: PoseSourceError): void;
}

/** Where pose frames come from: the web worker here, or the Android app (native-pose-source.ts). */
export interface PoseSource {
  start(callbacks: PoseSourceCallbacks): Promise<void>;
  stop(): void;
}

export interface PoseSourceOptions {
  /** People the model looks for (plan §7.6: measured with 1 and 2 at M2). */
  numPoses?: number;
  /** Frames sent to the model per second (the model may manage fewer). */
  fps?: number;
  /** Where the model runs (`poseDelegate` in render/quality.ts); the GPU falls back to the CPU. */
  delegate?: PoseDelegate;
  /** A model of its own, closed with the source, so its cold start is measured (the device check). */
  fresh?: boolean;
}

/** Frames per second and people the game uses (proposed; the device check measures 1 and 2 people). */
export const POSE_DEFAULTS = { numPoses: 1, fps: 15, delegate: "CPU" as PoseDelegate, fresh: false };

/** How long a warm worker is kept after a round ends, so the next round starts without the model's load. */
const KEEP_WORKER_MS = 120_000;

interface WorkerSlot {
  worker: Worker;
  key: string;
  ready: { coldMs: number; delegate: PoseDelegate } | null;
  listener: ((message: PoseWorkerReply) => void) | null;
  idle: ReturnType<typeof setTimeout> | null;
  /** The model failed to load (possibly with no round listening): never kept for the next round. */
  failed: boolean;
}

/**
 * The game's pose worker, kept between rounds: on the TV the model takes
 * seconds to load and warm up, which every round would otherwise pay again.
 */
let kept: WorkerSlot | null = null;
let sessions = 0;

function openWorker(key: string, init: () => object): WorkerSlot {
  const worker = new Worker(`${runtimeRoot()}/arcade-pose.worker.js`);
  const slot: WorkerSlot = { worker, key, ready: null, listener: null, idle: null, failed: false };
  worker.onmessage = (event: MessageEvent<PoseWorkerReply>) => {
    if (event.data.type === "ready") slot.ready = { coldMs: event.data.coldMs, delegate: event.data.delegate };
    if (event.data.type === "error" && event.data.session === undefined) slot.failed = true;
    slot.listener?.(event.data);
  };
  worker.onerror = () => {
    slot.failed = true;
    slot.listener?.({ type: "error", code: "model_failed" });
  };
  worker.postMessage(init());
  return slot;
}

function closeWorker(slot: WorkerSlot): void {
  if (slot.idle) clearTimeout(slot.idle);
  slot.worker.terminate();
  if (kept === slot) kept = null;
}

/** Where the avatar runtime (WASM, models and workers) is served. */
export function runtimeRoot(): string {
  return new URL(`${import.meta.env.BASE_URL}avatar-runtime`, window.location.origin).href.replace(/\/$/, "");
}

/** Whether this device could have a camera at all (a camera may still be missing or refused). */
export function bodyInputSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof Worker !== "undefined" && typeof createImageBitmap !== "undefined";
}

/** True when the device lists a camera. Labels are hidden before permission, but kinds are listed. */
export async function hasCamera(): Promise<boolean> {
  if (!bodyInputSupported() || !navigator.mediaDevices.enumerateDevices) return false;
  try {
    return (await navigator.mediaDevices.enumerateDevices()).some(device => device.kind === "videoinput");
  } catch {
    return false;
  }
}

export class CameraPoseSource implements PoseSource {
  private readonly options: Required<PoseSourceOptions>;
  private generation = 0;
  private stream: MediaStream | null = null;
  private slot: WorkerSlot | null = null;
  private session = 0;
  private video: HTMLVideoElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private initTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private lastVideoTime = -1;

  constructor(options: PoseSourceOptions = {}) {
    this.options = { ...POSE_DEFAULTS, ...options };
  }

  async start(callbacks: PoseSourceCallbacks): Promise<void> {
    this.stop();
    const generation = this.generation;
    const live = () => generation === this.generation;
    if (!bodyInputSupported()) {
      callbacks.onError("unsupported");
      return;
    }
    const fail = (error: PoseSourceError) => {
      if (!live()) return;
      this.stop();
      callbacks.onError(error);
    };
    callbacks.onState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } },
      });
      if (!live()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      for (const track of stream.getVideoTracks()) track.addEventListener("ended", () => fail("camera_unavailable"), { once: true });
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("aria-hidden", "true");
      // Kept in the page (some browsers stop decoding a detached video) but never seen.
      video.style.cssText = "position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;";
      document.body.appendChild(video);
      this.video = video;
      video.srcObject = stream;
      await video.play();
      if (!live()) return;
      callbacks.onState("loading");
      const { numPoses, delegate, fresh } = this.options;
      const key = `${numPoses}:${delegate}`;
      const init = () => ({ type: "init", assetRoot: runtimeRoot(), numPoses, delegate });
      let slot: WorkerSlot;
      if (!fresh && kept?.key === key && !kept.failed) {
        slot = kept;
        if (slot.idle) clearTimeout(slot.idle);
        slot.idle = null;
      } else {
        if (!fresh && kept) closeWorker(kept);
        slot = openWorker(key, init);
        if (!fresh) kept = slot;
      }
      this.slot = slot;
      const session = this.session = ++sessions;
      const ready = () => {
        if (this.initTimer) clearTimeout(this.initTimer);
        this.initTimer = null;
        callbacks.onState("running");
        this.schedule(generation);
      };
      slot.listener = message => {
        if (!live()) return;
        if (message.type === "ready") ready();
        else if (message.type === "frame") {
          if (message.session !== session) return;
          this.busy = false;
          callbacks.onFrame({ timeMs: message.timeMs, poses: message.poses, width: message.width, height: message.height, processingMs: message.processingMs, delegate: slot.ready?.delegate, runtime: "web" });
        } else if (message.session === undefined || message.session === session) {
          if (this.slot) closeWorker(this.slot);
          this.slot = null;
          fail("model_failed");
        }
      };
      if (slot.ready) ready();
      else {
        this.initTimer = setTimeout(() => {
          // A model that never loaded is not kept: the next round starts a new worker.
          slot.failed = true;
          if (this.slot) closeWorker(this.slot);
          this.slot = null;
          fail("model_failed");
        }, 45_000);
      }
    } catch (error) {
      fail(error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError") ? "permission_denied" : "camera_unavailable");
    }
  }

  stop(): void {
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    if (this.initTimer) clearTimeout(this.initTimer);
    this.timer = this.initTimer = null;
    const slot = this.slot;
    this.slot = null;
    if (slot) {
      slot.listener = null;
      if (slot !== kept || slot.failed) closeWorker(slot);
      else slot.idle = setTimeout(() => closeWorker(slot), KEEP_WORKER_MS);
    }
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove();
    }
    this.video = null;
    this.busy = false;
    this.lastVideoTime = -1;
  }

  private schedule(generation: number): void {
    this.timer = setTimeout(() => {
      if (generation !== this.generation) return;
      const video = this.video;
      if (video && this.slot && !this.busy && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        this.busy = true;
        const timeMs = performance.now();
        void createImageBitmap(video)
          .then(image => {
            if (generation !== this.generation || !this.slot) {
              image.close();
              return;
            }
            this.slot.worker.postMessage({ type: "frame", image, timeMs, session: this.session }, [image]);
          })
          .catch(() => {
            if (generation === this.generation) this.busy = false;
          });
      }
      this.schedule(generation);
    }, 1000 / this.options.fps);
  }
}
