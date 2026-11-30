// Round goals, stamps and results headings (plan §5.8). Every game has a goal
// that right answers move towards and misses do not. These are pure functions
// of the outcomes the round engine records, so games still never decide the
// score: they show the same numbers live, and the results card reads them here.

import { tr } from "@/i18n";
import type { ItemOutcome, RoundSummary } from "../core/round-engine";
import { CONSTELLATIONS, planSky } from "./star-sketch/constellations";
import { towerAfter, SUN_Y } from "./up-the-page/tower";

/** Stamps on the results card (owner, 2026-11-28): 3 for 18+ right first time, 2 for 14+, 1 for finishing. */
export const STAMP_RULE = { three: 18, two: 14 } as const;

export function stampsFor(round: Pick<RoundSummary, "reason" | "correct">): number {
  if (round.reason !== "finished") return 0;
  if (round.correct >= STAMP_RULE.three) return 3;
  if (round.correct >= STAMP_RULE.two) return 2;
  return 1;
}

/** The best stamps this device has earned in one game for one skill (shown on the game card). */
export function bestStamps(rounds: readonly Pick<RoundSummary, "reason" | "correct" | "skillId" | "gameId">[], skillId: string, gameId: string): number {
  return rounds.reduce((best, round) => round.skillId === skillId && round.gameId === gameId ? Math.max(best, stampsFor(round)) : best, 0);
}

// ---------------------------------------------------------------- Margin Run

/** The eraser chasing Nib, in steps behind: it starts 3 back, never comes closer than 1 and is never pushed past 5. */
export const ERASER = { start: 3, closest: 1, farthest: 5 } as const;

/** The eraser after one answer: a miss brings it a step closer, each streak of 3 (3, 6, 9…) pushes it a step back. */
export function nextEraserGap(gap: number, answer: { right: true; streak: number } | { right: false }): number {
  if (!answer.right) return Math.max(ERASER.closest, gap - 1);
  return answer.streak > 0 && answer.streak % 3 === 0 ? Math.min(ERASER.farthest, gap + 1) : gap;
}

/** The eraser's gap after these outcomes. A fixed item was still a miss when it happened. */
export function eraserGapAfter(outcomes: readonly (ItemOutcome | undefined)[]): number {
  let gap: number = ERASER.start;
  let streak = 0;
  for (const outcome of outcomes) {
    if (outcome === "right") {
      streak++;
      gap = nextEraserGap(gap, { right: true, streak });
    } else if (outcome) {
      streak = 0;
      gap = nextEraserGap(gap, { right: false });
    }
  }
  return gap;
}

// ---------------------------------------------------------------- Paper Glider

/** Every fifth hoop is golden. */
export function isGoldenHoop(index: number): boolean {
  return (index + 1) % 5 === 0;
}

/** Hoops flown through (right or fixed) and how many of them were golden. */
export function hoopsAfter(outcomes: readonly (ItemOutcome | undefined)[]): { hoops: number; golden: number } {
  let hoops = 0;
  let golden = 0;
  outcomes.forEach((outcome, index) => {
    if (outcome !== "right" && outcome !== "fixed") return;
    hoops++;
    if (isGoldenHoop(index)) golden++;
  });
  return { hoops, golden };
}

// ---------------------------------------------------------------- Star Sketch

/** The first constellation of a round, from the round's layout seed (shared with the game). */
export function skyStart(seed: number): number {
  return Math.abs(Math.floor(seed)) % CONSTELLATIONS.length;
}

/**
 * Which constellations of the round came out golden: those with no missed
 * line (fixed or not). One the round leaves part drawn is judged on the lines
 * the child drew; the finale draws the rest.
 */
export function goldenConstellations(outcomes: readonly (ItemOutcome | undefined)[], total: number, seed: number): { golden: boolean[]; count: number } {
  const plan = planSky(total, skyStart(seed));
  const golden = plan.constellations.map(() => true);
  plan.segments.forEach((segment, index) => {
    if (index < outcomes.length && outcomes[index] !== "right") golden[segment.constellation] = false;
  });
  return { golden, count: golden.filter(Boolean).length };
}

// ---------------------------------------------------------------- Up the Page

export function sunReached(outcomes: readonly (ItemOutcome | undefined)[]): boolean {
  return towerAfter(outcomes).top >= SUN_Y;
}

// ---------------------------------------------------------------- Results card

export interface RoundGoalText {
  heading: string;
  /** The round goal in words; empty for a round left early. */
  line: string;
  /** The goal was reached (a bigger cheer). */
  reached: boolean;
}

/** The results heading and round-goal line for a game (plan §5.8; owner, 2026-11-28: no more "跑完啦！" everywhere). */
export function roundGoalText(gameId: string, summary: Pick<RoundSummary, "reason" | "correct" | "answered" | "outcomes">, seed: number): RoundGoalText {
  if (summary.reason !== "finished") return { heading: tr("下次接着玩！"), line: "", reached: false };
  const outcomes = summary.outcomes ?? [];
  switch (gameId) {
    case "margin-run": {
      const gap = eraserGapAfter(outcomes);
      const clips = outcomes.filter(outcome => outcome === "right").length;
      return {
        heading: tr("跑完啦！"),
        line: gap <= ERASER.closest
          ? tr("抓到 {{clips}} 个金回形针，橡皮就紧跟在后面！", { clips })
          : tr("抓到 {{clips}} 个金回形针，把橡皮甩开了 {{gap}} 步！", { clips, gap }),
        reached: gap >= ERASER.farthest,
      };
    }
    case "paper-glider": {
      const { hoops, golden } = hoopsAfter(outcomes);
      return { heading: tr("安全降落！"), line: tr("穿过 {{hoops}} 个圆环，其中金环 {{golden}} 个", { hoops, golden }), reached: golden === 4 };
    }
    case "star-sketch": {
      const { golden, count } = goldenConstellations(outcomes, outcomes.length, seed);
      return { heading: tr("星空画好啦！"), line: tr("{{total}} 个星座里，{{count}} 个闪着金光", { total: golden.length, count }), reached: count === golden.length };
    }
    case "up-the-page": {
      const { floors } = towerAfter(outcomes);
      const reached = sunReached(outcomes);
      return {
        heading: reached ? tr("登顶啦！") : tr("塔搭好啦！"),
        line: reached ? tr("塔高 {{floors}} 层，一直搭到了太阳上！", { floors }) : tr("塔高 {{floors}} 层，再高一点就能碰到太阳！", { floors }),
        reached,
      };
    }
    default:
      return { heading: tr("完成啦！"), line: "", reached: false };
  }
}
