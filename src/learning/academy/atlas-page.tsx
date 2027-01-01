import { useLocale } from "@/i18n/use-locale";
import { tr } from "@/i18n";
import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useAuth } from "@/auth/auth-context";

import { openHistoryApi, type AnalysisStatus, type LearningMap } from "../history/history-api";
import { analysisNotice } from "../map/analysis-notice";
import { StarAtlas } from "../map/star-atlas/star-atlas";
import { readCurriculum } from "../map/star-atlas/atlas-model";
import { newBoardHref } from "../new-board-href";
import { AcademyHeader } from "./academy-header";
import { useGuestProgress } from "./guest-progress";

type Progress = Pick<LearningMap, "topics" | "taught"> & { guest?: boolean };

function chartModule({ default: raw }: { default: string }) {
  const atlas = readCurriculum(raw);
  return { default: function Chart(props: Progress) {
    const navigate = useNavigate();
    return <StarAtlas {...props} chart={atlas} onAsk={draft => navigate(newBoardHref(draft))} />;
  } };
}
const Domestic = lazy(() => import("../map/star-atlas/cn-math.json?raw").then(chartModule));
const International = lazy(() => import("../map/star-atlas/marble-math.json?raw").then(chartModule));

function CurriculumAtlas(props: Progress) {
  const [params] = useSearchParams();
  const curriculum = params.get("curriculum");
  const marble = curriculum === "marble" || (!curriculum && params.get("star")?.startsWith("mt_"));
  const Chart = marble ? International : Domestic;
  return <Suspense fallback={<p role="status">{tr("正在读取星图…")}</p>}>
    <Chart {...props} />
  </Suspense>;
}

function GuestAtlas() {
  const guest = useGuestProgress();
  return <CurriculumAtlas topics={guest.topics} guest />;
}

function AccountAtlas({ token }: { token: string }) {
  const [map, setMap] = useState<LearningMap>();
  const [analysis, setAnalysis] = useState<AnalysisStatus>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void openHistoryApi(token).then((api) => {
      if (!active) return;
      // The notice is optional; the atlas still shows if its status is unavailable.
      void api.analysisStatus().then((value) => { if (active) setAnalysis(value); }).catch(() => undefined);
      return api.learningMap();
    }).then((value) => { if (active) setMap(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [token]);
  const notice = analysisNotice(analysis);
  return <>
    {notice && <p role="status" className="academy-muted">{notice}</p>}
    {error && <p role="status">{tr("暂时读不到星图，请稍后再试。")}</p>}
    {!error && !map && <p role="status">{tr("正在读取星图…")}</p>}
    {(map || error) && <CurriculumAtlas topics={map?.topics ?? []} taught={map?.taught} />}
  </>;
}

/** The star atlas as its own place in the academy, full width. */
export function AtlasPage() {
  useLocale();
  const { token } = useAuth();
  return (
    <main className="course-launcher academy-page atlas-page">
      <div className="course-launcher-inner academy-wide">
        <AcademyHeader />
        <section className="academy-atlas" aria-labelledby="academy-atlas-title">
          <h1 id="academy-atlas-title" className="sr-only">{tr("星图")}</h1>
          {token ? <AccountAtlas key={token} token={token} /> : <GuestAtlas />}
        </section>
      </div>
    </main>
  );
}
