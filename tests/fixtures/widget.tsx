import { createRoot } from "react-dom/client";
import { normalizeAuthoringLesson, type AuthoringLesson } from "octos-lesson-language";
import { OllLessonBoard } from "../../src/learning/oll/oll-lesson-runtime";
import { useOllLessonRuntime } from "../../src/learning/oll/use-oll-lesson-runtime";
import { OctosTeacher } from "../../src/learning/octos-teacher";
import { OllCourseOutline } from "../../src/learning/oll/oll-course-outline";
import sliderSource from "../../src/learning/oll/fixtures/unit-circle-sine.canonical.jsonl?raw";
import "../../src/index.css";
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

const params = new URLSearchParams(location.search);
if (params.has("android")) document.documentElement.dataset.runtimePlatform = "android";
const guest = params.has("guest");

export function Fixture() {
  const runtime = useOllLessonRuntime({
    source: params.has("slider") ? sliderSource : source, storageKey: "widget-test", startAtEnd: true,
  });
  if (guest || params.has("signedIn")) {
    return <div data-guest-course={guest || undefined} className="h-full">
      <div className="learning-workspace">
        <header className="learning-workspace-topbar" data-learning-board-occlusion="">
          <div><span>Octos Learning Canvas</span><strong>Double</strong></div>
        </header>
        <OllLessonBoard runtime={runtime} />
        <OctosTeacher coursePortrait recordedVoice state="speaking" onClick={() => {}}
          speech={guest ? "观察下面的互动控件，拖动滑块，看看数值是怎样变化的。Try doubling the value. ".repeat(4)
            : ["观察下面的互动控件。", "拖动滑块。", "看看数值是怎样变化的。", "Try doubling the value."].join("  \n")} />
        {runtime && <OllCourseOutline coursePortrait runtime={runtime} />}
      </div>
    </div>;
  }
  return <div style={{ height: "95vh" }}><OllLessonBoard embedded runtime={runtime} /></div>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
