import { tr } from "@/i18n";
import { markBoardDeleted, SESSION_LIST_PREFIX as STORE_KEY_PREFIX } from "./deleted-boards";
import { hasStoredSessionInk, purgeDeletedBoardDocuments } from "./learning-document-store";
import { hasSavedWhiteboardQuestion } from "./whiteboard-questions";
import {
  loadRecoverableJson,
  writeRecoverableJson,
} from "./recoverable-storage";
import { getSelectedProfileId } from "../api/client";
import { forgetLessonTeachers } from "./teachers/lesson-teachers";
import { hasWorksheetDraft, removeWorksheetDraft } from "./worksheet/worksheet-draft";

export type LearningSessionStatus =
  | "provisional"
  | "active"
  | "paused"
  | "completed";

export interface CoursePackSessionSource {
  kind: "course-pack";
  mode: "preview" | "instance";
  packId: string;
  version: string;
  archiveSha256?: string;
}

export interface LearningSessionRecord {
  id: string;
  status: LearningSessionStatus;
  title: string;
  createdAt: number;
  updatedAt: number;
  source?: CoursePackSessionSource;
  /** The account has a worksheet on this board, which may never have been opened on this device. */
  worksheet?: true;
}

const CURRENT_KEY_PREFIX = "octos_learning_current_session_v2:";
const COURSE_PACK_PREVIEW_KEY_PREFIX = "octos_learning_course_pack_preview_v1:";
const COURSE_PACK_PREVIOUS_KEY_PREFIX = "octos_learning_course_pack_previous_v1:";
const WAKE_ONLY = /^(你好[,，\s]*小章鱼|你好小章鱼)[。！!,.，\s]*$/;
const INK_STORAGE_PREFIX = "octos-learning-ink:v1:";
const SELECTION_STORAGE_PREFIX = "learn:selection-enhancements:";
const COURSE_PACK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const COURSE_PACK_VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?$/u;
const SHA256 = /^[a-f0-9]{64}$/u;

/** The account whose boards are listed now. */
export const listedAccount = (): string => getSelectedProfileId() ?? "anonymous";

function accountStorageScope(account = listedAccount()): string {
  return encodeURIComponent(account);
}

export function sessionStoreKey(account?: string): string {
  return `${STORE_KEY_PREFIX}${accountStorageScope(account)}`;
}

function currentSessionKey(account?: string): string {
  return `${CURRENT_KEY_PREFIX}${accountStorageScope(account)}`;
}

function coursePackPreviousKey(): string {
  return `${COURSE_PACK_PREVIOUS_KEY_PREFIX}${accountStorageScope()}`;
}

function isCoursePackPreviewSession(id: string): boolean {
  const prefix = `${COURSE_PACK_PREVIEW_KEY_PREFIX}${accountStorageScope()}:`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix) && localStorage.getItem(key) === id) return true;
  }
  return false;
}

function isSavedInkDocumentForSession(
  raw: string | null,
  sessionId: string,
): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const documentId = parsed.document_id;
    return parsed.format === "oll.student-ink.svg"
      && typeof documentId === "string"
      && (
        documentId === `learning-session:${sessionId}:student-ink`
        || documentId.startsWith(
          `learning-session:${sessionId}:replay:`,
        )
      )
      && typeof parsed.document_version === "number"
      && parsed.document_version >= 1
      && typeof parsed.svg === "string";
  } catch {
    return false;
  }
}

function hasSavedSelectionSource(
  raw: string | null,
  sessionId: string,
): boolean {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed.session_id === sessionId
      && Array.isArray(parsed.sources)
      && parsed.sources.length > 0;
  } catch {
    return false;
  }
}

/**
 * A learning session is durable even before it has an OLL lesson when the
 * student has saved ink, created a selection source, or placed a question on
 * its whiteboard.
 */
export function hasDurableLocalWhiteboardContent(
  sessionId: string,
  storage: Storage = localStorage,
): boolean {
  if (hasStoredSessionInk(sessionId) || hasWorksheetDraft(sessionId, storage)) return true;
  const inkKeyPrefix = `${INK_STORAGE_PREFIX}${sessionId}`;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (
      key
      && (key === inkKeyPrefix || key.startsWith(`${inkKeyPrefix}:replay:`))
      && isSavedInkDocumentForSession(storage.getItem(key), sessionId)
    ) {
      return true;
    }
  }
  return hasSavedSelectionSource(
    storage.getItem(`${SELECTION_STORAGE_PREFIX}${sessionId}:v1`),
    sessionId,
  ) || hasSavedWhiteboardQuestion(sessionId, storage);
}

