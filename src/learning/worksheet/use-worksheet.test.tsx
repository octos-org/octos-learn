import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorksheet } from "./use-worksheet";
import { useClimb } from "./worksheet-onward";
import { awardsHeld } from "../academy/award-events";
import { NoOpenMistakes, WorksheetRequestError, type WorksheetApi } from "./worksheet-api";
import { inkFixture, submittedFixture, worksheetFixture } from "./worksheet-fixture";
import { adoptLearningSession, createProvisionalLearningSession, deleteLearningSession, listWorksheetSessions, promoteLearningSession, sessionStoreKey } from "../learning-session-store";
import { flushLearningDocumentWrites, learningDocument } from "../learning-document-store";
import { loadWorksheetDraft, saveWorksheetDraft } from "./worksheet-draft";
import type { WorksheetItemStatus, WorksheetState, WorksheetSubmissionRequest } from "./worksheet-contract";
import type { WorksheetRequest } from "./worksheet-entry";
import { ReaderUnavailable, type WorksheetReadingOptions, type WorksheetTranscriptionRequest } from "./worksheet-transcription";

const { renderComposite } = vi.hoisted(() => ({ renderComposite: vi.fn(async () => new File(["x"], "sheet.png")) }));
vi.mock("./worksheet-composite", () => ({ answerCrops: () => [], planComposite: () => ({}), renderComposite }));

const reading = { read: vi.fn<(request: WorksheetTranscriptionRequest, options: WorksheetReadingOptions) => Promise<unknown>>(async (request) => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id: request.worksheet_id, submission_id: request.submission_id,
  items: request.items.map(({ item_id }) => ({ item_id, status: "read", text: "42", confidence: "high" })) })) };
function service(state: WorksheetState = { worksheet: null, submission: null }, owner = "alice") {
  const held = { state };
  const api = {
    owner,
    forSession: vi.fn(async () => held.state),
    create: vi.fn(async () => (held.state = { worksheet: worksheetFixture(), submission: null })),
    submit: vi.fn(async (_id: string, request: WorksheetSubmissionRequest) => (held.state = submittedFixture([{ item_id: "a", status: "incorrect" }, { item_id: "b", status: "pending" }], request.submission_id))),
    transcription: vi.fn(async () => (held.state = submittedFixture([{ item_id: "a", status: "incorrect" }, { item_id: "b", status: "correct", revision: 3 }], held.state.submission!.submission_id))),
    confirm: vi.fn(), linkLesson: vi.fn(async () => held.state),
  };
  return { api: api as unknown as WorksheetApi & typeof api, held };
}
const QUIZ: WorksheetRequest = { pack_id: "cn-g2-spring-math", style: "thinking", topic: "mixed", question_count: 5, warmup_count: 3 };
const mount = (api: WorksheetApi, pack?: string, onStarted = vi.fn()) => {
  const connect = async () => api;
  return renderHook(() => useWorksheet({ sessionId: "learn-sheet", request: pack ? QUIZ : undefined, onStarted, connect, transcriber: reading }));
};
const signIn = (account: string) => { localStorage.setItem("octos_session_token", `token-${account}`); window.dispatchEvent(new Event("octos:identity-changed")); };
/** Two accounts on one device, each with its own service. */
const mountShared = (services: Record<string, WorksheetApi>, pack?: string) => {
  const connect = async (token: string | null) => services[token!.replace("token-", "")]!;
  return renderHook(() => useWorksheet({ sessionId: "learn-sheet", request: pack ? QUIZ : undefined, connect, transcriber: reading }));
};
/** An answer held back until it is let go. */
const held = <T,>() => { let release!: (value: T) => void; const answer = new Promise<T>((resolve) => { release = resolve; }); return { answer, release }; };

