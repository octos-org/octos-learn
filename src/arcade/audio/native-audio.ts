// The Arcade's sound through the Android app's own audio track (plan §5.9).
// On the TV, the WebView's Web Audio output underruns on every mixer cycle and
// buzzes (NativeSoundBridge explains why), so in the app the round's sounds
// are rendered offline into clips (sound-bank.ts), handed to the app once, and
// played there. A theme renders once per build: the app keeps its clips on
// disk. Outside the app the live Web Audio engine (ArcadeAudio) plays.

import { ArcadeAudio, loadSoundSettings, saveSoundSettings, type RoundAudio, type SoundSettings } from "./arcade-audio";
import { layerFor, THEMES, type Theme, type ThemeId } from "./music";
import { bankPlan, effectClip, effectTakes, LAYERS, pcm16Chunks, renderClip, stemClip, stepSeconds, TUNE_STEPS, type ClipSpec } from "./sound-bank";
import type { SoundName, SoundOptions } from "./types";

/** What the app's `OctosNativeSound` object offers the page. */
export interface NativeSoundApi {
  describe(): string;
  open(version: string, theme: string): void;
  list(version: string, theme: string): void;
  putClip(version: string, theme: string, id: string, base64: string, index: number, count: number): boolean;
  command(json: string): void;
}

export const NATIVE_SOUND_EVENT = "octos-native-sound";

declare global {
  interface Window {
    OctosNativeSound?: NativeSoundApi;
  }
}

export function nativeSound(): NativeSoundApi | null {
  const api = typeof window === "undefined" ? undefined : window.OctosNativeSound;
  if (!api) return null;
  try {
    return (JSON.parse(api.describe()) as { available?: boolean }).available ? api : null;
  } catch {
    return null;
  }
}

/**
 * The disk cache's version: the build's revision, so clips made by other code
 * are never played. A build with local changes keeps its clips in memory only.
 */
export function bankVersion(revision = import.meta.env.VITE_BUILD_REVISION ?? ""): string {
  if (!/^[0-9a-f]{7,40}$/.test(revision)) return "";
  return `${revision}-pcm16-32k`;
}

/** A sound asked for before its clip is ready still plays if the clip arrives this soon; later it is skipped. */
const LATE_MS = 250;
/** How long the app has to list a theme's kept clips before the page renders them all. */
const OPEN_TIMEOUT_MS = 4000;
/**
 * How long the app has to load a round's kept clips into memory. Until then
 * none of them plays: the app can only play what it has loaded, and its disk
 * may be busy with the menus' background renders.
 */
const LOAD_TIMEOUT_MS = 20_000;

export type ClipRenderer = (theme: Theme, clip: ClipSpec) => Promise<Float32Array>;

const yieldToPage = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** One theme's clips in the app: which it holds, and the ones still to render, most needed first. */
class Bank {
  private ready = new Set<string>();
  private readonly waiting = new Map<string, Array<() => void>>();
  private readonly queue: ClipSpec[] = [];
  private readonly queued = new Set<string>();
  private synced: Promise<void> | null = null;
  listed = false;
  /** The app has loaded its kept clips for a round (open), so the ready ones can be played. */
  private loaded = false;
  private readonly api: NativeSoundApi;
  readonly theme: Theme;
  private readonly version: string;
  private readonly render: ClipRenderer;

  constructor(api: NativeSoundApi, theme: Theme, version: string, render: ClipRenderer) {
    this.api = api;
    this.theme = theme;
    this.version = version;
    this.render = render;
  }

  /** Whether the app can play this clip now. */
  has(id: string): boolean {
    return this.loaded && this.ready.has(id);
  }

  hasWork(): boolean {
    return this.queue.length > 0;
  }

