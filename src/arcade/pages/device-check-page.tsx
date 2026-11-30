// The device check (plan §7.10, TV checks steps 1 and 2, and §7.6's numPoses
// measurement): WebGL2, the cameras the browser lists, opening one at
// 640×480 with its frame rate and time to the first frame, then the pose
// model's cold start and time per frame looking for 1 and for 2 people. Kept
// apart from the games (no three.js here), because some external cameras
// have crashed WebView's camera access. Reached by its address only.

import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { POSE_DEFAULTS } from "../body/camera-pose-source";
import { createPoseSource } from "../body/native-pose-source";
import { poseDelegate, probeDevice, startTier } from "../render/quality";

type Step = "device" | "webgl" | "cameras" | "camera" | "pose1" | "pose2";
type Status = "waiting" | "running" | "ok" | "failed";
type Report = Partial<Record<Step, { status: Status; detail: Record<string, unknown> }>>;

const STEPS: { id: Step; label: string }[] = [
  { id: "device", label: "设备" },
  { id: "webgl", label: "WebGL2（3D 画面）" },
  { id: "cameras", label: "摄像头列表" },
  { id: "camera", label: "打开摄像头看 5 秒" },
  { id: "pose1", label: "动作识别（找 1 个人）" },
  { id: "pose2", label: "动作识别（找 2 个人）" },
];

const POSE_FRAMES = 60;

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] * 10) / 10;
}

function checkWebgl(): Record<string, unknown> {
  const canvas = document.createElement("canvas");
  const gl2 = canvas.getContext("webgl2");
  const gl = gl2 ?? canvas.getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const detail = {
    webgl2: !!gl2,
    webgl1: !!gl,
    renderer: gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) ?? null,
    vendor: gl && info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : null,
    maxTextureSize: gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? null,
  };
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return detail;
}

/** Opens the camera on its own, counts frames for 5 s, then closes it. */
async function checkCamera(): Promise<Record<string, unknown>> {
  const asked = performance.now();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } });
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = "position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;";
  document.body.appendChild(video);
  try {
    video.srcObject = stream;
    await video.play();
    const frames: number[] = [];
    const counted = new Promise<void>(resolve => {
      const until = performance.now() + 5000;
      const withCallback = video as HTMLVideoElement & { requestVideoFrameCallback?: (callback: (now: number) => void) => number };
      if (withCallback.requestVideoFrameCallback) {
        const onFrame = (now: number) => {
          frames.push(now);
          if (now < until) withCallback.requestVideoFrameCallback!(onFrame);
          else resolve();
        };
        withCallback.requestVideoFrameCallback(onFrame);
      } else {
        let lastTime = -1;
        const poll = () => {
          if (video.currentTime !== lastTime) {
            lastTime = video.currentTime;
            frames.push(performance.now());
          }
          if (performance.now() < until) requestAnimationFrame(poll);
          else resolve();
        };
        poll();
      }
    });
    await counted;
    const settings = stream.getVideoTracks()[0]?.getSettings() ?? {};
    const span = frames.length > 1 ? (frames[frames.length - 1] - frames[0]) / 1000 : 0;
    return {
      firstFrameMs: frames.length ? Math.round(frames[0] - asked) : null,
      width: video.videoWidth,
      height: video.videoHeight,
      settingsFrameRate: settings.frameRate ?? null,
      measuredFps: span ? Math.round(((frames.length - 1) / span) * 10) / 10 : 0,
      label: stream.getVideoTracks()[0]?.label ?? "",
    };
  } finally {
    stream.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.remove();
  }
}

/**
 * Runs the pose worker on the live camera until it has timed enough frames,
 * with the delegate the game would use on this device and a worker of its own,
 * so the cold start is measured. A slow device still reports what it managed.
 */
