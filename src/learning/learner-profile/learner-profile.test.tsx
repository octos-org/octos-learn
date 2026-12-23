import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "@/i18n";
import type { LearnerProfile, LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { HistoryApi, HistoryRequestError } from "../history/history-api";
import { LearnerProfileForm } from "./learner-profile-form";
import { LEARNER_PROFILE_CHANGE_EVENT, learnerProfileOnDevice, readLearnerProfile, saveLearnerProfile, syncLearnerProfile, type LearnerProfileApi } from "./learner-profile-sync";
import { useLearnerProfile } from "./use-learner-profile";
import { useLearnerProfilePrompt } from "./use-learner-profile-prompt";

const opened = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("../history/history-api", async (original) => ({ ...await original<object>(), openHistoryApi: async () => { if (!opened.api) throw new TypeError("offline"); return opened.api; } }));

const fields = (change: Partial<LearnerProfileFields> = {}): LearnerProfileFields => ({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", excluded_skills: ["division"], challenge_style: "thinking", ...change });
/** One account's copy in the service, which any device can change. */
class Account {
  stored: LearnerProfile | null = null;
  fails: Error | null = null;
  sent: { fields: LearnerProfileFields; base: number }[] = [];
  readonly owner: string;
  constructor(owner = "alice") { this.owner = owner; }
  put(next: LearnerProfileFields) { this.stored = { owner: this.owner, revision: (this.stored?.revision ?? 0) + 1, updated_at: "x", ...next }; }
  api: LearnerProfileApi = {
    owner: "",
    learnerProfile: async () => { if (this.fails) throw this.fails; return { learner_profile: this.stored }; },
    saveLearnerProfile: async (next, base) => {
      if (this.fails) throw this.fails;
      this.sent.push({ fields: next, base });
      if ((this.stored?.revision ?? 0) !== base) return { status: "conflict", learner_profile: this.stored };
      this.put(next);
      return { status: "saved", learner_profile: this.stored };
    },
  };
}
const account = (owner = "alice") => { const made = new Account(owner); (made.api as { owner: string }).owner = owner; return made; };
beforeEach(() => { localStorage.clear(); localStorage.setItem("octos_session_token", "token"); opened.api = null; });
afterEach(cleanup);

describe("the learner profile on a device", () => {
  it("is read from the account, kept for later, and announced once when it changes", async () => {
    const alice = account(); alice.put(fields());
    const changed = vi.fn();
    window.addEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed);
    expect(await syncLearnerProfile(alice.api)).toEqual({ fields: fields(), revision: 1, pending: false });
    await syncLearnerProfile(alice.api);
    window.removeEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed);
    expect(changed).toHaveBeenCalledOnce();
    alice.fails = new TypeError("offline");
    expect(await readLearnerProfile(alice.api)).toEqual(fields());
    expect(learnerProfileOnDevice("bob").fields).toBeNull();
  });

  it("keeps a change made offline for its own account only, and sends it later", async () => {
    const alice = account(), bob = account("bob");
    alice.fails = new TypeError("offline");
    expect(await saveLearnerProfile(alice.api, fields(), 0)).toMatchObject({ status: "queued", view: { fields: fields(), pending: true } });
    expect(await saveLearnerProfile(alice.api, fields({ age: 8 }), 0)).toMatchObject({ status: "queued" });
    expect(await syncLearnerProfile(bob.api)).toEqual({ fields: null, revision: 0, pending: false });
    expect(bob.sent).toEqual([]);
    alice.fails = null;
    expect(await syncLearnerProfile(alice.api)).toEqual({ fields: fields({ age: 8 }), revision: 1, pending: false });
    expect(alice.sent).toEqual([{ fields: fields({ age: 8 }), base: 0 }]);
  });

  it("shows a later change from another device instead of undoing it", async () => {
    const alice = account(); alice.put(fields());
    const seen = await syncLearnerProfile(alice.api);
    alice.put(fields({ challenge_style: "olympiad" }));
    expect(await saveLearnerProfile(alice.api, fields({ challenge_style: "foundation" }), seen.revision)).toEqual({ status: "conflict", view: { fields: fields({ challenge_style: "olympiad" }), revision: 2, pending: false } });
    await syncLearnerProfile(alice.api);
    expect(alice.sent).toHaveLength(1);
  });

  it("does not let an answer that was asked for earlier replace what was saved since", async () => {
    const alice = account();
    let answer!: (value: { learner_profile: null }) => void;
    const slow = { ...alice.api, learnerProfile: () => new Promise<{ learner_profile: null }>((resolve) => { answer = resolve; }) };
    const reading = syncLearnerProfile(slow);
    await saveLearnerProfile(alice.api, fields(), 0);
    answer({ learner_profile: null });
    expect(await reading).toMatchObject({ fields: fields(), revision: 1 });
  });

  it("stops sending a change the service will never take", async () => {
    const alice = account();
    alice.fails = new HistoryRequestError(400, "refused");
    await expect(saveLearnerProfile(alice.api, fields(), 0)).rejects.toThrow("refused");
    expect(learnerProfileOnDevice("alice")).toEqual({ fields: null, revision: 0, pending: false });
  });

  it("tells a stale write from a changed account, both answered with 409", async () => {
    const answers = [{ status: "conflict", learner_profile: null }, { error: "account changed" }];
    const fetcher = vi.fn(async () => Response.json(answers.shift(), { status: 409 })) as unknown as typeof fetch;
    const api = new HistoryApi({ owner: "alice", token: "token" }, fetcher);
    expect(await api.saveLearnerProfile(fields(), 0)).toMatchObject({ status: "conflict" });
    await expect(api.saveLearnerProfile(fields(), 0)).rejects.toMatchObject({ status: 409 });
    expect(JSON.parse(vi.mocked(fetcher).mock.calls[0]![1]!.body as string)).toEqual({ ...fields(), base_revision: 0 });
  });
});

describe("the learner profile form", () => {
  const grade = () => screen.getByTestId("learner-profile-grade") as HTMLSelectElement;
  const submit = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("保存") })); }); };
  it("asks for a year of school, then saves exactly what was chosen", async () => {
    const save = vi.fn(async (next: LearnerProfileFields) => ({ status: "saved" as const, view: { fields: next, revision: 1, pending: false } }));
    render(<LearnerProfileForm view={null} save={save} />);
    await submit();
    expect(screen.getByRole("alert").textContent).toBe(tr("请先选年级"));
    fireEvent.change(grade(), { target: { value: "primary_2" } });
    fireEvent.click(screen.getByRole("radio", { name: tr("下学期") }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("小数") }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("除法") }));
    fireEvent.change(screen.getByLabelText(tr("年龄（选填）")), { target: { value: "8岁" } });
    fireEvent.change(screen.getByPlaceholderText(tr("比如：喜欢火车和恐龙")), { target: { value: `  ${"x".repeat(117)}😀y` } });
    await submit();
    expect(save).toHaveBeenCalledExactlyOnceWith({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", age: 8, excluded_skills: ["division", "decimals"], challenge_style: "thinking", notes: "x".repeat(117) }, 0);
    expect(screen.getByRole("status").textContent).toBe(tr("保存好了，下一节课开始使用。"));
  });

  it("takes a newer profile while untouched, and keeps what was typed once touched", () => {
    const at = (grade_term: LearnerProfileFields["grade_term"], revision: number) => ({ fields: fields({ grade_term }), revision, pending: false });
    const save = vi.fn();
    const { rerender } = render(<LearnerProfileForm view={null} save={save} />);
    rerender(<LearnerProfileForm view={at("primary_2_spring", 1)} save={save} />);
    expect(grade().value).toBe("primary_2");
    fireEvent.change(grade(), { target: { value: "primary_3" } });
    rerender(<LearnerProfileForm view={at("primary_5_autumn", 2)} save={save} />);
    expect(grade().value).toBe("primary_3");
  });

  it("shows what another device saved after a conflict, and keeps the answers when saving fails", async () => {
    const theirs = { fields: fields({ grade_term: "primary_4_autumn" }), revision: 5, pending: false };
    const save = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce({ status: "conflict", view: theirs });
    const onSaved = vi.fn();
    render(<LearnerProfileForm view={{ fields: fields(), revision: 1, pending: false }} save={save} onSaved={onSaved} />);
    fireEvent.change(grade(), { target: { value: "primary_3" } });
    await submit();
    expect([grade().value, screen.getByRole("alert").textContent]).toEqual(["primary_3", tr("没能保存，填的内容还在。请再试一次。")]);
    await submit();
    expect(save.mock.calls.map(([, revision]) => revision)).toEqual([1, 1]);
    expect(grade().value).toBe("primary_4");
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe("asking for the profile", () => {
  it("gives a filled-in profile at once, and otherwise shows the form, which can be skipped", async () => {
    const alice = account(); alice.put(fields()); opened.api = alice.api;
    const filled = renderHook(() => useLearnerProfilePrompt());
    let answer: unknown;
    await act(async () => { answer = await filled.result.current.ask(); });
    expect([answer, filled.result.current.dialog]).toEqual([fields(), null]);

    localStorage.removeItem("octos-learn-learner-profile:v1:alice"); alice.stored = null;
    let ask!: () => Promise<LearnerProfileFields | null>;
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    render(<Host />);
    let asked!: Promise<LearnerProfileFields | null>;
    await act(async () => { asked = ask(); });
    fireEvent.click(await screen.findByTestId("learner-profile-skip"));
    expect(await asked).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("learner-profile-dialog")).toBeNull());
  });

  it("never shows one account's profile to the next", async () => {
    const alice = account(), bob = account("bob"); alice.put(fields());
    const open = async (token: string) => (token === "token" ? alice : bob).api;
    const { result } = renderHook(() => useLearnerProfile(open));
    await waitFor(() => expect(result.current.view?.fields).toEqual(fields()));
    act(() => { localStorage.setItem("octos_session_token", "other"); window.dispatchEvent(new Event("octos:identity-changed")); });
    expect(result.current).toMatchObject({ phase: "loading", view: null });
    await waitFor(() => expect(result.current).toMatchObject({ phase: "ready", view: { fields: null } }));
  });
});

it("uses only styles the TV's Chromium 101 knows", () => {
  const css = readFileSync("src/learning/learner-profile/learner-profile.css", "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
  expect(css).not.toMatch(/:has\(|@container|@scope|color-mix|oklch|\d(?:dvh|svh|lvh)|&|text-wrap|subgrid|^\s*(?:scale|rotate|translate):/mu);
});
