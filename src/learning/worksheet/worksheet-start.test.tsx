import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearnerProfileFields } from "../../../services/learning-history/learner-profile-contract.mjs";
import { rememberChoice, rememberedChoice } from "./worksheet-choice";
import type { QuizChoice } from "./worksheet-entry";
import { useWorksheetStart } from "./worksheet-start";

const { ask } = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("../learner-profile/use-learner-profile-prompt", () => ({ useLearnerProfilePrompt: () => ({ ask, dialog: null }) }));
vi.mock("../history/history-api", () => ({ openHistoryApi: async (token: string) => ({ owner: token.replace("token-", "") }) }));

const profile: LearnerProfileFields = { region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "foundation" };
const signIn = (account: string) => { localStorage.setItem("octos_session_token", `token-${account}`); window.dispatchEvent(new Event("octos:identity-changed")); };
function Bar({ onStart }: { onStart?: (choice: QuizChoice) => void }) { const { button, panel } = useWorksheetStart(onStart); return <>{button}{panel}</>; }
const open = async () => { fireEvent.click(screen.getByTestId("worksheet-start-button")); await screen.findByTestId("worksheet-start-panel"); };
const chosen = () => screen.getAllByRole("radio", { hidden: true }).filter((radio) => (radio as HTMLInputElement).checked).map((radio) => (radio as HTMLInputElement).value);

describe("starting a worksheet", () => {
  beforeEach(() => { localStorage.clear(); signIn("alice"); ask.mockReset().mockResolvedValue(profile); });
  afterEach(cleanup);

  it("starts from the profile's style and mixed topics, and remembers the next choice for this account only", async () => {
    const onStart = vi.fn();
    render(<Bar onStart={onStart} />);
    await open();
    expect(chosen()).toEqual(["foundation", "mixed"]);
    fireEvent.click(screen.getByText("思维进阶"));
    fireEvent.click(screen.getByText("排队与重叠"));
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).toHaveBeenCalledWith({ size: 5, style: "thinking", topic: "queues", warm_up: true });
    cleanup();
    render(<Bar onStart={vi.fn()} />);
    await open();
    expect(chosen()).toEqual(["thinking", "queues"]);
    act(() => signIn("bob"));
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
    await open();
    expect(chosen()).toEqual(["foundation", "mixed"]);
  });

  it("includes warm-ups unless they are switched off, and remembers that", async () => {
    const onStart = vi.fn(), box = () => screen.getByRole("checkbox", { name: "包含热身题", hidden: true }) as HTMLInputElement;
    render(<Bar onStart={onStart} />);
    await open();
    expect(box().checked).toBe(true);
    fireEvent.click(box());
    fireEvent.click(screen.getByTestId("worksheet-start"));
    expect(onStart).toHaveBeenCalledWith({ size: 5, style: "foundation", topic: "mixed", warm_up: false });
    cleanup();
    render(<Bar onStart={onStart} />);
    await open();
    expect(box().checked).toBe(false);
    act(() => signIn("bob"));
    await open();
    expect(box().checked).toBe(true);
  });

  it("goes on after a skipped profile, and opens nothing for an account that signed in meanwhile", async () => {
    let answer!: (value: null) => void;
    ask.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    render(<Bar onStart={vi.fn()} />);
    fireEvent.click(screen.getByTestId("worksheet-start-button"));
    await act(async () => answer(null));
    await screen.findByTestId("worksheet-start-panel");
    expect(chosen()).toEqual(["thinking", "mixed"]);
    fireEvent.click(screen.getByRole("button", { name: "取消", hidden: true }));
    fireEvent.click(screen.getByTestId("worksheet-start-button"));
    act(() => signIn("bob"));
    await act(async () => answer(null));
    await waitFor(() => expect(screen.getByTestId("worksheet-start-button")).toHaveProperty("disabled", false));
    expect(screen.queryByTestId("worksheet-start-panel")).toBeNull();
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

  it("follows a changed profile style, takes the style below for the hardest one, and survives damaged storage", () => {
    const styled = (challenge_style: LearnerProfileFields["challenge_style"]) => ({ ...profile, challenge_style });
    const chose = { size: 5, topic: "patterns", warm_up: false } as const;
    rememberChoice("alice", profile, { ...chose, style: "thinking" });
    expect(rememberedChoice("alice", profile)).toEqual({ ...chose, style: "thinking" });
    rememberChoice("alice", styled("thinking"), { ...chose, style: "thinking" });
    expect(rememberedChoice("alice", profile)).toEqual({ ...chose, style: "foundation" });
    // Both of these give the same questions, but going from one to the other is still a change of mind.
    for (const [before, after] of [["thinking", "olympiad"], ["olympiad", "thinking"]] as const) {
      rememberChoice("alice", styled(before), { ...chose, style: "foundation" });
      expect(rememberedChoice("alice", styled(before)).style).toBe("foundation");
      expect(rememberedChoice("alice", styled(after)).style).toBe("thinking");
    }
    localStorage.setItem("octos-learn-worksheet-choice:v1:alice", '{"topic":"constructor"}');
    expect(rememberedChoice("alice", profile)).toEqual({ size: 5, style: "foundation", topic: "mixed", warm_up: true });
  });
});
