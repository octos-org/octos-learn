import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/i18n";
import { getLearningSession } from "../learning-session-store";
import { RecordsPage } from "./records-page";

const mistakes = vi.hoisted(() => vi.fn());
vi.mock("../worksheet/worksheet-api", () => ({ openWorksheetApi: async () => ({ owner: "alice", mistakes }) }));
vi.mock("@/auth/auth-context", () => ({ useAuth: () => ({ token: "token" }) }));

const book = { open_count: 1, cleared_count: 3, open: [{
  family_id: "warm-up-add", topic: "arithmetic", session_id: "learn-original", last_missed_item_id: "q2", missed_count: 2,
  sample_prompt: "12 + 23 = ?", last_missed_at: "2026-12-01T00:00:00.000Z",
}] };
const mount = () => {
  const router = createMemoryRouter([{ path: "/records", element: <RecordsPage /> }, { path: "/board", element: <p>Board</p> }],
    { initialEntries: ["/records?tab=mistakes"] });
  render(<StrictMode><RouterProvider router={router} /></StrictMode>);
  return router;
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("octos_session_token", "token");
  localStorage.setItem("selected_profile", "alice");
  mistakes.mockReset().mockResolvedValue(book);
});
afterEach(() => { cleanup(); setLocale("zh-CN"); });

it("shows the active records tab, counts and sample, and launches a new review board", async () => {
  const router = mount();
  expect(screen.getByRole("tab", { name: "错题本" }).getAttribute("aria-selected")).toBe("true");
  expect(await screen.findByText("待消错 1 类 · 已消错 3 类")).toBeTruthy();
  for (const text of ["口算", "错过 2 次", "12 + 23 = ?"]) expect(screen.getByText(text)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "去做错题回炉卷" }));
  expect(router.state.location).toMatchObject({ pathname: "/board", search: "?worksheet=review" });
});

it("labels geometry mistakes in both languages", async () => {
  mistakes.mockResolvedValue({ ...book, open: [{ ...book.open[0], topic: "geometry" }] });
  mount();
  expect(await screen.findByText("图形与空间")).toBeTruthy();
  act(() => setLocale("en-US"));
  expect(await screen.findByText("Geometry & Spatial")).toBeTruthy();
});

it("can open an original sheet first seen on another device", async () => {
  setLocale("en-US");
  const router = mount();
  expect(await screen.findByText("Mental maths")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open original sheet" }));
  expect(getLearningSession("learn-original")).toMatchObject({ worksheet: true, status: "active" });
  expect(router.state.location).toMatchObject({ pathname: "/board", search: "?session=learn-original&view=worksheet&item=q2" });
});

it("distinguishes a retryable failure from an empty book with nothing to start", async () => {
  mistakes.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ open_count: 0, cleared_count: 4, open: [] });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "重试" }));
  expect(await screen.findByText(/没有待消的错题了/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "去做错题回炉卷" })).toBeNull();
});

it("drops prompts immediately when the selected profile changes", async () => {
  mount();
  await screen.findByText("12 + 23 = ?");
  await act(async () => {
    localStorage.setItem("selected_profile", "bob");
    window.dispatchEvent(new Event("octos:identity-changed"));
  });
  expect(screen.queryByText("12 + 23 = ?")).toBeNull();
  expect(mistakes).toHaveBeenCalledOnce();
});

it.each([["token", "bob"], ["new-token", "alice"], ["new-token", "bob"]])(
  "refuses a stale original before identity notifications arrive (%s, %s)", async (token, profile) => {
    const router = mount();
    const button = await screen.findByRole("button", { name: "查看原卷" });
    expect(mistakes).toHaveBeenCalledOnce();
    localStorage.setItem("octos_session_token", token);
    localStorage.setItem("selected_profile", profile);
    fireEvent.click(button);
    expect(getLearningSession("learn-original", "bob")).toBeNull();
    expect(getLearningSession("learn-original", "alice")).toBeNull();
    expect(router.state.location.pathname).toBe("/records");
  },
);

it("cancels the book request if unmounted during identity resolution", async () => {
  mount();
  cleanup();
  await act(async () => {});
  expect(mistakes).not.toHaveBeenCalled();
});
