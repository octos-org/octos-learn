// Body input from the Android app's native camera and pose model (plan §7.6).
// In the app, Camera2 and MediaPipe run outside the WebView (NativePoseBridge,
// window.OctosNativePose): on the TV the web path's GPU model and the game
// slowed each other to 3 pose frames and 11 game frames a second. Elsewhere the
// web path (CameraPoseSource) is used. Either way the page gets landmarks only.

import { CameraPoseSource, hasCamera, type PoseSource, type PoseSourceCallbacks, type PoseSourceError, type PoseSourceOptions, POSE_DEFAULTS } from "./camera-pose-source";
import type { Landmark, Pose } from "./pose";

/** What the app's `OctosNativePose` object offers the page. */
export interface NativePoseApi {
  describe(): string;
  start(optionsJson: string): void;
  stop(session: number): void;
}

/** One event from the app ('octos-native-pose'); points come as flat [x, y, z, visibility, …]. */
export type NativePoseEvent =
  /** "permission": Android's camera dialog is open (no time limit while the child answers it). */
  | { type: "state"; session: number; state: "permission" | "starting" | "loading" | "running"; delegate?: "gpu" | "cpu"; coldMs?: number }
  | { type: "frame"; session: number; ageMs: number; width: number; height: number; processingMs: number; poses: number[][] }
  | { type: "error"; session: number; code: PoseSourceError };

export const NATIVE_POSE_EVENT = "octos-native-pose";

declare global {
  interface Window {
    OctosNativePose?: NativePoseApi;
  }
}

/** The app's native pose bridge, when this page runs in the Android app and it can see a camera. */
export function nativePose(): NativePoseApi | null {
  const api = typeof window === "undefined" ? undefined : window.OctosNativePose;
  if (!api) return null;
  try {
    const described = JSON.parse(api.describe()) as { available?: boolean };
    return described.available ? api : null;
  } catch {
    return null;
  }
}

/** Flat [x, y, z, visibility, …] from the app back into landmarks. */
export function decodePose(flat: number[]): Pose {
  const points: Landmark[] = [];
  for (let i = 0; i + 3 < flat.length; i += 4) points.push({ x: flat[i], y: flat[i + 1], z: flat[i + 2], visibility: flat[i + 3] });
  return points;
}

let sessions = 0;

/** Like the web worker's model timeout: a start step the app does not follow up becomes an error the child can act on. */
export const NATIVE_START_TIMEOUT_MS = 45_000;

export class NativePoseSource implements PoseSource {
  private readonly api: NativePoseApi;
  private readonly options: Required<PoseSourceOptions>;
  private session = 0;
  private listener: ((event: Event) => void) | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(api: NativePoseApi, options: PoseSourceOptions = {}) {
    this.api = api;
    this.options = { ...POSE_DEFAULTS, ...options };
  }

  async start(callbacks: PoseSourceCallbacks): Promise<void> {
    this.stop();
    const session = this.session = ++sessions;
    // The app runs the model on the GPU, or on the CPU where the GPU delegate does not start.
    let delegate: "GPU" | "CPU" = "GPU";
    const arm = () => {
      this.clearStartTimer();
      this.startTimer = setTimeout(() => {
        if (session !== this.session) return;
        this.stop();
        callbacks.onError("model_failed");
      }, NATIVE_START_TIMEOUT_MS);
    };
    this.listener = (event: Event) => {
      const message = (event as CustomEvent<NativePoseEvent>).detail;
      if (!message || message.session !== session || session !== this.session) return;
      if (message.type === "state") {
        if (message.delegate) delegate = message.delegate === "cpu" ? "CPU" : "GPU";
        if (message.state === "permission") {
          this.clearStartTimer();
          return;
        }
        if (message.state === "running") this.clearStartTimer();
        else arm();
        callbacks.onState(message.state);
      }
      else if (message.type === "frame") {
        callbacks.onFrame({
          timeMs: performance.now() - message.ageMs,
          poses: message.poses.map(decodePose),
          width: message.width,
          height: message.height,
          processingMs: message.processingMs,
          delegate,
          runtime: "native",
        });
      } else {
        this.stop();
        callbacks.onError(message.code);
      }
    };
    window.addEventListener(NATIVE_POSE_EVENT, this.listener);
    arm();
    // The page's `delegate` is for the web worker. The app chooses for itself: its own
    // GPU context, the CPU where that fails (NativePoseBridge), and says which.
    const { numPoses, fps, fresh } = this.options;
    this.api.start(JSON.stringify({ session, numPoses, fps, fresh }));
  }

  stop(): void {
    this.clearStartTimer();
    if (this.listener) window.removeEventListener(NATIVE_POSE_EVENT, this.listener);
    this.listener = null;
    if (this.session) this.api.stop(this.session);
    this.session = 0;
  }

  private clearStartTimer(): void {
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
  }
}

/** The pose source for this device: the app's native one when there is one, else the web worker. */
export function createPoseSource(options: PoseSourceOptions = {}): PoseSource {
  const api = nativePose();
  return api ? new NativePoseSource(api, options) : new CameraPoseSource(options);
}

/** Whether body input can be offered: the app sees a camera, or the browser lists one. */
export async function bodyCameraAvailable(): Promise<boolean> {
  return nativePose() !== null || hasCamera();
}
