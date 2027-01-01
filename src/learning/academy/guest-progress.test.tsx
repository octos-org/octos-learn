import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BrowserLessonSession, parseCanonicalJsonl } from "octos-lesson-language/web-runtime";
import source from "../oll/fixtures/unit-circle-sine.canonical.jsonl?raw";
import { tr } from "@/i18n";
import { PlaybackHistoryCapture } from "../history/playback-recorder";
import { clearGuestProgress, guestPlaybackBinding, noteGuestCourse, useGuestProgress } from "./guest-progress";
import { RecordsPage } from "./records-page";
import { AchievementsPage } from "./achievements-page";

const auth = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("@/auth/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/api/client", async original => ({ ...(await original<object>()), getToken: () => auth.token }));
const pack = { packId: "g10-sine-transform", version: "1.0.0", title: "Sine curve" };
const onBeat = vi.fn();
const classroom = () => {
  const capture = new PlaybackHistoryCapture("guest", guestPlaybackBinding(pack, onBeat));
  const lesson = new BrowserLessonSession(parseCanonicalJsonl(source), {
    load: () => undefined, save: capture.write, remove() {},
    saveStudentTaskProgress: (key, value) => capture.write(`${key}:student-task-progress:v1`, value),
  }, "guest", { reducedMotion: true });
  capture.bind(lesson);
  return { lesson, capture };
};
beforeEach(() => {
  auth.token = null;
  onBeat.mockClear();
  clearGuestProgress();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  clearGuestProgress();
});

it("observes real lesson playback without crediting a link, a manual skip or a replay as another star", () => {
  noteGuestCourse({ ...pack, completed: false });
  const { result } = renderHook(useGuestProgress);
  const { lesson, capture } = classroom();
  capture.withReason("skip", () => lesson.advanceBeat());
  capture.withReason("seek", () => lesson.seekToStep(lesson.outline.at(-1)!.id, "end"));
  expect(result.current.topics).toHaveLength(0);
  expect(result.current.achievements).toHaveLength(0);
  expect(onBeat).not.toHaveBeenCalled();
  vi.useFakeTimers();
  for (let i = 1; i <= 2; i++) {
    act(() => { capture.withReason("seek", () => lesson.reset()); lesson.play(); vi.runAllTimers(); });
    expect(onBeat).toHaveBeenCalledTimes(lesson.outline.flatMap(step => step.beats).length * i);
    expect(result.current.visits).toHaveLength(1);
    expect(result.current.topics.map(t => [t.topic_id, t.state])).toEqual([["cn:math:g10:sine-transform", "explored"]]);
    expect(result.current.achievements.map(a => a.achievement_id)).toEqual(["first-footprint"]);
  }
  expect(fetch).not.toHaveBeenCalled();
});

it.each([true, false])("uses the actual task evidence for progress, with hints = %s", hinted => {
  const { lesson, capture } = classroom();
  capture.withReason("restore", () => lesson.seek(lesson.projection.total_operations));
  if (hinted) lesson.requestStudentTaskHint(lesson.studentTasks[0].task_id);
  const operation = lesson.beginStudentVariableOperation("theta", { control: "slider", input: "mouse" });
  lesson.commitStudentVariableOperation(operation, Math.PI / 2);
  const { result } = renderHook(useGuestProgress);
  expect(result.current.topics[0].evidence.task_attempts).toBe(1);
  expect(result.current.topics[0].state).toBe(hinted ? "practising" : "did-it");
  expect(result.current.achievements.map(a => a.achievement_id)).toEqual(hinted ? [] : ["did-it-alone", "first-star"]);
  expect(sessionStorage.getItem("octos:guest-courses:v1")).not.toContain(String(Math.PI / 2));
});

it("only counts the primary topic and never uploads guest answers or touches a member's data", () => {
  const area = { ...pack, packId: "g5-area-dissection" };
  const binding = guestPlaybackBinding(area);
  const draft = { kind: "beat_completed" as const, runKey: "local", data: { beat_id: "a" } };
  binding.recorder.record(draft);
  binding.recorder.record({ kind: "task_attempt", runKey: "local", data: { result: "failed", value: "private-value" } });
  const { result } = renderHook(useGuestProgress);
  expect(result.current.topics.map(t => t.topic_id)).toEqual(["cn:math:g5:polygon"]);
  expect(result.current.topics[0].state).toBe("practising");
  expect(sessionStorage.getItem("octos:guest-courses:v1")).not.toContain("private-value");
  auth.token = "signed-in";
  act(() => { clearGuestProgress(); binding.recorder.record(draft); });
  expect(result.current.visits).toHaveLength(0);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps guest records, topic evidence and medals local, with no account panel reads", async () => {
  guestPlaybackBinding(pack).recorder.record({ kind: "beat_completed", runKey: "guest", data: { beat_id: "one" } });
  const records = render(<MemoryRouter initialEntries={["/records?topic=cn:math:g10:sine-transform"]}><RecordsPage /></MemoryRouter>);
  expect(screen.getByText(pack.title)).toBeTruthy();
  expect(screen.getByRole("link", { name: tr("重新打开") }).getAttribute("href")).toBe("/course/g10-sine-transform?version=1.0.0");
  records.unmount();
  const medals = render(<MemoryRouter><AchievementsPage /></MemoryRouter>);
  expect(medals.container.querySelectorAll(".academy-medal-button:not([data-locked])")).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
});
