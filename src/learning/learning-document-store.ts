import { tr } from "@/i18n";
import type { InkDocumentRecord, InkDocumentStore } from 'octos-lesson-language/ink-runtime';
import type { PlaybackStore } from 'octos-lesson-language/web-runtime';
import type { LearningHistoryRecorder } from './history/recorder';
import { belongsToDeletedBoard } from './deleted-boards';

export const LEARNING_DATABASE_NAME = 'octos-learning-documents';
const DOCUMENTS = 'documents';
const inkKeys = new Set<string>();
const REPLAY_PREFIX = 'octos-learning-ink-replay:v1:';
export type InkReplayState = { sessionId: string; run: number; pending: number[]; incorporated?: number[] };
const replays = new Map<string, InkReplayState>();
type ReplayCommit = { state: InkReplayState; destination?: { key: string; record: InkDocumentRecord } };
type DocumentWrite = { value: unknown; replay?: ReplayCommit };
const pending = new Map<string, DocumentWrite>();
const failures = new Map<string, unknown>();
const inkCommitWaiters = new Map<string, Set<() => void>>();
const listeners = new Set<() => void>();
let database: Promise<IDBDatabase> | undefined;
let initialization: Promise<void> | undefined;
let queue: Promise<void> = Promise.resolve();
let errorMessage = '';

function notify() {
  errorMessage = failures.size ? tr("本地保存失败，最新学习进度或笔迹尚未保存。请重试，暂勿关闭页面。") : '';
  listeners.forEach(listener => listener());
}
export const learningStorageStatus = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot: () => errorMessage,
};

export function openLearningDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error(tr("此设备的本地数据库不可用"))); return; }
    let blocked = false;
    const request = indexedDB.open(LEARNING_DATABASE_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DOCUMENTS)) db.createObjectStore(DOCUMENTS);
      if (!db.objectStoreNames.contains('history-events')) {
        const events = db.createObjectStore('history-events');
        events.createIndex('owner', 'owner');
      }
      if (!db.objectStoreNames.contains('history-meta')) db.createObjectStore('history-meta');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(new Error(tr("请关闭其他 Octos 页面后重试本地数据库初始化"))); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); database = undefined; initialization = undefined; };
      resolve(db);
    };
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openLearningDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOCUMENTS, mode);
    let request: IDBRequest<T>;
    try {
      request = operation(tx.objectStore(DOCUMENTS));
    } catch (error) {
      // A synchronous put failure must also roll back earlier requests.
      tx.abort();
      reject(error);
      return;
    }
    // Request success is not durability: only the transaction commit counts.
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error ?? new Error(tr("本地保存事务已中止")));
    tx.onerror = () => reject(tx.error ?? new Error(tr("本地数据库读写失败")));
  });
}

export function initializeLearningDocuments(): Promise<void> {
  if (initialization) return initialization;
  initialization = (async () => {
    const keys = await transact('readonly', store => store.getAllKeys());
    // Only read the small replay headers. SVGs stay on disk until opened.
    const headers: InkReplayState[] = await transact('readonly', store =>
      store.getAll(IDBKeyRange.bound(REPLAY_PREFIX, REPLAY_PREFIX + '\uffff')));
    replays.clear();
    for (const header of headers) {
      if (!isDeletedBoardKey(REPLAY_PREFIX + header.sessionId)) replays.set(header.sessionId, header);
    }
    inkKeys.clear();
    // Left by a deletion that could not finish, or by another page that had the board open. They stay unlisted should this
    // fail too: it must not keep the other documents from opening.
    if (keys.some(isDeletedBoardKey)) await removeDeletedBoardDocuments().catch(() => undefined);
    keys.filter(key => !isDeletedBoardKey(key)).forEach(key => { if (typeof key === 'string' && key.startsWith('octos-learning-ink:v1:')) inkKeys.add(key); });
    // Development reset explicitly authorized: no import of legacy documents.
    // Keep login, settings, session index and installed CoursePack archives.
    for (const key of Object.keys(localStorage)) {
      if (/^octos-learning-(oll:|ink:v1:|ink-run:v1:|ink-merge-source:v1:|ink-cumulative-run:v1:)/u.test(key)) localStorage.removeItem(key);
    }
  })().catch(error => { initialization = undefined; throw error; });
  return initialization;
}

const isDeletedBoardKey = (key: IDBValidKey) => typeof key === 'string'
  && belongsToDeletedBoard(key.startsWith(REPLAY_PREFIX) ? 'octos-learning-ink:v1:' + key.slice(REPLAY_PREFIX.length) : key);
