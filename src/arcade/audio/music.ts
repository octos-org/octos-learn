// The Arcade's music, as plain notes (plan §5.9). Each game has one short
// original tune in two 8-bar halves, in the spirit of its art medium. The tune
// grows with the streak: layer 1 adds a shaker, layer 2 a counter-melody and
// layer 3 a fuller beat; a broken streak drops it back to layer 0. Kept free
// of Web Audio so it can be tested.

export type Voice =
  | "marimba" | "xylo" | "glock" | "musicbox" | "harp" | "pizz" | "pad" | "softpad"
  | "bass" | "softbass" | "kick" | "snare" | "hat" | "shaker" | "block";

export interface NoteEvent {
  voice: Voice;
  /** Eighth-note step within the bar, 0–7. */
  step: number;
  /** MIDI notes (one for a melody note, several for a chord; none for a drum). */
  notes: number[];
  /** Length in eighth-note steps. */
  length: number;
  gain: number;
}

export type ThemeId = "margin-run" | "paper-glider" | "star-sketch" | "up-the-page";

export interface Theme {
  id: ThemeId;
  bpm: number;
  /** How late the off-beat eighths fall, as a share of an eighth. */
  swing: number;
  /** Semitones from C of the tune's key, for the shared sounds to play in tune. */
  key: number;
  lead: Voice;
  chordVoice: Voice;
  chordStyle: "stabs" | "pad";
  bassVoice: Voice;
  bassStyle: "pulse" | "walk" | "long";
  arpVoice: Voice;
  /** Shaker or woodblock for layer 1. */
  shakerVoice: Voice;
  /** 16 chord symbols, one per bar. */
  chords: string[];
  /** 16 bars of 8 eighth-note tokens: a note ("C5", "Bb4", "F#5"), "-" to hold, "." to rest. */
  melody: string[];
}

export const THEMES: Record<ThemeId, Theme> = {
  // Ballpoint on a notebook page: bouncy marimba over pizzicato, in F.
  "margin-run": {
    id: "margin-run", bpm: 116, swing: 0.12, key: 5, lead: "marimba", chordVoice: "pizz", chordStyle: "stabs",
    bassVoice: "bass", bassStyle: "pulse", arpVoice: "xylo", shakerVoice: "shaker",
    chords: ["F", "C/E", "Dm", "Bb", "F", "C", "Bb", "C", "Dm", "Bb", "F", "C", "Dm", "Bb", "Gm", "C"],
    melody: [
      "C5 . A4 C5 . F5 - .", "E5 . D5 C5 . G4 - .", "F5 . E5 D5 . A4 - .", "D5 . C5 Bb4 . F4 - .",
      "A4 C5 F5 . E5 F5 G5 .", "E5 - C5 . G4 . C5 .", "D5 . F5 . D5 C5 Bb4 .", "C5 - - . . . . .",
      "A4 . D5 . F5 . E5 D5", "D5 . F5 - . D5 C5 .", "C5 . A4 . C5 F5 - .", "E5 . G5 . E5 - C5 .",
      "F5 . E5 . D5 . A4 .", "Bb4 . D5 . F5 - D5 .", "G5 - F5 . D5 . Bb4 .", "C5 . E5 . G5 - - .",
    ],
  },
  // Watercolor sky: an airy pad with glockenspiel and a harp, in D.
  "paper-glider": {
    id: "paper-glider", bpm: 92, swing: 0, key: 2, lead: "glock", chordVoice: "pad", chordStyle: "pad",
    bassVoice: "softbass", bassStyle: "long", arpVoice: "harp", shakerVoice: "shaker",
    chords: ["D", "A/C#", "Bm", "G", "D", "Em", "G", "A", "G", "D", "Em", "Bm", "G", "D", "Em", "A"],
    melody: [
      "F#5 - - . A5 - - .", "E5 - - . C#5 - - .", "D5 - - . F#5 - E5 .", "D5 - - - B4 - - .",
      "A4 - D5 - F#5 - A5 .", "G5 - - . E5 - - .", "D5 - B4 - G4 - B4 .", "C#5 - - - - - . .",
      "B4 - D5 - G5 - - .", "F#5 - - . D5 - A4 .", "G4 - B4 - E5 - - .", "D5 - - . F#5 - - .",
      "G5 - F#5 - D5 - B4 .", "A4 - D5 - F#5 - - .", "E5 - G5 - B5 - A5 .", "A5 - - - E5 - C#5 .",
    ],
  },
  // Chalk at night: a music box over a soft pad, in G.
  "star-sketch": {
    id: "star-sketch", bpm: 78, swing: 0, key: -5, lead: "musicbox", chordVoice: "softpad", chordStyle: "pad",
    bassVoice: "softbass", bassStyle: "long", arpVoice: "glock", shakerVoice: "shaker",
    chords: ["Gmaj7", "Em7", "Cmaj7", "D", "Gmaj7", "Bm7", "Cmaj7", "D", "Em", "C", "G", "D", "Em", "C", "Am7", "D"],
    melody: [
      "B4 . D5 . F#5 - D5 .", "G5 - E5 . B4 - D5 .", "E5 . G5 . B5 - G5 .", "F#5 - - . A5 - F#5 .",
      "D5 . G5 . B5 - A5 .", "F#5 - D5 . B4 - A4 .", "G4 . C5 . E5 - G5 .", "F#5 - - - A4 - - .",
      "G5 - - . E5 - B4 .", "C5 - E5 . G5 - - .", "B5 - - . G5 - D5 .", "A5 - F#5 . D5 - - .",
      "E5 . G5 . B5 . G5 .", "E5 - - . C5 - G4 .", "A4 . C5 . E5 . G5 .", "F#5 - - - - . . .",
    ],
  },
  // Crayon blocks: xylophone and woodblock over a walking bass, in C.
  "up-the-page": {
    id: "up-the-page", bpm: 104, swing: 0.1, key: 0, lead: "xylo", chordVoice: "marimba", chordStyle: "stabs",
    bassVoice: "bass", bassStyle: "walk", arpVoice: "glock", shakerVoice: "block",
    chords: ["C", "Am", "F", "G", "C", "Am", "Dm", "G", "F", "G", "Em", "Am", "F", "G", "C", "G7"],
    melody: [
      "E5 . G5 . E5 . C5 .", "A4 . C5 . E5 - . .", "F5 . A5 . F5 . C5 .", "D5 . G5 - . B4 D5 .",
      "E5 . G5 . C6 . G5 .", "A5 - E5 . C5 . A4 .", "D5 . F5 . A5 . F5 .", "G5 - - . D5 . B4 .",
      "A4 . C5 . F5 . A5 .", "G5 . F5 . D5 . B4 .", "G4 . B4 . E5 . G5 .", "A5 - . . E5 . C5 .",
      "F5 . E5 . D5 . C5 .", "D5 . E5 . F5 . G5 .", "E5 . C5 . G4 . C5 .", "D5 - - . G4 . . .",
    ],
  },
};

