import { getToken } from "@/api/client";
import { API_BASE } from "@/lib/constants";
import { historyRequestTimeout } from "../history/request-timeout";
import type { WorksheetState, WorksheetSubmissionRequest } from "./worksheet-contract";
import type { WorksheetTranscription } from "./worksheet-transcription";

export class WorksheetRequestError extends Error {
  readonly status: number;
  constructor(status: number) { super(`worksheet request failed (${status})`); this.status = status; }
}

/** The worksheet service. The account comes from the login on the server side, never from the page. */
export class WorksheetApi {
  private readonly fetcher: typeof fetch;
  constructor(fetcher: typeof fetch = (input, init) => fetch(input, init)) { this.fetcher = fetcher; }

  private async request<T>(path: string, body?: unknown): Promise<T> {
    const token = getToken();
    const response = await this.fetcher(`${API_BASE}/api/learn/history/worksheets${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", signal: historyRequestTimeout(15000),
    });
    if (!response.ok) throw new WorksheetRequestError(response.status);
    return await response.json() as T;
  }
  forSession(sessionId: string) { return this.request<WorksheetState>(`?session_id=${encodeURIComponent(sessionId)}`); }
  create(sessionId: string, packId: string, language: string) {
    return this.request<WorksheetState>("", { session_id: sessionId, pack_id: packId, language });
  }
  submit(worksheetId: string, submission: WorksheetSubmissionRequest) {
    return this.request<WorksheetState>(`/${encodeURIComponent(worksheetId)}/submissions`, submission);
  }
  private onSubmission<T = WorksheetState>(worksheetId: string, submissionId: string, action: string, body: unknown) {
    return this.request<T>(`/${encodeURIComponent(worksheetId)}/submissions/${encodeURIComponent(submissionId)}/${action}`, body);
  }
  transcription(reading: WorksheetTranscription) {
    return this.onSubmission(reading.worksheet_id, reading.submission_id, "transcription", reading);
  }
  confirm(worksheetId: string, submissionId: string, itemId: string, text: string) {
    return this.onSubmission<WorksheetState & { unreadable?: true }>(worksheetId, submissionId, "confirmations", { item_id: itemId, text });
  }
  linkLesson(worksheetId: string, submissionId: string, itemId: string, turnId: string) {
    return this.onSubmission(worksheetId, submissionId, "lessons", { item_id: itemId, turn_id: turnId });
  }
}
