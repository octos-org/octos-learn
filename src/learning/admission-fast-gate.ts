import { tr } from "@/i18n";
import {
  evaluateSystemOne,
  type ChoiceAnswer,
  type NoulAnswer,
  DEFAULT_TYPESAFE_TIMEOUT_MS,
} from "@/api/typesafe-client";
import { clientServicesLoaded, getService, hasServiceCredential, pendingClientServices, setServiceStatus } from "@/byok/services";
import { directJson, serviceFailure, validateService } from "@/byok/providers";
import type { SystemOneImageAsset, SystemOneRequest, SystemOneResponse } from "@/api/typesafe-client";
import { subjectQuestion } from "./subject-signal";
import {
  COMPONENT_QUESTION_NAME,
  componentQuestion,
  componentSignalFromAnswer,
  type ComponentScoresUnavailable,
  type ComponentSignal,
} from "./component-signal";

export interface AdmissionFastGateInput {
  text: string;
  modality: "voice" | "text";
  hasSelection?: boolean;
  hasCameraFrame?: boolean;
  /** What this board just taught (`buildCurrentLessonContext`), so a request
   * that points back at it ("the reflection question") counts as complete. */
  currentLesson?: string;
  /** Subject plugins the installed Learning Coach declares (subject plan P2).
   * With them, Jev chooses among their subject lines plus none and unclear;
   * without them the gate keeps its fixed subject choices. */
  subjectPlugins?: readonly string[];
  /** Lesson language, for the subject lines. */
  language?: string;
  /** Ask Jev which interactive components fit (owner, 2026-11-28), in the
   * same request. Set when the installed Learning Coach's lesson actions
   * declare `component_scores`; the result then carries `componentSignal`. */
  askComponents?: boolean;
  /** The camera frame or ink selection the request refers to. If the image
   * call fails, the gate retries with text only. */
  image?: SystemOneImageAsset;
}

export type AdmissionDisposition = "generate_lesson" | "clarify" | "ignore";
export type AdmissionSubjectDomain =
  | "math"
  | "physics"
  | "general_science"
  | "language_humanities"
  | "other";

export interface AdmissionFastGateResult {
  disposition: AdmissionDisposition;
  confidence: number;
  subject?: AdmissionSubjectDomain | string;
  /** Jev's full subject answer, for plugin selection. */
  subjectAnswer?: ChoiceAnswer;
  /** Jev's component answer, when it was asked and answered. */
  componentAnswer?: ChoiceAnswer;
  /** What the lesson request sends Coach about components (only when
   * `askComponents`): Jev's scores, or why there are none. */
  componentSignal?: ComponentSignal;
  /** Whether Jev saw the attached image (false after a text-only retry). */
  imageSeen?: boolean;
  isSelfContained: boolean;
  clarificationPrompt?: string;
  reason?: string;
  source: "jev_direct" | "fallback_local" | "passthrough";
  elapsedMs: number;
  latencyMs: number;
}

export interface AdmissionFastGateOptions {
  apiKey?: string;
  timeoutMs?: number;
  confidenceThreshold?: number;
  fetchFn?: typeof fetch;
}

export const DEFAULT_ADMISSION_CONFIDENCE_THRESHOLD = 0.6;

/** The largest image the gate attaches: its base64 stays well inside the
 * BYOK relay's 8 MB request limit. */
export const MAX_GATE_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * A PNG or JPEG file as a Jev image asset (Jev 1.13+), for a request whose
 * text alone does not say what it is about (the one-tap "explain" on a
 * selection). Undefined for another type, a file over
 * `MAX_GATE_IMAGE_BYTES`, or a file that cannot be read; the gate then asks
 * with text only.
 */
export async function gateImageFromFile(file: Blob): Promise<SystemOneImageAsset | undefined> {
  const format = file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpeg" : undefined;
  if (!format || file.size === 0 || file.size > MAX_GATE_IMAGE_BYTES) return undefined;
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const data = url.slice(url.indexOf(",") + 1);
    return data ? { type: "image", format, data_base64: data } : undefined;
  } catch {
    return undefined;
  }
}

export interface AdmissionEventRecord {
  id: string;
  timestampEpochMs: number;
  input: AdmissionFastGateInput;
  result: AdmissionFastGateResult;
}

const admissionEventListeners = new Set<() => void>();
let admissionEventHistory: AdmissionEventRecord[] = [];

