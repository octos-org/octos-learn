// The One-Euro filter (Casiez, Roussel and Vogel, CHI 2012): steady when the
// child stands still, quick to follow when they move (plan §7.6).

export interface OneEuroOptions {
  /** Cut-off at rest, in Hz: lower is steadier. */
  minCutoff: number;
  /** How much the cut-off rises with speed: higher follows quick moves sooner. */
  beta: number;
  /** Cut-off for the speed estimate, in Hz. */
  dCutoff: number;
}

function smoothing(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  private readonly options: OneEuroOptions;
  private value: number | null = null;
  private speed = 0;
  private time = 0;

  constructor(options: OneEuroOptions) {
    this.options = options;
  }

  reset(): void {
    this.value = null;
    this.speed = 0;
  }

  /** Filters one sample taken at `timeMs`. */
  filter(sample: number, timeMs: number): number {
    if (this.value === null) {
      this.value = sample;
      this.speed = 0;
      this.time = timeMs;
      return sample;
    }
    const dt = Math.max(0.001, (timeMs - this.time) / 1000);
    this.time = timeMs;
    this.speed += smoothing(this.options.dCutoff, dt) * ((sample - this.value) / dt - this.speed);
    const cutoff = this.options.minCutoff + this.options.beta * Math.abs(this.speed);
    this.value += smoothing(cutoff, dt) * (sample - this.value);
    return this.value;
  }
}
