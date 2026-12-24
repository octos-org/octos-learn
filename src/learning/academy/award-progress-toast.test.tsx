import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { tr } from "@/i18n";
import { HistoryAccountChanged, HistoryApi, openHistoryApi, type AchievementList, type AchievementProgress, type EarnedAchievement } from "../history/history-api";
import {
  AWARDS_EARNED_EVENT, AWARDS_PROGRESS_EVENT, AWARDS_SYNC_EVENT, announceNewAwards, announceProgressChanges, holdAwards, muteAwardVoice,
  resetProgressBaselines, syncEarnedAwards, type AchievementProgressBatch,
} from "./award-events";
import { AwardHost } from "./award-host";

vi.mock("../history/history-api", async original => ({ ...await original<object>(), openHistoryApi: vi.fn() }));

const goal = "topic-intervals-10";
const row = (current: number, achievement_id = goal, target = 10) => ({ achievement_id, current, target });
const list = (...progress: AchievementProgress[]): AchievementList => ({
  through: 0, rules_version: "achievements-v4", achievements: [], progress,
});
const earned = (achievement_id: string): EarnedAchievement => ({
  achievement_id, evidence_event_id: achievement_id, earned_at: "2026-12-01", awarded_at: "2026-12-01",
  scope: "", topic_name: null, teacher_id: null, new: true,
});
const update = (current: number) => announceProgressChanges("owner", list(row(current)));
const batches: AchievementProgressBatch[] = [];
const record = (event: Event) => batches.push((event as CustomEvent<AchievementProgressBatch>).detail);

beforeEach(() => {
  window.addEventListener(AWARDS_PROGRESS_EVENT, record);
  muteAwardVoice("test", true);
});

