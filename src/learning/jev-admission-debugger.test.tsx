import { tr } from "@/i18n";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearAdmissionEventHistory,
  recordAdmissionEvent,
} from "./admission-fast-gate";
import * as admissionFastGate from "./admission-fast-gate";
import { JevAdmissionDebugger } from "./jev-admission-debugger";

afterEach(() => {
  cleanup();
  clearAdmissionEventHistory();
  vi.restoreAllMocks();
});

describe("JevAdmissionDebugger", () => {
  it("renders collapsed trigger initially and expands on click", async () => {
    vi.spyOn(admissionFastGate, "getSystemOneStatus").mockResolvedValueOnce({
      available: true,
      hasKey: true,
      keyPreview: "apikey_123...",
      source: "grant",
    });

    render(<JevAdmissionDebugger />);

    const trigger = screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") });
    expect(trigger).toBeTruthy();
    expect(screen.queryByText(tr("TypeSafe Jev 准入监视"))).toBeNull();

    fireEvent.click(trigger);

    expect(await screen.findByText(tr("TypeSafe Jev 准入监视"))).toBeTruthy();
    expect(screen.getByText(/Key 就绪/)).toBeTruthy();
    expect(screen.getByText(tr("等待语音或键盘输入..."))).toBeTruthy();
  });

  it("displays real-time admission events and updates counts", async () => {
    vi.spyOn(admissionFastGate, "getSystemOneStatus").mockResolvedValueOnce({
      available: true,
      hasKey: true,
      keyPreview: "apikey_123...",
      source: "grant",
    });

    recordAdmissionEvent(
      { text: "呃...那个", modality: "voice" },
      {
        disposition: "ignore",
        confidence: 0.85,
        isSelfContained: false,
        source: "jev_direct",
        elapsedMs: 82,
        latencyMs: 82,
      },
    );

    recordAdmissionEvent(
      { text: "勾股定理怎么证明", modality: "text" },
      {
        disposition: "generate_lesson",
        confidence: 0.98,
        subject: "math",
        isSelfContained: true,
        source: "jev_direct",
        elapsedMs: 110,
        latencyMs: 110,
      },
    );

    render(<JevAdmissionDebugger />);

    // Expand
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));

    expect(await screen.findByText("“呃...那个”")).toBeTruthy();
    expect(screen.getByText("“勾股定理怎么证明”")).toBeTruthy();
    expect(screen.getByText(tr("🚫 静默拦截"))).toBeTruthy();
    expect(screen.getByText(tr("✅ 准入排课"))).toBeTruthy();
    expect(screen.getByText("学科: math")).toBeTruthy();

    // Clear history
    fireEvent.click(screen.getByTitle("清空记录"));
    expect(screen.getByText(tr("等待语音或键盘输入..."))).toBeTruthy();
  });

  it("collapses back when clicking collapse button", async () => {
    render(<JevAdmissionDebugger />);

    // Expand
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));
    expect(await screen.findByText(tr("TypeSafe Jev 准入监视"))).toBeTruthy();

    // Collapse
    fireEvent.click(screen.getByTitle("收起"));
    await waitFor(() => {
      expect(screen.queryByText(tr("TypeSafe Jev 准入监视"))).toBeNull();
    });
    expect(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") })).toBeTruthy();
  });

  it("triggers quick test when quick test button is clicked", async () => {
    const evalSpy = vi.spyOn(admissionFastGate, "evaluateAdmissionFastGate").mockImplementation(async (input) => {
      const res: admissionFastGate.AdmissionFastGateResult = {
        disposition: "ignore",
        confidence: 0.9,
        isSelfContained: false,
        source: "jev_direct",
        elapsedMs: 70,
        latencyMs: 70,
      };
      admissionFastGate.recordAdmissionEvent(input, res);
      return res;
    });

    render(<JevAdmissionDebugger />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));

    const testBtn = await screen.findByRole("button", { name: tr("测试语气词") });
    fireEvent.click(testBtn);

    await waitFor(() => {
      expect(evalSpy).toHaveBeenCalledWith({
        text: "呃...那个",
        modality: "voice",
        askComponents: true,
      });
    });

    expect(await screen.findByText("“呃...那个”")).toBeTruthy();
  });

  it("renders passthrough fallback events with neutral badge and distinguishes from admissions", async () => {
    recordAdmissionEvent(
      { text: "测试降级放行", modality: "text" },
      {
        disposition: "generate_lesson",
        confidence: 0,
        isSelfContained: true,
        source: "passthrough",
        reason: "未配置 Jev 凭据，已降级直通排课流程",
        elapsedMs: 5,
        latencyMs: 5,
      },
    );

    render(<JevAdmissionDebugger />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));

    expect(await screen.findByText("“测试降级放行”")).toBeTruthy();
    expect(screen.getByText(tr("🔄 降级放行"))).toBeTruthy();
    expect(screen.getByText(new RegExp(tr("未配置 Jev 凭据，已降级直通排课流程").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ""))).toBeTruthy();
    expect(screen.getByText(tr("降级:"))).toBeTruthy();
  });

  it("shows Jev's component answer and the field the lesson request sends (owner, 2026-11-28)", async () => {
    recordAdmissionEvent(
      { text: "8 + 5 怎么凑十", modality: "text", askComponents: true },
      {
        disposition: "generate_lesson", confidence: 0.95, isSelfContained: true, source: "jev_direct", elapsedMs: 240, latencyMs: 240,
        componentSignal: { component_scores: { none: 0.02, make_ten: 0.81, base_ten_trade: 0.04, number_line_steps: 0.09 } },
      },
    );
    recordAdmissionEvent(
      { text: "二次函数", modality: "voice", askComponents: true },
      {
        disposition: "generate_lesson", confidence: 0, isSelfContained: true, source: "passthrough", elapsedMs: 2000, latencyMs: 2000,
        componentSignal: { component_scores_unavailable: "jev_timeout" },
      },
    );

    render(<JevAdmissionDebugger />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("Jev 准入").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));

    const rows = await screen.findAllByTestId("jev-component-signal");
    expect(rows.map((row) => row.textContent)).toEqual([
      `${tr("组件:")} -- → component_scores_unavailable: jev_timeout`,
      `${tr("组件:")} make_ten 81% · number_line_steps 9% · base_ten_trade 4% → component_scores`,
    ]);
  });
});
