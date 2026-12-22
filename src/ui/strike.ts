// Attack effects on a see-through canvas. Every hero hits in their own way. All of it is light,
// lines and debris: nothing here draws a character, a weapon or a logo.
import type { HeroId } from '../core/types';
import { glowOf, type Glow } from './glow';

type Dot = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  ink: string;
  pull: number;
  spin?: number; // rocks and glass tumble
};
type Layer = { born: number; life: number; draw: (g: CanvasRenderingContext2D, t: number) => void };
type Spot = { x: number; y: number };

const TAU = Math.PI * 2;
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);
const ease = (t: number) => 1 - (1 - t) ** 3;
const mix = (a: Spot, b: Spot, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const alpha = (hex: string, a: number) =>
  hex +
  Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');

/** A crooked line between two points. */
function crooked(a: Spot, b: Spot, rough: number): Spot[] {
  let line = [a, b];
  let sway = Math.hypot(b.x - a.x, b.y - a.y) * rough;
  for (let k = 0; k < 6; k++) {
    const next: Spot[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1];
      const q = line[i];
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const off = rnd(sway, -sway);
      next.push(
        { x: (p.x + q.x) / 2 - ((q.y - p.y) / len) * off, y: (p.y + q.y) / 2 + ((q.x - p.x) / len) * off },
        q,
      );
    }
    line = next;
    sway *= 0.52;
  }
  return line;
}
function trace(g: CanvasRenderingContext2D, line: Spot[]) {
  g.beginPath();
  line.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
}
/** One bright core inside two soft halos. Cheaper than a blur on phones. */
function glow(g: CanvasRenderingContext2D, ink: string, width: number, a: number) {
  g.lineCap = g.lineJoin = 'round';
  for (const [w, c, k] of [
    [width * 5, ink, 0.13],
    [width * 2.4, ink, 0.4],
    [width, '#ffffff', 1],
  ] as const) {
    g.lineWidth = w;
    g.strokeStyle = alpha(c, k * a);
    g.stroke();
  }
}
function flare(g: CanvasRenderingContext2D, p: Spot, r: number, ink: string, a: number) {
  if (r < 1 || a <= 0) return;
  const shine = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
  shine.addColorStop(0, alpha('#ffffff', a));
  shine.addColorStop(0.2, alpha(ink, a * 0.75));
  shine.addColorStop(1, alpha(ink, 0));
  g.fillStyle = shine;
  g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
}

export class Strike {
  readonly canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private dots: Dot[] = [];
  private layers: Layer[] = [];
  private shards: {
    path: Spot[];
    c: Spot;
    vx: number;
    vy: number;
    spin: number;
    flip: number;
  }[] = [];
  private pane?: HTMLCanvasElement;
  private broke = 0;
  private quake = 0;
  private previous = 0;
  w = 0;
  h = 0;
  calm = false; // reduced motion

  constructor() {
    this.canvas.className = 'strike';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.g = this.canvas.getContext('2d')!;
  }
  size(w: number, h: number) {
    const s = Math.min(2, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * s);
    this.canvas.height = Math.round(h * s);
    this.g.setTransform(s, 0, 0, s, 0, 0);
  }
  /** Where the camera has been knocked to. */
  shake(now: number): Spot {
    if (this.calm || this.quake < 0.3) return { x: 0, y: 0 };
    return { x: Math.sin(now * 0.071) * this.quake, y: Math.cos(now * 0.093) * this.quake };
  }
  get busy() {
    return !!(this.dots.length || this.layers.length || this.shards.length);
  }

