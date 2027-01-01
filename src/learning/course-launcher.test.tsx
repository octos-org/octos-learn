import { setLocale, tr } from "@/i18n";
import { showcaseCatalog, showcaseEntry } from "@/test/showcase-catalog";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { webcrypto } from "node:crypto";
import { IDBFactory } from "fake-indexeddb";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourseLauncher } from "./course-launcher";
import { clearGuestProgress, noteGuestCourse } from "./academy/guest-progress";
import syllabus from "../../scripts/k12-flagship/syllabus.json";
import {
  adoptLearningSession,
  createProvisionalLearningSession,
  createCoursePackLearningInstance,
  getLearningSession,
  promoteLearningSession,
  updateLearningSession,
} from "./learning-session-store";

const storage = vi.hoisted(() => ({ list: vi.fn(async () => []) }));
const auth = vi.hoisted(() => ({
  token: null as string | null,
  logout: vi.fn(async () => undefined),
}));
const sessionApi = vi.hoisted(() => ({
  delete: vi.fn(async () => undefined),
  getFiles: vi.fn(async () => [] as Array<{ filename: string; path: string }>),
  list: vi.fn(async () => [] as Array<{ id: string; title?: string }>),
  setTitle: vi.fn(async () => ({})),
}));

vi.mock("@/auth/auth-context", () => ({
  useAuth: () => ({ token: auth.token, logout: auth.logout }),
}));

vi.mock("@/api/sessions", () => ({
  deleteSession: sessionApi.delete,
  getSessionFiles: sessionApi.getFiles,
  listSessions: sessionApi.list,
  setSessionTitle: sessionApi.setTitle,
}));

vi.mock("./course-pack/course-pack-store", () => ({
  listInstalledCoursePacks: storage.list,
}));

const release = {
  packId: "grade-3-math",
  version: "1.0.0",
  title: "三年级数学",
  description: "一门互动课",
  locale: "zh-CN",
  subject: "mathematics",
  grade: "三年级",
  durationSeconds: 180,
  minimumPlayerVersion: "0.1.0",
  capabilities: {
    offlinePlayback: true,
    offlineNarration: true,
    interactiveWhiteboard: true,
    liveAi: "optional",
  },
  archiveSha256: "a".repeat(64),
  archiveBytes: 1000,
  recommended: true,
  archiveUrl: "/api/learn/course-packs/grade-3-math/1.0.0/archive.ocpack",
  manifestUrl: "/api/learn/course-packs/grade-3-math/1.0.0/manifest.json",
  thumbnailUrl: "/api/learn/course-packs/grade-3-math/1.0.0/files/thumbnail.webp",
};

