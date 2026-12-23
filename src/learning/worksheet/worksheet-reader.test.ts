import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillActionJob } from "@/api/skill-actions";
import { coachReader } from "./worksheet-reader";
import { ReaderUnavailable, type WorksheetTranscriptionRequest } from "./worksheet-transcription";

const { actions, uploadFiles } = vi.hoisted(() => ({ actions: { invokeSkillAction: vi.fn(), listSkillActionJobs: vi.fn(), readSkillActionJob: vi.fn() }, uploadFiles: vi.fn() }));
vi.mock("@/api/skill-actions", () => actions);
vi.mock("@/api/chat", () => ({ uploadFiles }));
vi.mock("@/runtime/ui-protocol-runtime", () => ({ startBridgeForSession: vi.fn(async () => undefined) }));

const request: WorksheetTranscriptionRequest = { format: "octos.worksheet-transcription-request", version: 1, worksheet_id: "sheet-1", submission_id: "0123456789ab", items: [{ item_id: "q2", label: "2", answer_format: "number" }] };
const image = new File(["x"], "worksheet-01234567-u.png");
const reading = (items: string[] = ["q2"], submission_id = request.submission_id) => ({ format: "octos.worksheet-transcription", version: 1, worksheet_id: "sheet-1", submission_id, items: items.map((item_id) => ({ item_id, status: "unclear" })) });
const job = (change: Partial<SkillActionJob> = {}) => ({ job_id: "job-1", status: "succeeded", filename: image.name, created_at: "2026-12-20T00:00:00Z", ...change }) as SkillActionJob;
const read = (value: unknown) => ({ success: true, output: "", structured_metadata: { worksheet_transcription: value } });
const failed = (error_code: string) => ({ success: false, output: "", structured_metadata: { error_code } });

let clock = 0;
const reader = () => coachReader("learn-board", async (ms) => { clock += ms; }, () => clock);
const live = () => true;
beforeEach(() => { clock = 0; for (const mock of [...Object.values(actions), uploadFiles]) mock.mockReset(); uploadFiles.mockResolvedValue(["uploads/sheet.png"]); });

describe("reading a worksheet with Learning Coach", () => {
  it("uploads one image, starts one background job and waits for it through a lost connection", async () => {
    actions.invokeSkillAction.mockResolvedValue({ ok: true, jobs: [job({ status: "queued" })] });
    actions.readSkillActionJob.mockResolvedValueOnce(job({ status: "running" })).mockRejectedValueOnce(new Error("socket closed")).mockResolvedValue(job({ result: read(reading()) }));
    expect(await reader().transcribe(request, image, live)).toEqual(reading());
    expect(uploadFiles).toHaveBeenCalledWith([image]);
    expect(actions.invokeSkillAction.mock.calls).toEqual([["learn-board", "learning.worksheet.transcribe", { paths: ["uploads/sheet.png"], ...request }]]);
  });

  it.each(["WORKSHEET_VISION_UNSUPPORTED", "WORKSHEET_IMAGE_NOT_READ"])("says that no other try can help after %s", async (code) => {
    actions.invokeSkillAction.mockResolvedValue({ ok: true, jobs: [job({ status: "failed", result: failed(code) })] });
    await expect(reader().transcribe(request, image, live)).rejects.toBeInstanceOf(ReaderUnavailable);
  });
  it("says so too when Learning Coach has no such action", async () => {
    actions.invokeSkillAction.mockRejectedValue(new Error("skill action 'learning.worksheet.transcribe' is not available in this session"));
    await expect(reader().transcribe(request, image, live)).rejects.toBeInstanceOf(ReaderUnavailable);
  });
  it("leaves other failures to be tried again, and gives up on a job that never ends", async () => {
    const other = async (answer: () => void) => { answer(); const error = await reader().transcribe(request, image, live).catch((cause: unknown) => cause); expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(ReaderUnavailable); };
    await other(() => actions.invokeSkillAction.mockRejectedValue(new Error("skill action executor is busy; retry after an active batch completes")));
    await other(() => actions.invokeSkillAction.mockResolvedValue({ ok: true, jobs: [job({ status: "failed", result: failed("WORKSHEET_READING_FAILED") })] }));
    await other(() => uploadFiles.mockResolvedValueOnce([]));
    actions.readSkillActionJob.mockResolvedValue(job({ status: "running" }));
    await other(() => actions.invokeSkillAction.mockResolvedValue({ ok: true, jobs: [job({ status: "running" })] }));
    expect(clock).toBeLessThan(90_000);
  });
  it("sends nothing for an account that is no longer signed in", async () => {
    await expect(reader().transcribe(request, image, () => false)).rejects.toThrow();
    expect(uploadFiles).not.toHaveBeenCalled();
    let first = true;
    await expect(reader().transcribe(request, image, () => { const now = first; first = false; return now; })).rejects.toThrow();
    expect(uploadFiles).toHaveBeenCalledTimes(1);
    expect(actions.invokeSkillAction).not.toHaveBeenCalled();
  });

  it("finds a job of this submission again, waiting for one still running, and starts none", async () => {
    actions.listSkillActionJobs.mockResolvedValue([job({ filename: "worksheet-ffffffff-u.png", result: read(reading()) }), job({ status: "running", filename: undefined, input_path: "uploads/worksheet-01234567-u.png" })]);
    actions.readSkillActionJob.mockResolvedValue(job({ result: read(reading(["q1", "q2"])) }));
    expect(await reader().recover!(request)).toEqual(reading());
    expect(actions.invokeSkillAction).not.toHaveBeenCalled();
  });
  it("does not take a failed job, one of another submission, or one that lacks a question", async () => {
    for (const other of [job({ status: "failed", result: failed("WORKSHEET_READING_FAILED") }), job({ result: read(reading(["q2"], "0123456700")) }), job({ result: read(reading(["q1"])) })]) {
      actions.listSkillActionJobs.mockResolvedValueOnce([other]);
      expect(await reader().recover!(request)).toBeUndefined();
    }
  });
});
