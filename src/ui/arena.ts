// The battlefield behind Party. One live clock that changes with the fight: engines feed it, armour
// plates ring it, rifts tear the sky beside it, and it breaks when you win.
import { floorOf, minutesLeft, type Party } from '../core/party';
import type { HeroId } from '../core/types';
import { timelines } from '../core/world';
import { aura } from './aura';
import { GOLD, MINT, plainDial, Rift, rgb, type Look } from './rift';
import { Strike } from './strike';

type Spot = { x: number; y: number };
const TAU = Math.PI * 2;
const VIOLET = rgb('#9a5bff');
const RED = rgb('#ff4a2e');
const DAWN = rgb('#8ccaff');

export class Arena {
  readonly el = document.createElement('div');
  readonly rift = new Rift();
  readonly strike = new Strike(); // drawn in front of the board, so hits land on top of it
  private back = document.createElement('canvas');
  private g = this.back.getContext('2d')!;
  private want: Partial<Look> = {};
  private raf = 0;
  private previous = 0;
  private sky: HTMLElement | null = null;
  private feeds: { el: HTMLElement; full: number; ink: string }[] = [];
  /** Heroes who have transformed, and where they are on the page. */
  auras: { el: Element; hero: HeroId; level: number; r?: number }[] = [];
  private plates = { now: 0, max: 0 };
  private health = -1;
  private near = 0; // 0 plenty of time, 1 midnight
  private gazeUntil = 0;
  private ringAt = 0;
  private ringDone: ((grade: number) => void) | null = null;
  private ringInk = '#ffd47c';
  private blinkTo = -1;
  shown = false;

  constructor(calm: boolean) {
    this.el.className = 'arena-live';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = '<div class="sky-art"></div><div class="city-art"></div>';
    this.strike.calm = calm;
    this.el.prepend(this.rift.canvas);
    this.el.append(this.back);
    this.el.classList.toggle('still', !this.rift.live);
    this.start();
  }
  private start() {
    if (this.raf) return;
    this.previous = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.rift.stop();
    this.strike.canvas.remove();
    this.el.remove();
  }

  /** Follow the page: where the dial sits, and which stones are feeding his shield. */
  watch(sky: HTMLElement | null, stones: { el: HTMLElement; full: number; ink: string }[]) {
    this.sky = sky;
    this.feeds = stones;
    this.measure(!this.shown);
    this.shown = true;
  }
  private spot = { x: 0, y: 0, r: 80 };
  private gathered = false;
  measure(now = false) {
    const box = this.el.getBoundingClientRect();
    if (!box.width) return;
    if (this.strike.w !== box.width || this.strike.h !== box.height) {
      this.strike.size(box.width, box.height);
      const s = Math.min(2, devicePixelRatio || 1);
      this.back.width = Math.round(box.width * s);
      this.back.height = Math.round(box.height * s);
      this.g.setTransform(s, 0, 0, s, 0, 0);
    }
    if (this.sky) {
      const b = this.sky.getBoundingClientRect();
      const wide = box.width > box.height;
      this.spot = {
        x: b.left - box.left + b.width / 2,
        y: b.top - box.top + b.height / 2,
        r: Math.max(56, Math.min(b.width * (wide ? 0.42 : 0.36), b.height * (this.gathered ? 0.4 : this.plates.max ? 0.375 : this.health >= 0 ? 0.405 : 0.46), 260)),
      };
    }
    // The artwork leaves a hole for the dial.
    const d = this.el.style;
    d.setProperty('--dx', `${Math.round(this.spot.x)}px`);
    d.setProperty('--dy', `${Math.round(this.spot.y)}px`);
    d.setProperty('--dr', `${Math.round(this.spot.r)}px`);
    if (now) Object.assign(this.rift.look, this.spot);
  }
  get dial(): Spot & { r: number } {
    return this.rift.look;
  }
  centre(el: Element | null, up = 0.5): Spot {
    if (!el) return { x: this.dial.x, y: this.dial.y };
    const b = el.getBoundingClientRect();
    const box = this.el.getBoundingClientRect();
    return { x: b.left - box.left + b.width / 2, y: b.top - box.top + b.height * up };
  }

