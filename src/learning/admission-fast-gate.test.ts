import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  evaluateAdmissionFastGate,
  gateImageFromFile,
  MAX_GATE_IMAGE_BYTES,
} from "./admission-fast-gate";
import { componentQuestion } from "./component-signal";
import { prepareClientServices, resetClientServices } from "@/byok/services";

describe("admission-fast-gate", () => {
  const dummyKey = "ts-test-key-54321";

  it("immediately returns ignore for empty text without calling remote API", async () => {
    const fetchFn = vi.fn();
    const result = await evaluateAdmissionFastGate(
      { text: "   ", modality: "voice" },
      { fetchFn, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("ignore");
    expect(result.source).toBe("fallback_local");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("passes through safely when no API key is available", async () => {
    const fetchFn = vi.fn();
    const result = await evaluateAdmissionFastGate(
      { text: "我想学习微积分", modality: "text" },
      { fetchFn, apiKey: "" },
    );

    expect(result.disposition).toBe("generate_lesson");
    expect(result.confidence).toBe(0);
    expect(result.reason).toContain("未配置 Jev 凭据");
    expect(result.source).toBe("passthrough");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("admits substantive lesson topic with math subject domain", async () => {
    const mockResponse = {
      answers: {
        disposition: {
          choice: "generate_lesson",
          probabilities: { generate_lesson: 0.96, clarify: 0.02, ignore: 0.02 },
          confidence: 0.94,
        },
        subject: {
          choice: "math",
          probabilities: { math: 0.98, physics: 0.01 },
          confidence: 0.96,
        },
        is_self_contained: {
          noul: 0.92,
        },
      },
      model: "jev-latest",
    };

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "勾股定理的证明方法", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("generate_lesson");
    expect(result.subject).toBe("math");
    expect(result.isSelfContained).toBe(true);
    expect(result.source).toBe("jev_direct");
  });

  it("intercepts filler / noise speech and classifies as ignore", async () => {
    const mockResponse = {
      answers: {
        disposition: {
          choice: "ignore",
          probabilities: { ignore: 0.98, clarify: 0.01, generate_lesson: 0.01 },
          confidence: 0.97,
        },
        subject: {
          choice: "other",
          probabilities: { other: 0.9 },
          confidence: 0.8,
        },
        is_self_contained: {
          noul: 0.05,
        },
      },
      model: "jev-latest",
    };

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "呃……那个……啊对", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("ignore");
    expect(result.source).toBe("jev_direct");
  });

  it("classifies fragmented input as clarify and generates question prompt", async () => {
    const mockResponse = {
      answers: {
        disposition: {
          choice: "clarify",
          probabilities: { clarify: 0.91, ignore: 0.05, generate_lesson: 0.04 },
          confidence: 0.88,
        },
        subject: {
          choice: "other",
          probabilities: { other: 0.8 },
          confidence: 0.7,
        },
        is_self_contained: {
          noul: 0.15,
        },
      },
      model: "jev-latest",
    };

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "这本书", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("clarify");
    expect(result.clarificationPrompt).toContain("这本书");
    expect(result.source).toBe("jev_direct");
  });

  it("shows the gate what the board just taught, and does not repeat a long sentence back", async () => {
    const clarify = {
      answers: {
        disposition: { choice: "clarify", probabilities: { clarify: 0.9, ignore: 0.05, generate_lesson: 0.05 }, confidence: 0.9 },
        subject: { choice: "math", probabilities: { math: 0.9 }, confidence: 0.9 },
        is_self_contained: { noul: 0.1 },
      },
      model: "jev-latest",
    };
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue(clarify) });
    const lesson = "本白板刚讲过的内容（学生看得到）：\n最近一节课：用整百数估算商\n课后思考题：如果除数是23，怎样估算商？（参考答案：把23看作20）";
    const text = "我不知道反思题，你能给我讲讲吗？";
    const result = await evaluateAdmissionFastGate(
      { text, modality: "text", currentLesson: lesson },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );
    const body = JSON.parse(fetchFn.mock.calls[0]![1].body);
    expect(body.state.current_lesson).toBe(lesson);
    expect(body.questions.disposition.criteria.generate_lesson).toContain("current_lesson");
    expect(result.clarificationPrompt).not.toContain(text);

    // A short follow-up about the board is not echoed back either.
    await evaluateAdmissionFastGate({ text: "反思题不会", modality: "text", currentLesson: lesson }, { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey })
      .then((short) => expect(short.clarificationPrompt).not.toContain("反思题不会"));
    // Without a lesson on the board the prompt is unchanged.
    await evaluateAdmissionFastGate({ text: "这本书", modality: "text" }, { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey });
    const plain = JSON.parse(fetchFn.mock.calls[2]![1].body);
    expect(plain.state).not.toHaveProperty("current_lesson");
    expect(JSON.stringify(plain.questions)).not.toContain("current_lesson");
  });

  it.each([
    { modality: "voice" as const, hasSelection: true },
    { modality: "text" as const, hasSelection: true },
    { modality: "voice" as const, hasCameraFrame: true },
    { modality: "text" as const, hasCameraFrame: true },
  ])("defers text-only clarification to the visual request handler for %j", async (context) => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answers: {
          disposition: {
            choice: "clarify",
            probabilities: { clarify: 0.95, ignore: 0.04, generate_lesson: 0.01 },
            confidence: 0.94,
          },
          is_self_contained: { noul: 0.05 },
        },
      }),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "这种公式应该如何解，请给我上一节课", ...context },
      { fetchFn, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("generate_lesson");
    expect(result.source).toBe("passthrough");
    expect(result.isSelfContained).toBe(false);
    expect(result.clarificationPrompt).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("still ignores filler with an active selection", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answers: {
          disposition: {
            choice: "ignore",
            probabilities: { ignore: 0.98, clarify: 0.02, generate_lesson: 0 },
            confidence: 0.96,
          },
          is_self_contained: { noul: 0.01 },
        },
      }),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "呃……嗯", modality: "voice", hasSelection: true },
      { fetchFn, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("ignore");
  });

  it("falls back to passthrough if confidence is below threshold and lesson probability is significant", async () => {
    const mockResponse = {
      answers: {
        disposition: {
          choice: "ignore",
          probabilities: { ignore: 0.45, generate_lesson: 0.4, clarify: 0.15 },
          confidence: 0.42, // below 0.6 threshold and generate_lesson >= 0.35
        },
        subject: {
          choice: "math",
          probabilities: { math: 0.6 },
          confidence: 0.5,
        },
        is_self_contained: {
          noul: 0.5,
        },
      },
      model: "jev-latest",
    };

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "不太确定的边缘输入", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("generate_lesson");
    expect(result.source).toBe("passthrough");
  });

  it("retains ignore choice when lesson probability is zero even if margin confidence is moderate", async () => {
    const mockResponse = {
      answers: {
        disposition: {
          choice: "ignore",
          probabilities: { ignore: 0.69, clarify: 0.31, generate_lesson: 0.0 },
          confidence: 0.54, // below 0.6, but generate_lesson is 0.0
        },
        subject: {
          choice: "other",
          probabilities: { other: 0.9 },
          confidence: 0.8,
        },
        is_self_contained: {
          noul: 0.03,
        },
      },
      model: "jev-latest",
    };

    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await evaluateAdmissionFastGate(
      { text: "呃...那个", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("ignore");
    expect(result.source).toBe("jev_direct");
  });

  it("gracefully falls back to passthrough upon network failure or timeout", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("Network connection lost"));

    const result = await evaluateAdmissionFastGate(
      { text: "二次函数", modality: "voice" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: dummyKey },
    );

    expect(result.disposition).toBe("generate_lesson");
    expect(result.source).toBe("passthrough");
  });
});

