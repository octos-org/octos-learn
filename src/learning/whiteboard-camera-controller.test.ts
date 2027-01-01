import { describe, expect, it, vi } from "vitest";
import {
  WhiteboardCameraController,
  type WhiteboardCameraDecision,
  type WhiteboardCameraRequest,
} from "./whiteboard-camera-controller";

const rect = { x: 100, y: 120, width: 800, height: 600 };

function request(
  source: WhiteboardCameraRequest["source"],
  key: string,
  courseId = "course-2",
): WhiteboardCameraRequest {
  return { source, key, courseId, rect };
}

function controllerProbe() {
  const apply = vi.fn();
  const decisions: WhiteboardCameraDecision[] = [];
  let scheduled: (() => void) | null = null;
  const hold = { held: false, releases: 0 };
  const controller = new WhiteboardCameraController(
    apply,
    (callback) => {
      scheduled = callback;
      return 1;
    },
    vi.fn(),
    (decision) => decisions.push(decision),
    { isHeld: () => hold.held, release: () => { hold.held = false; hold.releases += 1; } },
  );
  return {
    apply,
    controller,
    decisions,
    hold,
    flush: () => {
      const callback = scheduled as (() => void) | null;
      scheduled = null;
      callback?.();
    },
  };
}

describe("WhiteboardCameraController", () => {
  it("applies one course-end request and rejects the task that appears with it", () => {
    const probe = controllerProbe();

    expect(probe.controller.request(request("course-end", "end-2"))).toBe(true);
    expect(probe.controller.request(request("student-task", "task-2"))).toBe(false);
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.apply).toHaveBeenCalledWith(request("course-end", "end-2"));
    expect(probe.decisions).toContainEqual(expect.objectContaining({
      action: "ignored",
      reason: "course-settled",
      request: expect.objectContaining({ key: "task-2" }),
    }));
  });

  it("lets a new pending course replace an older course-end request", () => {
    const probe = controllerProbe();

    probe.controller.request(request("course-end", "end-1", "course-1"));
    probe.controller.request(request("question-loading", "loading-2", "course-2"));
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.apply).toHaveBeenCalledWith(
      request("question-loading", "loading-2", "course-2"),
    );
  });

  it("keeps an older course from reclaiming the camera after new-course loading was shown", () => {
    const probe = controllerProbe();

    probe.controller.request(request("question-loading", "loading-2", "course-2"));
    probe.flush();
    expect(
      probe.controller.request(request("course-end", "late-end-1", "course-1")),
    ).toBe(false);
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.apply).toHaveBeenCalledWith(
      request("question-loading", "loading-2", "course-2"),
    );
    expect(probe.decisions).toContainEqual(expect.objectContaining({
      action: "ignored",
      reason: "inactive-course",
      request: expect.objectContaining({ key: "late-end-1" }),
    }));
  });

  it("reports when the loaded course actually enters playback", () => {
    const probe = controllerProbe();

    probe.controller.request(request("question-loading", "loading-2", "course-2"));
    probe.flush();

    expect(probe.controller.canActivateCourse("course-1")).toBe(false);
    expect(probe.controller.canActivateCourse("course-2")).toBe(true);
    expect(probe.controller.markCourseActive("course-1")).toBe(false);
    expect(probe.controller.markCourseActive("course-2")).toBe(true);
    expect(probe.controller.markCourseActive("course-2")).toBe(false);
  });

  it("blocks teaching focus until it belongs to the loading course", () => {
    const probe = controllerProbe();
    probe.controller.request(request("question-loading", "loading-2", "course-2"));

    expect(probe.controller.allowsTeachingFocus()).toBe(false);
    expect(probe.controller.allowsTeachingFocus("course-1")).toBe(false);
    expect(probe.controller.allowsTeachingFocus("course-2")).toBe(true);
  });

  it("allows task framing again after replay makes the course active", () => {
    const probe = controllerProbe();

    probe.controller.request(request("course-restore", "restore-2"));
    probe.flush();
    probe.controller.markCourseActive("course-2");
    expect(probe.controller.request(request("student-task", "task-replay-2"))).toBe(true);
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(2);
  });

  it("does not reinterpret a course that just ended as a restored course", () => {
    const probe = controllerProbe();

    probe.controller.request(request("course-end", "end-2"));
    probe.flush();
    expect(probe.controller.request(request("course-restore", "restore-2"))).toBe(false);
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.decisions).toContainEqual(expect.objectContaining({
      action: "ignored",
      reason: "course-settled",
      request: expect.objectContaining({ key: "restore-2" }),
    }));
  });

  it("does not apply the same camera event twice", () => {
    const probe = controllerProbe();

    probe.controller.request(request("question-loading", "loading-2"));
    probe.flush();
    expect(probe.controller.request(request("question-loading", "loading-2"))).toBe(false);
    probe.flush();

    expect(probe.apply).toHaveBeenCalledTimes(1);
  });
});

