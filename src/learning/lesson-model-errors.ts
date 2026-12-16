import { localizedCatalog, tr } from "@/i18n";
const messages: Record<string, string> = localizedCatalog({
  LESSON_MODEL_NOT_CONFIGURED: "请先在设置中选择课程模型",
  LESSON_MODEL_UNSUPPORTED: "当前模型平台暂不支持生成课程，请在设置中选择其他模型平台",
  LESSON_CREDENTIAL_MISSING: "请在设置中填写当前模型平台的 API Key",
  GEMINI_AUTH_FAILED: "Gemini API Key 无效，或没有访问该模型的权限",
  GEMINI_MODEL_NOT_FOUND: "所选模型不存在或你的 Key 无权使用，请在设置中更换",
  GEMINI_RATE_LIMITED: "你的 Gemini 额度已用尽或请求过快，请稍后再试",
  OPENAI_COMPATIBLE_AUTH_FAILED: "API Key 无效，或没有访问该模型的权限",
  OPENAI_COMPATIBLE_MODEL_NOT_FOUND: "所选模型不存在或你的 Key 无权使用，请在设置中更换",
  OPENAI_COMPATIBLE_RATE_LIMITED: "你的模型平台额度已用尽或请求过快，请稍后再试",
  OPENAI_COMPATIBLE_SCHEMA_REJECTED: "模型平台拒绝了课程请求，这个模型可能不支持课程所需的结构化输出，请在设置中换一个模型",
  OPENAI_COMPATIBLE_REQUEST_TIMEOUT: "模型平台响应超时，请稍后再试",
  OPENAI_COMPATIBLE_TRANSPORT_FAILED: "无法连接到模型平台，请检查设置中的接口地址和网络后再试",
  OPENAI_COMPATIBLE_RESPONSE_TRUNCATED: "模型的回答在课程写完前被截断，请重试，或换一个输出上限更高的模型",
  OPENAI_COMPATIBLE_REQUEST_FAILED: "模型平台返回了错误，请稍后再试",
  OPENAI_COMPATIBLE_RESPONSE_EMPTY: "模型没有返回内容，请重试或换一个模型",
  LESSON_ENDPOINT_NOT_ALLOWED: "此服务器只把课程请求发往公网 https 模型接口，当前模型接口不符合（不是 https、是本机或内网地址，或域名被解析到非公网地址，例如经过代理的 DNS）。请检查设置中的接口地址，或请服务器管理员查看日志",
});

export function lessonModelErrorMessage(code?: string): string | undefined {
  return code && Object.hasOwn(messages, code) ? messages[code] : undefined;
}

/** Read the plugin's structured metadata; never infer a code from prose. */
export function lessonModelErrorCode(result: unknown): string | undefined {
  if (!result || typeof result !== "object" || Array.isArray(result)) return;
  const metadata = (result as Record<string, unknown>).structured_metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return;
  const code = (metadata as Record<string, unknown>).error_code;
  return typeof code === "string" && lessonModelErrorMessage(code) ? code : undefined;
}

export class LessonModelError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(lessonModelErrorMessage(code) ?? tr("课程生成失败，请重试。"));
    this.code = code;
  }
}
