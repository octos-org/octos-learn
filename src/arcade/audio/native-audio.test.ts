import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEMES, type Theme } from "./music";
import { bankVersion, forgetBanks, NATIVE_SOUND_EVENT, NativeRoundAudio, prepareRoundSounds, type NativeSoundApi } from "./native-audio";
import { stepSeconds, type ClipSpec } from "./sound-bank";

/** A stand-in for the app's OctosNativeSound: records what the page sends. */
function fakeApp(stored: string[] = [], loadDelayMs = 0) {
  const commands: Array<Record<string, unknown>> = [];
  const uploads: string[] = [];
  // The app keeps what it was given: the stored clips and every upload of that theme.
  const kept = (theme: string) => [...stored, ...uploads.filter(id => id.startsWith(`${theme}/`)).map(id => id.slice(theme.length + 1))];
  const answer = (version: string, theme: string, loaded: boolean) =>
    setTimeout(() => window.dispatchEvent(new CustomEvent(NATIVE_SOUND_EVENT, { detail: { type: "bank", version, theme, loaded, clips: kept(theme) } })), loaded ? loadDelayMs : 0);
  const api: NativeSoundApi = {
    describe: () => JSON.stringify({ available: true, sampleRate: 32000 }),
    open: (version, theme) => answer(version, theme, true),
    list: (version, theme) => answer(version, theme, false),
    putClip: (_version, theme, id, _base64, index, count) => {
      if (index === count - 1) uploads.push(`${theme}/${id}`);
      return true;
    },
    command: json => commands.push(JSON.parse(json) as Record<string, unknown>),
  };
  return { api, commands, uploads };
}

const rendered: string[] = [];
/** A renderer that takes 10 ms a clip, so the queue's order shows. */
const render = async (theme: Theme, clip: ClipSpec) => {
  rendered.push(theme.id === "margin-run" ? clip.id : `${theme.id}/${clip.id}`);
  await new Promise(resolve => setTimeout(resolve, 10));
  return new Float32Array(clip.kind === "stem" ? 64 : 8);
};

const flush = async (times = 200) => {
  for (let i = 0; i < times; i++) await vi.advanceTimersByTimeAsync(1);
};

