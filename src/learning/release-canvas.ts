// Clearing pixels leaves the backing store allocated until garbage collection.
export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}
