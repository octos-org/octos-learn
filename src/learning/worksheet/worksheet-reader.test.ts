import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillActionJob } from "@/api/skill-actions";
import { removeWorksheetDraft } from "./worksheet-draft";
import { coachReader } from "./worksheet-reader";
import { ReaderUnavailable, type WorksheetReadingOptions, type WorksheetTranscriptionRequest } from "./worksheet-transcription";

const { actions, uploadFiles, startBridge } = vi.hoisted(() => ({ actions: { invokeSkillAction: vi.fn(), listSkillActionJobs: vi.fn(), readSkillActionJob: vi.fn() }, uploadFiles: vi.fn(), startBridge: vi.fn() }));
vi.mock("@/api/skill-actions", () => actions);
vi.mock("@/api/chat", () => ({ uploadFiles }));
vi.mock("@/runtime/ui-protocol-runtime", () => ({ startBridgeForSession: startBridge }));

const request: WorksheetTranscriptionRequest = { format: "octos.worksheet-transcription-request", version: 1, worksheet_id: "sheet-1", submission_id: "0123456789ab", items: [{ item_id: "q2", label: "2", answer_format: "number" }] };
const file = new File(["x"], "worksheet-01234567-u.png");
const reading = (items: string[] = ["q2"], submission_id = request.submission_id, status = "unclear") => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id: "sheet-1", submission_id, items: items.map((item_id) => ({ item_id, status })) });
const job = (change: Partial<SkillActionJob> = {}) => ({ job_id: "job-1", status: "succeeded", filename: file.name, created_at: "2026-12-20T00:00:00Z", ...change }) as SkillActionJob;
const result = (value: unknown) => ({ success: true, output: "", structured_metadata: { worksheet_transcription: value } });
const failed = (error_code: string) => ({ success: false, output: "", structured_metadata: { error_code } });
const never = new Promise<never>(() => undefined);
const missing = new Error("skill action job 'job-1' was not found");

const image = vi.fn(async () => file);
/** Reads, letting all the time pass that it asks for; `took` is how long that was. */
async function read(change: Partial<WorksheetReadingOptions> = {}, session = "learn-board") {
  const from = Date.now();
  const outcome = coachReader(session).read(request, { owner: "alice", image, live: () => true, again: false, ...change })
    .then((value) => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error })).then((ended) => ({ ...ended, took: Date.now() - from }));
  await vi.advanceTimersByTimeAsync(200_000);
  return outcome;
}
const nothingSent = () => { expect(image).not.toHaveBeenCalled(); expect(uploadFiles).not.toHaveBeenCalled(); expect(actions.invokeSkillAction).not.toHaveBeenCalled(); };

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  for (const mock of [...Object.values(actions), uploadFiles, startBridge]) mock.mockReset();
  image.mockClear();
  uploadFiles.mockResolvedValue(["uploads/sheet.png"]);
  actions.listSkillActionJobs.mockResolvedValue([]);
  actions.invokeSkillAction.mockResolvedValue({ ok: true, jobs: [job({ status: "queued" })] });
  actions.readSkillActionJob.mockResolvedValue(job({ result: result(reading()) }));
});
afterEach(() => vi.useRealTimers());

