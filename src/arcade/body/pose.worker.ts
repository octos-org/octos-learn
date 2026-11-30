// The Arcade's pose worker (plan §7.6): MediaPipe's PoseLandmarker (the lite
// model already shipped for the avatar) on camera frames, on the CPU as the
// avatar capture does. Built as a classic worker into /avatar-runtime/
// (scripts/prepare-avatar-assets.mjs), because MediaPipe's WASM loader uses
// importScripts. Each frame is processed in memory and closed at once; no
// frame or landmark leaves the device.

import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { Pose } from "./pose";

export type PoseWorkerRequest =
  | { type: "init"; assetRoot: string; numPoses: number }
  | { type: "frame"; image: ImageBitmap; timeMs: number };

export type PoseWorkerReply =
  | { type: "ready"; coldMs: number }
  | { type: "frame"; timeMs: number; poses: Pose[]; width: number; height: number; processingMs: number }
  | { type: "error"; code: "model_failed" | "frame_failed" };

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
      landmarker = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${message.assetRoot}/pose_landmarker_lite.task`, delegate: "CPU" },
        runningMode: "VIDEO",
        numPoses: message.numPoses,
        outputSegmentationMasks: false,
      });
      reply({ type: "ready", coldMs: performance.now() - started });
    } catch {
      reply({ type: "error", code: "model_failed" });
    }
    return;
  }
  const { image, timeMs } = message;
  try {
    if (!landmarker) throw new Error("not_ready");
    const started = performance.now();
    // VIDEO mode needs strictly increasing timestamps.
    lastTime = Math.max(timeMs, lastTime + 1);
    const result = landmarker.detectForVideo(image, lastTime);
    const poses = result.landmarks.map(points => points.map(point => ({ x: round(point.x), y: round(point.y), z: round(point.z), visibility: round(point.visibility ?? 0) })));
    reply({ type: "frame", timeMs, poses, width: image.width, height: image.height, processingMs: performance.now() - started });
  } catch {
    reply({ type: "error", code: "frame_failed" });
  } finally {
    image.close();
  }
};
