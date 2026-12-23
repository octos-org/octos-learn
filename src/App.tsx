import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { CapabilitySettingsDialog } from "./byok/settings-dialog";
import { AuthProvider } from "./auth/auth-context";
import { AuthGuard } from "./auth/auth-guard";
import { LoginPage } from "./auth/login-page";
import { LearningPage } from "./learning/learning-page";
import { CourseLauncher } from "./learning/course-launcher";
import { isCoursePackIdentity } from "./learning/course-pack/course-pack-catalog";
import { LearningSetupGate, SetupWhiteboard } from "./learning/setup-whiteboard";
import { AdminSettingsPage } from "./settings/settings-page";
import { AtlasPage } from "./learning/academy/atlas-page";
import { AchievementsPage } from "./learning/academy/achievements-page";
import { RecordsPage } from "./learning/academy/records-page";
import { TeachPlanPage } from "./learning/teach/teach-plan-page";
import { TeachStudioPage } from "./learning/teach/teach-studio-page";
import { TeachWatchPage } from "./learning/teach/teach-watch-page";
import { TeachLessonsPage } from "./learning/teach/teach-lessons-page";
import { TeachLessonPlayerPage } from "./learning/teach/teach-lesson-player-page";
import { AwardHost } from "./learning/academy/award-host";
import { LearnerProfileSender } from "./learning/learner-profile/use-learner-profile";
import { lazy, Suspense } from "react";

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
  if (!packId || !version || !isCoursePackIdentity(packId, version)) {
    return <Navigate to="/" replace />;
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
        <Route path="/board" element={<LearningSetupGate><LearningPage key={location.key} /></LearningSetupGate>} />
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
        <Route path="/teach/lessons/:id/play" element={<TeachLessonPlayerPage />} />
        <Route path="/teach/:id" element={<TeachStudioPage />} />
        <Route path="/teach/:id/watch" element={<TeachWatchPage />} />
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
