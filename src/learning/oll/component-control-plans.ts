import {
  componentControlModels,
  type ComponentControlModel,
} from "octos-lesson-language/web-runtime";
import type { SemanticBoardState } from "octos-lesson-language";

/** The board kind of a card that is a component call (OLL decision 0032). */
export const COMPONENT_NODE_KIND = "component";

/** One row of the docked panel: a switch or a choice with its name, or the section of values (compact rows). */
const COMPONENT_CONTROL_ROW_HEIGHT = 24;
/**
 * A slider under the card: its name and value, then the slider across the panel (owner, 2026-12-08); the CSS's two
 * rows, 18 + 20 (`learning-workspace.css`).
 */
export const COMPONENT_CONTROL_SLIDER_HEIGHT = 38;
const COMPONENT_CONTROL_ROW_GAP = 4;
const COMPONENT_CONTROL_PANEL_PADDING = 12;

export interface ComponentControlPlan {
  /** The component card the controls belong to; they are docked under it. */
  nodeId: string;
  models: ComponentControlModel[];
  /** Whether the panel is docked under its card now. One that is put away takes no room and has no height. */
  shown: boolean;
  /**
   * The panel's height with the row section closed. The section opens over the board (it does not take room in
   * the layout), so opening it moves no card and no camera.
   */
  height: number;
  /** Changes only when the shown controls change, so a measured size is kept while values move. */
  signature: string;
}

const isSlider = (model: ComponentControlModel) => model.type === "number" || model.type === "integer";

/**
 * The visible component cards of a course region, each with its controls (OLL `componentControlModels`, from the
 * component's signature and its current limits). A card's controls are its own: they are never grouped with
 * variable sliders.
 */
export function componentControlPlans(
  board: SemanticBoardState | null,
  topic: { nodeIds?: string[] },
  regionId: string,
  locked: (nodeId: string) => boolean,
  /** Whether a card's controls are docked under it, or put away (`component-control-policy.ts`). */
  docked: (nodeId: string) => boolean = () => true,
): ComponentControlPlan[] {
  if (!board) return [];
  const nodeIds = topic.nodeIds?.length
    ? topic.nodeIds
    : Object.values(board.nodes)
        .filter((node) => (node.region_id ?? "__legacy__") === regionId)
        .map((node) => node.id);
  const inRegion = new Set(nodeIds);
  const models = componentControlModels(board, { locked });
  return nodeIds
    .filter((nodeId) => board.nodes[nodeId]?.kind === COMPONENT_NODE_KIND && !board.nodes[nodeId]?.hidden && inRegion.has(nodeId))
    .map((nodeId) => {
      const own = models.filter((model) => model.nodeId === nodeId);
      const heights = own
        .filter((model) => model.section === "main" && !model.hidden)
        .map((model) => (isSlider(model) ? COMPONENT_CONTROL_SLIDER_HEIGHT : COMPONENT_CONTROL_ROW_HEIGHT));
      if (own.some((model) => model.section === "rows" && !model.hidden)) heights.push(COMPONENT_CONTROL_ROW_HEIGHT);
      const shown = heights.length > 0 && docked(nodeId);
      return {
        nodeId,
        models: own,
        shown,
        height: shown
          ? COMPONENT_CONTROL_PANEL_PADDING + heights.reduce((sum, height) => sum + height, 0)
            + (heights.length - 1) * COMPONENT_CONTROL_ROW_GAP
          : 0,
        // A panel put away or docked again is measured anew.
        signature: JSON.stringify([shown, own.map((model) => [model.path, model.hidden])]),
      };
    });
}
