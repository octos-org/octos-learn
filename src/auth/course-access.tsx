import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { tr } from "@/i18n";
import {
  fetchCoursePackCatalog,
  findEmbeddedCoursePackEntry,
  isKnownEmbeddedCourse,
  resetEmbeddedCoursePackCatalogCache,
  supportsGuestPreview,
} from "@/learning/course-pack/course-pack-catalog";
import { isAndroidRuntime } from "@/learning/oll/board-chrome-insets";
import { useAuth } from "./auth-context";

type Access = "preview" | "login" | "unavailable";

async function guestAccess(packId: string, version: string | undefined, signal: AbortSignal): Promise<Access> {
  if (await findEmbeddedCoursePackEntry(packId, version, signal)) return "preview";
  // Versionless legacy board links retain the ordinary sign-in boundary.
  if (!version) return "login";
  const catalog = await fetchCoursePackCatalog(signal);
  const release = catalog.packs.find(pack => pack.packId === packId && pack.version === version);
  if (!release) return "unavailable";
  return !isAndroidRuntime() && supportsGuestPreview(release) ? "preview" : "login";
}

export function CourseAccess({ packId, version, children }: {
  packId: string;
  version?: string;
  children: ReactNode;
}) {
  const { token, loading } = useAuth();
  const location = useLocation();
  const [attempt, setAttempt] = useState(0);
  const [checked, setChecked] = useState<{ key: string; access: Access }>();
  const key = JSON.stringify([packId, version, attempt]);
  const authenticated = token && !loading;
  const embedded = isKnownEmbeddedCourse(packId, version);
  useEffect(() => {
    if (authenticated || embedded) return;
    const controller = new AbortController();
    void guestAccess(packId, version, controller.signal)
      .catch(() => "unavailable" as const)
      .then(access => {
        if (!controller.signal.aborted) setChecked({ key, access });
      });
    return () => controller.abort();
  }, [authenticated, embedded, key, packId, version]);

  // A reviewed lesson can open while account validation is pending offline.
  const access = checked?.key === key ? checked.access : undefined;
  if (authenticated || embedded || access === "preview") return children;
  if (loading || !access) {
    return <main className="workbench-shell grid h-full place-items-center" role="status">{tr("Loading…")}</main>;
  }
  if (access === "login") {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return <UnavailableCourse onRetry={() => {
    resetEmbeddedCoursePackCatalogCache();
    setAttempt(value => value + 1);
  }} />;
}

export function UnavailableCourse({ onRetry }: { onRetry: () => void }) {
  const navigate = useNavigate();
  return <main className="workbench-shell flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
    <h1 className="text-xl font-semibold">{tr("这节课暂时无法打开")}</h1>
    <p>{tr("请检查课程链接，或返回首页选择其他课程。")}</p>
    <div className="flex gap-4">
      <button className="rounded-lg bg-teal-700 px-5 py-3 text-white" onClick={onRetry}>{tr("重试")}</button>
      <button className="rounded-lg border px-5 py-3" onClick={() => navigate("/", { replace: true })}>{tr("返回首页")}</button>
    </div>
  </main>;
}
