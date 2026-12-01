// A theme's sounds as clips (plan §5.9), for the Android app's native player.
// Each sound effect and each streak layer of the tune is rendered offline with
// the same synth, sounds and mix as the live Web Audio engine, as mono 16-bit
// PCM at 32 kHz. The app mixes them in its own audio track (native-audio.ts).

import { buildMix, LEVELS } from "./arcade-audio";
import { barEvents, BARS, STEPS, type NoteEvent, type Theme } from "./music";
import { playSound } from "./sounds";
import { playVoice } from "./synth";
import type { SceneSound, SharedSound, SoundName, SoundOptions } from "./types";

/** The clips' sample rate: the synth's sounds sit below 12 kHz, and 32 kHz keeps a tune's clips about a third smaller than 48 kHz. */
export const BANK_RATE = 32000;
/** Eighth notes in one pass of a tune (16 bars of 8). */
export const TUNE_STEPS = BARS * STEPS;
/** Seconds rendered after a tune's last bar, for the notes and echoes still ringing; they overlap the next pass. */
const STEM_TAIL = 3;
/** Seconds of a tune's notes added to the render at a time (a whole number of 128-frame render quanta at 32 kHz). */
const RENDER_AHEAD = 1;
/** The streak layers of a tune (music.ts: layer 0 to 3). */
export const LAYERS = 4;

export interface EffectClip {
  kind: "effect";
  id: string;
  name: SoundName;
  level: number;
  duration?: number;
  variant: number;
}

export interface StemClip {
  kind: "stem";
  id: string;
  layer: number;
}

export type ClipSpec = EffectClip | StemClip;

/** Sounds that change with a level, and their highest distinct level (a streak's chime climbs 11 steps). */
const LEVELLED: Partial<Record<SoundName, number>> = { correct: 11, tier: 3, clear: 3 };
/** Sounds that last a given time, with their default. */
const LASTING: Partial<Record<SoundName, number>> = { scratch: 0.3, rub: 0.5, rain: 1 };
/** Sounds with random parts: two takes each, played at random, so repeats are not identical. */
const VARIED = new Set<SoundName>(["scratch", "sparkle", "rain"]);
export const VARIANTS = 2;
/** Seconds to render, generously: the trim drops the silence after the sound. */
const LONGEST: Partial<Record<SoundName, number>> = { clear: 3.8, goal: 3.2, tier: 2.8, gold: 2.8, correct: 2.6, go: 2.6, fixed: 2.6, shown: 2.6, sparkle: 2.4 };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The clip that plays a sound with these options: levels and durations are rounded to the clips there are. */
export function effectClip(name: SoundName, options: SoundOptions = {}, variant = 0): EffectClip {
  const top = LEVELLED[name];
  const level = top ? clamp(Math.round(options.level ?? 1), 1, top) : 1;
  const base = LASTING[name];
  const duration = base === undefined ? undefined : clamp(Math.round((options.duration ?? base) * 10) / 10, 0.1, 5);
  const take = VARIED.has(name) ? ((variant % VARIANTS) + VARIANTS) % VARIANTS : 0;
  const parts: string[] = [name];
  if (top) parts.push(`l${level}`);
  if (duration !== undefined) parts.push(`d${duration}`);
  if (VARIED.has(name)) parts.push(`v${take}`);
  return { kind: "effect", id: parts.join("-"), name, level, ...(duration !== undefined ? { duration } : {}), variant: take };
}

/** The clips of every take of a sound, for picking one at random. */
export function effectTakes(name: SoundName, options: SoundOptions = {}): EffectClip[] {
  return VARIED.has(name) ? Array.from({ length: VARIANTS }, (_, take) => effectClip(name, options, take)) : [effectClip(name, options)];
}

export function stemClip(layer: number): StemClip {
  return { kind: "stem", id: `stem-${layer}`, layer };
}

const SHARED_FIRST: SharedSound[] = ["tick", "go", "miss", "key", "shown", "fixed"];
const SHARED_LATER: SharedSound[] = ["quick", "streakLost", "stamp"];
const SCENE: SceneSound[] = ["hop", "land", "thud", "whoosh", "scratch", "pop", "sparkle", "gold", "goal", "rub", "rain", "smudge", "lift", "wobble", "flap"];

/**
 * Every clip a round may need, in the order they are rendered: what the
 * countdown and first answers play, the tune's base layer, the scene's sounds,
 * the rest of the shared ones, then the tune's streak layers.
 */