function checkPose(numPoses: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const delegate = poseDelegate(probeDevice());
    const source = createPoseSource({ numPoses, delegate, fresh: true });
    const times: number[] = [];
    const arrivals: number[] = [];
    let people = 0;
    let loadingAt = 0;
    let coldMs = 0;
    let ran: string | undefined;
    let runtime: string | undefined;
    const summary = () => {
      const warm = times.slice(Math.min(5, Math.floor(times.length / 3)));
      const from = arrivals.length - warm.length;
      const span = warm.length > 1 ? (arrivals[arrivals.length - 1] - arrivals[from]) / 1000 : 0;
      return {
        numPoses,
        delegateAsked: delegate,
        delegate: ran ?? null,
        runtime: runtime ?? null,
        coldStartMs: coldMs,
        frames: times.length,
        p50Ms: percentile(warm, 50),
        p95Ms: percentile(warm, 95),
        maxMs: warm.length ? Math.round(Math.max(...warm)) : 0,
        modelFps: span ? Math.round(((warm.length - 1) / span) * 10) / 10 : 0,
        mostPeopleSeen: people,
        requestedFps: POSE_DEFAULTS.fps,
      };
    };
    const timer = setTimeout(() => {
      source.stop();
      if (times.length >= 5) resolve({ ...summary(), timedOut: true });
      else reject(new Error(`timeout after ${times.length} frames`));
    }, 60_000);
    void source.start({
      onState: state => {
        if (state === "loading") loadingAt = performance.now();
        if (state === "running") coldMs = Math.round(performance.now() - loadingAt);
      },
      onError: error => { clearTimeout(timer); source.stop(); reject(new Error(error)); },
      onFrame: frame => {
        times.push(frame.processingMs ?? 0);
        arrivals.push(performance.now());
        people = Math.max(people, frame.poses.length);
        ran = frame.delegate ?? ran;
        runtime = frame.runtime ?? runtime;
        if (times.length < POSE_FRAMES) return;
        clearTimeout(timer);
        source.stop();
        resolve(summary());
      },
    });
  });
}

export function ArcadeDeviceCheckPage() {
  useLocale();
  const [report, setReport] = useState<Report>({});
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const latest = useRef<Report>({});

  const set = (step: Step, status: Status, detail: Record<string, unknown> = {}) => {
    latest.current = { ...latest.current, [step]: { status, detail } };
    setReport(latest.current);
  };

  const run = async () => {
    setRunning(true);
    setCopied(false);
    latest.current = {};
    setReport({});
    set("device", "ok", {
      userAgent: navigator.userAgent,
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      devicePixelRatio: window.devicePixelRatio,
      screen: `${screen.width}×${screen.height}`,
      cores: navigator.hardwareConcurrency ?? null,
      memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
      gameStartTier: startTier(probeDevice()),
      poseDelegate: poseDelegate(probeDevice()),
      at: new Date().toISOString(),
    });
    set("webgl", "running");
    const webgl = checkWebgl();
    set("webgl", webgl.webgl2 ? "ok" : "failed", webgl);

    const steps: [Step, () => Promise<Record<string, unknown>>][] = [
      ["cameras", async () => {
        const before = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput").length;
        return { listedBeforePermission: before };
      }],
      ["camera", checkCamera],
      ["pose1", () => checkPose(1)],
      ["pose2", () => checkPose(2)],
    ];
    for (const [step, check] of steps) {
      set(step, "running");
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no getUserMedia");
        set(step, "ok", await check());
      } catch (error) {
        set(step, "failed", { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
        if (step === "camera") break;
      }
    }
    // Labels are listed once the camera was allowed.
    try {
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput").map(device => device.label || "(no label)");
      set("cameras", cameras.length ? "ok" : "failed", { ...latest.current.cameras?.detail, cameras });
    } catch {
      // Keep the first listing.
    }
    setRunning(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(latest.current, null, 2));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="arcade-page arcade-device-check">
      <header className="arcade-page-header">
        <Link className="arcade-tab-button" to="/arcade">{tr("← 返回")}</Link>
        <h1 className="arcade-title">{tr("设备检查")}</h1>
      </header>
      <p className="arcade-muted">{tr("检查这台设备能不能玩体感：3D 画面、摄像头和动作识别各要多快。检查时请站到摄像头前面。画面只在这台设备上处理，不录像，也不上传。")}</p>
      <div className="arcade-results-actions">
        <button type="button" className="arcade-play-button" disabled={running} onClick={() => void run()}>{running ? tr("正在检查…") : tr("开始检查")}</button>
        <button type="button" className="arcade-tab-button" disabled={running || !Object.keys(report).length} onClick={() => void copy()}>{copied ? tr("已复制") : tr("复制结果")}</button>
      </div>
      <ol className="arcade-check-list">
        {STEPS.map(step => {
          const entry = report[step.id];
          return (
            <li key={step.id} data-step={step.id} data-status={entry?.status ?? "waiting"}>
              <strong>{tr(step.label)}</strong>
              <span className="arcade-check-status">{entry?.status === "ok" ? "✓" : entry?.status === "failed" ? "✗" : entry?.status === "running" ? "…" : ""}</span>
              {entry && Object.keys(entry.detail).length > 0 && <pre>{JSON.stringify(entry.detail, null, 1)}</pre>}
            </li>
          );
        })}
      </ol>
    </main>
  );
}
