import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HistoryRequestError } from "@/learning/history/history-api";
import { ProfileTab } from "./profile-tab";
import type { Profile } from "./settings-api";

const calls: string[] = [];
const service = vi.hoisted(() => ({ owner: "alice", remove: vi.fn(), putBack: vi.fn(), account: vi.fn() }));
const stored = { owner: "alice", revision: 1, updated_at: "x", region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" };
vi.mock("@/learning/history/history-api", async (original) => ({ ...await original<object>(), openHistoryApi: async () => ({ owner: service.owner,
  learnerProfile: async () => ({ revision: 1, learner_profile: stored }), deleteLearnerProfile: service.remove, saveLearnerProfile: service.putBack }) }));
vi.mock("./settings-api", async (original) => ({ ...await original<object>(), deleteAdminProfile: service.account }));

const KEY = "octos-learn-learner-profile:v1:alice";
const profile = { id: "alice", name: "Alice", enabled: true, data_dir: null, created_at: "", updated_at: "", config: { admin_mode: false, env_vars: {} }, status: { running: false } } as unknown as Profile;
const remove = async () => {
  render(<ProfileTab profile={profile} onProfileUpdated={() => undefined} canDeleteProfile />);
  fireEvent.click(screen.getByRole("button", { name: /Delete Profile|删除/u }));
  const dialog = screen.getByRole("dialog");
  await act(async () => { fireEvent.click([...dialog.querySelectorAll("button")].at(-1)!); });
};
beforeEach(() => {
  localStorage.clear(); calls.length = 0; service.owner = "alice";
  localStorage.setItem("octos_session_token", "token");
  localStorage.setItem(KEY, JSON.stringify({ saved: stored, revision: 1, pending: { fields: stored, base_revision: 1 } }));
  service.remove.mockReset().mockImplementation(async () => { calls.push("learner profile"); return { revision: 2 }; });
  service.account.mockReset().mockImplementation(async () => { calls.push("account"); });
  service.putBack.mockReset().mockResolvedValue({ status: "saved", revision: 3, learner_profile: stored });
});
afterEach(cleanup);

it("deletes the learner profile with the account, while the login still works", async () => {
  await remove();
  expect(calls).toEqual(["learner profile", "account"]);
  expect(localStorage.getItem(KEY)).toBeNull();
  expect(service.putBack).not.toHaveBeenCalled();
});

it("deletes nothing when the learner profile cannot be deleted, and puts it back when the account cannot", async () => {
  service.remove.mockRejectedValueOnce(new HistoryRequestError(502, "down"));
  await remove();
  expect(service.account).not.toHaveBeenCalled();
  expect(localStorage.getItem(KEY)).not.toBeNull();
  cleanup();
  service.account.mockRejectedValueOnce(new Error("forbidden"));
  await remove();
  expect(service.putBack).toHaveBeenCalledExactlyOnceWith({ region_curriculum: "cn_mainland", grade_term: "primary_2_spring", challenge_style: "thinking" }, 2);
});

it("leaves the signed-in account's learner profile alone when another one is deleted", async () => {
  service.owner = "admin";
  await remove();
  expect([calls, localStorage.getItem(KEY)]).toEqual([["account"], null]);
});