/** Waiting submissions from before they named their account and board; nothing reads them. */
const isPrototypeSubmission = (key: IDBValidKey) => typeof key === 'string' && key.startsWith('octos-learning-worksheet-submission:v1:');
async function removeDeletedBoardDocuments(): Promise<void> {
  const db = await openLearningDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DOCUMENTS, 'readwrite');
    const store = tx.objectStore(DOCUMENTS);
    const keys = store.getAllKeys();
    keys.onsuccess = () => keys.result.filter(key => isDeletedBoardKey(key) || isPrototypeSubmission(key)).forEach(key => store.delete(key));
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error(tr("本地保存事务已中止")));
  });
}
/**
 * Removes the documents of boards marked deleted (deleted-boards.ts), after every save already asked for. A later save
 * for one is dropped (`write`). Should this fail, the next start removes them.
 */
export function purgeDeletedBoardDocuments(): Promise<void> {
  const work = queue.then(async () => {
    await removeDeletedBoardDocuments();
    for (const id of replays.keys()) if (isDeletedBoardKey(REPLAY_PREFIX + id)) replays.delete(id);
    for (const key of [...pending.keys(), ...failures.keys(), ...inkKeys]) {
      if (!isDeletedBoardKey(key)) continue;
      pending.delete(key); failures.delete(key); inkKeys.delete(key);
    }
    notify();
  });
  queue = work.catch(() => undefined);
  return work;
}

export function hasStoredInk(key: string): boolean { return inkKeys.has(key); }
function isSessionInk(key: IDBValidKey, base: string): key is string {
  return typeof key === 'string' && (key === base || key.startsWith(`${base}:replay:`) || key.startsWith(`${base}:worksheet:`));
}
export function hasStoredSessionInk(sessionId: string): boolean {
  const base = `octos-learning-ink:v1:${sessionId}`;
  return [...inkKeys].some(key => isSessionInk(key, base));
}

/** Once the tab holds the lease, replace this board's startup cache from
 * one snapshot. Read only the header and keys, never the SVG payloads. */
export function refreshSessionInk(sessionId: string): Promise<void> {
  const work = queue.then(async () => {
    await initializeLearningDocuments();
    const base = `octos-learning-ink:v1:${sessionId}`;
    const replayKey = REPLAY_PREFIX + sessionId;
    let header!: IDBRequest<InkReplayState | undefined>;
    const keys = await transact('readonly', store => {
      header = store.get(replayKey);
      return store.getAllKeys(IDBKeyRange.bound(base, base + ':\uffff'));
    });
    const current = keys.filter((key): key is string => isSessionInk(key, base) && !isDeletedBoardKey(key));
    if (header.result && !isDeletedBoardKey(replayKey)) replays.set(sessionId, header.result);
    else replays.delete(sessionId);
    for (const key of inkKeys) if (isSessionInk(key, base)) inkKeys.delete(key);
    for (const key of current) inkKeys.add(key);
  });
  queue = work.catch(() => undefined);
  return work;
}

async function read<T>(key: string): Promise<T | undefined> {
  await initializeLearningDocuments();
  await queue;
  return transact('readonly', store => store.get(key)) as Promise<T | undefined>;
}
function write(key: string, value: unknown, replay?: ReplayCommit): Promise<void> {
  const snapshot = structuredClone({ value, replay });
  pending.set(key, snapshot);
  const work = queue.then(async () => {
    try {
      // A board deleted meanwhile, here or in another page, is not written back.
      const removed = snapshot.value === undefined || isDeletedBoardKey(key);
      if (removed) await transact('readwrite', store => store.delete(key));
      else if (snapshot.replay) await commitReplay(key, snapshot.replay);
      else await transact('readwrite', store => store.put(snapshot.value, key));
      if (key.startsWith('octos-learning-ink:v1:')) {
        if (removed) inkKeys.delete(key); else inkKeys.add(key);
      }
      if (pending.get(key) === snapshot) { pending.delete(key); failures.delete(key); }
      inkCommitWaiters.get(key)?.forEach(resolve => resolve());
      inkCommitWaiters.delete(key);
      notify();
    } catch (error) {
      failures.set(key, error); notify(); throw error;
    }
  });
  queue = work.catch(() => undefined);
  return work;
}

