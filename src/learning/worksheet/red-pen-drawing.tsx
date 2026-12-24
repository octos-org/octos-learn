import { memo, useId, useMemo, useState, type CSSProperties } from "react";
import { useLocale } from "@/i18n/use-locale";
import { tr } from "@/i18n";
import { checkStrokes, crossStrokes, loopStrokes, OPEN_COLOR, questionStrokes, SCORE_BOX, scoreStrokes, strokeLine, revealGeometry, strokeShape, strokeTimes, writeText, type MarkKind, type PenStroke, type RedPen } from "./red-pen";
import "./red-pen.css";

/** `waiting`: not drawn yet, for the learner is not where it would be seen. `still`: on the paper already. */
export type PenState = "still" | "waiting" | "drawing";

/** The time by which a drawing goes on where another left off. */
export const clock = (): number => performance.now();
/** When a drawing that began then is to start, from now on: less than nothing for what is past. */
const startNow = (start: number, since: number | undefined) => since === undefined ? start : start - (clock() - since);

/** Where a wax crayon skips the grain of the paper: three strands with gaps of their own. */
const GRAIN = [{ aside: -.27, gaps: "9 1.6 5 .8 13 2.2" }, { aside: .02, gaps: "14 1 6 2 4 .7" }, { aside: .29, gaps: "6 1.2 11 1.8 8 1" }] as const;

function StrokeShape({ stroke, pen }: { stroke: PenStroke; pen: RedPen }) {
  if (pen.tip !== "crayon") return <path d={strokeShape(stroke, pen.tip)} />;
  return <><path d={strokeShape(stroke, "crayon")} opacity={.76} />
    {GRAIN.map(({ aside, gaps }) => <path key={gaps} d={strokeLine(stroke.points, aside * stroke.width)} fill="none" stroke="currentColor" strokeWidth={stroke.width * .27} strokeDasharray={gaps} strokeLinejoin="round" />)}</>;
}

/**
 * Strokes of a teacher's pen. What is shown is a filled shape, as thick and thin as the pen makes it; while it is being
 * drawn, a line that grows along each stroke uncovers it. That line is gone again once the stroke is there.
 */
function PenDrawing({ strokes, pen, state, start, since }: { strokes: readonly PenStroke[]; pen: RedPen; state: PenState; start: number; since?: number }) {
  const mask = `red-pen${useId().replace(/[^\w-]/gu, "")}`;
  // As it was when the drawing began: a mark that joins later moves nobody's turn.
  const [from] = useState(() => startNow(start, since));
  const shown = useMemo(() => strokes.map((stroke) => ({ ...stroke, width: stroke.width * pen.weight })), [strokes, pen]);
  const shapes = useMemo(() => shown.map((stroke, index) => <StrokeShape key={index} stroke={stroke} pen={pen} />), [shown, pen]);
  if (state !== "drawing") return <g data-pen-state={state}>{shapes}</g>;
  const { times, bounds, lines } = revealGeometry(shown);
  return <>
    <mask id={mask} maskUnits="userSpaceOnUse" {...bounds}>
      {shown.map((stroke, index) => <path key={index} className="red-pen-line" pathLength={1} d={lines[index]} strokeWidth={stroke.width * 2}
        style={{ animationDelay: `${Math.round(from + times[index]!.begin)}ms`, animationDuration: `${times[index]!.duration}ms` }} />)}
    </mask>
    <g data-pen-state="drawing" mask={`url(#${mask})`}>{shapes}</g>
  </>;
}

/** The marks, each the same drawing every time it is asked for. */
const CHECK = checkStrokes(6), CROSS = crossStrokes(5.4), QUESTION = questionStrokes(5.6);

/**
 * How a question came out, over the box of its answer: a tick at the corner, or a mistake circled, with a cross to it.
 * Nothing is certain about an open one, so it is asked about in another colour.
 */
