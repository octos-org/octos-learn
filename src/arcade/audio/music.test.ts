import { describe, expect, it } from "vitest";
import { barEvents, BARS, bassEvents, chimeNote, layerFor, melodyEvents, midiOf, parseChord, STEPS, THEMES, tonic, voicing } from "./music";

const SCALES: Record<string, number[]> = {
  // Pitch classes of each tune's major key.
  "margin-run": [5, 7, 9, 10, 0, 2, 4],
  "paper-glider": [2, 4, 6, 7, 9, 11, 1],
  "star-sketch": [7, 9, 11, 0, 2, 4, 6],
  "up-the-page": [0, 2, 4, 5, 7, 9, 11],
};

describe("Arcade music", () => {
  it("reads notes and chords", () => {
    expect([midiOf("C4"), midiOf("Bb4"), midiOf("F#5"), midiOf("A4")]).toEqual([60, 70, 78, 69]);
    expect(parseChord("C/E")).toEqual({ root: 0, bass: 4, intervals: [0, 4, 7] });
    expect(parseChord("Gmaj7").intervals).toEqual([0, 4, 7, 11]);
    expect(voicing(parseChord("F"))).toEqual([65, 69, 72]);
    expect(melodyEvents("C5 - . E5 - - G5 .", "marimba", 1).map(e => [e.step, e.notes[0], e.length])).toEqual([[0, 72, 2], [3, 76, 3], [6, 79, 1]]);
  });

  it("has 16 bars of 8 steps per tune, every note and chord in the tune's key", () => {
    for (const theme of Object.values(THEMES)) {
      expect(theme.chords).toHaveLength(BARS);
      expect(theme.melody).toHaveLength(BARS);
      const scale = SCALES[theme.id];
      expect(scale[0]).toBe(((theme.key % 12) + 12) % 12);
      theme.melody.forEach((bar, index) => {
        expect(bar.trim().split(/\s+/), `${theme.id} bar ${index + 1}`).toHaveLength(STEPS);
        for (const event of melodyEvents(bar, theme.lead, 1)) expect(scale, `${theme.id} bar ${index + 1}`).toContain(event.notes[0] % 12);
      });
      for (const symbol of theme.chords) {
        const chord = parseChord(symbol);
        for (const note of voicing(chord)) expect(scale, `${theme.id} ${symbol}`).toContain(note % 12);
      }
    }
  });

  it("puts the melody's strong beats on the chord", () => {
    for (const theme of Object.values(THEMES)) {
      theme.melody.forEach((bar, index) => {
        const chord = voicing(parseChord(theme.chords[index])).map(note => note % 12);
        const downbeat = melodyEvents(bar, theme.lead, 1).find(event => event.step === 0);
        if (downbeat) expect(chord, `${theme.id} bar ${index + 1}`).toContain(downbeat.notes[0] % 12);
      });
    }
  });

  it("keeps the bass low and in step, and walks towards the next chord", () => {
    for (const theme of Object.values(THEMES)) {
      for (let bar = 0; bar < BARS; bar++) {
        const events = bassEvents(theme, bar);
        expect(events[0].step).toBe(0);
        for (const event of events) {
          expect(event.notes[0]).toBeGreaterThanOrEqual(38);
          expect(event.notes[0]).toBeLessThanOrEqual(56);
          expect(event.step + event.length).toBeLessThanOrEqual(STEPS);
        }
      }
    }
    const walk = bassEvents(THEMES["up-the-page"], 3);
    const next = bassEvents(THEMES["up-the-page"], 4)[0].notes[0];
    expect(Math.abs(walk[3].notes[0] - next)).toBe(1);
  });

  it("grows with the streak: each layer only adds to the one below", () => {
    expect([0, 2, 3, 4, 5, 9, 10, 20].map(layerFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    for (const theme of Object.values(THEMES)) {
      for (let bar = 0; bar < BARS; bar++) {
        let below = barEvents(theme, bar, 0);
        for (let layer = 1; layer <= 3; layer++) {
          const events = barEvents(theme, bar, layer);
          expect(events.length).toBeGreaterThan(below.length);
          expect(events.slice(0, below.length)).toEqual(below);
          below = events;
        }
        for (const event of below) {
          expect(event.step).toBeGreaterThanOrEqual(0);
          expect(event.step).toBeLessThan(STEPS);
          expect(event.gain).toBeGreaterThan(0);
          expect(event.gain).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("climbs a pentatonic ladder in the tune's key for each right answer in a streak", () => {
    for (const theme of Object.values(THEMES)) {
      expect(tonic(theme) % 12).toBe(((theme.key % 12) + 12) % 12);
      expect(tonic(theme)).toBeGreaterThanOrEqual(67);
      expect(tonic(theme)).toBeLessThan(79);
      let last = 0;
      for (let streak = 1; streak <= 11; streak++) {
        const note = chimeNote(theme, streak);
        expect(note).toBeGreaterThan(last);
        expect(SCALES[theme.id]).toContain(note % 12);
        last = note;
      }
      expect(chimeNote(theme, 30)).toBe(chimeNote(theme, 11));
    }
  });
});
