import { describe, expect, it } from "vitest";
import { BODY, BodyControl, type BodyEvent } from "./body-control";
import { OneEuroFilter } from "./one-euro";
import { torsoOf, type Pose } from "./pose";
import { standingPose, type StandingOptions } from "./synthetic-pose";

const WIDTH = 0.15;
const STEP = 66; // about 15 frames a second

/** Feeds frames to a control with its own clock. */
function rig() {
  const control = new BodyControl();
  let time = 1000;
  const feed = (poses: Pose[] | (() => Pose[]), frames = 1, step = STEP): BodyEvent[] => {
    const events: BodyEvent[] = [];
    for (let i = 0; i < frames; i++) {
      time += step;
      events.push(...control.update({ timeMs: time, poses: typeof poses === "function" ? poses() : poses, width: 640, height: 480 }));
    }
    return events;
  };
  const at = (offset: number, options: StandingOptions = {}) => [standingPose({ x: 0.5 + offset * WIDTH, width: WIDTH, ...options })];
  const calibrate = () => feed(at(0), 20);
  let position = 0;
  /** Walks to `offset` (shoulder widths) at a child's pace, then stands there for `stay` frames. */
  const go = (offset: number, stay = 8): BodyEvent[] => {
    const steps = Math.max(1, Math.ceil(Math.abs(offset - position) / 0.35));
    const events: BodyEvent[] = [];
    for (let i = 1; i <= steps; i++) events.push(...feed(at(position + ((offset - position) * i) / steps), 1));
    position = offset;
    events.push(...feed(at(offset), stay));
    return events;
  };
  return { control, feed, at, calibrate, go };
}

const types = (events: BodyEvent[]) => events.map(event => (event.type === "select" ? `select:${event.side}` : event.type));

describe("pose geometry", () => {
  it("mirrors the torso so the child's left is the screen's left", () => {
    const torso = torsoOf(standingPose({ x: 0.3 }))!;
    expect(torso.x).toBeCloseTo(0.3, 5);
    expect(torso.width).toBeCloseTo(0.15, 5);
    expect(torso.hips).toBe(true);
    expect(torso.facing).toBe(true);
  });

  it("falls back to the shoulders when the hips are hidden, and needs both shoulders", () => {
    expect(torsoOf(standingPose({ hips: false }))!.hips).toBe(false);
    const pose = standingPose();
    pose[11] = { ...pose[11], visibility: 0.2 };
    expect(torsoOf(pose)).toBeNull();
  });

  it("tells when the child turns away", () => {
    expect(torsoOf(standingPose({ turn: 1.2 }))!.facing).toBe(false);
  });

  it("smooths a still child and follows a moving one", () => {
    const filter = new OneEuroFilter({ minCutoff: 1, beta: 1.5, dCutoff: 1 });
    let jitter = 0;
    filter.filter(0, 0);
    for (let i = 1; i < 30; i++) jitter = Math.max(jitter, Math.abs(filter.filter(i % 2 ? 0.1 : -0.1, i * STEP)));
    expect(jitter).toBeLessThan(0.1);
    let value = 0;
    for (let i = 30; i < 40; i++) value = filter.filter(1.5, i * STEP);
    expect(value).toBeGreaterThan(1.3);
  });
});

