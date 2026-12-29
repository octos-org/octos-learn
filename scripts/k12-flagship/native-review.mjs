// Browser entry for offline QA. Use the same card renderers and styles as Learn.
import { mountInfiniteBoard } from "octos-lesson-language/web-runtime";
import "octos-lesson-language/web-runtime/styles.css";

const { view, elements } = mountInfiniteBoard(document.querySelector("main"));
view.setSandboxWidgetsEnabled(false); // Widgets run separately in their own opaque frames.

function painted(element, clip) {
  if (element.closest("defs,clipPath,mask") || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const style = getComputedStyle(element);
  if (style.fill === "none" && style.stroke === "none") return false;
  const rect = element.getBoundingClientRect();
  return (rect.width > 0 || rect.height > 0)
    && rect.right > Math.max(0, clip.left) && rect.bottom > Math.max(0, clip.top)
    && rect.left < Math.min(innerWidth, clip.right) && rect.top < Math.min(innerHeight, clip.bottom);
}

export async function inspectCard({ board, id }) {
  view.render(board);
  await document.fonts.ready;
  view.focusTargets([id]);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const card = elements.nodes.querySelector(`.board-node[data-id="${CSS.escape(id)}"]`);
  if (!card || card.querySelector(".scene3d-fallback-error")) throw new Error("Missing native card " + id);
  const artifact = card.outerHTML.match(/NaN|Infinity|undefined/u);
  if (artifact) throw new Error(`Native card ${id} contains ${artifact[0]}`);
  const clip = card.getBoundingClientRect();
  const shapes = card.querySelectorAll("svg :is(path, circle, ellipse, line, rect, polygon, polyline, use, text)");
  const visible = [...shapes].filter(shape => painted(shape, clip)).length;
  if (!visible) throw new Error("Empty or invisible native card " + id);
  return { width: innerWidth, height: innerHeight, visible };
}