// Signed-in playback commits its documents and history events in one separate transaction.
const playbackRecorders = new Set<LearningHistoryRecorder>();
export function registerPlaybackRecorder(recorder: LearningHistoryRecorder) {
  playbackRecorders.add(recorder);
  return () => { playbackRecorders.delete(recorder); };
}

export async function flushLearningDocumentWrites(): Promise<void> {
  for (;;) {
    const writes = [...playbackRecorders].filter(recorder => recorder.getSnapshot().pendingWrites > 0);
    if (!writes.length && !pending.size && !failures.size) return;
    const current = queue;
    await Promise.all([current, ...writes.map(recorder => recorder.flush())]);
    if (current === queue && failures.size) throw new Error(errorMessage);
  }
}

export async function retryLearningDocumentWrites(): Promise<void> {
  await queue;
  await Promise.all([...pending].map(([key, snapshot]) => write(key, snapshot.value, snapshot.replay)));
}

/** A document of the page's own. Saving resolves once it is committed; `undefined` removes it. */
export const learningDocument = {
  load: <T>(key: string): Promise<T | undefined> => read<T>(key),
  save: (key: string, value: unknown): Promise<void> => write(key, value),
};

// Keep the caller waiting through a failed transaction. Retry commits the
// same snapshot, including any merge receipt, without importing SVG again.
function writeInk(key: string, value: unknown, replay?: ReplayCommit): Promise<void> {
  return new Promise<void>(resolve => {
    const waiters = inkCommitWaiters.get(key) ?? new Set<() => void>();
    waiters.add(resolve);
    inkCommitWaiters.set(key, waiters);
    void write(key, value, replay).catch(() => undefined);
  });
}

export const indexedInkStore: InkDocumentStore = {
  async load(key) { return await read<InkDocumentRecord>(key) ?? null; },
  save: (key, record) => writeInk(key, record),
  remove: key => write(key, undefined),
};

export function storedInkReplay(sessionId: string) {
  return replays.get(sessionId);
}

export function saveInkReplay(state: InkReplayState, destination?: ReplayCommit['destination']) {
  return writeInk(REPLAY_PREFIX + state.sessionId, state, { state, destination });
}

async function commitReplay(key: string, { state, destination }: ReplayCommit) {
  const { incorporated = [], ...header } = state;
  const cumulative = !state.pending.length;
  const base = 'octos-learning-ink:v1:' + state.sessionId;
  const obsolete = cumulative ? incorporated
    .filter(run => Number.isSafeInteger(run) && run >= 0 && run < state.run)
    .map(run => run ? `${base}:replay:${run}` : base) : [];
  const receipt = cumulative ? header : state;
  await transact('readwrite', store => {
    if (destination) store.put(destination.record, destination.key);
    for (const old of obsolete) store.delete(old);
    return store.put(receipt, key);
  });
  replays.set(state.sessionId, receipt);
  if (destination) inkKeys.add(destination.key);
  for (const old of obsolete) inkKeys.delete(old);
}

// OLL's playback contract is synchronous. Hydrate only this session's three
// records before constructing the player; subsequent writes commit asynchronously.
export async function createIndexedPlaybackStore(key: string, options?: {
  onWrite?: (key: string, value: unknown) => void;
}): Promise<PlaybackStore> {
  const keys = [key, `${key}:student-operations:v1`, `${key}:student-task-progress:v1`];
  const values = await Promise.all(keys.map(k => read(k)));
  const cache = new Map(keys.map((k, index) => [k, values[index]]));
  const save = (k: string, value: unknown) => {
    cache.set(k, structuredClone(value));
    if (options?.onWrite) options.onWrite(k, value);
    else void write(k, value).catch(() => undefined); // surfaced by learningStorageStatus
  };
  const remove = (k: string) => {
    cache.delete(k);
    if (options?.onWrite) options.onWrite(k, undefined);
    else void write(k, undefined).catch(() => undefined);
  };
  return {
    load: k => structuredClone(cache.get(k)) as ReturnType<PlaybackStore['load']>,
    save, remove,
    loadStudentOperations: k => structuredClone(cache.get(`${k}:student-operations:v1`)),
    saveStudentOperations: (k, value) => save(`${k}:student-operations:v1`, value),
    removeStudentOperations: k => remove(`${k}:student-operations:v1`),
    loadStudentTaskProgress: k => structuredClone(cache.get(`${k}:student-task-progress:v1`)),
    saveStudentTaskProgress: (k, value) => save(`${k}:student-task-progress:v1`, value),
    removeStudentTaskProgress: k => remove(`${k}:student-task-progress:v1`),
  };
}
