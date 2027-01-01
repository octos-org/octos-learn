import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, ChevronDown, X } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { gradeLabel, type CoursePackCatalogEntry } from "./course-pack-catalog";
import { courseObjectives, isReviewedPack, type CurriculumStage, type ReviewedPack } from "./course-objectives";
import type { CourseAlignment } from "./course-alignment";
import "./course-details.css";

function stageLabel(stage: CurriculumStage) {
  switch (stage) {
    case 1: return tr("第一学段 · 1–2 年级");
    case 2: return tr("第二学段 · 3–4 年级");
    case 3: return tr("第三学段 · 5–6 年级");
    case 4: return tr("第四学段 · 7–9 年级");
    case 5: return tr("高中 · 必修");
    case 6: return tr("高中 · 选择性必修");
  }
}

function LessonScope({ packId, alignment }: { packId: ReviewedPack; alignment: CourseAlignment }) {
  const locale = useLocale();
  const { category } = courseObjectives[packId];
  const meaning = {
    直接对应: tr("课标明确提出本课的主要学习目标。"),
    综合应用: tr("本课把多项课标知识用在同一个问题里。"),
    方法拓展: tr("课标列出基础知识，具体题型和解法由课程选用。"),
  };
  const standard = alignment.references[0].stage <= 4
    ? tr("义务教育数学课程标准（2022 年版 2025 年修订）")
    : tr("普通高中数学课程标准（2017 年版 2025 年修订）");
  return <>
    <h3>{tr("课堂问题")}</h3>
    <p>{alignment.question[locale]}</p>
    <details className="course-details-alignment">
      <summary>
        {tr("课标依据与本课范围")}
        <ChevronDown aria-hidden="true" size={20} />
      </summary>
      <div className="course-details-scope">
        <h3>{tr("课程编辑归类")} · {tr(category)}</h3>
        <p>{meaning[category]}</p>
        <h3>{tr("本课范围")}</h3>
        <p>{alignment.scope[locale]}</p>
      </div>
      <h3>{tr("相关条目摘要")}</h3>
      <p className="course-details-source">{standard}</p>
      <ul>
        {alignment.references.map(ref => (
          <li key={ref.summary["zh-CN"]}>
            <div><strong>{stageLabel(ref.stage)}</strong><span>{tr("第 {{page}} 页", { page: ref.page })}</span></div>
            <p>{ref.summary[locale]}</p>
            <small>{tr(ref.domain)} · {tr(ref.section)}</small>
          </li>
        ))}
      </ul>
      <p className="course-details-note">{tr("页码以印刷版为准。孩子是否掌握，还要看能否独立作答。")}</p>
    </details>
  </>;
}

function CourseDetailsDialog({ entry, packId, action, onClose }: {
  entry: CoursePackCatalogEntry; packId: ReviewedPack; action: ReactNode; onClose: () => void;
}) {
  useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [alignment, setAlignment] = useState<CourseAlignment | null>();
  const { topic, category, stages: [main, ...related] } = courseObjectives[packId];
  const grade = gradeLabel(entry);
  function dismiss() {
    dialog.current?.close?.();
    onClose();
  }
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
  }, []);
  // A missing detail chunk must never prevent opening the lesson itself.
  useEffect(() => {
    let active = true;
    void import("./course-alignment").then(({ courseAlignments }) => {
      if (active) setAlignment(courseAlignments[packId]);
    }, () => { if (active) setAlignment(null); });
    return () => { active = false; };
  }, [packId]);

  return <dialog ref={dialog} aria-labelledby={titleId} className="course-details-dialog"
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <header>
      <BookOpen size={18} aria-hidden="true" />{tr("课程详情")}{grade && <span>· {grade}</span>}
      <button type="button" onClick={dismiss} aria-label={tr("关闭课程详情")}><X size={22} aria-hidden="true" /></button>
    </header>
    <div className="course-details-scroll" tabIndex={0} role="region" aria-labelledby={titleId}>
      <h2 id={titleId}>{tr(entry.title)}</h2>
      <div className="course-details-objective">
        <h3>{tr("这节课学什么")}</h3>
        <p>{tr(topic)}</p>
        <dl>
          <div>
            <dt>{main > 4 ? tr("高中课程模块") : category === "方法拓展" ? tr("基础知识所在学段") : tr("课标学段")}</dt>
            <dd>{stageLabel(main)}</dd>
          </div>
          {related.length > 0 && <div>
            <dt>{tr("同时涉及")}</dt>
            <dd>{related.map(stageLabel).join(" / ")}</dd>
          </div>}
        </dl>
      </div>
      {alignment ? <LessonScope packId={packId} alignment={alignment} />
        : <p role="status">{alignment === null ? tr("本课的详细依据暂时无法显示。") : tr("正在读取本课资料…")}</p>}
    </div>
    {action && <footer>{action}</footer>}
  </dialog>;
}

export function CourseDetailsButton({ entry, action }: { entry: CoursePackCatalogEntry; action: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!isReviewedPack(entry.packId)) return null;
  return <>
    <button ref={trigger} className="course-details-button" type="button" aria-haspopup="dialog"
      aria-label={tr("课程详情 · {{title}}", { title: tr(entry.title) })} onClick={() => setOpen(true)}>
      <BookOpen size={16} aria-hidden="true" />{tr("课程详情")}
    </button>
    {open && createPortal(<CourseDetailsDialog key={entry.packId} entry={entry} packId={entry.packId} action={action}
      onClose={() => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }} />, document.body)}
  </>;
}
