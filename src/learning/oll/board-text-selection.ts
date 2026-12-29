/**
 * A press that moves the board never selects the text on it. The board pans from anywhere on a card, and the browser
 * would start its own selection from the same press: from a card's edge it ran from the top of the board to the
 * pointer. Only while the board owns the press: a field, a control or a panel that keeps its own input selects as before.
 *
 * A double or triple press still selects the word or line it is on, to copy it, until that press drags the board.
 */
export function keepPanFromSelecting(viewport: HTMLElement, panning: () => boolean): () => void {
  const page = viewport.ownerDocument;
  let presses = 1;
  let from: { x: number; y: number } | undefined;
  // Every press, a finger's or a pen's too (it has no mousedown until it lifts), starts as a single one.
  const start = () => { presses = 1; from = undefined; };
  const press = (event: MouseEvent) => {
    presses = event.detail;
    from = panning() ? { x: event.clientX, y: event.clientY } : undefined;
    // Refusing the selection also keeps the browser from clearing an earlier one, as a press does.
    if (from && presses < 2) page.getSelection()?.removeAllRanges();
  };
  const select = (event: Event) => {
    if (panning() && (presses < 2 || !from)) event.preventDefault();
  };
  const move = (event: MouseEvent) => {
    if (!from || !panning() || Math.hypot(event.clientX - from.x, event.clientY - from.y) < 4) return;
    from = undefined;
    page.getSelection()?.removeAllRanges();
  };
  viewport.addEventListener("pointerdown", start);
  viewport.addEventListener("mousedown", press);
  viewport.addEventListener("selectstart", select);
  viewport.addEventListener("mousemove", move);
  return () => {
    viewport.removeEventListener("pointerdown", start);
    viewport.removeEventListener("mousedown", press);
    viewport.removeEventListener("selectstart", select);
    viewport.removeEventListener("mousemove", move);
  };
}
