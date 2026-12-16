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
  return !profile.config.env_vars?.[learningModelKeyName(profile)]?.trim();
}
/** The variable a profile's model key is read from: its route's own name, else the provider's (`custom`: CUSTOM_API_KEY). */
function learningModelKeyName(profile: Profile): string {
  const primary = profile.config.llm.primary;
  return primary.route?.api_key_env?.trim() || listedProvider(primary.family_id)?.envKey
    || `${primary.family_id.trim().toUpperCase()}_API_KEY`;
}
/** The settings entry for a family, under any name Octos also accepts for Gemini or Vertex. */
function listedProvider(familyId: string) {
  const family = familyId.trim().toLowerCase();
  return findProvider(family === "gemini" ? "google" : isVertexFamily(family) ? "vertex" : family);
}
/**
 * Octos runs a family it does not register only under the name `custom` (as an OpenAI-compatible endpoint); any
 * other unlisted name (Mistral or Perplexity saved before they left this page, a name typed into Custom Provider)
 * fails to start the profile's model.
 */
export function isUnrunnableFamily(familyId: string): boolean {
  return Boolean(familyId.trim()) && !isLocalModelFamily(familyId) && !listedProvider(familyId) && familyId !== "custom";
}
export function learningModelFamilyUnrunnable(profile: Profile): boolean {
  return isUnrunnableFamily(profile.config.llm.primary.family_id);
}
/** A custom provider has no default endpoint: Octos sends its requests only to the profile's own base URL. */
export function learningModelBaseUrlMissing(profile: Profile): boolean {
  const primary = profile.config.llm.primary;
  return primary.family_id === "custom" && !primary.route?.base_url?.trim();
}
export function hasLearningModel(profile: Profile): boolean {
  return Boolean(
    isLessonCapable(profile.config.llm.primary.family_id, import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true") &&
      profile.config.llm.primary.model_id.trim() &&
      !learningModelFamilyUnrunnable(profile) &&
      !learningModelBaseUrlMissing(profile) &&
      !learningModelCredentialMissing(profile),
  );
}
export function learningModelIssue(profile: Profile): string | null {
  if (hasLearningModel(profile)) return null;
  const primary = profile.config.llm.primary;
  const capable = isLessonCapable(primary.family_id, import.meta.env.VITE_PUBLIC_DEPLOYMENT === "true");
  if (capable && primary.model_id.trim() && learningModelFamilyUnrunnable(profile)) {
    return tr("{{v0}} 无法用于课程。请在设置中选择列出的模型服务，或选择 Custom Provider 并将自定义供应商 ID 填为 custom，再在“个人资料 → 环境变量”中添加 CUSTOM_API_KEY。笔迹和已有课程仍可使用。", { v0: primary.family_id });
  }
  if (capable && primary.model_id.trim() && learningModelBaseUrlMissing(profile)) {
    return tr("请在设置中填写 {{v0}} 的 Base URL，笔迹和已有课程仍可使用。", { v0: primary.family_id });
  }
  if (capable && primary.model_id.trim() && learningModelCredentialMissing(profile)) {
    if (primary.family_id === "custom") {
      return tr("请在“个人资料 → 环境变量”中添加 {{v0}}（custom 模型服务的 API Key），笔迹和已有课程仍可使用。", { v0: learningModelKeyName(profile) });
    }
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
