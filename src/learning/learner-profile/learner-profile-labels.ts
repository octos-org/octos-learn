import { getLocale, tr } from "@/i18n";
import { cutText } from "../clip-text";
import { NOTES_LIMIT, type ChallengeStyle, type Curriculum, type Grade, type LearnerProfileFields, type SkillId, type Term } from "../../../services/learning-history/learner-profile-contract.mjs";

export const curriculumLabel = (id: Curriculum): string => ({
  cn_mainland: tr("中国大陆"), sg_moe: tr("新加坡（MOE）"), us_ccss: tr("美国（Common Core）"), uk_national: tr("英国（National Curriculum）"), ib_international: tr("国际课程（IB）"),
})[id];
export const termLabel = (id: Term): string => id === "autumn" ? tr("上学期") : tr("下学期");
export const skillLabel = (id: SkillId): string => ({
  multiplication: tr("乘法"), division: tr("除法"), remainders: tr("有余数的除法"), parentheses: tr("带括号的算式"),
  fractions: tr("分数"), decimals: tr("小数"), negative_numbers: tr("负数"), equations: tr("方程"),
})[id];
export const styleLabel = (id: ChallengeStyle): string => ({ foundation: tr("夯实基础"), thinking: tr("思维进阶"), olympiad: tr("竞赛探索") })[id];
export const styleHint = (id: ChallengeStyle): string => ({
  foundation: tr("一步一步，把学过的练扎实"), thinking: tr("题目不难算，要多想一步"), olympiad: tr("有挑战的题，慢慢琢磨"),
})[id];

const FIRST_YEAR = { primary: 1, junior: 7, senior: 10 };
/** A year of school, named the way the learner's own system names it. */
export function gradeLabel(curriculum: Curriculum, grade: Grade): string {
  if (grade === "kindergarten") return curriculum === "uk_national" ? tr("学前班（Reception）") : tr("幼儿园");
  const [stage, number] = grade.split("_") as ["primary" | "junior" | "senior", string];
  const inStage = Number(number), year = FIRST_YEAR[stage] + inStage - 1;
  if (curriculum === "uk_national") return tr("Year {{v0}}", { v0: year });
  if (curriculum === "us_ccss" || curriculum === "ib_international") return tr("{{v0}} 年级（Grade）", { v0: year });
  if (curriculum === "sg_moe") return stage === "primary" ? tr("小学 {{v0}} 年级", { v0: inStage }) : year <= 10 ? tr("中学 {{v0}} 年级", { v0: year - 6 }) : tr("初级学院 {{v0}} 年级", { v0: year - 10 });
  return [tr("小学一年级"), tr("小学二年级"), tr("小学三年级"), tr("小学四年级"), tr("小学五年级"), tr("小学六年级"),
    tr("初一"), tr("初二"), tr("初三"), tr("高一"), tr("高二"), tr("高三")][year - 1]!;
}

export function splitGradeTerm(value: LearnerProfileFields["grade_term"]): { grade: Grade; term: Term } {
  const at = value.lastIndexOf("_");
  return { grade: value.slice(0, at) as Grade, term: value.slice(at + 1) as Term };
}

/** As it is saved: one line within the limit, ending on a whole character. Undefined when nothing is left. */
export const cleanNotes = (text: string): string | undefined =>
  cutText(text.replace(/[\s\p{Cc}]+/gu, " ").replace(/\p{Cs}/gu, "").trim(), NOTES_LIMIT).trim() || undefined;

/** One short paragraph for the teacher, about 60 to 100 characters in Chinese before the notes. */
export function learnerProfileHeader(profile: LearnerProfileFields): string {
  const { grade, term } = splitGradeTerm(profile.grade_term);
  const about = { v0: gradeLabel(profile.region_curriculum, grade), v1: termLabel(term), v2: curriculumLabel(profile.region_curriculum) };
  return [
    profile.age === undefined ? tr("【学生档案】{{v0}}{{v1}}，{{v2}}课程。", about) : tr("【学生档案】{{v0}}{{v1}}，{{v2}}课程，{{v3}} 岁。", { ...about, v3: profile.age }),
    profile.excluded_skills.length ? tr("还没学：{{v0}}；除非学生主动问，讲解不要用到。", { v0: profile.excluded_skills.map(skillLabel).join(getLocale() === "zh-CN" ? "、" : ", ") }) : "",
    tr("题目风格：{{v0}}。", { v0: styleLabel(profile.challenge_style) }),
    profile.notes ? tr("兴趣（只用来举例）：{{v0}}", { v0: profile.notes }) : "",
  ].join("");
}
