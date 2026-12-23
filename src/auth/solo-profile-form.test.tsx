import { tr } from "@/i18n";
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const soloCreate = vi.fn();
vi.mock("./auth-context", () => ({ useAuth: () => ({ soloCreate }) }));
const saveLearnerProfile = vi.fn();
vi.mock("@/learning/history/history-api", async (original) => ({ ...await original<object>(),
  openHistoryApi: async () => ({ owner: "ada", learnerProfile: async () => ({ revision: 0, learner_profile: null }), saveLearnerProfile }) }));

import { SoloProfileForm } from "./solo-profile-form";

interface MountedHarness {
  container: HTMLDivElement;
  root: Root;
}

function mount(node: React.ReactElement): MountedHarness {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return { container, root };
}

function setInput(container: HTMLElement, testid: string, value: string) {
  const el = container.querySelector(
    `[data-testid="${testid}"]`,
  ) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function submitBtn(container: HTMLElement): HTMLButtonElement {
  return container.querySelector(
    '[data-testid="solo-submit"]',
  ) as HTMLButtonElement;
}

afterEach(() => {
  for (const node of [...document.body.children]) node.remove();
  soloCreate.mockReset();
  saveLearnerProfile.mockReset();
  localStorage.clear();
});

describe("SoloProfileForm", () => {
  it("keeps submit disabled until a name is entered, then submits the trimmed name", async () => {
    soloCreate.mockResolvedValue(undefined);
    const onDone = vi.fn();
    const { container } = mount(
      <MemoryRouter>
        <SoloProfileForm onDone={onDone} />
      </MemoryRouter>,
    );

    expect(submitBtn(container).disabled).toBe(true);

    setInput(container, "solo-name", "  Ada Lovelace ");
    expect(submitBtn(container).disabled).toBe(false);

    await act(async () => {
      submitBtn(container).click();
    });

    expect(soloCreate).toHaveBeenCalledWith({ name: "Ada Lovelace" });
    // The learner profile is offered, and skipping it goes on at once.
    expect(container.textContent).toContain(tr("先认识一下你"));
    expect(onDone).not.toHaveBeenCalled();
    await act(async () => { (container.querySelector('[data-testid="learner-profile-skip"]') as HTMLButtonElement).click(); });
    expect(onDone).toHaveBeenCalledOnce();
    expect(saveLearnerProfile).not.toHaveBeenCalled();
  });

  it("saves a learner profile filled in right after creation, then goes on", async () => {
    localStorage.setItem("octos_session_token", "token");
    soloCreate.mockResolvedValue(undefined);
    saveLearnerProfile.mockImplementation(async (fields: object) => ({ status: "saved", revision: 1, learner_profile: { owner: "ada", revision: 1, updated_at: "x", ...fields } }));
    const onDone = vi.fn();
    const { container } = mount(<MemoryRouter><SoloProfileForm onDone={onDone} /></MemoryRouter>);
    setInput(container, "solo-name", "Ada");
    await act(async () => { submitBtn(container).click(); });
    const grade = container.querySelector('[data-testid="learner-profile-grade"]') as HTMLSelectElement;
    act(() => { grade.value = "primary_2"; grade.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { (container.querySelector('[data-testid="learner-profile-form"] button[type="submit"]') as HTMLButtonElement).click(); });
    expect(saveLearnerProfile).toHaveBeenCalledWith(expect.objectContaining({ region_curriculum: "cn_mainland", challenge_style: "thinking" }), 0);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("keeps submit disabled for a whitespace-only name", () => {
    const { container } = mount(
      <MemoryRouter>
        <SoloProfileForm />
      </MemoryRouter>,
    );
    setInput(container, "solo-name", "   ");
    expect(submitBtn(container).disabled).toBe(true);
  });

  it("shows a length hint for an over-long name", () => {
    const { container } = mount(
      <MemoryRouter>
        <SoloProfileForm />
      </MemoryRouter>,
    );
    const el = container.querySelector('[data-testid="solo-name"]')!;
    act(() => {
      // React's onBlur delegates to the "focusout" event type.
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    setInput(container, "solo-name", "x".repeat(129));
    expect(container.textContent).toContain(tr("Keep it under 128 characters."));
    expect(submitBtn(container).disabled).toBe(true);
  });

  it("surfaces a server rejection", async () => {
    soloCreate.mockRejectedValue(new Error("username taken"));
    const { container } = mount(
      <MemoryRouter>
        <SoloProfileForm />
      </MemoryRouter>,
    );
    setInput(container, "solo-name", "Ada");
    await act(async () => {
      submitBtn(container).click();
    });
    const err = container.querySelector('[data-testid="solo-error"]');
    expect(err?.textContent).toContain("username taken");
  });

  it("gives the name input an accessible name (placeholder is not a label)", () => {
    const { container } = mount(
      <MemoryRouter>
        <SoloProfileForm />
      </MemoryRouter>,
    );
    const el = container.querySelector(
      '[data-testid="solo-name"]',
    ) as HTMLInputElement;
    expect(el.getAttribute("aria-label")).toBe(tr("What should we call you?"));
  });
});
