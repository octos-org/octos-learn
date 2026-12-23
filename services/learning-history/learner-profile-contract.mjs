import { HistoryValidationError } from "./event-contract.mjs";

/**
 * What an account says about its learner. The page and the service read the same lists, and so must anything that
 * filters by them. Identifiers are stored: never rename or reuse one, only add.
 */
export const CURRICULA = Object.freeze(["cn_mainland", "sg_moe", "us_ccss", "uk_national", "ib_international"]);
export const DEFAULT_CURRICULUM = "cn_mainland";

/** The year of school as the learner's own system counts it, and which half of that year. */
export const GRADES = Object.freeze(["kindergarten",
  "primary_1", "primary_2", "primary_3", "primary_4", "primary_5", "primary_6",
  "junior_1", "junior_2", "junior_3", "senior_1", "senior_2", "senior_3"]);
export const TERMS = Object.freeze(["autumn", "spring"]);
export const GRADE_TERMS = Object.freeze(GRADES.flatMap(grade => TERMS.map(term => `${grade}_${term}`)));

/**
 * The one list of skills a learner can mark as not learned yet. A question's prerequisites must be taken from it too:
 * filtering by two lists would let a question through without any error.
 */
export const SKILLS = Object.freeze(["multiplication", "division", "remainders", "parentheses", "fractions", "decimals", "negative_numbers", "equations"]);

export const CHALLENGE_STYLES = Object.freeze(["foundation", "thinking", "olympiad"]);
export const DEFAULT_CHALLENGE_STYLE = "thinking";
export const NOTES_LIMIT = 120;
export const AGE_RANGE = Object.freeze({ min: 3, max: 99 });

const FIELDS = ["region_curriculum", "grade_term", "age", "excluded_skills", "challenge_style", "notes"];
const invalid = message => { throw new HistoryValidationError(message); };
const oneOf = (list, value, message) => typeof value === "string" && list.includes(value) ? value : invalid(message);

/** The fields of a profile, checked: nothing unknown, nothing missing but `age` and `notes`, skills in the list's order. */
export function validateLearnerProfile(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || Object.keys(candidate).some(key => !FIELDS.includes(key))) invalid("Invalid learner profile");
  const { age, excluded_skills: skills, notes } = candidate;
  if (!Array.isArray(skills) || new Set(skills).size !== skills.length) invalid("Invalid excluded skills");
  skills.forEach(skill => oneOf(SKILLS, skill, "Unknown skill"));
  if (age !== undefined && !(Number.isSafeInteger(age) && age >= AGE_RANGE.min && age <= AGE_RANGE.max)) invalid("Invalid age");
  // One trimmed line, at most the limit in UTF-16 units, and never half of a character.
  if (notes !== undefined && (typeof notes !== "string" || !notes || notes !== notes.trim() || notes.length > NOTES_LIMIT || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(notes))) invalid("Invalid notes");
  return {
    region_curriculum: oneOf(CURRICULA, candidate.region_curriculum, "Unknown curriculum"),
    grade_term: oneOf(GRADE_TERMS, candidate.grade_term, "Unknown grade"),
    ...(age === undefined ? {} : { age }),
    excluded_skills: SKILLS.filter(skill => skills.includes(skill)),
    challenge_style: oneOf(CHALLENGE_STYLES, candidate.challenge_style, "Unknown challenge style"),
    ...(notes === undefined ? {} : { notes }),
  };
}
