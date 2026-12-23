import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { adoptLearningSession, listLearningSessions } from "../learning-session-store";
import { SessionList } from "../history/session-list";
import { markBoardDeleted } from "../deleted-boards";
import type { WorksheetApi } from "./worksheet-api";
import { findWorksheetBoards } from "./worksheet-boards";

const api = vi.hoisted(() => ({ lessons: vi.fn(), boards: vi.fn() }));
vi.mock("@/api/sessions", () => ({ listSessions: api.lessons, getSessionFiles: async () => [{ filename: "one.octos-lesson.json", path: "/lesson.json" }], getMessages: async () => [] }));
vi.mock("./worksheet-api", async (original) => ({ ...await original<object>(), openWorksheetApi: async () => ({ owner: localStorage.getItem("selected_profile"), boards: api.boards }) }));

const connect = async () => ({ owner: "alice", boards: api.boards }) as unknown as WorksheetApi;
const signIn = (name: string) => { localStorage.setItem("octos_session_token", name); localStorage.setItem("selected_profile", name); window.dispatchEvent(new Event("octos:identity-changed")); };
const board = (id: string, title = "小练习") => ({ session_id: id, title, created_at: "2026-12-22T00:00:00Z" });
const listed = () => listLearningSessions().map(({ id, worksheet }) => [id, Boolean(worksheet)]);
beforeEach(() => { localStorage.clear(); signIn("alice"); vi.resetAllMocks(); api.lessons.mockResolvedValue([]); api.boards.mockResolvedValue({ boards: [] }); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

it("lists the account's worksheet boards here, and forgets the mark when a worksheet is gone", async () => {
  adoptLearningSession({ id: "learn-100-lesson", status: "paused", title: "斜率", createdAt: 100, updatedAt: 100 });
  markBoardDeleted("alice", "learn-300-gone");
  api.boards.mockResolvedValue({ boards: ["learn-300-gone", "learn-200-sheet", "learn-100-lesson"].map((id) => board(id)) });
  await findWorksheetBoards(connect);
  expect(listed()).toEqual([["learn-200-sheet", true], ["learn-100-lesson", true]]);
  expect(listLearningSessions().map(({ title }) => title)).toEqual(["小练习", "斜率"]);
  // Adopting the lesson again does not lose it.
  adoptLearningSession({ id: "learn-100-lesson", status: "paused", title: "斜率", createdAt: 100, updatedAt: 100 });
  api.boards.mockResolvedValue({ boards: [board("learn-100-lesson")] });
  await findWorksheetBoards(connect);
  expect(listed()).toEqual([["learn-200-sheet", false], ["learn-100-lesson", true]]);
});

it("changes nothing after a failure, for another account, or while the prototype is off", async () => {
  api.boards.mockRejectedValueOnce(new Error("offline"));
  await expect(findWorksheetBoards(connect)).rejects.toThrow("offline");
  api.boards.mockImplementationOnce(async () => { signIn("bob"); return { boards: [board("learn-200-alice")] }; });
  await expect(findWorksheetBoards(connect)).rejects.toThrow("account changed");
  expect(listed()).toEqual([]);
  vi.stubEnv("DEV", false);
  api.boards.mockClear();
  await findWorksheetBoards(connect);
  expect(api.boards).not.toHaveBeenCalled();
});

it("shows the next account a list of its own, whatever was still being found for the first", async () => {
  let lessons!: () => void, boards!: () => void;
  api.lessons.mockReturnValueOnce(new Promise((resolve) => { lessons = () => resolve([{ id: "learn-100-alice", title: "爱丽丝的课" }]); }));
  api.boards.mockReturnValueOnce(new Promise((resolve) => { boards = () => resolve({ boards: [board("learn-200-alice", "爱丽丝的练习")] }); }));
  adoptLearningSession({ id: "learn-50-alice", status: "paused", title: "爱丽丝的白板", createdAt: 50, updatedAt: 50 });
  render(<SessionList onSelect={() => undefined} onNew={() => undefined} />);
  expect(screen.getByText("爱丽丝的白板")).toBeTruthy();
  api.lessons.mockResolvedValue([{ id: "learn-300-bob", title: "鲍勃的课" }]);
  await act(async () => signIn("bob"));
  await waitFor(() => expect(screen.getByText("鲍勃的课")).toBeTruthy());
  await act(async () => { lessons(); boards(); });
  expect(screen.queryByText(/爱丽丝/u)).toBeNull();
  expect(listed()).toEqual([["learn-300-bob", false]]);
});

it("shows the lessons though the worksheets cannot be listed, or never are", async () => {
  api.lessons.mockResolvedValue([{ id: "learn-100-lesson", title: "斜率" }]);
  api.boards.mockReturnValue(new Promise(() => undefined));
  render(<SessionList onSelect={() => undefined} onNew={() => undefined} />);
  await waitFor(() => expect(screen.getByText("斜率")).toBeTruthy());
  expect(screen.queryByRole("status")).toBeNull();
});