describe("calibration", () => {
  it("asks the child to come closer, step back, find the middle and face the screen", () => {
    const { control, feed, at } = rig();
    feed([]);
    expect(control.view().prompt).toBe("find");
    feed([standingPose({ width: 0.05 })]);
    expect(control.view().prompt).toBe("closer");
    feed([standingPose({ width: 0.3 })]);
    expect(control.view().prompt).toBe("back");
    feed([standingPose({ hips: false })]);
    expect(control.view().prompt).toBe("back");
    feed([standingPose({ x: 0.2 })]);
    expect(control.view().prompt).toBe("middle");
    feed([standingPose({ turn: 1.2 })]);
    expect(control.view().prompt).toBe("face");
    feed(at(0));
    expect(control.view().prompt).toBe("hold");
    expect(control.view().phase).toBe("calibrating");
  });

  it("calibrates after holding still in the middle for a second", () => {
    const { control, feed, at } = rig();
    expect(types(feed(at(0), 15))).toEqual([]);
    expect(control.view().progress).toBeGreaterThan(0.8);
    expect(types(feed(at(0), 2))).toEqual(["calibrated"]);
    expect(control.view()).toMatchObject({ phase: "playing", armed: true });
  });

  it("starts the hold again if the child moves", () => {
    const { control, feed, at } = rig();
    feed(at(0), 10);
    feed(at(0.6), 1);
    expect(control.view().progress).toBe(0);
  });

  it("picks the person nearest the middle", () => {
    const { control, feed } = rig();
    const other = standingPose({ x: 0.85, width: 0.2 });
    feed([other, standingPose({ x: 0.45, width: WIDTH })], 20);
    expect(control.view().phase).toBe("playing");
    // The player is the one at 0.45: stepping them left selects left; the other person never counts.
    const steps = [-0.3, -0.6, -0.9, -1.2, -1.3, -1.3, -1.3, -1.3, -1.3];
    const events = steps.flatMap(offset => feed([other, standingPose({ x: 0.45 + offset * WIDTH, width: WIDTH })], 1));
    expect(types(events)).toEqual(["select:left"]);
  });
});

describe("selecting a side", () => {
  it("selects after a move of a shoulder width held for 250 ms and 3 frames", () => {
    const { feed, at, calibrate, go } = rig();
    calibrate();
    expect(types(go(-0.9))).toEqual([]);
    // Slow frames (125 ms apart): the second frame past the line is only 125 ms in.
    expect(types(feed(at(-1.4), 2, 125))).toEqual([]);
    expect(types(feed(at(-1.4), 1, 125))).toEqual(["select:left"]);
  });

  it("needs 250 ms even with many quick frames", () => {
    const { feed, at, calibrate, go } = rig();
    calibrate();
    go(0.9);
    expect(types(feed(at(1.4), 4, 30))).toEqual([]);
    expect(types(feed(at(1.4), 6, 30))).toEqual(["select:right"]);
  });

  it("ignores a small lean", () => {
    const { control, calibrate, go } = rig();
    calibrate();
    expect(types(go(0.7, 20))).toEqual([]);
    expect(control.view().toward).toMatchObject({ side: "right" });
    expect(control.view().toward!.amount).toBeGreaterThan(0.3);
    expect(control.view().toward!.amount).toBeLessThan(0.7);
  });

  it("selects each side only once until the child is back in the middle, then arms the next item there", () => {
    const { control, calibrate, go } = rig();
    calibrate();
    expect(types(go(1.4))).toEqual(["select:right"]);
    control.newItem();
    expect(control.view().armed).toBe(false);
    // Staying on the right does nothing for the new item.
    expect(types(go(1.4, 10))).toEqual([]);
    expect(control.view().toward).toBeNull();
    // Back toward the middle, but not yet within 0.4 shoulder widths.
    expect(types(go(0.6, 10))).toEqual([]);
    expect(types(go(0))).toEqual(["armed"]);
    expect(control.view().armed).toBe(true);
    expect(types(go(-1.4))).toEqual(["select:left"]);
  });

  it("arms at once when the child is already in the middle as the item is shown", () => {
    const { control, feed, at, calibrate } = rig();
    calibrate();
    feed(at(0), 3);
    control.newItem();
    expect(control.view().armed).toBe(true);
    expect(types(feed(at(0), 3))).toEqual([]);
  });

  it("lets the child cross straight over to fix a wrong pick", () => {
    const { feed, at, calibrate, go } = rig();
    calibrate();
    expect(types(go(1.4))).toEqual(["select:right"]);
    // From the right, straight across to the left (passing the middle on the way).
    const across = [0.9, 0.3, -0.3, -0.9, -1.4, -1.4, -1.4, -1.4, -1.4, -1.4].flatMap(offset => feed(at(offset), 1));
    expect(types(across)).toEqual(["select:left"]);
  });

  it("at the TV's pose rate, selects on the second frame of a held move and calibrates in about a second", () => {
    const { control, feed, at } = rig();
    const tv = 218; // about 4.6 frames a second
    expect(types(feed(at(0), 5, tv))).toEqual([]);
    expect(types(feed(at(0), 1, tv))).toEqual(["calibrated"]);
    expect(control.view().phase).toBe("playing");
    expect(types(feed(at(0.7), 1, tv))).toEqual([]);
    expect(types(feed(at(1.4), 1, tv))).toEqual([]);
    expect(control.view().toward?.side).toBe("right");
    expect(types(feed(at(1.4), 1, tv))).toEqual(["select:right"]);
  });

  it("needs consecutive frames: a frame without the child restarts the hold", () => {
    const { feed, at, calibrate, go } = rig();
    calibrate();
    go(0.9);
    feed(at(1.4), 2);
    feed([], 1);
    expect(types(feed(at(1.4), 2))).toEqual([]);
    expect(types(feed(at(1.4), 3))).toEqual(["select:right"]);
  });
});