describe("reading a worksheet with Learning Coach", () => {
  it("uploads one image as the account's own, starts one background job and waits for it through a lost connection", async () => {
    actions.readSkillActionJob.mockReset().mockResolvedValueOnce(job({ status: "running" })).mockRejectedValueOnce(new Error("socket closed")).mockResolvedValue(job({ result: result(reading()) }));
    expect((await read()).value).toEqual(reading());
    expect(uploadFiles.mock.calls).toEqual([[[file], undefined, { profileId: "alice", signal: expect.any(AbortSignal) }]]);
    expect(actions.invokeSkillAction.mock.calls).toEqual([["learn-board", "learning.worksheet.transcribe", { paths: ["uploads/sheet.png"], ...request }]]);
  });

  it.each(["WORKSHEET_VISION_UNSUPPORTED", "WORKSHEET_IMAGE_NOT_READ"])("says that no other try can help after %s", async (code) => {
    actions.readSkillActionJob.mockResolvedValue(job({ status: "failed", result: failed(code) }));
    expect((await read()).error).toBeInstanceOf(ReaderUnavailable);
  });
  it("says so too when Learning Coach has no such action", async () => {
    actions.invokeSkillAction.mockRejectedValue(new Error("skill action 'learning.worksheet.transcribe' is not available in this session"));
    expect((await read()).error).toBeInstanceOf(ReaderUnavailable);
  });
  it("leaves other failures to be tried again", async () => {
    const other = async () => { const { error } = await read({ again: true }); expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(ReaderUnavailable); };
    actions.invokeSkillAction.mockRejectedValueOnce(new Error("skill action executor is busy; retry after an active batch completes"));
    await other();
    actions.readSkillActionJob.mockResolvedValue(job({ status: "failed", result: failed("WORKSHEET_READING_FAILED") }));
    await other();
    uploadFiles.mockResolvedValueOnce([]);
    await other();
  });

  it("sends nothing more once the account is another one: not the image, and no request for it", async () => {
    await read({ live: () => false });
    nothingSent();
    // Changed while the image was made, and while it was sent.
    let mine = true;
    image.mockImplementationOnce(async () => { mine = false; return file; });
    expect((await read({ live: () => mine })).error).toBeInstanceOf(Error);
    expect(uploadFiles).not.toHaveBeenCalled();
    mine = true;
    uploadFiles.mockImplementationOnce(async () => { mine = false; return ["uploads/sheet.png"]; });
    expect((await read({ live: () => mine })).error).toBeInstanceOf(Error);
    expect(uploadFiles).toHaveBeenCalledTimes(1);
    expect(actions.invokeSkillAction).not.toHaveBeenCalled();
  });
});

describe("a reading that was begun before", () => {
  it("is asked for by its name after a reload, and nothing is sent again", async () => {
    await read();
    expect(actions.invokeSkillAction).toHaveBeenCalledTimes(1);
    for (const mock of [image, uploadFiles, actions.invokeSkillAction, actions.listSkillActionJobs, actions.readSkillActionJob]) mock.mockClear();
    // Even should the list no longer name the image.
    actions.listSkillActionJobs.mockResolvedValue([job({ filename: undefined })]);
    expect((await read()).value).toEqual(reading());
    expect(actions.readSkillActionJob).toHaveBeenCalledWith("learn-board", "job-1");
    nothingSent();
    // It is this account's, this board's, and goes with the board.
    expect(localStorage.getItem("octos-learning-worksheet-reading:v1:alice:learn-board")).toContain("job-1");
    removeWorksheetDraft("alice", "learn-board");
    expect(localStorage.getItem("octos-learning-worksheet-reading:v1:alice:learn-board")).toBeNull();
  });
  it("is found by its image from another device, and waited for while it runs", async () => {
    actions.listSkillActionJobs.mockResolvedValue([job({ job_id: "job-9", filename: "worksheet-ffffffff-u.png", result: result(reading()) }), job({ status: "running", filename: undefined, input_path: "uploads/worksheet-01234567-u.png" })]);
    actions.readSkillActionJob.mockResolvedValue(job({ result: result(reading(["q1", "q2"])) }));
    expect((await read()).value).toEqual(reading());
    nothingSent();
  });

  it("may exist when it cannot be looked up: then nothing is uploaded or paid for, and the next try finds it", async () => {
    actions.listSkillActionJobs.mockRejectedValueOnce(new Error("rpc timeout"));
    expect((await read()).error).toBeInstanceOf(Error);
    nothingSent();
    startBridge.mockRejectedValueOnce(new Error("offline"));
    expect((await read()).error).toBeInstanceOf(Error);
    nothingSent();
    localStorage.setItem("octos-learning-worksheet-reading:v1:alice:learn-board", JSON.stringify({ submission_id: request.submission_id, job_id: "job-1" }));
    actions.readSkillActionJob.mockRejectedValueOnce(new Error("socket closed"));
    expect((await read()).error).toBeInstanceOf(Error);
    nothingSent();
    expect((await read({ again: true })).value).toEqual(reading());
    nothingSent();
  });
  it("is begun anew when it is certain that there is none", async () => {
    localStorage.setItem("octos-learning-worksheet-reading:v1:alice:learn-board", JSON.stringify({ submission_id: request.submission_id, job_id: "job-1" }));
    actions.readSkillActionJob.mockRejectedValueOnce(missing);
    expect((await read()).value).toEqual(reading());
    expect(actions.invokeSkillAction).toHaveBeenCalledTimes(1);
  });
  it("is not taken from another submission, nor when it lacks a question", async () => {
    for (const other of [job({ job_id: "job-9", result: result(reading(["q2"], "0123456700")) }), job({ job_id: "job-9", result: result(reading(["q1"])) })]) {
      actions.invokeSkillAction.mockClear();
      localStorage.clear();
      actions.listSkillActionJobs.mockResolvedValueOnce([other]);
      expect((await read()).value).toEqual(reading());
      expect(actions.invokeSkillAction).toHaveBeenCalledTimes(1);
    }
  });
  it("that failed is paid for again only when the learner asks; what it did read is kept then too", async () => {
    actions.listSkillActionJobs.mockResolvedValue([job({ job_id: "job-9", status: "failed", result: failed("WORKSHEET_VISION_UNSUPPORTED") })]);
    expect((await read()).error).toBeInstanceOf(ReaderUnavailable);
    nothingSent();
    actions.listSkillActionJobs.mockResolvedValue([job({ job_id: "job-9", result: result(reading(["q2"], undefined, "service_error")) })]);
    expect((await read()).value).toMatchObject({ items: [{ status: "service_error" }] });
    nothingSent();
    expect((await read({ again: true })).value).toEqual(reading());
    expect(actions.invokeSkillAction).toHaveBeenCalledTimes(1);
  });
});