describe("admission-fast-gate subject plugins (subject plan P2)", () => {
  const key = "ts-test-key-54321";
  const response = {
    answers: {
      disposition: { choice: "generate_lesson", probabilities: { generate_lesson: 0.95, clarify: 0.03, ignore: 0.02 }, confidence: 0.93 },
      subject: { choice: "earth_space", probabilities: { earth_space: 0.88, biology: 0.08, none: 0.04 }, confidence: 0.8 },
      is_self_contained: { noul: 0.9 },
    },
    model: "jev-latest",
  };
  const ok = () => ({ ok: true, json: vi.fn().mockResolvedValue(response) });

  it("asks Jev to choose among the installed plugins and returns its full subject answer", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok());
    const result = await evaluateAdmissionFastGate(
      { text: "Why does it rain?", modality: "text", subjectPlugins: ["math", "physics", "earth_space", "shared"], language: "en-US" },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: key },
    );
    const body = JSON.parse(fetchFn.mock.calls[0]![1].body);
    expect(Object.keys(body.questions.subject.criteria)).toEqual(["math", "physics", "earth_space", "none", "unclear"]);
    expect(body.assets).toBeUndefined();
    expect(result.subject).toBe("earth_space");
    expect(result.subjectAnswer?.probabilities.earth_space).toBe(0.88);
  });

  it("keeps the fixed subject question when the installed Learning Coach declares no plugins", async () => {
    const fetchFn = vi.fn().mockResolvedValue(ok());
    await evaluateAdmissionFastGate({ text: "Why does it rain?", modality: "text" }, { fetchFn: fetchFn as unknown as typeof fetch, apiKey: key });
    expect(Object.keys(JSON.parse(fetchFn.mock.calls[0]![1].body).questions.subject.criteria)).toContain("general_science");
  });

  it("attaches an image by reference and falls back to text only when the image call fails", async () => {
    const image = { type: "image" as const, format: "png" as const, data_base64: "iVBORw0KGgo=" };
    const seen = vi.fn().mockResolvedValue(ok());
    const withImage = await evaluateAdmissionFastGate(
      { text: "help me with this one", modality: "voice", hasCameraFrame: true, subjectPlugins: ["math", "shared"], image },
      { fetchFn: seen as unknown as typeof fetch, apiKey: key },
    );
    const body = JSON.parse(seen.mock.calls[0]![1].body);
    expect(body.state.image).toBe("request_image");
    expect(body.assets.request_image).toEqual(image);
    expect(seen.mock.calls[0]![1].headers["TypeSafe-Danger-Zone-Images"]).toBe("true");
    expect(withImage.imageSeen).toBe(true);

    const failing = vi.fn().mockRejectedValueOnce(new Error("image input unavailable")).mockResolvedValueOnce(ok());
    const textOnly = await evaluateAdmissionFastGate(
      { text: "help me with this one", modality: "voice", hasCameraFrame: true, subjectPlugins: ["math", "shared"], image },
      { fetchFn: failing as unknown as typeof fetch, apiKey: key },
    );
    expect(failing).toHaveBeenCalledTimes(2);
    expect(JSON.parse(failing.mock.calls[1]![1].body).assets).toBeUndefined();
    expect(textOnly.imageSeen).toBe(false);
    expect(textOnly.source).toBe("jev_direct");
  });
});

