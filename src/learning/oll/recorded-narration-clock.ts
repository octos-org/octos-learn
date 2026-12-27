import type { AudioPlaybackClock } from "@/home/voice/audio-playback";

/** A silent recording with the same media-time contract as a decoded clip. */
export function captionClock(
  durationMs: number, offsetMs: number, signal: AbortSignal, onEnd: () => void,
): AudioPlaybackClock {
  let anchor = performance.now();
  let position = offsetMs;
  let rate = 1;
  let timer: ReturnType<typeof setTimeout>;
  const elapsed = () => Math.min(durationMs, position + (performance.now() - anchor) * rate);
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(onEnd, Math.max(0, durationMs - position) / rate);
  };
  schedule();
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  return {
    read: () => signal.aborted ? null : { positionMs: elapsed(), durationMs },
    setRate(next) {
      if (signal.aborted || rate === next) return;
      position = elapsed();
      anchor = performance.now();
      rate = next;
      schedule();
    },
  };
}

/**
 * BrowserLessonSession already divides action slots by its speed. It spreads
 * them over the supplied duration, so both clock fields must be in elapsed
 * playback milliseconds. Keep media milliseconds for the decoder on resume.
 */
export function recordedStageClock(
  media: AudioPlaybackClock, stageOffset: number, mediaOffset: number, initialRate: number,
) {
  let rate = initialRate;
  media.setRate?.(rate);
  const toStage = (ms: number) => stageOffset + (ms - mediaOffset) / rate;
  return {
    mediaTime: (ms: number) => mediaOffset + (ms - stageOffset) * rate,
    setRate(next: number) {
      if (next === rate) return;
      const sample = media.read();
      if (!sample) return;
      stageOffset = toStage(sample.positionMs);
      mediaOffset = sample.positionMs;
      rate = next;
      media.setRate?.(rate);
    },
    read() {
      const sample = media.read();
      return sample && { positionMs: toStage(sample.positionMs), durationMs: toStage(sample.durationMs) };
    },
  };
}