function catalog(packs: unknown[]) {
  return { schemaVersion: 1, generatedAt: "2026-09-15T00:00:00Z", packs };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

function showLauncher(path = "/?collection=other") {
  return render(<MemoryRouter initialEntries={[path]}><CourseLauncher /><LocationProbe /></MemoryRouter>);
}

import { resetEmbeddedCoursePackCatalogCache } from "./course-pack/course-pack-catalog";

describe("shared course launcher", () => {
  beforeEach(() => {
    resetEmbeddedCoursePackCatalogCache();
    auth.token = null;
    auth.logout.mockClear();
    sessionApi.delete.mockClear();
    sessionApi.getFiles.mockReset().mockResolvedValue([]);
    sessionApi.list.mockReset().mockResolvedValue([]);
    sessionApi.setTitle.mockClear();
    storage.list.mockReset().mockResolvedValue([]);
  });

  it("pages saved boards without dropping the last record", async () => {
    auth.token = "signed-in";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog([]))));
    for (let i = 0; i < 32; i++) {
      adoptLearningSession({ id: "learn-" + i, status: "paused", title: "Board " + i, createdAt: i + 1, updatedAt: i + 1 });
    }
    showLauncher("/");
    const cards = () => document.querySelectorAll(".course-launcher-session-card");
    await waitFor(() => expect(cards()).toHaveLength(8));
    for (const count of [16, 24, 32]) {
      fireEvent.click(screen.getByRole("button", { name: tr("显示更多白板") }));
      expect(cards()).toHaveLength(count);
    }
    expect(screen.queryByRole("button", { name: tr("显示更多白板") })).toBeNull();
  });

  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.runtimePlatform;
    localStorage.clear();
    sessionStorage.clear();
    clearGuestProgress();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("offers trial access and the three local exercises while no packs are published", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog([])), { status: 200 })));
    showLauncher("/");
    const ask = screen.getByRole("link", { name: tr("向 AI 老师提问") });
    expect(ask.getAttribute("href")).toBe("/board?new-board=1");
    expect(ask.getAttribute("aria-haspopup")).toBe("dialog");
    expect(screen.queryByRole("link", { name: tr("新建空白白板") })).toBeNull();
    expect(await screen.findByRole("slider")).toBeTruthy();
    expect(storage.list).not.toHaveBeenCalled();
    expect(screen.queryByText(tr("课程包还在准备中"))).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(document.querySelector(".academy-greeting-art")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("体验示例课") }));
    expect(screen.getByText(tr("返回首页"))).toBeTruthy();
    const samples = screen.getByRole("region", { name: tr("互动示例课") });
    expect(within(samples).getAllByRole("button")).toHaveLength(3);
    const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true, value(this: HTMLDialogElement) { this.open = true; },
    });
    try {
      fireEvent.click(ask);
      const trial = within(screen.getByRole("dialog", { name: tr("输入体验码免费试用") }));
      expect(trial.getByRole("link", { name: tr("登录账号") }).getAttribute("href"))
        .toBe("/login?redirect=%2Fboard%3Fnew-board%3D1");
    } finally {
      if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    }
  });

  it.each(["empty", "matching", "featured newer", "all newer"])("keeps all nine reviewed versions with a %s public library", async variant => {
    const embedded = showcaseCatalog();
    const packs = variant === "empty" ? [] : embedded.packs.map(pack =>
      variant === "all newer" || (variant === "featured newer" && pack.featured)
        ? showcaseEntry(pack.packId, "0.1.4") : pack);
    let publish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { publish = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/learn/course-packs" ? pending : Response.json(embedded)));
    showLauncher("/");
    const check = () => {
      expect(document.querySelectorAll(".showcase-grid a")).toHaveLength(9);
      expect(screen.getByRole("link", { name: /开始互动学习.*course-5/u }).getAttribute("href")).toBe("/course/course-5?version=0.1.3");
    };
    await waitFor(check);
    await act(async () => publish(Response.json(catalog(packs))));
    check();
  });

  it("shows grade filters without a duplicate collection when only the server hosts the lessons", async () => {
    const packs = Array.from({ length: 12 }, (_, index) => {
      const entry = showcaseEntry(`g${index + 1}-math`, "1.0.0");
      return { ...entry, grade: `grade-${index + 1}`, capabilities: { ...entry.capabilities, liveAi: "none" } };
    });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/learn/course-packs"
      ? Response.json(catalog([...packs, { ...showcaseEntry("slope-and-intercept"), grade: "grade-8" },
          { ...showcaseEntry("withdrawn"), grade: "grade-3", recommended: false }]))
      : new Response(null, { status: 404 })));
    showLauncher("/");
    const grades = await screen.findByRole("group", { name: tr("年级") });
    expect(within(grades).getAllByRole("button")).toHaveLength(13);
    expect(document.querySelectorAll(".showcase-grid a")).toHaveLength(12);
    expect(screen.queryByText(tr("其他课程"))).toBeNull();
    expect(document.querySelector(".course-launcher-library")).toBeNull();
    fireEvent.click(within(grades).getByRole("button", { name: tr("三年级") }));
    expect(document.querySelectorAll(".showcase-grid a")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /g3-math/u }).getAttribute("href")).toBe("/course/g3-math?version=1.0.0");
  });

  it.each(["web", "android"])("shares the reviewed hall and filters on %s without exposing account data to guests", async platform => {
    document.documentElement.dataset.runtimePlatform = platform;
    const packs = syllabus.map(lesson => {
      const entry = showcaseEntry(lesson.packId, lesson.version);
      return { ...entry, ...lesson, capabilities: { ...entry.capabilities, liveAi: "none" } };
    });
    const featured = packs.find(pack => pack.featured)!;
    const tree = packs.find(pack => pack.packId === "g3-tree-planting")!;
    localStorage.setItem("selected_profile", "former-student");
    const instance = createCoursePackLearningInstance(tree, "private lesson");
    adoptLearningSession({ id: "learn-private", title: "private board", createdAt: 10, updatedAt: 10, status: "paused" });
    const lookup = vi.fn(async (url: string) => {
      if (url === "/api/learn/course-packs") return Response.json(catalog(packs));
      if (url === "/api/trial/status") return Response.json({ active: false, enabled: true });
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", lookup);
    const view = showLauncher("/");
    const region = await screen.findByRole("region", { name: "互动精品课" });
    const hall = within(region);
    const cards = () => document.querySelectorAll(".showcase-grid .course-launcher-card");
    expect(cards()).toHaveLength(packs.length);
    expect(region.querySelectorAll(".course-details-button")).toHaveLength(packs.length);
    expect(document.querySelector(".academy-primary")?.getAttribute("href"))
      .toBe(`/course/${featured.packId}?version=${featured.version}`);
    expect(document.querySelector(".sample-stage, .guest-home")).toBeNull();
    expect(document.querySelector(".academy-greeting-art img")?.getAttribute("src")).toContain("hall-wide");
    expect(screen.queryByText(/private board|private lesson/u)).toBeNull();
    expect(region.querySelector(".course-launcher-more, .course-launcher-progress")).toBeNull();
    expect(screen.getByText(tr("访客的学习足迹只在当前标签页保留。"))).toBeTruthy();
    expect(sessionApi.list).not.toHaveBeenCalled();
    expect(storage.list).not.toHaveBeenCalled();
    expect(lookup.mock.calls.every(([url]) => [
      "/course-packs/embedded/catalog.json", "/api/learn/course-packs", "/api/trial/status",
    ].includes(url))).toBe(true);

    fireEvent.click(document.querySelector(".academy-browse")!);
    expect(document.activeElement).toBe(hall.getByRole("heading", { name: "互动精品课" }));
    const choose = (group: string, name: string) =>
      fireEvent.click(within(hall.getByRole("group", { name: group })).getByRole("button", { name }));
    choose("选择陪学老师", "苏绯");
    expect(document.querySelector(".academy-greeting-art img")?.getAttribute("src")).toContain("/sufei/");
    choose("学段", "小学");
    choose("年级", "三年级");
    choose("专题分类", "应用题");
    const trigger = hall.getByRole("button", { name: tr("课程详情 · {{title}}", { title: tree.title }) });
    trigger.focus();
    fireEvent.click(trigger);
    const details = within(screen.getByRole("dialog", { name: tree.title }));
    expect(await details.findByText("课标依据与本课范围")).toBeTruthy();
    expect(details.getByRole("link").getAttribute("href")).toBe(`/course/${tree.packId}?version=${tree.version}`);
    fireEvent.click(details.getByRole("button", { name: "关闭课程详情" }));
    expect(document.activeElement).toBe(trigger);
    expect(hall.getByRole("button", { name: "三年级" }).getAttribute("aria-pressed")).toBe("true");

    act(() => noteGuestCourse({ ...tree, completed: false }));
    expect(document.querySelector(".academy-primary")?.textContent).toContain(tr("重新打开上节课"));
    expect(document.querySelector(".academy-primary")?.getAttribute("href")).toBe(`/course/${tree.packId}?version=${tree.version}`);
    expect(getLearningSession(instance.id)?.title).toBe("private lesson");

    auth.token = "signed-in";
    view.rerender(<MemoryRouter><CourseLauncher /><LocationProbe /></MemoryRouter>);
    await waitFor(() => expect(cards()).toHaveLength(packs.length));
    expect(document.querySelectorAll(".showcase-grid .course-details-button")).toHaveLength(packs.length);
    expect(document.querySelector(".academy-primary")?.textContent).toContain("private lesson");
    expect(screen.queryByText(tr("访客的学习足迹只在当前标签页保留。"))).toBeNull();
    auth.token = null;
    view.rerender(<MemoryRouter><CourseLauncher /><LocationProbe /></MemoryRouter>);
    await waitFor(() => expect(cards()).toHaveLength(packs.length));
    expect(screen.queryByText(/private board|private lesson/u)).toBeNull();
    expect(document.querySelector(".course-launcher-more, .course-launcher-progress")).toBeNull();
  });

  it.each(["offlinePlayback", "offlineNarration"])(
    "shows only the eligible hosted guest lesson in a mixed catalog including a pack without %s",
    async offlineCapability => {
      const lesson = (id: string) => {
        const entry = showcaseEntry(id, "1.0.0");
        return { ...entry, grade: "grade-3", capabilities: { ...entry.capabilities, liveAi: "none" } };
      };
      const eligible = lesson("eligible");
      const packs = [
        { ...lesson("optional-ai"), capabilities: { ...eligible.capabilities, liveAi: "optional" } },
        { ...lesson("required-ai"), capabilities: { ...eligible.capabilities, liveAi: "required" } },
        { ...lesson("online-only"), capabilities: { ...eligible.capabilities, [offlineCapability]: false } },
        { ...lesson("unrecommended"), recommended: false },
        { ...lesson("unsupported-player"), minimumPlayerVersion: "99.0.0" },
        eligible,
      ];
      vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/learn/course-packs"
        ? Response.json(catalog(packs)) : new Response(null, { status: 404 })));

      showLauncher("/");
      const courses = await screen.findByRole("region", { name: tr("互动精品课") });
      expect(within(courses).getByRole("link", { name: /eligible/u })).toBeTruthy();
      const links = document.querySelectorAll(".showcase-grid a");
      expect(Array.from(links, link => link.getAttribute("href"))).toEqual(["/course/eligible?version=1.0.0"]);
    },
  );

  it("filters trusted guest lessons and links directly to the featured version", async () => {
    const embedded = catalog([release, { ...release, featured: true, subject: "physics", gradeStage: "high",
      packId: "motion", title: "Motion", archiveUrl: release.archiveUrl.replace("grade-3-math", "motion"),
      manifestUrl: release.manifestUrl.replace("grade-3-math", "motion"),
      thumbnailUrl: release.thumbnailUrl.replace("grade-3-math", "motion") }]);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(embedded)));
    showLauncher("/");
    const link = await screen.findByRole("link", { name: /开始互动学习.*Motion/u });
    expect(link.getAttribute("href")).toBe("/course/motion?version=1.0.0");
    fireEvent.click(screen.getByRole("button", { name: tr("小学") }));
    expect(screen.queryByRole("heading", { name: "Motion" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("物理") }));
    expect(screen.getByText(tr("这个分类的课程正在准备中，敬请期待。"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("高中") }));
    expect(screen.getByRole("heading", { name: "Motion" })).toBeTruthy();
  });

  it("filters signed-in lessons by stage, grade and topic without losing progress or legacy collections", async () => {
    auth.token = "signed-in";
    const primary = Array.from({ length: 6 }, (_, index) => ({
      ...showcaseEntry("arithmetic-" + (index + 1)), grade: "grade-" + (index + 1), topicCategory: "数与运算",
    }));
    const tree = { ...showcaseEntry("g3-tree-planting"), grade: "grade-3", topicCategory: "应用题" };
    const packs = [...primary, tree,
      { ...showcaseEntry("g8-linear-functions"), grade: "grade-8", topicCategory: "函数图像" },
      { ...showcaseEntry("g12-galton-board"), grade: "grade-12", topicCategory: "概率统计" },
      { ...showcaseEntry("slope-and-intercept"), grade: "secondary-age-12-14" },
    ];
    const instance = createCoursePackLearningInstance({
      packId: tree.packId, version: tree.version, archiveSha256: tree.archiveSha256,
    }, tree.title);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog(packs))));
    showLauncher("/");
    const hall = within(await screen.findByRole("region", { name: "互动精品课" }));
    const choose = (group: string, name: string) =>
      fireEvent.click(within(hall.getByRole("group", { name: group })).getByRole("button", { name }));
    const titles = () => hall.getAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
    expect(screen.getAllByRole("group", { name: "选择陪学老师" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: /读懂一次函数/u })).toBeTruthy();
    expect(screen.queryByText("其他课程")).toBeNull();
    expect(titles()).toHaveLength(9);
    choose("学段", "小学");
    expect(within(hall.getByRole("group", { name: "年级" })).getAllByRole("button").map(b => b.textContent))
      .toEqual(["全部", "一年级", "二年级", "三年级", "四年级", "五年级", "六年级"]);
    choose("年级", "三年级");
    expect(titles()).toEqual(["arithmetic-3", tree.title]);
    choose("专题分类", "应用题");
    expect(titles()).toEqual([tree.title]);
    expect(hall.getByText("进行中")).toBeTruthy();
    const resume = hall.getByRole("link", { name: "继续学习" }).getAttribute("href");
    expect(resume).toContain("instance=" + instance.id);
    expect(resume).not.toContain("collection=");
    fireEvent.click(hall.getByRole("button", { name: /课程详情/u }));
    const details = within(screen.getByRole("dialog", { name: tree.title }));
    expect(await details.findByText("课标依据与本课范围")).toBeTruthy();
    expect(details.getByRole("link", { name: "继续学习" }).getAttribute("href")).toBe(resume);
    fireEvent.click(details.getByRole("button", { name: "关闭课程详情" }));
    expect(titles()).toEqual([tree.title]);
    expect(hall.getByRole("link", { name: "预览" }).getAttribute("href")).toContain("mode=preview");
    fireEvent.click(hall.getByLabelText(/更多操作/u));
    expect(hall.getByRole("button", { name: "重新开始" })).toBeTruthy();
    expect(hall.getByRole("button", { name: /删除.*学习记录/u })).toBeTruthy();
    choose("学段", "初中");
    expect(titles()).toEqual(["g8-linear-functions"]);
    expect(hall.queryByRole("button", { name: "三年级" })).toBeNull();
    choose("年级", "八年级");
    choose("学段", "高中");
    expect(titles()).toEqual(["g12-galton-board"]);
    choose("年级", "高三");
    choose("学段", "全部");
    expect(titles()).toHaveLength(9);
  });

  it("keeps graded courses out of the remaining collection when opened", async () => {
    auth.token = "signed-in";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog([release, showcaseEntry("extension")]))));
    showLauncher("/");
    fireEvent.click(await screen.findByRole("link", { name: /其他课程/u }));
    expect(screen.getByRole("heading", { name: "extension" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: release.title })).toBeNull();
  });

  it("shows collections first and opens their ordered courses with back navigation", async () => {
    auth.token = "signed-in";
    const packs = [
      { ...release, packId: "surface-saddle-point-analysis", title: "鞍点" },
      { ...release, packId: "surface-paraboloid-level-sets", title: "等高线" },
      { ...release, packId: "surface-partial-derivative-slice", title: "偏导数" },
    ].map(pack => ({ ...pack, archiveUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/archive.ocpack`, manifestUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/manifest.json`, thumbnailUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/files/thumbnail.webp` }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog(packs)), { status: 200 })));
    showLauncher("/");
    fireEvent.click(await screen.findByRole("link", { name: new RegExp(tr("用截面理解多元函数").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }));
    expect((await screen.findAllByRole("heading", { level: 3 })).map(h => h.textContent))
      .toEqual(["等高线", "偏导数", "鞍点"]);
    fireEvent.click(screen.getByRole("link", { name: new RegExp(tr("全部课程集").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }));
    expect(screen.queryByRole("heading", { name: "等高线" })).toBeNull();
    expect(screen.getByRole("link", { name: new RegExp(tr("用截面理解多元函数").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy();
  });

  it.each([
    ["grade-4", undefined, "Grade 4"],
    ["primary-age-8-9", "三年级", "Grade 3"],
  ])("localizes the signed-in card grade for %s", async (grade, gradeLabel, label) => {
    auth.token = "signed-in";
    setLocale("en-US", false);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog([{ ...release, grade, gradeLabel }]))));
    showLauncher();
    expect(await screen.findByText(label + " · " + tr("数学"))).toBeTruthy();
    expect(document.querySelector(".course-launcher-grade")?.textContent).not.toContain(grade);
  });

  it.each([
    ["college-calculus", "大学微积分 · 数学"],
    ["highschool-mathematics", "高中 · 数学"],
    ["secondary-age-12-14", "初中（12–14岁） · 数学"],
    ["unspecified", "数学"],
    ["三年级", "三年级 · 数学"],
  ])("renders readable course tags for %s", async (grade, label) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify(catalog([{ ...release, grade }])), { status: 200 },
    )));
    showLauncher();
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryByText(/unspecified|mathematics/u)).toBeNull();
  });

  it.each([
    ["physics", "初中（12–14岁） · 物理"],
    ["earth-space", "初中（12–14岁） · 地球与宇宙"],
    ["music", "初中（12–14岁） · music"],
  ])("names the %s subject", async (subject, label) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify(catalog([{ ...release, grade: "secondary-age-12-14", subject }])), { status: 200 },
    )));
    showLauncher();
    expect(await screen.findByText(label)).toBeTruthy();
  });

  it("offers separate preview and interactive entry for a version-pinned pack", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog([release])), { status: 200 })));
    showLauncher();
    const preview = await screen.findByRole("link", { name: new RegExp(tr("预览").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") });
    expect(preview.getAttribute("href")).toBe(
      "/course/grade-3-math?version=1.0.0&title=%E4%B8%89%E5%B9%B4%E7%BA%A7%E6%95%B0%E5%AD%A6&mode=preview&collection=other",
    );
    expect(screen.getByRole("button", { name: new RegExp(tr("开始互动").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy();
    expect(screen.getByText("三年级数学")).toBeTruthy();
  });

  it("offers Android embedded courses offline as guest previews without claiming a download", async () => {
    document.documentElement.dataset.runtimePlatform = "android";
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(JSON.stringify(catalog([release])), { status: 200 });
      }
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);

    showLauncher();

    expect(await screen.findByText(tr("内置课程 · 可离线"))).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(tr("预览").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      "/course-packs/embedded/catalog.json",
      expect.objectContaining({ cache: "no-store" }),
    );
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("开始互动").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }));
    expect(screen.getByTestId("location").textContent).toContain("mode=preview");
    expect(localStorage.getItem("octos_learning_sessions_v2:anonymous")).toBeNull();
  });

  it("opens a web guest collection as a preview without claiming offline installation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog([release]))));
    showLauncher();
    expect(await screen.findByText(tr("尚未下载"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("开始互动")) }));
    expect(screen.getByTestId("location").textContent).toContain("mode=preview");
    expect(localStorage.getItem("octos_learning_sessions_v2:anonymous")).toBeNull();
  });

  it("does not resurrect withdrawn embedded courses in the online catalog", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const embedded = String(input).includes("/course-packs/embedded/catalog.json");
      return new Response(JSON.stringify(catalog((embedded
        ? [{ ...release, packId: "rectangle-area-from-tiles" }]
        : [{ ...release, packId: "slope-and-intercept" }]
      ).map(pack => ({ ...pack,
        archiveUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/archive.ocpack`,
        manifestUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/manifest.json`,
        thumbnailUrl: `/api/learn/course-packs/${pack.packId}/1.0.0/files/thumbnail.webp`,
      })))), { status: 200 });
    }));
    showLauncher("/");
    expect(await screen.findByRole("heading", { name: tr("读懂一次函数") })).toBeTruthy();
    expect(screen.queryByText(tr("其他课程"))).toBeNull();
  });

  it("keeps only the single latest version per course when multiple versions exist in catalogs", async () => {
    const makePack = (version: string) => ({
      ...release,
      packId: "slope-and-intercept",
      version,
      title: "一次函数 y = mx + b 的图像与性质",
      archiveUrl: `/api/learn/course-packs/slope-and-intercept/${version}/archive.ocpack`,
      manifestUrl: `/api/learn/course-packs/slope-and-intercept/${version}/manifest.json`,
      thumbnailUrl: `/api/learn/course-packs/slope-and-intercept/${version}/files/thumbnail.webp`,
    });
    const embeddedV016 = makePack("0.1.6");
    const publicV015 = makePack("0.1.5");
    const publicV014 = makePack("0.1.4");

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/course-packs/embedded/catalog.json")) {
        return new Response(JSON.stringify(catalog([embeddedV016])), { status: 200 });
      }
      if (url.includes("/api/learn/course-packs")) {
        return new Response(JSON.stringify(catalog([publicV015, publicV014])), { status: 200 });
      }
      throw new Error("unexpected url");
    });
    vi.stubGlobal("fetch", fetchMock);

    showLauncher("/?collection=linear-functions");

    const titles = await screen.findAllByRole("heading", {
      name: "一次函数 y = mx + b 的图像与性质",
    });
    expect(titles).toHaveLength(1);

    expect(screen.getByText("课程包 v0.1.6")).toBeTruthy();
    expect(screen.queryByText("课程包 v0.1.5")).toBeNull();
    expect(screen.queryByText("课程包 v0.1.4")).toBeNull();
  });

  it("shows empty state when no embedded or saved catalog is available and network fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("catalog missing"); }));

    showLauncher();

    expect(await screen.findByText(tr("这个课程集暂不可用，请选择其他课程集。"))).toBeTruthy();
    expect(screen.queryByText("三年级数学")).toBeNull();
  });

  it("shows a saved catalog but does not claim offline playback is ready", async () => {
    localStorage.setItem("octos:course-pack-catalog:v1", JSON.stringify(catalog([release])));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    showLauncher();
    expect(await screen.findByText(tr("联网后可打开"))).toBeTruthy();
    expect(screen.queryByRole("link", { name: new RegExp(tr("预览").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeNull();
    expect(screen.getByRole("link", { name: new RegExp(tr("全部课程集").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy();
  });

  it("opens an installed pinned version when the catalog is offline", async () => {
    auth.token = "signed-in";
    localStorage.setItem("octos:course-pack-catalog:v1", JSON.stringify(catalog([release])));
    storage.list.mockResolvedValue([{
      identity: "grade-3-math@1.0.0",
      packId: "grade-3-math",
      version: "1.0.0",
      thumbnail: null,
      archiveSha256: release.archiveSha256,
      catalogEntry: release,
    }]);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    showLauncher();

    expect(await screen.findByText(tr("已下载 · 可离线"))).toBeTruthy();
    expect(screen.getByText("3 分钟")).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(tr("预览").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }).getAttribute("href"))
      .toContain("mode=preview");
  });

  it("keeps an installed course discoverable without the localStorage catalog", async () => {
    auth.token = "signed-in";
    storage.list.mockResolvedValue([{
      identity: "grade-3-math@1.0.0",
      packId: "grade-3-math",
      version: "1.0.0",
      thumbnail: null,
      archiveSha256: release.archiveSha256,
      catalogEntry: release,
    }]);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    showLauncher();

    expect(await screen.findByText("三年级数学")).toBeTruthy();
    expect(screen.getByText(tr("已下载 · 可离线"))).toBeTruthy();
  });

  it("creates one instance explicitly, then offers continue and restart", async () => {
    auth.token = "token";
    localStorage.setItem("octos_session_token", "token");
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("crypto", webcrypto);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("/api/my/profile")
      ? Response.json({ id: "alice" }) : Response.json(catalog([release])));
    vi.stubGlobal("fetch", fetcher);
    showLauncher();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(tr("开始互动").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }));
    const destination = new URL(screen.getByTestId("location").textContent!, "https://example.test");
    expect(destination.pathname).toBe("/course/grade-3-math");
    expect(destination.searchParams.get("collection")).toBe("other");
    expect(destination.searchParams.get("mode")).toBe("learn");

    const raw = localStorage.getItem("octos_learning_sessions_v2:anonymous");
    expect(raw).toContain('"mode":"instance"');
    cleanup();
    showLauncher();
    const continueLink = await screen.findByRole("link", { name: new RegExp(tr("继续学习").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") });
    expect(continueLink.getAttribute("href")).toContain("&collection=other&instance=");
    fireEvent.click(screen.getByLabelText(/更多操作/u));
    expect(screen.getByRole("button", { name: new RegExp(tr("重新开始").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /删除.*学习记录/u }));
    await waitFor(() => expect(screen.getByRole("button", { name: new RegExp(tr("开始互动").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") })).toBeTruthy());
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/api/learn/history/sessions/"),
      expect.objectContaining({ method: "DELETE", body: JSON.stringify({ delete_octos_session: true }) }));
  });

  it("removes the Hall Hero resume link when the last course record is deleted", async () => {
    auth.token = "token";
    localStorage.setItem("octos_session_token", "token");
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).endsWith("/api/my/profile")
      ? Response.json({ id: "alice" }) : Response.json(catalog([release]))));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const instance = createCoursePackLearningInstance(release, release.title);
    showLauncher("/");
    const resume = () => screen.queryByRole("link", { name: /继续上次的学习/u });
    expect(resume()?.getAttribute("href")).toContain("instance=" + instance.id);
    fireEvent.click(await screen.findByLabelText(/更多操作/u));
    fireEvent.click(screen.getByRole("button", { name: /删除.*学习记录/u }));
    await waitFor(() => expect(resume()).toBeNull());
    expect(getLearningSession(instance.id)).toBeNull();
  });

  it("takes a board off the list it was deleted from, though another account signs in meanwhile", async () => {
    auth.token = "token";
    localStorage.setItem("octos_session_token", "token");
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("crypto", webcrypto);
    for (const account of ["bob", "alice"]) {
      localStorage.setItem("selected_profile", account);
      adoptLearningSession({ id: "learn-1", status: "paused", title: "同一块白板", createdAt: 1, updatedAt: 1 });
    }
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") localStorage.setItem("selected_profile", "bob");
      return String(input).endsWith("/api/my/profile") ? Response.json({ id: "alice" }) : Response.json(init?.method === "DELETE" ? {} : catalog([release]));
    }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    showLauncher("/");
    fireEvent.click(await screen.findByRole("button", { name: tr("删除 {{v0}}", { v0: "同一块白板" }) }));
    await waitFor(() => expect(localStorage.getItem("octos-learning-deleted-boards:v2")).toBe('["alice:learn-1"]'));
    expect(localStorage.getItem("octos_learning_sessions_v2:alice")).toBe("[]");
    expect(getLearningSession("learn-1")).toMatchObject({ title: "同一块白板" });
  });

  it("keeps a member's course instance when the login expires before deletion can be persisted", async () => {
    auth.token = "signed-in";
    const instance = createCoursePackLearningInstance({
      packId: release.packId, version: release.version, archiveSha256: release.archiveSha256,
    }, release.title);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(catalog([release]))));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    showLauncher();
    const link = await screen.findByRole("link", { name: new RegExp(tr("继续学习").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") });
    const destination = link.getAttribute("href");
    fireEvent.click(screen.getByLabelText(/更多操作/u));
    fireEvent.click(screen.getByRole("button", { name: /删除.*学习记录/u }));
    expect((await screen.findByRole("alert")).textContent).toContain("删除请求尚未保存");
    expect(getLearningSession(instance.id)).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(tr("继续学习").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u") }).getAttribute("href")).toBe(destination);
  });

  it("manages ordinary whiteboards and logout from the launcher", async () => {
    auth.token = "token";
    const session = createProvisionalLearningSession(100);
    promoteLearningSession(session.id, "代数白板", 110);
    updateLearningSession(session.id, { status: "paused" }, 120);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog([])), { status: 200 })));

    showLauncher("/");

    expect(await screen.findByRole("heading", { name: tr("最近白板") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "代数白板 继续学习" }));
    expect(getLearningSession(session.id)?.status).toBe("active");
    fireEvent.click(screen.getByRole("button", { name: tr("退出") }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it("discovers server-backed learning sessions on the launcher", async () => {
    auth.token = "token";
    sessionApi.list.mockResolvedValue([{
      id: "learn-900-server",
      title: "几何证明",
    }]);
    sessionApi.getFiles.mockResolvedValue([{
      filename: "turn-1.octos-lesson.json",
      path: "sessions/learn-900-server/turn-1.octos-lesson.json",
    }]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(catalog([])), { status: 200 })));

    showLauncher("/");

    expect(await screen.findByRole("button", { name: "几何证明 继续学习" })).toBeTruthy();
  });
});
