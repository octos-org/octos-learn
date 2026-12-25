import { ArrowRight, BookOpen, CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { adoptLearningSession, type LearningSessionRecord } from "../learning-session-store";
import { isDeletedBoard } from "../deleted-boards";
import { isCurrentBook, useMistakeBook, worksheetTopicLabel, type BookIdentity } from "../worksheet/use-mistake-book";
import { worksheetHref } from "../worksheet/worksheet-entry";
import type { OpenMistake } from "../worksheet/worksheet-api";

export function MistakeBook({ onSelect }: { onSelect: (record: LearningSessionRecord, identity: BookIdentity, item: string) => void }) {
  useLocale();
  const navigate = useNavigate();
  const { data, identity, retry } = useMistakeBook();
  if (data === undefined) return <p role="status">{tr("正在打开错题本…")}</p>;
  if (!data) return <div className="mistake-book-head" role="alert">{tr("暂时打不开错题本。")}<button type="button" onClick={retry}>{tr("重试")}</button></div>;

  // A deep link may be the first time this device sees the original board.
  const show = (entry: OpenMistake) => {
    const at = Date.parse(entry.last_missed_at);
    if (!identity || !isCurrentBook(identity) || isDeletedBoard(identity.owner, entry.session_id)) return;
    const session = adoptLearningSession({ id: entry.session_id, title: tr("练习卷"), worksheet: true, status: "paused", createdAt: at, updatedAt: at }, identity.owner);
    onSelect(session, identity, entry.last_missed_item_id);
  };

  return <section className="mistake-book" aria-label={tr("错题本")}>
    <div className="mistake-book-head">
      <h2>{tr("待消错 {{v0}} 类 · 已消错 {{v1}} 类", { v0: data.open_count, v1: data.cleared_count })}</h2>
      {data.open_count > 0 && <button type="button" onClick={() => navigate(worksheetHref({ mode: "review" }))}>
        {tr("去做错题回炉卷")}<ArrowRight size={19} aria-hidden="true" />
      </button>}
    </div>
    {data.open_count === 0
      ? <p className="mistake-book-empty"><CheckCircle2 size={24} aria-hidden="true" />{tr("没有待消的错题了！继续练习，遇到难题再来这里看看。")}</p>
      : <ul>{data.open.map(entry => <li key={entry.family_id}>
          <div>
            <span>{worksheetTopicLabel(entry.topic)}</span>
            {tr("错过 {{v0}} 次", { v0: entry.missed_count })}
            <p lang="zh-CN">{entry.sample_prompt}</p>
          </div>
          {identity && !isDeletedBoard(identity.owner, entry.session_id) && <button type="button" onClick={() => show(entry)}>
            <BookOpen size={18} aria-hidden="true" />{tr("查看原卷")}
          </button>}
        </li>)}</ul>}
  </section>;
}
