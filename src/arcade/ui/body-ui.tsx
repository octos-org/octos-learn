// What the child sees in body mode (plan §7.6): a doodle figure drawn from
// the landmarks (never the camera image), the calibration prompts, a guide
// showing where they stand between the two answers, and a camera-on badge.

import { useCallback, useEffect, useSyncExternalStore, type RefObject } from "react";
import { tr } from "@/i18n";
import { BODY, type BodyPrompt } from "../body/body-control";
import type { BodySession, BodySessionState } from "../body/body-session";
import type { PoseSourceError } from "../body/camera-pose-source";
import { POINT, SEEN, type Pose } from "../body/pose";
import { standingPose } from "../body/synthetic-pose";

function useBodyState(session: BodySession | null): BodySessionState | null {
  const subscribe = useCallback((changed: () => void) => (session ? session.subscribe(changed) : () => undefined), [session]);
  return useSyncExternalStore(subscribe, () => session?.snapshot() ?? null);
}

const BONES: [number, number][] = [
  [POINT.leftShoulder, POINT.rightShoulder],
  [POINT.leftShoulder, POINT.leftElbow], [POINT.leftElbow, POINT.leftWrist],
  [POINT.rightShoulder, POINT.rightElbow], [POINT.rightElbow, POINT.rightWrist],
  [POINT.leftShoulder, POINT.leftHip], [POINT.rightShoulder, POINT.rightHip], [POINT.leftHip, POINT.rightHip],
  [POINT.leftHip, POINT.leftKnee], [POINT.leftKnee, POINT.leftAnkle],
  [POINT.rightHip, POINT.rightKnee], [POINT.rightKnee, POINT.rightAnkle],
];

/** The camera's view, drawn at 4:3. */
const VIEW = { width: 400, height: 300 };

