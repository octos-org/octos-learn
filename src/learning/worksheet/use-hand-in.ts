import { useState } from "react";
import { unansweredItems } from "./worksheet-contract";
import type { WorksheetController } from "./use-worksheet";

export interface WorksheetHandIn {
  missing: readonly string[];
  /** The learner pressed once with questions left open, and was told how many. */
  warned: boolean;
  submitting: boolean;
  press(): void;
}

/** Handing in: at once when every question has an answer, else on a second press. */
export function useHandIn({ controller, ready, answered, onSubmit }: {
  controller: WorksheetController;
  /** The learner's saved ink is back: until then the worksheet cannot be handed in. */
  ready: boolean;
  answered: readonly string[];
  onSubmit: () => Promise<void>;
}): WorksheetHandIn {
  const [warnedFor, setWarnedFor] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { worksheet, choices } = controller;
  const missing = worksheet ? unansweredItems(worksheet, choices, answered) : [];
  const warned = missing.length > 0 && warnedFor === missing.join();
  return {
    missing, warned, submitting,
    press() {
      if (!ready || submitting) return;
      if (missing.length && !warned) { setWarnedFor(missing.join()); return; }
      setSubmitting(true);
      void onSubmit().finally(() => setSubmitting(false));
    },
  };
}