describe("useWorksheet", () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  beforeEach(() => { localStorage.clear(); renderComposite.mockClear(); vi.stubGlobal("indexedDB", new IDBFactory()); reading.read.mockClear(); });

  it("can dismiss an empty review when another device has already cleared the book", async () => {
    const { api } = service();
    api.create.mockRejectedValueOnce(new NoOpenMistakes());
    const request: WorksheetRequest = { pack_id: "cn-g2-spring-math", mode: "review" };
    const connect = async () => api;
    const { result } = renderHook(() => useWorksheet({ sessionId: "learn-review", request, connect, transcriber: reading }));
    await waitFor(() => expect(result.current.problem).toBe("empty_review"));
    await act(async () => result.current.retry());
    expect(result.current.phase).toBe("none");
    expect(api.create).toHaveBeenCalledOnce();
    expect(reading.read).not.toHaveBeenCalled();
  });

  const towerProgress = (tower_cleared: number, tower_revision: number) => {
    const state = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "correct" }]);
    return { ...state, submission: { ...state.submission!, tower_cleared, tower_revision } };
  };
  const offerClimb = async () => {
    const { api } = service(towerProgress(2, 10));
    const connect = async () => api;
    const onSheet = vi.fn();
    const { result } = renderHook(() => {
      const controller = useWorksheet({ sessionId: "learn-sheet", request: QUIZ, connect, transcriber: reading });
      return useClimb(controller, onSheet);
    });
    await waitFor(() => expect(result.current.climb?.floor).toBe(3));
    return { api, result, onSheet };
  };

  it("lets the learner retry a failed progress check without entering the floor", async () => {
    const { api, result, onSheet } = await offerClimb();
    api.forSession.mockRejectedValueOnce(new Error("offline"));
    await act(async () => result.current.onClimb());
    expect(onSheet).not.toHaveBeenCalled();
    expect([result.current.checking, awardsHeld()]).toEqual([false, false]);
    await act(async () => result.current.onClimb());
    expect(onSheet).toHaveBeenCalledExactlyOnceWith({ mode: "tower", tower_floor: 3 });
  });

  it("does not climb on an older response after a visibility refresh lowered the next floor", async () => {
    const { api, result, onSheet } = await offerClimb();
    const slow = held<WorksheetState>();
    api.forSession.mockReturnValueOnce(slow.answer).mockResolvedValueOnce(towerProgress(1, 12));
    act(() => result.current.onClimb());
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current.climb?.floor).toBe(2);
    await act(async () => slow.release(towerProgress(2, 11)));
    expect(onSheet).not.toHaveBeenCalled();
    expect([result.current.climb?.floor, result.current.checking, awardsHeld()]).toEqual([2, false, false]);
  });

  it("does not climb when a visibility refresh lowers the next floor in the same batch", async () => {
    const { api, result, onSheet } = await offerClimb();
    const climb = held<WorksheetState>(), visibility = held<WorksheetState>();
    api.forSession.mockReturnValueOnce(climb.answer).mockReturnValueOnce(visibility.answer);
    act(() => result.current.onClimb());
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      climb.release(towerProgress(2, 11));
      visibility.release(towerProgress(1, 12));
    });
    expect(onSheet).not.toHaveBeenCalled();
    expect([result.current.climb?.floor, result.current.checking, awardsHeld()]).toEqual([2, false, false]);
  });

  it("does nothing on a board that has no worksheet and was not asked for one", async () => {
    const { api } = service();
    const { result } = mount(api);
    await act(async () => undefined);
    expect(result.current.phase).toBe("none");
    expect(api.forSession).not.toHaveBeenCalled();
  });

  it("does not start a worksheet request when a learner first writes on a new board", async () => {
    const { api } = service();
    const connect = vi.fn(async () => api);
    const { id } = createProvisionalLearningSession();
    renderHook(() => useWorksheet({ sessionId: id, connect, transcriber: reading }));
    await act(async () => { promoteLearningSession(id, "1 + 1"); });
    for (const key of ["theme", "octos:client-services-revision", sessionStoreKey("other")]) {
      await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key })); });
    }
    expect(connect).not.toHaveBeenCalled();
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: sessionStoreKey() })); });
    expect(connect).toHaveBeenCalledOnce();
  });

  it("cancels retries and clears displayed grades on profile-only changes", async () => {
    vi.useFakeTimers();
    signIn("alice");
    const select = (id: string) => {
      localStorage.setItem("selected_profile", id);
      window.dispatchEvent(new Event("octos:identity-changed"));
    };
    select("alice");
    const { api } = service(towerProgress(2, 10));
    api.forSession.mockRejectedValueOnce(new TypeError("offline"));
    const { result } = mount(api, "pack");
    await act(async () => vi.advanceTimersByTimeAsync(100));
    act(() => select("bob"));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(api.forSession).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ phase: "none", submission: null, worksheet: null });
    await act(async () => select("alice"));
    expect(result.current.phase).toBe("submitted");
    act(() => select("bob"));
    expect(result.current).toMatchObject({ owner: null, submission: null, worksheet: null });
    expect(api.create).not.toHaveBeenCalled();
  });

  it("never exposes a draft or grade returned by an API for another selected profile", async () => {
    signIn("alice");
    localStorage.setItem("selected_profile", "bob");
    const { api } = service(towerProgress(2, 10));
    saveWorksheetDraft("alice", { version: 1, worksheet: worksheetFixture(), choices: {} });
    const response = held<WorksheetState>();
    api.forSession.mockReturnValueOnce(response.answer);
    const { result } = mount(api, "pack");
    await act(async () => undefined);
    expect(result.current.worksheet).toBeNull();
    await act(async () => response.release(towerProgress(2, 10)));
    expect(result.current).toMatchObject({ owner: null, worksheet: null, submission: null });
    expect(api.create).not.toHaveBeenCalled();
  });

  it.each(["empty", "failed"])("reopens an %s background lookup when history confirms a worksheet", async (outcome) => {
    const record = { id: "learn-sheet", status: "paused", title: "白板", createdAt: 1, updatedAt: 1 } as const;
    adoptLearningSession(record);
    const { api } = service(towerProgress(2, 10));
    if (outcome === "empty") api.forSession.mockResolvedValueOnce({ worksheet: null, submission: null });
    else api.forSession.mockRejectedValueOnce(new WorksheetRequestError(403));
    api.forSession.mockRejectedValueOnce(new WorksheetRequestError(403));
    const { result } = mount(api);
    await act(async () => undefined);
    expect(result.current).toMatchObject({ phase: "none", opening: false, problem: null });
    await act(async () => listWorksheetSessions([record], true));
    expect(result.current).toMatchObject({ phase: "restoring", problem: "open", worksheet: null });
    const retry = held<WorksheetState>();
    api.forSession.mockReturnValueOnce(retry.answer);
    await act(() => result.current.retry());
    expect(result.current).toMatchObject({ phase: "restoring", opening: true, problem: null });
    await act(async () => retry.release(towerProgress(2, 10)));
    expect(result.current.phase).toBe("submitted");
    expect(api.forSession).toHaveBeenCalledTimes(3);
  });

  it("restores a draft and its grade after a network failure and a temporary server error", async () => {
    vi.useFakeTimers();
    saveWorksheetDraft("alice", { version: 1, worksheet: worksheetFixture(), choices: {} });
    const { api } = service(towerProgress(2, 10));
    api.forSession.mockRejectedValueOnce(new TypeError("offline")).mockRejectedValueOnce(new WorksheetRequestError(503));
    const { result } = mount(api);
    await act(async () => vi.advanceTimersByTimeAsync(249));
    expect(result.current).toMatchObject({ phase: "restoring", worksheet: worksheetFixture(), submission: null, problem: null });
    expect(api.forSession).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(750));
    expect(api.forSession).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current).toMatchObject({ phase: "submitted", opening: false, submission: { grading: "complete" } });
    expect(api.forSession).toHaveBeenCalledTimes(3);
    expect(api.submit).not.toHaveBeenCalled();
  });

  it("bounds automatic retries, allows manual recovery and stops retrying a closed board", async () => {
    vi.useFakeTimers();
    saveWorksheetDraft("alice", { version: 1, worksheet: worksheetFixture(), choices: {} });
    const { api } = service();
    api.forSession.mockRejectedValue(new WorksheetRequestError(502));
    const { result, unmount } = mount(api);
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(api.forSession).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ phase: "restoring", problem: "open", opening: false });
    api.forSession.mockResolvedValueOnce(towerProgress(2, 10));
    await act(() => result.current.retry());
    expect(result.current.phase).toBe("submitted");
    unmount();
    const again = mount(api);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    again.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(api.forSession).toHaveBeenCalledTimes(5);
  });

  it("discovers a late history record once and surfaces a listed worksheet's permanent error without a draft", async () => {
    const { api } = service(towerProgress(2, 10));
    api.forSession.mockRejectedValueOnce(new WorksheetRequestError(403));
    const { result } = mount(api);
    const record = { id: "learn-sheet", status: "paused", title: "白板", createdAt: 1, updatedAt: 1, worksheet: true } as const;
    await act(async () => { adoptLearningSession(record, "other"); });
    expect(api.forSession).not.toHaveBeenCalled();
    await act(async () => { adoptLearningSession(record); });
    expect(result.current).toMatchObject({ phase: "restoring", problem: "open", opening: false });
    expect(api.forSession).toHaveBeenCalledOnce();
    await act(() => result.current.retry());
    expect(result.current.phase).toBe("submitted");
    await act(async () => { adoptLearningSession(record); });
    expect(api.forSession).toHaveBeenCalledTimes(2);
  });

  it("starts a worksheet, keeps its answers on the device, and hands it in to be read and marked", async () => {
    const { api } = service(), started = vi.fn();
    const { result, unmount } = mount(api, "pack", started);
    await waitFor(() => expect(result.current.phase).toBe("answering"));
    expect(started).toHaveBeenCalled();
    act(() => result.current.choose("a", "x"));
    expect(loadWorksheetDraft("alice", "learn-sheet")).toMatchObject({ choices: { a: "x" }, active_item_id: "a" });
    unmount();

    const again = mount(api);
    await waitFor(() => expect(again.result.current.phase).toBe("answering"));
    expect(again.result.current.choices).toEqual({ a: "x" });
    expect(api.create).toHaveBeenCalledTimes(1);
    await act(() => again.result.current.submit(inkFixture(["s1", "b", "answer"])));
    await waitFor(() => expect(again.result.current.submission?.grading).toBe("complete"));
    expect(again.result.current.phase).toBe("submitted");
    expect(again.result.current.frozenInk?.strokes).toHaveLength(1);
    expect(reading.read).toHaveBeenCalledTimes(1);
    act(() => again.result.current.choose("a", "y"));
    expect(again.result.current.choices).toEqual({ a: "x" });
  });

  it("sends the very same submission again after a failure, even on a board opened anew", async () => {
    const { api } = service({ worksheet: worksheetFixture(), submission: null });
    const first = mount(api, "pack");
    await waitFor(() => expect(first.result.current.phase).toBe("answering"));
    api.submit.mockRejectedValueOnce(new Error("offline"));
    await act(() => first.result.current.submit(inkFixture(["s1", "b", "answer"])));
    expect(first.result.current).toMatchObject({ phase: "submitting", problem: "submit" });
    expect(first.result.current.frozenInk?.strokes).toHaveLength(1);
    first.unmount();
    const second = mount(api);
    await waitFor(() => expect(second.result.current.phase).toBe("submitted"));
    expect(api.submit.mock.calls[1]).toEqual(api.submit.mock.calls[0]);
  });

  it("takes what was already recorded when another submission came first", async () => {
    const { api, held } = service({ worksheet: worksheetFixture(), submission: null });
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.phase).toBe("answering"));
    held.state = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "unanswered" }], "other");
    api.submit.mockRejectedValueOnce(new WorksheetRequestError(409));
    await act(() => result.current.submit(inkFixture()));
    expect(result.current.submission?.submission_id).toBe("other");
  });

  it("reports a reader that failed to the service, and lets one question be read again", async () => {
    const { api, held } = service(submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending" }]));
    reading.read.mockRejectedValueOnce(new Error("reader down"));
    api.transcription.mockImplementationOnce(async () => (held.state = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "service_error", revision: 2 }])));
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.submission?.results[1]!.status).toBe("service_error"));
    expect((api.transcription.mock.calls as unknown[][])[0]![0]).toMatchObject({ items: [{ item_id: "b", status: "service_error" }] });
    await act(() => result.current.retry("b"));
    expect(result.current.submission?.results[1]!.status).toBe("correct");
  });

  it("shows an account nothing of another's: not its draft, nor an answer that comes after the switch", async () => {
    signIn("alice");
    const alice = service({ worksheet: worksheetFixture(), submission: null });
    const bob = service({ worksheet: null, submission: null }, "bob");
    const { result } = mountShared({ alice: alice.api, bob: bob.api }, "pack");
    await waitFor(() => expect(result.current.phase).toBe("answering"));
    act(() => result.current.choose("a", "x"));
    const answer = held<WorksheetState>();
    alice.api.submit.mockImplementationOnce(() => answer.answer as never);
    let submitting!: Promise<void>;
    act(() => { submitting = result.current.submit(inkFixture(["s1", "b", "answer"])); });
    await waitFor(() => expect(alice.api.submit).toHaveBeenCalledTimes(1));

    act(() => signIn("bob"));
    expect(result.current).toMatchObject({ worksheet: null, submission: null, frozenInk: null, choices: {} });
    await waitFor(() => expect(result.current.phase).toBe("none"));
    answer.release(submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "correct" }]));
    await act(() => submitting);
    expect(result.current).toMatchObject({ phase: "none", worksheet: null, submission: null, frozenInk: null });
    // The board was asked for by alice, so nothing is made for bob, and bob's side holds none of alice's work.
    expect(bob.api.create).not.toHaveBeenCalled();
    expect(loadWorksheetDraft("bob", "learn-sheet")).toBeNull();
    expect(loadWorksheetDraft("alice", "learn-sheet")?.choices).toEqual({ a: "x" });

    // Back with the first account: the same submission goes again, under the same name.
    act(() => signIn("alice"));
    await waitFor(() => expect(result.current.phase).toBe("submitted"));
    expect(alice.api.submit.mock.calls[1]).toEqual(alice.api.submit.mock.calls[0]);
  });

  it("keeps two accounts' answers on one board apart", async () => {
    signIn("alice");
    saveWorksheetDraft("alice", { version: 1, worksheet: worksheetFixture(), choices: { a: "x" } });
    saveWorksheetDraft("bob", { version: 1, worksheet: { ...worksheetFixture(), worksheet_id: "sheet-2" }, choices: { a: "y" } });
    const alice = service({ worksheet: worksheetFixture(), submission: null });
    const bob = service({ worksheet: { ...worksheetFixture(), worksheet_id: "sheet-2" }, submission: null }, "bob");
    const { result } = mountShared({ alice: alice.api, bob: bob.api });
    await waitFor(() => expect(result.current).toMatchObject({ phase: "answering", choices: { a: "x" } }));
    const old = result.current;
    act(() => signIn("bob"));
    await waitFor(() => expect(result.current).toMatchObject({ phase: "answering", choices: { a: "y" } }));
    // A control still holding the first account's worksheet sends nothing into the second's.
    await act(() => old.submit(inkFixture()));
    expect(alice.api.submit).not.toHaveBeenCalled();
    expect(bob.api.submit).not.toHaveBeenCalled();
  });

  it.each([[413, "too_large"], [400, "refused"]])("gives the sheet back after a refusal (%i), and does not send that submission again", async (status, problem) => {
    const { api } = service({ worksheet: worksheetFixture(), submission: null });
    const first = mount(api, "pack");
    await waitFor(() => expect(first.result.current.phase).toBe("answering"));
    api.submit.mockRejectedValueOnce(new WorksheetRequestError(status));
    await act(() => first.result.current.submit(inkFixture(["s1", "b", "answer"])));
    expect(first.result.current).toMatchObject({ phase: "answering", problem, frozenInk: null });
    first.unmount();

    const second = mount(api);
    await waitFor(() => expect(second.result.current.phase).toBe("answering"));
    expect(api.submit).toHaveBeenCalledTimes(1);
    await act(() => second.result.current.submit(inkFixture()));
    expect(second.result.current).toMatchObject({ phase: "submitted", problem: null });
    expect(api.submit.mock.calls[1]![1].submission_id).not.toBe(api.submit.mock.calls[0]![1].submission_id);
  });

  /** Both questions written, each at the revision given. */
  const written = (a: [WorksheetItemStatus, number], b: [WorksheetItemStatus, number]): WorksheetState => {
    const state = submittedFixture([{ item_id: "a", status: a[0], revision: a[1] }, { item_id: "b", status: b[0], revision: b[1], source: "recognition", recognized_text: "47" }]);
    const second = state.worksheet!.items[1]!;
    state.worksheet!.items[0] = { ...second, item_id: "a", label: "1" } as typeof second;
    return state;
  };
  it("keeps both confirmations when their answers come back in the wrong order", async () => {
    const { api } = service(written(["unclear", 2], ["unclear", 2]));
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.phase).toBe("submitted"));
    const one = held<WorksheetState>(), two = held<WorksheetState>();
    api.confirm.mockReturnValueOnce(one.answer).mockReturnValueOnce(two.answer);
    let both!: Promise<unknown>;
    act(() => { both = Promise.all([result.current.confirm("a", ["7"]), result.current.confirm("b", ["42"])]); });
    await act(async () => { two.release(written(["correct", 3], ["incorrect", 3])); await two.answer; });
    await act(async () => { one.release(written(["correct", 3], ["unclear", 2])); await both; });
    expect(result.current.submission).toMatchObject({ grading: "complete", results: [{ status: "correct" }, { status: "incorrect" }] });
  });

  it("puts a misreading right: the correction names the result it is of, and no late answer undoes it", async () => {
    const { api } = service(written(["correct", 1], ["incorrect", 2]));
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.phase).toBe("submitted"));
    api.confirm.mockResolvedValueOnce(written(["correct", 1], ["correct", 3]));
    await act(() => result.current.confirm("b", ["42"]));
    expect(api.confirm).toHaveBeenCalledWith("sheet-1", "sub-1", { item_id: "b", revision: 2, text: "42" });
    expect(result.current.submission?.results[1]!.status).toBe("correct");
    // The answer to an older request, as it was before the correction.
    api.confirm.mockResolvedValueOnce(written(["correct", 1], ["incorrect", 2]));
    await act(() => result.current.confirm("a", ["1"]));
    expect(result.current.submission?.results[1]!.status).toBe("correct");
  });

  it("remembers on this device what was put right, for when the board is opened again", async () => {
    const read = (revision: number, change: object) => submittedFixture([{ item_id: "a", status: "correct", revision: 1 }, { item_id: "b", status: "incorrect", revision, ...change }]);
    const { api, held } = service(read(2, { source: "recognition", recognized_text: "90" }));
    const first = mount(api, "pack");
    await waitFor(() => expect(first.result.current.phase).toBe("submitted"));
    api.confirm.mockResolvedValueOnce(held.state = read(3, { status: "correct", source: "learner", recognized_text: "42" }));
    await act(() => first.result.current.confirm("b", ["42"]));
    expect(first.result.current.corrections).toEqual({ b: [0] });
    first.unmount();
    const again = mount(api);
    await waitFor(() => expect(again.result.current.phase).toBe("submitted"));
    expect(again.result.current.corrections).toEqual({ b: [0] });
    again.unmount();
    // Something else came between: what this was read as is not known here.
    localStorage.clear();
    const other = service(read(2, { source: "recognition", recognized_text: "90" })), third = mount(other.api, "pack");
    await waitFor(() => expect(third.result.current.phase).toBe("submitted"));
    other.api.confirm.mockRejectedValueOnce(new WorksheetRequestError(409));
    other.held.state = read(5, { status: "correct", source: "learner", recognized_text: "42" });
    await act(() => third.result.current.confirm("b", ["42"]));
    expect(third.result.current.corrections).toEqual({});
  });

  it("shows how a question is now when it was changed meanwhile", async () => {
    const { api, held } = service(written(["correct", 1], ["incorrect", 2]));
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.phase).toBe("submitted"));
    api.confirm.mockRejectedValueOnce(new WorksheetRequestError(409));
    held.state = written(["correct", 1], ["correct", 3]);
    await act(() => result.current.confirm("b", ["41"]));
    expect(result.current).toMatchObject({ problem: null, submission: { results: [{}, { status: "correct" }] } });
  });

  it("asks the reader for unread questions by itself, for another look only when the learner does, and makes no image it does not need", async () => {
    const first = service(submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending" }])), one = mount(first.api, "pack");
    await waitFor(() => expect(first.api.transcription).toHaveBeenCalledTimes(1));
    expect(reading.read.mock.calls[0]![1]).toMatchObject({ owner: "alice", again: false });
    expect(renderComposite).not.toHaveBeenCalled();
    one.unmount();

    const second = service(submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "service_error" }])), two = mount(second.api, "pack");
    await waitFor(() => expect(two.result.current.phase).toBe("submitted"));
    expect(reading.read).toHaveBeenCalledTimes(1);
    await act(() => two.result.current.retry("b"));
    expect(reading.read.mock.calls[1]![1]).toMatchObject({ owner: "alice", again: true });
    await reading.read.mock.calls[1]![1].image();
    expect(renderComposite).toHaveBeenCalledTimes(1);
  });

  it("lets handwriting go only while its own account's profile is selected, though the login stays the same", async () => {
    signIn("alice");
    const select = (profile: string) => { localStorage.setItem("selected_profile", profile); window.dispatchEvent(new Event("octos:identity-changed")); };
    select("alice");
    const { api } = service(submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending" }]));
    const stopped = held<never>();
    reading.read.mockReturnValueOnce(stopped.answer.then(() => { throw new Error("stopped"); }) as never);
    const { result: open } = mountShared({ alice: api }, "pack");
    await waitFor(() => expect(reading.read).toHaveBeenCalledTimes(1));
    const { live, owner } = reading.read.mock.calls[0]![1];
    expect([owner, live()]).toEqual(["alice", true]);
    act(() => select("bob"));
    expect(live()).toBe(false);
    await act(async () => { stopped.release(undefined as never); await stopped.answer; });
    // No failure to read either: nothing is recorded, and the question can be read once the profile is back.
    expect(api.transcription).not.toHaveBeenCalled();
    act(() => select("alice"));
    await act(() => open.current.retry("b"));
    expect(open.current.submission?.results[1]!.status).toBe("correct");
  });

  it("says so when the model cannot read, and leaves a reading that a closed board interrupted for next time", async () => {
    const state = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "pending" }]);
    reading.read.mockRejectedValueOnce(new ReaderUnavailable("no vision"));
    const { api } = service(state);
    const { result, unmount } = mount(api, "pack");
    await waitFor(() => expect(result.current.readerUnavailable).toBe(true));
    expect((api.transcription.mock.calls as unknown[][])[0]![0]).toMatchObject({ items: [{ item_id: "b", status: "service_error" }] });
    unmount();

    const closing = held<never>(), next = service(state);
    reading.read.mockReturnValueOnce(closing.answer.then(() => { throw new Error("closed"); }) as never);
    const other = mount(next.api, "pack");
    await waitFor(() => expect(reading.read).toHaveBeenCalledTimes(2));
    other.unmount();
    await act(async () => { closing.release(undefined as never); await closing.answer; });
    expect(next.api.transcription).not.toHaveBeenCalled();
  });

  it.each(["closing the board", "another account"])("sends no waiting submission read only after %s", async (end) => {
    const request = { submission_id: "waiting-1", choices: {}, ink: inkFixture() };
    await learningDocument.save("octos-learning-worksheet-submission:v2:alice:learn-sheet:sheet-1", request);
    saveWorksheetDraft("alice", { version: 1, worksheet: worksheetFixture(), choices: {} });
    signIn("alice");
    const alice = service({ worksheet: worksheetFixture(), submission: null }), bob = service(undefined, "bob");
    const reading = held<WorksheetSubmissionRequest>();
    const load = vi.spyOn(learningDocument, "load").mockReturnValueOnce(reading.answer);
    const { unmount } = mountShared({ alice: alice.api, bob: bob.api });
    await waitFor(() => expect(load).toHaveBeenCalled());
    if (end === "another account") act(() => signIn("bob")); else unmount();
    await act(async () => { reading.release(request); await reading.answer; });
    load.mockRestore();
    expect(alice.api.submit).not.toHaveBeenCalled();
    // It is still there, to be sent when the board is opened again.
    if (end === "another account") act(() => signIn("alice")); else mountShared({ alice: alice.api });
    await waitFor(() => expect(alice.api.submit).toHaveBeenCalledWith("sheet-1", request));
  });

  it("finds a worksheet started on another device, without holding up the board", async () => {
    adoptLearningSession({ id: "learn-sheet", status: "paused", title: "白板", createdAt: 1, updatedAt: 1 });
    const { api } = service({ worksheet: worksheetFixture(), submission: null });
    const answer = held<WorksheetState>();
    api.forSession.mockReturnValueOnce(answer.answer);
    const { result, unmount } = mount(api);
    await waitFor(() => expect(api.forSession).toHaveBeenCalledOnce());
    expect(result.current.phase).toBe("none");
    await act(async () => { answer.release({ worksheet: worksheetFixture(), submission: null }); await answer.answer; });
    await waitFor(() => expect(result.current).toMatchObject({ phase: "answering", startedElsewhere: true, choices: {} }));
    expect(api.forSession).toHaveBeenCalledOnce();
    unmount();
    const again = mount(api);
    await waitFor(() => expect(again.result.current).toMatchObject({ phase: "answering", startedElsewhere: true }));
  });

  it("leaves an ordinary board alone when there is none, or it cannot be asked", async () => {
    adoptLearningSession({ id: "learn-sheet", status: "active", title: "白板", createdAt: 1, updatedAt: 1 });
    const { api } = service();
    const none = mount(api);
    await waitFor(() => expect(api.forSession).toHaveBeenCalledOnce());
    api.forSession.mockRejectedValueOnce(new WorksheetRequestError(404));
    const failed = mount(api);
    await waitFor(() => expect(api.forSession).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    for (const { result } of [none, failed]) expect(result.current).toMatchObject({ phase: "none", problem: null, startedElsewhere: false });
    vi.stubEnv("DEV", false);
    mount(api);
    await act(async () => undefined);
    vi.unstubAllEnvs();
    expect(api.forSession).toHaveBeenCalledTimes(2);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("writes nothing back for a board deleted while a submission was on its way", async () => {
    const { api } = service({ worksheet: worksheetFixture(), submission: null });
    const { result, unmount } = mount(api, "pack");
    await waitFor(() => expect(result.current.phase).toBe("answering"));
    api.submit.mockRejectedValueOnce(new Error("offline"));
    await act(() => result.current.submit(inkFixture()));
    const key = "octos-learning-worksheet-submission:v2:alice:learn-sheet:sheet-1";
    expect(await learningDocument.load(key)).toBeTruthy();
    deleteLearningSession("learn-sheet", "alice");
    act(() => result.current.activate("b"));
    unmount();
    await flushLearningDocumentWrites();
    expect(await learningDocument.load(key)).toBeUndefined();
    expect(loadWorksheetDraft("alice", "learn-sheet")).toBeNull();
  });
});