afterEach(() => {
  cleanup();
  window.removeEventListener(AWARDS_PROGRESS_EVENT, record);
  batches.length = 0;
  resetProgressBaselines();
  holdAwards("lesson", false);
  muteAwardVoice("test", false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(openHistoryApi).mockReset();
  localStorage.clear();
});

it("snapshots each owner silently, tracks decreases and omissions and only announces new gains", () => {
  update(5);
  announceProgressChanges("other", list(row(7)));
  update(5);
  update(3);
  expect(batches).toEqual([]);
  update(4);
  announceProgressChanges("other", list(row(9)));
  announceProgressChanges("owner", list());
  update(1);
  update(0);
  update(2);
  expect(batches.map(batch => batch.items[0])).toEqual([
    { ...row(4), previous: 3 }, { ...row(9), previous: 7 }, { ...row(1), previous: 0 }, { ...row(2), previous: 0 },
  ]);
});

it("skips hidden, unknown, completed and earned rows, then ranks by ratio, gain and catalog order", () => {
  update(4);
  announceProgressChanges("owner", {
    ...list(row(9, "worksheet-eagle-eye"), row(10, "ten-stars"), row(9, "worksheet-ten"), row(9, "unknown"),
      row(6, "topic-patterns-10"), row(6, "topic-queues-10"), row(6), row(2, "worksheet-three", 3), row(9, "worksheet-right-20", 20)),
    achievements: [earned("worksheet-ten")],
  });
  expect(batches).toEqual([{ items: [
    { ...row(2, "worksheet-three", 3), previous: 0 },
    { ...row(6, "topic-queues-10"), previous: 0 },
    { ...row(6, "topic-patterns-10"), previous: 0 },
    { ...row(6), previous: 4 },
    { ...row(9, "worksheet-right-20", 20), previous: 0 },
  ] }]);
  announceProgressChanges("owner", list(row(9, "worksheet-ten")));
  expect(batches).toHaveLength(1);
});

it("primes once on mount and again on profile and cross-tab login changes through real achievement reads", async () => {
  localStorage.setItem("octos_session_token", "first");
  let current = 4;
  const fetcher = vi.fn(async () => Response.json(list(row(current))));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  vi.mocked(openHistoryApi).mockImplementation(async token => new HistoryApi({ owner: localStorage.getItem("selected_profile") ?? "owner", token }, fetcher));
  await act(async () => { render(<StrictMode><AwardHost /></StrictMode>); });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(batches).toHaveLength(0);
  current = 6;
  await act(async () => { await api.achievements(); });
  expect(screen.getByRole("status").textContent).toContain(tr("植树小工程师"));
  expect(screen.getByText("6 / 10")).toBeTruthy();
  expect(screen.getByText("+2")).toBeTruthy();
  const bar = screen.getByRole("status").querySelector("i")!;
  expect(bar.style.getPropertyValue("--from")).toBe("0.4");
  expect(bar.style.transform).toBe("scaleX(0.6)");
  current = 7;
  localStorage.setItem("selected_profile", "next");
  await act(async () => { window.dispatchEvent(new Event("octos:identity-changed")); });
  expect(screen.queryByRole("status")).toBeNull();
  await act(async () => { window.dispatchEvent(new Event("storage")); });
  expect(fetcher).toHaveBeenCalledTimes(3);
  current = 8;
  localStorage.setItem("octos_session_token", "second");
  await act(async () => { window.dispatchEvent(new Event("storage")); });
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(openHistoryApi).toHaveBeenLastCalledWith("second");
  expect(batches).toHaveLength(1);
});

it("ignores a read that finishes after a profile switch under the same login", async () => {
  const api = new HistoryApi({ owner: "owner", token: "first" }, async () => Response.json(list(row(6))), () => "first");
  const pending = api.achievements();
  localStorage.setItem("selected_profile", "next");
  window.dispatchEvent(new Event("octos:identity-changed"));
  await expect(pending).rejects.toBeInstanceOf(HistoryAccountChanged);
  update(7);
  expect(batches).toHaveLength(0);
});

it("queues behind holds and shows each batch for 3.6 seconds, cleaning up the timer on unmount", () => {
  vi.useFakeTimers();
  holdAwards("lesson", true);
  const view = render(<AwardHost />);
  act(() => {
    update(1);
    update(2);
    announceProgressChanges("owner", list(row(3), row(1, "worksheet-three", 3), row(2, "worksheet-ten"), row(1, "ten-stars")));
    vi.advanceTimersByTime(4000);
  });
  expect(screen.queryByRole("status")).toBeNull();
  act(() => holdAwards("lesson", false));
  expect(screen.getByText("2 / 10")).toBeTruthy();
  act(() => vi.advanceTimersByTime(3599));
  expect(screen.getByText("2 / 10")).toBeTruthy();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText("3 / 10")).toBeTruthy();
  expect(screen.getByText(tr("+{{count}} 项成就进度提升", { count: 1 }))).toBeTruthy();
  act(() => vi.advanceTimersByTime(3600));
  expect(screen.queryByRole("status")).toBeNull();
  act(() => update(4));
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("waits for the full ceremony and drops a goal earned while its progress was on hold", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  holdAwards("lesson", true);
  render(<AwardHost />);
  act(() => {
    update(2);
    announceProgressChanges("owner", list(row(3), row(2, "worksheet-three", 3)));
    const awards = [earned("worksheet-three")];
    syncEarnedAwards(awards);
    announceNewAwards(awards);
    holdAwards("lesson", false);
  });
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: tr("关闭") }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("3 / 10");
  expect(screen.queryByText("2 / 3")).toBeNull();
});

it.each(["crew:token_cleared", "octos:identity-changed"])("clears waiting batches and snapshots on %s", name => {
  holdAwards("lesson", true);
  render(<AwardHost />);
  act(() => {
    update(1);
    update(2);
    window.dispatchEvent(new Event(name));
    update(5);
    holdAwards("lesson", false);
  });
  expect(batches).toHaveLength(1);
  expect(screen.queryByRole("status")).toBeNull();
  expect(openHistoryApi).not.toHaveBeenCalled();
});

it("rejects a stale API owner before issuing a read, including host priming", async () => {
  localStorage.setItem("octos_session_token", "first");
  localStorage.setItem("selected_profile", "other");
  const fetcher = vi.fn(async () => Response.json({ ...list(row(4)), achievements: [earned("worksheet-five")] }));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  await expect(api.achievements()).rejects.toBeInstanceOf(HistoryAccountChanged);
  vi.mocked(openHistoryApi).mockResolvedValue(api);
  const read = vi.spyOn(api, "achievements");
  await act(async () => { render(<AwardHost />); });
  expect(read).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  act(() => update(6));
  expect(batches).toHaveLength(0);
});

