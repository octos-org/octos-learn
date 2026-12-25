import { hasStoredInk } from "./learning-document-store";

export type MergeInkSources = (
  target: string,
  merge: (source: string) => Promise<void>,
) => Promise<void>;

/** Each pending run holds additions not yet included in the current editor.
 * Keep even an apparently empty run until its closing save has committed. */
export function createInkReplay(sessionId: string) {
  const runKey = `octos-learning-ink-run:v2:${sessionId}`;
  const sourceKey = `octos-learning-ink-merge-source:v2:${sessionId}`;
  const cumulativeKey = `octos-learning-ink-cumulative-run:v2:${sessionId}`;
  const documentId = (run: number) => run ? `${sessionId}:replay:${run}` : sessionId;
  const saved = (run: number) => hasStoredInk(`octos-learning-ink:v1:${documentId(run)}`);
  let run = 0;
  let pending: number[] = [];
  try {
    const current = Number(localStorage.getItem(runKey));
    if (Number.isSafeInteger(current) && current > 0) run = current;
    const cumulative = Number(localStorage.getItem(cumulativeKey));
    const stored = localStorage.getItem(sourceKey);
    if (stored?.startsWith("[")) {
      try {
        const runs: unknown = JSON.parse(stored);
        if (Array.isArray(runs) && runs.every((n, i) =>
          Number.isSafeInteger(n) && n >= 0 && n < run && (!i || n > runs[i - 1])
        )) pending = runs;
      } catch {
        // An incomplete list can still be recovered from the saved documents.
      }
    }
    // Older versions stored just one source, sometimes skipping intervening
    // documents. Recover every saved run since the last cumulative snapshot.
    if (!pending.length && run && cumulative !== run) {
      const first = Number.isSafeInteger(cumulative) && cumulative >= 0 && cumulative < run ? cumulative : 0;
      for (let i = first; i < run; i++) {
        if (saved(i)) pending.push(i);
      }
      if (!pending.length) pending.push(first);
    }
  } catch {
    // Storage may be unavailable. Keep tracking replays in memory.
  }

  const snapshot = () => ({
    target: documentId(run),
    source: pending.length ? documentId(pending[0]) : null,
  });
  const persist = (starting = false) => {
    try {
      localStorage.setItem(runKey, String(run));
      if (pending.length) {
        // Keep the single-source format for ordinary replay. An interrupted
        // chain needs an exact list, even when only one source remains.
        const source = starting && pending.length === 1 ? documentId(pending[0]) : JSON.stringify(pending);
        localStorage.setItem(sourceKey, source);
      } else {
        localStorage.setItem(cumulativeKey, String(run));
        localStorage.removeItem(sourceKey);
      }
    } catch {
      // The in-memory chain is sufficient for this page load.
    }
  };

  const mergeSources: MergeInkSources = async (target, merge) => {
    // The board waits for outgoing editors to close before calling us. A
    // merge accepted before another Replay drains as part of that close.
    // Retire only the source that actually finished, even if the destination
    // has itself become a predecessor in the meantime.
    while (target === documentId(run) && pending.length) {
      const source = pending[pending.length - 1];
      if (!source || saved(source)) await merge(documentId(source));
      pending = pending.filter(item => item !== source);
      persist();
    }
  };
  return {
    snapshot,
    begin() {
      pending.push(run);
      run++;
      persist(true);
      return snapshot();
    },
    mergeSources,
  };
}

export function isCurrentInkMergeCompletion(
  completedSourceSessionId: string,
  completedTargetSessionId: string,
  currentSourceSessionId: string | null,
  currentTargetSessionId: string,
): boolean {
  return completedSourceSessionId === currentSourceSessionId
    && completedTargetSessionId === currentTargetSessionId;
}
