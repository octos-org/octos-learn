// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { normalizeAuthoringLesson } from "octos-lesson-language";
import { readJson } from "./lesson.mjs";
import { reviewWidgets } from "./qa-pack.mjs";

const root = mkdtempSync(join(tmpdir(), "widget-choices-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const html = `<svg width="100" height="30"><circle id="point" cx="10" cy="15" r="5"/></svg>
<button id="choice" type="button" disabled>再走一步</button>
<script>
const choice = document.getElementById("choice");
const point = document.getElementById("point");
choice.addEventListener("click", () => { point.setAttribute("cx", "80"); });
addEventListener("message", e => {
  if (e.data.type === "oll:state") {
    choice.disabled = e.data.state !== "try" || e.data.progress !== 1;
    point.setAttribute("cx", e.data.progress === 0.5 ? "40" : "10");
  }
});
parent.postMessage({type:"oll:ready",v:1},"*");
</script>`;

function review(markup, reachable = true) {
  const content = { title: "移动点", html: markup, state: "start",
    states: [{ name: "start", shows: "观察" }, { name: "try", shows: "试一试" }] };
  const beats = [{ key: "show", say: "观察这个点。", actions: [{
    do: "write", as: "chart", kind: "sandbox_widget", role: "main_visual", content, place: { relation: "new_region" },
  }] }];
  if (reachable) beats.push({ key: "choose", say: "再走一步。", actions: [{ do: "set", target: "chart.state", value: "try" }] });
  const events = normalizeAuthoringLesson({
    dsl: "octos.lesson", version: "0.1", profile: "authoring",
    lesson: { mode: "explain", language: "zh-CN", title: "移动点", goals: ["观察"] },
    steps: [{ key: "move", purpose: "观察移动", beats }], close: { summary: "移动点。", focus: ["chart"] },
  }, { lessonId: "move", boardId: "board", baseRevision: 0 });
  return reviewWidgets({ events }, root, "choices");
}

it("clicks a choice unlocked at the end of a later reachable scene in both viewports", async () => {
  await review(html);
  const { widgets } = readJson(join(root, "choices.json"));
  expect(widgets.map(w => w.initial.height)).toEqual([362, 313]);
  for (const entry of widgets) {
    expect(entry.movement).toEqual({ state: "try", button: "再走一步" });
    expect(entry.progressAnimatedStates).toEqual(["start", "try"]);
  }
});

it.each([
  ["unreachable", html, false],
  ["invisible", html.replace("<button", '<button style="opacity:0"')],
  ["inert", html.replace('"click"', '"change"')],
  ["button text only", html.replace('point.setAttribute("cx", "80")', 'choice.textContent = "完成"')],
])("rejects %s choices", async (_, markup, reachable) => {
  await expect(review(markup, reachable)).rejects.toThrow("No visible enabled choice changed the diagram");
});

it("still requires a working drag when a range is present alongside choices", async () => {
  await expect(review('<input type="range">' + html)).rejects.toThrow("Direct slider drag did not update widget");
});
