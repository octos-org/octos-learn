import { tr } from "@/i18n";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LlmTab } from "./llm-tab";
import { normalizeProfile } from "./settings-api";

const mocks = vi.hoisted(() => ({ save: vi.fn(), models: vi.fn(async () => []), request: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/api/client", async (original) => ({ ...await original<typeof import("@/api/client")>(), request: mocks.request }));
vi.mock("./settings-api", async (original) => ({
  ...await original<typeof import("./settings-api")>(),
  updateMyProfileConfig: mocks.save,
  fetchProviderModels: mocks.models,
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("keeps an unsupported saved selection and explains course support", async () => {
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "anthropic", model_id: "claude-haiku-4-5" } } } });
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  expect(screen.getByText(tr("暂不支持课程生成"))).toBeTruthy();
  expect(screen.getByDisplayValue("Claude Haiku 4.5")).toBeTruthy();
  await waitFor(() => expect(mocks.models).toHaveBeenCalled());
  expect(mocks.save).not.toHaveBeenCalled();
});

it("allows lessons on the user's own provider, saying when the model has not been tested", async () => {
  const untested = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "openai", model_id: "gpt-5" } } } });
  render(<LlmTab profile={untested} onProfileUpdated={vi.fn()} />);
  expect(screen.getByText(tr("可用于课程生成"))).toBeTruthy();
  expect(screen.getByText(tr("该模型尚未经过课程测试，课程可能生成失败或质量较差"))).toBeTruthy();
  await waitFor(() => expect(mocks.models).toHaveBeenCalled());
  cleanup();
  const tested = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "dashscope", model_id: "qwen3.8-flash" } } } });
  render(<LlmTab profile={tested} onProfileUpdated={vi.fn()} />);
  expect(screen.getByText(tr("可用于课程生成"))).toBeTruthy();
  expect(screen.queryByText(tr("该模型尚未经过课程测试，课程可能生成失败或质量较差"))).toBeNull();
});

it("recommends the tuned model without replacing an older saved Gemini model", async () => {
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "google", model_id: "gemini-3-flash-preview" } } } });
  mocks.save.mockImplementation(async (p, config) => ({ ...p, config: { ...p.config, ...config } }));
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  expect(screen.getByText(tr("可用于课程生成"))).toBeTruthy();
  expect(screen.getByText(tr("课程已针对 Gemini 3.6 Flash 调优，推荐选择该模型"))).toBeTruthy();
  const selector = screen.getByDisplayValue("Gemini 3 Flash");
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.change(selector, { target: { value: "gemini-3.6-flash" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  expect(await screen.findByText(tr("已保存，下一次生成课程时生效"))).toBeTruthy();
  expect(mocks.save.mock.calls[0][1].llm.primary.model_id).toBe("gemini-3.6-flash");
});

it("a Custom Provider ID other than custom is not offered for lessons; custom is", async () => {
  const route = { base_url: "https://api.mistral.ai/v1" };
  const mistral = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "mistral", model_id: "m1", route } }, env_vars: { MISTRAL_API_KEY: "sk***xy" } } });
  render(<LlmTab profile={mistral} onProfileUpdated={vi.fn()} />);
  expect(screen.getByText(tr("暂不支持课程生成"))).toBeTruthy();
  expect(screen.getByText(tr("自定义服务商的 ID 须为 custom 才能使用，并在“个人资料 → 环境变量”中添加 CUSTOM_API_KEY。"))).toBeTruthy();
  fireEvent.change(screen.getByDisplayValue("mistral"), { target: { value: "custom" } });
  expect(screen.getByText(tr("可用于课程生成"))).toBeTruthy();
  expect(screen.queryByText(tr("自定义服务商的 ID 须为 custom 才能使用，并在“个人资料 → 环境变量”中添加 CUSTOM_API_KEY。"))).toBeNull();
});

it("tests a custom provider with its saved CUSTOM_API_KEY, not a placeholder key", async () => {
  const route = { base_url: "https://models.example.com/v1" };
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "custom", model_id: "m1", route } }, env_vars: { CUSTOM_API_KEY: "sk***xy" } } });
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: tr("Test Connection") }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalled());
  const [path, init] = mocks.request.mock.calls[0] as unknown as [string, { body: string }];
  expect(path).toBe("/api/my/test-provider");
  expect(JSON.parse(init.body)).toEqual({ provider: "custom", model: "m1", api_key_env: "CUSTOM_API_KEY", base_url: route.base_url, profile_id: "p" });
});

