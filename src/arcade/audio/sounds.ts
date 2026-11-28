// The Arcade's sound effects (plan §5.9), built from the synth's voices and
// played in the tune's key. A miss is a soft, short low note, never a buzzer
// (§4.8, decision 25).

import { chimeNote, frequencyOf, tonic, type Theme } from "./music";
import { noiseBurst, playVoice, sweep, type Synth } from "./synth";
import type { SoundName, SoundOptions } from "./types";

const MAJOR = [0, 4, 7, 12, 16, 19, 24];

export function playSound(s: Synth, out: AudioNode, theme: Theme, name: SoundName, at: number, options: SoundOptions = {}): void {
  const volume = options.volume ?? 1;
  const level = options.level ?? 1;
  const home = tonic(theme);
  const lead = theme.lead;
  switch (name) {
    case "tick":
      playVoice(s, out, "block", at, [home + 12], 0.1, 1.8 * volume);
      return;
    case "go":
      playVoice(s, out, lead, at, [home + 7], 0.2, 0.7 * volume);
      playVoice(s, out, lead, at + 0.09, [home + 12], 0.3, 0.8 * volume);
      return;
    case "key":
      noiseBurst(s, out, at, { type: "highpass", frequency: 2600, level: 0.18 * volume, attack: 0.001, decay: 0.025 });
      return;
    case "correct": {
      // One step up the ladder for each answer in the streak, with a fifth above.
      const note = chimeNote(theme, level);
      playVoice(s, out, lead, at, [note], 0.3, 0.75 * volume);
      playVoice(s, out, lead, at + 0.075, [note + 7], 0.3, 0.45 * volume);
      playVoice(s, out, "glock", at + 0.075, [note + 19], 0.3, 0.12 * volume);
      return;
    }
    case "quick":
      sweep(s, out, at, { type: "sine", from: 700, to: 2600, time: 0.11, level: 0.28 * volume, attack: 0.01, decay: 0.12 });
      noiseBurst(s, out, at, { type: "bandpass", frequency: 1800, to: 7000, q: 1.4, level: 0.22 * volume, attack: 0.03, decay: 0.1 });
      return;
    case "tier": {
      // Up the major chord: further and brighter at 5 and 10 in a row.
      const count = level >= 3 ? 7 : level >= 2 ? 5 : 4;
      const gap = level >= 3 ? 0.055 : 0.07;
      for (let i = 0; i < count; i++) playVoice(s, out, i % 2 ? "glock" : lead, at + i * gap, [home + MAJOR[i]], 0.4, (0.5 + 0.05 * i) * volume);
      if (level >= 2) playVoice(s, out, "pad", at + count * gap, [home, home + 4, home + 7], 0.5, 0.9 * volume);
      if (level >= 3) {
        playVoice(s, out, "kick", at + count * gap, [], 0.2, 0.6 * volume);
        noiseBurst(s, out, at + count * gap, { type: "highpass", frequency: 5000, level: 0.09 * volume, attack: 0.04, decay: 1.2 });
      }
      return;
    }
    case "streakLost":
      // A soft deflating slide.
      sweep(s, out, at, { type: "triangle", from: frequencyOf(home + 7), to: frequencyOf(home - 5), time: 0.45, level: 0.32 * volume, attack: 0.02, decay: 0.5, vibrato: 12, lowpass: 1600 });
      return;
    case "miss":
      // Two soft low notes, falling: "oh-oh", never a buzzer.
      sweep(s, out, at, { type: "triangle", from: frequencyOf(home - 8), to: frequencyOf(home - 9), time: 0.14, level: 0.3 * volume, attack: 0.01, decay: 0.16, lowpass: 900 });
      sweep(s, out, at + 0.16, { type: "triangle", from: frequencyOf(home - 12), to: frequencyOf(home - 13), time: 0.2, level: 0.3 * volume, attack: 0.01, decay: 0.24, lowpass: 800 });
      return;
    case "shown":
      playVoice(s, out, "musicbox", at, [home + 4], 0.4, 0.4 * volume);
      playVoice(s, out, "musicbox", at + 0.14, [home + 9], 0.4, 0.35 * volume);
      return;
    case "fixed":
      playVoice(s, out, lead, at, [home + 7], 0.3, 0.5 * volume);
      playVoice(s, out, lead, at + 0.09, [home + 12], 0.3, 0.5 * volume);
      return;
    case "clear": {
      // The round-clear tune: longer and grander with more stamps.
      const run = level >= 3 ? [0, 4, 7, 12, 16, 19, 24] : level >= 2 ? [0, 4, 7, 12, 16] : [0, 4, 7, 12];
      run.forEach((step, i) => playVoice(s, out, lead, at + i * 0.1, [home + step], 0.3, 0.55 * volume));
      const end = at + run.length * 0.1;
      playVoice(s, out, "pad", end, [home, home + 4, home + 7, home + 12], 1.4, 0.8 * volume);
      playVoice(s, out, "glock", end, [home + 24], 1, 0.4 * volume);
      playVoice(s, out, "bass", end, [home - 24], 1.2, 0.8 * volume);
      if (level >= 2) playVoice(s, out, "glock", end + 0.15, [home + 28], 1, 0.3 * volume);
      if (level >= 3) {
        playVoice(s, out, "kick", end, [], 0.2, 0.7 * volume);
        noiseBurst(s, out, end, { type: "highpass", frequency: 4500, level: 0.1 * volume, attack: 0.05, decay: 1.6 });
      }
      return;
    }
    case "stamp":
      sweep(s, out, at, { type: "sine", from: 130, to: 55, time: 0.09, level: 0.55 * volume, attack: 0.002, decay: 0.16 });
      noiseBurst(s, out, at, { type: "lowpass", frequency: 900, level: 0.3 * volume, attack: 0.002, decay: 0.06 });
      return;
    case "hop":
      sweep(s, out, at, { type: "sine", from: 260, to: 560, time: 0.13, level: 0.3 * volume, attack: 0.005, decay: 0.18, vibrato: 18 });
      return;
    case "land":
      sweep(s, out, at, { type: "sine", from: 120, to: 60, time: 0.08, level: 0.3 * volume, attack: 0.002, decay: 0.12 });
      noiseBurst(s, out, at, { type: "lowpass", frequency: 700, level: 0.12 * volume, attack: 0.002, decay: 0.05 });
      return;
    case "thud":
      playVoice(s, out, "block", at, [home - 5], 0.1, 0.8 * volume);
      sweep(s, out, at, { type: "sine", from: 110, to: 50, time: 0.1, level: 0.45 * volume, attack: 0.002, decay: 0.2 });
      noiseBurst(s, out, at, { type: "lowpass", frequency: 600, level: 0.16 * volume, attack: 0.002, decay: 0.08 });
      return;
    case "whoosh":
      noiseBurst(s, out, at, { type: "bandpass", frequency: 350, to: 2600, q: 1.3, level: 0.7 * volume, attack: 0.14, decay: 0.3 });
      return;
    case "scratch": {
      const duration = options.duration ?? 0.3;
      for (let t = 0; t < duration; t += 0.045) {
        noiseBurst(s, out, at + t + Math.random() * 0.012, { type: "bandpass", frequency: 3000 + Math.random() * 1600, q: 2.2, level: (0.45 + Math.random() * 0.2) * volume, attack: 0.005, decay: 0.035 });
      }
      return;
    }
    case "pop":
      sweep(s, out, at, { type: "sine", from: 500, to: 1300, time: 0.05, level: 0.4 * volume, attack: 0.002, decay: 0.07 });
      return;
    case "sparkle":
      for (let i = 0; i < 4; i++) playVoice(s, out, "glock", at + i * 0.055 + Math.random() * 0.02, [home + 24 + [0, 4, 7, 9, 12][Math.floor(Math.random() * 5)]], 0.3, 0.16 * volume);
      return;
    case "gold":
      [12, 19, 24].forEach((step, i) => playVoice(s, out, "glock", at + i * 0.06, [home + step], 0.4, 0.45 * volume));
      playVoice(s, out, lead, at, [home + 12], 0.3, 0.35 * volume);
      for (let i = 0; i < 3; i++) playVoice(s, out, "musicbox", at + 0.2 + i * 0.05, [home + 28 + i * 3], 0.3, 0.1 * volume);
      return;
    case "goal":
      [0, 4, 7, 12].forEach((step, i) => playVoice(s, out, lead, at + i * 0.09, [home + step], 0.3, 0.7 * volume));
      playVoice(s, out, "pad", at + 0.36, [home, home + 4, home + 7, home + 12], 1.2, 1 * volume);
      playVoice(s, out, "glock", at + 0.36, [home + 24], 1, 0.4 * volume);
      noiseBurst(s, out, at + 0.36, { type: "highpass", frequency: 5000, level: 0.08 * volume, attack: 0.03, decay: 1.1 });
      return;
    case "rub": {
      const duration = options.duration ?? 0.5;
      for (let t = 0; t < duration; t += 0.11) noiseBurst(s, out, at + t, { type: "lowpass", frequency: 1300, level: 0.45 * volume, attack: 0.03, decay: 0.07 });
      return;
    }
    case "rain": {
      const duration = options.duration ?? 1;
      noiseBurst(s, out, at, { type: "lowpass", frequency: 2400, level: 0.12 * volume, attack: 0.2, decay: duration });
      for (let i = 0; i < duration * 26; i++) {
        noiseBurst(s, out, at + Math.random() * duration, { type: "bandpass", frequency: 2500 + Math.random() * 4000, q: 3, level: (0.12 + Math.random() * 0.12) * volume, attack: 0.001, decay: 0.02 });
      }
      return;
    }
    case "smudge":
      noiseBurst(s, out, at, { type: "lowpass", frequency: 800, to: 300, level: 0.5 * volume, attack: 0.1, decay: 0.4 });
      return;
    case "lift":
      sweep(s, out, at, { type: "sine", from: 380, to: 1000, time: 0.5, level: 0.24 * volume, attack: 0.03, decay: 0.5, vibrato: 10 });
      return;
    case "wobble":
      sweep(s, out, at, { type: "sawtooth", from: 74, to: 64, time: 0.35, level: 0.24 * volume, attack: 0.04, decay: 0.32, vibrato: 6, lowpass: 450 });
      return;
    case "flap":
      noiseBurst(s, out, at, { type: "lowpass", frequency: 1500, level: 0.6 * volume, attack: 0.01, decay: 0.05 });
      noiseBurst(s, out, at + 0.09, { type: "lowpass", frequency: 1400, level: 0.55 * volume, attack: 0.01, decay: 0.05 });
      return;
  }
}