  /**
   * Asks the app which clips it keeps (`load`: and to load them for a round,
   * which a round's commands need), then queues the rest of the round's clips.
   */
  sync(load: boolean): Promise<void> {
    if (load) this.loaded = false;
    const answered = new Promise<string[] | null>(resolve => {
      const finish = (clips: string[] | null) => {
        window.removeEventListener(NATIVE_SOUND_EVENT, onBank);
        clearTimeout(timer);
        resolve(clips);
      };
      const onBank = (event: Event) => {
        const detail = (event as CustomEvent<{ type: string; theme: string; version: string; loaded: boolean; clips: string[] }>).detail;
        if (detail?.type === "bank" && detail.theme === this.theme.id && detail.version === this.version && detail.loaded === load) finish(detail.clips);
      };
      const timer = setTimeout(() => finish(null), load ? LOAD_TIMEOUT_MS : OPEN_TIMEOUT_MS);
      window.addEventListener(NATIVE_SOUND_EVENT, onBank);
      if (load) this.api.open(this.version, this.theme.id);
      else this.api.list(this.version, this.theme.id);
    });
    this.synced = answered.then(clips => {
      if (clips) this.ready = new Set(clips);
      // No answer to a load: which clips the app holds in memory is unknown, so they all go over again.
      else if (load) this.ready = new Set();
      if (load) this.loaded = true;
      for (const clip of bankPlan()) this.want(clip);
    });
    return this.synced;
  }

  /** Queues a clip (first when `soon`) and calls `then` once the app can play it. */
  want(clip: ClipSpec, soon = false, then?: () => void): void {
    // A kept clip needs nothing more, unless someone waits to play it before the app has loaded it.
    if (this.ready.has(clip.id) && (this.loaded || !then)) {
      then?.();
      return;
    }
    if (then) this.waiting.set(clip.id, [...(this.waiting.get(clip.id) ?? []), then]);
    if (this.queued.has(clip.id)) {
      if (soon) {
        const index = this.queue.findIndex(queued => queued.id === clip.id);
        if (index > 0) this.queue.unshift(...this.queue.splice(index, 1));
      }
    } else {
      this.queued.add(clip.id);
      if (soon) this.queue.unshift(clip);
      else this.queue.push(clip);
    }
    void runRenders();
  }

  /** Renders and hands over the next clip. */
  async step(): Promise<void> {
    await this.synced;
    const clip = this.queue.shift();
    if (!clip) return;
    if (!this.ready.has(clip.id) && (await this.upload(clip))) this.ready.add(clip.id);
    this.queued.delete(clip.id);
    const callbacks = this.waiting.get(clip.id) ?? [];
    this.waiting.delete(clip.id);
    if (this.ready.has(clip.id)) for (const callback of callbacks) callback();
  }

  private async upload(clip: ClipSpec): Promise<boolean> {
    try {
      const chunks = pcm16Chunks(await this.render(this.theme, clip));
      for (let index = 0; index < chunks.length; index++) {
        if (!this.api.putClip(this.version, this.theme.id, clip.id, chunks[index], index, chunks.length)) return false;
        // Big clips (a tune's layer is a few MB) go over in pieces, letting the page draw in between.
        if (index < chunks.length - 1) await yieldToPage();
      }
      return true;
    } catch {
      return false;
    }
  }
}

const banks = new Map<string, Bank>();
/**
 * One clip renders at a time across all themes. While a round plays, only its
 * own theme renders: the menus' queue (about 30 s of CPU a theme on the TV)
 * waits for the round to end instead of costing the game and the pose model.
 */
const renders: { active: Bank | null; running: boolean } = { active: null, running: false };

async function runRenders(): Promise<void> {
  if (renders.running) return;
  renders.running = true;
  try {
    for (;;) {
      const bank = renders.active
        ? (renders.active.hasWork() ? renders.active : null)
        : [...banks.values()].find(candidate => candidate.hasWork());
      if (!bank) break;
      await bank.step();
    }
  } finally {
    renders.running = false;
  }
}

function bankFor(api: NativeSoundApi, theme: Theme, render: ClipRenderer): Bank {
  const version = bankVersion();
  const key = `${version}/${theme.id}`;
  let bank = banks.get(key);
  if (!bank) {
    bank = new Bank(api, theme, version, render);
    banks.set(key, bank);
  }
  return bank;
}

/** For tests: forget the banks this page has opened, and any render left waiting. */
export function forgetBanks(): void {
  banks.clear();
  renders.active = null;
  renders.running = false;
}

/**
 * Renders these games' sounds in the background (the Arcade's menus call it),
 * so a theme's first round finds its clips ready. Only for a committed build,
 * whose clips the app keeps on disk.
 */
export function prepareRoundSounds(themeIds: readonly string[], render: ClipRenderer = renderClip): void {
  const api = nativeSound();
  if (!api || !bankVersion()) return;
  for (const id of themeIds) {
    const theme = THEMES[id as ThemeId];
    if (!theme) continue;
    const bank = bankFor(api, theme, render);
    if (bank.listed) continue;
    bank.listed = true;
    void bank.sync(false);
  }
}