  private add(life: number, draw: Layer['draw'], delay = 0) {
    this.layers.push({ born: performance.now() + delay, life, draw });
  }
  burst(p: Spot, ink: string, count: number, speed: number, pull = 520, size = 2.2) {
    const now = performance.now();
    if (this.calm) count = Math.ceil(count / 4);
    for (let i = 0; i < count && this.dots.length < 420; i++) {
      const a = rnd(TAU);
      const v = speed * rnd(1.15, 0.2);
      this.dots.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        born: now,
        life: rnd(720, 260),
        size: rnd(size, size * 0.4),
        ink: i % 4 ? ink : '#fffbe8',
        pull,
      });
    }
  }
  rocks(p: Spot, ink: string, count: number, speed: number) {
    const now = performance.now();
    if (this.calm) return;
    for (let i = 0; i < count; i++) {
      const a = rnd(-0.1, -Math.PI + 0.1);
      const v = speed * rnd(1, 0.35);
      this.dots.push({
        x: p.x + rnd(18, -18),
        y: p.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        born: now,
        life: rnd(1100, 600),
        size: rnd(11, 4),
        ink,
        pull: 1150,
        spin: rnd(9, -9),
      });
    }
  }
  ring(p: Spot, ink: string, from: number, to: number, life = 420, width = 5) {
    this.add(life, (g, t) => {
      g.beginPath();
      g.arc(p.x, p.y, from + (to - from) * ease(t), 0, TAU);
      glow(g, ink, width * (1 - t), 1 - t);
    });
  }
  /** Energy pulled in from every side. */
  gather(p: Spot, ink: string, count: number, life: number, reach: number) {
    const bits = Array.from({ length: this.calm ? Math.ceil(count / 5) : count }, (_, i) => ({
      a: rnd(TAU),
      d: reach * rnd(1, 0.5),
      from: rnd(0.55),
      w: rnd(3, 0.9),
      turn: rnd(0.7, -0.7),
      ink: i % 3 ? ink : '#fff6dc',
    }));
    this.add(life, (g, t) => {
      g.lineCap = 'round';
      for (const b of bits) {
        const f = (t - b.from) / (1 - b.from);
        if (f <= 0) continue;
        const spot = (k: number) => {
          const d = b.d * (1 - Math.max(0, k) ** 1.5);
          const a = b.a + b.turn * k;
          return { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
        };
        trace(g, [spot(f - 0.12), spot(f - 0.06), spot(f)]);
        g.globalAlpha = Math.min(1, f * 4);
        g.lineWidth = b.w * (0.5 + f);
        g.strokeStyle = b.ink;
        g.stroke();
      }
    });
  }
  /** A blade of light straight across the screen. */
  streak(p: Spot, ink: string, life = 700) {
    this.add(life, (g, t) => {
      const a = (1 - t) ** 1.7;
      const half = this.w * (0.35 + 0.75 * ease(Math.min(1, t * 3)));
      for (const [h, c, k] of [
        [26, ink, 0.4],
        [5, '#ffffff', 1],
      ] as const) {
        const tall = h * (0.35 + a);
        const line = g.createLinearGradient(p.x - half, 0, p.x + half, 0);
        line.addColorStop(0, alpha(c, 0));
        line.addColorStop(0.5, alpha(c, a * k));
        line.addColorStop(1, alpha(c, 0));
        g.fillStyle = line;
        g.beginPath();
        g.ellipse(p.x, p.y, half, tall, 0, 0, TAU);
        g.fill();
      }
      flare(g, p, 150 * (0.5 + a * 0.5), ink, a);
    });
  }
  /** Keep drawing something for a while, such as the light round a hero. */
  hold(life: number, draw: Layer['draw'], delay = 0) {
    this.add(life, draw, delay);
  }
  pop(text: string, p: Spot, ink: string, size = 26, life = 760) {
    this.add(life, (g, t) => {
      const s = size * (t < 0.14 ? 0.5 + (t / 0.14) * 0.72 : 1.22 - 0.22 * Math.min(1, (t - 0.14) / 0.12));
      g.save();
      g.globalCompositeOperation = 'source-over';
      g.font = `${s}px Anton, Impact, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.globalAlpha = t > 0.6 ? (1 - t) / 0.4 : 1;
      const y = p.y - 46 * ease(t);
      const x = Math.max(size * 1.4, Math.min(this.w - size * 1.4, p.x));
      g.lineWidth = size * 0.2;
      g.lineJoin = 'round';
      g.strokeStyle = '#03080dd9';
      g.strokeText(text, x, y);
      g.fillStyle = ink;
      g.fillText(text, x, y);
      g.restore();
    });
  }

  /** One hero's attack. `power` runs from 0 to 1. */
  hit(hero: HeroId, from: Spot, to: Spot, power: number, delay = 0, level = 1) {
    const look: Glow = glowOf(hero, level);
    const ink = look.ink;
    const big = 0.55 + power * 0.9;
    const land = (after: number) =>
      window.setTimeout(() => {
        this.burst(to, ink, 14 + 26 * power, 230 + 330 * power);
        this.ring(to, ink, 6, 40 + 70 * power, 380, 3 + 4 * power);
        this.quake = Math.max(this.quake, (hero === 'hulk' ? 9 : 5) * (0.5 + power));
      }, delay + after);
    const spark = (life: number, r: number, after = 0) =>
      this.add(life, (g, t) => flare(g, to, r * big * (1 - t * 0.5), ink, (1 - t) ** 1.6), delay + after);

    // Captain America gets lightning too, once he's worthy of it.
    if (hero === 'thor' || (hero === 'cap' && level > 2)) {
      const sky = { x: to.x + rnd(90, -90), y: -20 };
      let lines: Spot[][] = [];
      let drawn = -1;
      this.add(
        250,
        (g, t) => {
          const frame = Math.floor(t * 5);
          if (frame !== drawn) {
            drawn = frame;
            const main = crooked(sky, to, 0.11);
            const cut = main[Math.floor(rnd(44, 22))] ?? to;
            const twig = main[Math.floor(rnd(34, 12))] ?? to;
            lines = [
              main,
              crooked(cut, { x: cut.x + rnd(130, -130), y: cut.y + rnd(120, 40) }, 0.16),
              crooked(twig, { x: twig.x + rnd(110, -110), y: twig.y + rnd(100, 30) }, 0.16),
            ];
          }
          const a = (1 - t) ** 0.7 * (frame % 2 ? 0.55 : 1);
          lines.forEach((line, i) => {
            trace(g, line);
            glow(g, i ? look.spark : ink, (i ? 1.3 : 3.1) * big, a);
          });
        },
        delay,
      );
      if (hero === 'thor') {
        spark(300, 95);
        land(20);
      }
    }
    if (hero === 'iron') {
      this.add(
        230,
        (g, t) => {
          const head = mix(from, to, Math.min(1, t * 6));
          trace(g, [from, head]);
          glow(g, look.spark, (1 - t) * 9 * big, 1 - t);
          trace(g, [from, head]);
          glow(g, ink, (1 - t) * 4 * big, 1 - t);
          flare(g, from, 52 * big * (1 - t), look.spark, 1 - t);
        },
        delay,
      );
      spark(280, 88, 40);
      land(45);
    } else if (hero === 'hulk') {
      this.add(
        360,
        (g, t) => {
          for (const k of [1, 0.66, 0.36]) {
            const e = ease(Math.min(1, t * (1.2 + k)));
            g.beginPath();
            g.ellipse(to.x, to.y, 118 * k * e * big, 118 * k * e * big * 0.82, 0, 0, TAU);
            glow(g, ink, 6 * (1 - t) * big, 1 - t);
          }
        },
        delay,
      );
      spark(340, 120);
      window.setTimeout(() => this.rocks(to, '#39533a', 7 + Math.round(8 * power), 480), delay);
      land(0);
    } else if (hero === 'cap') {
      // Straight in, off the rim, and back to the hand that threw it.
      const side = to.x < this.w / 2 ? this.w + 30 : -30;
      const away = { x: side, y: to.y - 90 };
      const path = [from, to, away, from];
      this.add(
        430,
        (g, t) => {
          const at = (f: number) => {
            const k = Math.max(0, Math.min(2.999, f * 3));
            const i = Math.floor(k);
            return mix(path[i], path[i + 1], k - i);
          };
          const head = Math.min(1, t * 1.25);
          const tail = Math.max(0, head - 0.24);
          const line: Spot[] = [];
          for (let i = 0; i <= 26; i++) line.push(at(tail + ((head - tail) * i) / 26));
          trace(g, line);
          glow(g, ink, 4.2 * big, 1 - t * t);
          flare(g, at(head), 34 * big, look.spark, 1 - t * t);
        },
        delay,
      );
      spark(300, 82, 110);
      land(115);
    } else if (hero === 'widow') {
      [-1, 0, 1].forEach((k, i) => {
        const off = { x: k * 13, y: k * 4 };
        this.add(
          170,
          (g, t) => {
            const a = { x: from.x + off.x * 4, y: from.y };
            const b = { x: to.x + off.x, y: to.y + off.y };
            trace(g, [mix(a, b, Math.max(0, t * 1.9 - 0.55)), mix(a, b, Math.min(1, t * 1.9))]);
            glow(g, ink, 2.7 * big, 1 - t * 0.5);
          },
          delay + i * 46,
        );
      });
      this.add(
        260,
        (g, t) => {
          for (let i = 0; i < 3; i++) {
            const a = rnd(TAU);
            const r = 62 * big;
            trace(g, crooked(to, { x: to.x + Math.cos(a) * r, y: to.y + Math.sin(a) * r }, 0.2));
            glow(g, look.spark, 1.3, (1 - t) * 0.8);
          }
        },
        delay + 100,
      );
      spark(260, 70, 80);
      land(90);
    } else if (hero === 'witch') {
      const turn = rnd(TAU);
      this.add(
        380,
        (g, t) => {
          const head = Math.min(1, t * 2.1);
          const tail = Math.max(0, t * 2.1 - 0.75);
          const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
          const nx = -(to.y - from.y) / len;
          const ny = (to.x - from.x) / len;
          for (let k = 0; k < 3; k++) {
            const line: Spot[] = [];
            for (let i = 0; i <= 26; i++) {
              const f = tail + ((head - tail) * i) / 26;
              const p = mix(from, to, f);
              const s = Math.sin(f * 9 + turn + (k * TAU) / 3) * 58 * (1 - f) ** 0.8 * Math.min(1, f * 5);
              line.push({ x: p.x + nx * s, y: p.y + ny * s });
            }
            trace(g, line);
            glow(g, k === 1 ? look.spark : ink, 2.6 * big, 1 - t);
          }
          g.beginPath();
          for (let i = 0; i <= 6; i++) {
            const a = (i / 6) * TAU + t * 2.2;
            const r = 66 * ease(t) * big;
            g[i ? 'lineTo' : 'moveTo'](to.x + Math.cos(a) * r, to.y + Math.sin(a) * r);
          }
          glow(g, look.spark, 2.4 * (1 - t), t > 0.3 ? 1 - t : 0);
        },
        delay,
      );
      spark(320, 86, 130);
      land(140);
    }
  }
  jolt(force: number) {
    this.quake = Math.max(this.quake, force);
  }

  /** Break a round piece of the picture into glass that falls towards you. */
  shatter(source: HTMLCanvasElement, c: Spot, r: number) {
    const pane = document.createElement('canvas');
    const s = Math.min(2, devicePixelRatio || 1);
    const span = r * 1.12;
    pane.width = pane.height = Math.ceil(span * 2 * s);
    const g = pane.getContext('2d')!;
    const k = source.width / (source.clientWidth || this.w);
    try {
      g.drawImage(source, (c.x - span) * k, (c.y - span) * k, span * 2 * k, span * 2 * k, 0, 0, pane.width, pane.height);
    } catch {
      return;
    }
    this.pane = pane;
    this.broke = performance.now();
    this.shards = [];
    const spokes = 11;
    const rows = [0, 0.24, 0.5, 0.78, 1.1];
    const point = (row: number, i: number) => {
      const a = ((i + (row % 2) * 0.5) / spokes) * TAU + Math.sin(i * 7.3 + row * 3.1) * 0.13;
      const d = rows[row] * r * (row && row < 4 ? 1 + Math.sin(i * 3.7 + row) * 0.13 : 1);
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    };
    for (let row = 0; row < 4; row++)
      for (let i = 0; i < spokes; i++) {
        const cell = row
          ? [
              [point(row, i), point(row + 1, i), point(row, i + 1)],
              [point(row, i + 1), point(row + 1, i), point(row + 1, i + 1)],
            ]
          : [[{ x: 0, y: 0 }, point(1, i), point(1, i + 1)]];
        for (const path of cell) {
          const mid = {
            x: path.reduce((n, p) => n + p.x, 0) / 3,
            y: path.reduce((n, p) => n + p.y, 0) / 3,
          };
          const out = rnd(3.4, 1.1);
          this.shards.push({
            path,
            c: mid,
            vx: mid.x * out + rnd(60, -60),
            vy: mid.y * out - rnd(260, 60),
            spin: rnd(6, -6),
            flip: rnd(7, 2),
          });
        }
      }
    this.quake = 16;
  }

  draw(now: number, under?: (g: CanvasRenderingContext2D) => void) {
    const g = this.g;
    const dt = Math.min(0.05, Math.max(0, (now - this.previous) / 1000));
    this.previous = now;
    this.quake *= Math.exp(-dt * 9);
    g.clearRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'lighter';
    if (under) {
      g.save();
      under(g);
      g.restore();
    }
    this.layers = this.layers.filter((l) => {
      const t = (now - l.born) / l.life;
      if (t >= 1) return false;
      if (t >= 0) {
        g.save();
        l.draw(g, t);
        g.restore();
      }
      return true;
    });
    const drag = Math.exp(-dt * 2.4);
    this.dots = this.dots.filter((d) => {
      const t = (now - d.born) / d.life;
      if (t >= 1) return false;
      d.vy += d.pull * dt;
      d.vx *= drag;
      d.vy *= d.spin ? 1 : drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.spin) {
        g.save();
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = Math.min(1, (1 - t) * 3);
        g.translate(d.x, d.y);
        g.rotate(d.spin * t * 3);
        g.fillStyle = d.ink;
        g.beginPath();
        g.moveTo(-d.size, -d.size * 0.4);
        g.lineTo(d.size * 0.3, -d.size);
        g.lineTo(d.size, d.size * 0.3);
        g.lineTo(-d.size * 0.2, d.size * 0.9);
        g.fill();
        g.restore();
        return true;
      }
      g.beginPath();
      g.moveTo(d.x, d.y);
      g.lineTo(d.x - d.vx * 0.028, d.y - d.vy * 0.028);
      g.lineCap = 'round';
      g.lineWidth = d.size * (1 - t);
      g.strokeStyle = d.ink;
      g.stroke();
      return true;
    });
    if (this.shards.length && this.pane) {
      const t = (now - this.broke) / 1000;
      if (t > 1.9) this.shards = [];
      const span = this.pane.width / Math.min(2, devicePixelRatio || 1) / 2;
      g.globalCompositeOperation = 'source-over';
      for (const s of this.shards) {
        const x = this.origin.x + s.c.x + s.vx * t;
        const y = this.origin.y + s.c.y + s.vy * t + 720 * t * t;
        if (y > this.h + 160) continue;
        g.save();
        g.translate(x, y);
        g.rotate(s.spin * t);
        g.scale(1 + t * 0.8, Math.cos(s.flip * t) * (1 + t * 0.8));
        g.translate(-s.c.x, -s.c.y);
        g.beginPath();
        s.path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.closePath();
        g.globalAlpha = Math.max(0, Math.min(1, (1.9 - t) * 1.6));
        g.save();
        g.clip();
        g.drawImage(this.pane, -span, -span, span * 2, span * 2);
        g.restore();
        g.lineWidth = 1.2;
        g.strokeStyle = '#eafff6b8';
        g.stroke();
        g.restore();
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
  origin: Spot = { x: 0, y: 0 };
  clear() {
    this.dots = [];
    this.layers = [];
    this.shards = [];
    this.quake = 0;
  }
}
