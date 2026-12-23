import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { QUESTION_COUNT, WARM_UP_COUNT } from "../../../services/learning-history/worksheet-request.mjs";
import { styleAndTopic, type QuizChoice } from "./worksheet-entry";

/** The style and topic this account chose last on this device, with the profile's question style at that time. */
const key = (owner: string) => `octos-learn-worksheet-choice:v1:${owner}`;

/** A quiz in the profile's style. The hardest style has no questions yet, so it gets the one below. */
const styleOf = (profile: LearnerProfileFields | null) => profile?.challenge_style === "foundation" ? "foundation" as const : "thinking" as const;

/** The style as the profile has it, not as it is mapped here: changing it is news also when the questions stay the same. */
const profileStyle = (profile: LearnerProfileFields | null) => profile?.challenge_style ?? null;

/**
 * What the panel starts from. The two counts are the profile's: another number there is for one sheet only. Style and
 * topic are the last choice, unless the profile's style was changed since: then that is what the learner wants.
 */
export function rememberedChoice(owner: string | null, profile: LearnerProfileFields | null, storage: Storage = localStorage): QuizChoice {
  const usual: QuizChoice = { style: styleOf(profile), topic: "mixed", question_count: profile?.default_question_count ?? QUESTION_COUNT.usual, warmup_count: profile?.default_warmup_count ?? WARM_UP_COUNT.usual };
  if (!owner) return usual;
  try {
    const stored = JSON.parse(storage.getItem(key(owner)) ?? "null") as { style?: unknown; topic?: unknown; profile_style?: unknown } | null;
    const choice = stored ? styleAndTopic(stored) : undefined;
    return choice ? { ...usual, topic: choice.topic, style: stored?.profile_style === profileStyle(profile) ? choice.style : usual.style } : usual;
  } catch { return usual; }
}
export function rememberChoice(owner: string | null, profile: LearnerProfileFields | null, choice: QuizChoice, storage: Storage = localStorage): void {
  if (!owner) return;
  try { storage.setItem(key(owner), JSON.stringify({ style: choice.style, topic: choice.topic, profile_style: profileStyle(profile) })); } catch { /* Next time starts from the profile again. */ }
}
