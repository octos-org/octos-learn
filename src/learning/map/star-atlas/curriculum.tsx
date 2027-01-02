import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { Play, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { courseLink } from "../../course-pack/course-pack-catalog";
import { flagshipPacks, flagshipTitle } from "./course-marks";
import { COLORS } from "./cone-layout";
import { textbook } from "./textbook";
import { curriculumDraft, type Atlas } from "./atlas-model";

type Curriculum = "cn" | "marble";

export function CurriculumSwitch({ id }: { id: Curriculum }) {
  useLocale();
  const [params, setParams] = useSearchParams();
  const change = (id: Curriculum) => {
    const next = new URLSearchParams(params);
    next.set("curriculum", id);
    next.delete("star");
    setParams(next, { preventScrollReset: true });
  };
  return <div className="star-atlas-filters">
    <div className="atlas-scale" role="group" aria-label={tr("课程体系")}>
      <button type="button" aria-pressed={id === "cn"} onClick={() => id !== "cn" && change("cn")}>{tr("国内数学")}</button>
      <button type="button" aria-pressed={id === "marble"} onClick={() => id !== "marble" && change("marble")}>{tr("国际数学")}</button>
    </div>
  </div>;
}

export function CurriculumKey({ atlas }: { atlas: Atlas }) {
  useLocale();
  const marble = atlas.curriculum!.id === "marble";
  return <div className="star-atlas-invite catalog-key">
    <span>{marble ? tr("国际数学") : tr("国内数学")}
      {" · "}{tr("{{v0}} 个知识点", { v0: atlas.stars.length })}</span>
    <small><i />{tr("蓝线 先学")}<i />{tr("金线 再学")}</small>
    <small className="catalog-strength"><i />{tr("实线 必学")}<i />{tr("虚线 建议")}</small>
    {marble && <a href="/atlas/marble-license.txt" target="_blank" rel="noreferrer">{tr("Marble · ODbL")}</a>}
  </div>;
}

export function DomainLegend({ atlas, domain, primary, onChange }: {
  atlas: Atlas; domain: number | null; primary: boolean; onChange: (domain: number | null) => void;
}) {
  const locale = useLocale();
  const names = atlas.curriculum!.id === "cn" && locale === "en-US"
    ? ["Numbers & algebra", "Geometry", "Data & chance", "Applications"] : atlas.domains;
  return <div className="cone-domains" role="group" aria-label={tr("筛选领域")}>
    {names.map((name,i) => <button type="button" key={name} aria-pressed={domain === i}
      onClick={() => onChange(domain === i ? null : i)}>
      <i style={{ color: COLORS[i] }} />{name}
      <span>{atlas.stars.filter(s => s.domain === i && (!primary || s.ring === 0)).length}</span>
    </button>)}
    {atlas.curriculum!.id === "cn" && <small className="cone-flagship">
      <span aria-hidden="true">✦</span> {tr("含精品课")}
    </small>}
  </div>;
}

type Pick = { atlas: Atlas; onPick: (index: number) => void };
export function CatalogSearch({ atlas, onPick }: Pick) {
  useLocale();
  const [text, setText] = useState("");
  const query = text.toLowerCase().trim();
  const found = query ? atlas.curriculum!.nodes.flatMap((n,i) =>
    [n.name, atlas.stars[i].id, textbook(n).book, n.field,
      ...flagshipPacks(atlas.stars[i].id).flatMap(pack => [flagshipTitle(pack, "zh-CN"), flagshipTitle(pack, "en-US")]),
    ].some(value => value.toLowerCase().includes(query)) ? [i] : [])
    .sort((a,b) => Number(!atlas.curriculum!.nodes[a].name.toLowerCase().startsWith(query)) -
      Number(!atlas.curriculum!.nodes[b].name.toLowerCase().startsWith(query))) : [];
  const pick = (i: number) => { setText(""); onPick(i); };
  const label = tr("搜索知识点");
  return <div className="catalog-search" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setText("");
  }} onKeyDown={e => {
    // An empty search has nothing to dismiss. Let Escape close the card.
    if (e.key === "Escape" && !text) return;
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      e.currentTarget.querySelector("input")?.focus({ preventScroll:true });
      setText("");
      return;
    }
    if (e.target instanceof HTMLButtonElement && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const sibling = e.key === "ArrowDown" ? e.target.nextElementSibling : e.target.previousElementSibling;
      if (sibling instanceof HTMLButtonElement) sibling.focus();
      else if (e.key === "ArrowUp") e.currentTarget.querySelector("input")?.focus();
      return;
    }
    if (e.nativeEvent.isComposing || e.target !== e.currentTarget.querySelector("input")) return;
    if (e.key === "Enter" && found.length) { e.preventDefault(); pick(found[0]); }
    if (e.key === "ArrowDown") { e.preventDefault(); e.currentTarget.querySelector("button")?.focus(); }
  }}>
    <Search size={16} aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={label} value={text} onChange={e => setText(e.target.value)} />
    {query && <div className="catalog-results">
      {found.length ? found.map(i => {
        const n = atlas.curriculum!.nodes[i];
        return <button type="button" key={i} onClick={() => pick(i)}>{n.name}
          <small>{n.stage}{n.book && " · " + textbook(n).book}</small></button>;
      }) : <span>{tr("没有匹配的知识点")}</span>}
    </div>}
  </div>;
}

