import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "@/i18n";
import type { LearnerProfile, LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { HistoryAccountChanged, HistoryApi, HistoryRequestError } from "../history/history-api";
import { LearnerProfileForm } from "./learner-profile-form";
import { deleteLearnerProfile, LEARNER_PROFILE_CHANGE_EVENT, learnerProfileOnDevice, readLearnerProfile, saveLearnerProfile, sendWaitingLearnerProfile, syncLearnerProfile, type LearnerProfileApi, type LearnerProfileSaved } from "./learner-profile-sync";
import { LearnerProfileSender, useLearnerProfile } from "./use-learner-profile";
import { useLearnerProfilePrompt } from "./use-learner-profile-prompt";

const opened = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("../history/history-api", async (original) => ({ ...await original<object>(), openHistoryApi: async () => { if (!opened.api) throw new TypeError("offline"); return opened.api; } }));

const fields = (change: Partial<LearnerProfileFields> = {}): LearnerProfileFields => ({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking", ...change });
/** One account's copy in the service, which any device can change. */
class Account {
  stored: LearnerProfile | null = null;
  revision = 0;
  reads = 0;
  fails: Error | null = null;
  sent: { fields: LearnerProfileFields; base: number }[] = [];
  readonly owner: string;
  constructor(owner = "alice") { this.owner = owner; }
  put(next: LearnerProfileFields) { this.stored = { owner: this.owner, revision: ++this.revision, updated_at: "x", ...next }; }
  api: LearnerProfileApi = {
    owner: "",
    learnerProfile: async () => { this.reads++; if (this.fails) throw this.fails; return { revision: this.revision, learner_profile: this.stored }; },
    saveLearnerProfile: async (next, base) => {
      if (this.fails) throw this.fails;
      this.sent.push({ fields: next, base });
      if (this.revision !== base) return { status: "conflict", revision: this.revision, learner_profile: this.stored };
      this.put(next);
      return { status: "saved", revision: this.revision, learner_profile: this.stored };
    },
    deleteLearnerProfile: async () => { if (this.fails) throw this.fails; this.stored = null; return { revision: ++this.revision }; },
  };
}
const account = (owner = "alice") => { const made = new Account(owner); (made.api as { owner: string }).owner = owner; return made; };
const KEY = "octos-learn-learner-profile:v1:alice";
const signIn = (token: string) => { localStorage.setItem("octos_session_token", token); window.dispatchEvent(new Event("octos:identity-changed")); };
/** Storage that is full from now on. */
const fullStorage = () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
beforeEach(() => { localStorage.clear(); localStorage.setItem("octos_session_token", "token"); opened.api = null; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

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
    expect(learnerProfileOnDevice("alice").fields).toEqual(fields());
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
    let answer!: (value: { revision: number; learner_profile: null }) => void;
    const slow = { ...alice.api, learnerProfile: () => new Promise<{ revision: number; learner_profile: null }>((resolve) => { answer = resolve; }) };
    const reading = syncLearnerProfile(slow);
    await saveLearnerProfile(alice.api, fields(), 0);
    answer({ revision: 0, learner_profile: null });
    expect(await reading).toMatchObject({ fields: fields(), revision: 1 });
  });

  it("stops sending a change the service will never take", async () => {
    const alice = account();
    alice.fails = new HistoryRequestError(400, "refused");
    await expect(saveLearnerProfile(alice.api, fields(), 0)).rejects.toThrow("refused");
    expect(learnerProfileOnDevice("alice")).toEqual({ fields: null, revision: 0, pending: false });
  });

  it("is only read for a lesson: nothing is sent, stored or announced", async () => {
    const alice = account(), show = vi.fn(), changed = vi.fn();
    window.addEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed);
    await readLearnerProfile(alice.api, show);
    alice.put(fields());
    await readLearnerProfile(alice.api, show);
    expect(show.mock.calls.map(([profile]) => profile)).toEqual([null, null, null, fields()]);
    expect([localStorage.getItem(KEY), alice.reads, changed.mock.calls.length]).toEqual([null, 2, 0]);
    // A change still waiting here is used, and left for the page or the app to send.
    alice.fails = new TypeError("offline");
    await saveLearnerProfile(alice.api, fields({ age: 8 }), 1);
    alice.fails = null; show.mockClear();
    const waiting = localStorage.getItem(KEY);
    await readLearnerProfile(alice.api, show);
    window.removeEventListener(LEARNER_PROFILE_CHANGE_EVENT, changed);
    expect(show.mock.calls).toEqual([[fields({ age: 8 })]]);
    expect([alice.sent, alice.reads, localStorage.getItem(KEY)]).toEqual([[], 2, waiting]);
  });

  it("sends what is waiting once there is a connection, and otherwise asks nothing", async () => {
    const alice = account(), open = vi.fn(async () => alice.api);
    await sendWaitingLearnerProfile("token", open);
    expect(open).not.toHaveBeenCalled();
    alice.fails = new TypeError("offline");
    await saveLearnerProfile(alice.api, fields(), 0);
    opened.api = alice.api;
    render(<LearnerProfileSender />);
    await act(async () => undefined);
    alice.fails = null;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(alice.stored).toMatchObject(fields()));
    expect(learnerProfileOnDevice("alice").pending).toBe(false);
    // Another account's stays where it is.
    await saveLearnerProfile({ ...alice.api, saveLearnerProfile: async () => { throw new TypeError("offline"); } }, fields({ age: 9 }), 1);
    const bob = account("bob");
    await sendWaitingLearnerProfile("token", async () => bob.api);
    expect([bob.sent, learnerProfileOnDevice("alice").pending]).toEqual([[], true]);
  });

  it("uses what the account answers though there is no room to keep it", async () => {
    const alice = account(); alice.put(fields());
    fullStorage();
    expect(await syncLearnerProfile(alice.api)).toEqual({ fields: fields(), revision: 1, pending: false });
    expect(await saveLearnerProfile(alice.api, fields({ age: 8 }), 1)).toMatchObject({ status: "saved", view: { fields: fields({ age: 8 }), revision: 2 } });
  });

  it("does not trust what is in storage: only a real profile is used, and only its own fields", () => {
    const at = (value: unknown) => { localStorage.setItem(KEY, typeof value === "string" ? value : JSON.stringify(value)); return learnerProfileOnDevice("alice"); };
    const none = { fields: null, revision: 0, pending: false };
    for (const value of ["{", "7", "null", { saved: { grade_term: "primary_2_spring" } }, { saved: fields(), revision: "1" }]) expect(at(value)).toEqual(none);
    for (const wrong of [{ grade_term: "primary_9_spring" }, { region_curriculum: "x" }, { notes: "a\nb" }, { notes: "x".repeat(121) }, { age: "8" }]) {
      expect(at({ saved: { ...fields(), ...wrong }, revision: 3 })).toEqual({ ...none, revision: 3 });
      expect(at({ saved: fields(), revision: 3, pending: { fields: { ...fields(), ...wrong }, base_revision: 3 } })).toEqual({ fields: fields(), revision: 3, pending: false });
    }
    expect(at({ saved: { ...fields(), more: "x" }, revision: 1 }).fields).toEqual(fields());
  });

  it("goes with its account: from the service, from this device, and for good", async () => {
    const alice = account(); alice.put(fields());
    await syncLearnerProfile(alice.api);
    alice.fails = new TypeError("offline");
    await saveLearnerProfile(alice.api, fields({ age: 8 }), 1);
    alice.fails = null;
    let answer!: () => void;
    localStorage.removeItem(KEY);
    const reading = syncLearnerProfile({ ...alice.api, learnerProfile: () => new Promise((resolve) => { answer = () => resolve({ revision: 1, learner_profile: { owner: "alice", revision: 1, updated_at: "x", ...fields() } }); }) });
    await deleteLearnerProfile(alice.api);
    // An answer that was still on its way does not bring it back.
    answer(); expect((await reading).fields).toBeNull();
    expect([alice.stored, localStorage.getItem(KEY)]).toEqual([null, null]);
    // Neither does a change made without a connection, here or on another device.
    for (const base of [0, 1]) {
      expect(await saveLearnerProfile(alice.api, fields(), base)).toEqual({ status: "conflict", view: { fields: null, revision: 2, pending: false } });
    }
    expect(alice.stored).toBeNull();
    // The same name, used again.
    expect(await saveLearnerProfile(alice.api, fields(), (await syncLearnerProfile(alice.api)).revision)).toMatchObject({ status: "saved" });
  });

  it("stays when its account could not be deleted, and stops nothing where the service has no profiles", async () => {
    const alice = account(); alice.put(fields());
    await (await deleteLearnerProfile(alice.api)).putBack();
    expect(alice.stored).toMatchObject(fields());
    alice.fails = new HistoryRequestError(404, "unknown");
    await expect(deleteLearnerProfile(alice.api)).resolves.toBeTruthy();
    alice.fails = new HistoryRequestError(502, "down");
    await expect(deleteLearnerProfile(alice.api)).rejects.toThrow("down");
    // It was there to read, so not deleting it is a failure.
    alice.fails = null;
    await syncLearnerProfile(alice.api);
    await expect(deleteLearnerProfile({ ...alice.api, deleteLearnerProfile: async () => { throw new HistoryRequestError(404, "unknown"); } })).rejects.toThrow("unknown");
    expect(learnerProfileOnDevice("alice").fields).toEqual(fields());
  });

  it("drops a change that was being saved when another account signed in, and keeps one that only lost its connection", async () => {
    const alice = account();
    const cutShort = (failure: () => Error) => ({ ...alice.api, saveLearnerProfile: async () => { throw failure(); } });
    for (const failure of [() => new HistoryRequestError(409, "another account's"), () => new HistoryAccountChanged(), () => { signIn("other"); return new TypeError("aborted"); }]) {
      signIn("token");
      await expect(saveLearnerProfile(cutShort(failure), fields(), 0)).rejects.toThrow();
      expect(learnerProfileOnDevice("alice")).toEqual({ fields: null, revision: 0, pending: false });
    }
    signIn("token");
    for (const failure of [() => new TypeError("offline"), () => new HistoryRequestError(503, "busy"), () => new HistoryRequestError(401, "login")]) {
      expect(await saveLearnerProfile(cutShort(failure), fields(), 0)).toMatchObject({ status: "queued" });
    }
  });

  it("aborts an in-flight profile PUT and drops its local edit on a same-token switch", async () => {
    localStorage.setItem("selected_profile", "alice");
    let signal: AbortSignal | undefined;
    const api = new HistoryApi({ owner: "alice", token: "token" }, (_url, init) => new Promise((_resolve, reject) => {
      expect(init?.method).toBe("PUT");
      signal = init!.signal!;
      signal.addEventListener("abort", () => reject(signal?.reason));
    }));
    const saving = saveLearnerProfile(api, fields(), 0);
    await vi.waitFor(() => expect(signal).toBeDefined());
    localStorage.setItem("selected_profile", "bob");
    window.dispatchEvent(new Event("octos:identity-changed"));
    expect(signal?.aborted).toBe(true);
    await expect(saving).rejects.toThrow();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("stops reading for an account that has left", async () => {
    let signal!: AbortSignal;
    const fetcher = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => { signal = init!.signal!; signal.addEventListener("abort", () => reject(signal.reason as Error)); })) as unknown as typeof fetch;
    const api = new HistoryApi({ owner: "alice", token: "token" }, fetcher), show = vi.fn();
    const reading = Promise.allSettled([syncLearnerProfile(api)]);
    window.dispatchEvent(new Event("octos:identity-changed"));
    expect(signal.aborted).toBe(false); // Still the same login.
    signIn("other");
    expect(signal.aborted).toBe(true);
    expect(await reading).toEqual([{ status: "rejected", reason: expect.any(HistoryAccountChanged) }]);
    await expect(readLearnerProfile(api, show)).rejects.toThrow(HistoryAccountChanged);
    expect([localStorage.getItem(KEY), vi.mocked(fetcher).mock.calls.length]).toEqual([null, 1]);
  });

  it("is not brought back by what another tab was still saving or reading when its account was deleted", async () => {
    // Another tab: the same storage, and a module of its own.
    vi.resetModules();
    const other = await import("./learner-profile-sync");
    expect(other.saveLearnerProfile).not.toBe(saveLearnerProfile);
    const alice = account(); alice.put(fields());
    let saved!: () => void, read!: () => void;
    const slow: LearnerProfileApi = { ...alice.api,
      saveLearnerProfile: (next) => { const answer = { status: "saved" as const, revision: 2, learner_profile: { owner: "alice", revision: 2, updated_at: "x", ...next } }; return new Promise((resolve) => { saved = () => resolve(answer); }); },
      learnerProfile: () => { const answer = { revision: 1, learner_profile: alice.stored }; return new Promise((resolve) => { read = () => resolve(answer); }); } };
    const reading = other.syncLearnerProfile(slow);
    await deleteLearnerProfile(alice.api);
    read();
    expect((await reading).fields).toBeNull();
    const saving = other.saveLearnerProfile(slow, fields({ age: 8 }), 1);
    await vi.waitFor(() => expect(saved).toBeTruthy());
    await deleteLearnerProfile(alice.api);
    saved();
    expect((await saving).view.fields).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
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
    render(<LearnerProfileForm account="token" view={null} save={save} />);
    await submit();
    expect(screen.getByRole("alert").textContent).toBe(tr("请先选年级"));
    fireEvent.change(grade(), { target: { value: "primary_2" } });
    fireEvent.click(screen.getByRole("radio", { name: tr("下学期") }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.change(screen.getByLabelText(tr("年龄（选填）")), { target: { value: "8岁" } });
    fireEvent.change(screen.getByPlaceholderText(tr("比如：喜欢火车和恐龙")), { target: { value: `  ${"x".repeat(117)}😀y` } });
    await submit();
    expect(save).toHaveBeenCalledExactlyOnceWith({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", age: 8, challenge_style: "thinking", notes: "x".repeat(117) }, 0);
    expect(screen.getByRole("status").textContent).toBe(tr("保存好了，下一节课开始使用。"));
  });

  it("has the two counts where they are asked for, checked, and leaves them alone where they are not", async () => {
    const save = vi.fn(async (next: LearnerProfileFields) => ({ status: "saved" as const, view: { fields: next, revision: 2, pending: false } }));
    const view = { fields: fields({ default_warmup_count: 10, default_question_count: 8 }), revision: 1, pending: false };
    const field = (id: string) => screen.getByTestId(`learner-profile-${id}`) as HTMLInputElement, type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
    render(<LearnerProfileForm account="token" view={view} save={save} />);
    expect(screen.queryByTestId("learner-profile-warm-ups")).toBeNull();
    await submit();
    expect(save).toHaveBeenLastCalledWith(view.fields, 1);
    cleanup();
    render(<LearnerProfileForm account="token" view={view} save={save} counts />);
    expect([field("warm-ups").value, field("questions").value]).toEqual(["10", "8"]);
    const pasted = ["-1", "1.5", "100", "1e1", "+5", "5题", "1 0", "1²"];
    for (const [warmUps, questions] of [["21", "8"], ["", "8"], ["3", "0"], ["3", ""], ...pasted.flatMap((text) => [[text, "8"], ["3", text]])] as [string, string][]) {
      type("warm-ups", warmUps); type("questions", questions);
      await submit();
      // Never turned into another number: what was put in is still there to be corrected.
      expect([field("warm-ups").value, field("questions").value]).toEqual([warmUps, questions]);
      expect(screen.getByRole("alert").textContent).toBe(tr("请填整数：热身题 {{v0}} 到 {{v1}}，正卷题 {{v2}} 到 {{v3}}", { v0: 0, v1: 20, v2: 1, v3: 20 }));
    }
    expect(save).toHaveBeenCalledTimes(1);
    type("warm-ups", " 0 "); type("questions", "２０");
    await submit();
    expect(save).toHaveBeenLastCalledWith(fields({ default_warmup_count: 0, default_question_count: 20 }), 1);
    cleanup();
    render(<LearnerProfileForm account="token" view={null} save={save} counts />);
    expect([field("warm-ups").value, field("questions").value]).toEqual(["3", "5"]);
  });

  it("takes a newer profile while untouched, and keeps what was typed once touched", () => {
    const at = (grade_term: LearnerProfileFields["grade_term"], revision: number) => ({ fields: fields({ grade_term }), revision, pending: false });
    const save = vi.fn();
    const { rerender } = render(<LearnerProfileForm account="token" view={null} save={save} />);
    rerender(<LearnerProfileForm account="token" view={at("primary_2_spring", 1)} save={save} />);
    expect(grade().value).toBe("primary_2");
    fireEvent.change(grade(), { target: { value: "primary_3" } });
    rerender(<LearnerProfileForm account="token" view={at("primary_5_autumn", 2)} save={save} />);
    expect(grade().value).toBe("primary_3");
  });

  it("no longer says it will be saved once it is, or once another device's is shown instead", async () => {
    const view = (change: Partial<LearnerProfileFields>, revision: number, pending = false) => ({ fields: fields({ grade_term: "primary_3_spring", ...change }), revision, pending });
    for (const [after, said] of [[view({}, 2), tr("保存好了，下一节课开始使用。")], [view({ challenge_style: "olympiad" }, 5), tr("档案刚在别的设备上改过，现在显示的是最新内容。需要的话改好再保存一次。")]] as const) {
      const save = vi.fn(async () => ({ status: "queued" as const, view: view({}, 1, true) }));
      const { container, rerender } = render(<LearnerProfileForm account="token" view={{ fields: fields(), revision: 1, pending: false }} save={save} />);
      fireEvent.change(grade(), { target: { value: "primary_3" } });
      await submit();
      expect(container.textContent).toContain(tr("先存在这台设备上了，联网后会自动保存到账号。"));
      rerender(<LearnerProfileForm account="token" view={view({}, 1, true)} save={save} />);
      expect(container.textContent).toContain(tr("先存在这台设备上了，联网后会自动保存到账号。"));
      rerender(<LearnerProfileForm account="token" view={after} save={save} />);
      expect(container.textContent).not.toContain(tr("先存在这台设备上了，联网后会自动保存到账号。"));
      expect(container.textContent).toContain(said);
      cleanup();
    }
  });

  it("starts over for another account, also while the first one's answers are being saved", async () => {
    let finish!: () => void;
    const alices = vi.fn(() => new Promise<LearnerProfileSaved>((resolve) => { finish = () => resolve({ status: "saved", view: { fields: fields({ grade_term: "primary_6_spring" }), revision: 1, pending: false } }); }));
    const bobs = vi.fn(async (next: LearnerProfileFields) => ({ status: "saved" as const, view: { fields: next, revision: 1, pending: false } })), onSaved = vi.fn();
    const { rerender } = render(<LearnerProfileForm account="alice" view={null} save={alices} onSaved={onSaved} />);
    fireEvent.change(grade(), { target: { value: "primary_6" } });
    fireEvent.change(screen.getByPlaceholderText(tr("比如：喜欢火车和恐龙")), { target: { value: "Alice's trains" } });
    await submit();
    rerender(<LearnerProfileForm account="bob" view={null} save={bobs} onSaved={onSaved} />);
    await act(async () => finish());
    expect([grade().value, (screen.getByPlaceholderText(tr("比如：喜欢火车和恐龙")) as HTMLInputElement).value]).toEqual(["", ""]);
    expect(onSaved).not.toHaveBeenCalled();
    await submit();
    expect(bobs).not.toHaveBeenCalled(); // Nothing chosen yet.
  });

  it("shows what another device saved after a conflict, and keeps the answers when saving fails", async () => {
    const theirs = { fields: fields({ grade_term: "primary_4_autumn" }), revision: 5, pending: false };
    const save = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce({ status: "conflict", view: theirs });
    const onSaved = vi.fn();
    render(<LearnerProfileForm account="token" view={{ fields: fields(), revision: 1, pending: false }} save={save} onSaved={onSaved} />);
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

    // Changed on another device since: that is what counts, unless the account does not answer.
    alice.put(fields({ default_warmup_count: 10 }));
    await act(async () => { answer = await filled.result.current.ask(); });
    expect(answer).toEqual(fields({ default_warmup_count: 10 }));
    alice.fails = new TypeError("offline");
    await act(async () => { answer = await filled.result.current.ask(); });
    expect(answer).toEqual(fields({ default_warmup_count: 10 }));
    alice.fails = null;
    const read = alice.api.learnerProfile;
    alice.api.learnerProfile = () => new Promise(() => undefined);
    vi.useFakeTimers();
    try {
      const slow = filled.result.current.ask();
      await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
      expect(await slow).toEqual(fields({ default_warmup_count: 10 }));
    } finally { vi.useRealTimers(); alice.api.learnerProfile = read; }

    localStorage.removeItem("octos-learn-learner-profile:v1:alice"); alice.stored = null;
    let ask!: () => Promise<LearnerProfileFields | null | undefined>;
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    render(<Host />);
    let asked!: Promise<LearnerProfileFields | null | undefined>;
    await act(async () => { asked = ask(); });
    fireEvent.click(await screen.findByTestId("learner-profile-skip"));
    expect(await asked).toBeNull();
    await waitFor(() => expect(screen.queryByTestId("learner-profile-dialog")).toBeNull());
  });

  it("tells leaving from skipping: neither Escape nor the page being gone is an answer", async () => {
    const alice = account(); alice.stored = null; opened.api = alice.api;
    let ask!: () => Promise<LearnerProfileFields | null | undefined>;
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    const { unmount } = render(<Host />);
    let asked!: Promise<LearnerProfileFields | null | undefined>;
    await act(async () => { asked = ask(); });
    fireEvent(await screen.findByTestId("learner-profile-dialog"), new Event("cancel", { cancelable: true }));
    expect(await asked).toBeUndefined();
    await waitFor(() => expect(screen.queryByTestId("learner-profile-dialog")).toBeNull());
    await act(async () => { asked = ask(); });
    await screen.findByTestId("learner-profile-dialog");
    unmount();
    expect(await asked).toBeUndefined();
    // Gone before the account had answered.
    let answer!: () => void;
    opened.api = { ...alice.api, learnerProfile: () => new Promise((resolve) => { answer = () => resolve({ revision: 0, learner_profile: null }); }) };
    const again = render(<Host />);
    await act(async () => { asked = ask(); });
    again.unmount(); answer();
    expect(await asked).toBeUndefined();
  });

  it("closes without an answer when another account signs in, and saves nothing for either", async () => {
    const alice = account(), bob = account("bob"); opened.api = alice.api;
    let ask!: () => Promise<LearnerProfileFields | null | undefined>;
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    render(<Host />);
    let asked!: Promise<LearnerProfileFields | null | undefined>;
    await act(async () => { asked = ask(); });
    fireEvent.change(await screen.findByTestId("learner-profile-grade"), { target: { value: "primary_6" } });
    opened.api = bob.api;
    await act(async () => signIn("other"));
    expect(await asked).toBeUndefined();
    expect(screen.queryByTestId("learner-profile-dialog")).toBeNull();
    expect([alice.sent, bob.sent]).toEqual([[], []]);
  });

  it.each(["open", "before notification", "opening the save API"])("cancels Alice's preliminary form on a same-token profile switch while %s", async (stage) => {
    localStorage.setItem("selected_profile", "alice");
    const alice = account(), bob = account("bob");
    opened.api = alice.api;
    let ask!: ReturnType<typeof useLearnerProfilePrompt>["ask"];
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    render(<Host />);
    let asked!: ReturnType<typeof ask>;
    await act(async () => { asked = ask(); });
    fireEvent.change(await screen.findByTestId("learner-profile-grade"), { target: { value: "primary_6" } });
    const save = screen.getByRole("button", { name: tr("保存") });
    let resume: (() => void) | undefined;
    if (stage === "opening the save API") {
      opened.api = new Promise(resolve => { resume = () => resolve(alice.api); });
      fireEvent.click(save);
    }
    localStorage.setItem("selected_profile", "bob");
    if (stage === "before notification") await act(async () => { fireEvent.click(save); });
    opened.api = bob.api;
    await act(async () => { window.dispatchEvent(new Event("octos:identity-changed")); resume?.(); });
    expect(screen.queryByTestId("learner-profile-dialog")).toBeNull();
    expect(await asked).toBeUndefined();
    expect([alice.sent, bob.sent]).toEqual([[], []]);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(learnerProfileOnDevice("bob").fields).toBeNull();
  });

  it("gives nothing when another account signed in elsewhere and this page has not heard of it yet", async () => {
    const alice = account(); opened.api = alice.api;
    let ask!: () => Promise<LearnerProfileFields | null | undefined>;
    const Host = () => { const prompt = useLearnerProfilePrompt(); ask = prompt.ask; return prompt.dialog; };
    const later = (ms = 5) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
    // Before the answers are sent, and while they are.
    for (const during of [false, true]) {
      localStorage.setItem("octos_session_token", "token"); localStorage.removeItem(KEY); alice.stored = null; alice.revision = 0;
      const switched = () => localStorage.setItem("octos_session_token", "other"); // No event: it is still on its way.
      opened.api = { ...alice.api, saveLearnerProfile: async (next: LearnerProfileFields, base: number) => { await later(); if (during) switched(); return alice.api.saveLearnerProfile(next, base); } };
      const { unmount } = render(<Host />);
      let asked!: Promise<LearnerProfileFields | null | undefined>;
      await act(async () => { asked = ask(); });
      fireEvent.change(await screen.findByTestId("learner-profile-grade"), { target: { value: "primary_6" } });
      if (!during) switched();
      const answered = vi.fn(); void asked.then(answered);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("保存") })); });
      await act(() => later(20));
      expect(answered.mock.calls.flat().filter(Boolean)).toEqual([]);
      await act(async () => { window.dispatchEvent(new Event("storage")); });
      expect(await asked).toBeUndefined();
      unmount();
    }
    expect(alice.sent).toHaveLength(1);
  });

  it("does not answer with the profile of an account that has left", async () => {
    const alice = account(); alice.put(fields());
    let answer!: () => void;
    opened.api = { ...alice.api, learnerProfile: () => new Promise((resolve) => { answer = () => resolve({ revision: 1, learner_profile: alice.stored }); }) };
    const { result } = renderHook(() => useLearnerProfilePrompt());
    let asked!: Promise<LearnerProfileFields | null | undefined>;
    await act(async () => { asked = result.current.ask(); });
    signIn("other"); answer();
    expect(await asked).toBeUndefined();
    expect(result.current.dialog).toBeNull();
  });

  it("does not save one account's answers once another has signed in", async () => {
    const alice = account();
    let ready!: () => void;
    const open = vi.fn(async (): Promise<LearnerProfileApi> => alice.api);
    const { result } = renderHook(() => useLearnerProfile(open));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    open.mockReturnValueOnce(new Promise((resolve) => { ready = () => resolve(alice.api); }));
    const saving = result.current.save(fields(), 0);
    act(() => signIn("other"));
    ready();
    await expect(saving).rejects.toThrow("account changed");
    expect([alice.sent, localStorage.getItem(KEY)]).toEqual([[], null]);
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
