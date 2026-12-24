import { useEffect, type CSSProperties } from "react";

import { tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { ACHIEVEMENT_BY_ID } from "./achievement-catalog";
import type { AchievementProgressBatch } from "./award-events";
import "./award-progress-toast.css";

export function AwardProgressToast({ batch, onDone }: { batch: AchievementProgressBatch; onDone: () => void }) {
  useLocale();
  useEffect(() => {
    const timer = window.setTimeout(onDone, 3600);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  const visible = batch.items.slice(0, 3);
  const moreCount = batch.items.length - visible.length;
  return (
    <aside className="award-progress-toast" role="status" aria-atomic="true">
      {visible.map(({ achievement_id, previous, current, target }) => {
        const achievement = ACHIEVEMENT_BY_ID.get(achievement_id);
        if (!achievement || achievement.hidden) return null;
        return (
          <div className="award-progress-row" key={achievement_id} data-rarity={achievement.rarity}>
            <strong>{achievement.name}</strong>
            <span>{current} / {target}</span>
            <b>+{current - previous}</b>
            <div className="award-progress-track" aria-hidden="true">
              <i style={{ "--from": previous / target, transform: `scaleX(${current / target})` } as CSSProperties} />
            </div>
          </div>
        );
      })}
      {moreCount > 0 && <small>{tr("+{{count}} 项成就进度提升", { count: moreCount })}</small>}
    </aside>
  );
}
