import { ArrowRight, BookOpen, Sparkles } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { formatDate, tr } from "@/i18n";
import { courseLink } from "../course-pack/course-pack-catalog";
import { topicLabel } from "../map/taxonomy-labels";
import courseMap from "../map/topic-course-packs.json";
import { useGuestProgress } from "./guest-progress";
import "./guest-records.css";

const topicIds = new Map(Object.entries(courseMap.packs).map(([id, packId]) => [packId, id]));

export function GuestRecords({ tab, topicId }: {
  tab: "records" | "mistakes" | "week" | "month"; topicId: string | null;
}) {
  const { visits } = useGuestProgress();
  const { pathname, search } = useLocation();
  const rows = topicId ? visits.filter(item => topicIds.get(item.packId) === topicId) : visits;
  if (tab !== "records") {
    const prompt = tab === "mistakes" ? tr("登录后，可以把做错的题收进错题本。")
      : tab === "week" ? tr("登录后，每周都能回顾学过的知识点和做过的练习。")
      : tr("登录后，可以查看每月的学习天数和星图变化。");
    return <section className="guest-ledger">
      <BookOpen size={26} aria-hidden="true" />
      <p>{prompt}</p>
      <Link to={`/login?redirect=${encodeURIComponent(pathname + search)}`}>{tr("登录账号")}<ArrowRight size={16} /></Link>
    </section>;
  }
  return <>
    <div className="guest-record-summary">
      <span>{tr("访客的学习足迹只在当前标签页保留。")}</span>
      {topicId && <Link to="/records">{tr("全部学习记录")}<ArrowRight size={16} /></Link>}
    </div>
    {rows.length === 0
      ? <section className="guest-ledger">
        <Sparkles size={26} aria-hidden="true" />
        <p>{tr("从星图里选一颗带播放标记的星，开始第一节课。")}</p>
        <Link to="/atlas">{tr("打开星图")}<ArrowRight size={16} /></Link>
      </section>
      : <ol className="guest-lesson-list">
        {rows.map(item => {
          const topic = topicIds.get(item.packId);
          const { played_beats: beats, task_attempts: attempts, unassisted_successes: successes } = item.evidence;
          const status = item.completed ? tr("已听完") : tr("已开始");
          return <li key={item.packId}>
            <div>
              <small>{formatDate(item.at, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {status}</small>
              <h2>{tr(item.title)}</h2>
              <div className="guest-lesson-evidence">
                {beats > 0 && <span>{tr("听完 {{count}} 段讲解", { count: beats })}</span>}
                {attempts > 0 && <span>{tr("作答 {{count}} 次", { count: attempts })}</span>}
                {successes > 0 && <span>{tr("独立做对 {{count}} 次", { count: successes })}</span>}
                {topic && <Link to={`/atlas?star=${encodeURIComponent(topic)}`}><Sparkles size={15} />{topicLabel(topic, item.title)}</Link>}
              </div>
            </div>
            <Link className="guest-replay" to={courseLink(item)}>{tr("重新打开")}<ArrowRight size={16} /></Link>
          </li>;
        })}
      </ol>}
  </>;
}
