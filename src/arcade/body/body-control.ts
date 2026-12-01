// Body input (plan §7.6): the child picks the left or right answer by moving
// toward it in front of the camera. A pure state machine fed with pose frames:
// it calibrates on the child in the middle, follows them by continuity (so a
// bystander is never picked up mid-round), and turns a held move to one side
// into a selection. It never decides whether an answer is right; the page
// passes its selections to the round engine.

import type { Side } from "../core/choices";
import { OneEuroFilter } from "./one-euro";
import { mirrored, torsoOf, type Pose, type PoseFrame, type Torso } from "./pose";

/** All values proposed; tuned in the owner's playtest. */
export const BODY = {
  /**
   * Calibration: hold still in the middle this long, over at least this many
   * frames. The frame count is low enough that at the TV's 4-5 pose frames a
   * second the second, not the count, sets the wait (8 frames took 1.7 s there).
   */
  calibrateMs: 1000,
  calibrateFrames: 5,
  /** Shoulder width limits, as a share of the frame width ("come closer", "step back"). */
  minWidth: 0.07,
  maxWidth: 0.24,
  /** The torso must be in the middle third of the frame to calibrate. */
  middle: [1 / 3, 2 / 3] as const,
  /** Moving more than this (in shoulder widths) restarts the calibration hold. */
  steadyWithin: 0.35,
  /**
   * A move of this many shoulder widths toward a side, held this long over at
   * least this many frames, selects it. At 15 frames a second the hold takes
   * 4 frames either way; at the TV's 4.6, the second frame (about 220 ms)
   * selects, where 250 ms and 3 frames waited for a third (about 440 ms;
   * owner, 2026-12-01: "didn't feel any faster").
   */
  selectAt: 1,
  holdMs: 200,
  holdFrames: 2,
  /** The next item arms once the child is back within this of the middle. */
  armWithin: 0.4,
  /** Standing in the middle this long shows the answer ("Show me"). */
  showMeMs: 8000,
  /** Out of view this long: pause and calibrate again. */
  lostMs: 1000,
  /**
   * Continuity: how far (shoulder widths) the child may move between frames
   * (a quick sidestep at 10 frames a second is about 0.7), plus more per
   * second unseen, never more than `maxReach`, so someone standing well apart
   * is never taken for the child. Distances are measured from where the child
   * was and from where their movement was taking them.
   */
  maxJump: 1,
  jumpPerSecond: 4,
  maxReach: 2,
  /** Continuity: shoulder width within this ratio of the calibrated width. */
  widthRatio: [0.6, 1.6] as const,
  /** How quickly the shoulder width follows while the child faces the camera in the middle. */
  widthEase: 0.05,
};

/**
 * Body rounds give longer to fix a miss: the child crosses from one side to
 * the other instead of tapping (plan §4.5, "the child can fix it"; proposed).
 */
export const BODY_ROUND_TIMING = { wrongMs: 2600, shownMs: 3000 };

export type BodyPrompt =
  /** No one in view. */
  | "find"
  /** Too far: shoulders too narrow. */
  | "closer"
  /** Too near, or the hips are out of view. */
  | "back"
  /** Not in the middle third. */
  | "middle"
  /** Turned away. */
  | "face"
  /** All good: hold still. */
  | "hold";

export interface BodyView {
  phase: "calibrating" | "playing";
  /** Calibrating again after the child was lost from view. */
  again: boolean;
  prompt: BodyPrompt;
  /** The calibration hold, 0..1. */
  progress: number;
  /** Smoothed position in shoulder widths from the calibrated middle; positive is the child's right. */
  offset: number;
  /** The current item can be answered (the child has been back in the middle since it was shown). */
  armed: boolean;
  /** Moving toward a side that can be selected: how far (0..1) and how much of the hold (0..1). */
  toward: { side: Side; amount: number; hold: number } | null;
  /** Standing in the middle toward "Show me", 0..1. */
  showMe: number;
  /** The tracked child's pose, mirrored, for the doodle figure. */
  figure: Pose | null;
}

