// The Arcade's sound engine (plan §5.9): one Web Audio context per round, a
// music bus and an effects bus under one master, a little room reverb, and a
// music player that schedules the game's tune a few steps ahead. The context
// starts on the Start tap (browsers only allow sound after a gesture) and
// pauses while the page is hidden. Without Web Audio everything is silent.

import { barEvents, BARS, layerFor, STEPS, THEMES, type NoteEvent, type Theme, type ThemeId } from "./music";
import { playSound } from "./sounds";
import { createEcho, createNoise, createReverb, playVoice, type Synth } from "./synth";
import type { GameAudio, SoundName, SoundOptions } from "./types";

export interface SoundSettings {
  music: boolean;
  effects: boolean;
}

const SETTINGS_KEY = "octos.arcade.sound";

/** Music and effects switches, kept on this device (plan §7.11). */
export function loadSoundSettings(): SoundSettings {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? "{}") as Partial<SoundSettings>;
    return { music: saved.music !== false, effects: saved.effects !== false };
  } catch {
    return { music: true, effects: true };
  }
}

export function saveSoundSettings(settings: SoundSettings): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage blocked: the switch still works for this round.
  }
}

/** Music sits well under the effects (measured offline: tune RMS about a third of a right-answer chime). */
export const LEVELS = { master: 0.85, music: 0.13, effects: 0.8, musicRoom: 0.22, effectsRoom: 0.12 };
const LOOKAHEAD = 0.14;

/** What the round screen asks of its sound, whichever engine plays it (Web Audio here, or the Android app's). */
export interface RoundAudio extends GameAudio {
  readonly soundSettings: SoundSettings;
  unlock(): void;
  setSettings(settings: SoundSettings): void;
  startMusic(): void;
  setStreak(streak: number): void;
  stopMusic(fade?: number): void;
  pause(): void;
  resume(): void;
  dispose(): void;
}

export interface Mix {
  synth: Synth;
  musicBus: GainNode;
  effectsBus: GainNode;
}

/**
 * The Arcade's mix on a context: a music bus and an effects bus, each with a
 * send to the room, under a master gain and a gentle compressor. Built the
 * same way live and offline (sound-bank.ts renders clips through it).
 */
export function buildMix(ctx: BaseAudioContext, options: { lite: boolean; music: number; effects: number }): Mix {
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 12;
  compressor.ratio.value = 4;
  const master = ctx.createGain();
  master.gain.value = LEVELS.master;
  master.connect(compressor).connect(ctx.destination);
  const room = options.lite ? createEcho(ctx) : (reverb => ({ input: reverb, output: reverb }))(createReverb(ctx));
  room.output.connect(master);
  const musicBus = ctx.createGain();
  musicBus.gain.value = options.music;
  musicBus.connect(master);
  const musicSend = ctx.createGain();
  musicSend.gain.value = LEVELS.musicRoom;
  musicBus.connect(musicSend).connect(room.input);
  const effectsBus = ctx.createGain();
  effectsBus.gain.value = options.effects;
  effectsBus.connect(master);
  const effectsSend = ctx.createGain();
  effectsSend.gain.value = LEVELS.effectsRoom;
  effectsBus.connect(effectsSend).connect(room.input);
  return { synth: { ctx, noise: createNoise(ctx) }, musicBus, effectsBus };
}

type ContextClass = typeof AudioContext;

