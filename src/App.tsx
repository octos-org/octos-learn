import {
  BrowserRouter,
  matchPath,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { CapabilitySettingsDialog } from "./byok/settings-dialog";
import { useAuth } from "./auth/auth-context";
import { AuthProvider } from "./auth/auth-provider";
import { AuthGuard } from "./auth/auth-guard";
import { LoginPage } from "./auth/login-page";
import { CourseLauncher } from "./learning/course-launcher";
import { findEmbeddedCoursePackEntry, isCoursePackIdentity, resetEmbeddedCoursePackCatalogCache } from "./learning/course-pack/course-pack-catalog";
import { LearningSetupGate, SetupWhiteboard } from "./learning/setup-whiteboard";
import { AdminSettingsPage } from "./settings/settings-page";
import { AtlasPage } from "./learning/academy/atlas-page";
import { AchievementsPage } from "./learning/academy/achievements-page";
import { RecordsPage } from "./learning/academy/records-page";
import { TeachPlanPage } from "./learning/teach/teach-plan-page";
import { TeachLessonsPage } from "./learning/teach/teach-lessons-page";
import { AwardHost } from "./learning/academy/award-host";
import { acquireAwardHold, holdAwards } from "./learning/academy/award-events";
import { LearnerProfileSender } from "./learning/learner-profile/use-learner-profile";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { tr } from "./i18n";
import { useLocale } from "./i18n/use-locale";

// Visitors can explore the examples without downloading the editor or recording studio.
const LearningPage = lazy(() => import("./learning/learning-page").then(module => ({ default: module.LearningPage })));
const TeachStudioPage = lazy(() => import("./learning/teach/teach-studio-page").then(module => ({ default: module.TeachStudioPage })));
const TeachWatchPage = lazy(() => import("./learning/teach/teach-watch-page").then(module => ({ default: module.TeachWatchPage })));
const TeachLessonPlayerPage = lazy(() => import("./learning/teach/teach-lesson-player-page").then(module => ({ default: module.TeachLessonPlayerPage })));
const AvatarLabPage = lazy(() => import("./learning/avatar/avatar-lab-page"));
const GestureLabPage = lazy(() => import("./learning/gesture/gesture-lab-page"));
const IllustratedAvatarPage = lazy(() => import("./learning/avatar/illustrated-avatar-page"));
const LearnerPackageViewer = lazy(() => import("./learning/teach/learner-package-viewer"));
const HandwritingLabPage = lazy(() => import("./learning/handwriting/handwriting-lab-page").then(module => ({ default: module.HandwritingLabPage })));
// Standalone Arcade (docs/ARCADE_PLAN.md decision 18): no account or server needed.
const ArcadeApp = lazy(() => import("./arcade/arcade-app"));

function LegacyLearningRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: "/board", search }} replace />;
}

function ProductRoot() {
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  // Pre-launcher bookmarked fixture and CoursePack URLs still open the canvas.
  return query.has("oll-fixture") || query.has("course-pack")
    ? <Navigate to={{ pathname: "/board", search }} replace />
    : <CourseLauncher />;
}

function CourseRoute() {
  const { packId } = useParams();
  const [query] = useSearchParams();
  const version = query.get("version");
  const { token, loading } = useAuth();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [checked, setChecked] = useState<{ key: string; available: boolean }>();
  const valid = Boolean(packId && version && isCoursePackIdentity(packId, version));
  const key = JSON.stringify([packId, version, attempt]);
  useEffect(() => {
    if ((token && !loading) || !valid || !packId || !version) return;
    let active = true;
    void findEmbeddedCoursePackEntry(packId, version).then(entry => {
      if (active) setChecked({ key, available: Boolean(entry) });
    });
    return () => { active = false; };
  }, [token, loading, valid, packId, version, key]);

  // Reviewed courses can play while account validation is still pending offline.
  const reviewed = checked?.key === key && checked.available;
  if (valid && ((loading && !reviewed) || (!token && checked?.key !== key))) {
    return <main className="workbench-shell grid h-full place-items-center" role="status">{tr("Loading…")}</main>;
  }
  if (!packId || !version || !valid || (!token && !reviewed)) {
    return <main className="workbench-shell flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
      <h1 className="text-xl font-semibold">{tr("这节课暂时无法打开")}</h1>
      <p>{tr("请检查课程链接，或返回首页选择其他课程。")}</p>
      <div className="flex gap-4">
        <button className="rounded-lg bg-teal-700 px-5 py-3 text-white" onClick={() => {
          resetEmbeddedCoursePackCatalogCache();
          setAttempt(value => value + 1);
        }}>{tr("重试")}</button>
        <button className="rounded-lg border px-5 py-3" onClick={() => navigate("/", { replace: true })}>{tr("返回首页")}</button>
      </div>
    </main>;
  }
  const courseMode = query.get("mode") === "learn" ? "learn" : "preview";
  const instanceId = query.get("instance");
  const boardQuery = new URLSearchParams({
    "course-pack": packId,
    "course-version": version,
    "course-mode": courseMode,
  });
  const title = query.get("title")?.trim();
  if (title) boardQuery.set("course-title", title.slice(0, 120));
  const collectionId = query.get("collection");
  if (collectionId) boardQuery.set("collection", collectionId);
  if (courseMode === "learn" && instanceId?.startsWith("learn-")) {
    boardQuery.set("course-instance", instanceId);
  }
  const search = `?${boardQuery.toString()}`;
  return <Navigate to={{ pathname: "/board", search }} replace />;
}

