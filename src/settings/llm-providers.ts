import { localizedCatalog } from "@/i18n";
export interface LlmProvider {
  id: string;
  name: string;
  envKey: string;
  defaultBaseUrl?: string;
  models: { id: string; name: string }[];
  /**
   * How the credential is entered. `"apiKey"` (default) is a single-line key
   * set in the Environment Variables editor. `"json"` is a multi-line blob
   * (e.g. a Vertex service-account JSON) entered inline and stored in the OS
   * keychain by the backend.
   */
  credentialKind?: "apiKey" | "json";
}

export const LLM_PROVIDERS: LlmProvider[] = localizedCatalog([
  {
    id: "openai",
    name: "OpenAI",
    envKey: "OPENAI_API_KEY",
    models: [
      { id: "gpt-5", name: "GPT-5" },
      { id: "gpt-5.3-codex", name: "GPT-5.3 Codex" },
      { id: "gpt-5.1-codex", name: "GPT-5.1 Codex" },
      { id: "gpt-4o", name: "GPT-4o" },
      { id: "gpt-4o-mini", name: "GPT-4o Mini" },
    ],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    envKey: "ANTHROPIC_API_KEY",
    models: [
      { id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4" },
      { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    envKey: "DEEPSEEK_API_KEY",
    models: [
      { id: "deepseek-v3.2", name: "DeepSeek V3.2" },
      { id: "deepseek-chat", name: "DeepSeek Chat" },
      { id: "deepseek-r1", name: "DeepSeek R1" },
    ],
  },
  {
    id: "google",
    name: "Google Gemini",
    envKey: "GEMINI_API_KEY",
    models: [
      { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash（推荐）" },
      { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro" },
      { id: "gemini-3-flash-preview", name: "Gemini 3 Flash" },
    ],
  },
  {
    id: "vertex",
    name: "Google Vertex AI",
    envKey: "VERTEX_SA_JSON",
    credentialKind: "json",
    models: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro" },
    ],
  },
  {
    id: "groq",
    name: "Groq",
    envKey: "GROQ_API_KEY",
    models: [{ id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B" }],
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    envKey: "",
    defaultBaseUrl: "http://localhost:11434/v1",
    models: [],
  },
  { id: "dashscope", name: "DashScope", envKey: "DASHSCOPE_API_KEY", models: [] },
  { id: "nvidia", name: "NVIDIA", envKey: "NVIDIA_API_KEY", models: [] },
  {
    id: "minimax",
    name: "MiniMax",
    envKey: "MINIMAX_API_KEY",
    models: [
      { id: "MiniMax-M2.7", name: "MiniMax M2.7" },
      { id: "MiniMax-M2.5", name: "MiniMax M2.5" },
    ],
  },
  { id: "zhipu", name: "Zhipu (GLM)", envKey: "ZHIPU_API_KEY", models: [] },
  { id: "zai", name: "Z.ai (GLM)", envKey: "ZAI_API_KEY", models: [] },
  {
    id: "moonshot",
    name: "Moonshot",
    envKey: "MOONSHOT_API_KEY",
    defaultBaseUrl: "https://api.moonshot.cn/v1",
    models: [],
  },
  { id: "openrouter", name: "OpenRouter", envKey: "OPENROUTER_API_KEY", models: [] },
  {
    id: "vllm",
    name: "vLLM",
    envKey: "VLLM_API_KEY",
    defaultBaseUrl: "http://localhost:8000/v1",
    models: [],
  },
  { id: "__custom_family__", name: "Custom Provider", envKey: "", models: [] },
]);

/**
 * Public Linux hosts cannot persist Vertex service-account JSON with the
 * current macOS Keychain-backed implementation. Keep local/macOS behavior
 * unchanged while removing the unusable choice from that deployment build.
 */
export function providersForDeployment(publicLinux: boolean): LlmProvider[] {
  return publicLinux
    ? LLM_PROVIDERS.filter((provider) => !isVertexFamily(provider.id))
    : LLM_PROVIDERS;
}

/** Find provider by ID, falling back to custom */
export function findProvider(id: string): LlmProvider | undefined {
  return LLM_PROVIDERS.find((p) => p.id === id);
}

/** Whether this provider should show a base URL field */
export function showsBaseUrl(provider: LlmProvider): boolean {
  return (
    provider.id === "ollama" ||
    provider.id === "vllm" ||
    provider.id === "moonshot" ||
    provider.id === "__custom_family__"
  );
}

/** Whether this provider's credential is a multi-line JSON blob (entered inline). */
export function usesJsonCredential(provider: LlmProvider | undefined): boolean {
  return provider?.credentialKind === "json";
}

/**
 * Build the env_vars patch for a JSON-credential provider. Returns the full
 * existing map with the credential overlaid (so the backend's masked-value
 * merge preserves other keys), or `undefined` when nothing should change
 * (non-JSON provider, or a blank input meaning "keep what's stored").
 */
export function buildCredentialEnvPatch(
  provider: LlmProvider | undefined,
  existing: Record<string, string>,
  credentialInput: string,
): Record<string, string> | undefined {
  if (!usesJsonCredential(provider)) return undefined;
  const value = credentialInput.trim();
  if (!value) return undefined;
  return { ...existing, [provider!.envKey]: value };
}

/**
 * Lessons use the profile's own model and key. Learning Coach calls Gemini and
 * Vertex natively and every other provider through its OpenAI-compatible
 * route; these families speak neither.
 */
export const LESSON_UNSUPPORTED_FAMILIES = ["anthropic"] as const;
/**
 * Model servers on the user's own machine. They run without a key; a public
 * server cannot reach them (Learning Coach refuses them there).
 */
export const LOCAL_MODEL_FAMILIES = ["ollama", "vllm", "local"] as const;
export function isLocalModelFamily(familyId: string): boolean {
  const family = familyId.trim().toLowerCase();
  return LOCAL_MODEL_FAMILIES.some((candidate) => candidate === family);
}
/** Vertex under any name Octos and Learning Coach accept for it. */
export const VERTEX_FAMILY_NAMES = ["vertex", "vertex-ai", "vertexai"] as const;
export function isVertexFamily(familyId: string): boolean {
  const family = familyId.trim().toLowerCase();
  return VERTEX_FAMILY_NAMES.some((candidate) => candidate === family);
}
export function isLessonCapable(familyId: string, publicLinux: boolean): boolean {
  const family = familyId.trim().toLowerCase();
  if (!family) return false;
  if (isVertexFamily(family) || isLocalModelFamily(family)) return !publicLinux;
  return !LESSON_UNSUPPORTED_FAMILIES.some((candidate) => candidate === family);
}

/**
 * Models that passed Learning Coach's provider qualification suite
 * (learning-coach docs/PROVIDER_QUALIFICATION.md). Other models run, untested.
 */
export const LESSON_TESTED_MODELS: ReadonlyArray<{ family: string; model: string }> = [
  { family: "google", model: "gemini-3.6-flash" },
  { family: "dashscope", model: "qwen3.8-flash" },
];
export function isLessonModelTested(familyId: string, modelId: string): boolean {
  const normalized = familyId.trim().toLowerCase();
  const family = normalized === "gemini" ? "google" : normalized;
  return LESSON_TESTED_MODELS.some((tested) => tested.family === family && tested.model === modelId.trim());
}
