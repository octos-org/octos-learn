// Whole-Step layout planning (OLL decision 0050) in Learn: the switch, what the planner needs to know of Learn's own
// controls, and the promise that a board with handwriting keeps the layout it was written on.

import { useEffect, useMemo, useState } from "react";
import {
  variableControlModels,
  type RegionLayoutConstraint,
  type TeachingStep,
} from "octos-lesson-language/web-runtime";
import { hasStoredInk } from "../learning-document-store";
import { componentControlPlans } from "./component-control-plans";
import { buildInteractionClusters, type InteractionClusterTopic } from "./interaction-clusters";

/** Off unless the build asks for it. */
export const stepPlanningEnabled = (): boolean => import.meta.env.VITE_STEP_LAYOUT_PLANNING === "true";

export type PlanningScreen = NonNullable<NonNullable<RegionLayoutConstraint["planning"]>["screen"]>;

const inkLayoutKey = (sessionId: string) => `octos-learning-ink-layout:v1:${sessionId}`;

function readInkLayout(sessionId: string | undefined): PlanningScreen | null {
  if (!sessionId) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(inkLayoutKey(sessionId)) ?? "null") as PlanningScreen | null;
    return saved && saved.width > 0 && saved.height > 0 ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The screen a board's Steps are placed for: the one its first Steps arrived on, until the board has another size.
 * Floating controls that come and go in between move the camera, never a card.
 */
export function usePlanningScreen(viewport: PlanningScreen | null, ready: boolean): PlanningScreen | null {
  const [screen, setScreen] = useState<PlanningScreen | null>(null);
  if (!viewport || !ready) return screen;
  if (screen && screen.width === viewport.width && screen.height === viewport.height && screen.readingScale === viewport.readingScale) return screen;
  const { width, height, insets, readingScale } = viewport;
  const next = { width, height, insets, readingScale };
  setScreen(next);
  return next;
}

/**
 * How a session's board is laid out. Handwriting has its own place on the board, not on a card, so a board that has some
 * keeps the layout it was written on: planned for the screen of that moment when it was planned (also with the switch
 * off again), and the earlier layout when it was not. Nothing stored before is changed; one small record is added.
 */
export function useInkLayout({ enabled, sessionId, mergeSourceId, hasInk, screen }: {
  enabled: boolean;
  sessionId: string | undefined;
  mergeSourceId: string | undefined;
  /** The board shows handwriting now. */
  hasInk: boolean;
  screen: PlanningScreen | null;
}): { planned: boolean; screen: PlanningScreen | null } {
  const [written, setWritten] = useState<{ sessionId: string; screen: PlanningScreen } | null>(null);
  const saved = useMemo(() => {
    const kept = readInkLayout(sessionId) ?? readInkLayout(mergeSourceId);
    const earlier = !kept && [sessionId, mergeSourceId].some((id) => id !== undefined && hasStoredInk(`octos-learning-ink:v1:${id}`));
    return { kept, earlier };
  }, [sessionId, mergeSourceId]);
  const kept = written && written.sessionId === sessionId ? written.screen : saved.kept;
  const planned = Boolean(kept) || (enabled && !saved.earlier);
  useEffect(() => {
    if (!planned || !hasInk || !sessionId || !screen || readInkLayout(sessionId)) return;
    const record = kept ?? screen;
    try {
      localStorage.setItem(inkLayoutKey(sessionId), JSON.stringify(record));
    } catch {
      // Without storage the ink itself is not kept either.
    }
    // The board stays as it is now, whatever the window does next.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWritten({ sessionId, screen: record });
  }, [planned, hasInk, sessionId, screen, kept]);
  return useMemo(() => ({ planned, screen: kept ?? screen }), [planned, kept, screen]);
}

/**
 * Heights of the controls Learn will dock under the cards of each Step, read from the board at that Step's end. Room is
 * kept for them when the Step is placed; the controls themselves appear only with their card.
 */
export function plannedControlHeights(
  steps: readonly TeachingStep[],
  topics: ReadonlyArray<InteractionClusterTopic>,
  regionIdFor: (topicId: string) => string,
  /** Whether a component card's controls will ever dock under it; one whose controls are put away keeps no room. */
  docked: (nodeId: string) => boolean = () => true,
): Record<string, Record<string, number>> {
  const heights: Record<string, Record<string, number>> = {};
  for (const topic of topics) {
    const regionId = regionIdFor(topic.id);
    const own: Record<string, number> = heights[regionId] = {};
    for (const step of steps) {
      if (step.regionId !== regionId || !step.created.length) continue;
      const created = new Set(step.created);
      for (const plan of componentControlPlans(step.end, topic, regionId, () => false, docked)) {
        if (plan.shown && created.has(plan.nodeId)) own[plan.nodeId] = plan.height;
      }
      const controls = variableControlModels(step.end).filter((control) =>
        !control.hidden && topic.variableAliases?.includes(control.alias));
      for (const cluster of buildInteractionClusters(step.end, { ...topic, id: regionId }, controls.map((control) => control.alias), [])) {
        const owner = cluster.nodeIds[0];
        // The compact panel's padding, rows and gaps, as the interaction plans estimate them.
        if (owner && created.has(owner)) own[owner] = 12 + cluster.variableAliases.length * 28 - 4;
      }
    }
  }
  return heights;
}

/**
 * The smallest scale a planned Step may be read at on a board without docked controls. The room they took is better
 * spent on the explanation than on more of the board around it: below this, a picture an earlier Step left behind is
 * no longer worth shrinking the writing for.
 */
export const CLEAN_BOARD_PLANNING_SCALE = .8;

const comparisons = new WeakMap<TeachingStep, TeachingStep>();

/**
 * Tells the planner which picture a new one is compared with: the one of the same type shown just before it in the
 * same Step with nothing written about it, so that the explanation written beside the new one is about both. It is
 * asked for as context, which the planner shows while everything stays readable and leaves out otherwise. The same Step
 * always gives the same result.
 */
export function withComparisons(steps: TeachingStep[]): TeachingStep[] {
  return steps.map((step) => {
    let shaped = comparisons.get(step);
    if (!shaped) comparisons.set(step, shaped = withComparison(step));
    return shaped;
  });
}

function withComparison(step: TeachingStep): TeachingStep {
  const created = new Set(step.created);
  const type = (id: string) => created.has(id) ? (step.end.nodes[id]?.content as { component?: unknown } | undefined)?.component : undefined;
  /** The picture each picture of the Step follows, and whether anything was written about it by then. */
  let taught: { id: string; written: boolean; partner?: string } | undefined;
  let found = false;
  const beats = step.beats.map((beat) => {
    const [picture, ...others] = beat.visuals;
    if (!picture || others.length || beat.implied) { taught = undefined; return beat; }
    if (taught?.id !== picture) {
      const compared = taught && !taught.written && typeof type(picture) === "string" && type(picture) === type(taught.id);
      taught = { id: picture, written: false, ...(compared ? { partner: taught!.id } : {}) };
    }
    taught.written ||= beat.cards.length > 0;
    if (!taught.partner || !beat.cards.length) return beat;
    found = true;
    return { ...beat, visuals: [taught.partner, picture], cards: [picture, ...beat.cards], implied: true as const };
  });
  return found ? { ...step, beats } : step;
}