  /** Set the scene for a position. The picture eases there by itself. */
  scene(s: Party) {
    const left = minutesLeft(s) / s.limit;
    this.near = Math.max(0, Math.min(1, 1.1 - left * 1.6));
    const w = this.want;
    const stage = s.phase === 'end' ? 4 : s.phase === 'engines' ? 0 : s.stage;
    const hp = s.maxBoss > floorOf(s) ? s.boss / s.maxBoss : 1;
    this.plates = stage === 1 ? { now: s.plates, max: s.maxPlates } : { now: 0, max: 0 };
    this.health = stage === 2 || stage === 3 ? hp : -1;
    if (!stage) Object.assign(w, { open: 0.95, lid: 0.5, fury: this.near * 0.3, crack: 0, dim: 0.62, energy: MINT });
    else if (stage === 1)
      Object.assign(w, { open: 1, lid: 0.6, fury: 0.42, crack: 0.12 + 0.3 * (1 - s.plates / Math.max(1, s.maxPlates)), dim: 0.55, energy: MINT });
    else if (stage === 2)
      Object.assign(w, { open: 1, lid: 0.74, fury: this.near * 0.18, crack: 0.42 + 0.2 * (1 - hp), dim: 0.5, energy: VIOLET });
    else if (stage === 3) Object.assign(w, { open: 1, lid: 0.95, fury: 1, crack: 0.62 + 0.36 * (1 - hp * 2), dim: 0.42, energy: RED });
    else if (s.winner === 'heroes') Object.assign(w, { open: 0.24, lid: 0, fury: 0, crack: 0, dim: 0.2, energy: DAWN });
    else Object.assign(w, { open: 0.9, lid: 1, fury: 1, crack: 0, dim: 0.75, energy: RED });
    // Midnight looks the same however far they got.
    if (s.together?.why === 'stand') Object.assign(w, { open: 1, lid: 1, fury: 0.95, dim: 0.35, energy: RED });
    this.gathered = !!s.together;
    this.el.dataset.stage = s.together?.why === 'stand' ? '3' : String(stage);
    this.el.dataset.end = s.winner ?? '';
    const d = this.el.style;
    d.setProperty('--near', this.near.toFixed(2));
    // Every surprise pulls the other Manhattan a little closer.
    d.setProperty('--drift', Math.min(1, s.seen.length / 5).toFixed(2));
    d.setProperty('--tint', timelines[s.setup.timeline].tint);
  }
  /** Before a game: calm, watching. */
  idle() {
    this.plates = { now: 0, max: 0 };
    this.health = -1;
    this.feeds = [];
    this.auras = [];
    Object.assign(this.want, { open: 0.6, lid: 0.3, fury: 0, crack: 0, dim: 0.85, energy: MINT });
    this.el.dataset.stage = 'idle';
    this.el.dataset.end = '';
  }
  look(at: Spot, ms = 900) {
    const d = this.dial;
    const len = Math.max(1, Math.hypot(at.x - d.x, at.y - d.y));
    this.want.lookX = (at.x - d.x) / len;
    this.want.lookY = (at.y - d.y) / len;
    this.gazeUntil = performance.now() + ms;
  }
  blink(to = 0.05) {
    this.blinkTo = to;
  }
  /** He opens his eye wide to speak. */
  stare() {
    this.rift.look.lid = Math.min(1, this.rift.look.lid + 0.3);
  }
  wave(at: Spot, force: number, ink?: string) {
    this.rift.wave(at.x, at.y, force, ink ? rgb(ink) : GOLD);
  }
  /** The glass falls out. Used when the shield breaks and when he's beaten. */
  shatter() {
    this.rift.draw(performance.now(), true);
    this.strike.origin = { x: this.dial.x, y: this.dial.y };
    if (this.rift.live) this.strike.shatter(this.rift.canvas, this.dial, this.dial.r * 1.08);
    this.rift.look.crack = 0;
  }