describe("admission-fast-gate component question (owner, 2026-11-28)", () => {
  const key = "ts-test-key-54321";
  const componentAnswer = {
    choice: "make_ten",
    probabilities: { make_ten: 0.81, number_line_steps: 0.09, base_ten_trade: 0.04, none: 0.02, function_plot: 0 },
    confidence: 0.7,
  };
  const answers = (overrides: Record<string, unknown> = {}) => ({
    answers: {
      disposition: { choice: "generate_lesson", probabilities: { generate_lesson: 0.95, clarify: 0.03, ignore: 0.02 }, confidence: 0.93 },
      subject: { choice: "math", probabilities: { math: 0.97, none: 0.03 }, confidence: 0.95 },
      is_self_contained: { noul: 0.9 },
      component: componentAnswer,
      ...overrides,
    },
    model: "jev-latest",
  });
  const reply = (body: unknown) => ({ ok: true, json: vi.fn().mockResolvedValue(body) });
  const gate = (fetchFn: unknown, input: Partial<Parameters<typeof evaluateAdmissionFastGate>[0]> = {}, timeoutMs?: number) =>
    evaluateAdmissionFastGate(
      { text: "8 + 5 怎么凑十？", modality: "text", language: "zh-CN", askComponents: true, ...input },
      { fetchFn: fetchFn as typeof fetch, apiKey: key, ...(timeoutMs ? { timeoutMs } : {}) },
    );

  it("asks the probe's component question in the same single request", async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply(answers()));
    await gate(fetchFn);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const { questions } = JSON.parse(fetchFn.mock.calls[0]![1].body);
    expect(Object.keys(questions)).toEqual(["disposition", "subject", "is_self_contained", "component"]);
    expect(questions.component).toEqual(componentQuestion("zh-CN"));
    expect(questions.component.instructions).toBe("Which interactive component best helps teach this request? Choose none when no component fits.");
    // The component lines (the bar chart's, OLL decision 0032 amendment 3; then the dot plot, line graph, scatter plot and picture graph,
    // decision 0034; then the ten frame, part-whole, equal groups and share, decision 0035; then comparison bars, unit bars and the
    // ratio table, decision 0036; then the fraction parts, fraction strips and hundred grid, decision 0037, less the retired fraction
    // model's line; then the number line skips, points and names, decision 0039, less the retired one-move and comparison
    // number lines; then the clock, the time line and the coins, decision 0040; then the ruler, the scale and the
    // protractor, decision 0041; then the area model, the fraction product, algebra tiles and the balance, decision
    // 0042; then chance, the sample space, the Venn diagram and the two-way table, decision 0043) and none: 59 lines.
    expect(Object.keys(questions.component.criteria)).toHaveLength(59);
    expect(Object.keys(questions.component.criteria).slice(-21)).toEqual(["fraction_parts", "fraction_strips", "hundred_grid", "number_line_skips", "number_line_points", "number_line_names", "clock", "clock_duration", "coins", "ruler", "scale_reading", "protractor", "area_model", "fraction_product", "algebra_tiles", "balance", "chance", "sample_space", "venn", "two_way", "none"]);
    expect(Object.keys(questions.component.criteria)).not.toContain("fraction_model");
    expect(Object.keys(questions.component.criteria)).not.toContain("number_line");
    expect(Object.keys(questions.component.criteria)).not.toContain("number_line_compare");
    expect(Object.keys(questions.component.criteria).at(-1)).toBe("none");
    // The lines stay English for a Chinese lesson, as probed.
    expect(questions.component.criteria.make_ten).toMatch(/^Two ten frames/);
  });

  it("does not ask the component question unless the lesson actions declare the fields", async () => {
    const fetchFn = vi.fn().mockResolvedValue(reply(answers()));
    const result = await gate(fetchFn, { askComponents: undefined });
    expect(JSON.parse(fetchFn.mock.calls[0]![1].body).questions).not.toHaveProperty("component");
    expect(result.componentSignal).toBeUndefined();
    expect(result.componentAnswer).toBeUndefined();
  });

  it("sends the component answer's probabilities as answered", async () => {
    const result = await gate(vi.fn().mockResolvedValue(reply(answers())));
    expect(result.source).toBe("jev_direct");
    expect(result.componentAnswer).toEqual(componentAnswer);
    expect(result.componentSignal).toEqual({ component_scores: componentAnswer.probabilities });
  });

  it("sends the scores on the passthrough branches that have Jev's answer", async () => {
    const ambiguous = await gate(vi.fn().mockResolvedValue(reply(answers({
      disposition: { choice: "clarify", probabilities: { clarify: 0.55, generate_lesson: 0.4, ignore: 0.05 }, confidence: 0.3 },
    }))));
    expect(ambiguous.source).toBe("passthrough");
    expect(ambiguous.componentSignal).toEqual({ component_scores: componentAnswer.probabilities });

    const visual = await gate(vi.fn().mockResolvedValue(reply(answers({
      disposition: { choice: "clarify", probabilities: { clarify: 0.95, generate_lesson: 0.01, ignore: 0.04 }, confidence: 0.9 },
    }))), { hasCameraFrame: true });
    expect(visual.source).toBe("passthrough");
    expect(visual.disposition).toBe("generate_lesson");
    expect(visual.componentSignal).toEqual({ component_scores: componentAnswer.probabilities });
  });

  it("says Jev is not configured when there is no key", async () => {
    const fetchFn = vi.fn();
    const result = await evaluateAdmissionFastGate(
      { text: "8 + 5 怎么凑十？", modality: "text", askComponents: true },
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: "" },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result.componentSignal).toEqual({ component_scores_unavailable: "jev_not_configured" });
  });

  it("says the request failed on an HTTP error or a network failure", async () => {
    const http = await gate(vi.fn().mockResolvedValue({ ok: false, status: 502, statusText: "Bad Gateway", text: async () => "" }));
    expect(http.componentSignal).toEqual({ component_scores_unavailable: "jev_failed" });
    const network = await gate(vi.fn().mockRejectedValue(new Error("Network connection lost")));
    expect(network.componentSignal).toEqual({ component_scores_unavailable: "jev_failed" });
  });

  it("asks Jev through the signed-in relay on the TV, waits 10 s for it, and never calls the native bridge", async () => {
    const budget = readFileSync(".env.android", "utf8")
      .match(/^VITE_TYPESAFE_ADMISSION_TIMEOUT_MS=(\d+)$/m)?.[1];
    expect(budget).toBe("10000");
    vi.stubEnv("VITE_TYPESAFE_ADMISSION_TIMEOUT_MS", budget);
    localStorage.setItem("octos_session_token", "test-session"); localStorage.setItem("selected_profile", "learner");
    const native = { bindScope: () => '{"ok":true}', reconcile: (raw: string) => raw, request: vi.fn(), cancel: vi.fn() };
    window.OctosNativeByok = native;
    const component = { choice: "make_ten", probabilities: { make_ten: 0.9, none: 0.1 }, confidence: 0.8 };
    let relayMs = 9900;
    const fetch = vi.fn((url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      const relay = url === "/api/learn/byok/admission/relay";
      const body = relay
        ? { status: 200, body: JSON.stringify(answers({ component })), code: null }
        : { profile_id: "learner", services: { admission: { provider: "typesafe", params: { model: "jev-latest" }, enabled: true, has_credential: true, credential_revision: "a".repeat(64), revision: "r1", execution_target: "client" } } };
      const timer = setTimeout(() => resolve(Response.json(body)), relay ? relayMs : 0);
      init.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); });
    }));
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    try {
      const prepared = prepareClientServices();
      await vi.advanceTimersByTimeAsync(0); await prepared;
      const ask = () => evaluateAdmissionFastGate({ text: "8 + 5 怎么凑十？", modality: "text", askComponents: true });
      const slow = ask();
      await vi.advanceTimersByTimeAsync(9900);
      expect((await slow).componentSignal).toEqual({ component_scores: component.probabilities });
      relayMs = 60_000;
      const stalled = ask();
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await stalled).componentSignal).toEqual({ component_scores_unavailable: "jev_timeout" });
      expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/learn/byok/prepare", "/api/learn/byok/admission/relay", "/api/learn/byok/admission/relay"]);
      const init = fetch.mock.calls[1]![1];
      expect(init.method).toBe("POST"); expect(init.headers).toMatchObject({ Authorization: "Bearer test-session" });
      expect(JSON.parse(init.body as string)).toMatchObject({ provider: "typesafe", expected_revision: "r1", payload: { model: "jev-latest" } });
      expect(JSON.parse(init.body as string)).not.toHaveProperty("key");
      expect(native.request).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
      delete window.OctosNativeByok; localStorage.clear(); resetClientServices();
    }
  });

  it("keeps a slow circle-area score in the public build and still bounds a stalled Jev call", async () => {
    const budget = readFileSync(".env.public", "utf8")
      .match(/^VITE_TYPESAFE_ADMISSION_TIMEOUT_MS=(\d+)$/m)?.[1];
    expect(budget).toBe("8000");
    vi.stubEnv("VITE_TYPESAFE_ADMISSION_TIMEOUT_MS", budget);
    vi.useFakeTimers();
    try {
      const component = {
        choice: "circle_area_rearrangement",
        probabilities: { circle_area_rearrangement: 0.98, none: 0.02 },
        confidence: 0.98,
      };
      const slow = vi.fn((_url: string, init: RequestInit) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(reply(answers({ component }))), 3500);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      }));
      const input = { text: "圆的面积为什么是 πr²？" };
      const pending = gate(slow, input);
      await vi.advanceTimersByTimeAsync(3500);
      expect((await pending).componentSignal).toEqual({ component_scores: component.probabilities });
      expect(slow).toHaveBeenCalledTimes(1);
      const stalled = gate((_url: string, init: RequestInit) => new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      }), input);
      await vi.advanceTimersByTimeAsync(8000);
      expect((await stalled).componentSignal).toEqual({ component_scores_unavailable: "jev_timeout" });
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });

  it("says the request timed out when it is aborted on the gate's timeout", async () => {
    const hanging = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      // A browser's fetch rejects with an AbortError (jsdom's DOMException is no Error).
      init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    const result = await gate(hanging, {}, 20);
    expect(result.source).toBe("passthrough");
    expect(result.componentSignal).toEqual({ component_scores_unavailable: "jev_timeout" });
  });

  it("says there is no component answer when Jev answers without a usable one", async () => {
    for (const component of [undefined, { choice: "none", confidence: 0.5 }, { choice: "none", probabilities: {}, confidence: 0.5 },
      { choice: "x", probabilities: { make_ten: 1.2, none: 0 }, confidence: 0.5 }, { choice: "x", probabilities: { make_ten: "0.9" }, confidence: 0.5 }]) {
      const result = await gate(vi.fn().mockResolvedValue(reply(answers({ component }))));
      expect(result.source).toBe("jev_direct");
      expect(result.componentSignal).toEqual({ component_scores_unavailable: "jev_no_component_answer" });
    }
  });

  it("keeps the text-only retry's answer after the image call fails, and reports the retry's failure", async () => {
    const image = { type: "image" as const, format: "png" as const, data_base64: "iVBORw0KGgo=" };
    const retried = vi.fn().mockRejectedValueOnce(new Error("image input unavailable")).mockResolvedValueOnce(reply(answers()));
    const textOnly = await gate(retried, { hasCameraFrame: true, image });
    expect(retried).toHaveBeenCalledTimes(2);
    expect(JSON.parse(retried.mock.calls[1]![1].body).questions).toHaveProperty("component");
    expect(textOnly.componentSignal).toEqual({ component_scores: componentAnswer.probabilities });

    const bothFail = vi.fn().mockRejectedValueOnce(new Error("image input unavailable")).mockRejectedValueOnce(new Error("down"));
    expect((await gate(bothFail, { hasCameraFrame: true, image })).componentSignal).toEqual({ component_scores_unavailable: "jev_failed" });
  });

  it("reports the retry's own failure: an image call that timed out, then a text retry that fails, is a failure", async () => {
    const image = { type: "image" as const, format: "png" as const, data_base64: "iVBORw0KGgo=" };
    const fetchFn = vi.fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      }))
      .mockResolvedValueOnce({ ok: false, status: 502, statusText: "Bad Gateway", text: async () => "" });
    const result = await gate(fetchFn, { hasCameraFrame: true, image }, 20);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(result.componentSignal).toEqual({ component_scores_unavailable: "jev_failed" });
  });
});

describe("gate image from a file (owner, 2026-11-29: the one-tap explain asks Jev with the selection)", () => {
  it("reads a PNG or JPEG as a Jev image asset", async () => {
    const png = await gateImageFromFile(new File([new Uint8Array([137, 80, 78, 71])], "selection.png", { type: "image/png" }));
    expect(png).toEqual({ type: "image", format: "png", data_base64: "iVBORw==" });
    expect((await gateImageFromFile(new Blob([new Uint8Array([255, 216])], { type: "image/jpeg" })))?.format).toBe("jpeg");
  });

  it("asks with text only for another type, an empty file, or one too large for the relay", async () => {
    expect(await gateImageFromFile(new Blob(["<svg/>"], { type: "image/svg+xml" }))).toBeUndefined();
    expect(await gateImageFromFile(new Blob([], { type: "image/png" }))).toBeUndefined();
    expect(await gateImageFromFile(new Blob([new Uint8Array(MAX_GATE_IMAGE_BYTES + 1)], { type: "image/png" }))).toBeUndefined();
  });
});
