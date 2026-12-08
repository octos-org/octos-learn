import { useLayoutEffect, useRef } from "react";
import {
  ComponentControlsView,
  componentControlWords,
  type ComponentControlModel,
  type ComponentParameterInputHandler,
} from "octos-lesson-language/web-runtime";
import { getLocale } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";

/**
 * A component card's controls, drawn by OLL's `ComponentControlsView`: one element per parameter, made once and
 * changed in place, so focus, a drag in progress and the open row section survive every change of the board. The
 * words are OLL's own (`componentControlWords`, "第 3 个数" / "3rd value"), in the language at each render; a row is
 * named by the lesson's own label.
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
  // A change of language renders again, and every render writes the words anew.
  useLocale();
  useLayoutEffect(() => {
    handler.current = onChange;
  });
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    view.current = new ComponentControlsView(
      element,
      (nodeId, path, value, event) => handler.current(nodeId, path, value, event),
      // The language is read at each call, never fixed when the view is made.
      (source, values) => componentControlWords(source, values, getLocale()),
    );
    // The values open inside the panel, which grows downward (owner, 2026-12-07): a list floating over the card covered
    // its chart and the panel's own switches. The board lays out again around the taller panel, as for any change of
    // its size, so nothing below is covered.
    // The board zooms on a wheel over its layers; over the open bar values, the wheel scrolls the list instead.
    const keepWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const list = (event.target as Element | null)?.closest?.(".oll-component-controls-row-list");
      if (list && list.scrollHeight > list.clientHeight) event.stopPropagation();
    };
    element.addEventListener("wheel", keepWheel, { passive: true });
    return () => {
      element.removeEventListener("wheel", keepWheel);
      view.current = null;
      element.replaceChildren();
    };
  }, []);
  // Every render: values, limits, the lock and the language may all have changed. The open card task's target control
  // is marked while the task is open (OLL decision 0032 amendment 5: a card task has no hints; the program shows which
  // control it changes); the view keeps the mark across its renders, and it clears when no task on this card is open.
  const markNode = target?.nodeId, markPath = target?.parameter;
  useLayoutEffect(() => {
    view.current?.render(models);
    view.current?.mark(markNode !== undefined && markPath !== undefined ? { nodeId: markNode, path: markPath } : undefined);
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
