import { tr } from "@/i18n";
import type { TeacherDefinition } from "../teachers/teachers";
import { useCallback, useEffect, useState } from "react";
import {
  alternateVoice,
  coursePackNarrationBlob,
  coursePackRecording,
  loadCoursePack,
  type CoursePackPlaybackSource,
} from "./course-pack-loader";

export interface CoursePackLoadState {
  source: CoursePackPlaybackSource | null;
  loading: boolean;
  error: string | null;
}

export function useCoursePack(
  id: string | undefined,
  version?: string,
  expectedDigest?: string,
  guestPreview = false,
): CoursePackLoadState {
  const [result, setResult] = useState<{
    key: string;
    state: CoursePackLoadState;
  } | null>(null);
  const key = `${id}@${version ?? ""}:${expectedDigest ?? ""}:${guestPreview}`;

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void loadCoursePack(id, version, controller.signal, expectedDigest, guestPreview)
      .then((source) => {
        if (!controller.signal.aborted) {
          setResult({ key, state: { source, loading: false, error: null } });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setResult({
          key,
          state: {
            source: null,
            loading: false,
            error: cause instanceof Error ? cause.message : tr("课程包无法打开"),
          },
        });
      });
    return () => controller.abort();
  }, [expectedDigest, guestPreview, id, key, version]);

  if (!id) return { source: null, loading: false, error: null };
  return result?.key === key
    ? result.state
    : { source: null, loading: true, error: null };
}

// Keep the archive and lesson session alive across a teacher change. Retain at
// most the current alternate beat and never start it with the archive's timing.
export function useCoursePackNarration(source: CoursePackPlaybackSource | undefined,
  teacherId: TeacherDefinition["id"], beatId: string | undefined, active: boolean, playbackKey?: number) {
  const [loaded, setLoaded] = useState<{
    source: CoursePackPlaybackSource;
    teacherId: TeacherDefinition["id"];
    beatId: string;
    playbackKey?: number;
    clip: Awaited<ReturnType<typeof coursePackRecording>>;
  }>();
  const segment = source?.pack.manifest.narration.segments.find(beat => beat.beatId === beatId);
  const alternate = source && segment && alternateVoice(source, teacherId);
  const match = loaded && loaded.source === source && loaded.teacherId === teacherId && loaded.beatId === beatId
    && (Boolean(loaded.clip?.audio) || loaded.playbackKey === playbackKey);
  useEffect(() => {
    if (!active || !source || !alternate || !beatId || match) return;
    const request = new AbortController();
    void coursePackRecording(source, teacherId, beatId, request.signal).then(clip => {
      if (!request.signal.aborted) setLoaded({ source, teacherId, beatId, playbackKey, clip });
    }).catch(() => {
      if (!request.signal.aborted) setLoaded({ source, teacherId, beatId, playbackKey, clip: null });
    });
    return () => request.abort();
  }, [active, source, alternate, teacherId, beatId, playbackKey, match]);

  const clip = match ? loaded.clip : null;
  const resolveAudio = useCallback((id: string) => {
    if (alternate) return id === beatId ? clip?.audio ?? null : null;
    return source ? coursePackNarrationBlob(source, id) : null;
  }, [source, clip, beatId, alternate]);
  return {
    resolveAudio,
    pending: Boolean(alternate && !match),
    recordingDurationMs: clip?.durationMs ?? segment?.durationMs,
    recordedTeacher: alternate ? teacherId : source?.defaultTeacher,
    missingRecording: Boolean(alternate && match && !clip?.audio),
  };
}
