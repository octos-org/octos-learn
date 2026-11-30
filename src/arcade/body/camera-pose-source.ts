// The camera and the pose worker for body input (plan §7.6, §8). The camera
// starts only when the child presses Start on a body round, and stops when
// the round ends, the page is hidden or left, or the track ends. The video is
// never shown: the child sees a doodle figure drawn from the landmarks.

import type { PoseFrame } from "./pose";
import type { PoseWorkerReply } from "./pose.worker";

export type PoseSourceState = "starting" | "loading" | "running";
export type PoseSourceError = "camera_unavailable" | "permission_denied" | "model_failed" | "unsupported";

export interface PoseSourceCallbacks {
  onState(state: PoseSourceState): void;
  onFrame(frame: PoseFrame): void;
  onError(error: PoseSourceError): void;
}

export interface PoseSourceOptions {
  /** People the model looks for (plan §7.6: measured with 1 and 2 at M2). */
  numPoses?: number;
  /** Frames sent to the model per second (the model may manage fewer). */
  fps?: number;
}

/** Frames per second and people the game uses (proposed; the device check measures 1 and 2 people). */
export const POSE_DEFAULTS = { numPoses: 1, fps: 15 };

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

export class CameraPoseSource {
  private readonly options: Required<PoseSourceOptions>;
  private generation = 0;
  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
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
      const worker = new Worker(`${runtimeRoot()}/arcade-pose.worker.js`);
      this.worker = worker;
      worker.onerror = () => fail("model_failed");
      worker.onmessage = (event: MessageEvent<PoseWorkerReply>) => {
        if (!live()) return;
        const message = event.data;
        if (message.type === "ready") {
          if (this.initTimer) clearTimeout(this.initTimer);
          this.initTimer = null;
          callbacks.onState("running");
          this.schedule(generation);
        } else if (message.type === "frame") {
          this.busy = false;
          callbacks.onFrame({ timeMs: message.timeMs, poses: message.poses, width: message.width, height: message.height, processingMs: message.processingMs });
        } else {
          fail("model_failed");
        }
      };
      worker.postMessage({ type: "init", assetRoot: runtimeRoot(), numPoses: this.options.numPoses });
      this.initTimer = setTimeout(() => fail("model_failed"), 45_000);
    } catch (error) {
      fail(error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError") ? "permission_denied" : "camera_unavailable");
    }
  }

  stop(): void {
    this.generation++;
    if (this.timer) clearTimeout(this.timer);
    if (this.initTimer) clearTimeout(this.initTimer);
    this.timer = this.initTimer = null;
    this.worker?.terminate();
    this.worker = null;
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
      if (video && this.worker && !this.busy && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = video.currentTime;
        this.busy = true;
        const timeMs = performance.now();
        void createImageBitmap(video)
          .then(image => {
            if (generation !== this.generation || !this.worker) {
              image.close();
              return;
            }
            this.worker.postMessage({ type: "frame", image, timeMs }, [image]);
          })
          .catch(() => {
            if (generation === this.generation) this.busy = false;
          });
      }
      this.schedule(generation);
    }, 1000 / this.options.fps);
  }
}