  // ---- the closing ring
  /** Start a ring. Resolves with 0–3 when it's tapped, or 0 when it closes untouched. */
  ring(ink: string): Promise<number> {
    this.ringInk = ink;
    this.ringAt = performance.now() + 380;
    return new Promise((done) => (this.ringDone = done));
  }
  get ringing() {
    return !!this.ringDone;
  }
  private size(now: number) {
    return 2.5 - Math.max(0, now - this.ringAt) / 920;
  }
  tap(stamp: number): number | null {
    if (!this.ringDone) return null;
    // Judge where the ring was when the finger landed. The picture on screen is a frame behind.
    const late = performance.now() - stamp;
    const off = Math.abs(this.size(performance.now() - (late >= 0 && late < 120 ? late : 0) - 18) - 1) * 0.92;
    if (this.size(performance.now()) > 2.45) return null; // it hasn't started moving
    return this.closeRing(off < 0.045 ? 3 : off < 0.11 ? 2 : off < 0.22 ? 1 : 0);
  }
  closeRing(grade: number) {
    const done = this.ringDone;
    this.ringDone = null;
    done?.(grade);
    return grade;
  }

  private frame(now: number) {
    const dt = Math.min(0.05, Math.max(0, (now - this.previous) / 1000));
    this.previous = now;
    if (document.hidden) return;
    const l = this.rift.look;
    const ease = (k: number) => 1 - Math.exp(-dt * k);
    l.x += (this.spot.x - l.x) * ease(9);
    l.y += (this.spot.y - l.y) * ease(9);
    l.r += (this.spot.r - l.r) * ease(7);
    if (now > this.gazeUntil) {
      this.want.lookX = Math.sin(now / 2300) * 0.5;
      this.want.lookY = 0.25 + Math.cos(now / 3100) * 0.3;
    }
    if (this.blinkTo >= 0) {
      l.lid = this.blinkTo;
      this.blinkTo = -1;
    }
    for (const k of ['open', 'lid', 'fury', 'crack', 'dim', 'lookX', 'lookY'] as const) {
      const to = this.want[k];
      if (to !== undefined) l[k] += (to - l[k]) * ease(k === 'lid' ? 6 : k === 'open' ? 2.4 : 3);
    }
    if (this.want.energy) l.energy = l.energy.map((v, i) => v + (this.want.energy![i] - v) * ease(2.4)) as Look['energy'];
    const k = this.strike.shake(now);
    this.el.style.transform = k.x || k.y ? `translate(${k.x.toFixed(1)}px,${k.y.toFixed(1)}px)` : '';
    this.rift.draw(now);
    this.g.clearRect(0, 0, this.strike.w, this.strike.h);
    this.g.globalCompositeOperation = 'lighter';
    this.under(this.g, now);
    this.g.globalCompositeOperation = 'source-over';
    this.strike.draw(now, this.ringDone ? (g) => this.closing(g, now) : undefined);
    if (this.ringDone && this.size(now) < 0.42) this.closeRing(0);
  }

