import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { localizedCatalog, tr } from "@/i18n";
import { runConfetti } from "../academy/award-particles";
import { getTeacher, type TeacherDefinition } from "../teachers/teachers";
import { TeacherSeal } from "./red-pen-drawing";
import type { RedPen } from "./red-pen";

const SHOWN_MS = 5200;
const LEAVING_MS = 400;
const CONFETTI = ["#e0402f", "#f4b63f", "#3aa79a", "#6f8fe0", "#f08fb0", "#fff3c4"];

interface CheerLines { full: string; most: string; some: string }
/** What each teacher says to a marked worksheet. They know the mark and what is circled, and nothing else. */
const LINES: Readonly<Record<TeacherDefinition["id"], CheerLines>> = localizedCatalog({
  alan: {
    full: "满分。每一题都答对了，我认真地说一声：恭喜你。",
    most: "批好了，大部分都答对了。圈出来的地方，我们从不一样的那一步看起。",
    some: "批好了。圈出来的题不着急，一题一题看，哪里不清楚就点讲解。",
  },
  doudou: {
    full: "哇，一百分！全部答对，这些彩纸都是撒给你的！",
    most: "答对了好多！剩下圈出来的，我们再去会会它！",
    some: "交卷啦，好样的！圈出来的题，我们一题一题拿下！",
  },
  sufei: {
    full: "一百分。我核对了两遍，每一题都对。",
    most: "批完了，多数正确。圈出的题，核对每个数从哪里来。",
    some: "批完了。从圈出的第一题开始，一步一步重新算。",
  },
});
export const cheerLine = (pen: RedPen, percent: number): string => LINES[pen.teacherId][percent === 100 ? "full" : percent >= 70 ? "most" : "some"];

const calm = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** The worksheet has just been marked: a word from the teacher, and for a full mark confetti over the whole screen. */
export function WorksheetCheer({ percent, pen, onDone }: { percent: number; pen: RedPen; onDone: () => void }) {
  const full = percent === 100, canvas = useRef<HTMLCanvasElement>(null), done = useRef(onDone);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    const timers = [setTimeout(() => setLeaving(true), SHOWN_MS), setTimeout(() => done.current(), SHOWN_MS + LEAVING_MS)];
    return () => timers.forEach(clearTimeout);
  }, []);
  useEffect(() => full && canvas.current && !calm() ? runConfetti(canvas.current, CONFETTI) : undefined, [full]);
  return createPortal(
    <div className={`worksheet-cheer${full ? " is-full" : ""}${leaving ? " is-leaving" : ""}`} data-testid="worksheet-cheer" data-percent={percent} role="status">
      {full ? <canvas ref={canvas} data-testid="worksheet-confetti" aria-hidden="true" /> : null}
      <div style={{ color: pen.color }}>
        <TeacherSeal pen={pen} size={full ? 72 : 44} />
        <p><b>{getTeacher(pen.teacherId).name}{full ? ` · ${tr("{{v0}}分", { v0: percent })}` : null}</b>{cheerLine(pen, percent)}</p>
      </div>
    </div>, document.body);
}
