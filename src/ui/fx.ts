// Dice tray, banners, toasts and synthesised sound. No assets, no network.

export type Speed = 'normal' | 'fast' | 'instant';

let skipFlag = false;
export function skipAnimations() {
  skipFlag = true;
}

function wait(ms: number): Promise<void> {
  return new Promise((res) => {
    if (ms <= 0) return res();
    const start = performance.now();
    const tick = () => {
      if (skipFlag || performance.now() - start >= ms) return res();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export async function timedOverlay(host:HTMLElement, html:string, time:number) {
  skipFlag=false;
  host.innerHTML=html;
  host.classList.add('show');
  await wait(time);
  host.classList.remove('show');
  await wait(90);
}

const FACE_HTML = ['<span class="pip blank"></span>', '<span class="pip hit">✸</span>', '<span class="pip pow">✸✸</span>','<span class="pip hit">3</span>'];

export async function showRoll(
  host: HTMLElement,
  opts: { side: 'hero' | 'doom'; who: string; label: string; dice: number[]; rerolled?: number[]; hits: number; color?: string },
  speed: Speed,
  reduceMotion: boolean,
): Promise<void> {
  skipFlag = false;
  const mult = speed === 'normal' ? 1 : speed === 'fast' ? 0.45 : 0;
  if (mult === 0) return;
  host.innerHTML = `<div class="tray ${opts.side}" style="${opts.color ? `--who:${opts.color}` : ''}">
    <div class="tray-who">${opts.who}</div><div class="tray-label">${opts.label}</div>
    <div class="tray-dice">${opts.dice.map(() => `<div class="die rolling">${FACE_HTML[1]}</div>`).join('')}</div>
    <div class="tray-result"></div></div>`;
  host.classList.add('show');
  const dieEls = Array.from(host.querySelectorAll<HTMLElement>('.die'));
  const rollFor = reduceMotion ? 0 : 520 * mult;
  const t0 = performance.now();
  while (!skipFlag && performance.now() - t0 < rollFor) {
    for (const d of dieEls) d.innerHTML = FACE_HTML[Math.floor(Math.random() * 3)];
    await wait(70);
  }
  dieEls.forEach((d, i) => {
    d.classList.remove('rolling');
    d.classList.add('landed');
    d.innerHTML = FACE_HTML[opts.dice[i]];
    d.classList.toggle('is-blank', opts.dice[i] === 0);
  });
  sfx('land');
  if (opts.rerolled) {
    await wait(380 * mult);
    host.querySelector('.tray-label')!.textContent = `${opts.label} · Hex rerolls blanks`;
    dieEls.forEach((d, i) => {
      if (opts.dice[i] === 0) {
        d.classList.add('hexed');
        d.innerHTML = FACE_HTML[opts.rerolled![i]];
        d.classList.toggle('is-blank', opts.rerolled![i] === 0);
      }
    });
    sfx('hex');
  }
  const res = host.querySelector('.tray-result')!;
  res.textContent = opts.hits === 0 ? 'NO HITS' : `${opts.hits} HIT${opts.hits === 1 ? '' : 'S'}`;
  res.classList.toggle('zero', opts.hits === 0);
  await wait(650 * mult);
  host.classList.remove('show');
}

export async function banner(host: HTMLElement, title: string, sub: string, tone: string, speed: Speed, ms = 1150): Promise<void> {
  skipFlag = false;
  const mult = speed === 'normal' ? 1 : speed === 'fast' ? 0.5 : 0;
  if (mult === 0) return;
  host.innerHTML = `<div class="banner-inner ${tone}"><div class="banner-title">${title}</div>${sub ? `<div class="banner-sub">${sub}</div>` : ''}</div>`;
  host.classList.add('show');
  await wait(ms * mult);
  host.classList.remove('show');
  await wait(120 * mult);
}

let toastTimer = 0;
export function toast(host: HTMLElement, msg: string) {
  host.textContent = msg;
  host.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => host.classList.remove('show'), 2600);
}

// ---------------- sound ----------------
let ctx: AudioContext | null = null;
let soundOn = true;
export function setSound(on: boolean) {
  soundOn = on;
}
/** The shared audio context, or nothing while sound effects are off or still locked. */
export const audio = () => (soundOn && ctx?.state === 'running' ? ctx : null);
export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    // 'suspended' before the first tap, 'interrupted' on an iPhone after a call or another app
    if (ctx.state !== 'running') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}

export function sfx(name: string) {
  if (!soundOn || !ctx) return;
  try {
    switch (name) {
      case 'click':
        tone(660, 0.05, 'square', 0.03);
        break;
      case 'land':
        for (let i = 0; i < 3; i++) noise(0.05, 0.25, 2200 + i * 300, i * 0.035);
        break;
      case 'hex':
        tone(520, 0.25, 'sine', 0.06, 1040);
        break;
      case 'hit':
        tone(140, 0.18, 'square', 0.08, 60);
        noise(0.1, 0.25, 900);
        break;
      case 'heal':
        tone(440, 0.12, 'sine', 0.06, 660);
        tone(660, 0.16, 'sine', 0.05, 880, 0.08);
        break;
      case 'tick':
        tone(1200, 0.03, 'square', 0.04);
        tone(800, 0.05, 'square', 0.04, undefined, 0.09);
        break;
      case 'boom':
        noise(0.6, 0.5, 200);
        tone(90, 0.6, 'sawtooth', 0.1, 30);
        break;
      case 'unbound':
        tone(55, 1.2, 'sawtooth', 0.12, 110);
        tone(82, 1.2, 'sawtooth', 0.08, 41);
        break;
      case 'ko':
        tone(400, 0.5, 'triangle', 0.1, 80);
        break;
      case 'gambit':
        tone(300, 0.15, 'square', 0.06, 600);
        tone(600, 0.25, 'square', 0.05, 200, 0.12);
        break;
      case 'rescue':
        tone(523, 0.1, 'sine', 0.06);
        tone(659, 0.1, 'sine', 0.06, undefined, 0.09);
        tone(784, 0.16, 'sine', 0.06, undefined, 0.18);
        break;
      case 'order':
        tone(110, 0.25, 'sawtooth', 0.06, 70);
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.08, undefined, i * 0.14));
        break;
      case 'lose':
        [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'sawtooth', 0.06, undefined, i * 0.2));
        break;
      case 'round':
        tone(220, 0.2, 'triangle', 0.07);
        tone(330, 0.3, 'triangle', 0.07, undefined, 0.15);
        break;
    }
  } catch {
    /* sound is optional */
  }
}