  // Lines and rings that belong to the board, not to an attack.
  private under(g: CanvasRenderingContext2D, now: number) {
    const { x, y, r } = this.rift.look;
    const arc = (rad: number, from: number, to: number, w: number, ink: string, a: number) => {
      g.globalAlpha = a;
      g.beginPath();
      g.arc(x, y, rad, from, to);
      g.lineWidth = w;
      g.strokeStyle = ink;
      g.stroke();
      g.globalAlpha = 1;
    };
    if (!this.rift.live) plainDial(g, this.rift.look);
    // the stones he's still holding feed his shield
    const box = this.el.getBoundingClientRect();
    for (const f of this.feeds) {
      if (f.full <= 0 || !f.el.isConnected) continue;
      const b = f.el.getBoundingClientRect();
      const a = { x: b.left - box.left + b.width / 2, y: b.top - box.top + 26 };
      const len = Math.hypot(a.x - x, a.y - y) || 1;
      if (len < r * 1.1) continue;
      const end = { x: x + ((a.x - x) / len) * r * 1.09, y: y + ((a.y - y) / len) * r * 1.09 };
      const bend = { x: (a.x + end.x) / 2 + (a.x - x) * 0.22, y: (a.y + end.y) / 2 };
      const at = (t: number) => ({
        x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * bend.x + t * t * end.x,
        y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * bend.y + t * t * end.y,
      });
      g.lineCap = 'round';
      for (const [w, al] of [
        [9, 0.1],
        [2.2, 0.5],
      ] as const) {
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.quadraticCurveTo(bend.x, bend.y, end.x, end.y);
        g.lineWidth = w * (0.55 + 0.45 * f.full);
        g.strokeStyle = f.ink;
        g.globalAlpha = al;
        g.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const p = at((now / 1500 + i / 3) % 1);
        const glow = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 11);
        glow.addColorStop(0, '#fff');
        glow.addColorStop(0.3, f.ink + 'b0');
        glow.addColorStop(1, f.ink + '00');
        g.globalAlpha = 0.9 * f.full + 0.1;
        g.fillStyle = glow;
        g.fillRect(p.x - 11, p.y - 11, 22, 22);
      }
      g.globalAlpha = 1;
    }
    for (const a of this.auras) {
      if (!a.el.isConnected) continue;
      const b = a.el.getBoundingClientRect();
      if (b.width) aura(g, a.hero, b.left - box.left + b.width / 2, b.top - box.top + b.height / 2, a.r ?? b.width / 2, a.level, now);
    }
    // armour: one thick segment for every plate still on
    if (this.plates.max) {
      g.save();
      g.globalCompositeOperation = 'source-over';
      const n = this.plates.max;
      const gap = 0.07;
      const turn = now / 9000;
      for (let i = 0; i < n; i++) {
        const from = turn + (i / n) * TAU + gap;
        const to = turn + ((i + 1) / n) * TAU - gap;
        if (i < this.plates.now) {
          arc(r * 1.235, from, to, r * 0.17, '#0b151d', 1);
          arc(r * 1.235, from, to, r * 0.135, '#6f8794', 1);
          arc(r * 1.205, from, to, r * 0.05, '#c3d6de', 0.85);
          arc(r * 1.31, from, to, 2, '#ff7a5c', 0.9);
        } else arc(r * 1.235, from, to, 1.5, '#ff7a5c', 0.28);
      }
      g.restore();
    }
    if (this.health >= 0) {
      const from = -Math.PI / 2;
      arc(r * 1.2, 0, TAU, 7, '#30131a', 0.8);
      arc(r * 1.2, from, from + TAU * this.health, 7, '#ff5a3c', 0.95);
      arc(r * 1.2, from, from + TAU * this.health, 2.2, '#ffd9c9', 1);
    }
  }
  private closing(g: CanvasRenderingContext2D, now: number) {
    const { x, y, r } = this.rift.look;
    const size = this.size(now);
    const near = Math.max(0, 1 - Math.abs(size - 1) / 0.45);
    const ring = (rad: number, w: number, ink: string, a: number) => {
      g.globalAlpha = a;
      g.beginPath();
      g.arc(x, y, rad, 0, TAU);
      g.lineWidth = w;
      g.strokeStyle = ink;
      g.stroke();
    };
    const rad = Math.max(1, r * 1.035 * size);
    ring(rad, 24, this.ringInk, 0.16 + near * 0.24);
    ring(rad, 9, this.ringInk, 0.8);
    ring(rad, 3, '#ffffff', 1);
    ring(r * 1.035, 5 + near * 7, near > 0.8 ? '#ffffff' : '#ffd47c', 0.55 + near * 0.45);
  }
}
