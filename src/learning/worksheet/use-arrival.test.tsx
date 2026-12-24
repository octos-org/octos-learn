import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useArrival, type WorksheetCamera } from "./use-arrival";
import { useGradingShow } from "./use-grading-show";
import { submittedFixture, worksheetFixture } from "./worksheet-fixture";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it.each([false, true])("reveals legacy grades on panning back from a lesson (compact: %s)", compact => {
  vi.useFakeTimers();
  const sheet = worksheetFixture();
  if (compact) sheet.items[1]!.compact = true;
  const snapshot = (panX: number, settled: boolean) => ({
    camera: { panX, panY: compact ? 150 : 0, scale: 1 }, viewport: new DOMRect(0, 0, 400, 120), settled,
  });
  let frame = snapshot(-1200, true);
  let notify!: Parameters<WorksheetCamera["subscribeCamera"]>[0];
  const board: WorksheetCamera = {
    getCameraSnapshot: () => frame,
    subscribeCamera: listener => { notify = listener; return () => {}; },
    subscribeCameraSettled: () => () => {},
  };
  const pan = (panX: number, settled: boolean) => act(() => {
    frame = snapshot(panX, settled);
    notify(frame.camera, frame);
  });
  const isAt = () => false;
  const hook = renderHook((reading: boolean) => {
    const { visible, settled } = useArrival(board, 0, isAt, sheet);
    const { submission } = submittedFixture([
      { item_id: "a", status: "correct", source: "choice" },
      { item_id: "b", status: reading ? "pending" : "correct", source: "recognition" },
    ]);
    const show = useGradingShow({ worksheet: sheet, submission, phase: "submitted",
      readingItems: reading ? ["b"] : [], corrections: {} }, 0, false, settled, visible);
    return [show.mark("b").state, show.score.state];
  }, { initialProps: true });

  hook.rerender(false);
  act(() => vi.advanceTimersByTime(8000));
  expect(hook.result.current).toEqual(["waiting", "waiting"]);
  pan(0, false);
  expect(hook.result.current).toEqual(["waiting", "waiting"]);
  pan(0, true);
  expect(hook.result.current).toEqual(["drawing", "drawing"]);
  act(() => vi.advanceTimersByTime(8000));
  pan(-1200, true);
  pan(0, true);
  expect(hook.result.current).toEqual(["still", "still"]);
});
