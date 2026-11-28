// What a game can ask of the Arcade's sound (plan §5.9). Games play their own
// scene sounds; the round screen plays the shared ones from round events.

export type SharedSound =
  | "tick" | "go" | "key" | "correct" | "quick" | "tier" | "streakLost" | "miss" | "shown" | "fixed" | "clear" | "stamp";

export type SceneSound =
  /** Nib springs up. */
  | "hop"
  /** Nib lands softly. */
  | "land"
  /** Something heavy lands (a block on the tower). */
  | "thud"
  /** Air rushing past (a hoop, a glide). */
  | "whoosh"
  /** Chalk drawn across the board; `duration` in seconds. */
  | "scratch"
  | "pop"
  | "sparkle"
  /** A golden prize: a clip, a golden hoop. */
  | "gold"
  /** A round goal reached: the sun, a golden constellation. */
  | "goal"
  /** The eraser rubbing out the page. */
  | "rub"
  | "rain"
  | "smudge"
  /** Something lifted up and away. */
  | "lift"
  /** A wooden creak as the tower wobbles. */
  | "wobble"
  | "flap";

export type SoundName = SharedSound | SceneSound;

export interface SoundOptions {
  /** A streak, a tier (1–3) or a stamp count, for sounds that grow with it. */
  level?: number;
  /** Loudness, 0–1 (default 1). */
  volume?: number;
  /** Seconds, for sounds that can last (scratch, rub, rain). */
  duration?: number;
  /** Seconds from now. */
  delay?: number;
}

export interface GameAudio {
  play(name: SoundName, options?: SoundOptions): void;
}

/** For a game mounted without sound (tests, a missing audio device). */
export const SILENT: GameAudio = { play: () => {} };