it.each(["selected_profile", "octos_session_token"])("rejects a change of %s during body parsing", async key => {
  localStorage.setItem("octos_session_token", "first");
  localStorage.setItem("selected_profile", "owner");
  const listener = vi.fn();
  window.addEventListener(AWARDS_EARNED_EVENT, listener);
  const response = Response.json({});
  vi.spyOn(response, "json").mockImplementation(async () => {
    localStorage.setItem(key, "other");
    return { ...list(row(4)), achievements: [earned("worksheet-five")] };
  });
  const api = new HistoryApi({ owner: "owner", token: "first" }, async () => response);
  await expect(api.achievements()).rejects.toBeInstanceOf(HistoryAccountChanged);
  window.removeEventListener(AWARDS_EARNED_EVENT, listener);
  expect(listener).not.toHaveBeenCalled();
  update(6);
  expect(batches).toHaveLength(0);
});

it.each(["host", "page"])("shares one read when the %s starts first and keeps it through same-owner resolution", async first => {
  localStorage.setItem("octos_session_token", "first");
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  const api = () => new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  vi.mocked(openHistoryApi).mockResolvedValue(api());
  let page = first === "page" ? api().achievements() : undefined;
  await act(async () => { render(<StrictMode><AwardHost /></StrictMode>); });
  page ??= api().achievements();
  expect(fetcher).toHaveBeenCalledTimes(1);
  finish(Response.json(list(row(4))));
  await page;
  localStorage.setItem("selected_profile", "owner");
  await act(async () => { window.dispatchEvent(new Event("octos:identity-changed")); });
  expect(fetcher).toHaveBeenCalledTimes(1);
  act(() => update(6));
  expect(batches[0].items).toEqual([{ ...row(6), previous: 4 }]);
});

it("skips host priming if a page already supplied the baseline", async () => {
  localStorage.setItem("octos_session_token", "first");
  const fetcher = vi.fn(async () => Response.json(list(row(4))));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  await api.achievements();
  vi.mocked(openHistoryApi).mockResolvedValue(api);
  await act(async () => { render(<AwardHost />); });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps the active host read when selection resolves to its owner and a page joins", async () => {
  localStorage.setItem("octos_session_token", "first");
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  vi.mocked(openHistoryApi).mockResolvedValue(api);
  const read = vi.spyOn(api, "achievements");
  await act(async () => { render(<AwardHost />); });
  expect(fetcher).toHaveBeenCalledTimes(1);
  localStorage.setItem("selected_profile", "owner");
  await act(async () => { window.dispatchEvent(new Event("octos:identity-changed")); });
  const page = api.achievements();
  expect(openHistoryApi).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  finish(Response.json(list(row(4))));
  await expect(Promise.all([read.mock.results[0].value, page])).resolves.toEqual([list(row(4)), list(row(4))]);
});

it("rejects an aborted subscriber immediately while the other subscriber keeps the read", async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher, () => "first");
  const controller = new AbortController();
  const cancelled = api.achievements({ signal: controller.signal });
  const remaining = api.achievements();
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
  finish(Response.json(list(row(4))));
  await expect(remaining).resolves.toEqual(list(row(4)));
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("aborts abandoned priming and ignores even a response that disregards cancellation", async () => {
  localStorage.setItem("octos_session_token", "first");
  let finish!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  const api = new HistoryApi({ owner: "owner", token: "first" }, (_, init) => {
    signal = init?.signal ?? undefined;
    return new Promise(resolve => { finish = resolve; });
  });
  const read = vi.spyOn(api, "achievements");
  vi.mocked(openHistoryApi).mockResolvedValue(api);
  const listener = vi.fn();
  window.addEventListener(AWARDS_EARNED_EVENT, listener);
  const view = render(<AwardHost />);
  await act(async () => {});
  view.unmount();
  expect(signal?.aborted).toBe(true);
  finish(Response.json({ ...list(row(4)), achievements: [earned("worksheet-thirty")] }));
  await expect(read.mock.results[0].value).rejects.toMatchObject({ name: "AbortError" });
  window.removeEventListener(AWARDS_EARNED_EVENT, listener);
  expect(listener).not.toHaveBeenCalled();
  update(6);
  expect(batches).toHaveLength(0);
});