export function bankPlan(): ClipSpec[] {
  const effects = (names: SoundName[]) => names.flatMap(name => effectTakes(name));
  const levels = (name: SoundName, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => effectClip(name, { level: from + i }));
  return [
    ...effects(SHARED_FIRST),
    ...levels("correct", 1, 5),
    stemClip(0),
    ...effects(SCENE),
    ...effects(SHARED_LATER),
    ...levels("tier", 1, 3),
    ...levels("correct", 6, 11),
    ...levels("clear", 1, 3),
    stemClip(1),
    stemClip(2),
    stemClip(3),
  ];
}

/** Seconds between eighth notes in a theme. */
export function stepSeconds(theme: Theme): number {
  return 60 / theme.bpm / 2;
}

/**
 * The notes one streak layer adds to the tune, with their times from the start
 * of the first bar (swing included). Layer 0 is the whole base tune; music.ts
 * builds each layer by appending to the one below, so the layers partition
 * the full tune.
 */
export function stemEvents(theme: Theme, layer: number): Array<{ at: number; event: NoteEvent }> {
  const step = stepSeconds(theme);
  const events: Array<{ at: number; event: NoteEvent }> = [];
  for (let bar = 0; bar < BARS; bar++) {
    const below = layer > 0 ? barEvents(theme, bar, layer - 1).length : 0;
    for (const event of barEvents(theme, bar, layer).slice(below)) {
      const swing = event.step % 2 === 1 ? theme.swing * step : 0;
      events.push({ at: (bar * STEPS + event.step) * step + swing, event });
    }
  }
  return events;
}

/** The samples up to the last one above `threshold` (about -80 dB), and never shorter than `minFrames`. */
export function trimSilence(samples: Float32Array, minFrames = 0, threshold = 1e-4): Float32Array {
  let last = samples.length - 1;
  while (last >= 0 && Math.abs(samples[last]) <= threshold) last--;
  const length = Math.min(samples.length, Math.max(minFrames, last + 1 + 16));
  return samples.slice(0, length);
}

/** Renders one clip with the live engine's mix (the light echo room), mono at BANK_RATE. */
export async function renderClip(theme: Theme, clip: ClipSpec): Promise<Float32Array> {
  if (clip.kind === "stem") {
    const step = stepSeconds(theme);
    const loop = TUNE_STEPS * step;
    const ctx = new OfflineAudioContext(1, Math.ceil((loop + STEM_TAIL) * BANK_RATE), BANK_RATE);
    const mix = buildMix(ctx, { lite: true, music: LEVELS.music, effects: 0 });
    const events = stemEvents(theme, clip.layer);
    // Notes are added a second ahead, as the live engine schedules them: with
    // a whole tune's notes in the graph from the start, every node is
    // processed for the whole render (27 s for one layer on the TV).
    const schedule = (from: number, to: number) => {
      for (const { at, event } of events) {
        if (at >= from && at < to) playVoice(mix.synth, mix.musicBus, event.voice, at, event.notes, event.length * step, event.gain);
      }
    };
    schedule(0, RENDER_AHEAD);
    for (let t = RENDER_AHEAD; t < loop; t += RENDER_AHEAD) {
      const from = t;
      void ctx.suspend(from).then(() => {
        schedule(from, from + RENDER_AHEAD);
        void ctx.resume();
      });
    }
    const rendered = await ctx.startRendering();
    return trimSilence(rendered.getChannelData(0), Math.ceil(loop * BANK_RATE));
  }
  const seconds = (LONGEST[clip.name] ?? 1.4) + (clip.duration ?? 0);
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * BANK_RATE), BANK_RATE);
  const mix = buildMix(ctx, { lite: true, music: 0, effects: LEVELS.effects });
  playSound(mix.synth, mix.effectsBus, theme, clip.name, 0.005, { level: clip.level, ...(clip.duration !== undefined ? { duration: clip.duration } : {}) });
  const rendered = await ctx.startRendering();
  return trimSilence(rendered.getChannelData(0));
}

/** 16-bit little-endian PCM, base64, in chunks of at most `chunkFrames` samples (the app's bridge takes strings). */
export function pcm16Chunks(samples: Float32Array, chunkFrames = 192 * 1024): string[] {
  const chunks: string[] = [];
  for (let start = 0; start < samples.length || chunks.length === 0; start += chunkFrames) {
    const part = samples.subarray(start, Math.min(samples.length, start + chunkFrames));
    const bytes = new Uint8Array(part.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < part.length; i++) view.setInt16(i * 2, Math.round(clamp(part[i], -1, 1) * 32767), true);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    chunks.push(btoa(binary));
    if (samples.length === 0) break;
  }
  return chunks;
}
