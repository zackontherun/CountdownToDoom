// Sound effects made on the spot. No samples and no downloads. Each hero has their own voice, and
// the notes come from E minor so they sit inside the soundtrack.
import type { HeroId } from '../core/types';
import { audio } from './fx';

type Studio = { ctx: AudioContext; out: AudioNode; room: AudioNode; hiss: AudioBuffer };
let studio: Studio | null = null;

function open(): Studio | null {
  const ctx = audio();
  if (!ctx) return null;
  if (studio?.ctx === ctx) return studio;
  const press = ctx.createDynamicsCompressor();
  press.threshold.value = -9;
  press.ratio.value = 5;
  press.attack.value = 0.002;
  press.release.value = 0.2;
  press.connect(ctx.destination);
  const out = ctx.createGain();
  out.gain.value = 1.45;
  out.connect(press);
  const rate = ctx.sampleRate;
  // a big dark room
  const tail = ctx.createBuffer(2, Math.floor(rate * 1.9), rate);
  for (let c = 0; c < 2; c++) {
    const data = tail.getChannelData(c);
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      low += (Math.random() * 2 - 1 - low) * (0.55 - 0.45 * t);
      data[i] = low * (1 - t) ** 3.2;
    }
  }
  const room = ctx.createConvolver();
  room.buffer = tail;
  const wet = ctx.createGain();
  wet.gain.value = 0.8;
  room.connect(wet).connect(press);
  const hiss = ctx.createBuffer(1, rate * 2, rate);
  const h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
  studio = { ctx, out, room, hiss };
  return studio;
}

