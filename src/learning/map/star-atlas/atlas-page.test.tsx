import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import { showcaseEntry } from "@/test/showcase-catalog";
import { AtlasPage } from "../../academy/atlas-page";
import { clearGuestProgress, guestPlaybackBinding } from "../../academy/guest-progress";
import { setLocale } from "@/i18n";
import { newBoardHref } from "../../new-board-href";
import cn from "./cn-math.json";
import marble from "./marble-math.json";
import { openHistoryApi } from "../../history/history-api";

const auth = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("@/auth/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/api/client", async original => ({ ...(await original<object>()), getToken: () => auth.token }));
vi.mock("../../history/history-api", async original => ({ ...(await original<object>()), openHistoryApi: vi.fn() }));

const pack = showcaseEntry("g3-tree-planting", "1.0.0");
beforeEach(() => {
  clearGuestProgress();
  auth.token = null;
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  clearGuestProgress();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setLocale("zh-CN", false);
});

it("shows guest evidence from the current tab without requesting account data", async () => {
  guestPlaybackBinding(pack).recorder.record({ kind: "beat_completed", runKey: "guest", data: { beat_id: "heard" } });
  render(<MemoryRouter initialEntries={["/atlas?star=cn%3Amath%3Ag3%3Atree-planting"]}><AtlasPage /></MemoryRouter>);
  expect((await screen.findByRole("link", { name: "观看精品课" })).getAttribute("href")).toBe("/course/g3-tree-planting?version=1.0.0");
  expect(screen.getByRole("dialog", { name: "植树模型中的间隔与端点" })).toBeTruthy();
  const panel = screen.getByRole("dialog");
  expect(panel.textContent).toContain("听过的讲解1 段");
  expect(panel.textContent).toContain("访客的学习足迹只在当前标签页保留。");
  expect(panel.textContent).not.toContain("在新白板上问问");
  expect(openHistoryApi).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("reads account data and teaching rings separately from tab activity", async () => {
  guestPlaybackBinding(pack).recorder.record({ kind: "beat_completed", runKey: "guest", data: { beat_id: "heard" } });
  auth.token = "signed-in";
  const api = {
    analysisStatus: vi.fn().mockResolvedValue({ enabled: false }),
    learningMap: vi.fn().mockResolvedValue({ topics: [], taught: [{ topic_id: "cn:math:g1:add-five", lessons: 3 }] }),
  };
  vi.mocked(openHistoryApi).mockResolvedValue(api as unknown as Awaited<ReturnType<typeof openHistoryApi>>);
  render(<MemoryRouter initialEntries={["/atlas?star=cn%3Amath%3Ag1%3Aadd-five"]}><AtlasPage /></MemoryRouter>);
  const panel = await screen.findByRole("dialog");
  expect(openHistoryApi).toHaveBeenCalledWith(auth.token);
  expect(api.learningMap).toHaveBeenCalledOnce();
  expect(panel.textContent).not.toContain("听过的讲解");
  expect(panel.textContent).toContain("讲过的课3 节");
  expect(within(panel).getByRole("button", { name: "请老师讲这节" })).toBeTruthy();
  expect(panel.textContent).not.toContain("访客的学习足迹");
  expect(fetch).not.toHaveBeenCalled();
});

it("resolves a legacy bookmark, presents both actions and offers distinct links on shared stars", async () => {
  render(<MemoryRouter initialEntries={["/atlas?star=cn:math:g4:chicken-rabbit"]}><AtlasPage /></MemoryRouter>);
  const dialog = within(await screen.findByRole("dialog", { name: /鸡兔同笼/ }));
  expect(dialog.getByRole("link", { name: "观看精品课" }).getAttribute("href")).toBe("/course/g4-chicken-rabbit?version=1.0.0");
  expect(dialog.getByRole("button", { name: "请老师讲这节" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "CNM-ATRI" } });
  const links = within(await screen.findByRole("dialog", { name: "三角形面积" })).getAllByRole("link", { name: /观看精品课/ });
  expect(links.map(link => link.getAttribute("href"))).toEqual([
    "/course/g5-area-dissection?version=1.0.0", "/course/g5-sliding-curtain?version=1.0.0",
  ]);
  expect(links[0].textContent).not.toBe(links[1].textContent);
});

it.each([
  [cn, "CNM-ATRI", true], [cn, "CNM-PLUS", false], [marble, "mt_yJmvUCCym7", false],
] as const)("opens a new board draft for $1 without submitting it", async (chart, id, flagship) => {
  setLocale("en-US", false);
  const node = chart.nodes[chart.topics.findIndex(row => row[0] === id)];
  const router = createMemoryRouter([
    { path: "/atlas", element: <AtlasPage /> }, { path: "/board", element: <div /> },
  ], { initialEntries: ["/atlas?star=" + id] });
  render(<RouterProvider router={router} />);
  const panel = within(await screen.findByRole("dialog", { name: node.name }));
  expect(screen.queryByText(/My course map/)).toBeNull();
  expect(panel.queryAllByRole("link", { name: /Watch flagship lesson/ }).length > 0).toBe(flagship);
  fireEvent.click(panel.getByRole("button", { name: "Ask teacher to teach this" }));
  const { pathname, search } = router.state.location;
  const draft = new URLSearchParams(search).get("draft")!;
  expect(draft).toContain(node.name);
  expect(draft).toContain(node.task);
  expect(pathname + search).toBe(newBoardHref(draft));
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ["marble", String(marble.topics[0][0]), marble.nodes[0].name],
  ["cn", "cn:math:g4:chicken-rabbit", "鸡兔同笼的假设替换法"],
])("loads signed-in %s evidence with a readable name and the original record ID", async (curriculum, id, name) => {
  auth.token = "signed-in";
  const api = {
    analysisStatus: vi.fn().mockResolvedValue({ enabled: false }),
    learningMap: vi.fn().mockResolvedValue({ topics: [
      { topic_id: id, name: id, state: "explored", evidence: { played_beats: 5, task_attempts: 0 } },
    ] }),
  };
  vi.mocked(openHistoryApi).mockResolvedValue(api as unknown as Awaited<ReturnType<typeof openHistoryApi>>);
  render(<MemoryRouter initialEntries={[`/atlas?curriculum=${curriculum}&star=${id}`]}><AtlasPage /></MemoryRouter>);
  const panel = await screen.findByRole("dialog", { name });
  expect(panel.textContent).not.toContain(id);
  expect(panel.textContent).toContain("听过的讲解5 段");
  expect(within(panel).getByRole("link", { name: /学习依据/ }).getAttribute("href")).toContain("topic=" + encodeURIComponent(id));
});

it("switches stage and domain, then searches across the filter and traces all prerequisites", async () => {
  render(<MemoryRouter initialEntries={["/atlas?clean"]}><AtlasPage /></MemoryRouter>);
  const legend = within(await screen.findByRole("group", {name:"筛选领域"}));
  expect(legend.getAllByRole("button")).toHaveLength(4);
  expect(legend.getByText("含精品课")).toBeTruthy();
  const domain = legend.getByRole("button", { name:/数与代数.*334/ });
  fireEvent.click(domain);
  expect(domain.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(domain);
  expect(domain.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button",{name:"小学 · 264"}));
  expect(legend.getByRole("button",{name:/数与代数.*131/})).toBeTruthy();
  fireEvent.click(domain);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"三角形面积"}});
  fireEvent.keyDown(input,{key:"Enter"});
  const card = await screen.findByRole("dialog", {name:"三角形面积"});
  expect(card.textContent).toContain("共 23 项前置基础");
  expect(card.textContent).toContain("接下来能学什么");
  fireEvent.click(within(card).getByRole("button",{name:"平行四边形面积"}));
  expect(await screen.findByRole("dialog",{name:"平行四边形面积"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"关闭"}));
  expect(screen.getByRole("button",{name:/数与代数.*131/}).getAttribute("aria-pressed")).toBe("true");
});

it("uses the same cleaned reference in search and the card, with both edge keys visible", async () => {
  render(<MemoryRouter initialEntries={["/atlas"]}><AtlasPage /></MemoryRouter>);
  const search = await screen.findByRole("searchbox");
  fireEvent.change(search,{target:{value:"三角形内角和"}});
  expect(document.querySelector(".catalog-results")?.textContent).not.toMatch(/仅复习|待核/);
  fireEvent.keyDown(search,{key:"Enter"});
  const panel = await screen.findByRole("dialog",{name:"三角形内角和"});
  expect(panel.textContent).toContain("六下（复习与应用）");
  expect(panel.textContent).not.toMatch(/首教|仅见|预览|待核/);
  expect(document.querySelector(".catalog-key")?.textContent).toContain("蓝线 先学金线 再学实线 必学虚线 建议");
  expect(within(screen.getByRole("group",{name:"课程体系"})).getAllByRole("button")).toHaveLength(2);
});
