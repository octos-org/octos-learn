import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Clock3, Headphones, SlidersHorizontal } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { portraitAsset } from "./teachers/teacher-portrait-state";
import { TEACHERS, useSelectedTeacher } from "./teachers/teachers";
import { CourseDetailsButton } from "./course-pack/course-details";
import { isReviewedPack } from "./course-pack/course-objectives";
import {
  courseLink, gradeLabel, gradeNames, gradeOf, normalizeSubject, type CoursePackCatalogEntry, type GradeStage,
} from "./course-pack/course-pack-catalog";

function stageOf(pack: CoursePackCatalogEntry): GradeStage {
  if (pack.gradeStage) return pack.gradeStage;
  const grade = gradeOf(pack);
  if (grade) return grade <= 6 ? "primary" : grade <= 9 ? "middle" : "high";
  if (/^(primary|小学|[一二三四五六]年级)/u.test(pack.grade)) return "primary";
  if (/^(secondary|middle|初中)/u.test(pack.grade)) return "middle";
  if (/^(high|高中)/u.test(pack.grade)) return "high";
  return "general";
}

export function CourseTeacherPicker() {
  const { teacher, setTeacherId } = useSelectedTeacher();
  const taglines = { alan: tr("一步步找理由"), doudou: tr("用比喻讲难题"), sufei: tr("把细节讲透") };
  return <div className="course-teachers" role="group" aria-label={tr("选择陪学老师")}>
    <strong>{tr("选择陪学老师")}</strong>
    {TEACHERS.map(({ id, name }) => (
      <button key={id} type="button" aria-pressed={teacher.id === id} aria-label={name}
        onClick={() => setTeacherId(id)}>
        <span className="course-teacher-face"><img src={portraitAsset(id, "portrait")} alt="" width={48} height={48} /></span>
        <span>{name}<small>{taglines[id]}</small></span>
        {teacher.id === id && <Check size={16} aria-hidden="true" />}
      </button>
    ))}
  </div>;
}

function filterLabels() {
  const stages = { primary: tr("小学"), middle: tr("初中"), high: tr("高中"), general: tr("拓展") };
  const subjects = { math: tr("数学"), physics: tr("物理"), chemistry: tr("化学"), science: tr("科学"), english: tr("英语"), general: tr("综合") };
  return { stages, subjects };
}

/** Move focus without committing a new teacher or filter until Enter is pressed. */
function moveChoice(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const choice = event.target;
  if (!(choice instanceof HTMLElement) || !event.currentTarget.contains(choice)) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("#showcase-title, [role='group']"));
    const row = rows.findIndex(item => item.contains(choice));
    if (row === -1) return;
    const next = row + (event.key === "ArrowDown" ? 1 : -1);
    const target = next === rows.length
      ? event.currentTarget.querySelector<HTMLElement>(".showcase-grid .course-collection-card, .showcase-grid .course-launcher-start")
      : rows[next]?.querySelector<HTMLElement>("button[aria-pressed='true']") ?? rows[next];
    if (target) {
      event.preventDefault();
      target.focus();
    }
    return;
  }
  if (!(choice instanceof HTMLButtonElement)) return;
  const group = choice.closest('[role="group"]');
  if (!group) return;
  const options = Array.from(group.querySelectorAll("button"));
  const index = options.indexOf(choice);
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: options.length - 1 }[event.key];
  if (next === undefined || !options[next]) return;
  event.preventDefault();
  options[next].focus();
}

