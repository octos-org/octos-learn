// A made-up standing figure in MediaPipe's 33-point layout, for tests and the
// replayed-landmark rounds in Playwright (plan §11). Never used in play.

import { POINT, type Landmark, type Pose } from "./pose";

export interface StandingOptions {
  /** Torso centre as the child sees it in the mirror (0..1); 0.5 is the middle. */
  x?: number;
  /** Shoulder width as a share of the frame width. */
  width?: number;
  /** Shoulder height in the frame (0 top, 1 bottom). */
  y?: number;
  /** Hips in view. */
  hips?: boolean;
  /** Depth difference between the shoulders, as a share of the width (0 faces the camera). */
  turn?: number;
}

export function standingPose({ x = 0.5, width = 0.15, y = 0.35, hips = true, turn = 0 }: StandingOptions = {}): Pose {
  // Image coordinates are not mirrored: the child's left shoulder is on the image's right.
  const cx = 1 - x;
  const half = width / 2;
  const torso = width * 1.7;
  const point = (px: number, py: number, visibility = 0.95, z = 0): Landmark => ({ x: px, y: py, z, visibility });
  const pose: Pose = Array.from({ length: 33 }, () => point(cx, y - width, 0.95));
  pose[POINT.nose] = point(cx, y - width * 0.9);
  pose[POINT.leftShoulder] = point(cx + half, y, 0.95, (turn * width) / 2);
  pose[POINT.rightShoulder] = point(cx - half, y, 0.95, (-turn * width) / 2);
  pose[POINT.leftElbow] = point(cx + half * 1.3, y + torso * 0.5);
  pose[POINT.rightElbow] = point(cx - half * 1.3, y + torso * 0.5);
  pose[POINT.leftWrist] = point(cx + half * 1.35, y + torso * 0.95);
  pose[POINT.rightWrist] = point(cx - half * 1.35, y + torso * 0.95);
  const hipSeen = hips ? 0.9 : 0.1;
  pose[POINT.leftHip] = point(cx + half * 0.65, y + torso, hipSeen);
  pose[POINT.rightHip] = point(cx - half * 0.65, y + torso, hipSeen);
  pose[POINT.leftKnee] = point(cx + half * 0.6, y + torso * 1.55, hipSeen);
  pose[POINT.rightKnee] = point(cx - half * 0.6, y + torso * 1.55, hipSeen);
  pose[POINT.leftAnkle] = point(cx + half * 0.6, y + torso * 2.1, hipSeen);
  pose[POINT.rightAnkle] = point(cx - half * 0.6, y + torso * 2.1, hipSeen);
  return pose;
}