function audioContextClass(): ContextClass | null {
  const scope = globalThis as unknown as { AudioContext?: ContextClass; webkitAudioContext?: ContextClass };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

export class ArcadeAudio implements RoundAudio {
  private readonly theme: Theme;
  private settings: SoundSettings;
  private ctx: AudioContext | null = null;
  private synth: Synth | null = null;
  private musicBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private playing = false;
  private layer = 0;
  private step = 0;
  private nextStepAt = 0;
  private barCache: { bar: number; layer: number; events: NoteEvent[] } | null = null;
  private disposed = false;
  private readonly lite: boolean;

  /**
   * `lite` swaps the convolution room for a two-tap echo on weak devices: on
   * the TV the room alone took about a quarter of a core, and a starved
   * audio thread crackles (owner, 2026-11-29: "noise/static in the audio").
   */
  constructor(themeId: string, settings: SoundSettings = loadSoundSettings(), options: { lite?: boolean } = {}) {
    this.theme = THEMES[themeId as ThemeId] ?? THEMES["margin-run"];
    this.settings = settings;
    this.lite = options.lite ?? false;
  }

  get soundSettings(): SoundSettings {
    return this.settings;
  }

  /** Call from a tap or key handler: browsers start sound only after a gesture. */
  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume().catch(() => undefined);
  }

  setSettings(settings: SoundSettings): void {
    this.settings = settings;
    saveSoundSettings(settings);
    const now = this.ctx?.currentTime ?? 0;
    this.musicBus?.gain.setTargetAtTime(settings.music ? LEVELS.music : 0, now, 0.08);
    this.effectsBus?.gain.setTargetAtTime(settings.effects ? LEVELS.effects : 0, now, 0.03);
  }

  play(name: SoundName, options: SoundOptions = {}): void {
    if (!this.ctx || !this.synth || !this.effectsBus || !this.settings.effects || this.ctx.state !== "running") return;
    try {
      playSound(this.synth, this.effectsBus, this.theme, name, this.ctx.currentTime + 0.005 + (options.delay ?? 0), options);
    } catch {
      // A sound never breaks the round.
    }
  }

  /** Starts the tune from its first bar (it keeps going while the music switch is off, silently, to stay in time). */
  startMusic(): void {
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this.step = 0;
    this.nextStepAt = this.ctx.currentTime + 0.06;
    this.musicBus?.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus?.gain.setTargetAtTime(this.settings.music ? LEVELS.music : 0, this.ctx.currentTime, 0.05);
    this.timer = setInterval(() => this.schedule(), 30);
    this.schedule();
  }

  /** The streak layer of the tune (plan §5.9): from the next eighth note on. */
  setStreak(streak: number): void {
    this.layer = layerFor(streak);
  }

  /** Fades the tune out; it can be started again. */
  stopMusic(fade = 1): void {
    if (!this.ctx || !this.playing) return;
    this.playing = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const bus = this.musicBus;
    if (!bus) return;
    const now = this.ctx.currentTime;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setValueAtTime(bus.gain.value, now);
    bus.gain.linearRampToValueAtTime(0, now + fade);
  }

  pause(): void {
    if (this.ctx?.state === "running") void this.ctx.suspend().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx?.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    const ctx = this.ctx;
    this.ctx = null;
    this.synth = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  private build(): void {
    const Context = audioContextClass();
    if (!Context) return;
    try {
      const ctx = new Context();
      const mix = buildMix(ctx, { lite: this.lite, music: 0, effects: this.settings.effects ? LEVELS.effects : 0 });
      this.ctx = ctx;
      this.synth = mix.synth;
      this.musicBus = mix.musicBus;
      this.effectsBus = mix.effectsBus;
    } catch {
      this.ctx = null;
    }
  }

  /** Schedules every eighth note that falls within the lookahead. */
  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.synth || !this.musicBus || !this.playing) return;
    if (ctx.state !== "running") return;
    const stepTime = 60 / this.theme.bpm / 2;
    // After a pause or a stall, pick the beat up again rather than rushing to catch up.
    if (this.nextStepAt < ctx.currentTime - 0.1) this.nextStepAt = ctx.currentTime + 0.05;
    while (this.nextStepAt < ctx.currentTime + LOOKAHEAD) {
      const bar = Math.floor(this.step / STEPS) % BARS;
      const inBar = this.step % STEPS;
      if (!this.barCache || this.barCache.bar !== bar || this.barCache.layer !== this.layer) {
        this.barCache = { bar, layer: this.layer, events: barEvents(this.theme, bar, this.layer) };
      }
      const swing = inBar % 2 === 1 ? this.theme.swing * stepTime : 0;
      for (const event of this.barCache.events) {
        if (event.step !== inBar) continue;
        try {
          playVoice(this.synth, this.musicBus, event.voice, this.nextStepAt + swing, event.notes, event.length * stepTime, event.gain);
        } catch {
          // Skip a note rather than stop the tune.
        }
      }
      this.step++;
      this.nextStepAt += stepTime;
    }
  }
}
