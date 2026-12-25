import type { InkSelectionBounds } from "octos-lesson-language/ink-runtime";
import {
  loadRecoverableJson,
  writeRecoverableJson,
} from "./recoverable-storage";

export type WhiteboardQuestionStatus = "pending" | "answered" | "failed";

export interface WhiteboardQuestionRecord {
  id: string;
  sessionId: string;
  text: string;
  origin: "composer" | "selection";
  createdAt: string;
  status: WhiteboardQuestionStatus;
  /** Surface reserved while a selection answer is being generated. */
  answerPresentation?: "card" | "board-writing" | "lesson";
  error?: string;
  errorCode?: string;
  /** Compilation provenance for the course delivered in this turn. */
  lessonPlugins?: Record<string, string>;
  /** Exact session-scoped camera frame submitted with this question. */
  imagePath?: string;
  /** Profile that owned imagePath at upload time. */
  imageProfileId?: string;
  source?: {
    sourceId: string;
    bounds: InkSelectionBounds;
  };
  position?: {
    x: number;
    y: number;
  };
  /** The worksheet question this lesson was asked to explain. */
  worksheet?: { worksheetId: string; itemId: string; hasScratchImage?: boolean };
}

const STORAGE_PREFIX = "octos-learning-questions:v1:";

export function parseLessonPlugins(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const plugins = Object.entries(value);
  if (plugins.some(([id, version]) =>
    !/^[a-z][a-z0-9_-]{0,31}$/.test(id)
    || typeof version !== "string"
    || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version))) return;
  return Object.fromEntries(plugins);
}

export function whiteboardQuestionsStorageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validBounds(value: unknown): value is InkSelectionBounds {
  if (!value || typeof value !== "object") return false;
  const bounds = value as Record<string, unknown>;
  return finiteNumber(bounds.x)
    && finiteNumber(bounds.y)
    && finiteNumber(bounds.width)
    && finiteNumber(bounds.height)
    && bounds.width >= 0
    && bounds.height >= 0;
}

function validQuestion(
  value: unknown,
  sessionId: string,
): value is WhiteboardQuestionRecord {
  if (!value || typeof value !== "object") return false;
  const question = value as Record<string, unknown>;
  if (
    typeof question.id !== "string"
    || question.sessionId !== sessionId
    || typeof question.text !== "string"
    || question.text.length === 0
    || (question.origin !== "composer" && question.origin !== "selection")
    || typeof question.createdAt !== "string"
    || (question.status !== "pending" && question.status !== "answered" && question.status !== "failed")
  ) return false;
  if (question.errorCode !== undefined && typeof question.errorCode !== "string") return false;
  if (question.lessonPlugins !== undefined && !parseLessonPlugins(question.lessonPlugins)) return false;
  if (question.error !== undefined && typeof question.error !== "string") {
    return false;
  }
  if (
    question.answerPresentation !== undefined
    && question.answerPresentation !== "card"
    && question.answerPresentation !== "board-writing"
    && question.answerPresentation !== "lesson"
  ) return false;
  if (question.imagePath !== undefined && typeof question.imagePath !== "string") {
    return false;
  }
  if (
    question.imageProfileId !== undefined
    && typeof question.imageProfileId !== "string"
  ) {
    return false;
  }
  if (question.position !== undefined) {
    if (!question.position || typeof question.position !== "object") return false;
    const position = question.position as Record<string, unknown>;
    if (!finiteNumber(position.x) || !finiteNumber(position.y)) return false;
  }
  if (question.worksheet !== undefined) {
    const link = question.worksheet as Record<string, unknown> | null;
    if (link?.hasScratchImage !== undefined && typeof link.hasScratchImage !== "boolean") return false;
    if (typeof link?.worksheetId !== "string" || typeof link.itemId !== "string") return false;
  }
  if (question.origin === "selection") {
    if (!question.source || typeof question.source !== "object") return false;
    const source = question.source as Record<string, unknown>;
    if (typeof source.sourceId !== "string" || !validBounds(source.bounds)) {
      return false;
    }
  }
  return true;
}

export function isCourseWhiteboardQuestion(
  question: WhiteboardQuestionRecord,
): boolean {
  return question.origin === "composer"
    || question.answerPresentation === "lesson";
}

export function loadWhiteboardQuestions(
  sessionId: string,
  storage: Storage = localStorage,
): WhiteboardQuestionRecord[] {
  return tryLoadWhiteboardQuestions(sessionId, storage) ?? [];
}

/** A missing key is an empty board. An unreadable board cannot confirm that a question is gone. */
export function tryLoadWhiteboardQuestions(
  sessionId: string,
  storage: Storage = localStorage,
): WhiteboardQuestionRecord[] | null {
  return loadRecoverableJson<WhiteboardQuestionRecord[] | null>({
    storage,
    key: whiteboardQuestionsStorageKey(sessionId),
    fallback: (reason) => reason === "missing" ? [] : null,
    decode: (parsed) => {
      if (!Array.isArray(parsed)
        || parsed.some((value) => !validQuestion(value, sessionId))) {
        throw new Error("invalid whiteboard question state");
      }
      return [...parsed as WhiteboardQuestionRecord[]].sort((left, right) =>
        left.createdAt.localeCompare(right.createdAt));
    },
  });
}

export function saveWhiteboardQuestions(
  sessionId: string,
  questions: WhiteboardQuestionRecord[],
  storage: Storage = localStorage,
): boolean {
  if (questions.some((question) => !validQuestion(question, sessionId))) return false;
  return writeRecoverableJson(
    storage,
    whiteboardQuestionsStorageKey(sessionId),
    questions,
  );
}

export function hasSavedWhiteboardQuestion(
  sessionId: string,
  storage: Storage = localStorage,
): boolean {
  return loadWhiteboardQuestions(sessionId, storage).length > 0;
}