export type BodyEvent =
  | { type: "calibrated" }
  /** Back in the middle after a new item was shown: the answer clock starts now (plan §7.6, round 2 #4d). */
  | { type: "armed" }
  | { type: "select"; side: Side }
  | { type: "show_me" }
  /** The child has been out of view too long: pause, then calibrate again. */
  | { type: "lost" };

type Blocked = "both" | Side | null;

interface Tracked {
  x: number;
  y: number;
  seenAt: number;
  /** Sideways speed, frame widths per second (smoothed). */
  speed: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export class BodyControl {
  private phase: BodyView["phase"] = "calibrating";
  private again = false;
  private prompt: BodyPrompt = "find";
  private hold: { start: number; x: number; samples: Torso[] } | null = null;
  private centre = 0.5;
  private width = 0.15;
  private player: Tracked | null = null;
  private readonly filter = new OneEuroFilter({ minCutoff: 1, beta: 1.5, dCutoff: 1 });
  private offset = 0;
  private inView = false;
  private blocked: Blocked = null;
  private lean: { side: Side; since: number; frames: number } | null = null;
  private middleSince: number | null = null;
  private shownMe = false;
  private time = 0;
  private figure: Pose | null = null;

  /** Feeds one pose frame; returns what happened. */
  update(frame: PoseFrame): BodyEvent[] {
    this.time = frame.timeMs;
    return this.phase === "calibrating" ? this.calibrate(frame) : this.track(frame);
  }

  /** A new item was shown: it arms once the child is back in the middle. */
  newItem(): void {
    const inMiddle = this.phase === "playing" && this.inView && Math.abs(this.offset) < BODY.armWithin;
    this.blocked = inMiddle ? null : "both";
    this.lean = null;
    this.middleSince = null;
    this.shownMe = false;
  }

  /** Calibrate again from scratch (after the camera was stopped, for example). */
  recalibrate(): void {
    this.phase = "calibrating";
    this.again = true;
    this.prompt = "find";
    this.hold = null;
    this.player = null;
    this.figure = null;
    this.lean = null;
    this.middleSince = null;
  }

  view(): BodyView {
    const playing = this.phase === "playing";
    const selectable = playing && this.inView ? this.selectableSide() : null;
    const toward = selectable
      ? {
          side: selectable,
          amount: clamp01((Math.abs(this.offset) - BODY.armWithin) / (BODY.selectAt - BODY.armWithin)),
          hold: this.lean && this.lean.side === selectable ? clamp01((this.time - this.lean.since) / BODY.holdMs) : 0,
        }
      : null;
    return {
      phase: this.phase,
      again: this.again,
      prompt: this.prompt,
      progress: this.hold ? clamp01((this.time - this.hold.start) / BODY.calibrateMs) : 0,
      offset: playing ? this.offset : 0,
      armed: playing && this.blocked !== "both",
      toward: toward && toward.amount > 0 ? toward : null,
      showMe: this.middleSince !== null && !this.shownMe ? clamp01((this.time - this.middleSince) / BODY.showMeMs) : 0,
      figure: this.figure,
    };
  }

  private calibrate(frame: PoseFrame): BodyEvent[] {
    const people = frame.poses.flatMap(pose => {
      const torso = torsoOf(pose);
      return torso ? [{ pose, torso }] : [];
    });
    if (!people.length) {
      this.prompt = "find";
      this.hold = null;
      this.figure = null;
      return [];
    }
    // The person nearest the middle is the player (plan §7.6, round 2 #4a).
    const { pose, torso } = people.reduce((best, person) => (Math.abs(person.torso.x - 0.5) < Math.abs(best.torso.x - 0.5) ? person : best));
    this.figure = mirrored(pose);
    const prompt: BodyPrompt = !torso.hips || torso.width > BODY.maxWidth
      ? "back"
      : torso.width < BODY.minWidth
        ? "closer"
        : torso.x < BODY.middle[0] || torso.x > BODY.middle[1]
          ? "middle"
          : !torso.facing
            ? "face"
            : "hold";
    this.prompt = prompt;
    if (prompt !== "hold") {
      this.hold = null;
      return [];
    }
    if (this.hold && Math.abs(torso.x - this.hold.x) > BODY.steadyWithin * torso.width) this.hold = null;
    if (!this.hold) this.hold = { start: frame.timeMs, x: torso.x, samples: [] };
    this.hold.samples.push(torso);
    if (frame.timeMs - this.hold.start < BODY.calibrateMs || this.hold.samples.length < BODY.calibrateFrames) return [];

    const samples = this.hold.samples;
    this.centre = samples.reduce((sum, sample) => sum + sample.x, 0) / samples.length;
    this.width = median(samples.map(sample => sample.width));
    this.player = { x: torso.x, y: torso.y, seenAt: frame.timeMs, speed: 0 };
    this.phase = "playing";
    this.hold = null;
    this.filter.reset();
    this.offset = this.filter.filter((torso.x - this.centre) / this.width, frame.timeMs);
    this.inView = true;
    this.blocked = null;
    this.lean = null;
    this.middleSince = null;
    return [{ type: "calibrated" }];
  }

  private track(frame: PoseFrame): BodyEvent[] {
    const player = this.player!;
    const unseenFor = frame.timeMs - player.seenAt;
    const reach = Math.min(BODY.maxReach, BODY.maxJump + BODY.jumpPerSecond * (unseenFor / 1000));
    const ahead = player.x + player.speed * Math.min(unseenFor, 300) / 1000;
    let best: { pose: Pose; torso: Torso; distance: number } | null = null;
    for (const pose of frame.poses) {
      const torso = torsoOf(pose);
      if (!torso) continue;
      const ratio = torso.width / this.width;
      if (ratio < BODY.widthRatio[0] || ratio > BODY.widthRatio[1]) continue;
      const dy = (torso.y - player.y) * 0.5;
      const distance = Math.min(Math.hypot(torso.x - player.x, dy), Math.hypot(torso.x - ahead, dy)) / this.width;
      if (distance <= reach && (!best || distance < best.distance)) best = { pose, torso, distance };
    }

    if (!best) {
      // Selections need consecutive frames with the child in view.
      this.inView = false;
      this.lean = null;
      this.middleSince = null;
      if (unseenFor > BODY.lostMs) {
        this.recalibrate();
        return [{ type: "lost" }];
      }
      return [];
    }

    const { torso } = best;
    const speed = (torso.x - player.x) / Math.max(0.001, unseenFor / 1000);
    this.player = { x: torso.x, y: torso.y, seenAt: frame.timeMs, speed: (player.speed + speed) / 2 };
    this.figure = mirrored(best.pose);
    this.inView = true;
    this.offset = this.filter.filter((torso.x - this.centre) / this.width, frame.timeMs);
    const events: BodyEvent[] = [];
    const distance = Math.abs(this.offset);

    if (distance < BODY.armWithin) {
      // Width is updated only while the child faces the camera in the middle (round 2 #4b).
      if (torso.facing) this.width += BODY.widthEase * (torso.width - this.width);
      if (this.blocked === "both") events.push({ type: "armed" });
      this.blocked = null;
      this.lean = null;
      if (this.middleSince === null) this.middleSince = frame.timeMs;
      if (!this.shownMe && frame.timeMs - this.middleSince >= BODY.showMeMs) {
        this.shownMe = true;
        events.push({ type: "show_me" });
      }
      return events;
    }

    this.middleSince = null;
    const side = this.selectableSide();
    if (!side || distance < BODY.selectAt) {
      this.lean = null;
      return events;
    }
    if (this.lean?.side === side) this.lean.frames++;
    else this.lean = { side, since: frame.timeMs, frames: 1 };
    if (this.lean.frames >= BODY.holdFrames && frame.timeMs - this.lean.since >= BODY.holdMs) {
      this.blocked = side;
      this.lean = null;
      events.push({ type: "select", side });
    }
    return events;
  }

  /** The side the child is moving toward, if it can be selected now. */
  private selectableSide(): Side | null {
    if (Math.abs(this.offset) < BODY.armWithin) return null;
    const side: Side = this.offset > 0 ? "right" : "left";
    if (this.blocked === "both" || this.blocked === side) return null;
    return side;
  }
}
