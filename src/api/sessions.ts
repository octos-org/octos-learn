import type {
  SessionInfo,
  MessageInfo,
  BackgroundTaskInfo,
  ServerStatus,
} from "./types";
import {
  BridgeRpcError,
  BridgeStoppedError,
  BridgeTimeoutError,
  METHODS,
} from "@/runtime/ui-protocol-bridge";
import { ensureAuxBridge } from "@/runtime/ui-protocol-runtime";
import {
  MESSAGES_PAGE_LIMIT_CAP,
  MESSAGES_PAGE_OFFSET_CAP,
} from "@/lib/constants";

export interface SessionFileInfo {
  filename: string;
  path: string;
  size_bytes: number;
  modified_at: string;
}

export interface SessionWorkspaceCheckInfo {
  spec: string;
  passed: boolean;
  reason?: string | null;
}

export interface SessionWorkspaceArtifactInfo {
  name: string;
  pattern: string;
  present: boolean;
  matches: string[];
}

export interface SessionWorkspaceContractInfo {
  repo_label: string;
  kind: string;
  slug: string;
  policy_managed: boolean;
  revision?: string | null;
  dirty: boolean;
  ready: boolean;
  error?: string | null;
  turn_end_checks: SessionWorkspaceCheckInfo[];
  completion_checks: SessionWorkspaceCheckInfo[];
  artifacts: SessionWorkspaceArtifactInfo[];
}

export interface SessionStatusInfo {
  active: boolean;
  has_deferred_files: boolean;
  has_bg_tasks: boolean;
}

export interface SessionMessagesPage {
  messages: MessageInfo[];
  has_more: boolean;
  next_offset: number;
}

export interface SessionSnapshot {
  status: SessionStatusInfo;
  files: SessionFileInfo[];
  tasks: BackgroundTaskInfo[];
}

function translateBridgeError(err: unknown): Error {
  if (err instanceof BridgeRpcError) {
    return new Error(err.message);
  }
  if (err instanceof BridgeTimeoutError) {
    return new Error(err.message);
  }
  if (err instanceof BridgeStoppedError) {
    return new Error(err.message);
  }
  if (err instanceof Error) return err;
  return new Error(String(err));
}

type CheckAccount = () => string | null;

async function callAuxWs<T>(method: string, params: unknown, checkAccount?: CheckAccount): Promise<T> {
  const bridge = await ensureAuxBridge();
  // Discovery persists these results. Check the actual socket selected by
  // the runtime, including calls parked through a reconnect.
  const checkSocket = () => {
    if (checkAccount && !bridge.matchesAccount(checkAccount())) throw new Error("The account changed");
  };
  try {
    checkSocket();
    const result = await bridge.callMethod<T>(method, params);
    checkSocket();
    return result;
  } catch (err) {
    throw translateBridgeError(err);
  }
}

export async function listSessions(checkAccount?: CheckAccount): Promise<SessionInfo[]> {
  const result = await callAuxWs<{ sessions: SessionInfo[] }>(
    METHODS.SESSION_LIST,
    {},
    checkAccount,
  );
  return result.sessions ?? [];
}

function clampPagination(limit: number, offset: number): {
  limit: number;
  offset: number;
} {
  const clampedLimit = Math.max(
    0,
    Math.min(MESSAGES_PAGE_LIMIT_CAP, Math.floor(limit)),
  );
  const clampedOffset = Math.max(
    0,
    Math.min(MESSAGES_PAGE_OFFSET_CAP, Math.floor(offset)),
  );
  return { limit: clampedLimit, offset: clampedOffset };
}

export async function getMessages(
  sessionId: string,
  limit = 500,
  offset = 0,
  sinceSeq?: number,
  topic?: string,
  checkAccount?: CheckAccount,
): Promise<MessageInfo[]> {
  const { limit: clampedLimit, offset: clampedOffset } = clampPagination(
    limit,
    offset,
  );
  const params: Record<string, unknown> = {
    session_id: sessionId,
    limit: clampedLimit,
    offset: clampedOffset,
  };
  if (
    typeof sinceSeq === "number" &&
    Number.isFinite(sinceSeq) &&
    sinceSeq >= 0
  ) {
    params.since_seq = sinceSeq;
  }
  const trimmedTopic = topic?.trim();
  if (trimmedTopic) params.topic = trimmedTopic;
  const result = await callAuxWs<SessionMessagesPage>(
    METHODS.SESSION_MESSAGES_PAGE,
    params,
    checkAccount,
  );
  return result.messages ?? [];
}

export async function getMessagesPage(
  sessionId: string,
  limit = 500,
  offset = 0,
  sinceSeq?: number,
  topic?: string,
): Promise<SessionMessagesPage> {
  const { limit: clampedLimit, offset: clampedOffset } = clampPagination(
    limit,
    offset,
  );
  const params: Record<string, unknown> = {
    session_id: sessionId,
    limit: clampedLimit,
    offset: clampedOffset,
  };
  if (
    typeof sinceSeq === "number" &&
    Number.isFinite(sinceSeq) &&
    sinceSeq >= 0
  ) {
    params.since_seq = sinceSeq;
  }
  const trimmedTopic = topic?.trim();
  if (trimmedTopic) params.topic = trimmedTopic;
  return callAuxWs<SessionMessagesPage>(
    METHODS.SESSION_MESSAGES_PAGE,
    params,
  );
}

