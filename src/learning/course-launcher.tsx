import { tr, translateStatus } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { queueWhiteboardDeletion } from "./history/history-api";
import { useLearningHistoryRecorder } from "./history/use-learning-history";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  MoreHorizontal,
  Clock3,
  BookOpen,
  Eye,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/auth-context";
import { deleteSession, setSessionTitle } from "@/api/sessions";
import {
  courseLink,
  fetchCoursePackCatalog,
  getEmbeddedCoursePackCatalog,
  gradeLabel,
  gradeOf,
  loadSavedCoursePackCatalog,
  mergePublishedCoursePacks,
  saveCoursePackCatalog,
  selectLatestCoursePacks,
  supportsCoursePackPlayer,
  supportsGuestPreview,
  type CoursePackCatalog,
  type CoursePackCatalogEntry,
} from "./course-pack/course-pack-catalog";
import {
  listInstalledCoursePacks,
  type InstalledCoursePack,
} from "./course-pack/course-pack-store";
import {
  createCoursePackLearningInstance,
  listedAccount,
  deleteLearningSession,
  updateLearningSession,
  type LearningSessionRecord,
} from "./learning-session-store";
import { useSavedSessions } from "./history/use-saved-sessions";
import { learningSessionHref } from "./learning-session-href";
import { groupCoursePacks, inCourseCollection } from "./course-collections";
import { useSelectedProfile } from "./history/use-signed-in-token";
import { AcademyHeader } from "./academy/academy-header";
import { HallHero } from "./academy/hall-hero";
import "./course-launcher.css";
import { CourseShowcase, CourseTeacherPicker, GuestShowcase } from "./guest-showcase";
import { TrialAccess } from "@/byok/trial-access";
import { isAndroidRuntime } from "./oll/board-chrome-insets";
import { GuestLessons, GuestFooter } from "./guest-lessons";
import { CourseDetailsButton } from "./course-pack/course-details";

type CatalogState = {
  catalog: CoursePackCatalog | null;
  embeddedIdentities: Set<string>;
  guestPacks?: CoursePackCatalogEntry[];
  live: boolean;
  loading: boolean;
  error: string | null;
};

function courseTags(entry: CoursePackCatalogEntry): string {
  const grades: Record<string, string> = {
    "primary-age-8-9": tr("小学（8–9岁）"),
    "secondary-age-12-14": tr("初中（12–14岁）"),
    "highschool-mathematics": tr("高中"),
  };
  const grade = entry.grade.trim();
  const subjects: Record<string, string> = {
    math: tr("数学"), science: tr("科学"), english: tr("英语"), general: tr("综合"),
    mathematics: tr("数学"), physics: tr("物理"), chemistry: tr("化学"), biology: tr("生物"), "earth-space": tr("地球与宇宙"),
  };
  const subject = (entry.legacySubject ?? entry.subject)?.trim() ?? "";
  return [
    gradeLabel(entry) ?? (grade.toLowerCase() === "unspecified" ? "" : grades[grade] ?? grade),
    subjects[subject] ?? subject,
  ].filter(Boolean).join(" · ");
}

function isGraded(pack: CoursePackCatalogEntry) {
  return !inCourseCollection(pack) && gradeOf(pack) > 0;
}

