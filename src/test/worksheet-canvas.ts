import { vi } from "vitest";

/** jsdom lacks SVG measurement, Path2D and a PNG encoder. Stub just the next worksheet canvas. */
export function worksheetCanvas() {
  const context = {
    fillRect: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), fill: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(), rect: vi.fn(), clip: vi.fn(),
  };
  const bounds = vi.fn(() => ({ x: 50, y: 430, width: 40, height: 40 }));
  Object.defineProperty(SVGElement.prototype, "getBBox", { configurable: true, value: bounds });
  vi.stubGlobal("Path2D", class { d: string; constructor(d: string) { this.d = d; } });
  const canvas: { getContext(kind: "2d"): Partial<CanvasRenderingContext2D> | null } = HTMLCanvasElement.prototype;
  vi.spyOn(canvas, "getContext").mockReturnValueOnce(context);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation((done) => done(new Blob(["ink"], { type: "image/png" })));
  return { context, bounds, encode };
}
