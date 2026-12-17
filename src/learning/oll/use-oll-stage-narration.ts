import { useCallback, useEffect, useRef } from "react";
import type { AudioPlaybackClock } from "../../home/voice/audio-playback";
import type { OllLessonRuntimeController } from "./use-oll-lesson-runtime";

type StageRuntime = Pick<OllLessonRuntimeController,
  "startNarration" | "completeNarration" | "attachMediaClock" | "readSpeechOffsetMs" | "seekGeneration" | "speechDone">;

/**
 * Connects a lesson's narration clip to the OLL stage clock (North Star M2), for every page that plays a lesson: the
 * clip is asked for from where the stage stands, its start, end and clock are reported with the playback request it
 * was started for (`seekGeneration`), and a clip that could not start part way says so, so the stage starts the
 * speech phase again with it. Pass the result's fields to `useOllNarrationTts`.
 */
export function useOllStageNarration(runtime: StageRuntime | null | undefined) {
  const runtimeRef = useRef(runtime);
  useEffect(() => { runtimeRef.current = runtime; }, [runtime]);
  const onPlaybackStart = useCallback((beatId: string, start?: { offsetMs: number; playbackKey?: number }) => {
    runtimeRef.current?.startNarration(beatId, start ? { generation: start.playbackKey, offsetMs: start.offsetMs } : undefined);
  }, []);
  const onPlaybackComplete = useCallback((beatId: string, playbackKey?: number) => {
    runtimeRef.current?.completeNarration(beatId, playbackKey);
  }, []);
  // The clip's clock, attached before its start is reported: while it plays, the stage keeps the voice's time.
  const onStageClock = useCallback((beatId: string, clock: AudioPlaybackClock | null, playbackKey?: number) => {
    if (playbackKey === undefined) return;
    runtimeRef.current?.attachMediaClock(beatId, playbackKey, clock);
  }, []);
  const readStartOffsetMs = useCallback(() => runtimeRef.current?.readSpeechOffsetMs() ?? 0, []);
  return {
    onPlaybackStart,
    onPlaybackComplete,
    onStageClock,
    readStartOffsetMs,
    playbackKey: runtime?.seekGeneration,
    /** The clip has ended: it is not played again (after a pause, an animation may still run on past the voice). */
    speechDone: Boolean(runtime?.speechDone),
  };
}
