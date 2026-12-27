import { createRoot } from "react-dom/client";
import { normalizeAuthoringLesson, type AuthoringLesson } from "octos-lesson-language";
import { OllLessonBoard } from "../../src/learning/oll/oll-lesson-runtime";
import { useOllLessonRuntime } from "../../src/learning/oll/use-oll-lesson-runtime";
import "../../src/learning/learning-workspace.css";

const html = `<button id="double">Double</button><span id="value">…</span>
<script>
const value = document.getElementById("value");
document.getElementById("double").addEventListener("click", () => { value.textContent = "2"; });
addEventListener("message", event => {
  if (event.data.type === "oll:state") value.textContent = event.data.state === "one" ? "1" : "2";
});
parent.postMessage({type:"oll:ready",v:1},"*");
</script>`;
const source = normalizeAuthoringLesson({
  dsl: "octos.lesson", version: "0.1", profile: "authoring",
  lesson: { mode: "explain", language: "en", title: "Double", goals: ["Double one"] },
  steps: [{ key: "count", purpose: "Double", beats: [{ key: "show", say: "Try doubling.", actions: [{
    do: "write", as: "counter", kind: "sandbox_widget", role: "main_visual",
    content: { title: "Counter", html, state: "one", states: [{ name: "one", shows: "One" }, { name: "two", shows: "Two" }] },
    place: { relation: "new_region" },
  }] }] }],
  close: { summary: "Double one is two.", focus: ["counter"] },
} as AuthoringLesson, { lessonId: "counter", boardId: "board", baseRevision: 0 })
  .map(event => JSON.stringify(event)).join("\n");

export function Fixture() {
  const runtime = useOllLessonRuntime({ source, storageKey: "widget-test", startAtEnd: true });
  return <div style={{ height: "95vh" }}><OllLessonBoard embedded runtime={runtime} /></div>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
