import { tr } from "@/i18n";
import type { useSnapNeat } from "./use-snap-neat";
import "./snap-neat.css";

export function SnapNeatControls({ snap: { enabled, stop, start, videoRef, armed, handReady, notice, status } }: { snap: ReturnType<typeof useSnapNeat> }) {
  return <section className="snap-neat-controls" aria-label={tr("响指整理彩蛋")}>
    <div className="snap-neat-heading"><strong>{tr("✦ 响指整理")}</strong>
      <button type="button" aria-pressed={enabled} onClick={enabled ? stop : () => void start()}>
        {enabled ? tr("关闭彩蛋") : tr("开启彩蛋")}
      </button>
    </div>
    <video ref={videoRef} muted playsInline hidden={!armed} aria-label={tr("响指手型预览")} />
    <p role="status" data-ready={handReady}>{notice || status}</p>
    {!enabled && <small>{tr("开启麦克风后，手型和声音同时命中才会整理。只识别选中的公式，使用你的模型配置。")}</small>}
  </section>;
}
