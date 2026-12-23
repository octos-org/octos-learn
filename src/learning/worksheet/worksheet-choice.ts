import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { quizChoice, type QuizChoice } from "./worksheet-entry";

/** What this account chose last on this device, with the profile's question style at that time. */
const key = (owner: string) => `octos-learn-worksheet-choice:v1:${owner}`;

/** A quiz in the profile's style. The hardest style has no questions yet, so it gets the one below. */
const styleOf = (profile: LearnerProfileFields | null) => profile?.challenge_style === "foundation" ? "foundation" as const : "thinking" as const;

/** The style as the profile has it, not as it is mapped here: changing it is news also when the questions stay the same. */
const profileStyle = (profile: LearnerProfileFields | null) => profile?.challenge_style ?? null;

/** The last choice, unless the profile's style was changed since: then the new style is what the learner wants. */
export function rememberedChoice(owner: string | null, profile: LearnerProfileFields | null, storage: Storage = localStorage): QuizChoice {
  const usual: QuizChoice = { size: 5, style: styleOf(profile), topic: "mixed", warm_up: true };
  if (!owner) return usual;
  try {
    const stored = JSON.parse(storage.getItem(key(owner)) ?? "null") as { size?: unknown; style?: unknown; topic?: unknown; warm_up?: unknown; profile_style?: unknown } | null;
    const choice = stored ? quizChoice(stored) : undefined;
    // Only the short quiz is offered for now.
    return choice ? { ...choice, size: 5, style: stored?.profile_style === profileStyle(profile) ? choice.style : usual.style } : usual;
  } catch { return usual; }
}
export function rememberChoice(owner: string | null, profile: LearnerProfileFields | null, choice: QuizChoice, storage: Storage = localStorage): void {
  if (!owner) return;
  try { storage.setItem(key(owner), JSON.stringify({ ...choice, profile_style: profileStyle(profile) })); } catch { /* Next time starts from the profile again. */ }
}
