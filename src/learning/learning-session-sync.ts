import { tr } from "@/i18n";
import { getMessages, getSessionFiles, listSessions, type SessionFileInfo } from "@/api/sessions";
import { DeviceHistoryQueue } from "./history/device-queue";
import { getSelectedProfileId } from "@/api/client";
import { buildApiHeaders } from "@/api/client";
import { buildFileUrl } from "@/api/files";
import { stripLearningContext } from "./learning-context";
import { lessonPlainText } from "./oll/lesson-text";
import { getLearningSession, isSubstantiveLearningText, titleFromLearningText, type LearningSessionRecord } from "./learning-session-store";
import { isOllLessonArtifact } from "./oll/oll-artifacts";
import { isSelectionEnhancementArtifact } from "./selection-enhancements";
import { listWorksheetBoards } from "./worksheet/worksheet-boards";

function sessionTimestamp(sessionId: string): number {
  const value = Number(/^learn-(\d+)/.exec(sessionId)?.[1]);
  return Number.isFinite(value) && value > 0 ? value : Date.now();
}

function usableTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = stripLearningContext(value);
  return text && !text.startsWith("[[LEARNING_") && !["已保存的学习", "新的学习"].some(title => [tr(title, {}, "zh-CN"), tr(title, {}, "en-US")].includes(text))
    && isSubstantiveLearningText(text) ? text : null;
}

async function recoverTitle(id: string, files: SessionFileInfo[]): Promise<string | null> {
  // Prefer a complete saved lesson to a streaming fragment. Never materialize
  // or regenerate a lesson just to restore its display title.
  const lessons = files.filter(isOllLessonArtifact).sort((a, b) =>
    Number(a.filename.includes(".part-")) - Number(b.filename.includes(".part-")));
  for (const file of lessons.slice(0, 3)) {
    try {
      const response = await fetch(
        buildFileUrl(file.path, { sessionId: id, workspaceScoped: true }),
        { headers: buildApiHeaders() },
      );
      if (!response.ok) continue;
      const data = await response.json();
      // A lesson title may carry inline math; the session list shows plain text.
      const title = usableTitle(typeof data?.lesson?.title === "string" ? lessonPlainText(data.lesson.title) : undefined);
      if (title) return title;
    } catch { /* Try another saved source; title recovery is non-destructive. */ }
  }
  try {
    const messages = await getMessages(id, 50);
    for (const message of messages) {
      if (message.role !== "user") continue;
      const title = usableTitle(message.content);
      if (title) return titleFromLearningText(title);
    }
  } catch { /* A missing transcript must not hide an existing lesson. */ }
  return null;
}

export async function discoverServerLearningSessions(options: { recoverTitles?: boolean } = {}): Promise<LearningSessionRecord[]> {
  const recoverTitles = options.recoverTitles !== false;
  const [remote, worksheetBoards] = await Promise.all([listSessions(), listWorksheetBoards()]);
  let deleted = new Set<string>();
  const localScope = getSelectedProfileId();
  // This only filters the local resume index; server authorization and fact
  // ownership still come from Octos, never from this browser selection.
  if (localScope) {
    try { deleted = new Set(await new DeviceHistoryQueue().deletedSessionIds(localScope)); }
    catch { /* A local read failure cannot manufacture a server-side deletion. */ }
  }
  const sessions = remote.filter(session => session.id.startsWith("learn-") && !deleted.has(session.id));
  const result: LearningSessionRecord[] = [];
  // Keep network concurrency bounded for accounts with a long history.
  const batchSize = recoverTitles ? 6 : Math.max(1, sessions.length);
  for (let start = 0; start < sessions.length; start += batchSize) {
    const batch = await Promise.all(sessions.slice(start, start + batchSize).map(async session => {
      // File-list errors propagate: an incomplete discovery must never be
      // treated as authoritative evidence for deleting the local index.
      const files = await getSessionFiles(session.id);
      if (!files.some(file => isOllLessonArtifact(file) || isSelectionEnhancementArtifact(file))) return null;
      const createdAt = sessionTimestamp(session.id);
      return { id: session.id, status: "paused" as const,
        title: usableTitle(session.title) ?? usableTitle(getLearningSession(session.id)?.title) ?? (recoverTitles ? await recoverTitle(session.id, files) : null) ?? tr("已保存的学习"),
        createdAt, updatedAt: createdAt };
    }));
    for (const session of batch) if (session) result.push(session);
  }
  // A board that holds only a worksheet has no lesson to be found by.
  const found = new Set(result.map(session => session.id));
  for (const board of worksheetBoards) {
    if (found.has(board.session_id) || deleted.has(board.session_id)) continue;
    const createdAt = sessionTimestamp(board.session_id);
    result.push({ id: board.session_id, status: "paused", title: usableTitle(getLearningSession(board.session_id)?.title) ?? board.title, createdAt, updatedAt: createdAt });
  }
  return result;
}