export function recordAdmissionEvent(
  input: AdmissionFastGateInput,
  result: AdmissionFastGateResult,
): void {
  const record: AdmissionEventRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestampEpochMs: Date.now(),
    input,
    result,
  };
  admissionEventHistory = [record, ...admissionEventHistory].slice(0, 50);
  admissionEventListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error("admission listener error", e);
    }
  });
}

export function subscribeAdmissionEvents(listener: () => void): () => void {
  admissionEventListeners.add(listener);
  return () => {
    admissionEventListeners.delete(listener);
  };
}

export function getAdmissionEventHistory(): AdmissionEventRecord[] {
  return admissionEventHistory;
}

export function clearAdmissionEventHistory(): void {
  admissionEventHistory = [];
  admissionEventListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // listener error ignored
    }
  });
}

export async function getSystemOneStatus({
  fetchIfMissing = false,
}: {
  fetchIfMissing?: boolean;
} = {}): Promise<{
  available: boolean;
  hasKey: boolean;
  keyPreview?: string;
  source: "account" | "none";
}> {
  void fetchIfMissing; // Status reads never fetch credentials or platform grants.
  const configured = getService("admission");
  let available = false;
  if (configured) { try { validateService("admission", configured); available = true; } catch { /* unsupported device */ } }
  return { available, hasKey: Boolean(configured?.has_credential || configured?.key), source: configured ? "account" : "none" };
}

function finish(input: AdmissionFastGateInput, result: AdmissionFastGateResult): AdmissionFastGateResult {
  recordAdmissionEvent(input, result);
  return result;
}

