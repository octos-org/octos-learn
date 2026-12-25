import { tr } from "@/i18n";
import { scoreStrokes, strokeTimes } from "./red-pen";

export const clock = (): number => performance.now();

/** The mark as a hand writes it, with the sign this language puts after it. */
const scores = new Map<string, ReturnType<typeof scoreStrokes> & { duration: number }>();
export function scoreOf(percent: number) {
  const sign = tr("分"), key = `${percent}:${sign}`;
  let score = scores.get(key);
  if (!score) {
    const drawing = scoreStrokes(percent, sign);
    const last = strokeTimes(drawing.strokes).at(-1)!;
    score = { ...drawing, duration: last.begin + last.duration + 320 };
    scores.set(key, score);
  }
  return score;
}
/** How long the whole of a mark out of 100 takes, seal and all. */
export function scoreDuration(percent: number): number {
  return scoreOf(percent).duration;
}
