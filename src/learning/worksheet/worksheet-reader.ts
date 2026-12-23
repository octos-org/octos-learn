import { invokeSkillAction, listSkillActionJobs, readSkillActionJob, type SkillActionJob } from "@/api/skill-actions";
import { uploadFiles } from "@/api/chat";
import { startBridgeForSession } from "@/runtime/ui-protocol-runtime";
import { ReaderUnavailable, WORKSHEET_TRANSCRIPTION_ACTION, type WorksheetTranscriber, type WorksheetTranscriptionRequest } from "./worksheet-transcription";

/** How long the learner waits for a reading before being asked to type the answers. */
const LONGEST_WAIT = 75_000;
const PAUSES = [800, 1200, 2000, 3000];
/** Learning Coach's errors that another try cannot mend. */
const CANNOT_READ = ["WORKSHEET_VISION_UNSUPPORTED", "WORKSHEET_IMAGE_NOT_READ"];

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const metadata = (job: SkillActionJob): Record<string, unknown> => object(job.result) && object(job.result.structured_metadata) ? job.result.structured_metadata : {};
const running = (job: SkillActionJob) => job.status === "queued" || job.status === "running";

/** The composite's name begins with the submission it is of (worksheet-composite.ts), which is how its jobs are found again. */
const namePrefix = (submissionId: string) => `worksheet-${submissionId.slice(0, 8)}-`;

/** The readings of a finished job for the questions asked about, if it has every one of them. */
function found(job: SkillActionJob, request: WorksheetTranscriptionRequest): unknown {
  const reading = metadata(job).worksheet_transcription;
  if (!object(reading) || reading.submission_id !== request.submission_id || !Array.isArray(reading.items)) return undefined;
  const items = request.items.flatMap(({ item_id }) => (reading.items as unknown[]).filter((item) => object(item) && item.item_id === item_id));
  return items.length === request.items.length ? { ...reading, items } : undefined;
}

/**
 * Reads worksheets with Learning Coach, as a background job of the board's own session. The service keeps the job and
 * its result, so a page that was closed or reloaded finds them again instead of sending the image a second time.
 */
export function coachReader(sessionId: string, pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }), now = Date.now): WorksheetTranscriber {
  /** The job once it is done. A lost connection meanwhile does not end the wait; only time does. */
  async function finished(job: SkillActionJob, until: number): Promise<SkillActionJob> {
    let current = job;
    for (let turn = 0; running(current); turn += 1) {
      if (now() >= until) throw new Error("The worksheet reading took too long");
      await pause(PAUSES[Math.min(turn, PAUSES.length - 1)]!);
      current = await readSkillActionJob(sessionId, current.job_id).catch(() => current);
    }
    return current;
  }
  return {
    async recover(request) {
      const until = now() + LONGEST_WAIT, prefix = namePrefix(request.submission_id);
      await startBridgeForSession(sessionId, undefined, { ownership: "observe" });
      const jobs = (await listSkillActionJobs(sessionId, { actionId: WORKSHEET_TRANSCRIPTION_ACTION }))
        .filter((job) => [job.filename, job.input_path, job.materialized_path].some((name) => name?.includes(prefix)))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      for (const job of jobs) {
        const reading = found(await finished(job, until), request);
        if (reading) return reading;
      }
      return undefined;
    },
    async transcribe(request, image, live) {
      const until = now() + LONGEST_WAIT;
      const check = () => { if (!live()) throw new Error("The worksheet is no longer open"); };
      check();
      const [path] = await uploadFiles([image]);
      if (!path) throw new Error("The worksheet image was not stored");
      check();
      const started = await invokeSkillAction(sessionId, WORKSHEET_TRANSCRIPTION_ACTION, { paths: [path], ...request }).catch((error: unknown) => {
        if (/not available in this session/iu.test(error instanceof Error ? error.message : "")) throw new ReaderUnavailable("This Learning Coach cannot read worksheets");
        throw error;
      });
      const [job] = started.jobs ?? [];
      if (!started.ok || !job) throw new Error("The worksheet reading did not start");
      const done = await finished(job, until), reading = done.status === "succeeded" ? metadata(done).worksheet_transcription : undefined;
      if (reading) return reading;
      const code = metadata(done).error_code;
      if (typeof code === "string" && CANNOT_READ.includes(code)) throw new ReaderUnavailable(code);
      throw new Error("The worksheet reading failed");
    },
  };
}
