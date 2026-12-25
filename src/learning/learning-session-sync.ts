import { tr } from "@/i18n";
import { getMessages, getSessionFiles, listSessions, type SessionFileInfo } from "@/api/sessions";
import { isDeletedBoard } from "./deleted-boards";
import { DeviceHistoryQueue } from "./history/device-queue";
import { onIdentityChange } from "./history/use-signed-in-token";
import { buildApiHeaders } from "@/api/client";
import { buildFileUrl } from "@/api/files";
import { stripLearningContext } from "./learning-context";
import { lessonPlainText } from "./oll/lesson-plain-text";
import { getLearningSession, isSubstantiveLearningText, titleFromLearningText, type LearningSessionRecord } from "./learning-session-store";
import { isOllLessonArtifact } from "./oll/oll-artifacts";
import { isSelectionEnhancementArtifact } from "./selection-enhancements";
import { signedInAccount } from "./history/signed-in-account";

// Entry, retries and history drawers share the same file-list budget.
const FILE_LIST_LIMIT = 6;
let freeSlots = FILE_LIST_LIMIT;
const waiting: Array<() => void> = [];

async function listFiles(id: string, checkAccount: () => string | null) {
  if (freeSlots > 0) freeSlots--;
  else await new Promise<void>(resolve => waiting.push(resolve));
  try {
    checkAccount();
    return await getSessionFiles(id, checkAccount);
  } finally {
    // Transfer this slot directly so a new arrival cannot take it first.
    const next = waiting.shift();
    if (next) next();
    else freeSlots++;
  }
}

export function sessionTimestamp(sessionId: string): number {
  const value = Number(/^learn-(\d+)/.exec(sessionId)?.[1]);
  return Number.isFinite(value) && value > 0 ? value : Date.now();
}

function usableTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = stripLearningContext(value);
  return text && !text.startsWith("[[LEARNING_") && !["已保存的学习", "新的学习"].some(title => [tr(title, {}, "zh-CN"), tr(title, {}, "en-US")].includes(text))
    && isSubstantiveLearningText(text) ? text : null;
}

async function recoverTitle(id: string, files: SessionFileInfo[], checkAccount: () => string | null): Promise<string | null> {
  // Prefer a complete saved lesson to a streaming fragment. Never materialize
  // or regenerate a lesson just to restore its display title.
  const lessons = files.filter(isOllLessonArtifact).sort((a, b) =>
    Number(a.filename.includes(".part-")) - Number(b.filename.includes(".part-")));
  for (const file of lessons.slice(0, 3)) {
    checkAccount();
    try {
      const response = await fetch(
        buildFileUrl(file.path, { sessionId: id, workspaceScoped: true }),
        { headers: buildApiHeaders() },
      );
      checkAccount();
      if (!response.ok) continue;
      const data = await response.json();
      checkAccount();
      // A lesson title may carry inline math; the session list shows plain text.
      const title = usableTitle(typeof data?.lesson?.title === "string" ? lessonPlainText(data.lesson.title) : undefined);
      if (title) return title;
    } catch { /* Try another saved source; title recovery is non-destructive. */ }
  }
  checkAccount();
  try {
    const messages = await getMessages(id, 50, 0, undefined, undefined, checkAccount);
    checkAccount();
    for (const message of messages) {
      if (message.role !== "user") continue;
      const title = usableTitle(message.content);
      if (title) return titleFromLearningText(title);
    }
  } catch { /* A missing transcript must not hide an existing lesson. */ }
  return null;
}

/** The account's saved lessons, from any device. Fails when another account signs in before the list is complete. */
export async function discoverServerLearningSessions({ recoverTitles = true, account = signedInAccount() }: {
  recoverTitles?: boolean;
  account?: ReturnType<typeof signedInAccount>;
} = {}): Promise<LearningSessionRecord[]> {
  // A switch away and back during one request still invalidates the result.
  const stop = onIdentityChange(account.changed);
  try {
    return await discover(recoverTitles, account.check);
  } finally {
    stop();
  }
}

async function discover(recoverTitles: boolean, checkAccount: () => string | null) {
  checkAccount();
  const remote = await listSessions(checkAccount);
  const localScope = checkAccount();
  let deleted = new Set<string>();
  // This only filters the local resume index; server authorization and fact
  // ownership still come from Octos, never from this browser selection.
  if (localScope) {
    try { deleted = new Set(await new DeviceHistoryQueue().deletedSessionIds(localScope)); }
    catch { /* A local read failure cannot manufacture a server-side deletion. */ }
  }
  const sessions = remote.filter(session => session.id.startsWith("learn-") && !deleted.has(session.id));
  const result: LearningSessionRecord[] = [];
  for (let start = 0; start < sessions.length; start += FILE_LIST_LIMIT) {
    checkAccount();
    // Drain siblings before propagating a failure so a retry cannot
    // overlap the outstanding file requests from this batch.
    const batch = await Promise.allSettled(sessions.slice(start, start + FILE_LIST_LIMIT).map(async session => {
      // File-list errors propagate: an incomplete discovery must never be
      // treated as authoritative evidence for deleting the local index.
      const files = await listFiles(session.id, checkAccount);
      const scope = checkAccount() ?? "anonymous";
      if (!files.some(file => isOllLessonArtifact(file) || isSelectionEnhancementArtifact(file))) return null;
      const createdAt = sessionTimestamp(session.id);
      return { id: session.id, status: "paused" as const,
        title: usableTitle(session.title) ?? usableTitle(getLearningSession(session.id, scope)?.title) ?? (recoverTitles ? await recoverTitle(session.id, files, checkAccount) : null) ?? tr("已保存的学习"),
        createdAt, updatedAt: createdAt };
    }));
    checkAccount();
    for (const entry of batch) {
      if (entry.status === "rejected") throw entry.reason;
      if (entry.value) result.push(entry.value);
    }
  }
  // A board may have been deleted while another batch was in flight.
  const owner = checkAccount();
  if (owner) {
    const latest = await new DeviceHistoryQueue().deletedSessionIds(owner);
    checkAccount();
    for (const id of latest) deleted.add(id);
  }
  return result.filter(({ id }) => !deleted.has(id) && !isDeletedBoard(owner ?? "anonymous", id));
}