export async function evaluateAdmissionFastGate(
  input: AdmissionFastGateInput,
  options: AdmissionFastGateOptions = {},
): Promise<AdmissionFastGateResult> {
  const startedAt = Date.now();
  const trimmed = input.text?.trim() ?? "";

  // 1. Local fast check for empty strings
  if (!trimmed) {
    const elapsedMs = Date.now() - startedAt;
    return finish(input, {
      disposition: "ignore",
      confidence: 1.0,
      isSelfContained: false,
      reason: "Empty input",
      source: "fallback_local",
      elapsedMs,
      latencyMs: elapsedMs,
    });
  }

  const envTimeout = Number(import.meta.env?.VITE_TYPESAFE_ADMISSION_TIMEOUT_MS);
  const budgetMs =
    options.timeoutMs ??
    (Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : DEFAULT_TYPESAFE_TIMEOUT_MS);
  const confidenceThreshold = options.confidenceThreshold ?? DEFAULT_ADMISSION_CONFIDENCE_THRESHOLD;

  // 2. Product calls need a usable saved reference, never a downloaded key.
  // Until the account's services are loaded, "no credential" is not known:
  // wait for a preparation already in flight, within the gate's time budget
  // (the gate never starts one).
  const apiKey = options.apiKey?.trim() ?? "";
  const productConfigured = () => hasServiceCredential(getService("admission"), "admission");
  let configured = options.apiKey === undefined ? productConfigured() : !!apiKey;
  let credentialsKnown = options.apiKey !== undefined || clientServicesLoaded();
  let timeoutMs = budgetMs;
  if (!configured && !credentialsKnown) {
    const inFlight = pendingClientServices();
    if (inFlight) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        inFlight.catch(() => undefined),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, budgetMs); }),
      ]);
      clearTimeout(timer);
      configured = productConfigured();
      credentialsKnown = clientServicesLoaded();
      // The Jev call gets what is left of the budget.
      timeoutMs = Math.max(1, budgetMs - (Date.now() - startedAt));
    }
  }
  if (!configured) {
    const elapsedMs = Date.now() - startedAt;
    return finish(input, {
      disposition: "generate_lesson",
      confidence: 0,
      isSelfContained: true,
      reason: credentialsKnown
        ? tr("未配置 Jev 凭据，已降级直通排课流程")
        : tr("Jev 凭据尚未加载，已降级直通排课流程"),
      // Not configured only when the loaded services say so. With them not
      // loaded, Jev was not asked: no component field, as for a gate that
      // did not ask (the lesson request then sends neither).
      ...(input.askComponents && credentialsKnown ? { componentSignal: { component_scores_unavailable: "jev_not_configured" as const } } : {}),
      source: "passthrough",
      elapsedMs,
      latencyMs: elapsedMs,
    });
  }

  // 3. Assemble System One questions

  // Why the last Jev call failed, for the component signal: the product path
  // aborts on this gate's own timer, so the error alone cannot tell a timeout.
  // Undefined: the services were unloaded under the call, so Jev was not asked.
  let lastFailure: ComponentScoresUnavailable | undefined = "jev_failed";
  try {
    const evaluate = async (key: string, payload: SystemOneRequest, settings: Parameters<typeof evaluateSystemOne>[2]): Promise<SystemOneResponse> => {
      lastFailure = "jev_failed";
      // Explicit injection is retained for isolated tests; product calls use the account snapshot.
      if (options.apiKey !== undefined) {
        try {
          return await evaluateSystemOne(key, payload, settings);
        } catch (error) {
          if ((error as { code?: unknown } | undefined)?.code === "TIMEOUT") lastFailure = "jev_timeout";
          throw error;
        }
      }
      const config = getService("admission");
      if (!config) {
        lastFailure = clientServicesLoaded() ? "jev_not_configured" : undefined;
        throw new Error(tr("Jev 未配置"));
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => { lastFailure = "jev_timeout"; controller.abort(); }, timeoutMs);
      try {
        const response = await directJson("admission", config, { ...payload, model: config.params.model || "jev-latest" }, controller.signal);
        const result = JSON.parse(response.body) as SystemOneResponse;
        if (!result.answers || typeof result.answers !== "object") throw new Error("Invalid Jev response");
        setServiceStatus("admission", "ready", tr("已在此设备成功调用 Jev。"));
        return result;
      } finally { clearTimeout(timeout); }
    };
    const pluginSubjects = input.subjectPlugins?.length
      ? subjectQuestion(input.subjectPlugins, input.language ?? "zh-CN")
      : undefined;
    const request = (image?: SystemOneImageAsset): SystemOneRequest => ({
        state: {
          learner_request: trimmed,
          input_modality: input.modality,
          has_camera_frame: Boolean(input.hasCameraFrame),
          has_selection: Boolean(input.hasSelection),
          ...(input.currentLesson ? { current_lesson: input.currentLesson } : {}),
          ...(image ? { image: "request_image" } : {}),
        },
        ...(image ? { assets: { request_image: image } } : {}),
        questions: {
          disposition: {
            type: "choice",
            instructions: input.currentLesson
              ? "判断用户当前的输入是否构成一个清晰、可实质性展开教学的学习主题或提问。state.current_lesson 是同一块白板上刚讲过的内容；输入指向其中的题目或内容时（如'反思题我不会'、'刚才那道题'），指代是清楚的"
              : "判断用户当前的输入是否构成一个清晰、可实质性展开教学的学习主题或提问",
            criteria: {
              generate_lesson: `提出了具体的学习问题、概念解释或明确的学习主题（包括简短但清晰的主题，如'勾股定理'、'为什么负负得正'）${input.currentLesson ? "，或明确指向 current_lesson 里的题目或内容" : ""}`,
              clarify: `是真实的口语，但内容残缺不全、指代不明或缺少主干${input.currentLesson ? "，在 current_lesson 里也找不到所指" : ""}，需要向用户追问（如'这本书'、'刚才那个'）`,
              ignore: "仅为语气词、口头填充、停顿、唤醒词或无实际教学意图的噪音（如'呃'、'啊对'、'嗯'、'好'）",
            },
          },
          subject: pluginSubjects ?? {
            type: "choice",
            instructions: "如果该内容涉及学习主题，判断其最可能所属的主学科领域",
            criteria: {
              math: "数学（代数、几何、函数、微积分、概率等）",
              physics: "物理与工程技术",
              general_science: "化学、生物及常规自然科学",
              language_humanities: "语言、文学、历史与人文社科",
              other: "日常常识或其他非典型学科",
            },
          },
          is_self_contained: {
            type: "noul",
            instructions: `该输入是否无需额外依赖上下文即可独立理解并直接展开一堂课？${input.currentLesson ? "（state.current_lesson 不算额外上下文）" : ""}`,
          },
          // One choice over the component lines plus none (OLL plugin-subjects,
          // the Jev probe of 2026-11-28); in this request, not a second one.
          ...(input.askComponents ? { [COMPONENT_QUESTION_NAME]: componentQuestion(input.language ?? "zh-CN") } : {}),
        },
    });
    const settings = { timeoutMs, fetchFn: options.fetchFn };
    let imageSeen = Boolean(input.image);
    let response: SystemOneResponse;
    try {
      response = await evaluate(apiKey, request(input.image), settings);
    } catch (error) {
      // Jev image input is experimental: fall back to the text-only answer.
      if (!input.image) throw error;
      imageSeen = false;
      response = await evaluate(apiKey, request(), settings);
    }

    const dispAnswer = response.answers.disposition as ChoiceAnswer | undefined;
    const subjectAnswer = response.answers.subject as ChoiceAnswer | undefined;
    const selfContainedAnswer = response.answers.is_self_contained as NoulAnswer | undefined;
    const componentAnswer = input.askComponents
      ? response.answers[COMPONENT_QUESTION_NAME] as ChoiceAnswer | undefined
      : undefined;
    // Every branch below admits or answers with Jev's answer in hand, so the
    // lesson request it may lead to sends that answer's scores.
    const components = input.askComponents
      ? { ...(componentAnswer ? { componentAnswer } : {}), componentSignal: componentSignalFromAnswer(componentAnswer) }
      : {};

    const rawChoice = dispAnswer?.choice;
    const confidence = dispAnswer?.confidence ?? 0;
    const lessonProbability = dispAnswer?.probabilities?.generate_lesson ?? 0;
    const isSelfContained = (selfContainedAnswer?.noul ?? 0) >= 0.5;

    // Safety fallback: only if the model is genuinely uncertain whether this might be a lesson
    // (e.g. lessonProbability is high enough to risk a false rejection, or overall confidence is low with lesson presence).
    // If the model is choosing between ignore and clarify with near-zero lesson probability, respect the choice.
    const isAmbiguousLesson =
      rawChoice !== "generate_lesson" &&
      (lessonProbability >= 0.35 || (confidence < confidenceThreshold && lessonProbability >= 0.2));

    if (isAmbiguousLesson) {
      const elapsedMs = Date.now() - startedAt;
      return finish(input, {
        disposition: "generate_lesson",
        confidence,
        subject: subjectAnswer?.choice,
        subjectAnswer,
        ...components,
        ...(input.image ? { imageSeen } : {}),
        isSelfContained,
        reason: tr("意图边界模糊（排课概率 {{v0}}%），降级直通排课流程", { v0: Math.round(lessonProbability * 100) }),
        source: "passthrough",
        elapsedMs,
        latencyMs: elapsedMs,
      });
    }

    let disposition: AdmissionDisposition = "generate_lesson";
    if (rawChoice === "ignore") disposition = "ignore";
    else if (rawChoice === "clarify") disposition = "clarify";

    // This gate sees only text and context flags, not the selected pixels or
    // camera frame. A deictic request can be complete with that image even
    // when the text alone is not. Let the visual handler decide whether it
    // needs clarification; keep the gate's noise filtering intact.
    if (disposition === "clarify" && (input.hasSelection || input.hasCameraFrame)) {
      const elapsedMs = Date.now() - startedAt;
      return finish(input, {
        disposition: "generate_lesson",
        confidence,
        subject: subjectAnswer?.choice,
        subjectAnswer,
        ...components,
        ...(input.image ? { imageSeen } : {}),
        isSelfContained,
        reason: tr("文字预判无法读取视觉上下文，交由选区或图片处理流程判断"),
        source: "passthrough",
        elapsedMs,
        latencyMs: elapsedMs,
      });
    }

    let clarificationPrompt: string | undefined;
    if (disposition === "clarify") {
      // Echo a short fragment ("这本书"); repeating a whole sentence back reads
      // as not having listened.
      clarificationPrompt = trimmed.length <= 12 && !input.currentLesson
        ? tr("你想了解关于“{{v0}}”的哪部分内容呢？请具体告诉我。", { v0: trimmed })
        : tr("我没能确定你指的是哪道题或哪部分内容。可以把题目或想学的知识点说具体一点吗？");
    }

    const elapsedMs = Date.now() - startedAt;
    return finish(input, {
      disposition,
      confidence,
      subject: subjectAnswer?.choice,
      subjectAnswer,
      ...components,
      ...(input.image ? { imageSeen } : {}),
      isSelfContained,
      clarificationPrompt,
      reason: clarificationPrompt,
      source: "jev_direct",
      elapsedMs,
      latencyMs: elapsedMs,
    });
  } catch (error) {
    if (options.apiKey === undefined) serviceFailure("admission", error);
    // 4. Graceful Fallback on timeout or API error
    const elapsedMs = Date.now() - startedAt;
    return finish(input, {
      disposition: "generate_lesson",
      confidence: 0,
      isSelfContained: true,
      reason: error instanceof Error ? error.message : "System One error",
      ...(input.askComponents && lastFailure ? { componentSignal: { component_scores_unavailable: lastFailure } } : {}),
      source: "passthrough",
      elapsedMs,
      latencyMs: elapsedMs,
    });
  }
}
