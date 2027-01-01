import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ListTree,
  Play,
  X,
} from "lucide-react";
import type { PlaybackOutlineBeat, PlaybackOutlineStep } from "octos-lesson-language/player";
import { unlockAudio } from "@/home/voice/audio-playback";
import { useTeacherSkin } from "@/hooks/use-teacher-skin";
import { collapsedControlsEnabled } from "./component-control-policy";
import { LessonText } from "./lesson-text";
import { lessonPlainText } from "./lesson-plain-text";
import type { OllLessonRuntimeController } from "./use-oll-lesson-runtime";

function itemState(
  item: Pick<PlaybackOutlineStep | PlaybackOutlineBeat, "id" | "end_cursor">,
  currentId: string | undefined,
  cursor: number,
): "current" | "completed" | "upcoming" {
  if (item.id === currentId) return "current";
  return cursor >= item.end_cursor ? "completed" : "upcoming";
}

export function OllCourseOutline({
  runtime,
  coursePortrait = false,
}: {
  runtime: OllLessonRuntimeController;
  coursePortrait?: boolean;
}) {
  useLocale();
  const { skin } = useTeacherSkin();
  const [open, setOpen] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const steps = useMemo(() => runtime.outline.flatMap(topic => topic.steps), [runtime.outline]);
  const currentStep = steps.find(step => step.id === runtime.currentStepId);
  const reached = open
    ? steps.filter(step => itemState(step, runtime.currentStepId, runtime.cursor) !== "upcoming").length
    : 0;

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggleStep = (stepId: string) => {
    setExpandedSteps((current) => {
      const next = new Set(current);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  const select = (action: () => void) => {
    unlockAudio();
    action();
    setOpen(false);
  };

  return (
    <div className="oll-course-outline" data-portrait={coursePortrait || skin === "portrait" ? "true" : undefined} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="oll-course-outline-trigger"
        data-learning-board-occlusion={collapsedControlsEnabled() ? "" : undefined}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tr("打开本课目录")}
        title={tr("本课目录")}
      >
        <ListTree size={15} />
        <span className="oll-course-outline-trigger-copy">
          <small>{tr("本课目录")}</small>
          <b>{currentStep?.title ? <LessonText text={currentStep.title} /> : tr("选择讲解步骤")}</b>
        </span>
        <ChevronDown size={14} />
      </button>

      {open ? (
        <div
          className="oll-course-outline-panel"
          role="dialog"
          aria-label={tr("本课目录")}
        >
          <div className="oll-course-outline-heading">
            <h2>{tr("本课目录")}</h2>
            <span>{steps.length === 1 ? tr("1 步") : tr("{{v0}} 步", { v0: steps.length })}</span>
            <button
              type="button"
              className="oll-course-outline-close"
              aria-label={tr("关闭本课目录")}
              title={tr("关闭本课目录")}
              onClick={close}
            >
              <X size={16} />
            </button>
            <div
              className="oll-course-outline-progress"
              role="progressbar"
              aria-label={tr("课程步骤")}
              aria-valuenow={reached}
              aria-valuemax={steps.length}
            >
              <div style={{ width: `${steps.length ? reached / steps.length * 100 : 0}%` }} />
            </div>
          </div>

          <nav className="oll-course-outline-scroll" aria-label={tr("课程步骤")}>
            {runtime.outline.map((topic, topicIndex) => (
              <section className="oll-course-topic" key={topic.id}>
                <header>
                  <span>{String(topicIndex + 1).padStart(2, "0")}</span>
                  <h3><LessonText text={topic.title} /></h3>
                </header>
                <ol>
                  {topic.steps.map((step, stepIndex) => {
                    const state = itemState(
                      step,
                      runtime.currentStepId,
                      runtime.cursor,
                    );
                    const title = lessonPlainText(step.title);
                    const expanded = expandedSteps.has(step.id);
                    return (
                      <li
                        className={`oll-course-step is-${state}`}
                        key={step.id}
                      >
                        <div className="oll-course-step-row">
                          <button
                            type="button"
                            className="oll-course-step-main"
                            title={title}
                            onClick={() => select(() => runtime.viewStep(step.id))}
                            aria-current={state === "current" ? "step" : undefined}
                            aria-label={tr("查看步骤：{{v0}}", { v0: title })}
                          >
                            <span className="oll-course-step-status">
                              {state === "completed"
                                ? <Check size={12} />
                                : stepIndex + 1}
                            </span>
                            <span><LessonText text={step.title} /></span>
                          </button>
                          {step.beats.length > 0 ? (
                            <button
                              type="button"
                              className="oll-course-expand"
                              onClick={() => toggleStep(step.id)}
                              aria-label={tr("{{v0}}{{v1}}的讲解片段", { v0: expanded ? tr("收起") : tr("展开"), v1: title })}
                              aria-expanded={expanded}
                            >
                              {expanded
                                ? <ChevronDown size={14} />
                                : <ChevronRight size={14} />}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="oll-course-play"
                            onClick={() => select(() => runtime.playStep(step.id))}
                            aria-label={tr("从步骤开始播放：{{v0}}", { v0: title })}
                          >
                            <Play size={12} fill="currentColor" />
                          </button>
                        </div>
                        {expanded ? (
                          <ol className="oll-course-beats">
                            {step.beats.map((beat, beatIndex) => {
                              const beatState = itemState(
                                beat,
                                runtime.currentBeatId,
                                runtime.cursor,
                              );
                              const preview = beatState === "upcoming" ? tr("未播放片段") : beat.title;
                              const beatTitle = beatState === "upcoming" ? `${preview} ${beatIndex + 1}` : lessonPlainText(preview);
                              return (
                                <li className={`is-${beatState}`} key={beat.id}>
                                  <button
                                    type="button"
                                    className="oll-course-beat-main"
                                    title={beatTitle}
                                    onClick={() => select(() => runtime.viewBeat(beat.id))}
                                    aria-current={
                                      beatState === "current" ? "step" : undefined
                                    }
                                    aria-label={tr("查看讲解片段：{{v0}}", { v0: beatTitle })}
                                  >
                                    <span>{beatIndex + 1}</span>
                                    <b><LessonText text={preview} /></b>
                                  </button>
                                  <button
                                    type="button"
                                    className="oll-course-beat-play"
                                    onClick={() => select(() => runtime.playBeat(beat.id))}
                                    aria-label={tr("从讲解片段开始播放：{{v0}}", { v0: beatTitle })}
                                  >
                                    <Play size={10} fill="currentColor" />
                                  </button>
                                </li>
                              );
                            })}
                          </ol>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </nav>
        </div>
      ) : null}
    </div>
  );
}
