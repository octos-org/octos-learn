import { useRef, useState } from "react";
import type { WorksheetController } from "./use-worksheet";

/** What the learner says they wrote, sent once at a time for a question, whichever of its buttons it comes from. */
export function useConfirmation(controller: WorksheetController, itemId: string): { sending: boolean; confirm: (texts: readonly string[]) => void } {
  const inFlight = useRef(false);
  const [sending, setSending] = useState(false);
  return {
    sending,
    confirm(texts) {
      if (inFlight.current) return;
      inFlight.current = true;
      setSending(true);
      void controller.confirm(itemId, texts).finally(() => { inFlight.current = false; setSending(false); });
    },
  };
}