export function CurriculumCard({ atlas, selected, onPick, onAsk, total, children }: Pick & {
  selected: number;
  total: number;
  onAsk: (draft: string) => void;
  children?: ReactNode;
}) {
  const locale = useLocale(), catalog = atlas.curriculum!;
  const node = catalog.nodes[selected], domestic = catalog.id === "cn";
  const reference = textbook(node);
  const packs = domestic ? flagshipPacks(atlas.stars[selected].id) : [];
  const links = (before: boolean) => {
    const neighbors = before ? atlas.prerequisites[selected] : atlas.leadsTo[selected];
    if (!neighbors.length) return null;
    const edge = (i: number) => catalog.links.get(before ? i + "/" + selected : selected + "/" + i)!;
    return <section className={before ? "catalog-before" : "catalog-next"}>
      <h4>{before ? tr("先学什么") : tr("接下来能学什么")}</h4>
      {[...neighbors].sort((a,b) => Number(edge(a).strength === "soft") - Number(edge(b).strength === "soft")).map(i => {
        const { strength, reason } = edge(i);
        return <div key={i} className="catalog-link">
          <button type="button" onClick={() => onPick(i)}>{catalog.nodes[i].name}
            {strength === "soft" && <em>{tr("建议")}</em>}</button>
          <p>{reason}</p>
        </div>;
      })}
    </section>;
  };
  return <div className="catalog-card">
    <div className="catalog-stage">{domestic ? node.stage : tr("{{v0}} 岁", { v0: node.stage })} · {node.field}</div>
    <h3>{node.name}</h3>
    <p>{node.task}</p>
    <p className="catalog-total">{tr("共 {{v0}} 项前置基础", { v0: total })}</p>
    <div className="catalog-actions">
      {packs.map(packId => (
        <Link key={packId} className="star-atlas-course" to={courseLink({ packId, version: "1.0.0" })}>
          <span><Play size={14} fill="currentColor" aria-hidden="true" />{tr("观看精品课")}</span>
          {packs.length > 1 && <small>{flagshipTitle(packId, locale)}</small>}
        </Link>
      ))}
      <button type="button" className="star-atlas-course" onClick={() => onAsk(curriculumDraft(catalog.id, node))}>
        {tr("请老师讲这节")}
      </button>
    </div>
    {children}
    {domestic && <dl>
      <dt>{tr("人教版")}</dt><dd>{reference.book}</dd>
      <dt>{tr("教材定位")}</dt><dd>{reference.locator}</dd>
      <dt>{tr("课标依据")}</dt><dd>{node.basis} · {node.standard
        ?.replace("义25", "义务教育数学课标（2025 年修订）")
        .replace("高25", "普通高中数学课标（2025 年修订）")}</dd>
    </dl>}
    {links(true)}{links(false)}
  </div>;
}
