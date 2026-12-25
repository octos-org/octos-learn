import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { rememberChoice, rememberedChoice } from "./worksheet-choice";
import type { QuizChoice, SpecialSheet } from "./worksheet-entry";
import { AgainButton } from "./worksheet-start";
import { useWorksheetStart } from "./use-worksheet-start";

const { ask, connect, mistakes } = vi.hoisted(() => ({ ask: vi.fn(), connect: vi.fn(), mistakes: vi.fn() }));
vi.mock("./worksheet-api", () => ({ openWorksheetApi: async () => ({ owner: "alice", mistakes }) }));
vi.mock("../learner-profile/use-learner-profile-prompt", () => ({ useLearnerProfilePrompt: () => ({ ask, dialog: null }) }));
vi.mock("../history/history-api", () => ({ openHistoryApi: connect }));

const profile: LearnerProfileFields = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "foundation" };
const signIn = (account: string) => { localStorage.setItem("octos_session_token", `token-${account}`); window.dispatchEvent(new Event("octos:identity-changed")); };
function Bar({ onStart }: { onStart?: (choice: QuizChoice | SpecialSheet) => void }) { const { button, panel, again } = useWorksheetStart(onStart); return <>{button}{panel}{again ? <AgainButton again={again} testId="again" /> : null}</>; }
const open = async () => { fireEvent.click(screen.getByTestId("worksheet-start-button")); await screen.findByTestId("worksheet-start-panel"); };
const chosen = () => screen.getAllByRole("radio", { hidden: true }).filter((radio) => (radio as HTMLInputElement).checked).map((radio) => (radio as HTMLInputElement).value);

