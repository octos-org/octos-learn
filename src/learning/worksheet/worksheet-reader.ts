import { invokeSkillAction, listSkillActionJobs, readSkillActionJob, type SkillActionJob } from "@/api/skill-actions";
import { uploadFiles } from "@/api/chat";
import { startBridgeForSession } from "@/runtime/ui-protocol-runtime";
import { worksheetReadingJob } from "./worksheet-draft";
import { ReaderUnavailable, WORKSHEET_TRANSCRIPTION_ACTION, type WorksheetTranscriber, type WorksheetTranscriptionRequest } from "./worksheet-transcription";

/** How long the learner waits for a reading, from the first step to the last, before being asked to type the answers. */
const LONGEST_WAIT = 75_000;
/** An image this small is sent in a moment; one that takes longer is stuck. */
const LONGEST_UPLOAD = 20_000;
const PAUSES = [800, 1200, 2000, 3000];
/** Learning Coach's errors that another try cannot mend. */
const CANNOT_READ = ["WORKSHEET_VISION_UNSUPPORTED", "WORKSHEET_IMAGE_NOT_READ"];

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const metadata = (job: SkillActionJob): Record<string, unknown> => object(job.result) && object(job.result.structured_metadata) ? job.result.structured_metadata : {};
const running = (job: SkillActionJob) => job.status === "queued" || job.status === "running";

/** The composite's name begins with the submission it is of (worksheet-composite.ts), which is how its jobs are found again. */
const namePrefix = (submissionId: string) => `worksheet-${submissionId.slice(0, 8)}-`;

/** The readings of a finished job for the questions asked about, if it has every one of them. */
function found(job: SkillActionJob, request: WorksheetTranscriptionRequest, again: boolean): unknown {
  const reading = metadata(job).worksheet_transcription;
  if (!object(reading) || reading.submission_id !== request.submission_id || !Array.isArray(reading.items)) return undefined;
  const items = request.items.flatMap(({ item_id }) => (reading.items as unknown[]).filter((item) => object(item) && item.item_id === item_id
    && !(again && item.status === "service_error")));
  return items.length === request.items.length ? { ...reading, items } : undefined;
}
function failure(job: SkillActionJob): Error {
  const code = metadata(job).error_code;
  return typeof code === "string" && CANNOT_READ.includes(code) ? new ReaderUnavailable(code) : new Error("The worksheet reading failed");
}

/** Work that is given up after a while, whether or not it ever answers. `signal` tells it to stop. */
function limited(milliseconds: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  const over = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("The worksheet reading took too long")), { once: true }));
  over.catch(() => undefined);
  return { signal: controller.signal, within: <T,>(work: Promise<T>): Promise<T> => Promise.race([work, over]), done: () => clearTimeout(timer) };
}

/**
 * Reads worksheets with Learning Coach, as a background job of the board's own session. Every new job is paid for, so
 * none is begun while an earlier one of the same submission may exist: the service keeps jobs and their results, and
 * this device keeps the last one's name. Not being able to ask is not the same as there being none.
 */
export function coachReader(sessionId: string): WorksheetTranscriber {
  return {
    async read(request, { owner, image, live, again }) {
      const limit = limited(LONGEST_WAIT);
      const check = () => { if (limit.signal.aborted || !live()) throw new Error("The worksheet is no longer open"); };
      /** The job once it is done. A lost connection meanwhile does not end the wait; only time does. */
      const finished = async (job: SkillActionJob): Promise<SkillActionJob> => {
        let current = job;
        for (let turn = 0; running(current); turn += 1) {
          const wait = PAUSES[Math.min(turn, PAUSES.length - 1)]!;
          await limit.within(new Promise((resolve) => { setTimeout(resolve, wait); }));
          current = await limit.within(readSkillActionJob(sessionId, current.job_id).catch(() => current));
        }
        return current;
      };
      /** What earlier jobs of this submission found, newest first. Throws when that cannot be told. */
      const recover = async (): Promise<unknown> => {
        const noted = worksheetReadingJob.load(owner, sessionId, request.submission_id), prefix = namePrefix(request.submission_id);
        const known = noted && await limit.within(readSkillActionJob(sessionId, noted).catch((error: unknown) => {
          if (/job '.*' was not found/iu.test(error instanceof Error ? error.message : "")) return undefined;
          throw error;
        }));
        const first = known ? await finished(known) : undefined, reading = first && found(first, request, again);
        if (reading) return reading;
        const jobs = (await limit.within(listSkillActionJobs(sessionId, { actionId: WORKSHEET_TRANSCRIPTION_ACTION })))
          .filter((job) => job.job_id !== first?.job_id && [job.filename, job.input_path, job.materialized_path].some((name) => name?.includes(prefix)))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        const ended = first ? [first] : [];
        for (const job of jobs) {
          const done = await finished(job), earlier = found(done, request, again);
          if (earlier) return earlier;
          ended.push(done);
        }
        // It was tried, and failed: another try is the learner's to ask for.
        const failed = again ? undefined : ended.find((job) => job.status !== "succeeded");
        if (failed) throw failure(failed);
        return undefined;
      };
      try {
        check();
        await limit.within(startBridgeForSession(sessionId, undefined, { ownership: "observe" }));
        const earlier = await recover();
        if (earlier) return earlier;
        const file = await limit.within(image());
        check();
        const upload = limited(LONGEST_UPLOAD);
        const [path] = await limit.within(upload.within(uploadFiles([file], undefined, { profileId: owner, signal: upload.signal }))).finally(upload.done);
        if (!path) throw new Error("The worksheet image was not stored");
        check();
        const invoked = invokeSkillAction(sessionId, WORKSHEET_TRANSCRIPTION_ACTION, { paths: [path], ...request });
        // Noted whenever it answers, also after the learner stopped waiting.
        void invoked.then(({ jobs }) => { if (jobs?.[0]) worksheetReadingJob.save(owner, sessionId, request.submission_id, jobs[0].job_id); }, () => undefined);
        const started = await limit.within(invoked).catch((error: unknown) => {
          if (/not available in this session/iu.test(error instanceof Error ? error.message : "")) throw new ReaderUnavailable("This Learning Coach cannot read worksheets");
          throw error;
        });
        const [job] = started.jobs ?? [];
        if (!started.ok || !job) throw new Error("The worksheet reading did not start");
        const done = await finished(job), reading = done.status === "succeeded" ? metadata(done).worksheet_transcription : undefined;
        if (!reading) throw failure(done);
        return reading;
      } finally { limit.done(); }
    },
  };
}
