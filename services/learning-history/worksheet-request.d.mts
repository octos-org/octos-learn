export interface CountRange { readonly min: number; readonly max: number; readonly usual: number }
export type WorksheetStyle = "foundation" | "thinking" | "challenge";
export type WorksheetTopic = "intervals" | "queues" | "equalizing" | "patterns" | "substitution" | "reasoning" | "geometry";
export const WORKSHEET_BANK_ID: "cn-g2-spring-math";
export const WARM_UP_COUNT: CountRange;
export const QUESTION_COUNT: CountRange;
export function isCount(range: CountRange, value: unknown): value is number;
export const WORKSHEET_STYLES: readonly WorksheetStyle[];
export const WORKSHEET_MIXED: "mixed";
export const WORKSHEET_TOPICS: readonly WorksheetTopic[];
export type WorksheetMode = "drill" | "tower" | "review";
export const WORKSHEET_MODES: readonly WorksheetMode[];
export function isMode(value: unknown): value is WorksheetMode;
export const WORKSHEET_HIGH_SCORE: number;
export function scoreOf(right: number, total: number): number;
export const DRILL_COUNT: number;
export function isFloor(value: unknown): value is number;
export function isWorksheetDiagram(value: unknown): boolean;
export function describeWorksheetDiagram(value: unknown): string;
