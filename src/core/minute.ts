// The one-minute fight. One thumb and nothing to read: tap when the hand crosses the light.
// Pure and seeded, so it can be tested and simulated without a screen.
import { nextU32, seedRng, type RngState } from './rng';

export const SECONDS = 40;
export const MAX_MULT = 5;
export const ULTIMATE = 10; // every tenth hit
const SLOW = 0.45; // turns a second
const FAST = 0.95;
const HALF = 0.042; // half the light's width, in turns
const DEAD_ON = 0.38; // the bright middle of the light
const RING = 2.6; // the last ring starts this big and closes on 1
const CLOSE = 0.95; // how fast it closes, per second
const LAST = 3000;

export type Grade = 'perfect' | 'hit' | 'miss' | 'pass';
export type Blow = {
  grade: Grade;
  gain: number;
  at: number; // where on the dial
  mult: number;
  up: boolean; // the multiplier just went up
  ultimate: boolean;
  broke: number; // the combo this ended
};
export type Run = {
  rng: RngState;
  state: 'ready' | 'run' | 'last' | 'done';
  left: number;
  hand: number; // clockwise from 12, 0–1
  dir: 1 | -1;
  speed: number;
  light: number;
  half: number;
  combo: number;
  top: number;
  hits: number;
  perfect: number;
  misses: number;
  score: number;
  ring: number;
  final: number; // 0–1, how well the last hit landed. −1 until then
};

const wrap = (n: number) => ((n % 1) + 1) % 1;
/** Shortest way round the dial from a to b. */
export const gap = (a: number, b: number) => wrap(b - a + 0.5) - 0.5;
const rand = (r: Run) => nextU32(r.rng) / 4294967296;
export const mult = (r: Run) => Math.min(MAX_MULT, 1 + Math.floor(r.combo / 4));

export function newRun(seed: number): Run {
  return {
    rng: seedRng(seed),
    state: 'ready',
    left: SECONDS,
    hand: 0.62,
    dir: 1,
    speed: 0.3,
    light: 0,
    half: HALF * 1.5, // a generous first one, straight up at 12
    combo: 0,
    top: 0,
    hits: 0,
    perfect: 0,
    misses: 0,
    score: 0,
    ring: RING,
    final: -1,
  };
}

// Always leave the same thinking time. A faster hand gets a light further away.
function move(r: Run) {
  const away = r.speed * (0.46 + rand(r) * 0.42);
  r.light = wrap(r.hand + r.dir * Math.min(0.62, Math.max(0.17, away)));
  r.half = HALF;
}
function slower(r: Run) {
  r.speed = SLOW + (r.speed - SLOW) * 0.7;
}
const blow = (r: Run, grade: Grade, extra: Partial<Blow> = {}): Blow => ({
  grade,
  gain: 0,
  at: r.light,
  mult: mult(r),
  up: false,
  ultimate: false,
  broke: 0,
  ...extra,
});

/** Move time on. Returns something when a light goes by untouched, or the last ring closes. */
export function advance(r: Run, dt: number): Blow | null {
  if (r.state === 'ready') {
    r.hand = wrap(r.hand + r.dir * r.speed * dt);
    return null;
  }
  if (r.state === 'run') {
    r.left = Math.max(0, r.left - dt);
    if (!r.left) {
      r.state = 'last';
      r.ring = RING;
      return null;
    }
    const before = gap(r.hand, r.light) * r.dir;
    r.hand = wrap(r.hand + r.dir * r.speed * dt);
    const after = gap(r.hand, r.light) * r.dir;
    if (before > -r.half * 1.4 && after <= -r.half * 1.4 && before - after < 0.5) {
      const at = r.light;
      const broke = r.combo;
      r.combo = 0;
      slower(r);
      move(r);
      return blow(r, 'pass', { at, broke });
    }
    return null;
  }
  if (r.state === 'last') {
    r.ring -= CLOSE * dt;
    if (r.ring < 0.45) return finish(r, 0);
  }
  return null;
}

function finish(r: Run, quality: number): Blow {
  r.final = quality;
  r.state = 'done';
  const gain = Math.round((LAST * quality) / 10) * 10;
  r.score += gain;
  return blow(r, quality > 0.92 ? 'perfect' : quality > 0 ? 'hit' : 'miss', { gain, at: 0 });
}

/** `shift` corrects for the moment the finger landed, in seconds from the last frame. */
export function tap(r: Run, shift = 0): Blow | null {
  if (r.state === 'done') return null;
  if (r.state === 'last') {
    // Seconds early or late. Dead on is within a thirtieth of a second.
    const off = Math.abs((r.ring - 1) / CLOSE - shift);
    return finish(r, off < 0.034 ? 1 : Math.max(0, 1 - (off - 0.034) / 0.27) ** 1.4);
  }
  const off = Math.abs(gap(wrap(r.hand + r.dir * r.speed * shift), r.light));
  if (off > r.half) {
    if (r.state === 'ready') return blow(r, 'miss'); // free practice until the first hit
    const broke = r.combo;
    r.combo = 0;
    r.misses++;
    r.left = Math.max(0.01, r.left - 1);
    slower(r);
    return blow(r, 'miss', { at: r.hand, broke });
  }
  const at = r.light;
  const before = mult(r);
  const perfect = off <= r.half * DEAD_ON;
  r.state = 'run';
  r.hits++;
  if (perfect) r.perfect++;
  r.combo++;
  r.top = Math.max(r.top, r.combo);
  const m = mult(r);
  const ultimate = r.hits % ULTIMATE === 0;
  const gain = (perfect ? 100 : 60) * m + (ultimate ? 200 * m : 0);
  r.score += gain;
  r.speed = Math.min(FAST, Math.max(SLOW, r.speed) + 0.012);
  r.dir = -r.dir as 1 | -1;
  move(r);
  return blow(r, perfect ? 'perfect' : 'hit', { gain, at, mult: m, up: m > before, ultimate });
}

// What the city calls you afterwards.
export const ranks: [number, string, string][] = [
  [0, 'Doom’s intern', 'He says you’re coming along nicely.'],
  [3500, 'Snack carrier', 'Every team needs one.'],
  [6500, 'Handy in a crisis', 'Doom looked up from his desk.'],
  [9500, 'Proper hero', 'Doom has asked for your name.'],
  [13500, 'Earth’s mightiest thumb', 'Doom is telling people you cheated.'],
  [19000, 'Doom’s worst nightmare', 'He’s sleeping with the light on.'],
  [26000, 'Beyond the multiverse', 'Other Dooms, in other realities, have heard about this.'],
];
export const rank = (score: number) => [...ranks].reverse().find(([from]) => score >= from)!;
