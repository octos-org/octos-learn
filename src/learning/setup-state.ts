import { tr } from "@/i18n";
import { findProvider, isLessonCapable, isLocalModelFamily, isVertexFamily } from "@/settings/llm-providers";
import { createContext } from "react";
import type { Profile } from "@/settings/settings-api";

export const LearningModelContext = createContext(true);
/** Why lessons are unavailable, shown instead of the generic hint. */
export const LearningModelIssueContext = createContext<string | null>(null);
export const setupSkipKey = (id: string) => `octos-learn:setup-skipped:${id}`;
/**
 * A saved model whose credential is absent cannot even start the profile
 * runtime, so the lesson tool never runs to report it. `env_vars` values come
 * back masked; a non-empty entry means the credential is set.
 */
export function learningModelCredentialMissing(profile: Profile): boolean {
  const primary = profile.config.llm.primary;
  // Ollama, vLLM and local servers run without a key.
  if (isLocalModelFamily(primary.family_id)) return false;
  // A family this page does not list (a custom one, or Mistral and Perplexity saved before they were
  // removed) takes Octos's default key name for it, {FAMILY}_API_KEY.
  const envName = primary.route?.api_key_env?.trim() || listedProvider(primary.family_id)?.envKey
    || `${primary.family_id.trim().toUpperCase()}_API_KEY`;
  return !profile.config.env_vars?.[envName]?.trim();
}
/** The settings entry for a family, under any name Octos also accepts for Gemini or Vertex. */
function listedProvider(familyId: string) {
  const family = familyId.trim().toLowerCase();
  return findProvider(family === "gemini" ? "google" : isVertexFamily(family) ? "vertex" : family);
}
/**
 * A family this page does not list has no default endpoint here: Octos sends its requests only to the
 * profile's own base URL (it no longer falls back to OpenAI's).
 */
export function learningModelBaseUrlMissing(profile: Profile): boolean {
  const primary = profile.config.llm.primary;
  return !isLocalModelFamily(primary.family_id) && !listedProvider(primary.family_id) && !primary.route?.base_url?.trim();
}
export function hasLearningModel(profile: Profile): boolean {
  return Boolean(
    isLessonCapable(profile.config.llm.primary.family_id, import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true") &&
      profile.config.llm.primary.model_id.trim() &&
      !learningModelBaseUrlMissing(profile) &&
      !learningModelCredentialMissing(profile),
  );
}
export function learningModelIssue(profile: Profile): string | null {
  if (hasLearningModel(profile)) return null;
  const primary = profile.config.llm.primary;
  const capable = isLessonCapable(primary.family_id, import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true");
  if (capable && primary.model_id.trim() && learningModelBaseUrlMissing(profile)) {
    return tr("请在设置中填写 {{v0}} 的 Base URL，笔迹和已有课程仍可使用。", { v0: primary.family_id });
  }
  if (capable && primary.model_id.trim() && learningModelCredentialMissing(profile)) {
    const provider = listedProvider(primary.family_id);
    const credential = provider?.credentialKind === "json" ? tr("凭据") : "API Key";
    return tr("请在设置中填写你的 {{v0}} {{v1}}，笔迹和已有课程仍可使用。", { v0: provider?.name ?? primary.family_id, v1: credential });
  }
  return null;
}
export function needsLearningSetup(profile: Profile): boolean {
  try {
    return localStorage.getItem(setupSkipKey(profile.id)) !== "yes";
  } catch {
    return true;
  }
}
