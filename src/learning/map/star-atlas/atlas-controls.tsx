import { useMemo, type KeyboardEvent, type Ref } from "react";
import { ChevronDown, CircleHelp, CloudFog, LocateFixed } from "lucide-react";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { gradeNames } from "../../course-pack/course-pack-catalog";
import { topicLabel } from "../taxonomy-labels";
import { stageIndex } from "./cone-layout";
import type { Atlas } from "./atlas-model";
import { topicGrade, type StarCourse } from "./course-marks";
import { CatalogSearch, CurriculumSwitch } from "./curriculum";

interface AtlasControlsProps {
  atlas: Atlas;
  scope?: "all" | "primary";
  primaryCount: number;
  courses: ReadonlyMap<number, StarCourse>;
  findCourses: boolean;
  unveil: boolean;
  selected: number | null;
  pickerRef: Ref<HTMLSelectElement>;
  onMove: (target: "primary" | "all" | number) => void;
  onToggleCourses: () => void;
  onToggleMist: () => void;
}

function moveAcrossControls(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  // Native up/down and type-ahead stay with the picker.
  const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button,select"));
  const index = fields.indexOf(event.target as HTMLElement);
  if (index < 0) return;
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
  if (next === undefined || !fields[next]) return;
  event.preventDefault();
  fields[next].focus();
}

/** The native select provides keyboard, TV remote and screen reader access to every star. */
export function AtlasControls({
  atlas, primaryCount, courses, findCourses, unveil, selected, pickerRef, scope,
  onMove, onToggleCourses, onToggleMist,
}: AtlasControlsProps) {
  const locale = useLocale();
  const groups = useMemo(() => {
    if (atlas.curriculum) return null;
    const byGrade = gradeNames.map(() => [] as { id: string; label: string; kind?: StarCourse["kind"] }[]);
    atlas.stars.forEach(({ id }, i) => {
      byGrade[topicGrade(id) - 1].push({ id, label: topicLabel(id, id, locale), kind: courses.get(i)?.kind });
    });
    const collator = new Intl.Collator(locale, { numeric: true });
    return byGrade.map((group, grade) => (
      <optgroup key={grade} label={tr(gradeNames[grade])}>
        {group.sort((a, b) => {
          // Surface lessons first when searching. Every topic stays accessible.
          if (findCourses && Boolean(a.kind) !== Boolean(b.kind)) return a.kind ? -1 : 1;
          return collator.compare(a.label, b.label);
        }).map(({ id, label, kind }) => (
          <option key={id} value={id}>
            {label}{kind ? " · " + (kind === "direct" ? tr("专属精品课") : tr("关联复习")) : ""}
          </option>
        ))}
      </optgroup>
    ));
  }, [atlas, courses, findCourses, locale]);

  return <div className="star-atlas-controls" onKeyDown={moveAcrossControls}>
    <div className="star-atlas-find">
      <div className="atlas-scale">
        <button type="button" aria-pressed={scope === "primary"} onClick={() => onMove("primary")}>{atlas.curriculum?.id === "marble" ? locale === "zh-CN" ? "3–6 岁" : "3–6" : tr("小学")} · {primaryCount}</button>
        <button type="button" aria-pressed={scope === "all"} onClick={() => onMove("all")}>{tr("全图")} · {atlas.stars.length}</button>
      </div>
      {atlas.curriculum && <CatalogSearch atlas={atlas} onPick={onMove} />}
      <div className="atlas-picker">
        <LocateFixed aria-hidden="true" size={16} />
        <select ref={pickerRef} aria-label={tr("定位知识点")} value={selected === null ? "" : atlas.stars[selected].id}
          onChange={event => {
            const index = atlas.byId.get(event.currentTarget.value);
            if (index !== undefined) onMove(index);
          }}>
          <option value="" disabled>{tr("定位知识点")}</option>
          {atlas.curriculum ? atlas.rings.map((_, ring) =>
            <optgroup key={ring} label={atlas.curriculum?.id === "marble" ? ["3–6", "7–11", "12–15"][ring] :
              (locale === "zh-CN" ? ["小学","初中","高中"] : ["Primary","Lower secondary","Upper secondary"])[ring]}>
              {atlas.stars.map((s,i) => stageIndex(atlas,i) === ring && <option key={s.id} value={s.id}>{atlas.curriculum!.nodes[i].name}</option>)}
            </optgroup>) : groups}
        </select>
        <ChevronDown aria-hidden="true" size={16} />
      </div>
    </div>
    {atlas.curriculum ? <CurriculumSwitch id={atlas.curriculum.id} /> : <div className="star-atlas-filters">
      <button type="button" role="switch" aria-checked={findCourses} className="star-atlas-marks"
        onClick={onToggleCourses}>
        <svg viewBox="-8 -10 16 20" aria-hidden="true">
          <path fill="currentColor" d="M0 -10C1 -1 1 -1 7 0C1 1 1 1 0 10C-1 1 -1 1 -7 0C-1 -1 -1 -1 0 -10Z" />
        </svg>
        {tr("找精品课")}
        <i aria-hidden="true" />
      </button>
      <button type="button" className="star-atlas-chip" aria-pressed={unveil} onClick={onToggleMist}>
        <CloudFog aria-hidden="true" size={17} />
        {unveil ? tr("恢复迷雾") : tr("揭开全部迷雾")}
      </button>
    </div>}
  </div>;
}

export function AtlasGuide({ guest }: { guest: boolean }) {
  return <details className="atlas-guide" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.currentTarget.open = false;
      event.preventDefault();
    }
  }}>
    <summary aria-label={tr("星图说明")} title={tr("星图说明")}><CircleHelp size={17} aria-hidden="true" /></summary>
    <div tabIndex={0}>
      <p>{tr("点星星看知识点。带竖向星芒的星星有精品课或关联复习。打开“找精品课”，其他星星会变暗。拖动可以移动星图，用滚轮或双指可以缩放。")}</p>
      <p>{tr("圆环上每条长刻度代表一个知识点。做出来过的会变成金色，正在练习的是橙色，已探索的是浅蓝色。")}</p>
      {guest ? <>
        <p>{tr("访客的学习足迹只在当前标签页保留。")}</p>
        <p>{tr("已探索：播放过相关讲解；正在练习：做过相关练习；做出来过：不用提示达到过练习要求。这些都不等于已经掌握。")}</p>
      </> : <p>{tr("已探索表示听过相关讲解。正在练习表示做过课堂练习或练习卷上的相关题目。做出来过表示不用提示完成过课堂练习，或在练习卷中答对过。讲过表示你讲了这颗星并保存了课。这些都不等于已经掌握。")}</p>}
    </div>
  </details>;
}
