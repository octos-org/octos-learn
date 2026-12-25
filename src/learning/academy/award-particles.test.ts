import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runAwardParticles, runConfetti } from "./award-particles";

let next: FrameRequestCallback | undefined;
const tick = (ms: number) => {
  const callback = next;
  next = undefined;
  callback!(ms);
};
const line = vi.fn();
beforeEach(() => {
  document.documentElement.dataset.runtimePlatform = "android";
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("innerWidth", 960);
  vi.stubGlobal("innerHeight", 540);
  vi.stubGlobal("Path2D", class { lineTo = line; closePath() {} });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { next = fn; return 1; });
  vi.spyOn(performance, "now").mockReturnValue(0);
  vi.spyOn(Math, "random").mockReturnValue(.5);
});
afterEach(() => {
  delete document.documentElement.dataset.runtimePlatform;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function fixture() {
  const canvas = document.createElement("canvas");
  const g = { globalAlpha: 1, arc: vi.fn(), clearRect: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn() };
  vi.spyOn(canvas, "getContext").mockReturnValue(g as unknown as CanvasRenderingContext2D);
  return { canvas, g };
}
it("culls offscreen confetti and caches a single star at Android effect density", () => {
  const { canvas, g } = fixture();
  const stop = runConfetti(canvas);
  expect([canvas.width, canvas.height]).toEqual([960, 540]);
  tick(16);
  expect(g.save).not.toHaveBeenCalled();
  for (let i = 2; i <= 60; i++) tick(i * 1000 / 60);
  expect(g.fill).toHaveBeenCalled();
  expect(line).toHaveBeenCalledTimes(10);
  stop();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  delete document.documentElement.dataset.runtimePlatform;
  const stopDesktop = runConfetti(canvas);
  expect([canvas.width, canvas.height]).toEqual([1920, 1080]);
  stopDesktop();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
});
it("keeps dust, shards and falling confetti on the same trajectory across a DPR change", () => {
  delete document.documentElement.dataset.runtimePlatform;
  // Start confetti near the top so all three effects are visible before the constellation.
  vi.mocked(Math.random).mockReturnValue(.01);
  const sample = (initialDpr: number) => {
    vi.stubGlobal("devicePixelRatio", initialDpr);
    const { canvas, g } = fixture();
    const stop = runAwardParticles(canvas, "x", null);
    tick(1260);
    vi.stubGlobal("devicePixelRatio", 1);
    window.dispatchEvent(new Event("resize"));
    vi.clearAllMocks();
    tick(1290);
    stop();
    expect(g.arc).toHaveBeenCalled();
    expect(g.lineTo).toHaveBeenCalled();
    expect(g.translate).toHaveBeenCalled();
    return {
      dust: g.arc.mock.lastCall,
      shard: [g.moveTo.mock.lastCall, g.lineTo.mock.lastCall],
      confetti: [g.translate.mock.lastCall, g.scale.mock.lastCall, g.rotate.mock.lastCall],
    };
  };
  expect(sample(2)).toEqual(sample(1));
});
it("submits no expired dust or shards and keeps only the constellation alive through eight seconds", () => {
  const { canvas, g } = fixture();
  const stop = runAwardParticles(canvas, "x", null);
  expect([canvas.width, canvas.height]).toEqual([960, 540]);
  tick(4500);
  expect(g.arc).not.toHaveBeenCalled();
  expect(g.stroke).toHaveBeenCalledTimes(1);
  expect(next).toBeDefined();
  tick(8000);
  expect(next).toBeUndefined();
  stop();
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  window.dispatchEvent(new Event("resize"));
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
});
it.each(["g", "x"] as const)("refits the finished %s constellation on resize until disposal", (tier) => {
  const { canvas, g } = fixture();
  const medal = document.createElement("div");
  const bounds = vi.spyOn(medal, "getBoundingClientRect").mockReturnValue(new DOMRect(430, 250, 100, 100));
  const stop = runAwardParticles(canvas, tier, medal);
  tick(8000);
  const [x, y] = g.moveTo.mock.calls[0];
  expect(next).toBeUndefined();

  vi.stubGlobal("innerWidth", 380);
  vi.stubGlobal("innerHeight", 720);
  bounds.mockReturnValue(new DOMRect(140, 150, 100, 100));
  window.dispatchEvent(new Event("resize"));
  expect([canvas.width, canvas.height]).toEqual([380, 720]);
  expect(g.stroke).toHaveBeenCalledTimes(2);
  // At 380px the arch has half its original reach around the new medal centre.
  expect(g.moveTo.mock.calls[1][0]).toBeCloseTo(190 + (x - 480) / 2);
  expect(g.moveTo.mock.calls[1][1]).toBeCloseTo(200 + (y - 300) / 2);
  expect(next).toBeUndefined();
  stop();
  window.dispatchEvent(new Event("resize"));
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  expect(g.stroke).toHaveBeenCalledTimes(2);
});
it.each(["b", "s"] as const)("ends %s on the first clear after the dust fades", (tier) => {
  const { canvas, g } = fixture();
  runAwardParticles(canvas, tier, null);
  tick(3499);
  expect(g.arc).toHaveBeenCalled();
  g.arc.mockClear();
  tick(3500);
  expect([canvas.width, canvas.height]).toEqual([0, 0]);
  expect(g.arc).not.toHaveBeenCalled();
  expect(next).toBeUndefined();
});
it.each([["android", 300], ["web", 900]] as const)("bursts as the %s medal lands", (platform, landing) => {
  document.documentElement.dataset.runtimePlatform = platform;
  const { canvas, g } = fixture();
  const stop = runAwardParticles(canvas, "s", null);
  tick(landing);
  const gathered = g.arc.mock.lastCall![0];
  expect(g.stroke).not.toHaveBeenCalled();
  tick(landing + 40);
  expect(g.arc.mock.lastCall![0]).toBeLessThan(gathered);
  expect(g.stroke).toHaveBeenCalled();
  stop();
});
it("integrates the same burst trajectory across skipped frames", () => {
  const position = (steps: number[]) => {
    const { canvas, g } = fixture();
    const stop = runAwardParticles(canvas, "b", null);
    steps.forEach(tick);
    stop();
    return g.arc.mock.calls.at(-1);
  };
  expect(position([1500])).toEqual(position([500, 900, 1100, 1500]));
});
