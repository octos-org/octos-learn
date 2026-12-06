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
}: {
  models: readonly ComponentControlModel[];
  onChange: ComponentParameterInputHandler;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ComponentControlsView | null>(null);
  const handler = useRef(onChange);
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
    return () => {
      view.current = null;
      element.replaceChildren();
    };
  }, []);
  // Every render: values, limits, the lock and the language may all have changed.
  useLayoutEffect(() => {
    view.current?.render(models);
  });
  return <div ref={host} className="learning-component-controls-body" />;
}
