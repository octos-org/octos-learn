import { describe, expect, it } from "vitest";
import type { ItemOutcome } from "../core/round-engine";
import {
  bestStamps, ERASER, eraserGapAfter, goldenConstellations, hoopsAfter, isGoldenHoop, nextEraserGap, roundGoalText, skyStart, stampsFor, sunReached,
} from "./round-goals";
import { CONSTELLATIONS, planSky } from "./star-sketch/constellations";
import { SUN_FLOORS, towerAfter } from "./up-the-page/tower";

const all = (outcome: ItemOutcome, count = 20): ItemOutcome[] => Array.from({ length: count }, () => outcome);
const finished = (outcomes: ItemOutcome[]) => ({ reason: "finished" as const, outcomes, answered: outcomes.length, correct: outcomes.filter(o => o === "right").length });

describe("stamps", () => {
  it("give 3 for 18 or more right, 2 for 14 or more, 1 for finishing, none for leaving early", () => {
    expect([20, 18, 17, 14, 13, 0].map(correct => stampsFor({ reason: "finished", correct }))).toEqual([3, 3, 2, 2, 1, 1]);
    expect(stampsFor({ reason: "left", correct: 19 })).toBe(0);
  });

  it("keep the best per skill and game", () => {
    const rounds = [
      { skillId: "a", gameId: "g", reason: "finished" as const, correct: 15 },
      { skillId: "a", gameId: "g", reason: "left" as const, correct: 19 },
      { skillId: "a", gameId: "h", reason: "finished" as const, correct: 20 },
      { skillId: "b", gameId: "g", reason: "finished" as const, correct: 20 },
    ];
    expect(bestStamps(rounds, "a", "g")).toBe(2);
    expect(bestStamps(rounds, "a", "x")).toBe(0);
  });
});

describe("Margin Run's eraser", () => {
  it("creeps a step closer with each miss, never closer than 1, and a streak of 3 pushes it back, never past 5", () => {
    expect(eraserGapAfter([])).toBe(ERASER.start);
    expect(eraserGapAfter(["missed"])).toBe(ERASER.start - 1);
    expect(eraserGapAfter(["fixed", "missed", "missed", "missed"])).toBe(ERASER.closest);
    expect(eraserGapAfter(["right", "right", "right"])).toBe(ERASER.start + 1);
    expect(eraserGapAfter(all("right"))).toBe(ERASER.farthest);
    // A broken streak starts counting again.
    expect(eraserGapAfter(["right", "right", "missed", "right", "right"])).toBe(ERASER.start - 1);
  });

  it("moves the same live, answer by answer, as on the results card", () => {
    const outcomes: ItemOutcome[] = ["right", "missed", "right", "right", "right", "fixed", "right", "right", "right", "right", "right", "right"];
    let gap: number = ERASER.start;
    let streak = 0;
    for (const outcome of outcomes) {
      streak = outcome === "right" ? streak + 1 : 0;
      gap = nextEraserGap(gap, outcome === "right" ? { right: true, streak } : { right: false });
    }
    expect(gap).toBe(eraserGapAfter(outcomes));
  });
});

describe("Paper Glider's hoops", () => {
  it("count right and fixed hoops, and every fifth hoop is golden", () => {
    expect([0, 4, 9, 14, 19].map(isGoldenHoop)).toEqual([false, true, true, true, true]);
    const outcomes = all("right");
    outcomes[4] = "missed";
    outcomes[9] = "fixed";
    outcomes[2] = "missed";
    expect(hoopsAfter(outcomes)).toEqual({ hoops: 18, golden: 3 });
  });
});

describe("Star Sketch's golden constellations", () => {
  it("are those with no missed line, fixed or not, in the round's own sky", () => {
    for (let seed = 0; seed < 12; seed++) {
      const plan = planSky(20, skyStart(seed));
      expect(goldenConstellations(all("right"), 20, seed).count).toBe(plan.constellations.length);
      const outcomes = all("right");
      // A fixed miss on the last line of the first constellation still costs its gold.
      const lines = plan.segments.filter(segment => segment.constellation === 0).length;
      outcomes[lines - 1] = "fixed";
      const result = goldenConstellations(outcomes, 20, seed);
      expect(result.golden[0]).toBe(false);
      expect(result.golden.slice(1).every(Boolean)).toBe(true);
    }
    expect(skyStart(-7)).toBeLessThan(CONSTELLATIONS.length);
  });
});

describe("Up the Page's tower", () => {
  it("adds no floor for a miss left unfixed, and reaches the sun with 18 floors", () => {
    const outcomes = all("right");
    outcomes[3] = "missed";
    outcomes[11] = "fixed";
    expect(towerAfter(outcomes).floors).toBe(19);
    // 18 floors with no streak help still reach the sun, whichever 18 they are.
    for (let skip = 0; skip < 19; skip++) {
      const plain: ItemOutcome[] = all("fixed");
      plain[skip] = "missed";
      plain[(skip + 7) % 20] = "missed";
      expect(towerAfter(plain).floors).toBe(SUN_FLOORS);
      expect(Math.abs(towerAfter(plain).top - towerAfter(all("fixed", 18)).top)).toBeLessThan(1.2);
    }
    expect(sunReached(all("fixed", 18))).toBe(true);
    expect(sunReached(all("fixed", 16))).toBe(false);
    // Streak blocks are bigger, so a good streak gets there with fewer floors.
    expect(sunReached(all("right", 15))).toBe(true);
  });
});

describe("results heading and goal line", () => {
  it("is the game's own, and says nothing about the goal when the round was left early", () => {
    const headings = ["margin-run", "paper-glider", "star-sketch", "up-the-page"].map(game => roundGoalText(game, finished(all("right")), 3).heading);
    expect(new Set(headings).size).toBe(4);
    expect(roundGoalText("up-the-page", finished(all("right")), 3).reached).toBe(true);
    expect(roundGoalText("up-the-page", finished(all("missed")), 3).reached).toBe(false);
    for (const game of ["margin-run", "paper-glider", "star-sketch", "up-the-page"]) {
      expect(roundGoalText(game, finished(all("right")), 3).line).not.toBe("");
      expect(roundGoalText(game, { reason: "left", correct: 3, answered: 3, outcomes: all("right", 3) }, 3).line).toBe("");
    }
  });
});
