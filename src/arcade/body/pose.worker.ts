// The Arcade's pose worker (plan §7.6): MediaPipe's PoseLandmarker (the lite
// model already shipped for the avatar) on camera frames, on the CPU as the
// avatar capture does, or on the GPU on weak devices (the TV: about 990 ms a
// frame on the CPU, 155 ms on the GPU). Built as a classic worker into
// /avatar-runtime/ (scripts/prepare-avatar-assets.mjs), because MediaPipe's
// WASM loader uses importScripts. Each frame is processed in memory and closed
// at once; no frame or landmark leaves the device.

import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { Pose } from "./pose";

export type PoseDelegate = "GPU" | "CPU";

export type PoseWorkerRequest =
  | { type: "init"; assetRoot: string; numPoses: number; delegate?: PoseDelegate }
  /** `session` comes back with the reply, so a worker kept between rounds never hands one round's frame to the next. */
  | { type: "frame"; image: ImageBitmap; timeMs: number; session: number };

export type PoseWorkerReply =
  /** `delegate` is where the model ended up running: the GPU falls back to the CPU when it cannot start. */
  | { type: "ready"; coldMs: number; delegate: PoseDelegate }
  | { type: "frame"; session: number; timeMs: number; poses: Pose[]; width: number; height: number; processingMs: number }
  | { type: "error"; code: "model_failed" | "frame_failed"; session?: number };

let landmarker: PoseLandmarker | undefined;
let lastTime = -1;

const reply = (message: PoseWorkerReply) => self.postMessage(message);
const round = (value: number) => Math.round(value * 10000) / 10000;

self.onmessage = async (event: MessageEvent<PoseWorkerRequest>) => {
  const message = event.data;
  if (message.type === "init") {
    const started = performance.now();
    try {
      const files = await FilesetResolver.forVisionTasks(`${message.assetRoot}/wasm`);
      const create = (delegate: PoseDelegate) => PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${message.assetRoot}/pose_landmarker_lite.task`, delegate },
        runningMode: "VIDEO",
        numPoses: message.numPoses,
        outputSegmentationMasks: false,
      });
      let delegate: PoseDelegate = message.delegate ?? "CPU";
      try {
        landmarker = await create(delegate);
        // The first frame loads and compiles the model (seconds on the TV's
        // GPU), so it happens now, while the child is told to get ready.
        landmarker.detectForVideo(new ImageData(64, 64), 0);
      } catch (error) {
        if (delegate !== "GPU") throw error;
        landmarker?.close();
        delegate = "CPU";
        landmarker = await create(delegate);
        landmarker.detectForVideo(new ImageData(64, 64), 0);
      }
      lastTime = 0;
      reply({ type: "ready", coldMs: performance.now() - started, delegate });
    } catch {
      reply({ type: "error", code: "model_failed" });
    }
    return;
  }
  const { image, timeMs, session } = message;
  try {
    if (!landmarker) throw new Error("not_ready");
    const started = performance.now();
    // VIDEO mode needs strictly increasing timestamps.
    lastTime = Math.max(timeMs, lastTime + 1);
    const result = landmarker.detectForVideo(image, lastTime);
    const poses = result.landmarks.map(points => points.map(point => ({ x: round(point.x), y: round(point.y), z: round(point.z), visibility: round(point.visibility ?? 0) })));
    reply({ type: "frame", session, timeMs, poses, width: image.width, height: image.height, processingMs: performance.now() - started });
  } catch {
    reply({ type: "error", code: "frame_failed", session });
  } finally {
    image.close();
  }
};