export const BARS = 16;
export const STEPS = 8;

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C4" is 60; "Bb4" 70; "F#5" 78. */
export function midiOf(name: string): number {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!match) throw new Error(`Not a note: ${name}`);
  const accidental = match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0;
  return 12 * (Number(match[3]) + 1) + NAMES[match[1]] + accidental;
}

export function frequencyOf(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export interface Chord {
  /** Pitch class of the root, 0–11. */
  root: number;
  /** Pitch class of the bass note (the root unless a slash chord). */
  bass: number;
  /** Semitones above the root. */
  intervals: number[];
}

const QUALITIES: Record<string, number[]> = { "": [0, 4, 7], m: [0, 3, 7], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], "7": [0, 4, 7, 10] };

function pitchClass(name: string): number {
  return (NAMES[name[0]] + (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0) + 12) % 12;
}

export function parseChord(symbol: string): Chord {
  const [main, slash] = symbol.split("/");
  const match = /^([A-G][#b]?)(maj7|m7|m|7)?$/.exec(main);
  if (!match) throw new Error(`Not a chord: ${symbol}`);
  const root = pitchClass(match[1]);
  return { root, bass: slash ? pitchClass(slash) : root, intervals: QUALITIES[match[2] ?? ""] };
}

/** The chord's notes, voiced close around middle C (G3 to G4 for the lowest). */
export function voicing(chord: Chord): number[] {
  let base = 48 + chord.root;
  if (base < 55) base += 12;
  return chord.intervals.map(interval => base + interval);
}

/** A bar's melody: one event per note, held through its "-" tokens. */
export function melodyEvents(tokens: string, voice: Voice, gain: number): NoteEvent[] {
  const events: NoteEvent[] = [];
  tokens.trim().split(/\s+/).forEach((token, step) => {
    if (token === "-") {
      const last = events.at(-1);
      if (last && last.step + last.length === step) last.length++;
      return;
    }
    if (token === ".") return;
    events.push({ voice, step, notes: [midiOf(token)], length: 1, gain });
  });
  return events;
}

/** The bass for one bar: on the beat (pulse), walking in quarters towards the next chord (walk), or held (long). */
export function bassEvents(theme: Theme, bar: number): NoteEvent[] {
  const chord = parseChord(theme.chords[bar % BARS]);
  const next = parseChord(theme.chords[(bar + 1) % BARS]);
  const low = (pc: number) => 36 + ((pc + 12) % 12) + (pc % 12 < 4 ? 12 : 0);
  const root = low(chord.bass);
  const fifth = low(chord.root) + 7 > 55 ? low(chord.root) - 5 : low(chord.root) + 7;
  const voice = theme.bassVoice;
  switch (theme.bassStyle) {
    case "pulse":
      return [
        { voice, step: 0, notes: [root], length: 2, gain: 0.9 },
        { voice, step: 3, notes: [root], length: 1, gain: 0.45 },
        { voice, step: 4, notes: [fifth], length: 2, gain: 0.8 },
      ];
    case "walk": {
      const third = low(chord.root) + chord.intervals[1];
      const target = low(next.bass);
      const approach = target - 1 === third ? target + 1 : target - 1;
      return [root, third, fifth, approach].map((note, beat) => ({ voice, step: beat * 2, notes: [note], length: 2, gain: beat === 0 ? 0.9 : 0.7 }));
    }
    case "long":
      return [
        { voice, step: 0, notes: [root], length: 6, gain: 0.8 },
        { voice, step: 6, notes: [fifth], length: 2, gain: 0.5 },
      ];
  }
}

/** Every note of one bar of a theme, at a streak layer from 0 to 3. */
export function barEvents(theme: Theme, bar: number, layer: number): NoteEvent[] {
  const index = ((bar % BARS) + BARS) % BARS;
  const chord = parseChord(theme.chords[index]);
  const notes = voicing(chord);
  const events: NoteEvent[] = [...bassEvents(theme, index), ...melodyEvents(theme.melody[index], theme.lead, 0.5)];
  if (theme.chordStyle === "stabs") {
    for (const step of [2, 6]) events.push({ voice: theme.chordVoice, step, notes, length: 1, gain: 0.32 });
  } else {
    events.push({ voice: theme.chordVoice, step: 0, notes, length: STEPS, gain: 0.5 });
  }
  if (layer >= 1) {
    for (let step = 0; step < STEPS; step++) {
      if (theme.shakerVoice === "block" && step % 2 === 0) continue;
      events.push({ voice: theme.shakerVoice, step, notes: theme.shakerVoice === "block" ? [step % 4 === 1 ? 79 : 74] : [], length: 1, gain: step % 2 ? 0.55 : 0.35 });
    }
  }
  if (layer >= 2) {
    // A counter-melody: the chord's notes rising and falling an octave up.
    const up = [...notes.map(note => note + 12), notes[0] + 24];
    const order = [0, 1, 2, 3, 2, 1, 2, 3].map(k => up[Math.min(k, up.length - 1)]);
    order.forEach((note, step) => events.push({ voice: theme.arpVoice, step, notes: [note], length: 1, gain: 0.22 }));
  }
  if (layer >= 3) {
    for (const step of [0, 4]) events.push({ voice: "kick", step, notes: [], length: 1, gain: 0.8 });
    for (const step of [2, 6]) events.push({ voice: "snare", step, notes: [], length: 1, gain: 0.5 });
    // The melody again, an octave up and quieter.
    for (const event of melodyEvents(theme.melody[index], theme.arpVoice, 0.16)) events.push({ ...event, notes: event.notes.map(note => note + 12) });
  }
  return events;
}

/** The streak layer: 0 below a streak of 3, then 1, 2 and 3 at 3, 5 and 10 in a row. */
export function layerFor(streak: number): number {
  return streak >= 10 ? 3 : streak >= 5 ? 2 : streak >= 3 ? 1 : 0;
}

/** The tune's keynote between G4 and F#5, where the shared sounds start. */
export function tonic(theme: Pick<Theme, "key">): number {
  return 67 + ((((theme.key - 7) % 12) + 12) % 12);
}

/** The major pentatonic ladder a right answer climbs, one step per answer in the streak, in the tune's key. */
export function chimeNote(theme: Pick<Theme, "key">, streak: number): number {
  const ladder = [0, 2, 4, 7, 9];
  const step = Math.max(0, Math.min(10, streak - 1));
  return tonic(theme) + ladder[step % 5] + 12 * Math.floor(step / 5);
}