export function RedPenMark({ kind, box, at, below = 0, pen, label, status, state = "still", start = 0 }: { kind: MarkKind; box: { width: number; height: number };
  /** Where the box begins in the element it lies in: less than nothing by the width of a border. */
  at: { x: number; y: number };
  /** A mistake is circled below this much of the box, which has something else to read. */
  below?: number; pen: RedPen; label: string; status: string; state?: PenState; start?: number }) {
  const { width, height } = box, loop = useMemo(() => loopStrokes({ width, height: height - below }, 4.6), [width, height, below]);
  const size = Math.min(1, height / 62);
  const corner = (strokes: readonly PenStroke[], scale: number, x: number, y: number, after = 0) => (
    <g transform={`translate(${x} ${y}) scale(${scale})`}><PenDrawing key={state} strokes={strokes} pen={pen} state={state} start={start + after} /></g>);
  return (
    <svg className="learning-worksheet-mark" data-mark={kind} data-status={status} data-pen={pen.tip} role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`}
      style={{ left: at.x, top: at.y, width, height, color: kind === "open" ? OPEN_COLOR : pen.color }}>
      {kind === "right" ? corner(CHECK, size, width - 52 * size, height - 46 * size)
        : kind === "open" ? corner(QUESTION, .9 * size, width - 44 * size, height - 48 * size)
          : <><g data-loop="" transform={`translate(0 ${below})`}><PenDrawing key={state} strokes={loop} pen={pen} state={state} start={start} /></g>{corner(CROSS, .5, width - 24, height - 24, 560)}</>}
    </svg>
  );
}

/** The same marks, small and still, for the list of all questions. */
export const RedPenSign = ({ kind, pen }: { kind: MarkKind; pen: RedPen }) => (
  <svg className="learning-worksheet-sign" viewBox="0 0 64 64" aria-hidden="true" style={{ color: kind === "open" ? OPEN_COLOR : pen.color }}>
    {(kind === "right" ? checkStrokes(9) : kind === "wrong" ? crossStrokes(8.5) : questionStrokes(9)).map((stroke, index) => <path key={index} d={strokeShape(stroke, pen.tip)} />)}
  </svg>
);

/** What each teacher stamps beside a mark: a star over the rings of a star chart, a folded paper bird, a surveyor's mark. */
const SEALS: Readonly<Record<RedPen["seal"], { frame: string; lines: string; solid: string }>> = {
  star: { frame: "M24 3a21 21 0 1 1-.1 0Z", solid: "M24 11Q25.400 22.600 37 24Q25.400 25.400 24 37Q22.600 25.400 11 24Q22.600 22.600 24 11Z",
    lines: "M24 7.500a16.500 16.500 0 1 1-.1 0M24 3v4M24 41v4M3 24h4M41 24h4M9.200 9.200l2.800 2.800M36 36l2.800 2.800M9.200 38.800l2.800-2.800M36 12l2.800-2.800" },
  bird: { frame: "M9 5Q24 2.500 39 5Q45.500 9 43.500 24Q45 39 39 43Q24 45.500 9 43Q2.500 39 4.500 24Q3 9 9 5Z", solid: "M21 9L32 28L16 29Z",
    lines: "M9 16L16 29L24 38L32 28L36 16L40.500 19.500L35 21.500M16 29L32 28" },
  survey: { frame: "M5 5H43V43H5Z", solid: "M24 22.500a3 3 0 1 1-.1 0Z", lines: "M24 10L37 33H11ZM11 38.500H37M17.500 38.500v-3M24 38.500v-3M30.500 38.500v-3" },
};
export function TeacherSeal({ pen, state = "still", start = 0, since, ...place }: { pen: RedPen; state?: PenState; start?: number; since?: number; x?: number; y?: number; size: number }) {
  const { frame, lines, solid } = SEALS[pen.seal], [from] = useState(() => startNow(start, since));
  return (
    <svg x={place.x} y={place.y} width={place.size} height={place.size} viewBox="0 0 48 48" overflow="visible" aria-hidden="true" data-seal={pen.seal} style={{ color: pen.color }}>
      <g className="red-pen-seal" data-pen-state={state} style={{ "--seal-at": `${from}ms` } as CSSProperties} fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
        <path d={frame} strokeWidth={2.6} /><path d={lines} strokeWidth={1.9} /><path d={solid} fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/** The mark as a hand writes it, with the sign this language puts after it. */
const scores = new Map<string, ReturnType<typeof scoreStrokes> & { duration: number }>();
function scoreOf(percent: number) {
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
/** The mark out of 100 as the teacher writes it, underlined twice, with their seal. */
export const RedPenScore = memo(function RedPenScore({ percent, pen, state = "still", start = 0, since, className = "", testId, hidden }: { percent: number; pen: RedPen; state?: PenState; start?: number; since?: number; className?: string; testId?: string; hidden?: boolean }) {
  useLocale();
  const sign = tr("分");
  const { strokes, seal } = scoreOf(percent);
  return (
    <div className={`learning-worksheet-percent ${className}`} data-testid={testId} data-score-state={state} data-pen={pen.tip} aria-hidden={hidden || undefined}>
      <span className="sr-only">{percent}{sign}</span>
      <svg viewBox={`0 0 ${SCORE_BOX.width} ${SCORE_BOX.height}`} width={SCORE_BOX.width} height={SCORE_BOX.height} aria-hidden="true" style={{ color: pen.color }}>
        <PenDrawing key={`${state}:${percent}`} strokes={strokes} pen={pen} state={state} start={start} since={since} />
        <TeacherSeal key={`seal:${state}:${percent}`} pen={pen} state={state} start={start + scoreDuration(percent) - 320} since={since} {...seal} />
      </svg>
    </div>
  );
});

/** Below this height the strokes of a digit run into each other. */
const SMALLEST_HAND = 24;
/** The largest letters a text has room for, over as many lines as it takes. */
export function typedSize(text: string, width: number, height: number): number {
  const count = [...text].length;
  return [30, 26, 22, 19, 16, 14].find((size) => Math.ceil(count / Math.max(1, Math.floor(width / (size * .62)))) * size * 1.15 <= height) ?? 12;
}
/**
 * A text by hand, in the middle of a box and no larger than it. One with a sign nobody has written yet, or so long that
 * its digits could not be told apart, is set in letters instead.
 */
export function HandwrittenText({ text, width, height }: { text: string; width: number; height: number }) {
  const written = useMemo(() => {
    const whole = writeText(text, { x: 0, y: 0, height: 90, width: 0 });
    if (!whole) return null;
    const size = Math.min(height, 90 * width / Math.max(1, whole.right)), scale = size / 90;
    return size < SMALLEST_HAND ? null : writeText(text, { x: (width - whole.right * scale) / 2, y: (height - size) / 2, height: size, width: size * .08 });
  }, [text, width, height]);
  if (!written) return <span className="learning-worksheet-typed" role="img" aria-label={text} style={{ width, fontSize: typedSize(text, width, height) }}>{text}</span>;
  return (
    <svg className="learning-worksheet-handwriting" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={text}>
      {written.strokes.map((stroke, index) => <path key={index} d={strokeLine(stroke.points)} strokeWidth={stroke.width} />)}
    </svg>
  );
}
