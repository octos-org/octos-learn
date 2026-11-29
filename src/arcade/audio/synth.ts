// The Arcade's instruments, synthesized with the Web Audio API (plan §5.9):
// no audio files to license or download. Each voice schedules its own nodes
// at a given time and lets them stop and be collected afterwards.

import { frequencyOf, type Voice } from "./music";

export interface Synth {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
}

export function createNoise(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** A small room: decaying stereo noise, darker as it fades. */
export function createReverb(ctx: BaseAudioContext, seconds = 1.8): ConvolverNode {
  const length = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      low += (Math.random() * 2 - 1 - low) * (0.55 - 0.45 * t);
      data[i] = low * Math.pow(1 - t, 2.6);
    }
  }
  const convolver = ctx.createConvolver();
  convolver.buffer = impulse;
  return convolver;
}

/**
 * A cheap room for weak devices: two short feedback echoes, darkened as they
 * repeat. A handful of delay and filter nodes instead of a 1.8 s convolution
 * (on the TV, 4 s of a dense mix took 1.4 s of CPU with the convolution and
 * 0.35 s without it).
 */
export function createEcho(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const input = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = 0.9;
  for (const [seconds, feedback, pan] of [[0.083, 0.34, -0.35], [0.127, 0.28, 0.35]] as const) {
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = seconds;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 2400;
    const loop = ctx.createGain();
    loop.gain.value = feedback;
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    input.connect(delay).connect(tone);
    tone.connect(loop).connect(delay);
    tone.connect(side).connect(output);
  }
  return { input, output };
}

/** A gain node that rises to `peak` in `attack` seconds, then dies away over `decay` seconds. */
function envelope(ctx: BaseAudioContext, out: AudioNode, at: number, peak: number, attack: number, decay: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  gain.connect(out);
  return gain;
}

/** A held note: rises, sustains until `end`, then fades out over `release`. */
function held(ctx: BaseAudioContext, out: AudioNode, at: number, end: number, peak: number, attack: number, release: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.setValueAtTime(peak, Math.max(at + attack, end));
  gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(at + attack, end) + release);
  gain.connect(out);
  return gain;
}

function osc(ctx: BaseAudioContext, type: OscillatorType, frequency: number, out: AudioNode, at: number, stop: number, detune = 0): OscillatorNode {
  const node = ctx.createOscillator();
  node.type = type;
  node.frequency.setValueAtTime(frequency, at);
  if (detune) node.detune.setValueAtTime(detune, at);
  node.connect(out);
  node.start(at);
  node.stop(stop);
  return node;
}

/** A partial: one sine at `ratio` times the note, with its own level and decay. */
function partial(s: Synth, out: AudioNode, at: number, frequency: number, ratio: number, level: number, decay: number, attack = 0.004): void {
  if (frequency * ratio > s.ctx.sampleRate / 2.2) return;
  const gain = envelope(s.ctx, out, at, level, attack, decay);
  osc(s.ctx, "sine", frequency * ratio, gain, at, at + attack + decay + 0.05);
}

export function noiseBurst(s: Synth, out: AudioNode, at: number, options: { type: BiquadFilterType; frequency: number; to?: number; q?: number; level: number; attack: number; decay: number }): void {
  const source = s.ctx.createBufferSource();
  source.buffer = s.noise;
  const filter = s.ctx.createBiquadFilter();
  filter.type = options.type;
  filter.frequency.setValueAtTime(options.frequency, at);
  if (options.to) filter.frequency.exponentialRampToValueAtTime(options.to, at + options.attack + options.decay);
  filter.Q.value = options.q ?? 0.8;
  const gain = envelope(s.ctx, out, at, options.level, options.attack, options.decay);
  source.connect(filter).connect(gain);
  const offset = Math.random() * (s.noise.duration - 0.6);
  source.start(at, offset, Math.min(options.attack + options.decay + 0.05, s.noise.duration - offset));
}

/** A pitched sweep (boings, slides and zips). */
export function sweep(s: Synth, out: AudioNode, at: number, options: { type: OscillatorType; from: number; to: number; time: number; level: number; attack?: number; decay?: number; vibrato?: number; lowpass?: number }): void {
  const attack = options.attack ?? 0.01;
  const decay = options.decay ?? options.time;
  let target: AudioNode = envelope(s.ctx, out, at, options.level, attack, decay);
  if (options.lowpass) {
    const filter = s.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = options.lowpass;
    filter.connect(target);
    target = filter;
  }
  const node = osc(s.ctx, options.type, options.from, target, at, at + attack + decay + 0.05);
  node.frequency.exponentialRampToValueAtTime(Math.max(20, options.to), at + options.time);
  if (options.vibrato) {
    const lfo = s.ctx.createOscillator();
    lfo.frequency.value = 7;
    const depth = s.ctx.createGain();
    depth.gain.value = options.vibrato;
    lfo.connect(depth).connect(node.frequency);
    lfo.start(at);
    lfo.stop(at + attack + decay + 0.05);
  }
}

