import { act, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorksheet } from "./use-worksheet";
import { WorksheetRequestError, type WorksheetApi } from "./worksheet-api";
import { inkFixture, submittedFixture, worksheetFixture } from "./worksheet-fixture";
import { loadWorksheetDraft } from "./worksheet-draft";
import type { WorksheetState, WorksheetSubmissionRequest } from "./worksheet-contract";

vi.mock("./worksheet-composite", () => ({ answerCrops: () => [], planComposite: () => ({}), renderComposite: async () => new File(["x"], "sheet.png") }));

const reading = { transcribe: vi.fn(async (request: { worksheet_id: string; submission_id: string; items: { item_id: string }[] }) => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id: request.worksheet_id, submission_id: request.submission_id,
  items: request.items.map(({ item_id }) => ({ item_id, status: "read", text: "42", confidence: "high" })) })) };
function service(state: WorksheetState = { worksheet: null, submission: null }) {
  const held = { state };
  const api = {
    forSession: vi.fn(async () => held.state),
    create: vi.fn(async () => (held.state = { worksheet: worksheetFixture(), submission: null })),
    submit: vi.fn(async (_id: string, request: WorksheetSubmissionRequest) => (held.state = submittedFixture([{ item_id: "a", status: "incorrect" }, { item_id: "b", status: "pending" }], request.submission_id))),
    transcription: vi.fn(async () => (held.state = submittedFixture([{ item_id: "a", status: "incorrect" }, { item_id: "b", status: "correct" }], held.state.submission!.submission_id))),
    confirm: vi.fn(), linkLesson: vi.fn(async () => held.state),
  };
  return { api: api as unknown as WorksheetApi & typeof api, held };
}
const mount = (api: WorksheetApi, packId?: string, onStarted = vi.fn()) => renderHook(() => useWorksheet({ sessionId: "learn-sheet", packId, onStarted, api, transcriber: reading }));

describe("useWorksheet", () => {
  beforeEach(() => { localStorage.clear(); vi.stubGlobal("indexedDB", new IDBFactory()); reading.transcribe.mockClear(); });

  it("does nothing on a board that has no worksheet and was not asked for one", async () => {
    const { api } = service();
    const { result } = mount(api);
    await act(async () => undefined);
    expect(result.current.phase).toBe("none");
    expect(api.forSession).not.toHaveBeenCalled();
  });

  it("starts a worksheet, keeps its answers on the device, and hands it in to be read and marked", async () => {
    const { api } = service(), started = vi.fn();
    const { result, unmount } = mount(api, "pack", started);
    await waitFor(() => expect(result.current.phase).toBe("answering"));
    expect(started).toHaveBeenCalled();
    act(() => result.current.choose("a", "x"));
    expect(loadWorksheetDraft("learn-sheet")).toMatchObject({ choices: { a: "x" }, active_item_id: "a" });
    unmount();

    const again = mount(api);
    expect(again.result.current.choices).toEqual({ a: "x" });
    await waitFor(() => expect(again.result.current.phase).toBe("answering"));
    expect(api.create).toHaveBeenCalledTimes(1);
    await act(() => again.result.current.submit(inkFixture(["s1", "b", "answer"])));
    await waitFor(() => expect(again.result.current.submission?.grading).toBe("complete"));
    expect(again.result.current.phase).toBe("submitted");
    expect(again.result.current.frozenInk?.strokes).toHaveLength(1);
    expect(reading.transcribe).toHaveBeenCalledTimes(1);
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
    reading.transcribe.mockRejectedValueOnce(new Error("reader down"));
    api.transcription.mockImplementationOnce(async () => (held.state = submittedFixture([{ item_id: "a", status: "correct" }, { item_id: "b", status: "service_error" }])));
    const { result } = mount(api, "pack");
    await waitFor(() => expect(result.current.submission?.results[1]!.status).toBe("service_error"));
    expect((api.transcription.mock.calls as unknown[][])[0]![0]).toMatchObject({ items: [{ item_id: "b", status: "service_error" }] });
    await act(() => result.current.retry("b"));
    expect(result.current.submission?.results[1]!.status).toBe("correct");
  });
});
