export type Curriculum = "cn_mainland" | "sg_moe" | "us_ccss" | "uk_national" | "ib_international";
export type Grade = "kindergarten" | `primary_${1 | 2 | 3 | 4 | 5 | 6}` | `junior_${1 | 2 | 3}` | `senior_${1 | 2 | 3}`;
export type Term = "autumn" | "spring";
export type ChallengeStyle = "foundation" | "thinking" | "olympiad";
export interface LearnerProfileFields {
  region_curriculum: Curriculum;
  grade_term: `${Grade}_${Term}`;
  age?: number;
  challenge_style: ChallengeStyle;
  /** For friendlier examples only, never a filter. */
  notes?: string;
  /** What a new worksheet starts with, 0 to 20 warm-ups and 1 to 20 questions: see worksheet-request.mjs. */
  default_warmup_count?: number;
  default_question_count?: number;
}
export interface LearnerProfile extends LearnerProfileFields { owner: string; revision: number; updated_at: string }
export const CURRICULA: readonly Curriculum[];
export const DEFAULT_CURRICULUM: Curriculum;
export const GRADES: readonly Grade[];
export const TERMS: readonly Term[];
export const GRADE_TERMS: readonly `${Grade}_${Term}`[];
export const CHALLENGE_STYLES: readonly ChallengeStyle[];
export const DEFAULT_CHALLENGE_STYLE: ChallengeStyle;
export const NOTES_LIMIT: number;
export const AGE_RANGE: { readonly min: number; readonly max: number };
export function learnerProfileFields(value: object): Partial<LearnerProfileFields>;
export function storedLearnerProfile(json: string): LearnerProfileFields;
export function validateLearnerProfile(candidate: unknown): LearnerProfileFields;