type Shape = { at?: number; wet?: number; attack?: number };
function note(type: OscillatorType, from: number, to: number, dur: number, vol: number, s: Shape = {}) {
  const st = open();
  if (!st) return;
  const t = st.ctx.currentTime + (s.at ?? 0);
  const o = st.ctx.createOscillator();
  const g = st.ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(10, to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + (s.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(st.out);
  if (s.wet) {
    const w = st.ctx.createGain();
    w.gain.value = s.wet;
    g.connect(w).connect(st.room);
  }
  o.start(t);
  o.stop(t + dur + 0.03);
}
function air(
  filter: BiquadFilterType,
  from: number,
  to: number,
  dur: number,
  vol: number,
  s: Shape & { q?: number } = {},
) {
  const st = open();
  if (!st) return;
  const t = st.ctx.currentTime + (s.at ?? 0);
  const src = st.ctx.createBufferSource();
  src.buffer = st.hiss;
  const f = st.ctx.createBiquadFilter();
  f.type = filter;
  f.Q.value = s.q ?? 0.8;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  const g = st.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + (s.attack ?? 0.003));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(st.out);
  if (s.wet) {
    const w = st.ctx.createGain();
    w.gain.value = s.wet;
    g.connect(w).connect(st.room);
  }
  src.start(t, Math.random());
  src.stop(t + dur + 0.03);
}

const SCALE = [329.6, 392, 440, 493.9, 587.3]; // E G A B D
const step = (n: number) => SCALE[((n % 5) + 5) % 5] * 2 ** Math.min(2, Math.floor(n / 5));

export const boom = (p = 1, at = 0) => {
  note('sine', 118 + 40 * p, 30, 0.5 + 0.4 * p, 0.5 + 0.4 * p, { at, wet: 0.3 * p });
  air('lowpass', 1500, 90, 0.35 + 0.35 * p, 0.35 * p + 0.15, { at, wet: 0.35 });
};
const voices: Record<HeroId, (p: number) => void> = {
  // a struck bell
  cap: (p) => {
    [1, 2.76, 4.07, 5.4].forEach((k, i) =>
      note('sine', 392 * k, 388 * k, 0.75 / (1 + i * 0.6), 0.26 / (1 + i * 0.7), { wet: 0.5 }),
    );
    air('highpass', 5200, 3800, 0.06, 0.3);
    note('sine', 150, 48, 0.28, 0.6 + 0.3 * p);
  },
  // a charged beam
  iron: (p) => {
    note('sawtooth', 1500, 180, 0.3, 0.24, { wet: 0.3 });
    note('sawtooth', 1512, 170, 0.3, 0.2);
    air('bandpass', 4200, 500, 0.26, 0.32, { q: 1.4, wet: 0.3 });
    note('sine', 140, 44, 0.32, 0.6 + 0.3 * p);
  },
  // thunder
  thor: (p) => {
    air('highpass', 2600, 1400, 0.05, 0.6);
    air('lowpass', 3600, 140, 0.55 + 0.3 * p, 0.5, { wet: 0.8 });
    for (let i = 0; i < 4; i++) air('bandpass', 1800, 900, 0.04, 0.22, { at: 0.03 + i * 0.04 * (1 + Math.random()) });
    note('sine', 96, 30, 0.55, 0.7 + 0.3 * p, { wet: 0.3 });
  },
  // a fist through a floor
  hulk: (p) => {
    note('sine', 170, 28, 0.55, 0.75, { wet: 0.3 });
    note('triangle', 84, 34, 0.3, 0.4);
    air('lowpass', 900, 110, 0.4, 0.55);
    for (let i = 0; i < 5; i++)
      air('lowpass', 700 + Math.random() * 900, 200, 0.06, 0.2 + 0.1 * p, { at: 0.09 + Math.random() * 0.26 });
  },
  // three quick shots
  widow: (p) => {
    for (let i = 0; i < 3; i++) {
      note('square', 1900 - i * 160, 240, 0.055, 0.09, { at: i * 0.046 });
      air('highpass', 5200, 3000, 0.05, 0.13, { at: i * 0.046 });
    }
    note('sine', 128, 46, 0.26, 0.45 + 0.15 * p, { at: 0.09 });
    air('bandpass', 3400, 2600, 0.16, 0.14, { q: 9, at: 0.1, wet: 0.4 });
  },
  // a chord pulled out of shape
  witch: (p) => {
    [164.8, 247, 311.1].forEach((f, i) =>
      note('sine', f * 0.92, f * 2.02, 0.42, 0.13, { at: i * 0.02, wet: 0.7, attack: 0.03 }),
    );
    air('bandpass', 420, 3200, 0.32, 0.26, { q: 3, wet: 0.5, attack: 0.09 });
    note('sine', 118, 40, 0.34, 0.36 + 0.2 * p, { at: 0.13 });
  },
};

export const sound = {
  boom,
  /** A hero lands a hit. `climb` walks up the scale as a run builds. */
  hit(hero: HeroId, power: number, climb = -1) {
    voices[hero](power);
    if (climb >= 0) note('triangle', step(climb), step(climb), 0.24, 0.17, { wet: 0.5 });
  },
  perfect() {
    note('sine', 1318.5, 1318.5, 0.34, 0.17, { wet: 0.7 });
    note('sine', 1975.5, 1975.5, 0.42, 0.13, { at: 0.045, wet: 0.7 });
  },
  up(level: number) {
    [0, 2, 4].forEach((k, i) => note('triangle', step(level * 2 + k), step(level * 2 + k), 0.3, 0.13, { at: i * 0.055, wet: 0.6 }));
    boom(0.35);
  },
  miss() {
    note('sawtooth', 175, 58, 0.42, 0.75, { wet: 0.3 });
    note('square', 98, 76, 0.3, 0.34);
    air('lowpass', 900, 160, 0.2, 0.5);
  },
  slam() {
    boom(1.2);
    air('highpass', 1800, 5200, 0.3, 0.16, { wet: 0.6 });
    note('sawtooth', 82.4, 82.4, 0.9, 0.13, { wet: 0.6 });
    note('sawtooth', 123.5, 123.5, 0.9, 0.09, { wet: 0.6 });
  },
  rise(seconds: number) {
    air('bandpass', 260, 5200, seconds, 0.6, { q: 1.6, attack: seconds * 0.86, wet: 0.3 });
    note('sawtooth', 82.4, 329.6, seconds, 0.17, { attack: seconds * 0.8 });
  },
  tick(urgent: boolean) {
    note('square', urgent ? 1760 : 1240, urgent ? 1500 : 1000, 0.04, urgent ? 0.2 : 0.11);
    air('highpass', 4200, 3600, 0.02, urgent ? 0.2 : 0.12);
  },
  heart(vol = 1) {
    note('sine', 74, 40, 0.16, 0.7 * vol);
    note('sine', 66, 36, 0.2, 0.55 * vol, { at: 0.17 });
  },
  shatter() {
    boom(1.3);
    air('highpass', 3200, 6800, 0.9, 0.42, { wet: 0.9 });
    for (let i = 0; i < 18; i++) {
      const f = 1800 + Math.random() * 5200;
      note('sine', f, f * 0.97, 0.12 + Math.random() * 0.3, 0.05, { at: Math.random() * 0.75, wet: 0.7 });
    }
  },
  /** Midnight. Four low bells. */
  toll() {
    for (let i = 0; i < 3; i++)
      [82.4, 164.8, 196, 247].forEach((f, k) => note('sine', f, f * 0.995, 1.7, 0.22 / (k + 1), { at: i * 0.72, wet: 0.7 }));
  },
  win() {
    [329.6, 392, 493.9, 659.3].forEach((f, i) => {
      note('triangle', f, f, 0.9, 0.12, { at: i * 0.11, wet: 0.8 });
      note('sine', f / 2, f / 2, 1.1, 0.1, { at: i * 0.11, wet: 0.5 });
    });
    boom(0.8);
  },
  /** Doom's voice: a rumble under each word on screen. */
  word() {
    const f = 52 + Math.random() * 14;
    note('sawtooth', f * 2, f * 1.7, 0.16, 0.2, { wet: 0.6 });
    note('sawtooth', f * 2.03, f * 1.66, 0.16, 0.16);
    note('sine', f * 1.5, f * 1.3, 0.14, 0.4);
  },
  /** Dice in a cupped hand. */
  rattle(count: number) {
    for (let i = 0; i < Math.min(14, 5 + count); i++)
      air('bandpass', 1900 + Math.random() * 1700, 1300, 0.045, 0.55, { q: 2, at: Math.random() * 0.5 });
  },
  /** They stop. The more hits, the brighter it rings. */
  clack(hits: number) {
    for (let i = 0; i < 3; i++) air('bandpass', 2600 - i * 300, 1500, 0.05, 0.75, { q: 1.6, at: i * 0.03 });
    note('sine', 210, 120, 0.07, 0.3);
    if (hits > 3) note('triangle', step(hits % 9), step(hits % 9), 0.34, 0.2, { at: 0.06, wet: 0.5 });
  },
  shield() {
    [523, 784, 1175].forEach((f, i) => note('sine', f, f * 1.01, 0.5, 0.24 / (i + 1), { wet: 0.8, attack: 0.01 }));
    air('bandpass', 900, 2400, 0.22, 0.4, { q: 2, wet: 0.4 });
  },
  /** Doom gets his way. */
  doom() {
    note('sawtooth', 110, 55, 0.6, 0.26, { wet: 0.5 });
    note('sawtooth', 116.5, 58, 0.6, 0.2, { wet: 0.4 });
    note('sine', 82, 34, 0.5, 0.6);
    air('lowpass', 900, 120, 0.4, 0.3, { wet: 0.4 });
  },
  portal() {
    air('bandpass', 300, 3000, 0.7, 0.4, { q: 4, attack: 0.3, wet: 0.7 });
    [247, 311.1, 370].forEach((f, i) => note('sine', f, f * 1.5, 0.8, 0.13, { at: i * 0.07, attack: 0.15, wet: 0.8 }));
  },
  turn() {
    note('triangle', 329.6, 329.6, 0.22, 0.28, { wet: 0.4 });
    note('triangle', 493.9, 493.9, 0.36, 0.28, { at: 0.11, wet: 0.5 });
  },
  tap() {
    note('sine', 520, 660, 0.07, 0.2);
  },
};
export type Cue = keyof typeof sound;
