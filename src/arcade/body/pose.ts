// Pose frames from the camera (plan §7.6). Landmarks are MediaPipe's 33 body
// points in image coordinates (0..1, not mirrored). Everything the Arcade
// works out from them is mirrored, so "left" is the child's left as they face
// the screen, the same side as the left answer.

export interface Landmark {
  x: number;
  y: number;
  /** Depth, on roughly the same scale as x, with the hips' midpoint at 0. */
  z: number;
  /** How likely the point is to be in view (0..1). */
  visibility: number;
}

export type Pose = Landmark[];

export interface PoseFrame {
  /** When the camera frame was taken (performance.now). */
  timeMs: number;
  poses: Pose[];
  /** The camera frame's size in pixels. */
  width: number;
  height: number;
  /** Time the model took for this frame. */
  processingMs?: number;
  /** Where the model ran (the GPU falls back to the CPU). */
  delegate?: "GPU" | "CPU";
  /** In the page's worker, or natively in the Android app. */
  runtime?: "web" | "native";
}

export const POINT = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

/** A point counts as seen from this visibility. */
export const SEEN = 0.5;
/**
 * Facing the camera: the shoulders' depth differs by at most this share of
 * the shoulder width (about 35° of turn; proposed).
 */
export const FACING = 0.7;

export interface Torso {
  /** The torso centre, mirrored: 0 is the child's far left, 1 their far right. */
  x: number;
  y: number;
  /** Shoulder width as a share of the frame width. */
  width: number;
  /** Hips in view; without them the centre is the shoulders' midpoint. */
  hips: boolean;
  facing: boolean;
}

function seen(point: Landmark | undefined): point is Landmark {
  return point !== undefined && point.visibility >= SEEN;
}

/** The torso of one pose, or null when the shoulders are not both in view. */
export function torsoOf(pose: Pose): Torso | null {
  const left = pose[POINT.leftShoulder];
  const right = pose[POINT.rightShoulder];
  if (!seen(left) || !seen(right)) return null;
  const width = Math.abs(left.x - right.x);
  if (width < 0.01) return null;
  const leftHip = pose[POINT.leftHip];
  const rightHip = pose[POINT.rightHip];
  const hips = seen(leftHip) && seen(rightHip);
  const shoulders = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const centre = hips ? { x: (shoulders.x + (leftHip.x + rightHip.x) / 2) / 2, y: (shoulders.y + (leftHip.y + rightHip.y) / 2) / 2 } : shoulders;
  return { x: 1 - centre.x, y: centre.y, width, hips, facing: Math.abs(left.z - right.z) <= FACING * width };
}

/** The pose as the child sees it in a mirror (for the doodle figure). */
export function mirrored(pose: Pose): Pose {
  return pose.map(point => ({ ...point, x: 1 - point.x }));
}