function validLearningSessionRecord(
  item: unknown,
): item is LearningSessionRecord {
  const source = (item as Record<string, unknown> | null)?.source;
  const validSource = source === undefined || (
    source !== null
    && typeof source === "object"
    && (source as Record<string, unknown>).kind === "course-pack"
    && ["preview", "instance"].includes(String((source as Record<string, unknown>).mode))
    && typeof (source as Record<string, unknown>).packId === "string"
    && COURSE_PACK_ID.test(String((source as Record<string, unknown>).packId))
    && typeof (source as Record<string, unknown>).version === "string"
    && COURSE_PACK_VERSION.test(String((source as Record<string, unknown>).version))
    && (
      (source as Record<string, unknown>).archiveSha256 === undefined
      || (
        typeof (source as Record<string, unknown>).archiveSha256 === "string"
        && SHA256.test(String((source as Record<string, unknown>).archiveSha256))
      )
    )
  );
  return item !== null &&
    typeof item === "object" &&
    typeof (item as Record<string, unknown>).id === "string" &&
    String((item as Record<string, unknown>).id).startsWith("learn-") &&
    ["provisional", "active", "paused", "completed"].includes(
      String((item as Record<string, unknown>).status),
    ) &&
    typeof (item as Record<string, unknown>).title === "string" &&
    typeof (item as Record<string, unknown>).createdAt === "number" &&
    typeof (item as Record<string, unknown>).updatedAt === "number" &&
    validSource;
}

function readRecords(account?: string): LearningSessionRecord[] {
  return loadRecoverableJson({
    storage: localStorage,
    key: sessionStoreKey(account),
    fallback: () => [],
    decode: (parsed) => {
      if (!Array.isArray(parsed)
        || parsed.some((item) => !validLearningSessionRecord(item))) {
        throw new Error("invalid learning session index");
      }
      return parsed as LearningSessionRecord[];
    },
  });
}

function writeRecords(records: LearningSessionRecord[], account?: string): boolean {
  if (records.some((record) => !validLearningSessionRecord(record))) return false;
  return writeRecoverableJson(localStorage, sessionStoreKey(account), records);
}

