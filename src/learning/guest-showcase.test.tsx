import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@/i18n";
import { showcaseEntry } from "@/test/showcase-catalog";
import { parseCoursePackCatalog } from "./course-pack/course-pack-catalog";
import { GuestShowcase } from "./guest-showcase";
import { deviceTeacherChoice } from "./teachers/teacher-choice";

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

const data = {
  schemaVersion: 1, generatedAt: "local", packs: [
    { ...showcaseEntry("venn"), grade: "grade-4", gradeLabel: "四年级", subject: "mathematics", topicCategory: "应用题", featured: true },
    { ...showcaseEntry("horse"), grade: "grade-8", topicCategory: "几何模型" },
    { ...showcaseEntry("slope"), grade: "grade-11", topicCategory: "微积分" },
    { ...showcaseEntry("physics"), grade: "grade-8", subject: "physics" },
    { ...showcaseEntry("science"), grade: "college-calculus", subject: "earth-space" },
  ],
};

function show() {
  const catalog = parseCoursePackCatalog(data);
  expect(catalog.packs[0]).toMatchObject({ subject: "math", legacySubject: "mathematics" });
  render(<MemoryRouter><GuestShowcase packs={catalog.packs} /></MemoryRouter>);
}

function choose(group: string, name: string) {
  fireEvent.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));
}

it("combines math aliases with stage-scoped grades and clears stale grades", () => {
  show();
  choose("学科", "数学");
  expect(screen.getAllByRole("link")).toHaveLength(3);
  choose("年级", "八年级");
  expect(screen.getByRole("link").textContent).toContain("horse");
  choose("学段", "小学");
  expect(screen.queryByRole("button", { name: "八年级" })).toBeNull();
  const card = within(screen.getByRole("link"));
  for (const text of ["四年级", "应用题", "热门", "Interactive lesson", "3 分钟", "互动微件", "可离线试听", "开始互动"]) {
    expect(card.getByText(text)).toBeTruthy();
  }
  choose("学段", "高中");
  choose("年级", "高二");
  expect(screen.getByRole("link").textContent).toContain("slope");
  choose("学段", "拓展");
  expect(screen.queryByRole("group", { name: "年级" })).toBeNull();
  choose("学科", "科学");
  expect(screen.getByRole("link").textContent).toContain("大学微积分");
});

it("localizes grades, topics and featured status", () => {
  setLocale("en-US", false);
  show();
  expect(screen.getByRole("button", { name: "Grade 4" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Choose your teacher" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Dou Yuan" })).toBeTruthy();
  expect(screen.getByText("Popular").parentElement?.textContent).toContain("Word problems");
});

it("rejects invalid grade and topic metadata", () => {
  for (const invalid of [{ gradeLabel: 4 }, { topicCategory: [] }]) {
    expect(() => parseCoursePackCatalog({ ...data, packs: [{ ...data.packs[0], ...invalid }] })).toThrow();
  }
});

it("keeps the selected portrait across remounts and publishes the shared teacher event", () => {
  show();
  const changes: string[] = [];
  window.addEventListener("octos-learn-teacher-change", e => changes.push((e as CustomEvent).detail), { once: true });
  for (const [id, name] of [["alan", "阿澜"], ["doudou", "窦鸢"], ["sufei", "苏绯"]]) {
    const button = screen.getByRole("button", { name });
    expect(button.querySelector("img")?.getAttribute("src")).toBe(`/teachers/2026-10-30/${id}/portrait.webp`);
    expect(button.getAttribute("aria-pressed")).toBe(String(id === "alan"));
  }
  choose("选择陪学老师", "窦鸢");
  expect(deviceTeacherChoice()).toBe("doudou");
  expect(changes).toEqual(["doudou"]);
  cleanup();
  show();
  expect(screen.getByRole("button", { name: "窦鸢" }).getAttribute("aria-pressed")).toBe("true");
});

it("moves remote focus between teachers, filters and lessons without changing the selection", () => {
  show();
  const heading = screen.getByRole("heading", { name: "互动精品课" });
  heading.focus();
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  press("ArrowDown");
  const selected = screen.getByRole("button", { name: "阿澜" });
  expect(document.activeElement).toBe(selected);
  press("ArrowRight");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "窦鸢" }));
  expect(selected.getAttribute("aria-pressed")).toBe("true");
  for (const group of ["学段", "年级", "学科"]) {
    press("ArrowDown");
    expect(document.activeElement).toBe(within(screen.getByRole("group", { name: group })).getByRole("button", { name: "全部" }));
  }
  press("ArrowDown");
  expect(document.activeElement).toBe(screen.getAllByRole("link")[0]);
});
