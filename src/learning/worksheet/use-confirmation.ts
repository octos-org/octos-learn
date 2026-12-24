import type { WorksheetController } from "./use-worksheet";

/** Both the recognized answer and a typed correction share the controller's lock. */
export function useConfirmation(controller: WorksheetController, itemId: string) {
  return {
    sending: controller.confirmingItems.includes(itemId),
    confirm: (texts: readonly string[]) => { void controller.confirm(itemId, texts); },
  };
}