export function AppRoutes() {
  const location = useLocation();
  const locale = useLocale();
  useEffect(() => {
    document.title = location.pathname === "/" ? tr("Octos Learn | AI Math Tutor & Interactive Whiteboard") : "Octos Learn";
    const description = document.querySelector('meta[name="description"]');
    description?.setAttribute("content", tr("在互动白板上和 AI 老师一起探索数学。无需账号或 API Key，即可体验三个互动示例。"));
  }, [locale, location.pathname]);
  // Back and Forward can revisit the same history key. Each visit owns a fresh hold through
  // authentication, lazy loading and session discovery, released by that page or on departure.
  const visit = useMemo(() => {
    const board = matchPath("/board", location.pathname) || matchPath("/learn", location.pathname);
    return board ? Symbol("board visit") : undefined;
  }, [location]);
  useLayoutEffect(() => {
    if (!visit) return;
    holdAwards(visit, true);
    return () => holdAwards(visit, false);
  }, [visit]);
  // The router may defer the new render. Cover the interval from popstate until the next
  // route's layout effects have taken over, including a redirect from a legacy link.
  useEffect(() => {
    let release: (() => void) | undefined;
    const onPop = () => { release ??= acquireAwardHold(); };
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("popstate", onPop, true);
      release?.();
    };
  }, [location]);
  const loading = <div className="workbench-shell grid h-full place-items-center" role="status">{tr("Loading…")}</div>;
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<ProductRoot />} />
      <Route path="/course/:packId" element={<CourseRoute />} />
      <Route path="/learn" element={<LegacyLearningRedirect />} />
      <Route path="/arcade/*" element={<Suspense fallback={null}><ArcadeApp /></Suspense>} />
      <Route element={<AuthGuard />}>
        <Route path="/gesture-lab" element={<Suspense fallback={null}><GestureLabPage /></Suspense>} />
        <Route path="/handwriting-lab" element={<Suspense fallback={null}><HandwritingLabPage /></Suspense>} />
        <Route path="/board" element={<LearningSetupGate><Suspense fallback={loading}><LearningPage key={location.key} visit={visit} /></Suspense></LearningSetupGate>} />
        <Route path="/setup" element={<SetupWhiteboard />} />
        <Route path="/settings" element={<AdminSettingsPage />} />
        <Route path="/atlas" element={<AtlasPage />} />
        <Route path="/teachers" element={<Navigate to="/settings?tab=teachers" replace />} />
        <Route path="/achievements" element={<AchievementsPage />} />
        <Route path="/records" element={<RecordsPage />} />
        <Route path="/teach" element={<TeachLessonsPage />} />
        <Route path="/teach/new" element={<TeachPlanPage />} />
        <Route path="/teach/avatar-lab" element={<Suspense fallback={null}><AvatarLabPage /></Suspense>} />
        <Route path="/teach/avatar-2d" element={<Suspense fallback={null}><AvatarLabPage /></Suspense>} />
        <Route path="/teach/avatar-2d/example" element={<Suspense fallback={null}><IllustratedAvatarPage /></Suspense>} />
        <Route path="/teach/package" element={<Suspense fallback={null}><LearnerPackageViewer /></Suspense>} />
        <Route path="/teach/lessons" element={<Navigate to="/teach" replace />} />
        <Route path="/teach/lessons/:id/play" element={<Suspense fallback={loading}><TeachLessonPlayerPage /></Suspense>} />
        <Route path="/teach/:id" element={<Suspense fallback={loading}><TeachStudioPage /></Suspense>} />
        <Route path="/teach/:id/watch" element={<Suspense fallback={loading}><TeachWatchPage /></Suspense>} />
        <Route path="/report" element={<Navigate to="/records?tab=week" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <AppRoutes />
        <CapabilitySettingsDialog />
        <AwardHost />
        <LearnerProfileSender />
      </AuthProvider>
    </BrowserRouter>
  );
}
