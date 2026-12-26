import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { tr } from "@/i18n";
import { courseLink, type CoursePackCatalogEntry, type GradeStage } from "./course-pack/course-pack-catalog";

function stageOf(pack: CoursePackCatalogEntry): GradeStage {
  if (pack.gradeStage) return pack.gradeStage;
  if (/^(primary|小学|[一二三四五六]年级)/u.test(pack.grade)) return "primary";
  if (/^(secondary|middle|初中)/u.test(pack.grade)) return "middle";
  if (/^(high|高中)/u.test(pack.grade)) return "high";
  return "general";
}

export function GuestShowcase({ packs }: { packs: CoursePackCatalogEntry[] }) {
  const [stage, setStage] = useState("");
  const [subject, setSubject] = useState("");
  const stages = { primary: tr("小学"), middle: tr("初中"), high: tr("高中"), general: tr("拓展") };
  const subjects = { math: tr("数学"), physics: tr("物理"), chemistry: tr("化学"), science: tr("科学"), english: tr("英语"), general: tr("综合") };
  const visible = packs.filter(pack => (!stage || stage === stageOf(pack)) && (!subject || subject === (pack.subject ?? "general")));
  function filters(label: string, options: string[][], selected: string, change: (key: string) => void) {
    return <div className="showcase-filters" role="group" aria-label={label}>
      <strong>{label}</strong>
      {[["", tr("全部")], ...options].map(([key, name]) =>
        <button type="button" key={key} aria-pressed={selected === key} onClick={() => change(key)}>{name}</button>)}
    </div>;
  }
  return <section className="showcase" aria-labelledby="showcase-title">
    <h2 id="showcase-title">{tr("互动精品课")}</h2>
    {filters(tr("学段"), Object.entries(stages), stage, setStage)}
    {filters(tr("学科"), Object.entries(subjects).filter(([key]) => packs.some(pack => (pack.subject ?? "general") === key)), subject, setSubject)}
    {!visible.length && <p role="status">{tr("这个分类的课程正在准备中，敬请期待。")}</p>}
    <div className="showcase-grid">
      {visible.map(pack => <Link key={pack.packId} to={courseLink(pack)}>
        <img src={pack.thumbnailUrl} loading="lazy" alt="" />
        <div>
          <small>{pack.grade === "college-calculus" ? tr("大学微积分") : stages[stageOf(pack)]} · {subjects[pack.subject ?? "general"]} · {pack.durationMinutes ?? Math.ceil(pack.durationSeconds / 60)} {tr("分钟")}</small>
          <h3>{tr(pack.title)} <ArrowUpRight size={18} aria-hidden="true" /></h3>
        </div>
      </Link>)}
    </div>
  </section>;
}