/** A stick figure in ink, from a mirrored pose. */
function DoodleFigure({ pose, className }: { pose: Pose; className: string }) {
  const seen = (index: number) => (pose[index]?.visibility ?? 0) >= SEEN;
  const at = (index: number) => ({ x: pose[index].x * VIEW.width, y: pose[index].y * VIEW.height });
  const shoulders = seen(POINT.leftShoulder) && seen(POINT.rightShoulder) ? Math.abs(at(POINT.leftShoulder).x - at(POINT.rightShoulder).x) : 40;
  const head = seen(POINT.nose) ? at(POINT.nose) : null;
  return (
    <g className={className}>
      {BONES.filter(([a, b]) => seen(a) && seen(b)).map(([a, b]) => {
        const from = at(a);
        const to = at(b);
        return <line key={`${a}-${b}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
      })}
      {head && <circle cx={head.x} cy={head.y} r={Math.max(10, shoulders * 0.36)} />}
    </g>
  );
}

const GHOST = standingPose({ x: 0.5, width: 0.15, y: 0.33 }).map(point => ({ ...point, x: 1 - point.x }));

function promptText(prompt: BodyPrompt): string {
  switch (prompt) {
    case "find": return tr("站到摄像头前面，让它看到你");
    case "closer": return tr("往前走一点");
    case "back": return tr("往后退一点，让摄像头看到你的腰");
    case "middle": return tr("站到正中间");
    case "face": return tr("面向屏幕站好");
    case "hold": return tr("站好别动…");
  }
}

function errorText(error: PoseSourceError | null): string {
  switch (error) {
    case "permission_denied": return tr("没有拿到摄像头的许可。可以在浏览器里允许使用摄像头，或者改成点选。");
    case "unsupported": return tr("这个浏览器用不了摄像头体感，可以改成点选。");
    case "model_failed": return tr("动作识别没能启动，可以再试一次，或者改成点选。");
    default: return tr("找不到摄像头，或者它正被别的程序占用。");
  }
}

interface BodyLayerProps {
  session: BodySession;
  /** The round engine's phase. */
  phase: string;
  rootRef: RefObject<HTMLElement | null>;
  onRetry: () => void;
  onTapInstead: () => void;
}

/**
 * Everything body mode adds to the round screen. It re-renders with each pose
 * frame, so it stays small; the answer cards follow through CSS variables set
 * on the round element.
 */
export function BodyLayer({ session, phase, rootRef, onRetry, onTapInstead }: BodyLayerProps) {
  const state = useBodyState(session);
  const status = state?.status ?? "off";
  const view = state?.view ?? null;
  const live = status === "starting" || status === "loading" || status === "calibrating" || status === "playing";

  // The answer cards lean, fill and glow with the child's move.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const toward = status === "playing" ? view?.toward ?? null : null;
    root.style.setProperty("--lean-left", toward?.side === "left" ? toward.amount.toFixed(3) : "0");
    root.style.setProperty("--lean-right", toward?.side === "right" ? toward.amount.toFixed(3) : "0");
    root.style.setProperty("--hold-left", toward?.side === "left" ? toward.hold.toFixed(3) : "0");
    root.style.setProperty("--hold-right", toward?.side === "right" ? toward.hold.toFixed(3) : "0");
    // Show me fills over its last three seconds, so it never comes as a surprise.
    const fill = Math.max(0, ((view?.showMe ?? 0) * BODY.showMeMs - (BODY.showMeMs - 3000)) / 3000);
    root.style.setProperty("--show-me", status === "playing" && phase === "asking" ? fill.toFixed(3) : "0");
    root.style.setProperty("--pose-glide", `${poseGlide(state?.fps ?? 0)}s`);
  }, [rootRef, status, view, phase, state?.fps]);

  if (phase === "results") return null;
  const checking = status === "starting" || status === "loading" || status === "calibrating" || status === "error";

  return (
    <>
      {live && (
        <span className="arcade-camera-on" role="status">
          <i aria-hidden="true" />
          {tr("摄像头开着")}
        </span>
      )}

      {checking && (
        <section className="arcade-body-check" aria-label={tr("站好位置")} data-prompt={status === "calibrating" ? view?.prompt : status}>
          <h2>{view?.again ? tr("回到中间来") : tr("先站到中间")}</h2>
          {status === "error" ? (
            <>
              <p className="arcade-body-prompt">{errorText(state?.error ?? null)}</p>
              <div className="arcade-results-actions">
                <button type="button" className="arcade-play-button" onClick={onRetry}>{tr("再试一次")}</button>
                <button type="button" className="arcade-tab-button" onClick={onTapInstead}>{tr("改成点选")}</button>
              </div>
            </>
          ) : (
            <>
              <svg className={`arcade-body-frame${view?.prompt === "hold" ? " is-holding" : ""}`} viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} aria-hidden="true">
                <rect className="arcade-body-middle" x={VIEW.width / 3} y="6" width={VIEW.width / 3} height={VIEW.height - 12} rx="14" />
                <DoodleFigure pose={GHOST} className="arcade-body-ghost" />
                {status === "calibrating" && view?.figure && <DoodleFigure pose={view.figure} className="arcade-body-figure" />}
              </svg>
              <p className="arcade-body-prompt" aria-live="polite">
                {status === "starting" ? tr("正在打开摄像头…") : status === "loading" ? tr("小墨正在热身…") : promptText(view?.prompt ?? "find")}
              </p>
              <div className="arcade-body-progress" aria-hidden="true"><span style={{ transform: `scaleX(${view?.progress ?? 0})` }} /></div>
              <p className="arcade-body-note">{tr("摄像头的画面只在这台设备上用来看你的动作，不录像，也不上传。")}</p>
              <button type="button" className="arcade-tab-button" onClick={onTapInstead}>{tr("改成点选")}</button>
            </>
          )}
        </section>
      )}

      {status === "playing" && (phase === "asking" || phase === "feedback") && view && (
        <BodyGuide offset={view.offset} armed={view.armed} />
      )}
    </>
  );
}

/**
 * How long the guide dot and the answer cards take to follow one pose frame:
 * about the time until the next one, so they glide instead of jumping and
 * waiting. On the TV (4-5 pose frames a second) a snap of 0.08 s left the dot
 * still for most of each frame (owner, 2026-12-01: "the bar has become choppier").
 */
function poseGlide(framesPerSecond: number): number {
  if (framesPerSecond <= 0) return 0.08;
  return Math.round(Math.min(0.25, Math.max(0.08, 1 / framesPerSecond)) * 1000) / 1000;
}

/** Where the child stands between the two answers; "back to the middle" until the item arms. */
function BodyGuide({ offset, armed }: { offset: number; armed: boolean }) {
  const span = 1.8;
  const position = 50 + (Math.max(-span, Math.min(span, offset)) / span) * 50;
  const line = (at: number) => `${50 + (at / span) * 50}%`;
  return (
    <div className={`arcade-body-guide${armed ? "" : " is-away"}`} aria-hidden="true">
      <div className="arcade-body-track">
        <span className="arcade-body-zone" style={{ left: line(-BODY.armWithin), right: `calc(100% - ${line(BODY.armWithin)})` }} />
        <span className="arcade-body-mark" style={{ left: line(-BODY.selectAt) }} />
        <span className="arcade-body-mark" style={{ left: line(BODY.selectAt) }} />
        <span className="arcade-body-rail" style={{ transform: `translateX(${position.toFixed(2)}%)` }}>
          <span className="arcade-body-dot" />
        </span>
      </div>
      {!armed && (
        <span className="arcade-body-back">
          {offset > 0 && <svg viewBox="0 0 24 12"><path d="M22 6H3M8 1 3 6l5 5" /></svg>}
          {tr("回到中间")}
          {offset < 0 && <svg viewBox="0 0 24 12"><path d="M2 6h19M16 1l5 5-5 5" /></svg>}
        </span>
      )}
    </div>
  );
}
