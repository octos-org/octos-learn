import type { InkDocumentRecord, InkDocumentStore } from "octos-lesson-language/ink-runtime";
import { hasStoredInk, indexedInkStore, saveInkReplay, storedInkReplay } from "./learning-document-store";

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
  const restored = storedInkReplay(sessionId);
  let run = restored?.run ?? 0;
  let pending = restored ? [...restored.pending] : [];
  let incorporated = restored?.incorporated ?? [];
  if (!restored) {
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
  }

  const snapshot = () => ({
    target: documentId(run),
    source: pending.length ? documentId(pending[0]) : null,
  });
  const mirrorLegacyKeys = (starting = false) => {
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
      // IndexedDB is authoritative, including when this mirror is stale.
    }
  };

  // Serialize headers with imports. A new Replay can start while a receipt
  // is committing. In that case its header must also omit that source.
  let writing: Promise<void> | undefined;
  type Destination = { key: string; record: InkDocumentRecord };
  function persist(retire?: number, destination?: Destination) {
    const generation = run;
    const save = async () => {
      const remaining = pending.filter(item => item < generation && item !== retire);
      // Only a staged destination proves that the source was imported.
      // Keep partial receipts across reloads until the cumulative save.
      const merged = destination && retire !== undefined ? [...incorporated, retire] : incorporated;
      await saveInkReplay({
        sessionId, run: generation, pending: remaining, incorporated: merged,
      }, destination);
      incorporated = remaining.length ? merged : [];
      if (retire !== undefined) {
        pending = pending.filter(item => item !== retire);
        mirrorLegacyKeys();
      }
    };
    const task = writing ? writing.then(save) : save();
    writing = task;
    void task.then(() => { if (writing === task) writing = undefined; });
    return task;
  }

  // OLL flushes the destination before reading the source. Keep that flush
  // durable. Stage the import's resulting SVG until mergeSavedDocument has
  // succeeded, then publish it and its receipt in a single transaction.
  type Import = { source: string; target: string; loaded?: boolean; destination?: Destination };
  let importing: Import | undefined;
  const store: InkDocumentStore = {
    ...indexedInkStore,
    async load(key) {
      const record = await indexedInkStore.load(key);
      if (importing?.source === key && record) importing.loaded = true;
      return record;
    },
    async save(key, record) {
      if (importing?.loaded && importing.target === key) {
        importing.destination = { key, record };
        return;
      }
      if (writing) await writing;
      await indexedInkStore.save(key, record);
    },
  };

  const mergeSources: MergeInkSources = async (target, merge) => {
    while (target === documentId(run) && pending.length) {
      const source = pending[pending.length - 1];
      const id = documentId(source);
      const batch: Import = {
        source: `octos-learning-ink:v1:${id}`,
        target: `octos-learning-ink:v1:${target}`,
      };
      importing = batch;
      try {
        if (!source || saved(source)) await merge(id);
      } finally {
        importing = undefined;
      }
      await persist(source, batch.destination);
    }
  };
  return {
    store,
    snapshot,
    begin() {
      pending.push(run);
      run++;
      void persist();
      mirrorLegacyKeys(true);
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
