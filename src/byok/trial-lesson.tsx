import { useMemo } from "react";
import { tr, type Locale } from "@/i18n";
import { materializeOllLesson } from "@/learning/oll/oll-materialization";
import { LearningWhiteboard } from "@/learning/oll/oll-lesson-runtime";
import { useOllLessonRuntime } from "@/learning/oll/use-oll-lesson-runtime";
import "@/learning/learning-workspace.css";

// The server supplies text only. Build the same canonical program as a saved lesson,
// with a fixed set of actions and no account, persistent checkpoint or synthesis.
function program(title: string, steps: string[], language: Locale) {
  try {
    return materializeOllLesson({
      dsl: "octos.lesson", version: "0.1", profile: "authoring",
      lesson: { mode: "explain", language, title, goals: [title] },
      steps: steps.map((text, index) => ({
        key: `step-${index}`, purpose: title, beats: [{
          key: `show-${index}`, say: text,
          actions: [{
            do: "write", as: `note-${index}`, kind: "note", role: "conclusion",
            content: { text }, place: index ? { relation: "below", anchor: `note-${index - 1}` }
              : { relation: "new_region", region_role: "lesson_origin" },
          }],
        }],
      })),
      close: { summary: title, focus: [`note-${steps.length - 1}`] },
    }, { lessonId: "trial", boardId: "trial-board", baseRevision: 0, regionIntent: "new_topic", regionId: "trial-region" })
      .map(event => JSON.stringify(event)).join("\n");
  } catch {
    // The accessible step reader remains available for text outside the OLL schema.
    return null;
  }
}

export default function TrialLesson({ title, steps, language }: { title: string; steps: string[]; language: Locale }) {
  const source = useMemo(() => program(title, steps, language), [title, steps, language]);
  const runtime = useOllLessonRuntime({ source, storageKey: "trial", transient: true });
  if (!runtime) return null;
  return <>
    {runtime.cursor > 0 && <div className="trial-board"><LearningWhiteboard embedded runtime={runtime} /></div>}
    <button type="button" className="trial-trigger"
      onClick={runtime.completed ? runtime.restart : runtime.playing ? runtime.pause : runtime.play}>
      {runtime.completed ? tr("再看一遍") : runtime.playing ? tr("暂停播放") : tr("播放这节课")}
    </button>
  </>;
}