function generateSessionId(now: number): string {
  return `learn-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function listLearningSessions(options?: {
  includeProvisional?: boolean;
  account?: string;
}): LearningSessionRecord[] {
  const includeProvisional = options?.includeProvisional ?? false;
  return readRecords(options?.account)
    .filter((record) => includeProvisional || record.status !== "provisional")
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getLearningSession(id: string, account = listedAccount()): LearningSessionRecord | null {
  return readRecords(account).find((record) => record.id === id) ?? null;
}

export function createProvisionalLearningSession(
  now = Date.now(),
  account = listedAccount(),
): LearningSessionRecord {
  const record: LearningSessionRecord = {
    id: generateSessionId(now),
    status: "provisional",
    title: tr("新的学习"),
    createdAt: now,
    updatedAt: now,
  };
  if (writeRecords([record, ...readRecords(account)], account)) {
    localStorage.setItem(currentSessionKey(account), record.id);
  }
  return record;
}

/** A pack preview gets an ephemeral board and never enters the session index. */
export function resolveCoursePackPreviewSession(
  source: Omit<CoursePackSessionSource, "kind" | "mode">,
  title = tr("课程预览"),
  now = Date.now(),
): LearningSessionRecord {
  return {
    id: generateSessionId(now),
    status: "provisional",
    title,
    createdAt: now,
    updatedAt: now,
    source: { kind: "course-pack", mode: "preview", ...source },
  };
}

export function createCoursePackLearningInstance(
  source: Omit<CoursePackSessionSource, "kind" | "mode">,
  title: string,
  now = Date.now(),
): LearningSessionRecord {
  const record: LearningSessionRecord = {
    id: generateSessionId(now),
    status: "active",
    title: title.trim() || tr("预制课程"),
    createdAt: now,
    updatedAt: now,
    source: { kind: "course-pack", mode: "instance", ...source },
  };
  if (writeRecords([record, ...readRecords()])) {
    localStorage.setItem(currentSessionKey(), record.id);
  }
  return record;
}

export function listCoursePackLearningInstances(
  source: Pick<CoursePackSessionSource, "packId" | "version"> & {
    archiveSha256?: string;
  },
): LearningSessionRecord[] {
  return listLearningSessions({ includeProvisional: true }).filter((record) =>
    record.source?.mode === "instance"
    && record.source.packId === source.packId
    && record.source.version === source.version
    && (!source.archiveSha256 || record.source.archiveSha256 === source.archiveSha256));
}

export function getCoursePackLearningInstance(
  id: string,
  source: Pick<CoursePackSessionSource, "packId" | "version">,
): LearningSessionRecord | null {
  const record = getLearningSession(id);
  return record?.source?.mode === "instance"
    && record.source.packId === source.packId
    && record.source.version === source.version
    ? record
    : null;
}

export function bindCoursePackArchiveDigest(
  id: string,
  archiveSha256: string,
  now = Date.now(),
): LearningSessionRecord | null {
  if (!SHA256.test(archiveSha256)) return null;
  let updated: LearningSessionRecord | null = null;
  const records = readRecords().map((record) => {
    if (record.id !== id || !record.source) return record;
    if (record.source.archiveSha256 && record.source.archiveSha256 !== archiveSha256) {
      return record;
    }
    updated = {
      ...record,
      source: { ...record.source, archiveSha256 },
      updatedAt: now,
    };
    return updated;
  });
  if (!updated || !writeRecords(records)) return null;
  return updated;
}

/**
 * Natural entry resumes the latest unfinished learning session. A completed
 * session always starts a fresh provisional conversation.
 */
export function resolveLearningEntrySession(
  now = Date.now(),
): LearningSessionRecord {
  const records = readRecords();
  const selectedId = localStorage.getItem(currentSessionKey());
  const currentId = selectedId && isCoursePackPreviewSession(selectedId)
    ? localStorage.getItem(coursePackPreviousKey())
    : selectedId;
  const current = records.find((record) => record.id === currentId);
  if (current && current.id !== selectedId) {
    localStorage.setItem(currentSessionKey(), current.id);
  }
  // A provisional session is a real in-progress whiteboard entry, even before
  // it has enough content to appear in the sidebar. Preserve it across refresh
  // and React remounts; explicit Back/New/Delete actions own its cleanup.
  if (
    current &&
    !current.source &&
    (current.status === "provisional" ||
      current.status === "active" ||
      current.status === "paused")
  ) {
    return current;
  }
  if (current?.status === "completed") {
    return createProvisionalLearningSession(now);
  }
  const resumable = records
    .filter((record) => !record.source
      && !isCoursePackPreviewSession(record.id)
      && (record.status === "active" || record.status === "paused"))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (resumable) {
    localStorage.setItem(currentSessionKey(), resumable.id);
    return resumable;
  }
  return createProvisionalLearningSession(now);
}

export function updateLearningSession(
  id: string,
  patch: Partial<Pick<LearningSessionRecord, "status" | "title">>,
  now = Date.now(),
  account = listedAccount(),
): LearningSessionRecord | null {
  let updated: LearningSessionRecord | null = null;
  const records = readRecords(account).map((record) => {
    if (record.id !== id) return record;
    updated = { ...record, ...patch, updatedAt: now };
    return updated;
  });
  if (!updated) return null;
  if (!writeRecords(records, account)) return null;
  localStorage.setItem(currentSessionKey(account), id);
  return updated;
}

export function removeLearningSession(id: string, account = listedAccount()): LearningSessionRecord | null {
  const records = readRecords(account);
  const removed = records.find((record) => record.id === id) ?? null;
  if (!removed) return null;
  if (!writeRecords(records.filter((record) => record.id !== id), account)) return null;
  const currentKey = currentSessionKey(account);
  if (localStorage.getItem(currentKey) === id) {
    localStorage.removeItem(currentKey);
  }
  forgetLessonTeachers(id, account);
  return removed;
}

/**
 * The learner deleted this board: its handwriting, worksheet and any worksheet submission still waiting go with it, and
 * a save that comes later cannot bring them back. Another account's records of the same board stay, also when that
 * account has signed in since: `owner` is the account it was deleted from, as the server names it, and `listed` the one
 * whose list it was on (`listedAccount()`, read before waiting for the server). `removeLearningSession` alone only takes
 * a board off the list.
 */
export function deleteLearningSession(id: string, owner: string | null, listed = listedAccount()): LearningSessionRecord | null {
  const account = owner ?? listed;
  markBoardDeleted(account, id);
  removeWorksheetDraft(account, id);
  void purgeDeletedBoardDocuments().catch(() => undefined);
  return removeLearningSession(id, listed);
}

/** The boards the account has a worksheet on. `complete` when there are no others. */
export function listWorksheetSessions(boards: LearningSessionRecord[], complete: boolean, protectedId?: (id: string) => boolean, account = listedAccount()): void {
  const ids = new Set(boards.map((board) => board.id));
  for (const board of boards) if (!protectedId?.(board.id)) adoptLearningSession({ ...board, worksheet: true }, account);
  const records = readRecords(account);
  const next = records.map((record): LearningSessionRecord => {
    if (protectedId?.(record.id)) return record;
    if (ids.has(record.id)) return record.worksheet ? record : { ...record, worksheet: true };
    if (!complete || !record.worksheet) return record;
    const { worksheet: _gone, ...rest } = record;
    void _gone;
    return rest;
  });
  if (next.some((record, index) => record !== records[index])) writeRecords(next, account);
}

// Report history hydration separately from local activity on a newly created board.
const adoptionListeners = new Set<(record: LearningSessionRecord) => void>();
export function onLearningSessionAdopted(listener: (record: LearningSessionRecord) => void) {
  adoptionListeners.add(listener);
  return () => { adoptionListeners.delete(listener); };
}

export function adoptLearningSession(
  record: LearningSessionRecord,
  account = listedAccount(),
): LearningSessionRecord {
  const records = readRecords(account);
  const existing = records.find((item) => item.id === record.id);
  const adopted = (session: LearningSessionRecord) => {
    if (adoptionListeners.size && account === listedAccount()) adoptionListeners.forEach((listener) => listener(session));
    return session;
  };
  if (existing) {
    // The server transcript is authoritative evidence that a provisional
    // client entry became a real learning session. This also repairs the
    // local index after a refresh that happened before the input callback
    // could promote it.
    const reconciled: LearningSessionRecord = {
      ...existing,
      ...(record.worksheet ? { worksheet: true } : {}),
      status:
        existing.status === "provisional" && record.status !== "provisional"
          ? record.status
          : existing.status,
      title:
        existing.status === "provisional" || ["新的学习", "已保存的学习"].some(title => [tr(title, {}, "zh-CN"), tr(title, {}, "en-US")].includes(existing.title)) || existing.title.startsWith("[[LEARNING_")
          ? record.title
          : existing.title,
      createdAt: Math.min(existing.createdAt, record.createdAt),
      updatedAt: Math.max(existing.updatedAt, record.updatedAt),
    };
    writeRecords(
      records.map((item) => (item.id === record.id ? reconciled : item)),
      account,
    );
    return adopted(reconciled);
  }
  writeRecords([record, ...records], account);
  return adopted(record);
}

export function isSubstantiveLearningText(text: string): boolean {
  const normalized = text.trim();
  return normalized.length > 0 && !WAKE_ONLY.test(normalized);
}

export function titleFromLearningText(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length <= 28 ? normalized : `${normalized.slice(0, 28)}…`;
}

export function promoteLearningSession(
  id: string,
  firstSubstantiveText: string,
  now = Date.now(),
): LearningSessionRecord | null {
  if (!isSubstantiveLearningText(firstSubstantiveText)) return getLearningSession(id);
  return updateLearningSession(
    id,
    {
      status: "active",
      title: titleFromLearningText(firstSubstantiveText),
    },
    now,
  );
}

/** Remove client-only wake sessions left behind by false wakes or crashes. */
export function cleanupProvisionalLearningSessions(): string[] {
  const records = readRecords();
  const removed = records
    .filter((record) => record.status === "provisional")
    .map((record) => record.id);
  if (removed.length === 0) return [];
  if (!writeRecords(records.filter((record) => record.status !== "provisional"))) {
    return [];
  }
  const currentKey = currentSessionKey();
  const current = localStorage.getItem(currentKey);
  if (current && removed.includes(current)) localStorage.removeItem(currentKey);
  return removed;
}