describe("show me, losing the child and bystanders", () => {
  it("shows the answer after standing in the middle for about 8 s, once per item", () => {
    const { control, feed, at, calibrate } = rig();
    calibrate();
    control.newItem();
    const frames = Math.ceil(BODY.showMeMs / STEP);
    const events = types(feed(at(0), frames + 2));
    expect(events).toEqual(["show_me"]);
    expect(types(feed(at(0), frames))).toEqual([]);
    control.newItem();
    expect(control.view().showMe).toBe(0);
  });

  it("restarts the show-me wait when the child leaves the middle", () => {
    const { control, feed, at, calibrate } = rig();
    calibrate();
    control.newItem();
    feed(at(0), 80);
    feed(at(0.7), 1);
    expect(control.view().showMe).toBe(0);
    expect(types(feed(at(0), 80))).toEqual([]);
  });

  it("pauses after a second out of view, then calibrates again", () => {
    const { control, feed, at, calibrate } = rig();
    calibrate();
    expect(types(feed([], 15))).toEqual([]);
    expect(types(feed([], 2))).toEqual(["lost"]);
    expect(control.view()).toMatchObject({ phase: "calibrating", again: true });
    expect(types(feed(at(0), 20))).toEqual(["calibrated"]);
  });

  it("never hands control to a bystander who walks in", () => {
    const { feed, at, calibrate } = rig();
    calibrate();
    // A grown-up appears on the far right while the child stays in the middle.
    const bystander = standingPose({ x: 0.9, width: 0.2 });
    expect(types(feed([...at(0), bystander], 20))).toEqual([]);
    // If the model only reports the bystander, the child counts as out of view.
    expect(types(feed([bystander], 17))).toEqual(["lost"]);
  });

  it("updates the shoulder width only while the child faces the camera", () => {
    const { feed, at, calibrate } = rig();
    calibrate();
    // Turned sideways the shoulders look narrow; a narrow width would make small moves look big.
    feed(at(0, { width: WIDTH * 0.7, turn: 1.2 }), 60);
    expect(types(feed(at(0.8), 10))).toEqual([]);
  });
});

describe("quick movers", () => {
  it("keeps a child who sidesteps fast, even when the model misses a frame", () => {
    const { feed, at, calibrate } = rig();
    calibrate();
    // About 1 shoulder width per 100 ms frame, with one frame missed on the way.
    const events = [
      ...feed(at(0.9), 1, 100),
      ...feed([], 1, 100),
      ...feed(at(2.0), 1, 100),
      ...feed(at(2.0), 4, 100),
    ];
    expect(types(events)).toEqual(["select:right"]);
  });
});
