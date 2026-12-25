import { ArrowUpRight, Box, Crosshair, Eraser, Grid3x3, Highlighter, type LucideIcon, MousePointer2, MoveHorizontal, PenLine, Smile, Sparkles, TrendingUp } from "lucide-react";
import type { ActionKind } from "./card-script";

export const ICONS: Record<ActionKind, LucideIcon> = {
  insert: Grid3x3, point: Crosshair, line: TrendingUp, laser: MousePointer2, highlight: Highlighter, arrow: ArrowUpRight,
  drag: MoveHorizontal, rotate: Box, neat: Sparkles, hide: Eraser, write: PenLine, react: Smile,
};