// A card the learner works at natural size (the place-value trade card, OLL 0026).
describe("WhiteboardCameraController: a card framed at natural size", () => {
  const applied = (probe: ReturnType<typeof controllerProbe>) =>
    probe.apply.mock.calls.map(([applied]) => (applied as WhiteboardCameraRequest).key);

  it("frames the card after the course frame that ends the lesson, asked for in either order", () => {
    for (const order of [["end", "card"], ["card", "end"]]) {
      const probe = controllerProbe();
      for (const which of order) {
        probe.controller.request(which === "end" ? request("course-end", "end-2") : request("card-task", "card-2"));
      }
      probe.flush();
      expect(applied(probe)).toEqual(["end-2"]);
      probe.flush();
      expect(applied(probe)).toEqual(["end-2", "card-2"]);
    }
  });

  it("is not turned away by a settled course, unlike the task panel's framing", () => {
    const probe = controllerProbe();
    probe.controller.request(request("course-restore", "restore-2"));
    probe.flush();
    expect(probe.controller.request(request("student-task", "task-2"))).toBe(false);
    expect(probe.controller.request(request("card-task", "card-2"))).toBe(true);
    probe.flush();
    expect(applied(probe)).toEqual(["restore-2", "card-2"]);
  });

  it("wins over the task panel's framing of the same opening", () => {
    const probe = controllerProbe();
    probe.controller.request(request("card-task", "card-2"));
    expect(probe.controller.request(request("student-task", "task-2"))).toBe(false);
    probe.flush();
    expect(applied(probe)).toEqual(["card-2"]);
  });

  it("holds the card while it is worked: the course overview waits until the host releases it", () => {
    const probe = controllerProbe();
    probe.controller.request(request("card-task", "card-2"));
    probe.flush();
    expect(probe.controller.holdsCardFrame("course-2")).toBe(true);
    expect(probe.controller.request(request("course-end", "end-2b"))).toBe(false);
    expect(probe.decisions).toContainEqual(expect.objectContaining({ action: "ignored", reason: "card-held" }));
    // The next frame of the same card (its answer opening) still applies.
    expect(probe.controller.request(request("card-task", "card-2-answer"))).toBe(true);
    probe.flush();
    probe.controller.releaseCardFrame();
    expect(probe.controller.holdsCardFrame("course-2")).toBe(false);
    expect(probe.controller.request(request("course-end", "end-2c"))).toBe(true);
    probe.flush();
    expect(applied(probe)).toEqual(["card-2", "card-2-answer", "end-2c"]);
  });

  it("drops a card frame still waiting when the host releases the card", () => {
    const probe = controllerProbe();
    probe.controller.request(request("card-task", "card-2"));
    probe.flush();
    probe.controller.request(request("card-task", "card-2-chrome"));
    probe.controller.releaseCardFrame();
    probe.flush();
    expect(applied(probe)).toEqual(["card-2"]);
    expect(probe.controller.holdsCardFrame("course-2")).toBe(false);
  });

  it("drops a waiting card frame and the hold when a new question loads", () => {
    const probe = controllerProbe();
    probe.controller.request(request("card-task", "card-2"));
    probe.flush();
    probe.controller.request(request("course-end", "end-3", "course-3"));
    probe.controller.request(request("question-loading", "loading-3", "course-3"));
    expect(probe.controller.holdsCardFrame("course-2")).toBe(false);
    probe.flush();
    probe.flush();
    expect(applied(probe)).toEqual(["card-2", "loading-3"]);
  });

  describe("while the learner holds the camera (North Star M1b)", () => {
    it("holds back the course overview, leaving no trace, and asks for it again on back to the lesson", () => {
      const probe = controllerProbe();
      probe.hold.held = true;
      expect(probe.controller.request(request("course-end", "end-2"))).toBe(false);
      expect(probe.controller.request(request("student-task", "task-2"))).toBe(false);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
      expect(probe.decisions.filter((decision) => decision.reason === "learner-hold")).toHaveLength(2);
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(true);
      probe.flush();
      // The overview outranks the task panel asked for after it; the course was never settled, so it is asked for whole.
      expect(applied(probe)).toEqual(["end-2"]);
    });

    it("discards a held-back overview when a newer course activates, and never replays it (owner ruling)", () => {
      const probe = controllerProbe();
      probe.controller.markCourseActive("course-2", true);
      probe.hold.held = true;
      expect(probe.controller.heldBackFrameTime()).toBeNull();
      probe.controller.request(request("course-end", "end-2"));
      expect(typeof probe.controller.heldBackFrameTime()).toBe("number");
      // The next lesson starts while the learner still holds the camera.
      probe.controller.markCourseActive("course-3", true);
      expect(probe.controller.heldBackFrameTime()).toBeNull();
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(true);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
      // Nor is it replayed when asked again for an inactive course.
      expect(probe.controller.request(request("course-end", "end-2b"))).toBe(false);
    });

    it("does not apply a replayed frame of a course that is no longer active when its animation frame comes", () => {
      const probe = controllerProbe();
      probe.controller.markCourseActive("course-2", true);
      probe.hold.held = true;
      probe.controller.request(request("course-end", "end-2"));
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(true);
      // The next course starts before the replay's animation frame.
      probe.controller.markCourseActive("course-3", true);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
      expect(probe.decisions).toContainEqual(expect.objectContaining({
        action: "ignored", reason: "inactive-course", request: expect.objectContaining({ key: "end-2" }),
      }));
    });

    it("re-checks the course when applying a waiting frame, even one that was not dropped", () => {
      const probe = controllerProbe();
      probe.controller.markCourseActive("course-2", true);
      probe.controller.request(request("course-end", "end-2"));
      // Defence in depth: the active course changed by a path that did not drop the waiting frame.
      (probe.controller as unknown as { activeCourseId: string }).activeCourseId = "course-3";
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
    });

    it("holds back a question or card frame queued before the learner moved the board; back to the lesson shows it while its course plays", () => {
      for (const source of ["question-loading", "card-task"] as const) {
        const probe = controllerProbe();
        expect(probe.controller.request(request(source, `${source}-2`))).toBe(true);
        probe.hold.held = true;
        probe.controller.learnerTookCamera();
        probe.flush();
        expect(probe.apply, `${source}: the learner's newer pan wins`).not.toHaveBeenCalled();
        expect(probe.hold.held).toBe(true);
        expect(typeof probe.controller.heldBackFrameTime()).toBe("number");
        probe.hold.held = false;
        probe.controller.learnerHoldReleased(true);
        probe.flush();
        expect(applied(probe)).toEqual([`${source}-2`]);
      }
    });

    it("keeps holding when a queued frame and its card follow-up are applied after the learner moved the board", () => {
      const probe = controllerProbe();
      probe.controller.request(request("course-end", "end-2"));
      probe.controller.request(request("card-task", "card-2"));
      probe.hold.held = true;
      probe.flush();
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
      expect(probe.hold.releases, "the follow-up is not a new request of the learner's").toBe(0);
      expect(probe.hold.held).toBe(true);
    });

    it("does not replay a held-back task panel frame on back to the lesson: the lesson may have moved on", () => {
      const probe = controllerProbe();
      probe.hold.held = true;
      probe.controller.request(request("student-task", "task-2"));
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(true);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
    });

    it("drops what it held back when the hold ends by a seek or a new question", () => {
      const probe = controllerProbe();
      probe.hold.held = true;
      probe.controller.request(request("course-end", "end-2"));
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(false);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
    });

    it("checks again when applying: a frame asked for before the learner took the camera waits", () => {
      const probe = controllerProbe();
      expect(probe.controller.request(request("course-end", "end-2"))).toBe(true);
      probe.hold.held = true;
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
      probe.hold.held = false;
      probe.controller.learnerHoldReleased(true);
      probe.flush();
      expect(applied(probe)).toEqual(["end-2"]);
    });

    it("drops a waiting automatic frame when the learner takes the camera", () => {
      const probe = controllerProbe();
      probe.controller.request(request("course-end", "end-2"));
      probe.hold.held = true;
      probe.controller.learnerTookCamera();
      probe.hold.held = false;
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
    });

    it("lets a new question and an opened card task take the camera, ending the hold", () => {
      for (const source of ["question-loading", "card-task"] as const) {
        const probe = controllerProbe();
        probe.hold.held = true;
        expect(probe.controller.request(request(source, `${source}-2`))).toBe(true);
        expect(probe.hold.releases).toBe(1);
        probe.flush();
        expect(applied(probe)).toEqual([`${source}-2`]);
      }
    });
  });

  describe("at a worksheet", () => {
    it("drops what lessons had waiting and takes the camera from the learner's hold", () => {
      const probe = controllerProbe();
      probe.controller.request(request("course-end", "end-2"));
      probe.hold.held = true;
      expect(probe.controller.returnToWorksheet({ key: "sheet-1", rect })).toBe(true);
      probe.flush();
      expect(probe.hold.releases).toBe(1);
      expect(probe.apply.mock.calls.map(([applied]) => (applied as WhiteboardCameraRequest).key)).toEqual(["sheet-1"]);
      expect(probe.decisions).toContainEqual(expect.objectContaining({ reason: "on-worksheet", request: expect.objectContaining({ key: "end-2" }) }));
    });

    it("keeps lessons from moving the camera until one is chosen", () => {
      const probe = controllerProbe();
      probe.controller.returnToWorksheet({ key: "sheet-1", rect });
      probe.flush();
      for (const source of ["course-end", "course-restore", "card-task", "student-task"] as const) {
        expect(probe.controller.request(request(source, source))).toBe(false);
      }
      expect(probe.controller.markCourseActive("course-2")).toBe(false);
      expect(probe.controller.canActivateCourse("course-2")).toBe(false);
      expect(probe.controller.allowsTeachingFocus("course-2")).toBe(false);
      expect(probe.apply).toHaveBeenCalledTimes(1);

      probe.controller.markCourseActive("course-2", true);
      expect(probe.controller.isOnWorksheet()).toBe(false);
      expect(probe.controller.request(request("course-end", "end-2"))).toBe(true);
    });

    it("ignores a question asked before going back, whenever it gets its place, and frames one asked after leaving", () => {
      const probe = controllerProbe();
      probe.controller.returnToWorksheet({ key: "sheet-1", rect });
      expect(probe.controller.request(request("question-loading", "loading-2", "course-2"))).toBe(false);
      probe.flush();
      expect(probe.apply.mock.calls.map(([applied]) => (applied as WhiteboardCameraRequest).key)).toEqual(["sheet-1"]);
      expect(probe.controller.isOnWorksheet()).toBe(true);
      expect(probe.controller.leaveWorksheet()).toBe(true);
      expect(probe.controller.request(request("question-loading", "loading-3", "course-3"))).toBe(true);
      probe.flush();
      expect(probe.apply).toHaveBeenCalledTimes(2);
    });

    it("goes to the page asked for although a hand is on the board by then", () => {
      const probe = controllerProbe();
      probe.controller.returnToWorksheet({ key: "page-2", rect, exact: {} });
      probe.hold.held = true;
      probe.controller.learnerTookCamera();
      probe.flush();
      expect(probe.apply.mock.calls.map(([applied]) => applied)).toEqual([expect.objectContaining({ key: "page-2", exact: {} })]);
      expect(probe.hold.releases).toBe(1);
    });

    it("drops an initial arrival still queued when an explanation takes the camera", () => {
      const probe = controllerProbe();
      probe.controller.returnToWorksheet({ key: "sheet-open", rect }, false);
      expect(probe.controller.leaveWorksheet()).toBe(true);
      probe.flush();
      expect(probe.apply).not.toHaveBeenCalled();
    });

    it("frames an opened worksheet without keeping lessons away", () => {
      const probe = controllerProbe();
      probe.controller.returnToWorksheet({ key: "sheet-open", rect }, false);
      probe.flush();
      expect(probe.apply).toHaveBeenCalledTimes(1);
      expect(probe.controller.isOnWorksheet()).toBe(false);
      expect(probe.controller.leaveWorksheet()).toBe(false);
    });
  });
});

describe("WhiteboardCameraController: a picture changed after the lesson", () => {
  const close = { key: "explore:1", rect, exact: { scale: 1.1 } };

  it("goes exactly there and drops a course overview still waiting", () => {
    const probe = controllerProbe();
    probe.controller.request(request("course-end", "end-2"));
    expect(probe.controller.explore(close)).toBe(true);
    probe.flush();
    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.apply).toHaveBeenCalledWith(expect.objectContaining({ ...close, source: "explore" }));
  });

  it("moves for a learner who holds the camera, and leaves them the hold", () => {
    const probe = controllerProbe();
    probe.hold.held = true;
    probe.controller.explore(close);
    probe.flush();
    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.hold).toEqual({ held: true, releases: 0 });
    // One the learner moved the board before is not replayed later.
    probe.controller.explore({ ...close, key: "explore:2" });
    probe.controller.learnerTookCamera();
    probe.flush();
    expect(probe.apply).toHaveBeenCalledTimes(1);
    expect(probe.controller.heldBackFrameTime()).toBeNull();
  });
});
