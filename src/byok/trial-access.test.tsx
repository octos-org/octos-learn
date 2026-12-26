import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { tr } from "@/i18n";
import { TrialAccess } from "./trial-access";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("offers login and BYOK, handles a rejected code, then spends and clears trial credit", async () => {
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value(this: HTMLDialogElement) { this.open = true; },
  });
  let remaining = 0;
  const api = vi.fn(async (url: string, init: RequestInit) => {
    const action = url.split("/").at(-1);
    const body = init.body && JSON.parse(String(init.body));
    if (action === "redeem" && body.code === "bad") return Response.json({ error: "invalid" }, { status: 400 });
    if (action === "redeem") remaining = 2;
    if (action === "clear") remaining = 0;
    if (action === "grade") {
      remaining--;
      return Response.json({ feedback: "One half", correct: true });
    }
    return Response.json({ enabled: true, active: remaining > 0, remainingCredits: remaining });
  });
  vi.stubGlobal("fetch", api);
  try {
    render(<MemoryRouter><TrialAccess open onOpenChange={vi.fn()} /></MemoryRouter>);
    const modal = within(screen.getByRole("dialog"));
    expect(modal.getByText(tr("登录账号")).getAttribute("href")).toBe("/login");
    expect(modal.getByText(tr("高级：自带 API Key")).getAttribute("href")).toBe("/settings?tab=llm");
    for (const code of ["bad", "demo"]) {
      fireEvent.change(modal.getByPlaceholderText(tr("输入体验码")), { target: { value: code } });
      fireEvent.click(modal.getByText(tr("立即兑换")));
      if (code === "bad") expect(await modal.findByText(tr("体验码无效，请检查后再试。"))).toBeTruthy();
    }
    expect(await modal.findByText(tr("剩余 {{count}} 次", { count: 2 }))).toBeTruthy();
    fireEvent.click(modal.getByRole("checkbox"));
    fireEvent.change(modal.getByPlaceholderText(tr("写下你的问题")), { target: { value: "1/2" } });
    fireEvent.change(modal.getByPlaceholderText(tr("你的答案")), { target: { value: "0.5" } });
    fireEvent.click(modal.getByText(tr("获取参考反馈")));
    expect(await modal.findByText(tr("AI 参考反馈"))).toBeTruthy();
    expect(modal.getByText("One half")).toBeTruthy();
    expect(modal.queryByText(tr("回答正确"))).toBeNull();
    expect(modal.queryByText(tr("再试一次"))).toBeNull();
    expect(await modal.findByText(tr("剩余 {{count}} 次", { count: 1 }))).toBeTruthy();
    fireEvent.click(modal.getByText(tr("退出体验")));
    expect(await modal.findByText(tr("立即兑换"))).toBeTruthy();
  } finally {
    if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  }
});
