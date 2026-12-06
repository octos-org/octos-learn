import {
  componentControlModels,
  type ComponentControlModel,
} from "octos-lesson-language/web-runtime";
import type { SemanticBoardState } from "octos-lesson-language";

/** The board kind of a card that is a component call (OLL decision 0032). */
export const COMPONENT_NODE_KIND = "component";

/** One row of the docked panel: label, control and value (the variable panel's compact rows). */
const COMPONENT_CONTROL_ROW_HEIGHT = 24;
const COMPONENT_CONTROL_ROW_GAP = 4;
const COMPONENT_CONTROL_PANEL_PADDING = 12;

export interface ComponentControlPlan {
  /** The component card the controls belong to; they are docked under it. */
  nodeId: string;
  models: ComponentControlModel[];
  /** Whether any control is shown now. */
  shown: boolean;
  /**
   * The panel's height with the row section closed. The section opens over the board (it does not take room in
   * the layout), so opening it moves no card and no camera.
   */
  height: number;
  /** Changes only when the shown controls change, so a measured size is kept while values move. */
  signature: string;
}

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
      const shownMain = own.filter((model) => model.section === "main" && !model.hidden).length;
      const rows = own.some((model) => model.section === "rows" && !model.hidden) ? 1 : 0;
      const lines = shownMain + rows;
      return {
        nodeId,
        models: own,
        shown: lines > 0,
        height: lines > 0
          ? COMPONENT_CONTROL_PANEL_PADDING + lines * COMPONENT_CONTROL_ROW_HEIGHT + (lines - 1) * COMPONENT_CONTROL_ROW_GAP
          : 0,
        signature: JSON.stringify(own.map((model) => [model.path, model.hidden])),
      };
    });
}
