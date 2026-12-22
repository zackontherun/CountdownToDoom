// The light a hero gives off once they've transformed. It works at any size, from a small face in
// the team row to a full screen. Only light and lines: nothing here draws a character or a logo.
import type { HeroId } from '../core/types';
import { glowOf } from './glow';

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** The same number for the same input, so a flicker holds still between frames. */
const noise = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

type Brush = {
  g: G;
  x: number;
  y: number;
  r: number;
  w: number; // line weight for this size
  t: number; // seconds
  now: number;
  top: boolean; // the last form
  force: number;
};
/** Stroke the current path as a soft halo with a bright line inside it. */
function shine(b: Brush, ink: string, width = 1, a = 1, core = '#ffffff') {
  const { g } = b;
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = ink;
  g.globalAlpha = Math.min(1, 0.34 * a * b.force);
  g.lineWidth = width * b.w * 3.2;
  g.stroke();
  g.strokeStyle = core;
  g.globalAlpha = Math.min(1, 0.95 * a * b.force);
  g.lineWidth = width * b.w;
  g.stroke();
}
const at = (b: Brush, angle: number, far: number): [number, number] => [
  b.x + Math.cos(angle) * b.r * far,
  b.y + Math.sin(angle) * b.r * far,
];
/** Lightning that runs round the rim. */
function arcs(b: Brush, count: number, ink: string, far = 1.1, rough = 0.3) {
  const frame = Math.floor(b.now / 85);
  for (let i = 0; i < count; i++) {
    const seed = frame * 7.31 + i * 31.7;
    const from = noise(seed) * TAU;
    const long = 0.55 + noise(seed + 1) * 1.1;
    b.g.beginPath();
    for (let k = 0; k <= 7; k++) {
      const out = k === 7 ? far + 0.28 + noise(seed + 9) * 0.4 : far + (noise(seed + k + 2) - 0.5) * rough;
      b.g.lineTo(...at(b, from + (long * k) / 7, out));
    }
    shine(b, ink, 1.15, 0.6 + noise(seed + 3) * 0.4);
  }
}
// Seven invented marks, each two or three straight cuts.
const MARKS = [
  [[-1, -1, -1, 1], [-1, -0.2, 1, -1]],
  [[0, -1, 0, 1], [0, -1, 1, 0], [1, 0, 0, 0.3]],
  [[-1, 1, 0, -1], [0, -1, 1, 1]],
  [[-0.6, -1, -0.6, 1], [0.6, -1, 0.6, 1], [-0.6, -0.4, 0.6, 0.4]],
  [[0, -1, 0, 1], [-0.9, -0.5, 0.9, 0.5]],
  [[-1, -1, 1, 0], [1, 0, -1, 1]],
  [[0, -1, 0, 1], [0, 0, 0.9, -0.9], [0, 0, 0.9, 0.9]],
];