export class NativeRoundAudio implements RoundAudio {
  private readonly api: NativeSoundApi;
  private readonly bank: Bank;
  private settings: SoundSettings;
  private layer = 0;
  private musicWanted = false;
  private musicOn = false;
  private disposed = false;

  constructor(api: NativeSoundApi, themeId: string, settings: SoundSettings = loadSoundSettings(), render: ClipRenderer = renderClip) {
    this.api = api;
    this.settings = settings;
    this.bank = bankFor(api, THEMES[themeId as ThemeId] ?? THEMES["margin-run"], render);
    this.send({ op: "gains", music: settings.music ? 1 : 0, effects: settings.effects ? 1 : 0 });
    renders.active = this.bank;
    void this.bank.sync(true);
  }

  get soundSettings(): SoundSettings {
    return this.settings;
  }

  unlock(): void {
    if (!this.disposed) this.send({ op: "resume" });
  }

  setSettings(settings: SoundSettings): void {
    this.settings = settings;
    saveSoundSettings(settings);
    this.send({ op: "gains", music: settings.music ? 1 : 0, effects: settings.effects ? 1 : 0 });
  }

  play(name: SoundName, options: SoundOptions = {}): void {
    if (this.disposed || !this.settings.effects) return;
    const takes = effectTakes(name, options);
    const pick = takes[Math.floor(Math.random() * takes.length)];
    const ready = [pick, ...takes].find(take => this.bank.has(take.id));
    const gain = options.volume ?? 1;
    const delay = options.delay ?? 0;
    if (ready) {
      this.send({ op: "play", theme: this.bank.theme.id, id: ready.id, gain, delay });
      return;
    }
    const asked = performance.now();
    const clip = effectClip(name, options, pick.variant);
    this.bank.want(clip, true, () => {
      const late = performance.now() - asked;
      if (this.disposed || late > LATE_MS + delay * 1000) return;
      this.send({ op: "play", theme: this.bank.theme.id, id: clip.id, gain, delay: Math.max(0, delay - late / 1000) });
    });
  }

  /** Starts the tune once its base layer is ready; later layers join as they finish rendering. */
  startMusic(): void {
    if (this.disposed || this.musicWanted) return;
    this.musicWanted = true;
    this.bank.want(stemClip(0), true, () => this.beginMusic());
  }

  setStreak(streak: number): void {
    const layer = layerFor(streak);
    if (layer === this.layer) return;
    this.layer = layer;
    if (this.musicOn) this.send({ op: "layer", layer });
  }

  stopMusic(fade = 1): void {
    this.musicWanted = false;
    if (!this.musicOn) return;
    this.musicOn = false;
    this.send({ op: "stopMusic", fade });
  }

  pause(): void {
    this.send({ op: "pause" });
  }

  resume(): void {
    if (!this.disposed) this.send({ op: "resume" });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.musicWanted = this.musicOn = false;
    this.send({ op: "stopAll" });
    if (renders.active === this.bank) {
      renders.active = null;
      void runRenders();
    }
  }

  private beginMusic(): void {
    if (this.disposed || !this.musicWanted || this.musicOn) return;
    this.musicOn = true;
    const stems = Array.from({ length: LAYERS }, (_, layer) => stemClip(layer));
    this.send({
      op: "music",
      theme: this.bank.theme.id,
      stems: stems.map(stem => (this.bank.has(stem.id) ? stem.id : null)),
      stepSeconds: stepSeconds(this.bank.theme),
      steps: TUNE_STEPS,
      layer: this.layer,
    });
    for (const stem of stems.slice(1)) {
      if (this.bank.has(stem.id)) continue;
      this.bank.want(stem, false, () => {
        if (this.musicOn && !this.disposed) this.send({ op: "stem", theme: this.bank.theme.id, layer: stem.layer, id: stem.id });
      });
    }
  }

  private send(command: Record<string, unknown>): void {
    try {
      this.api.command(JSON.stringify(command));
    } catch {
      // A sound never breaks the round.
    }
  }
}

/** The round's sound engine: the Android app's player when there is one, else Web Audio. */
export function createRoundAudio(themeId: string, settings: SoundSettings, options: { lite?: boolean } = {}): RoundAudio {
  const api = nativeSound();
  return api ? new NativeRoundAudio(api, themeId, settings) : new ArcadeAudio(themeId, settings, options);
}
