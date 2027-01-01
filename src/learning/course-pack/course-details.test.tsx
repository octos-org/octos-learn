import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { setLocale, tr } from "@/i18n";
import { showcaseEntry } from "@/test/showcase-catalog";
import syllabus from "../../../scripts/k12-flagship/syllabus.json";
import { GuestShowcase } from "../guest-showcase";
import { courseAlignments } from "./course-alignment";
import { courseObjectives, isReviewedPack } from "./course-objectives";
import { parseCoursePackCatalog } from "./course-pack-catalog";

afterEach(() => { cleanup(); setLocale("zh-CN", false); });

it("keeps reviewed objectives and printed references in sync across both languages", () => {
  const ids = Object.keys(courseObjectives).sort();
  expect(ids).toEqual(Object.keys(courseAlignments).sort());
  expect(ids).toEqual(syllabus.map(entry => entry.packId).sort());
  for (const id of ids) {
    if (!isReviewedPack(id)) throw new Error(id);
    const { topic, stages } = courseObjectives[id];
    const { question, scope, references } = courseAlignments[id];
    expect([...new Set(references.map(ref => ref.stage))]).toEqual(stages);
    for (const ref of references) {
      expect(Number.isInteger(ref.page) && ref.page > 0).toBe(true);
      expect(ref.stage > 4).toBe(stages[0] > 4);
      for (const key of [topic, ref.domain, ref.section]) {
        expect(tr(key, {}, "en-US")).not.toMatch(/\p{Script=Han}/u);
      }
      for (const content of [question, scope, ref.summary]) {
        expect(content["zh-CN"]).toMatch(/\p{Script=Han}/u);
        expect(content["en-US"]).toMatch(/[a-z]/i);
        expect(content["en-US"]).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

function showLesson(packId: string) {
  const { packs } = parseCoursePackCatalog({
    schemaVersion: 1, generatedAt: "local",
    packs: [{ ...showcaseEntry(packId), grade: "grade-5", title: "Custom title" }],
  });
  render(<MemoryRouter><GuestShowcase packs={packs} /></MemoryRouter>);
  return screen.getByRole("link", { name: /Custom title/ });
}

it("opens details separately from guest playback and preserves the original pack link and focus", async () => {
  const link = showLesson("g4-triangles");
  const trigger = screen.getByRole("button", { name: "课程详情 · Custom title" });
  expect(link.contains(trigger)).toBe(false);
  expect(link.getAttribute("href")).toBe("/course/g4-triangles?version=0.1.3");
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = within(screen.getByRole("dialog", { name: "Custom title" }));
  expect(dialog.getByText("第三学段 · 5–6 年级")).toBeTruthy();
  expect(dialog.getByText("第二学段 · 3–4 年级")).toBeTruthy();
  expect(dialog.getByRole("link", { name: "开始互动" }).getAttribute("href")).toBe(link.getAttribute("href"));
  const toggle = await dialog.findByText("课标依据与本课范围");
  expect(toggle.closest("details")?.open).toBe(false);
  fireEvent.click(toggle);
  expect(dialog.getAllByRole("listitem")).toHaveLength(4);
  expect(dialog.getByText("第 29 页")).toBeTruthy();
  expect(dialog.getByText("第 33 页")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "关闭课程详情" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("keeps an extension distinct from standard content and updates the open dialog on locale change", async () => {
  showLesson("g11-conic-eccentricity");
  fireEvent.click(screen.getByRole("button", { name: /课程详情/ }));
  const dialog = screen.getByRole("dialog");
  fireEvent.click(await within(dialog).findByText("课标依据与本课范围"));
  expect(dialog.textContent).toContain("课程编辑归类 · 方法拓展");
  expect(dialog.textContent).toContain("普通高中数学课程标准（2017 年版 2025 年修订）");
  expect(dialog.textContent).toContain("高中 · 选择性必修");
  act(() => setLocale("en-US", false));
  expect(dialog.textContent).toContain("Extension");
  expect(dialog.textContent).toContain("p. 43");
  expect(dialog.textContent).not.toMatch(/\p{Script=Han}/u);
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("does not guess a standard from a title, grade or unfamiliar pack ID", () => {
  expect(isReviewedPack("constructor")).toBe(false);
  const link = showLesson("g4-unreviewed");
  expect(link.getAttribute("href")).toBe("/course/g4-unreviewed?version=0.1.3");
  expect(screen.queryByRole("button", { name: /课程详情/ })).toBeNull();
});
