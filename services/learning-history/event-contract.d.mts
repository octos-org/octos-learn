import type { WorksheetStyle, WorksheetTopic } from "./worksheet-request.mjs";

type FamilyOutcomes = Record<string, { correct: number; incorrect: number }>;
type ClearedMistakes = { family_id: string; source_worksheet_id: string | null }[];
type WorksheetTopicResults = Record<string, { attempted: number; correct: number }>;
export interface WorksheetSettlementDetails {
  family_outcomes?: FamilyOutcomes;
  cleared_mistakes?: ClearedMistakes;
  remaining_open_mistakes?: number;
  attempted?: number;
  topic_results?: WorksheetTopicResults;
  style?: WorksheetStyle;
  topic_correct?: Partial<Record<WorksheetTopic, number>>;
  warm_up_perfect?: boolean;
  learner_corrections?: number;
  source_explained?: boolean;
}

export interface HistoryCourse { kind: "course-pack" | "generated"; id: string; version: string; sha256?: string }
export type HistoryKind = "question_submitted" | "question_routed" | "answer_delivered" | "request_failed" | "course_delivered" | "run_started" | "playback_position" | "beat_completed" | "narration_ended" | "task_attempt" | "task_hint" | "lesson_taught" | "worksheet_settled";
export interface HistoryEvent {
  version: 1; id: string; kind: HistoryKind; occurred_at: string; device_id: string; session_id: string;
  question_id?: string; run_id: string; log_id?: string; course?: HistoryCourse;
  data: Record<string, string | number | string[] | boolean | FamilyOutcomes | ClearedMistakes | WorksheetTopicResults | Partial<Record<WorksheetTopic, number>>> & WorksheetSettlementDetails;
}
export const HISTORY_VERSION: 1;
export const SERVICE_KINDS: readonly HistoryKind[];
export const HISTORY_BATCH_LIMIT: 100;
export class HistoryValidationError extends Error {}
export function validateHistoryEvent(candidate: unknown): HistoryEvent;
export function canonicalHistoryJson(value: unknown): string;
export function historyCourseKey(value: HistoryCourse): string;