it("celebrates a delayed new award once without syncing stale awards or repeating progress", async () => {
  let finish!: (response: Response) => void;
  const award = earned("worksheet-five");
  const latest = { ...list(row(6)), through: 6, achievements: [{ ...award, new: false }] };
  const fetcher = vi.fn(async () => Response.json(latest))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher, () => "first");
  announceProgressChanges("owner", { ...list(row(4)), through: 4 });
  const ceremony = vi.fn(), sync = vi.fn();
  window.addEventListener(AWARDS_EARNED_EVENT, ceremony);
  window.addEventListener(AWARDS_SYNC_EVENT, sync);
  try {
    const delayed = api.achievements();
    await api.achievements({ refresh: true });
    finish(Response.json({ ...list(row(4)), through: 5, achievements: [award] }));
    await delayed;
    expect(ceremony).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0][0].detail).toEqual(latest.achievements);
    announceNewAwards([award]);
    await api.achievements();
    expect(ceremony).toHaveBeenCalledTimes(1);
    expect(ceremony.mock.calls[0][0].detail).toEqual([award]);
    expect(batches).toEqual([{ items: [{ ...row(6), previous: 4 }] }]);
  } finally {
    window.removeEventListener(AWARDS_EARNED_EVENT, ceremony);
    window.removeEventListener(AWARDS_SYNC_EVENT, sync);
  }
});

it("prunes held rows earned elsewhere, promotes overflow and removes empty batches", async () => {
  const ids = [goal, "worksheet-ten", "ten-stars", "topic-patterns-10", "topic-queues-10"];
  let completed: string[] = [];
  const api = new HistoryApi({ owner: "owner", token: "first" }, async () => Response.json({
    ...list(), achievements: completed.map(id => ({ ...earned(id), new: false })),
  }), () => "first");
  holdAwards("lesson", true);
  render(<AwardHost />);
  act(() => {
    announceProgressChanges("owner", list());
    announceProgressChanges("owner", list(...ids.map((id, i) => row(9 - i, id))));
  });
  completed = [ids[0]];
  await act(async () => { await api.achievements(); holdAwards("lesson", false); });
  expect(screen.queryByText("9 / 10")).toBeNull();
  expect(screen.getByText("6 / 10")).toBeTruthy();
  expect(screen.getByText(tr("+{{count}} 项成就进度提升", { count: 1 }))).toBeTruthy();
  completed = [ids[0], ids[4]];
  await act(async () => { await api.achievements(); });
  expect(screen.getByRole("status").querySelector("small")).toBeNull();
  completed = ids;
  await act(async () => { await api.achievements(); });
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps one identity lookup when login resolves the selected profile before priming", async () => {
  localStorage.setItem("octos_session_token", "first");
  let resolve!: (api: HistoryApi) => void;
  vi.mocked(openHistoryApi).mockImplementation(() => new Promise(done => { resolve = done; }));
  const fetcher = vi.fn(async () => Response.json(list(row(4))));
  await act(async () => { render(<AwardHost />); });
  localStorage.setItem("selected_profile", "owner");
  await act(async () => {
    window.dispatchEvent(new Event("octos:identity-changed"));
    resolve(new HistoryApi({ owner: "owner", token: "first" }, fetcher));
  });
  expect(openHistoryApi).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps a shared page read active when the host unmounts", async () => {
  localStorage.setItem("octos_session_token", "first");
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  const api = new HistoryApi({ owner: "owner", token: "first" }, fetcher);
  vi.mocked(openHistoryApi).mockResolvedValue(api);
  const view = render(<AwardHost />);
  await act(async () => {});
  const page = api.achievements();
  view.unmount();
  finish(Response.json(list(row(4))));
  await expect(page).resolves.toEqual(list(row(4)));
  expect(fetcher).toHaveBeenCalledTimes(1);
  update(6);
  expect(batches[0].items).toEqual([{ ...row(6), previous: 4 }]);
});
