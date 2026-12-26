import { tr } from "@/i18n";
import { useEffect, useState } from "react";
import {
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
