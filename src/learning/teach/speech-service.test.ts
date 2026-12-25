import { act, renderHook } from "@testing-library/react";
import { resetClientServices } from "@/byok/services";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/i18n";
import { presenterLessonVoices, presenterVoiceNote, useSpeechService } from "./speech-service";

beforeEach(() => setLocale("en-US"));
afterEach(() => setLocale("zh-CN"));

it("narrates a lesson in its character's own voice for the learner's speech resource", () => {
  expect(presenterLessonVoices("moon-cat", "seed-tts-2.0")).toEqual({ "seed-tts-2.0": { id: "zh_female_shaoergushi_uranus_bigtts" } });
  expect(presenterLessonVoices("red-panda", "azure")).toEqual({ azure: { id: "en-US-AndrewNeural" } });
  // Legacy or missing characters are presented by the default one.
  expect(presenterLessonVoices("avatar-3", "seed-tts-1.0")).toEqual({ "seed-tts-1.0": { id: "zh_male_shaonianzixin_moon_bigtts" } });
  // A resource without the characters' voices uses the saved settings voice.
  expect(presenterLessonVoices("moon-cat", "custom-resource")).toBeNull();
  expect(presenterLessonVoices("moon-cat", undefined)).toBeNull();
});

it("tells the learner when the characters' voices cannot be used", () => {
  expect(presenterVoiceNote("on", "seed-tts-2.0")).toBeNull();
  expect(presenterVoiceNote("checking", undefined)).toBeNull();
  expect(presenterVoiceNote("on", "custom-resource")).toBe("Your speech service doesn't have these characters' voices, so your lesson will use the voice saved in Settings.");
  expect(presenterVoiceNote("unavailable", undefined)).toMatch(/captions only/);
});

const request = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", () => ({ getToken: () => "session", getSelectedProfileId: () => "learner", request }));

it("restores narration and the voice catalog after an automatic retry without remounting", async () => {
  vi.useFakeTimers();
  request.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
    profile_id: "learner",
    services: { tts: { enabled: true, provider: "volcano", has_credential: true,
      params: { resource_id: "seed-tts-2.0", voice: "voice" } } },
  });
  const hook = renderHook(useSpeechService);
  try {
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(hook.result.current.audio).toBe("unavailable");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(hook.result.current).toEqual({ audio: "on", resource: "seed-tts-2.0" });
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    hook.unmount();
    resetClientServices();
    vi.useRealTimers();
  }
});