/**
 * Plays one note (or a chord, or a drum hit) on a voice. `length` is in
 * seconds for held voices; `level` is the note's loudness before the bus.
 */
export function playVoice(s: Synth, out: AudioNode, voice: Voice, at: number, midis: number[], length: number, level: number): void {
  const { ctx } = s;
  switch (voice) {
    case "marimba":
      for (const midi of midis) {
        const f = frequencyOf(midi);
        partial(s, out, at, f, 1, level * 0.9, 0.55);
        partial(s, out, at, f, 4, level * 0.22, 0.06);
        partial(s, out, at, f, 9.8, level * 0.05, 0.02);
      }
      return;
    case "xylo":
      for (const midi of midis) {
        const f = frequencyOf(midi);
        partial(s, out, at, f, 1, level * 0.8, 0.32);
        partial(s, out, at, f, 3, level * 0.3, 0.1);
        partial(s, out, at, f, 6.2, level * 0.08, 0.03);
      }
      return;
    case "glock":
      for (const midi of midis) {
        const f = frequencyOf(midi);
        partial(s, out, at, f, 1, level * 0.55, 1.3);
        partial(s, out, at, f, 2.76, level * 0.2, 0.45);
        partial(s, out, at, f, 5.4, level * 0.08, 0.15);
      }
      return;
    case "musicbox":
      for (const midi of midis) {
        const f = frequencyOf(midi);
        partial(s, out, at, f, 1, level * 0.6, 1.6, 0.002);
        partial(s, out, at, f, 2, level * 0.14, 0.7, 0.002);
        partial(s, out, at, f, 3.02, level * 0.07, 0.25, 0.002);
      }
      return;
    case "harp":
      for (const midi of midis) {
        const gain = envelope(ctx, out, at, level * 0.5, 0.004, 1.1);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(3200, at);
        filter.frequency.exponentialRampToValueAtTime(700, at + 0.8);
        filter.connect(gain);
        osc(ctx, "triangle", frequencyOf(midi), filter, at, at + 1.2);
      }
      return;
    case "pizz":
      for (const midi of midis) {
        const gain = envelope(ctx, out, at, level * 0.5, 0.003, 0.26);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.Q.value = 2;
        filter.frequency.setValueAtTime(2600, at);
        filter.frequency.exponentialRampToValueAtTime(380, at + 0.18);
        filter.connect(gain);
        osc(ctx, "sawtooth", frequencyOf(midi), filter, at, at + 0.32);
      }
      return;
    case "pad":
    case "softpad": {
      const end = at + length;
      const gain = held(ctx, out, at, end, level * (voice === "pad" ? 0.16 : 0.13), 0.45, 0.9);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = voice === "pad" ? 1300 : 850;
      filter.connect(gain);
      for (const midi of midis) {
        const f = frequencyOf(midi);
        if (voice === "pad") {
          osc(ctx, "sawtooth", f, filter, at, end + 1, -7);
          osc(ctx, "sawtooth", f, filter, at, end + 1, 7);
        } else {
          osc(ctx, "triangle", f, filter, at, end + 1, -5);
          osc(ctx, "sine", f * 2, filter, at, end + 1, 4);
        }
      }
      return;
    }
    case "bass":
    case "softbass": {
      const soft = voice === "softbass";
      const end = at + Math.max(0.12, length * 0.9);
      const gain = held(ctx, out, at, end, level * (soft ? 0.42 : 0.5), soft ? 0.03 : 0.006, soft ? 0.5 : 0.12);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(soft ? 500 : 1100, at);
      filter.frequency.exponentialRampToValueAtTime(soft ? 380 : 420, at + 0.25);
      filter.connect(gain);
      for (const midi of midis) {
        osc(ctx, "triangle", frequencyOf(midi), filter, at, end + 0.6);
        osc(ctx, "sine", frequencyOf(midi), filter, at, end + 0.6);
      }
      return;
    }
    case "kick":
      sweep(s, out, at, { type: "sine", from: 140, to: 48, time: 0.12, level: level * 0.75, attack: 0.002, decay: 0.28 });
      return;
    case "snare":
      noiseBurst(s, out, at, { type: "bandpass", frequency: 1900, q: 0.7, level: level * 0.35, attack: 0.002, decay: 0.13 });
      sweep(s, out, at, { type: "triangle", from: 220, to: 160, time: 0.06, level: level * 0.2, attack: 0.002, decay: 0.07 });
      return;
    case "hat":
      noiseBurst(s, out, at, { type: "highpass", frequency: 7500, level: level * 0.16, attack: 0.001, decay: 0.035 });
      return;
    case "shaker":
      noiseBurst(s, out, at, { type: "bandpass", frequency: 6200, q: 1.2, level: level * 0.2, attack: 0.012, decay: 0.05 });
      return;
    case "block":
      for (const midi of midis.length ? midis : [76]) {
        const f = frequencyOf(midi);
        partial(s, out, at, f, 1, level * 0.35, 0.05, 0.001);
        partial(s, out, at, f, 2.4, level * 0.1, 0.025, 0.001);
      }
      return;
  }
}