describe("starting a worksheet", () => {
  beforeEach(() => { localStorage.clear(); signIn("alice"); mistakes.mockReset().mockResolvedValue({ open_count: 0 }); ask.mockReset().mockResolvedValue(profile); connect.mockReset().mockImplementation(async (token: string) => ({ owner: token.replace("token-", "") })); });
  afterEach(cleanup);

  it("opens a review immediately without validating or saving quiz settings", async () => {
    mistakes.mockResolvedValue({ open_count: 2 });
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    expect(mistakes).not.toHaveBeenCalled();
    await open();
    fireEvent.click(screen.getByText("思维进阶"));
    fireEvent.change(screen.getByTestId("worksheet-start-questions"), { target: { value: "" } });
    fireEvent.click(await screen.findByText("错题回炉卷（待消 2 类错题）"));
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ mode: "review" });
    expect(rememberedChoice("alice", profile).style).toBe("foundation");
  });

  it("keeps the ordinary quiz usable when the book cannot load", async () => {
    mistakes.mockRejectedValue(new Error("offline"));
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    await open();
    await waitFor(() => expect(mistakes).toHaveBeenCalledOnce());
    expect(screen.queryByText(/错题回炉卷/)).toBeNull();
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it("closes a stale panel on a same-token profile switch and ignores a click before notification", async () => {
    localStorage.setItem("selected_profile", "alice");
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    await open();
    fireEvent.click(screen.getByText("思维进阶"));
    localStorage.setItem("selected_profile", "bob");
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).not.toHaveBeenCalled();
    expect(rememberedChoice("alice", profile).style).toBe("foundation");
    act(() => { window.dispatchEvent(new Event("octos:identity-changed")); });
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
  });

  it("discards a profile answer after a same-token profile switch", async () => {
    localStorage.setItem("selected_profile", "alice");
    let answer!: (value: LearnerProfileFields) => void;
    ask.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    render(<Bar onStart={vi.fn()} />);
    fireEvent.click(screen.getByTestId("worksheet-start-button"));
    await waitFor(() => expect(ask).toHaveBeenCalledOnce());
    localStorage.setItem("selected_profile", "bob");
    await act(async () => answer(profile));
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
  });

  it("starts from the profile's style and mixed topics, and remembers the next choice for this account only", async () => {
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    await open();
    expect(chosen()).toEqual(["foundation", "mixed"]);
    fireEvent.click(screen.getByText("思维进阶"));
    fireEvent.click(screen.getByText("排队与重叠"));
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).toHaveBeenCalledWith({ style: "thinking", topic: "queues", question_count: 5, warmup_count: 3 });
    cleanup();
    render(<Bar onStart={vi.fn()} />);
    await open();
    expect(chosen()).toEqual(["thinking", "queues"]);
    act(() => signIn("bob"));
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
    await open();
    expect(chosen()).toEqual(["foundation", "mixed"]);
  });

  it("offers Geometry & Spatial and remembers it for another challenge sheet", async () => {
    const onStart = vi.fn();
    const { unmount } = render(<Bar onStart={onStart} />);
    await open();
    fireEvent.click(screen.getByText("奥赛挑战"));
    fireEvent.click(screen.getByText("图形与空间"));
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).toHaveBeenCalledWith({ style: "challenge", topic: "geometry", question_count: 5, warmup_count: 3 });
    unmount();
    render(<Bar onStart={onStart} />);
    await open();
    expect(chosen()).toEqual(["challenge", "geometry"]);
  });

  it("starts from the profile's counts, takes any others in range for this one sheet, and says so when they are not", async () => {
    ask.mockResolvedValue({ ...profile, default_warmup_count: 10, default_question_count: 8 });
    const onStart = vi.fn();
    const field = (id: string) => screen.getByTestId(`worksheet-start-${id}`) as HTMLInputElement, type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
    render(<Bar onStart={onStart} />);
    await open();
    expect([field("warm-ups").value, field("questions").value]).toEqual(["10", "8"]);
    const pasted = ["-1", "1.5", "100", "1e1", "+5", "5题", "1 0", "1²"];
    for (const [warmUps, questions, wrong] of [["21", "5", "warm-ups"], ["", "5", "warm-ups"], ["3", "0", "questions"], ["3", "21", "questions"], ["3", "", "questions"],
      ...pasted.flatMap((text) => [[text, "5", "warm-ups"], ["3", text, "questions"]])] as [string, string, string][]) {
      type("warm-ups", warmUps); type("questions", questions);
      fireEvent.click(screen.getByTestId("worksheet-start"));
      expect(screen.getByRole("alert", { hidden: true }).textContent).toBe("请填整数：热身题 0 到 20，正卷题 1 到 20");
      expect(document.activeElement).toBe(field(wrong));
      // Never turned into another number: what was put in is still there to be corrected.
      expect([field("warm-ups").value, field("questions").value]).toEqual([warmUps, questions]);
      expect(["warm-ups", "questions"].filter((id) => field(id).getAttribute("aria-invalid") === "true")).toEqual([wrong]);
    }
    expect(onStart).not.toHaveBeenCalled();
    type("warm-ups", " 0 "); type("questions", "２０");
    expect(screen.queryByRole("alert", { hidden: true })).toBeNull();
    fireEvent.keyDown(field("questions"), { key: "Enter" });
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ style: "foundation", topic: "mixed", warmup_count: 0, question_count: 20 });
    // The next one starts from the profile again.
    cleanup();
    render(<Bar onStart={onStart} />);
    await open();
    expect([field("warm-ups").value, field("questions").value]).toEqual(["10", "8"]);
    ask.mockResolvedValue({ ...profile, default_warmup_count: 0 });
    fireEvent.click(screen.getByRole("button", { name: "取消", hidden: true }));
    await open();
    expect([field("warm-ups").value, field("questions").value]).toEqual(["0", "5"]);
  });

  it("goes on after a skipped profile, and opens nothing for an account that signed in meanwhile", async () => {
    let answer!: (value: null) => void;
    ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    render(<Bar onStart={vi.fn()} />);
    fireEvent.click(screen.getByTestId("worksheet-start-button"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    await act(async () => answer(null));
    await screen.findByTestId("worksheet-start-panel");
    expect(chosen()).toEqual(["thinking", "mixed"]);
    fireEvent.click(screen.getByRole("button", { name: "取消", hidden: true }));
    fireEvent.click(screen.getByTestId("worksheet-start-button"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    act(() => signIn("bob"));
    await act(async () => answer(null));
    await waitFor(() => expect(screen.getByTestId("worksheet-start-button")).toHaveProperty("disabled", false));
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
  });

  it("starts another one in a press, with the style and topic of the last and the counts of the profile", async () => {
    ask.mockResolvedValue({ ...profile, default_warmup_count: 10, default_question_count: 8 });
    rememberChoice("alice", profile, { style: "thinking", topic: "queues", question_count: 2, warmup_count: 1 });
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    const again = screen.getByTestId("again");
    fireEvent.click(again); fireEvent.click(again);
    expect(again).toHaveProperty("disabled", true);
    await waitFor(() => expect(onStart).toHaveBeenCalled());
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ style: "thinking", topic: "queues", question_count: 8, warmup_count: 10 });
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
    // Nothing for an account that signed in while it was being asked for.
    let answer!: (value: LearnerProfileFields) => void;
    ask.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    fireEvent.click(screen.getByTestId("again"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    act(() => signIn("bob"));
    await act(async () => { answer(profile); });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("starts another one after skipping the form, but not after dismissing it or leaving the page", async () => {
    const onStart = vi.fn(), again = () => fireEvent.click(screen.getByTestId("again"));
    let answer!: (value: LearnerProfileFields | null | undefined) => void;
    ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const { unmount } = render(<Bar onStart={onStart} />);
    again();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    await act(async () => answer(undefined));
    expect(onStart).not.toHaveBeenCalled();
    again();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    await act(async () => answer(null));
    expect(onStart).toHaveBeenCalledTimes(1);
    // Whatever comes of it once the page is gone: also a profile that was filled in, and one that was skipped.
    again();
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(3));
    unmount();
    for (const late of [null, profile]) await act(async () => answer(late));
    expect(onStart).toHaveBeenCalledTimes(1);
    // Gone while the account was still being opened: nothing is even asked.
    let open!: (api: { owner: string }) => void;
    connect.mockReturnValueOnce(new Promise((resolve) => { open = resolve; }));
    const second = render(<Bar onStart={onStart} />);
    again();
    second.unmount();
    await act(async () => open({ owner: "alice" }));
    expect(ask).toHaveBeenCalledTimes(3);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("asks for the account once, and says so when it cannot be had instead of starting something else", async () => {
    rememberChoice("alice", profile, { style: "thinking", topic: "reasoning", question_count: 5, warmup_count: 3 });
    const onStart = vi.fn(), button = () => screen.getByTestId("again");
    render(<Bar onStart={onStart} />);
    connect.mockRejectedValueOnce(new TypeError("offline"));
    fireEvent.click(button());
    await waitFor(() => expect(button().textContent).toBe("没连上，再点一次"));
    expect([onStart.mock.calls.length, ask.mock.calls.length, screen.queryByTestId("worksheet-start-panel")]).toEqual([0, 0, null]);
    // Any second look-up would fail.
    connect.mockResolvedValueOnce({ owner: "alice" }).mockRejectedValue(new TypeError("offline"));
    fireEvent.click(button());
    await waitFor(() => expect(onStart).toHaveBeenCalledExactlyOnceWith({ style: "thinking", topic: "reasoning", question_count: 5, warmup_count: 3 }));
    expect(connect).toHaveBeenCalledTimes(2);
    expect(button().textContent).toBe("再来一套练习");
  });

  it("tells another grade what the questions are for", async () => {
    ask.mockResolvedValue({ ...profile, grade_term: "primary_4_spring" });
    render(<Bar onStart={vi.fn()} />);
    await open();
    expect(screen.getByText(/二年级下学期/u)).toBeTruthy();
  });

  it("has no button where worksheets are off", () => {
    render(<Bar />);
    expect(screen.queryByTestId("worksheet-start-button")).toBeNull();
  });

  it("follows a changed profile style, gives the hardest one its own questions, and survives damaged storage", () => {
    const styled = (challenge_style: LearnerProfileFields["challenge_style"]) => ({ ...profile, challenge_style });
    const chose = { topic: "patterns", question_count: 5, warmup_count: 3 } as const;
    rememberChoice("alice", profile, { ...chose, style: "thinking" });
    expect(rememberedChoice("alice", profile)).toEqual({ ...chose, style: "thinking" });
    rememberChoice("alice", styled("thinking"), { ...chose, style: "thinking" });
    expect(rememberedChoice("alice", profile)).toEqual({ ...chose, style: "foundation" });
    for (const [before, after, style] of [["thinking", "olympiad", "challenge"], ["olympiad", "thinking", "thinking"]] as const) {
      rememberChoice("alice", styled(before), { ...chose, style: "foundation" });
      expect(rememberedChoice("alice", styled(before)).style).toBe("foundation");
      expect(rememberedChoice("alice", styled(after)).style).toBe(style);
    }
    // Kept when the hardest style had no questions of its own: now it has.
    localStorage.setItem("octos-learn-worksheet-choice:v1:alice", '{"style":"thinking","topic":"queues","profile_style":"olympiad"}');
    expect(rememberedChoice("alice", styled("olympiad"))).toMatchObject({ style: "challenge", topic: "queues" });
    // Kept by an earlier version, which had a switch for warm-ups.
    localStorage.setItem("octos-learn-worksheet-choice:v1:alice", '{"size":5,"style":"thinking","topic":"queues","warm_up":false,"profile_style":"foundation"}');
    expect(rememberedChoice("alice", profile)).toEqual({ style: "thinking", topic: "queues", question_count: 5, warmup_count: 3 });
    localStorage.setItem("octos-learn-worksheet-choice:v1:alice", '{"topic":"constructor"}');
    expect(rememberedChoice("alice", profile)).toEqual({ style: "foundation", topic: "mixed", question_count: 5, warmup_count: 3 });
  });
});
