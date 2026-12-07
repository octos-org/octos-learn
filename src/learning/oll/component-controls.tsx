import { useLayoutEffect, useRef } from "react";
import {
  ComponentControlsView,
  type ComponentControlModel,
  type ComponentParameterInputHandler,
} from "octos-lesson-language/web-runtime";
import { tr } from "@/i18n";

/**
 * A component card's controls, drawn by OLL's `ComponentControlsView`: one element per parameter, made once and
 * changed in place, so focus, a drag in progress and the open row section survive every change of the board. The
 * words are Learn's catalog entries for OLL's source texts; a row is named by the lesson's own label.
 */
export function OllComponentControls({
  models,
  onChange,
  target,
}: {
  models: readonly ComponentControlModel[];
  onChange: ComponentParameterInputHandler;
  /**
   * The open practice task's target on this card (OLL decision 0032 amendment 3): its control is brought into sight
   * once when the task opens, the bar values opened for a bar's value. The task names a parameter, never a control.
   */
  target?: { taskId: string; nodeId: string; parameter: string; fresh?: boolean };
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ComponentControlsView | null>(null);
  const handler = useRef(onChange);
  const place = useRef<(details: HTMLDetailsElement) => void>(() => undefined);
  useLayoutEffect(() => {
    handler.current = onChange;
  });
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    view.current = new ComponentControlsView(
      element,
      (nodeId, path, value, event) => handler.current(nodeId, path, value, event),
      (source, values) => tr(source, values),
    );
    // While the bar values are open, their panel stands above the lesson's other floating cards (owner, 2026-12-06:
    // the student tasks and the next card's controls covered the open list). The class is the fallback for a
    // browser without :has() (the Android 8 WebView); the stylesheet does the same with :has().
    const markOpen = () => {
      element.closest(".learning-component-controls")?.classList.toggle(
        "is-rows-open", element.querySelector(".oll-component-controls-rows[open]") !== null,
      );
    };
    // The bar values open below the panel, or above it when the screen has no room below and more above.
    const placeDetails = (details: HTMLDetailsElement) => {
      markOpen();
      if (!details.open) return;
      const list = details.querySelector<HTMLElement>(".oll-component-controls-row-list");
      if (!list) return;
      details.classList.remove("opens-up");
      const box = details.getBoundingClientRect();
      const height = list.getBoundingClientRect().height;
      const below = window.innerHeight - box.bottom;
      details.classList.toggle("opens-up", height > below && box.top > below);
    };
    place.current = placeDetails;
    const placeRows = (event: Event) => {
      if (event.target instanceof HTMLDetailsElement) placeDetails(event.target);
      else markOpen();
    };
    element.addEventListener("toggle", placeRows, true);
    // The board zooms on a wheel over its layers; over the open bar values, the wheel scrolls the list instead.
    const keepWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const list = (event.target as Element | null)?.closest?.(".oll-component-controls-row-list");
      if (list && list.scrollHeight > list.clientHeight) event.stopPropagation();
    };
    element.addEventListener("wheel", keepWheel, { passive: true });
    return () => {
      element.removeEventListener("toggle", placeRows, true);
      element.removeEventListener("wheel", keepWheel);
      element.closest(".learning-component-controls")?.classList.remove("is-rows-open");
      view.current = null;
      element.replaceChildren();
    };
  }, []);
  // Every render: values, limits, the lock and the language may all have changed. Open bar values are placed again,
  // as the panel may have moved (the board lays out after a task opens them).
  useLayoutEffect(() => {
    view.current?.render(models);
    const open = host.current?.querySelector<HTMLDetailsElement>(".oll-component-controls-rows[open]");
    if (open) place.current(open);
  });
  // Once per opening of a task: the learner may close the section again, and it stays closed. A retry opens the task
  // again (it returns to not started, `fresh`), so its control is brought into sight again (review of #292).
  const revealed = useRef<string | undefined>(undefined);
  const wasFresh = useRef<boolean | undefined>(undefined);
  useLayoutEffect(() => {
    if (!target) { revealed.current = undefined; wasFresh.current = undefined; return; }
    if (target.fresh && wasFresh.current === false) revealed.current = undefined;
    wasFresh.current = target.fresh;
    if (revealed.current === target.taskId) return;
    const control = view.current?.reveal(target.nodeId, target.parameter);
    if (!control) return;
    revealed.current = target.taskId;
    // Opened by the program, the bar values are placed as a click places them (above the panel when there is no room
    // below), before their list scrolls.
    const details = control.closest<HTMLDetailsElement>(".oll-component-controls-rows");
    if (details) place.current(details);
    // In the bar values' own list (at most about eight rows in sight), only that list scrolls, never the board.
    const list = control.closest<HTMLElement>(".oll-component-controls-row-list");
    if (list) {
      const top = control.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      const bottom = top + control.getBoundingClientRect().height;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
  });
  return <div ref={host} className="learning-component-controls-body" />;
}
