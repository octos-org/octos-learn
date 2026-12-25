import { beforeEach, describe, expect, it } from "vitest";
import {
  hasSavedWhiteboardQuestion,
  loadWhiteboardQuestions,
  saveWhiteboardQuestions,
  tryLoadWhiteboardQuestions,
  whiteboardQuestionsStorageKey,
  type WhiteboardQuestionRecord,
} from "./whiteboard-questions";
import { isRecoverableStorageLocked } from "./recoverable-storage";

describe("whiteboard questions", () => {
  beforeEach(() => localStorage.clear());

  it("distinguishes a missing or empty board from unreadable question records", () => {
    const sessionId = "learn-question-read";
    const key = whiteboardQuestionsStorageKey(sessionId);
    expect(tryLoadWhiteboardQuestions(sessionId)).toEqual([]);
    localStorage.setItem(key, "[]");
    expect(tryLoadWhiteboardQuestions(sessionId)).toEqual([]);
    const malformed = { id: "turn-1", sessionId, text: "42", origin: "composer", createdAt: "2026-12-01", status: ["pending"] };
    for (const raw of ["{", "[{}]", JSON.stringify([malformed])]) {
      localStorage.setItem(key, raw);
      expect(tryLoadWhiteboardQuestions(sessionId)).toBeNull();
      expect(loadWhiteboardQuestions(sessionId)).toEqual([]);
      expect(localStorage.getItem(key)).toBe(raw);
    }
  });

  it("preserves the learner's exact question, source and state", () => {
    const sessionId = "learn-question-store";
    const question: WhiteboardQuestionRecord = {
      id: "turn-1",
      sessionId,
      text: "  为什么 y=x² 的图像是这样？\n请结合我圈出的部分。  ",
      origin: "selection",
      createdAt: "2026-08-17T15:00:00.000Z",
      status: "failed",
      answerPresentation: "card",
      error: "当前公式暂不支持生成函数图像",
      source: {
        sourceId: "source-1",
        bounds: { x: 10, y: 20, width: 90, height: 40 },
      },
    };

    saveWhiteboardQuestions(sessionId, [question]);

    expect(loadWhiteboardQuestions(sessionId)).toEqual([question]);
    expect(hasSavedWhiteboardQuestion(sessionId)).toBe(true);
  });

  it("keeps the worksheet question a lesson explains, and refuses a damaged link", () => {
    const question: WhiteboardQuestionRecord = { id: "turn-1", sessionId: "learn-a", text: "讲讲第 2 题", origin: "composer",
      createdAt: "2026-12-01T00:00:00.000Z", status: "pending", worksheet: { worksheetId: "sheet-1", itemId: "b" } };
    saveWhiteboardQuestions("learn-a", [question]);
    expect(loadWhiteboardQuestions("learn-a")).toEqual([question]);
    localStorage.setItem(whiteboardQuestionsStorageKey("learn-a"), JSON.stringify([{ ...question, worksheet: { itemId: 2 } }]));
    expect(loadWhiteboardQuestions("learn-a")).toEqual([]);
  });

  it("ignores records belonging to another session", () => {
    const key = whiteboardQuestionsStorageKey("learn-a");
    const raw = JSON.stringify([{
        id: "turn-1",
        sessionId: "learn-b",
        text: "不应串到另一块白板",
        origin: "composer",
        createdAt: "2026-08-17T15:00:00.000Z",
        status: "answered",
      }]);
    localStorage.setItem(key, raw);

    expect(loadWhiteboardQuestions("learn-a")).toEqual([]);
    expect(localStorage.getItem(key)).toBe(raw);
    expect(isRecoverableStorageLocked(localStorage, key)).toBe(true);
    saveWhiteboardQuestions("learn-a", []);
    expect(localStorage.getItem(key)).toBe(raw);
  });
});