describe("a reading that gets stuck", () => {
  it("gives up an upload that hangs, stops it, and asks for no reading", async () => {
    let signal: AbortSignal | undefined;
    uploadFiles.mockImplementationOnce((_files: File[], _mode: undefined, options: { signal: AbortSignal }) => { signal = options.signal; return never; });
    const { error, took } = await read();
    expect(error).toBeInstanceOf(Error);
    expect(signal!.aborted).toBe(true);
    expect(took).toBeLessThanOrEqual(20_000);
    expect(actions.invokeSkillAction).not.toHaveBeenCalled();
  });
  it.each<[string, () => void]>([
    ["the connection", () => startBridge.mockReturnValueOnce(never)],
    ["the list of jobs", () => actions.listSkillActionJobs.mockReturnValueOnce(never)],
    ["making the image", () => image.mockReturnValueOnce(never)],
    ["starting the job", () => actions.invokeSkillAction.mockReturnValueOnce(never)],
    ["asking for the job", () => actions.readSkillActionJob.mockReset().mockReturnValue(never)],
    ["a job that never ends", () => actions.readSkillActionJob.mockReset().mockResolvedValue(job({ status: "running" }))],
  ])("ends within one limit for all of it: %s", async (_what, hang) => {
    hang();
    const { error, took } = await read();
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ReaderUnavailable);
    expect(took).toBeLessThanOrEqual(75_000);
  });
  it("remembers a job whose answer came after the learner stopped waiting, and uses it next time", async () => {
    let answer!: (value: unknown) => void;
    actions.invokeSkillAction.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    expect((await read()).error).toBeInstanceOf(Error);
    answer({ ok: true, jobs: [job({ status: "running" })] });
    await vi.advanceTimersByTimeAsync(0);
    expect((await read({ again: true })).value).toEqual(reading());
    expect(uploadFiles).toHaveBeenCalledTimes(1);
    expect(actions.invokeSkillAction).toHaveBeenCalledTimes(1);
  });
});