function useLauncherCatalog(): CatalogState {
  const [state, setState] = useState<CatalogState>(() => {
    const saved = loadSavedCoursePackCatalog();
    return {
      catalog: saved,
      embeddedIdentities: new Set(),
      live: false,
      loading: true,
      error: null,
    };
  });

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function load() {
      const published = fetchCoursePackCatalog(controller.signal).catch((err: unknown) =>
        err instanceof Error ? err : new Error(String(err)));
      const embedded = await getEmbeddedCoursePackCatalog(controller.signal);
      if (cancelled) return;

      const embeddedPacks = embedded?.packs ?? [];
      const embeddedSet = new Set(embeddedPacks.map((p) => `${p.packId}@${p.version}`));

      // A slow or unconfigured public library must not hold up the reviewed lessons.
      const reviewed = selectLatestCoursePacks(embeddedPacks.filter(pack => pack.recommended));
      if (reviewed.length) {
        setState({ catalog: embedded, guestPacks: reviewed, embeddedIdentities: embeddedSet, live: true, loading: false, error: null });
      }
      const publicCatalogResult = await published;
      if (cancelled) return;
      if (reviewed.length && (publicCatalogResult instanceof Error || !publicCatalogResult.packs.length)) return;
      if (publicCatalogResult instanceof Error) {
        if (embeddedPacks.length > 0) {
          const latestEmbedded = selectLatestCoursePacks(embeddedPacks, {
            isEmbedded: (entry) => embeddedSet.has(`${entry.packId}@${entry.version}`),
          });
          setState({
            catalog: { ...embedded!, packs: latestEmbedded },
            embeddedIdentities: embeddedSet,
            live: true,
            loading: false,
            error: null,
          });
        } else {
          const saved = loadSavedCoursePackCatalog();
          const latestSaved = saved
            ? { ...saved, packs: selectLatestCoursePacks(saved.packs) }
            : null;
          setState({
            catalog: latestSaved,
            embeddedIdentities: new Set(),
            live: false,
            loading: false,
            error: publicCatalogResult.message || tr("课程目录暂不可用"),
          });
        }
      } else {
        saveCoursePackCatalog(publicCatalogResult);
        const { packs: mergedPacks, publishedIds } = mergePublishedCoursePacks(publicCatalogResult.packs, embeddedPacks);
        // If a newer release requires login, a reviewed copy of the same
        // still-published lesson can continue to serve the guest preview.
        const retained = reviewed.filter(pack => publishedIds.has(pack.packId));
        const flagshipPacks = selectLatestCoursePacks([
          ...retained.filter(isGraded),
          ...mergedPacks.filter(pack => supportsGuestPreview(pack) && isGraded(pack)),
        ]);
        setState({
          catalog: {
            schemaVersion: 1,
            generatedAt: publicCatalogResult.generatedAt,
            packs: mergedPacks,
          },
          guestPacks: flagshipPacks.length ? flagshipPacks : retained,
          embeddedIdentities: embeddedSet,
          live: true,
          loading: false,
          error: null,
        });
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  return state;
}

function CourseCard({
  entry,
  live,
  installed,
  installedThumbnail,
  authenticated,
  embedded,
  latestInstance,
  index,
  collectionId,
  onChanged,
}: {
  index: number;
  collectionId?: string;
  onChanged?: () => void;
  entry: CoursePackCatalogEntry;
  live: boolean;
  installed: boolean;
  installedThumbnail?: string;
  authenticated: boolean;
  embedded: boolean;
  latestInstance?: LearningSessionRecord;
}) {
  useLocale();
  const navigate = useNavigate();
  const supported = supportsCoursePackPlayer(entry.minimumPlayerVersion);
  const playable = supported && (live || installed);
  const source = {
    packId: entry.packId,
    version: entry.version,
    archiveSha256: entry.archiveSha256,
  };
  const destination = (mode: "preview" | "learn", instanceId?: string) =>
    `/course/${encodeURIComponent(entry.packId)}`
      + `?version=${encodeURIComponent(entry.version)}`
      + `&title=${encodeURIComponent(entry.title)}`
      + `&mode=${mode}`
      + (collectionId ? `&collection=${encodeURIComponent(collectionId)}` : "")
      + (instanceId ? `&instance=${encodeURIComponent(instanceId)}` : "");
  const startNewInstance = () => {
    if (!authenticated) {
      navigate(destination(embedded || supportsGuestPreview(entry) ? "preview" : "learn"));
      return;
    }
    const instance = createCoursePackLearningInstance(source, entry.title);
    navigate(destination("learn", instance.id));
  };
  const restartCourse = () => {
    if (!window.confirm(tr("从课程初始白板重新开始？原来的学习记录会保留。"))) return;
    startNewInstance();
  };
  const guestLesson = !authenticated && !collectionId;
  const studyAction = playable && (guestLesson ? (
    <Link to={courseLink(entry)} className="course-launcher-start course-launcher-play"
      aria-label={`${tr("开始互动")} · ${tr(entry.title)}`}>
      {tr("开始互动") + " "}<ArrowRight size={16} aria-hidden="true" />
    </Link>
  ) : entry.capabilities.interactiveWhiteboard && (
    latestInstance ? (
      <Link to={destination("learn", latestInstance.id)} className="course-launcher-start">
        {tr("继续学习") + " "}<ArrowRight size={16} aria-hidden="true" />
      </Link>
    ) : (
      <button type="button" className="course-launcher-start" onClick={startNewInstance}>
        {tr("开始互动") + " "}<ArrowRight size={16} aria-hidden="true" />
      </button>
    )
  ));
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const deleteProgress = async () => {
    if (!latestInstance
      || !window.confirm(tr("删除这门课程当前保存的学习记录？课程包本身不会被删除。"))) return;
    setDeleting(true); setDeleteError("");
    // Another account may be signed in by the time the request is saved.
    const listed = listedAccount();
    try {
      const owner = await queueWhiteboardDeletion(latestInstance.id);
      if (!owner) throw new Error(tr("请登录后删除学习记录"));
      deleteLearningSession(latestInstance.id, owner, listed);
      onChanged?.();
    } catch { setDeleteError(tr("删除请求尚未保存，原记录已保留，请重试。")); }
    finally { setDeleting(false); }
  };
  return (
    <article className="course-launcher-card">
      {deleteError && <p role="alert">{translateStatus(deleteError)}</p>}
      {deleting && <p role="status">{tr("正在保存删除请求…")}</p>}
      <div className="course-launcher-cover">
        <img loading="lazy" src={installedThumbnail ?? entry.thumbnailUrl} alt="" />
        {authenticated && latestInstance && <span className="course-launcher-progress">
          {latestInstance.status === "completed" ? tr("已完成") : tr("进行中")}
        </span>}
      </div>
      <div className="course-launcher-card-body">
        <div className="course-launcher-card-meta">
          <span className="course-launcher-grade">{courseTags(entry)}</span>
          {entry.topicCategory && <span className="showcase-topic">{tr(entry.topicCategory)}</span>}
          {entry.featured && <span className="showcase-featured">{tr("热门")}</span>}
          {collectionId && <>
            <span className="course-launcher-language">{entry.locale.startsWith("zh") ? tr("中文课程") : entry.locale.startsWith("en") ? tr("英文课程") : entry.locale}</span>
            <span className="course-launcher-version">{tr("课程包 v")}{entry.version}</span>
          </>}
        </div>
        {collectionId && <div className="course-lesson-number">{tr("第") + " "}{String(index + 1).padStart(2, "0")} {tr("课")}</div>}
        <h3>{tr(entry.title)}</h3>
        <p>{tr(entry.description)}</p>
        <div className="course-launcher-facts">
          <span><Clock3 size={14} aria-hidden="true" /> {entry.durationMinutes ?? Math.max(1, Math.ceil(entry.durationSeconds / 60))} {tr("分钟")}</span>
          {embedded && isAndroidRuntime() ? <span>{tr("内置课程 · 可离线")}</span>
            : !guestLesson && <span>{installed ? tr("已下载 · 可离线") : tr("尚未下载")}</span>}
          {!guestLesson && <CourseDetailsButton entry={entry} action={studyAction} />}
        </div>
        <div className="course-launcher-card-footer">
          {playable ? (
            <div className="course-launcher-actions">
              {guestLesson ? <CourseDetailsButton entry={entry} action={studyAction} /> : (
                <Link to={destination("preview")} className="course-launcher-preview">
                  <Eye size={14} aria-hidden="true" /> {tr("预览")}</Link>
              )}
              {entry.capabilities.interactiveWhiteboard && latestInstance && (
                    <details className="course-launcher-more" onKeyDown={event => {
                      if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
                    }} onBlur={event => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false;
                    }}>
                      <summary aria-label={tr("更多操作：{{v0}}", { v0: tr(entry.title) })}><MoreHorizontal size={20} /></summary>
                      <div className="course-launcher-more-panel" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); }}>
                    <button type="button" className="course-launcher-restart" onClick={restartCourse}>
                      <RotateCcw size={14} aria-hidden="true" /> {tr("重新开始")}</button>
                    <button
                      type="button"
                      className="course-launcher-delete"
                      onClick={deleteProgress}
                      aria-label={tr("删除“{{v0}}”的学习记录", { v0: tr(entry.title) })}
                      title={tr("删除学习记录")}
                    >
                      <Trash2 size={14} aria-hidden="true" /> {tr("删除学习记录")}</button>
                      </div>
                    </details>
              )}
              {studyAction}
            </div>
          ) : (
            <span className="course-launcher-unavailable">
              {supported ? tr("联网后可打开") : tr("需要更新应用")}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

const WhiteboardSessionCard = memo(function WhiteboardSessionCard({
  id, title, status, href,
  onChanged,
}: {
  id: string;
  title: string;
  status: LearningSessionRecord["status"];
  href: string;
  onChanged: () => void;
}) {
  useLocale();
  const navigate = useNavigate();
  const open = () => {
    updateLearningSession(id, { status: "active" });
    navigate(href);
  };
  const rename = () => {
    const next = window.prompt(tr("重命名学习白板"), title)?.trim();
    if (!next || next === title) return;
    if (!updateLearningSession(id, { title: next })) return;
    onChanged();
    void setSessionTitle(id, next).catch(() => undefined);
  };
  const [deleteError, setDeleteError] = useState("");
  const remove = () => {
    if (!window.confirm(tr("删除“{{v0}}”？此操作会删除这块白板的学习记录。", { v0: title }))) return;
    setDeleteError("");
    const listed = listedAccount();
    void queueWhiteboardDeletion(id).then(async owner => {
      if (!owner) await deleteSession(id);
      deleteLearningSession(id, owner, listed); onChanged();
    }).catch(() => { setDeleteError(tr("删除请求尚未保存，原白板已保留，请重试。")); });
  };
  return (
    <article className="course-launcher-session-card">
      {deleteError && <p role="alert">{translateStatus(deleteError)}</p>}
      <button type="button" className="course-launcher-session-open" onClick={open}>
        <span>{title}</span>
        <small>{status === "completed" ? tr("已完成") : tr("继续学习")}</small>
      </button>
      <div className="course-launcher-session-actions">
        <button type="button" onClick={rename} aria-label={tr("重命名 {{v0}}", { v0: title })}>
          <Pencil size={15} aria-hidden="true" />
        </button>
        <button type="button" onClick={remove} aria-label={tr("删除 {{v0}}", { v0: title })}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
});

const BOARD_PAGE_SIZE = 8;

export function CourseLauncher() {
  const { token } = useAuth();
  return token ? <MemberLauncher /> : <Launcher />;
}

// Only an account can enumerate boards and learning instances. The guest hall
// uses the public catalog and this tab's preview progress, even after logout.
function MemberLauncher() {
  const profile = useSelectedProfile();
  const history = useLearningHistoryRecorder("course-launcher");
  const saved = useSavedSessions();
  return <Launcher key={profile} member={{ history, saved }} />;
}

function Launcher({ member }: {
  member?: {
    history: ReturnType<typeof useLearningHistoryRecorder>;
    saved: ReturnType<typeof useSavedSessions>;
  };
}) {
  useLocale();
  const [searchParams] = useSearchParams();
  const collectionId = searchParams.get("collection");
  const guestHall = !member && !collectionId;
  const [trial, setTrial] = useState<"ask" | "board" | null>(null);
  const state = useLauncherCatalog();
  const sessions = member?.saved.sessions ?? [];
  const [visibleBoards, setVisibleBoards] = useState(BOARD_PAGE_SIZE);
  const boardGrid = useRef<HTMLDivElement>(null);
  const focusNextBoard = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = focusNextBoard.current;
    if (index === null) return;
    focusNextBoard.current = null;
    const button = boardGrid.current?.children[index]?.querySelector<HTMLButtonElement>(".course-launcher-session-open");
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
  }, [visibleBoards]);
  const whiteboards = sessions.filter((session) => !session.source);
  // The saved list is newest first. Match the archive pin as well as the
  // release, once per render instead of reading storage again for every card.
  const latestInstances = new Map<string, LearningSessionRecord>();
  for (const session of sessions) {
    const source = session.source;
    if (source?.mode !== "instance" || !source.archiveSha256) continue;
    const pin = `${source.packId}@${source.version}:${source.archiveSha256}`;
    if (!latestInstances.has(pin)) latestInstances.set(pin, session);
  }
  const [installed, setInstalled] = useState<InstalledCoursePack[]>([]);
  const [installedThumbnails, setInstalledThumbnails] = useState<Map<string, string>>(
    () => new Map(),
  );
  const signedIn = Boolean(member);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const createdUrls: string[] = [];
    void listInstalledCoursePacks().then((packs) => {
      if (!active) return;
      const thumbnails = new Map<string, string>();
      if (typeof URL.createObjectURL === "function") {
        for (const pack of packs) {
          if (pack.thumbnail) {
            const url = URL.createObjectURL(pack.thumbnail);
            createdUrls.push(url);
            thumbnails.set(pack.identity, url);
          }
        }
      }
      setInstalled(packs);
      setInstalledThumbnails(thumbnails);
    });
    return () => {
      active = false;
      for (const url of createdUrls) URL.revokeObjectURL(url);
    };
  }, [signedIn]);
  const installedByIdentity = new Map(installed.map((pack) => [pack.identity, pack]));
  const catalogPacks = state.catalog?.packs.filter((pack) => pack.recommended) ?? [];
  const candidatePacks = [...catalogPacks];
  if (!state.live) {
    for (const pack of installed) {
      candidatePacks.push(pack.catalogEntry);
    }
  }
  const visiblePacks = selectLatestCoursePacks(candidatePacks, {
    isEmbedded: (entry) => state.embeddedIdentities.has(`${entry.packId}@${entry.version}`),
  });
  const gradedPacks = (guestHall ? state.guestPacks ?? [] : visiblePacks).filter(isGraded);
  // Legacy embedded samplers predate grade metadata and use subject filters.
  const sampler = guestHall && !gradedPacks.length ? state.guestPacks ?? [] : [];
  const libraryPacks = sampler.length ? [] : visiblePacks.filter(pack => !isGraded(pack)
    && (!guestHall || !gradedPacks.length || supportsGuestPreview(pack)
      || state.embeddedIdentities.has(`${pack.packId}@${pack.version}`)));
  const collections = groupCoursePacks(libraryPacks);
  const showGrades = !collectionId && gradedPacks.length > 0;
  const showLibrary = collectionId || collections.length > 0;
  const lessons = sampler.length ? sampler : gradedPacks.filter(entry =>
    supportsCoursePackPlayer(entry.minimumPlayerVersion)
    && (state.live || installedByIdentity.get(`${entry.packId}@${entry.version}`)?.archiveSha256 === entry.archiveSha256)
    && (!member || entry.capabilities.interactiveWhiteboard));
  // Old bookmarks used "other" even for catalogs containing only graded lessons.
  const selected = collections.find(group => group.id === collectionId)
    ?? (collectionId === "other" ? groupCoursePacks(gradedPacks)[0] : undefined);
  useEffect(() => {
    document.querySelector(".course-launcher")?.scrollTo?.(0, 0);
  }, [collectionId]);
  const courseGrid = (packs: CoursePackCatalogEntry[]) => (
    <div className={collectionId ? "course-launcher-grid" : "course-launcher-grid showcase-grid"}>
      {packs.map((entry, index) => {
        const identity = `${entry.packId}@${entry.version}`;
        return (
          <CourseCard
            key={identity}
            entry={entry}
            latestInstance={latestInstances.get(`${identity}:${entry.archiveSha256}`)}
            onChanged={member?.saved.refresh}
            index={index}
            collectionId={selected?.id}
            live={state.live}
            installed={installedByIdentity.get(identity)?.archiveSha256 === entry.archiveSha256}
            installedThumbnail={installedThumbnails.get(identity)}
            authenticated={signedIn}
            embedded={state.embeddedIdentities.has(identity)}
          />
        );
      })}
    </div>
  );
  return (
    <main className="course-launcher">
      {member && member.history.status.cleanupPending > 0 && <p role="status">{tr("白板删除请求已保存，清理结果仍待确认。")}<button onClick={() => { void member.history.coordinator?.retry(); }}>{tr("重试清理")}</button></p>}
      <div className="course-launcher-inner academy-wide">
        <AcademyHeader guestAction={!member && <TrialAccess
          open={trial !== null}
          loginRedirect={trial === "board" ? "/board?new-board=1" : undefined}
          onOpenChange={open => setTrial(open ? "ask" : null)} />} />

        {!collectionId && <HallHero recent={sessions} lessons={lessons} onTrial={() => setTrial("board")} />}

        {member && !collectionId && whiteboards.length > 0 && (
          <section className="course-launcher-sessions" aria-labelledby="course-launcher-sessions-title">
            <div className="course-launcher-section-title">
              <div>
                <p>{tr("RECENT WHITEBOARDS")}</p>
                <h2 id="course-launcher-sessions-title">{tr("最近白板")}</h2>
              </div>
              <Link to="/records" className="course-launcher-history-link">{tr("全部学习记录") + " "}<ArrowRight size={16} /></Link>
            </div>
            <div className="course-launcher-session-grid" ref={boardGrid}>
              {whiteboards.slice(0, visibleBoards).map((session) => (
                <WhiteboardSessionCard
                  key={session.id}
                  id={session.id}
                  href={learningSessionHref(session)}
                  title={session.title}
                  status={session.status}
                  onChanged={member.saved.refresh}
                />
              ))}
            </div>
            {visibleBoards < whiteboards.length && (
              <button type="button" className="course-launcher-history-link" onClick={event => {
                const next = visibleBoards + BOARD_PAGE_SIZE;
                if (event.detail === 0 || next >= whiteboards.length) focusNextBoard.current = visibleBoards;
                setVisibleBoards(next);
              }}>
                {tr("显示更多白板")}
              </button>
            )}
          </section>
        )}

        {state.error && (
          <p className="course-launcher-notice" role="status">
            {!member ? tr("课程目录暂不可用") : state.catalog
              ? tr("课程目录暂不可用，正在显示本机保存的目录；已下载课程仍可离线打开。")
              : tr("课程目录暂不可用；你仍可新建空白白板。")}
          </p>
        )}
        {showGrades && <CourseShowcase packs={gradedPacks} filterBy={gradedPacks.some(pack => pack.topicCategory) ? "topic" : "subject"}>
          {courseGrid}
        </CourseShowcase>}
        {sampler.length > 0 && <GuestShowcase packs={sampler} />}
        {!showGrades && !showLibrary && !sampler.length && (
          state.loading ? <p className="course-launcher-state" role="status">{tr("正在读取课程目录…")}</p>
            : <GuestLessons />
        )}

        {showLibrary && <section className="course-launcher-library" aria-labelledby="course-launcher-library-title">
          {collectionId && <Link to="/" className="course-collection-back"><ArrowLeft size={17} /> {tr("全部课程集")}</Link>}
          {!showGrades && visiblePacks.length > 0 && <CourseTeacherPicker />}
          <div className="course-launcher-section-title">
            <div>
              <p>{selected ? selected.level : tr("CURATED COLLECTIONS")}</p>
              <h2 id="course-launcher-library-title">{selected?.title ?? tr("课程集")}</h2>
            </div>
            <BookOpen size={23} aria-hidden="true" />
          </div>

          {selected && <p className="course-collection-intro">{selected.description}<span>{selected.packs.length} {tr("节课 · 约") + " "}{Math.ceil(selected.packs.reduce((sum, p) => sum + p.durationSeconds, 0) / 60)} {tr("分钟 · 按顺序循序学习")}</span></p>}
          {collectionId && !selected && !state.loading && <p role="status">{tr("这个课程集暂不可用，请选择其他课程集。")}</p>}
          {state.loading && !state.catalog && (
            <p className="course-launcher-state" role="status">{tr("正在读取课程目录…")}</p>
          )}
          {!selected && collections.length > 0 && <div className="course-collection-grid">
            {collections.map(group => <Link key={group.id} to={`?collection=${group.id}`} className="course-collection-card">
              <img src={`/images/course-collections/${group.cover}.svg`} alt="" />
              <div className="course-collection-body">
                <span className="course-collection-level">{group.level}</span>
                <h3>{group.title}</h3><p>{group.description}</p>
                <div className="course-collection-footer"><span>{group.packs.length} {tr("节课 · 约") + " "}{Math.ceil(group.packs.reduce((sum, p) => sum + p.durationSeconds, 0) / 60)} {tr("分钟")}</span><strong>{tr("查看课程") + " "}<ArrowRight size={17} /></strong></div>
              </div>
            </Link>)}
          </div>}
          {selected && courseGrid(selected.packs)}
        </section>}
        {!member && <GuestFooter samples={!showGrades && !showLibrary && !sampler.length && !state.loading} />}
      </div>
    </main>
  );
}
