import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { normalizeAuthoringLesson } from "octos-lesson-language";
import { inspectLesson, save, saveJson, sha256 } from "./lesson.mjs";

export function requireCoach(coachBin) {
  const { GEMINI_API_KEY, OLL_MODEL } = process.env;
  if (!coachBin || !GEMINI_API_KEY?.trim() || !OLL_MODEL?.trim()) {
    throw new Error("Generation requires --coach-bin, GEMINI_API_KEY and OLL_MODEL");
  }
}

function runCoach(course, coachBin, directory) {
  requireCoach(coachBin);
  const { PATH, GEMINI_API_KEY, OLL_MODEL } = process.env;
  const workspace = realpathSync(mkdtempSync(join(directory, "generation-")));
  try {
    const result = spawnSync(process.execPath, [resolve(coachBin), "oll_generate_lesson"], {
      cwd: workspace, encoding: "utf8", timeout: 600_000, maxBuffer: 16 * 1024 * 1024,
      env: {
        PATH, GEMINI_API_KEY, OLL_PROVIDER: "gemini", OLL_MODEL, OLL_THINKING_LEVEL: "MEDIUM",
        OCTOS_WORK_DIR: workspace, OCTOS_SESSION_WORKSPACE: workspace,
      },
      input: JSON.stringify({
        turn_id: randomUUID(), learner_request: course.learnerRequest,
        input_modality: "text", request_source: "self_contained",
        language: course.locale, sandbox_widgets_enabled: true,
      }),
    });
    // Retain only counts. Never forward Coach's logs or provider response.
    const calls = [];
    for (const line of (result.stderr ?? "").split("\n")) {
      if (!line.startsWith("learning-coach: ")) continue;
      let entry;
      try { entry = JSON.parse(line.slice("learning-coach: ".length)); }
      catch { continue; }
      if (entry?.stage === "model-call" && entry.status === "started") calls.push(entry);
    }
    const metrics = {
      calls: calls.length,
      repairs: calls.filter(c => c.lesson_plan_attempt > 1).length,
      medium: calls.length > 0 && calls.every(c => c.thinking_level === "MEDIUM" && c.model === OLL_MODEL),
    };
    if (result.status !== 0) throw new Error();
    const response = JSON.parse(result.stdout);
    if (!response.success) throw new Error();
    // Coach can also return intermediate parts. Only accept a finished artifact.
    for (const file of response.files_to_send ?? []) {
      if (typeof file !== "string" || /\.part-\d+\.octos-lesson\.json$/u.test(file)
        || !/\.(?:jsonl|octos-lesson\.json)$/u.test(file)) continue;
      const path = realpathSync(resolve(workspace, file));
      if (!path.startsWith(workspace + sep)) throw new Error();
      let bytes = readFileSync(path);
      if (bytes.includes(GEMINI_API_KEY)) throw new Error();
      if (file.endsWith(".json")) {
        const document = JSON.parse(bytes);
        const events = normalizeAuthoringLesson(document, {
          lessonId: course.packId, boardId: course.packId, baseRevision: 0,
        });
        bytes = Buffer.from(events.map(event => JSON.stringify(event)).join("\n") + "\n");
        metrics.sections = document.steps.length;
        metrics.widgetHashes = document.steps.flatMap(step => step.beats.flatMap(beat =>
          beat.actions.filter(a => a.kind === "sandbox_widget").map(a => sha256(a.content.html))));
      }
      const last = bytes.toString("utf8").trimEnd().split("\n").at(-1);
      if (JSON.parse(last).event === "lesson.close") {
        const { widgets } = inspectLesson(bytes);
        if (metrics.widgetHashes) {
          const hashes = widgets.map(widget => sha256(widget.html));
          if (JSON.stringify(hashes) !== JSON.stringify(metrics.widgetHashes)) throw new Error();
        }
        saveJson(join(directory, "generation.json"), metrics);
        return bytes;
      }
    }
    throw new Error();
  } catch {
    // The process protocol, stderr and provider diagnostics can contain credentials.
    throw new Error("Learning Coach failed or returned no canonical lesson");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

export function generate(course, directory, coachBin, fixture) {
  const bytes = fixture ? readFileSync(fixture.jsonl) : runCoach(course, coachBin, directory);
  if (fixture) inspectLesson(bytes);
  save(join(directory, "lesson.jsonl"), bytes);
}
