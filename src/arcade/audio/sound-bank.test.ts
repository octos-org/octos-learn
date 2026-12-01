import { describe, expect, it } from "vitest";
import { barEvents, BARS, STEPS, THEMES } from "./music";
import { bankPlan, effectClip, effectTakes, LAYERS, pcm16Chunks, stemEvents, stepSeconds, trimSilence } from "./sound-bank";

describe("sound bank clips", () => {
  it("names one clip per distinct sound: levels where they change it, rounded durations, two takes of random sounds", () => {
    expect(effectClip("correct", { level: 4 }).id).toBe("correct-l4");
    // The chime climbs 11 steps; a longer streak, or none, reuses the ends.
    expect([effectClip("correct", { level: 30 }).id, effectClip("correct", { level: 0 }).id]).toEqual(["correct-l11", "correct-l1"]);
    expect([effectClip("clear", { level: 0 }).id, effectClip("tier", { level: 3 }).id]).toEqual(["clear-l1", "tier-l3"]);
    // Level and volume do not change a plain sound's clip; volume is applied when it plays.
    expect(effectClip("hop", { level: 5, volume: 0.8 }).id).toBe("hop");
    expect(effectClip("scratch", { duration: 0.22 }, 1).id).toBe("scratch-d0.2-v1");
    expect(effectClip("rub").id).toBe("rub-d0.5");
    expect(effectTakes("sparkle").map(take => take.id)).toEqual(["sparkle-v0", "sparkle-v1"]);
    expect(effectTakes("miss").map(take => take.id)).toEqual(["miss"]);
  });

  it("plans every round clip once, the countdown's first and the tune's streak layers last", () => {
    const plan = bankPlan();
    const ids = plan.map(clip => clip.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, 2)).toEqual(["tick", "go"]);
    expect(ids.indexOf("stem-0")).toBeLessThan(ids.indexOf("hop"));
    expect(ids.slice(-3)).toEqual(["stem-1", "stem-2", "stem-3"]);
    expect(ids.filter(id => id.startsWith("correct-"))).toHaveLength(11);
    expect(ids.every(id => /^[A-Za-z0-9._-]{1,96}$/.test(id))).toBe(true);
  });
});

describe("tune stems", () => {
  it("splits each tune into layers that add up to the full tune at the top layer", () => {
    for (const theme of Object.values(THEMES)) {
      const all = Array.from({ length: LAYERS }, (_, layer) => stemEvents(theme, layer)).flat();
      const full = Array.from({ length: BARS }, (_, bar) => barEvents(theme, bar, 3)).flat();
      expect(all).toHaveLength(full.length);
      const sorted = (events: Array<{ voice: string; step: number; notes: number[] }>) => events.map(e => `${e.voice}:${e.step}:${e.notes.join(".")}`).sort();
      expect(sorted(all.map(({ event }) => event))).toEqual(sorted(full));
    }
  });

  it("times notes from the first bar, with the theme's swing on the off-beats", () => {
    const theme = THEMES["margin-run"];
    const step = stepSeconds(theme);
    const events = stemEvents(theme, 0);
    const loop = BARS * STEPS * step;
    expect(events.every(({ at }) => at >= 0 && at < loop)).toBe(true);
    const offBeat = events.find(({ event }) => event.step === 3);
    expect(offBeat?.at).toBeCloseTo(3 * step + theme.swing * step, 6);
    const onBeat = events.find(({ event }) => event.step === 4);
    expect(onBeat?.at).toBeCloseTo(4 * step, 6);
  });
});

describe("clip samples", () => {
  it("drops the silence after a sound but keeps a tune's full pass", () => {
    const samples = new Float32Array(1000);
    samples[100] = 0.5;
    expect(trimSilence(samples).length).toBe(117);
    expect(trimSilence(samples, 800).length).toBe(800);
    expect(trimSilence(new Float32Array(10)).length).toBe(10);
  });

  it("encodes 16-bit little-endian PCM in base64 chunks", () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1, -1, 2]);
    const chunks = pcm16Chunks(samples, 4);
    expect(chunks).toHaveLength(2);
    const decoded = chunks.flatMap(chunk => {
      const bytes = Uint8Array.from(atob(chunk), char => char.charCodeAt(0));
      const view = new DataView(bytes.buffer);
      return Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true));
    });
    expect(decoded).toEqual([0, 16384, -16383, 32767, -32767, 32767]);
    expect(pcm16Chunks(new Float32Array(0))).toEqual([""]);
  });
});
