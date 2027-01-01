import { formatDate, getLocale, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { ArrowDown, ArrowRight, BookOpen, LockKeyhole, MessageCircle, Plus, Presentation } from "lucide-react";
import { memo, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/auth/auth-context";

import { ACHIEVEMENT_BY_ID, ACHIEVEMENTS } from "@/learning/academy/achievement-catalog";
import { courseLink, type CoursePackCatalogEntry } from "../course-pack/course-pack-catalog";
import { openHistoryApi, type EarnedAchievement, type LearningMap } from "../history/history-api";
import { learningSessionHref } from "../learning-session-href";
import { updateLearningSession, type LearningSessionRecord } from "../learning-session-store";
import { achievementName } from "../map/award-line";
import { NextSteps } from "../map/next-steps";
import { topicLabel } from "../map/taxonomy-labels";
import { newBoardHref } from "../new-board-href";
import { weeklyReportShown } from "../report/report-week";
import { TEACHER_LORE } from "../teachers/teacher-lore";
import { useSelectedTeacher } from "../teachers/teachers";
import { currentWeek, localToday, timeGreeting } from "./achievement-display";
import { useGuestProgress } from "./guest-progress";
import { Medal } from "./medal";
import { HallTeacherArt } from "./hall-teacher-art";

// Same words as the atlas: a star is lit once it was done without hints;
// every recorded topic leaves a footprint.
type Summary = { lit: number; footprints: number; days: Set<string>; topicDays: string[][]; earned: number; recent: EarnedAchievement[]; title: string | null };

const weekdays = new Map<string, string[]>();
function weekday(index: number) {
  const locale = getLocale();
  let labels = weekdays.get(locale);
  if (!labels) {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    labels = Array.from({ length: 7 }, (_, day) => formatter.format(new Date(Date.UTC(2026, 0, 5 + day))));
    weekdays.set(locale, labels);
  }
  return labels[index];
}

/** One greeting per visit; the same pick holds while the hall stays open,
 * and follows the teacher if the learner switches. */
function useHallLine(lines: readonly string[]): string {
  const [pick] = useState(() => Math.random());
  return lines[Math.floor(pick * lines.length)] ?? lines[0];
}

function summarize(topics: LearningMap["topics"], awards: EarnedAchievement[], title: string | null): Summary {
  return {
    lit: topics.filter((topic) => topic.state === "did-it").length,
    footprints: topics.length,
    days: new Set(topics.flatMap((topic) => topic.evidence.days)),
    topicDays: topics.map((topic) => topic.evidence.days),
    earned: new Set(awards.map((award) => award.achievement_id)).size,
    recent: [...awards].sort((a, b) => b.earned_at.localeCompare(a.earned_at)).slice(0, 3),
    title,
  };
}

/** The academy hall: a dated greeting, then the chosen teacher standing in
 * the night band beside their own words and the way back into the last board or lesson, a
 * ledger of the star map, this week, the report and the latest awards, and
 * what to do next. The ledger is optional; the hall works the same without it. */
export const HallHero = memo(function HallHero({ recent, lessons = [], onTrial }: {
  recent: LearningSessionRecord[];
  lessons?: CoursePackCatalogEntry[];
  onTrial?: () => void;
}) {
  useLocale();
  const { token } = useAuth();
  const guest = useGuestProgress();
  const { teacher } = useSelectedTeacher();
  const navigate = useNavigate();
  const [account, setAccount] = useState<{ token: string; summary: Summary }>();
  const summary = !token ? summarize(guest.topics, guest.achievements, null)
    : account?.token === token ? account.summary : null;
  const latest = token ? recent[0] : undefined;
  // A guest can reopen the same published version. Preview playback has no saved board to resume.
  const visit = !token && guest.visits[0];
  const lastPreview = visit && lessons.find(entry => entry.packId === visit.packId && entry.version === visit.version);
  const lesson = lastPreview || lessons.find(entry => entry.featured) || lessons[0];
  const line = useHallLine(latest ? teacher.hall.resume : teacher.hall.welcome);
  // Stable, so the suggestions are fetched once rather than on every render.
  const resume = useCallback((session: LearningSessionRecord) => {
    updateLearningSession(session.id, { status: "active" });
    navigate(learningSessionHref(session));
  }, [navigate]);
  const ask = useCallback((draft: string) => navigate(newBoardHref(draft)), [navigate]);
  useEffect(() => {
    if (!token) return;
    let active = true;
    void openHistoryApi(token)
      .then((api) => Promise.all([api.learningMap(), api.achievements()]))
      .then(([map, awards]) => {
        if (active) setAccount({ token, summary: summarize(map.topics, awards.achievements, awards.title?.name ?? null) });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [token]);
  const now = new Date();
  const today = localToday(now);
  const week = currentWeek(today);
  const weekDays = summary ? week.filter((day) => summary.days.has(day)).length : 0;
  const weekTopics = summary ? summary.topicDays.filter((days) => days.some((day) => week.includes(day))).length : 0;

  return (
    <section className="academy-hall-wrap" aria-labelledby="academy-hello">
      <div className="academy-hall-intro">
        <p className="academy-date">{formatDate(now, { month: "long", day: "numeric", weekday: "long" })}</p>
        <h1 id="academy-hello" className="academy-hello">{summary?.title ? tr("{{greeting}}，{{title}}。", { greeting: timeGreeting(now.getHours()), title: tr(summary.title) }) : tr("{{greeting}}。", { greeting: timeGreeting(now.getHours()) })}</h1>
      </div>
      <div className="academy-hall">
        <div className="academy-greeting">
          <HallTeacherArt teacherId={teacher.id} />
          <div className="academy-greeting-body">
            <figure className="academy-words">
              <blockquote className="academy-bubble">{line}</blockquote>
              <figcaption><span>{teacher.name}</span>{TEACHER_LORE[teacher.id].post}</figcaption>
            </figure>
            <div className="academy-actions">
              {latest ? (
                <Link to={learningSessionHref(latest)} className="academy-primary academy-resume-link" onClick={() => updateLearningSession(latest.id, { status: "active" })}>
                  <span>{tr("继续上次的学习")}<small>{latest.title}</small></span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              ) : lesson && (
                <Link className="academy-primary academy-resume-link"
                  to={courseLink(lesson) + (token ? `&title=${encodeURIComponent(lesson.title)}&mode=learn` : "")}>
                  <span>{lastPreview ? tr("重新打开上节课") : tr("开始互动学习")}<small>{tr(lesson.title)}</small></span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              )}
              {lessons.length > 0 && (
                <button type="button" className="academy-secondary academy-browse" aria-controls="showcase-title"
                  onClick={() => {
                    const title = document.getElementById("showcase-title");
                    title?.focus({ preventScroll: true });
                    title?.scrollIntoView?.({ block: "start" });
                  }}>
                  <BookOpen size={18} aria-hidden="true" /> {tr("选课 · {{count}} 节", { count: lessons.length })}
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
              )}
              <Link to="/board?new-board=1" className={latest || lesson ? "academy-secondary" : "academy-primary"}
                aria-haspopup={!token && onTrial ? "dialog" : undefined}
                onClick={event => {
                  if (token || !onTrial) return;
                  event.preventDefault();
                  onTrial();
                }}>
                {token ? <><Plus size={18} aria-hidden="true" /> {tr("新建空白白板")}</>
                  : <><MessageCircle size={18} aria-hidden="true" /> {tr("向 AI 老师提问")}</>}
              </Link>
              <Link to="/teach" className="academy-secondary" title={!token ? tr("登录后可录课") : undefined}>
                {token ? <Presentation size={18} aria-hidden="true" /> : <LockKeyhole size={16} aria-hidden="true" />}
                {tr("我来讲一课")}</Link>
            </div>
            <Link to="/records" className="academy-more academy-records-link">{tr("全部学习记录") + " "}<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
        <div className="academy-ledger">
          <div className="academy-ledger-row academy-atlas-card">
            <Link to="/atlas" className="academy-card-link">
              <span className="academy-eyebrow">{tr("星图")}</span>
              {summary ? (
                <span className="academy-stats">
                  <span><b>{summary.lit}</b>{tr("颗已点亮")}</span>
                  <span><b>{summary.footprints}</b>{tr("个知识点留下足迹")}</span>
                </span>
              ) : <span className="academy-muted">{tr("每学完一段讲解或练习，星图上就会留下足迹。")}</span>}
            </Link>
            <div className="academy-week-row">
              <ol className="academy-week" aria-label={tr("这一周来过 {{v0}} 天", { v0: weekDays })}>
                {week.map((day, index) => (
                  <li key={day} data-came={summary?.days.has(day) || undefined} data-today={day === today || undefined} data-future={day > today || undefined}>
                    <i aria-hidden="true" />{weekday(index)}
                  </li>
                ))}
              </ol>
              <span className="academy-muted">{!token && !weekDays
                ? tr("每学完一段讲解或练习，星图上就会留下足迹。")
                : <>{weekDays ? tr("这周来过 {{v0}} 天", { v0: weekDays }) : tr("这周还没来过")}<br />{tr("回来就好，不用天天来")}</>}</span>
            </div>
            <Link to="/atlas" className="academy-more">{tr("打开星图") + " "}<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          {!token ? (
            <Link to="/records" className="academy-ledger-row academy-ledger-link">
              <span className="academy-eyebrow">{tr("学习记录")}</span>
              <span className="academy-ledger-line">{tr("访客的学习足迹只在当前标签页保留。")}<ArrowRight size={15} aria-hidden="true" /></span>
            </Link>
          ) : weeklyReportShown() && (
            <Link to="/records?tab=week" className="academy-ledger-row academy-ledger-link">
              <span className="academy-eyebrow">{tr("学习周报")}</span>
              <span className="academy-ledger-line">
                {weekTopics ? tr("这周学过 {{v0}} 个知识点", { v0: weekTopics }) : tr("这周的学习会整理在这里")}
                <ArrowRight size={15} aria-hidden="true" />
              </span>
            </Link>
          )}
          <Link to="/achievements" className="academy-ledger-row academy-ledger-link">
            <span className="academy-eyebrow">{tr("成就")}{summary ? ` · ${summary.earned} / ${ACHIEVEMENTS.length}` : ""}</span>
            {summary?.recent.length ? (
              <ul className="academy-awards">
                {summary.recent.map((award) => {
                  const definition = ACHIEVEMENT_BY_ID.get(award.achievement_id);
                  return (
                    <li key={`${award.achievement_id}:${award.scope}`}>
                      {definition ? <Medal achievement={definition} className="academy-awards-medal" /> : <i aria-hidden="true" />}
                      <span>
                        {achievementName(award.achievement_id)}
                        {award.topic_name ? ` · ${topicLabel(award.scope, award.topic_name)}` : ""}
                      </span>
                      <time dateTime={award.earned_at}>{new Date(award.earned_at).toLocaleDateString(getLocale(), { month: "numeric", day: "numeric" })}</time>
                    </li>
                  );
                })}
              </ul>
            ) : <span className="academy-muted">{token
              ? tr("还没有成就。完成课程片段或练习后会出现在这里。")
              : tr("听完一段讲解，就能获得「第一个脚印」。")}</span>}
          </Link>
        </div>
      </div>
      {token && <div className="academy-next">
        <NextSteps onSelect={resume} onNew={ask} />
      </div>}
    </section>
  );
});
