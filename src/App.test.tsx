import { showcaseCatalog, showcaseEntry } from "./test/showcase-catalog";
import { resetEmbeddedCoursePackCatalogCache } from "./learning/course-pack/course-pack-catalog";
import { getMyProfile } from "./settings/settings-api";
import { tr } from "./i18n";
import { fireEvent, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "./App";
vi.mock("./settings/settings-api", () => ({
  getMyProfile: vi.fn(async () => ({
    id: "configured",
    config: {
      env_vars: {},
      llm: {
        primary: { family_id: "google", model_id: "test" },
        fallbacks: [],
      },
    },
  })),
}));

const auth = vi.hoisted(() => ({ token: "signed-in" as string | null }));
vi.mock("./auth/auth-context", () => ({ useAuth: () => auth }));

beforeEach(() => {
  auth.token = "signed-in";
  resetEmbeddedCoursePackCatalogCache();
  localStorage.setItem("octos-learn:setup-skipped:configured", "yes");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

vi.mock("./auth/login-page", () => ({
  LoginPage: () => <div>login-page</div>,
}));

vi.mock("./learning/learning-page", () => ({
  LearningPage: () => <div>learning-page</div>,
}));

vi.mock("./learning/course-launcher", () => ({
  CourseLauncher: () => <div>course-launcher</div>,
}));

vi.mock("./settings/settings-page", () => ({
  AdminSettingsPage: () => <div>settings-page</div>,
}));

vi.mock("./learning/teach/teach-lessons-page", () => ({
  TeachLessonsPage: () => <div>teach-library</div>,
}));
vi.mock("./learning/teach/teach-plan-page", () => ({
  TeachPlanPage: () => <div>teach-new-lesson</div>,
}));

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname}{location.search}
    </output>
  );
}

function renderRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe("Octos Learn routes", () => {
  it.each(["/atlas", "/records", "/records?tab=week", "/achievements"])("opens the shared academy at %s without signing in or fetching private records", async path => {
    auth.token = null;
    const fetcher = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetcher);
    renderRoute(path);
    expect(screen.getByRole("navigation", { name: tr("学院") })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe(path);
    expect(screen.queryByText("login-page")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["/board?new-board=1", "/teach", "/settings"])("keeps account tools at %s private", async path => {
    auth.token = null;
    renderRoute(path);
    expect(await screen.findByText("login-page")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/login?redirect=" + encodeURIComponent(path));
  });

  it("opens the course library directly at /teach", () => {
    renderRoute("/teach");
    expect(screen.getByText("teach-library")).toBeTruthy();
  });

  it("redirects the old course list address to the same library", async () => {
    renderRoute("/teach/lessons");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/teach"));
    expect(screen.getByText("teach-library")).toBeTruthy();
  });

  it("opens lesson planning separately at /teach/new", () => {
    renderRoute("/teach/new");
    expect(screen.getByText("teach-new-lesson")).toBeTruthy();
  });
  it("opens the shared course launcher at the product root", async () => {
    renderRoute("/");
    expect(await screen.findByText("course-launcher")).toBeTruthy();
  });

  it("opens the learning canvas through the new board route", async () => {
    renderRoute("/board");
    expect(await screen.findByText("learning-page")).toBeTruthy();
  });

  it("keeps old /learn links working through the board route", async () => {
    renderRoute("/learn?oll-fixture=geometry-v2");
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe(
        "/board?oll-fixture=geometry-v2",
      );
    });
    expect(screen.getByText("learning-page")).toBeTruthy();
  });

  it("preserves old root CoursePack deep links", async () => {
    renderRoute("/?course-pack=contract-smoke");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      "/board?course-pack=contract-smoke",
    ));
    expect(screen.getByText("learning-page")).toBeTruthy();
  });

  function mockCatalogs() {
    auth.token = null;
    const lookup = vi.fn(async (url: string) => Response.json({
      schemaVersion: 1, generatedAt: "fixture",
      packs: [showcaseEntry("math", url === "/api/learn/course-packs" ? "0.1.2" : "0.1.1")],
    }));
    vi.stubGlobal("fetch", lookup);
    return lookup;
  }

  it("opens a hosted offline guest lesson through both route guards without account setup", async () => {
    auth.token = null;
    vi.mocked(getMyProfile).mockClear();
    const pack = showcaseEntry("g3-seconds", "1.0.0");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/learn/course-packs"
      ? Response.json({ schemaVersion: 1, generatedAt: "fixture",
          packs: [{ ...pack, capabilities: { ...pack.capabilities, liveAi: "none" } }] })
      : new Response(null, { status: 404 })));
    renderRoute("/course/g3-seconds?version=1.0.0");
    expect(await screen.findByText("learning-page")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/board?course-pack=g3-seconds&course-version=1.0.0&course-mode=preview");
    expect(getMyProfile).not.toHaveBeenCalled();
  });

  it("resolves a replaced atlas release before guest access and board playback", async () => {
    auth.token = null;
    const pack = showcaseEntry("g4-chicken-rabbit", "1.0.2");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
      schemaVersion: 1, generatedAt: "fixture",
      packs: url.includes("/embedded/") ? [] : [{ ...pack, capabilities: { ...pack.capabilities, liveAi: "none" } }],
    })));
    renderRoute("/course/g4-chicken-rabbit?version=1.0.0");
    expect(await screen.findByText("learning-page")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/board?course-pack=g4-chicken-rabbit&course-version=1.0.2&course-mode=preview");
  });

  it("opens a reviewed guest version without waiting for the public catalog", async () => {
    const lookup = mockCatalogs();
    renderRoute("/course/math?version=0.1.1");
    expect(await screen.findByText("learning-page")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/board?course-pack=math&course-version=0.1.1&course-mode=preview");
    expect(lookup).toHaveBeenCalledOnce();
  });

  it.each([
    "/course/math?version=0.1.2&mode=learn&collection=linear-functions",
    "/board?course-pack=math&course-version=0.1.2&course-mode=preview",
  ])("preserves the exact public-only destination through sign-in for %s", async path => {
    mockCatalogs();
    const view = renderRoute(path);
    expect(await screen.findByText("login-page")).toBeTruthy();
    const redirect = new URL(screen.getByTestId("location").textContent!, "https://example.org").searchParams.get("redirect");
    expect(redirect).toBe(path);
    view.unmount();
    auth.token = "signed-in";
    renderRoute(redirect!);
    expect(await screen.findByText("learning-page")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toContain("/board?course-pack=math&course-version=0.1.2");
  });

  it.each([
    "/course/math?version=9.9.9",
    "/board?course-pack=math&course-version=9.9.9&course-mode=preview",
  ])("offers retry and home for an obsolete version at %s", async path => {
    const lookup = mockCatalogs();
    renderRoute(path);
    fireEvent.click(await screen.findByRole("button", { name: tr("重试") }));
    expect(await screen.findByRole("heading", { name: tr("这节课暂时无法打开") })).toBeTruthy();
    expect(lookup).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId("location").textContent).toBe(path);
    fireEvent.click(screen.getByRole("button", { name: tr("返回首页") }));
    expect(await screen.findByText("course-launcher")).toBeTruthy();
  });

  it.each(["course-5?version=9.9.9", "unknown?version=0.1.3", "course-5?version=invalid", "course-5"])(
    "keeps unavailable guest shares at /course/%s until the learner returns home", async share => {
      auth.token = null;
      vi.stubGlobal("fetch", vi.fn(async () => Response.json(showcaseCatalog())));
      renderRoute("/course/" + share);
      expect(await screen.findByRole("button", { name: tr("重试") })).toBeTruthy();
      expect(screen.getByTestId("location").textContent).toBe("/course/" + share);
      fireEvent.click(screen.getByRole("button", { name: tr("返回首页") }));
      expect(await screen.findByText("course-launcher")).toBeTruthy();
    });

  it("re-fetches a failed guest catalog and opens only the reviewed version", async () => {
    auth.token = null;
    const lookup = vi.fn().mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json(showcaseCatalog()));
    vi.stubGlobal("fetch", lookup);
    renderRoute("/course/course-5?version=0.1.3");
    fireEvent.click(await screen.findByRole("button", { name: tr("重试") }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      "/board?course-pack=course-5&course-version=0.1.3&course-mode=preview",
    ));
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it("opens a version-pinned catalog course on the existing board", async () => {
    renderRoute("/course/grade-3-math?version=1.0.0");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      "/board?course-pack=grade-3-math&course-version=1.0.0&course-mode=preview",
    ));
  });

  it("preserves an explicit interactive course instance", async () => {
    renderRoute("/course/grade-3-math?version=1.0.0&title=%E6%95%B0%E5%AD%A6&mode=learn&instance=learn-123-abc");
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      "/board?course-pack=grade-3-math&course-version=1.0.0&course-mode=learn&course-title=%E6%95%B0%E5%AD%A6&course-instance=learn-123-abc",
    ));
  });

  it.each(["preview", "learn"])("preserves the source collection for %s entry", async (mode) => {
    renderRoute(`/course/slope-and-intercept?version=1.0.0&mode=${mode}&collection=linear-functions`);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(
      `/board?course-pack=slope-and-intercept&course-version=1.0.0&course-mode=${mode}&collection=linear-functions`,
    ));
  });

  it("retains login and settings", () => {
    const login = renderRoute("/login");
    expect(screen.getByText("login-page")).toBeTruthy();
    login.unmount();

    renderRoute("/settings?tab=skills");
    expect(screen.getByText("settings-page")).toBeTruthy();
  });

  it("does not expose inherited product routes", async () => {
    renderRoute("/slides");
    await waitFor(() => {
      expect(screen.getByTestId("location").textContent).toBe("/");
    });
    expect(screen.getByText("course-launcher")).toBeTruthy();
  });
});
