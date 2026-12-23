import { HistoryValidationError } from "./event-contract.mjs";
import { QUESTION_COUNT, WARM_UP_COUNT, isCount } from "./worksheet-request.mjs";

/**
 * What an account says about its learner. The page and the service read the same lists. Identifiers are stored: never rename or reuse one, only add.
 */
export const CURRICULA = Object.freeze(["cn_mainland", "sg_moe", "us_ccss", "uk_national", "ib_international"]);
export const DEFAULT_CURRICULUM = "cn_mainland";

/** The year of school as the learner's own system counts it, and which half of that year. */
export const GRADES = Object.freeze(["kindergarten",
  "primary_1", "primary_2", "primary_3", "primary_4", "primary_5", "primary_6",
  "junior_1", "junior_2", "junior_3", "senior_1", "senior_2", "senior_3"]);
export const TERMS = Object.freeze(["autumn", "spring"]);
export const GRADE_TERMS = Object.freeze(GRADES.flatMap(grade => TERMS.map(term => `${grade}_${term}`)));

export const CHALLENGE_STYLES = Object.freeze(["foundation", "thinking", "olympiad"]);
export const DEFAULT_CHALLENGE_STYLE = "thinking";
export const NOTES_LIMIT = 120;
export const AGE_RANGE = Object.freeze({ min: 3, max: 99 });

const FIELDS = ["region_curriculum", "grade_term", "age", "challenge_style", "notes", "default_warmup_count", "default_question_count"];
/** The fields of a profile that are set, and nothing else the value may carry. */
export const learnerProfileFields = value => Object.fromEntries(FIELDS.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
/** What is stored, without anything an earlier version kept that is no longer part of a profile. */
export const storedLearnerProfile = json => learnerProfileFields(JSON.parse(json));
const invalid = message => { throw new HistoryValidationError(message); };
const oneOf = (list, value, message) => typeof value === "string" && list.includes(value) ? value : invalid(message);

/** The fields of a profile, checked: nothing unknown, nothing missing but `age`, `notes` and the two counts. */
export function validateLearnerProfile(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || Object.keys(candidate).some(key => !FIELDS.includes(key))) invalid("Invalid learner profile");
  const { age, notes, default_warmup_count: warmUps, default_question_count: questions } = candidate;
  if (age !== undefined && !(Number.isSafeInteger(age) && age >= AGE_RANGE.min && age <= AGE_RANGE.max)) invalid("Invalid age");
  if (warmUps !== undefined && !isCount(WARM_UP_COUNT, warmUps)) invalid("Invalid warm-up count");
  if (questions !== undefined && !isCount(QUESTION_COUNT, questions)) invalid("Invalid question count");
  // One trimmed line, at most the limit in UTF-16 units, and never half of a character.
  if (notes !== undefined && (typeof notes !== "string" || !notes || notes !== notes.trim() || notes.length > NOTES_LIMIT || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(notes))) invalid("Invalid notes");
  return {
    region_curriculum: oneOf(CURRICULA, candidate.region_curriculum, "Unknown curriculum"),
    grade_term: oneOf(GRADE_TERMS, candidate.grade_term, "Unknown grade"),
    ...(age === undefined ? {} : { age }),
    challenge_style: oneOf(CHALLENGE_STYLES, candidate.challenge_style, "Unknown challenge style"),
    ...(notes === undefined ? {} : { notes }),
    ...(warmUps === undefined ? {} : { default_warmup_count: warmUps }),
    ...(questions === undefined ? {} : { default_question_count: questions }),
  };
}