export function CourseShowcase({ packs, filterBy, children }: {
  packs: CoursePackCatalogEntry[];
  filterBy: "subject" | "topic";
  children: (visible: CoursePackCatalogEntry[]) => ReactNode;
}) {
  const [stage, setStage] = useState("");
  const [grade, setGrade] = useState("");
  const [category, setCategory] = useState("");
  const { stages, subjects } = filterLabels();
  const byTopic = filterBy === "topic";
  const scoped = packs.filter(pack => !stage || stage === stageOf(pack));
  const grades = [...new Set(scoped.map(gradeOf).filter(Boolean))].sort((a, b) => a - b);
  const currentGrade = grades.includes(Number(grade)) ? grade : "";
  const graded = scoped.filter(pack => !currentGrade || Number(currentGrade) === gradeOf(pack));
  const topics = [...new Set(graded.flatMap(pack => pack.topicCategory ? [pack.topicCategory] : []))];
  const options = byTopic
    ? topics.map(topic => [topic, tr(topic)])
    : Object.entries(subjects).filter(([key]) => packs.some(pack => normalizeSubject(pack.subject) === key));
  const selected = options.some(([key]) => key === category) ? category : "";
  const visible = graded.filter(pack => !selected
    || selected === (byTopic ? pack.topicCategory : normalizeSubject(pack.subject)));

  function changeGrade(key: string) {
    setGrade(key);
    if (byTopic) setCategory("");
  }

  function filters(label: string, options: string[][], selected: string, change: (key: string) => void) {
    return <div className="showcase-filters" role="group" aria-label={label}>
      <strong>{label}</strong>
      {[["", tr("全部")], ...options].map(([key, name]) =>
        <button type="button" key={key} aria-pressed={selected === key} onClick={() => change(key)}>{name}</button>)}
    </div>;
  }
  return <section className="showcase" aria-labelledby="showcase-title" onKeyDown={moveChoice}>
    <div className="showcase-heading">
      <h2 id="showcase-title" tabIndex={-1}>{tr("互动精品课")}</h2>
      <span aria-live="polite">{visible.length} / {packs.length} {tr("节课")}</span>
    </div>
    <CourseTeacherPicker />
    <div className="showcase-options">
      {filters(tr("学段"), Object.entries(stages).filter(([key]) => !byTopic || key !== "general"),
        stage, key => { setStage(key); changeGrade(""); })}
      {grades.length > 0 && filters(tr("年级"), grades.map(n => [String(n), tr(gradeNames[n - 1]!)]), currentGrade, changeGrade)}
      {options.length > 0 && filters(byTopic ? tr("专题分类") : tr("学科"), options, selected, setCategory)}
    </div>
    {!visible.length && <p role="status">{tr("这个分类的课程正在准备中，敬请期待。")}</p>}
    {children(visible)}
  </section>;
}

export function GuestShowcase({ packs }: { packs: CoursePackCatalogEntry[] }) {
  useLocale();
  const { stages, subjects } = filterLabels();
  function metadata(pack: CoursePackCatalogEntry) {
    const level = gradeLabel(pack) ?? stages[stageOf(pack)];
    const topic = pack.topicCategory ? tr(pack.topicCategory) : subjects[normalizeSubject(pack.subject)];
    return <div className="course-launcher-card-meta">
      <span className="course-launcher-grade">{level}</span>
      <span className="showcase-topic">{topic}</span>
      {pack.featured && <span className="showcase-featured">{tr("热门")}</span>}
    </div>;
  }
  function card(pack: CoursePackCatalogEntry) {
    const reviewed = isReviewedPack(pack.packId);
    const offline = pack.capabilities.offlineNarration && <span className="showcase-offline">
      <Headphones size={15} aria-hidden="true" />{tr("可离线试听")}
    </span>;
    const start = <>{tr("开始互动")} <ArrowRight size={16} aria-hidden="true" /></>;
    return <article key={pack.packId} className={reviewed ? "showcase-lesson has-details" : "showcase-lesson"}>
      <Link className="course-collection-card" to={courseLink(pack)}>
        <img src={pack.thumbnailUrl} loading="lazy" alt="" />
        <div className="course-launcher-card-body">
          {metadata(pack)}
          <h3>{tr(pack.title)}</h3>
          <p>{tr(pack.description)}</p>
          <div className="course-launcher-facts">
            <span><Clock3 size={14} aria-hidden="true" />{pack.durationMinutes ?? Math.ceil(pack.durationSeconds / 60)} {tr("分钟")}</span>
            {(pack.hasInteractiveWidget ?? pack.capabilities.interactiveWhiteboard) &&
              <span><SlidersHorizontal size={14} aria-hidden="true" />{tr("互动微件")}</span>}
            {reviewed && offline}
          </div>
          <div className="course-launcher-card-footer course-launcher-actions">
            {!reviewed && offline}
            <span className="course-launcher-start">{start}</span>
          </div>
        </div>
      </Link>
      <CourseDetailsButton entry={pack} action={
        <Link className="course-launcher-start" to={courseLink(pack)}>{start}</Link>
      } />
    </article>;
  }
  return <CourseShowcase packs={packs} filterBy="subject">
    {visible => <div className="showcase-grid">{visible.map(card)}</div>}
  </CourseShowcase>;
}
