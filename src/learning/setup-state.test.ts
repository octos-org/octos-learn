import { tr } from "@/i18n";
import { afterEach, expect, it, vi } from "vitest";
import { normalizeProfile } from "@/settings/settings-api";
import { hasLearningModel, learningModelIssue } from "./setup-state";
import { findProvider, isLessonCapable, isLessonModelTested } from "@/settings/llm-providers";

afterEach(() => vi.unstubAllEnvs());
it("permits every provider Learning Coach can call, and limits Vertex and local servers to local deployments", () => {
  for (const family of ["google", "gemini", "openai", "dashscope", "deepseek", "openrouter", "my-gateway"]) {
    expect(isLessonCapable(family, true)).toBe(true);
  }
  for (const family of ["vertex", "vertex-ai", "VertexAI", "ollama", "vllm", "local", " Ollama "]) {
    expect(isLessonCapable(family, true)).toBe(false);
    expect(isLessonCapable(family, false)).toBe(true);
  }
  for (const family of ["anthropic", ""]) expect(isLessonCapable(family, false)).toBe(false);
  expect(findProvider("google")?.models[0].id).toBe("gemini-3.6-flash");
  // Octos registers no Mistral or Perplexity chat provider; a saved one opens as a custom family with its base URL.
  expect(findProvider("mistral")).toBeUndefined();
  expect(findProvider("perplexity")).toBeUndefined();
  // Octos and Learning Coach append /chat/completions to the base URL.
  expect(findProvider("ollama")?.defaultBaseUrl).toBe("http://localhost:11434/v1");
  expect(findProvider("vllm")?.defaultBaseUrl).toBe("http://localhost:8000/v1");
});
it("a local server needs no key on a local deployment, and is no lesson model on a public one", () => {
  for (const family of ["vllm", "ollama", "local"]) {
    const p = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: family, model_id: "qwen3" } } } });
    vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "false");
    expect(hasLearningModel(p)).toBe(true);
    expect(learningModelIssue(p)).toBeNull();
    vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "true");
    expect(hasLearningModel(p)).toBe(false);
  }
});
it("knows which models passed the lesson suite", () => {
  expect(isLessonModelTested("google", "gemini-3.6-flash")).toBe(true);
  expect(isLessonModelTested("gemini", "gemini-3.6-flash")).toBe(true);
  expect(isLessonModelTested("dashscope", "qwen3.8-flash")).toBe(true);
  expect(isLessonModelTested("dashscope", "qwen-plus")).toBe(false);
  expect(isLessonModelTested("openai", "gpt-5")).toBe(false);
});
it("requires a course-capable saved model without rewriting unsupported profiles", () => {
  vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "true");
  for (const family of ["google", "openai", "vertex", "anthropic"]) {
    const p = normalizeProfile({ id: "p", config: {
      llm: { primary: { family_id: family, model_id: "saved-model" } },
      env_vars: { GEMINI_API_KEY: "AI***xy", OPENAI_API_KEY: "sk***xy", VERTEX_SA_JSON: "***", ANTHROPIC_API_KEY: "sk***xy" },
    } });
    expect(hasLearningModel(p)).toBe(family === "google" || family === "openai");
    expect(p.config.llm.primary.family_id).toBe(family);
  }
});
it("treats a saved Gemini model without its key as unavailable and says why", () => {
  vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "true");
  const missing = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "google", model_id: "gemini-3.6-flash" } } } });
  expect(hasLearningModel(missing)).toBe(false);
  expect(learningModelIssue(missing)).toBe("请在设置中填写你的 Google Gemini API Key，笔迹和已有课程仍可使用。");
  const customName = normalizeProfile({ id: "p", config: {
    llm: { primary: { family_id: "google", model_id: "gemini-3.6-flash", route: { api_key_env: "MY_GEMINI" } } },
    env_vars: { MY_GEMINI: "AI***xy" },
  } });
  expect(hasLearningModel(customName)).toBe(true);
  expect(learningModelIssue(customName)).toBeNull();
  const unsupported = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "anthropic", model_id: "claude-haiku-4-5" } } } });
  expect(learningModelIssue(unsupported)).toBeNull();
  const openAiWithoutKey = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "openai", model_id: "gpt-5" } } } });
  expect(learningModelIssue(openAiWithoutKey)).toBe(tr("请在设置中填写你的 {{v0}} {{v1}}，笔迹和已有课程仍可使用。", { v0: "OpenAI", v1: "API Key" }));
});
it("an unlisted family runs lessons only as custom, with its base URL and CUSTOM_API_KEY", () => {
  vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "true");
  const saved = (family_id: string, route: Record<string, string> | undefined, env_vars: Record<string, string>) =>
    normalizeProfile({ id: "p", config: { llm: { primary: { family_id, model_id: "saved-model", ...(route ? { route } : {}) } }, env_vars } });
  const unrunnable = (family: string) => tr("{{v0}} 无法用于课程。请在设置中选择列出的模型服务，或选择 Custom Provider 并将自定义供应商 ID 填为 custom，再在“个人资料 → 环境变量”中添加 CUSTOM_API_KEY。笔迹和已有课程仍可使用。", { v0: family });
  // Mistral and Perplexity saved before they left the list: Octos does not run either name, URL and key or not.
  const mistralUrl = { api_key_env: "MISTRAL_API_KEY", base_url: "https://api.mistral.ai/v1" };
  for (const mistral of [saved("mistral", { api_key_env: "MISTRAL_API_KEY" }, { MISTRAL_API_KEY: "sk***xy" }), saved("mistral", mistralUrl, { MISTRAL_API_KEY: "sk***xy" })]) {
    expect(hasLearningModel(mistral)).toBe(false);
    expect(learningModelIssue(mistral)).toBe(unrunnable("mistral"));
  }
  const perplexity = saved("perplexity", { base_url: "https://api.perplexity.ai" }, { PERPLEXITY_API_KEY: "pp***xy" });
  expect(hasLearningModel(perplexity)).toBe(false);
  expect(learningModelIssue(perplexity)).toBe(unrunnable("perplexity"));
  // A name typed into Custom Provider other than custom, and a family only Octos lists: no exemption.
  expect(learningModelIssue(saved("my-gateway", { base_url: "https://gw.example.com/v1" }, { MY_GATEWAY_API_KEY: "k***y" }))).toBe(unrunnable("my-gateway"));
  expect(hasLearningModel(saved("qwen", undefined, { DASHSCOPE_API_KEY: "sk***xy" }))).toBe(false);
  // custom: the base URL and Octos's default key name for it.
  const customUrl = { base_url: "https://models.example.com/v1" };
  expect(hasLearningModel(saved("custom", customUrl, { CUSTOM_API_KEY: "sk***xy" }))).toBe(true);
  expect(hasLearningModel(saved("custom", undefined, { CUSTOM_API_KEY: "sk***xy" }))).toBe(false);
  expect(learningModelIssue(saved("custom", undefined, { CUSTOM_API_KEY: "sk***xy" }))).toBe(tr("请在设置中填写 {{v0}} 的 Base URL，笔迹和已有课程仍可使用。", { v0: "custom" }));
  // A custom profile with no key is told the variable and where it goes: CUSTOM_API_KEY, or its route's own name.
  const missingKey = (name: string) => tr("请在“个人资料 → 环境变量”中添加 {{v0}}（custom 模型服务的 API Key），笔迹和已有课程仍可使用。", { v0: name });
  expect(learningModelIssue(saved("custom", customUrl, {}))).toBe(missingKey("CUSTOM_API_KEY"));
  expect(learningModelIssue(saved("custom", { ...customUrl, api_key_env: "ARK_API_KEY" }, { CUSTOM_API_KEY: "sk***xy" }))).toBe(missingKey("ARK_API_KEY"));
  expect(hasLearningModel(saved("custom", { ...customUrl, api_key_env: "ARK_API_KEY" }, { ARK_API_KEY: "ak***yz" }))).toBe(true);
  expect(hasLearningModel(saved("custom", customUrl, {}))).toBe(false);
  // A custom route that names its own key (Volcengine Ark) uses that name.
  expect(hasLearningModel(saved("custom", { ...customUrl, api_key_env: "ARK_API_KEY" }, { ARK_API_KEY: "ak***xy" }))).toBe(true);
  // Gemini under Octos's name is the listed Google entry: its default endpoint, its key.
  expect(hasLearningModel(saved("gemini", undefined, { GEMINI_API_KEY: "AI***xy" }))).toBe(true);
  expect(hasLearningModel(saved("gemini", undefined, {}))).toBe(false);
  vi.stubEnv("VITE_PUBLIC_DEPLOYMENT", "false");
  expect(hasLearningModel(saved("vertex-ai", undefined, { VERTEX_SA_JSON: "***" }))).toBe(true);
});