it("keeps a custom provider's own key name (ARK_API_KEY) when testing and saving", async () => {
  const route = { base_url: "https://ark.example.com/api/v3", api_key_env: "ARK_API_KEY" };
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "custom", model_id: "m1", route } }, env_vars: { ARK_API_KEY: "ak***yz" } } });
  mocks.save.mockImplementation(async (p, config) => normalizeProfile({ ...p, config: { ...p.config, ...config } }));
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: tr("Test Connection") }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalled());
  const [, init] = mocks.request.mock.calls[0] as unknown as [string, { body: string }];
  expect(JSON.parse(init.body)).toEqual({ provider: "custom", model: "m1", api_key_env: "ARK_API_KEY", base_url: route.base_url, profile_id: "p" });
  fireEvent.change(screen.getByDisplayValue("m1"), { target: { value: "m2" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  const config = mocks.save.mock.calls[0][1] as { llm: { primary: { model_id: string; route: unknown } } };
  expect(config.llm.primary).toMatchObject({ family_id: "custom", model_id: "m2", route });
});

it("a legacy Mistral profile switched to custom drops MISTRAL_API_KEY: CUSTOM_API_KEY on Test Connection, no key name saved", async () => {
  const route = { base_url: "https://api.mistral.ai/v1", api_key_env: "MISTRAL_API_KEY" };
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "mistral", model_id: "m1", route } }, env_vars: { MISTRAL_API_KEY: "mk***yz" } } });
  mocks.save.mockImplementation(async (p, config) => normalizeProfile({ ...p, config: { ...p.config, ...config } }));
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(screen.getByDisplayValue("mistral"), { target: { value: "custom" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Test Connection") }));
  await waitFor(() => expect(mocks.request).toHaveBeenCalled());
  const [, init] = mocks.request.mock.calls[0] as unknown as [string, { body: string }];
  expect(JSON.parse(init.body)).toEqual({ provider: "custom", model: "m1", api_key_env: "CUSTOM_API_KEY", base_url: route.base_url, profile_id: "p" });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  const config = mocks.save.mock.calls[0][1] as { llm: { primary: { family_id: string; route: { api_key_env?: unknown; base_url?: unknown } | null } } };
  expect(config.llm.primary.family_id).toBe("custom");
  expect(config.llm.primary.route).toEqual({ api_key_env: null, base_url: route.base_url });
});

it("a listed provider's key name is not carried over to a custom provider", async () => {
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "openai", model_id: "gpt-5-mini", route: { api_key_env: "OPENAI_API_KEY" } } } } });
  mocks.save.mockImplementation(async (p, config) => normalizeProfile({ ...p, config: { ...p.config, ...config } }));
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(screen.getByDisplayValue("OpenAI"), { target: { value: "__custom_family__" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  const config = mocks.save.mock.calls[0][1] as { llm: { primary: { route: { api_key_env?: unknown } | null } } };
  expect(config.llm.primary.route?.api_key_env ?? null).toBeNull();
});

for (const [runtime_disposition, message] of [
  ["reloaded", "已生效，下一次生成使用新模型"],
  ["restart_required", "已保存，服务重启后生效"],
  ["persisted_but_not_live", "已保存。当前任务结束后，下一次生成将使用新模型"],
  ["deferred", "已保存，下一次生成课程时生效"],
  ["unchanged", "已保存，下一次生成课程时生效"],
  [undefined, "已保存，下一次生成课程时生效"],
] as const) {
  it(`shows the server runtime state after save: ${runtime_disposition}`, async () => {
    const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "google", model_id: "gemini-3-flash-preview" } } } });
    mocks.save.mockImplementation(async (p, config) => normalizeProfile({ ...p, config: { ...p.config, ...config }, runtime_disposition, config_revision: "revision" }));
    render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
    fireEvent.change(screen.getByDisplayValue("Gemini 3 Flash"), { target: { value: "gemini-3.6-flash" } });
    fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
    await waitFor(() => expect(screen.getAllByRole("status").find((node) => node.textContent === message)?.textContent).toBe(message));
  });
}


it("keeps the save status beyond the button timer and clears it when the form changes", async () => {
  const profile = normalizeProfile({ id: "p", config: { llm: { primary: { family_id: "google", model_id: "gemini-3-flash-preview" } } } });
  mocks.save.mockImplementation(async (p, config) => normalizeProfile({ ...p, config: { ...p.config, ...config }, runtime_disposition: "persisted_but_not_live" }));
  render(<LlmTab profile={profile} onProfileUpdated={vi.fn()} />);
  fireEvent.change(screen.getByDisplayValue("Gemini 3 Flash"), { target: { value: "gemini-3.6-flash" } });
  fireEvent.click(screen.getByRole("button", { name: tr("Save Changes") }));
  await waitFor(() => expect(screen.getByText(tr("已保存。当前任务结束后，下一次生成将使用新模型")).textContent).toBe(tr("已保存。当前任务结束后，下一次生成将使用新模型")));
  expect(screen.getByRole("button", { name: tr("Saved") })).toBeTruthy();
  await screen.findByRole("button", { name: tr("Save Changes") }, { timeout: 4000 });
  expect(screen.getByText(tr("已保存。当前任务结束后，下一次生成将使用新模型")).textContent).toBe(tr("已保存。当前任务结束后，下一次生成将使用新模型"));
  fireEvent.change(screen.getByDisplayValue("Gemini 3.6 Flash（推荐）"), { target: { value: "gemini-3.5-flash" } });
  expect(screen.queryByText(tr("已保存。当前任务结束后，下一次生成将使用新模型"))).toBeNull();
});
