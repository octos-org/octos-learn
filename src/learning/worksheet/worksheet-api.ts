import { getToken } from "@/api/client";
import { API_BASE } from "@/lib/constants";
import { DeviceHistoryQueue } from "../history/device-queue";
import { historyRequestTimeout } from "../history/request-timeout";
import { resolveHistoryIdentity, type HistoryIdentity } from "../history/synchronize";
import type { WorksheetState, WorksheetSubmissionRequest } from "./worksheet-contract";
import type { QuizChoice, WorksheetRequest } from "./worksheet-entry";
import type { WorksheetTranscription } from "./worksheet-transcription";

export interface OpenMistake {
  family_id: string;
  topic: Exclude<QuizChoice["topic"], "mixed"> | "arithmetic";
  taxonomy_topic_id: string;
  level: number;
  section_id: "main" | "warm_up";
  missed_count: number;
  last_missed_at: string;
  last_missed_worksheet_id: string;
  last_missed_item_id: string;
  session_id: string;
  sample_prompt: string;
}
export interface MistakeBookData { open_count: number; cleared_count: number; open: OpenMistake[] }

export class WorksheetRequestError extends Error {
  readonly status: number;
  constructor(status: number) { super(`worksheet request failed (${status})`); this.status = status; }
}
export class NoOpenMistakes extends WorksheetRequestError {
  constructor() { super(409); }
}
/** The page is signed in to another account now: nothing of this request may be used. */
export class WorksheetAccountChanged extends Error {}

/** What the service takes in one request. A larger one is refused here, where the reason is certain. */
const LARGEST_REQUEST = 8 * 1024 * 1024;

/**
 * The service answered that it will not take this request, now or later: nothing was recorded, and sending the same
 * again cannot help. Any other failure leaves open whether it arrived.
 */
export const isWorksheetRefusal = (error: unknown): error is WorksheetRequestError => error instanceof WorksheetRequestError
  && error.status >= 400 && error.status < 500 && ![401, 403, 408, 409, 425, 429].includes(error.status);

/**
 * The worksheet service for one signed-in account. The server takes the account from the login; the name sent with it
 * is checked there, so that work of one account is never stored in another.
 */
export class WorksheetApi {
  private readonly identity: HistoryIdentity;
  private readonly fetcher: typeof fetch;
  constructor(identity: HistoryIdentity, fetcher: typeof fetch = (input, init) => fetch(input, init)) { this.identity = identity; this.fetcher = fetcher; }
  get owner() { return this.identity.owner; }

  private checkAccount() { if (getToken() !== this.identity.token) throw new WorksheetAccountChanged(); }
  private async request<T extends object>(path: string, body?: unknown): Promise<T> {
    this.checkAccount();
    const text = body === undefined ? undefined : JSON.stringify(body);
    if (text !== undefined && new TextEncoder().encode(text).length > LARGEST_REQUEST) throw new WorksheetRequestError(413);
    const response = await this.fetcher(`${API_BASE}/api/learn/history/worksheets${path}`, {
      method: text === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${this.identity.token}`, "X-Learning-Owner": this.identity.owner, ...(text === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(text === undefined ? {} : { body: text }),
      redirect: "error", signal: historyRequestTimeout(15000),
    });
    this.checkAccount();
    if (response.status === 409 && path === "") {
      const conflict = await response.json().catch(() => null);
      this.checkAccount();
      if (conflict?.code === "no_open_mistakes") throw new NoOpenMistakes();
    }
    if (!response.ok) throw new WorksheetRequestError(response.status);
    const state = await response.json() as T & { profile_id?: string };
    this.checkAccount();
    if (state.profile_id !== this.identity.owner) throw new WorksheetAccountChanged();
    return state;
  }
  /** The boards of this account that hold a worksheet, newest first. */
  boards() { return this.request<{ boards: { session_id: string; title: string; created_at: string }[] }>(""); }
  mistakes() { return this.request<MistakeBookData>("/mistakes"); }
  forSession(sessionId: string) { return this.request<WorksheetState>(`?session_id=${encodeURIComponent(sessionId)}`); }
  create(sessionId: string, request: WorksheetRequest & { diagrams?: boolean }, language: string) {
    return this.request<WorksheetState>("", { session_id: sessionId, language, diagrams: true, ...request });
  }
  submit(worksheetId: string, submission: WorksheetSubmissionRequest) {
    return this.request<WorksheetState>(`/${encodeURIComponent(worksheetId)}/submissions`, submission);
  }
  private onSubmission<T extends object = WorksheetState>(worksheetId: string, submissionId: string, action: string, body: unknown) {
    return this.request<T>(`/${encodeURIComponent(worksheetId)}/submissions/${encodeURIComponent(submissionId)}/${action}`, body);
  }
  transcription(reading: WorksheetTranscription) {
    return this.onSubmission(reading.worksheet_id, reading.submission_id, "transcription", reading);
  }
  /** `revision`: of the result the learner was looking at. 409 when it has changed since. */
  confirm(worksheetId: string, submissionId: string, confirmation: { item_id: string; revision: number; text?: string; texts?: string[] }) {
    return this.onSubmission<WorksheetState & { unreadable?: true }>(worksheetId, submissionId, "confirmations", confirmation);
  }
  linkLesson(worksheetId: string, submissionId: string, itemId: string, turnId: string) {
    return this.onSubmission(worksheetId, submissionId, "lessons", { item_id: itemId, turn_id: turnId });
  }
}

/** Offline, the account this device last confirmed for the same login is used: enough to show what is stored here. */
export async function openWorksheetApi(token: string | null): Promise<WorksheetApi> {
  if (!token) throw new WorksheetAccountChanged();
  return new WorksheetApi(await resolveHistoryIdentity(API_BASE, token, new DeviceHistoryQueue()));
}