const light: Record<HeroId, (b: Brush, ink: string, spark: string) => void> = {
  // gold lightning, then the runes in their own light
  thor(b, ink, spark) {
    arcs(b, b.top ? 5 : 4, b.top ? spark : ink);
    if (!b.top) return;
    const s = b.r * 0.15;
    MARKS.forEach((mark, i) => {
      const [x, y] = at(b, (i / MARKS.length) * TAU + b.t * 0.42, 1.5 + Math.sin(b.t * 2 + i) * 0.05);
      b.g.beginPath();
      for (const [ax, ay, bx, by] of mark) {
        b.g.moveTo(x + ax * s * 0.7, y + ay * s);
        b.g.lineTo(x + bx * s * 0.7, y + by * s);
      }
      shine(b, ink, 1.1, 0.7 + 0.3 * Math.sin(b.t * 3 + i * 2), '#f1fbff');
    });
  },
  // plates that lock into place
  iron(b, ink, spark) {
    const ring = (n: number, far: number, size: number, turn: number) => {
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * TAU + turn;
        const [x, y] = at(b, angle, far);
        b.g.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = angle + (k / 6) * TAU;
          b.g.lineTo(x + Math.cos(a) * b.r * size, y + Math.sin(a) * b.r * size);
        }
        shine(b, ink, 0.9, 0.3 + 0.7 * Math.max(0, Math.sin(b.t * 3.4 - i * 1.3)), spark);
      }
    };
    ring(b.top ? 11 : 9, 1.2, 0.17, b.t * 0.5);
    if (b.top) ring(8, 1.56, 0.12, -b.t * 0.8);
  },
  // red, white and blue, then a storm that has agreed to it
  cap(b, ink, spark) {
    const inks = b.top ? [ink, '#ffffff'] : [ink, '#ffffff', spark];
    const n = b.top ? 18 : 12;
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * TAU + b.t * 0.16;
      const long = (b.top ? 0.7 : 0.42) * (0.55 + 0.45 * Math.sin(b.t * 2.1 + i * 2.4));
      b.g.beginPath();
      b.g.moveTo(...at(b, angle, 1.1));
      b.g.lineTo(...at(b, angle, 1.12 + long));
      shine(b, inks[i % inks.length], 1.2, 0.8, b.top ? '#ffffff' : inks[i % inks.length]);
    }
    if (b.top) arcs(b, 4, ink, 1.16, 0.34);
  },
  // the air around him shakes, then the ground opens
  hulk(b, ink, spark) {
    for (const k of [0, 0.5]) {
      const f = (b.t * 0.95 + k) % 1;
      b.g.beginPath();
      for (let i = 0; i <= 26; i++) {
        const j = i % 26;
        b.g.lineTo(...at(b, (j / 26) * TAU, 1.03 + f * (b.top ? 0.85 : 0.5) + (noise(j + k * 90) - 0.5) * 0.1));
      }
      shine(b, ink, 2.2 * (1 - f), 1 - f, spark);
    }
    if (!b.top) return;
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * TAU + noise(i) * 0.5;
      b.g.beginPath();
      b.g.moveTo(...at(b, angle, 1));
      for (let k = 1; k <= 4; k++) b.g.lineTo(...at(b, angle + (noise(i * 9 + k) - 0.5) * 0.36, 1 + k * 0.17));
      shine(b, ink, 1.3, 0.55 + 0.45 * Math.sin(b.t * 4 + i * 1.9), spark);
    }
  },
  // too fast to follow
  widow(b, ink, spark) {
    for (let k = 0; k < 3; k++) {
      const from = b.t * (1.9 + k * 0.8) * (k % 2 ? -1 : 1);
      b.g.beginPath();
      b.g.arc(b.x, b.y, b.r * (1.12 + k * 0.13), from, from + 1.25 - k * 0.2);
      shine(b, k === 1 ? spark : ink, 1.1, 0.9, k === 1 ? '#fff1dc' : '#ffd0c8');
    }
    if (!b.top) return;
    const frame = Math.floor(b.now / 120);
    for (let i = 0; i < 3; i++) {
      const angle = noise(frame * 3.7 + i * 11) * TAU;
      b.g.beginPath();
      b.g.moveTo(...at(b, angle, 1.05));
      b.g.lineTo(...at(b, angle + 0.3, 1.35 + noise(frame + i * 5) * 0.4));
      shine(b, ink, 1.5, 0.9, spark);
    }
  },
  // threads that won't keep still
  witch(b, ink, spark) {
    for (let k = 0; k < (b.top ? 4 : 2); k++) {
      b.g.beginPath();
      for (let i = 0; i <= 44; i++) {
        const a = (i / 44) * TAU;
        const wave = 0.1 * Math.sin(3 * a + b.t * 2.2 + k * 2) + 0.06 * Math.sin(5 * a - b.t * 3.1 + k);
        b.g.lineTo(...at(b, a, 1.14 + k * 0.08 + wave * (b.top ? 1.5 : 1)));
      }
      shine(b, k % 2 ? spark : ink, 1, 0.8, k % 2 ? '#fff0ea' : '#ffd0d0');
    }
    if (!b.top) return;
    for (let i = 0; i < 5; i++) {
      const [x, y] = at(b, (i / 5) * TAU - b.t * 0.7, 1.6 + 0.07 * Math.sin(b.t * 2.6 + i * 2));
      const s = b.r * 0.12;
      b.g.beginPath();
      b.g.moveTo(x, y - s * 1.5);
      b.g.lineTo(x + s, y);
      b.g.lineTo(x, y + s * 1.5);
      b.g.lineTo(x - s, y);
      b.g.closePath();
      shine(b, ink, 1, 0.9, spark);
    }
  },
};

/** `level` is the hero's form. The first one gives off nothing yet. */
export function aura(g: G, hero: HeroId, x: number, y: number, r: number, level: number, now: number, force = 1) {
  if (level < 2 || r < 4) return;
  const { ink, spark } = glowOf(hero, level);
  const top = level > 2;
  const reach = r * (top ? 2.15 : 1.75);
  g.save();
  // hollow, so the face in the middle stays clear
  const halo = g.createRadialGradient(x, y, r * 0.5, x, y, reach);
  // two-coloured light reads as one: the brighter of them fills the air
  const air = hero === 'thor' && top ? spark : ink;
  halo.addColorStop(0, air + '00');
  halo.addColorStop((r * 0.5) / (reach - r * 0.5), air);
  halo.addColorStop(1, air + '00');
  g.fillStyle = halo;
  g.globalAlpha = Math.min(1, (top ? 0.62 : 0.42) * force * (0.88 + 0.12 * Math.sin(now / 260)));
  g.fillRect(x - reach, y - reach, reach * 2, reach * 2);
  light[hero]({ g, x, y, r, w: Math.max(1, (r / 19) ** 0.62), t: now / 1000, now, top, force }, ink, spark);
  g.restore();
}
