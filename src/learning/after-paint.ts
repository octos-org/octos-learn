/** Let the pressed state paint before synchronous canvas or SVG work. */
export function afterPaint(): Promise<void> {
  return new Promise(resolve => {
    // Animation frames can stop while the app is in the background.
    const fallback = window.setTimeout(() => {
      window.cancelAnimationFrame(frame);
      resolve();
    }, 100);
    const frame = window.requestAnimationFrame(() => {
      window.clearTimeout(fallback);
      window.setTimeout(resolve, 0);
    });
  });
}