describe("the Android app's round audio", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    forgetBanks();
    rendered.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("renders the round's clips once, most needed first, and skips those the app already keeps", async () => {
    const { api, uploads } = fakeApp(["tick"]);
    new NativeRoundAudio(api, "margin-run", { music: true, effects: true }, render);
    await flush(1500);
    expect(rendered[0]).toBe("go");
    expect(rendered).not.toContain("tick");
    expect(rendered.indexOf("stem-0")).toBeLessThan(rendered.indexOf("hop"));
    expect(uploads).toEqual(rendered.map(id => `margin-run/${id}`));
    // A second round of the same theme renders nothing again.
    new NativeRoundAudio(api, "margin-run", { music: true, effects: true }, render);
    const before = rendered.length;
    await flush(50);
    expect(rendered.length).toBe(before);
  });

  it("plays a ready clip at once with its volume and delay, and a missing one first when it is quick to make", async () => {
    const { api, commands } = fakeApp(["miss"]);
    const audio = new NativeRoundAudio(api, "margin-run", { music: true, effects: true }, render);
    await flush(1);
    audio.play("miss", { volume: 0.5, delay: 0.1 });
    expect(commands.at(-1)).toEqual({ op: "play", theme: "margin-run", id: "miss", gain: 0.5, delay: 0.1 });
    audio.play("rain", { duration: 1.4 });
    await flush(25);
    // Rendered right after the clip already being made, ahead of the rest, then played.
    expect(rendered[0]).toBe("tick");
    expect(rendered[1]).toMatch(/^rain-d1\.4-v[01]$/);
    expect(commands.some(command => command.op === "play" && String(command.id).startsWith("rain-d1.4"))).toBe(true);
  });

  it.each([
    { loadMs: 100, expected: ["tick"] },
    { loadMs: 1000, expected: [] },
  ])("waits for a kept clip to load and skips late effects ($loadMs ms)", async ({ loadMs, expected }) => {
    vi.stubEnv("VITE_BUILD_REVISION", "29e74a0");
    const { api, commands } = fakeApp(["tick", "stem-0"], loadMs);
    window.OctosNativeSound = api;
    try {
      // The menu learned that the app keeps these clips on disk.
      prepareRoundSounds(["margin-run"], render);
      await flush(5);
      const audio = new NativeRoundAudio(api, "margin-run", { music: true, effects: true }, render);
      audio.play("tick");
      audio.startMusic();
      expect(commands.filter(command => command.op === "play" || command.op === "music")).toEqual([]);
      // Once loaded, the tune starts and the waiting tick plays (or is dropped when later than 250 ms).
      await flush(loadMs + 100);
      expect(commands.find(command => command.op === "music")?.stems).toEqual(["stem-0", null, null, null]);
      expect(commands.filter(command => command.op === "play").map(command => command.id)).toEqual(expected);
      audio.play("tick");
      expect(commands.at(-1)).toMatchObject({ op: "play", id: "tick" });
      expect(rendered).not.toContain("tick");
      audio.dispose();
    } finally {
      delete window.OctosNativeSound;
      vi.unstubAllEnvs();
    }
  });

  it("starts the tune when its base layer is ready, adds later layers and follows the streak", async () => {
    const { api, commands } = fakeApp(["stem-0", "stem-1"]);
    const audio = new NativeRoundAudio(api, "star-sketch", { music: true, effects: true }, render);
    await flush(1);
    audio.setStreak(5);
    audio.startMusic();
    const music = commands.find(command => command.op === "music");
    expect(music).toEqual({ op: "music", theme: "star-sketch", stems: ["stem-0", "stem-1", null, null], stepSeconds: stepSeconds(THEMES["star-sketch"]), steps: 128, layer: 2 });
    await flush(1500);
    expect(commands.filter(command => command.op === "stem").map(command => command.layer)).toEqual([2, 3]);
    audio.setStreak(0);
    expect(commands.at(-1)).toEqual({ op: "layer", layer: 0 });
    audio.stopMusic(0.3);
    expect(commands.at(-1)).toEqual({ op: "stopMusic", fade: 0.3 });
  });

  it("passes the sound switches, pause and the end of the round to the app", async () => {
    const { api, commands } = fakeApp();
    const audio = new NativeRoundAudio(api, "up-the-page", { music: false, effects: true }, render);
    expect(commands[0]).toEqual({ op: "gains", music: 0, effects: 1 });
    audio.setSettings({ music: true, effects: false });
    expect(commands.at(-1)).toEqual({ op: "gains", music: 1, effects: 0 });
    audio.play("hop");
    expect(commands.at(-1)?.op).toBe("gains");
    audio.unlock();
    audio.pause();
    audio.resume();
    audio.dispose();
    expect(commands.slice(-4).map(command => command.op)).toEqual(["resume", "pause", "resume", "stopAll"]);
  });

  it("renders the menus' games in the background, one clip at a time, and the playing round's first", async () => {
    vi.stubEnv("VITE_BUILD_REVISION", "29e74a0");
    const { api } = fakeApp();
    window.OctosNativeSound = api;
    try {
      prepareRoundSounds(["paper-glider", "star-sketch"], render);
      prepareRoundSounds(["paper-glider"], render);
      await flush(30);
      expect(rendered.slice(0, 2)).toEqual(["paper-glider/tick", "paper-glider/go"]);
      // A round of another game starts: its clips come next, ahead of the menus' queue.
      const round = new NativeRoundAudio(api, "up-the-page", { music: true, effects: true }, render);
      await flush(30);
      const first = rendered.findIndex(id => id.startsWith("up-the-page/"));
      expect(rendered.slice(first, first + 2)).toEqual(["up-the-page/tick", "up-the-page/go"]);
      // While the round plays, the other games wait, even once its own clips are done.
      await flush(1500);
      expect(rendered.slice(first).filter(id => !id.startsWith("up-the-page/")).length).toBe(0);
      round.dispose();
      await flush(3000);
      // Every clip once per game, none twice.
      expect(new Set(rendered).size).toBe(rendered.length);
      expect(rendered.filter(id => id.startsWith("star-sketch/")).length).toBe(rendered.filter(id => id.startsWith("paper-glider/")).length);
    } finally {
      delete window.OctosNativeSound;
      vi.unstubAllEnvs();
    }
  });

  it("keeps clips on disk only for a committed build", () => {
    expect(bankVersion("29e74a0")).toBe("29e74a0-pcm16-32k");
    expect(bankVersion("29e74a0（本地修改）")).toBe("");
    expect(bankVersion("")).toBe("");
  });
});