export interface SessionForkResult {
  new_session_id: string;
  parent_session_id: string;
  copied_messages: number;
}

/**
 * `session/fork` — branch a NEW session off `sessionId`, copying its
 * full history (server default) and recording parent lineage. The
 * server derives the child key from the parent's key shape; for the
 * SPA's raw `web-*` handles the child id comes back verbatim.
 * MUTATING; refuses unknown parents and existing child ids.
 */
export async function forkSession(
  sessionId: string,
  newChatId: string,
): Promise<SessionForkResult> {
  return await callAuxWs<SessionForkResult>(METHODS.SESSION_FORK, {
    session_id: sessionId,
    new_chat_id: newChatId,
  });
}

export async function deleteSession(sessionId: string): Promise<void> {
  await callAuxWs<Record<string, never>>(METHODS.SESSION_DELETE, {
    session_id: sessionId,
  });
}

export interface SessionCompactResult {
  session_id: string;
  compacted: boolean;
  token_estimate_before: number;
  token_estimate_after: number | null;
}

/**
 * `session/compact` — force a context-compaction pass on the session NOW,
 * bypassing the auto-compaction threshold (web parity for the CLI
 * `/compact` command; server octos#1671). `sessionId` must be the SCOPED
 * id (`web-…#topic` for a topic bucket): the RPC takes the key verbatim,
 * there is no separate topic param. The server emits the usual
 * `context/compaction_started|completed` lifecycle events around the
 * pass, so `CompactionIndicator` renders the progress + outcome notice;
 * the returned stats are a convenience for the caller. MUTATING. Old
 * servers reject with method-not-found — surface that instead of
 * retrying.
 */
export async function compactSession(
  sessionId: string,
): Promise<SessionCompactResult> {
  return await callAuxWs<SessionCompactResult>(METHODS.SESSION_COMPACT, {
    session_id: sessionId,
  });
}

export async function getSessionStatus(
  sessionId: string,
  topic?: string,
): Promise<SessionStatusInfo> {
  const params: Record<string, unknown> = { session_id: sessionId };
  const trimmedTopic = topic?.trim();
  if (trimmedTopic) params.topic = trimmedTopic;
  const result = await callAuxWs<{ status: SessionStatusInfo }>(
    METHODS.SESSION_STATUS_GET,
    params,
  );
  return result.status;
}

export async function getSessionFiles(
  sessionId: string,
  checkAccount?: CheckAccount,
): Promise<SessionFileInfo[]> {
  const result = await callAuxWs<{ files: SessionFileInfo[] }>(
    METHODS.SESSION_FILES_LIST,
    { session_id: sessionId },
    checkAccount,
  );
  return result.files ?? [];
}

export async function getSessionWorkspaceContract(
  sessionId: string,
): Promise<SessionWorkspaceContractInfo[]> {
  const result = await callAuxWs<{
    contracts: SessionWorkspaceContractInfo[];
  }>(METHODS.SESSION_WORKSPACE_GET, { session_id: sessionId });
  return result.contracts ?? [];
}

export async function getSessionTasks(
  sessionId: string,
  topic?: string,
): Promise<BackgroundTaskInfo[]> {
  const params: Record<string, unknown> = { session_id: sessionId };
  const trimmedTopic = topic?.trim();
  if (trimmedTopic) params.topic = trimmedTopic;
  const result = await callAuxWs<{ tasks: BackgroundTaskInfo[] }>(
    METHODS.SESSION_TASKS_LIST,
    params,
  );
  return result.tasks ?? [];
}

export async function getSessionSnapshot(
  sessionId: string,
  topic?: string,
): Promise<SessionSnapshot> {
  const params: Record<string, unknown> = { session_id: sessionId };
  const trimmedTopic = topic?.trim();
  if (trimmedTopic) params.topic = trimmedTopic;
  const result = await callAuxWs<SessionSnapshot>(
    METHODS.SESSION_SNAPSHOT,
    params,
  );
  return {
    status: result.status,
    files: result.files ?? [],
    tasks: result.tasks ?? [],
  };
}

export async function setSessionTitle(
  sessionId: string,
  title: string,
): Promise<{ session_id: string; title: string }> {
  return callAuxWs<{ session_id: string; title: string }>(
    METHODS.SESSION_TITLE_SET,
    { session_id: sessionId, title },
  );
}

export async function getStatus(): Promise<ServerStatus> {
  const result = await callAuxWs<{ status: ServerStatus }>(
    METHODS.SYSTEM_STATUS_GET,
    {},
  );
  return result.status;
}
