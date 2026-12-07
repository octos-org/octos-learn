/**
 * The board moves by its camera alone. Its viewport clips its world (overflow hidden) but is still a scroll
 * container, so the browser can scroll it natively: a focus or scroll-into-view of a control on the board (a
 * keyboard's Tab, an automated click on a control that is covered) leaves the whole board shifted under a camera that
 * does not know it, with the chart above the screen. Any such scroll is put back at once.
 */
export function keepBoardUnscrolled(viewport: HTMLElement): () => void {
  const reset = () => {
    if (viewport.scrollTop !== 0) viewport.scrollTop = 0;
    if (viewport.scrollLeft !== 0) viewport.scrollLeft = 0;
  };
  // Scroll events do not bubble: a list scrolling inside the board (the open values) never reaches this listener.
  viewport.addEventListener("scroll", reset, { passive: true });
  reset();
  return () => viewport.removeEventListener("scroll", reset);
}
