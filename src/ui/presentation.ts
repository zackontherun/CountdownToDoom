import { HEROES, HERO_IDS } from '../core/data';
import type { HeroId } from '../core/types';
import { timedOverlay, sfx, type Speed } from './fx';
import { glowOf } from './glow';

// The supplied artwork loads as separate files, so the game appears before the pictures do.
for (const [name, file] of Object.entries({
  storm: 'rupture',
  city: 'city',
  powers: 'powers',
  emblems: 'emblems',
}))
  document.documentElement.style.setProperty(`--${name}`, `url('./art/${file}.webp?v=1')`);

export function safe(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
const paths = {
  crew: 'M16 21v-2c0-3-2-5-6-5s-6 2-6 5v2M10 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7ZM16 4q6 3 0 7M18 14q4 1 4 6',
  classic: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M8 4.5l9 5',
  right: 'M3 12h17m-7-7 7 7-7 7',
  back: 'M21 12H4m7 7-7-7 7-7',
  music:
    'M8 18V6l12-3v12M8 18a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0m12-3a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M8 10l12-3',
  settings: 'M3 6h7m4 0h7M3 12h12m4 0h2M3 18h2m4 0h12M10 4v4h4V4zM15 10v4h4v-4zM5 16v4h4v-4z',
  help: 'M12 22a10 10 0 1 1 0-20 10 10 0 1 1 0 20Zm-3-13c0-4 6-4 6 0 0 3-3 2-3 5m0 3v.2',
  play: 'm6 3 14 9-14 9z',
  up: 'm5 12 7-7 7 7M5 20l7-7 7 7',
  yes: 'M4 12l5 5L20 6',
  plus: 'M4 12h16M12 4v16',
  exit: 'm5 5 14 14M19 5 5 19',
  bolt: 'm14 2-10 12h7l-1 8L21 9h-8z',
  shield: 'm12 2 8 3v7q-1 6-8 10-7-4-8-10V5zM8 11l3 3 5-5',
  time: 'M5 2h14M5 22h14M7 2v5l10 10v5M17 2v5L7 17v5',
  dice: 'M6 2h12q4 0 4 4v12q0 4-4 4H6q-4 0-4-4V6q0-4 4-4M7 7h.4M16 7h.4M7 17h.4m9 0h.4M12 12h.4',
  log: 'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  menu: 'M3 6h18M3 12h18M3 18h18',
};
export const icon = (id: keyof typeof paths) =>
  `<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`;
/** Where the face is in each supplied portrait, as fractions of the picture: eyes down, face across,
    how far to zoom for a round face, and how low the eyes sit in a wide strip. */
export const FACES: Record<HeroId, { down: number; across: number; zoom: number; strip: number }> = {
  cap: { down: 0.163, across: 0.555, zoom: 1.75, strip: 0.45 },
  iron: { down: 0.26, across: 0.465, zoom: 1.45, strip: 0.42 },
  thor: { down: 0.261, across: 0.525, zoom: 3.3, strip: 0.8 },
  hulk: { down: 0.381, across: 0.51, zoom: 1.12, strip: 0.4 },
  widow: { down: 0.229, across: 0.537, zoom: 2.1, strip: 0.42 },
  witch: { down: 0.317, across: 0.506, zoom: 1.5, strip: 0.48 },
};
export const PORTRAIT = 2.166; // every portrait is this many times taller than it is wide
export const art = (id: HeroId, level = 1) => {
  const index = HERO_IDS.indexOf(id);
  // Badge centres in the supplied 2481 × 1754 sprite sheet. Size the
  // background to the circular window, independent of the screen density.
  const [x, y, size] = {
    cap: [223, 1516, 332],
    iron: [1449, 237, 321],
    thor: [1063, 644, 330],
    hulk: [1056, 1090, 330],
    widow: [228, 242, 321],
    witch: [1067, 235, 323],
  }[id];
  const badge = `--sheet:${248100 / size}% auto;--badge:${((x - size / 2) * 100) / (2481 - size)}% ${((y - size / 2) * 100) / (1754 - size)}%`;
  const [crop, portrait, focal] = {
    cap: [110, 0, 2],
    iron: [100, 2, 9],
    thor: [191, 19, 21],
    hulk: [100, 40, 34],
    widow: [142, 13, 17],
    witch: [100, 12, 22],
  }[id];
  // Align the eyes at 34px on a 127px-high mobile card, regardless of its width.
  const eyes = { cap: 16.3, iron: 26, hulk: 38.1, witch: 31.7, widow: 22.9, thor: 26.1 }[id];
  const across = { cap: 57, iron: 47, thor: 62, hulk: 50, widow: 56, witch: 50 }[id];
  const f = FACES[id];
  const glow = glowOf(id, level);
  const photo = `--e:${f.down};--x:${f.across};--z:${f.zoom};--st:${f.strip};--fx:${across}%;--eyes:calc(${eyes}% + ${(34 - 1.27 * eyes).toFixed(1)}px);--photo:url('./portraits/${id}.webp?v=2');--crop:${crop}%;--face-y:${portrait}%;--focal:${focal}%`;
  return `${badge};${photo};--hc:${glow.ink};--tone:${glow.tone};--px:${(index % 3) * 50}%;--py:${index > 2 ? 100 : 0}%`;
};
export const sparks = () =>
  `<div class="embers" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(13 * i + 3) % 100}%;animation-duration:${6 + (i % 8)}s;animation-delay:-${(i * 1.378) % 12}s"></i>`).join('')}</div>`;
// This single audio element outlives all title, Party and Classic screen changes.
let musicLabel = 'Choose music';
export const musicButton = () =>
  `<button class="music-button" data-music aria-label="${musicLabel}">${icon('music')}<span>${musicLabel}</span></button>`;

let hushed = false;
let applyHush = () => {};
/** In a room full of phones, only the host's plays the soundtrack. Tapping the button still turns it on. */
export function hushMusic(on: boolean) {
  if (hushed === on) return;
  hushed = on;
  applyHush();
}
export function installMusic() {
  const boot = window as Window & { ctdScore?: HTMLAudioElement };
  const audio = boot.ctdScore!;
  delete boot.ctdScore;
  document.body.prepend(audio);
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.hidden = true;
  picker.accept = 'audio/*';
  picker.id = 'music-file';
  picker.setAttribute('aria-label', 'Choose a soundtrack on this device');
  document.body.append(picker);
  const key = 'ctd-music-muted-v1';
  let muted = false;
  try {
    muted = localStorage.getItem(key) === 'yes';
  } catch {
    /* storage is optional */
  }
  let local = '';
  let failed = !!audio.error;
  let session = 0;
  if (muted) audio.pause();

  function refresh() {
    const playing = !!audio.src && !audio.paused && !failed;
    musicLabel = failed
      ? 'Choose another track'
      : !audio.src
        ? 'Choose music'
        : muted || hushed
          ? 'Music off'
          : playing
            ? 'Music on'
            : 'Tap for music';
    document.body.classList.toggle('music-on', playing);
    document.querySelectorAll<HTMLElement>('[data-music]').forEach((b) => {
      b.setAttribute('aria-label', musicLabel);
      b.querySelector('span')!.textContent = musicLabel;
    });
  }
  function setMute(value: boolean) {
    muted = value;
    audio.autoplay = !muted;
    try {
      localStorage.setItem(key, muted ? 'yes' : 'no');
    } catch {
      /* keep the in-memory setting */
    }
  }
  function start() {
    if (!audio.src || muted || hushed || failed || !audio.paused) return;
    const attempt = ++session;
    // Call play synchronously inside a gesture on browsers that restrict audible autoplay.
    const result = audio.play();
    result?.catch((error) => {
      if (attempt !== session) return;
      if (error.name === 'NotSupportedError') failed = true;
      refresh();
    });
  }
  audio.addEventListener('playing', refresh);
  audio.addEventListener('pause', refresh);
  audio.addEventListener('error', () => {
    failed = true;
    refresh();
  });
  picker.onchange = () => {
    const file = picker.files?.[0];
    if (!file) return;
    picker.value = '';
    if (local) URL.revokeObjectURL(local);
    local = URL.createObjectURL(file);
    session++;
    failed = false;
    audio.src = local;
    setMute(false);
    start();
    refresh();
  };
  function gesture(e: Event) {
    if ((e.target as Element)?.closest?.('[data-music], [data-track], #music-file')) return;
    start();
  }
  for (const event of ['pointerdown', 'touchend', 'click', 'keydown']) {
    document.addEventListener(event, gesture, { capture: true, passive: true });
  }
  document.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-track]')) return picker.click();
    if (!t.closest('[data-music]')) return;
    if (!audio.src || failed) return picker.click();
    hushed = false;
    if (audio.paused) {
      setMute(false);
      start();
    } else {
      session++;
      setMute(true);
      audio.pause();
    }
    refresh();
  });
  applyHush = () => {
    if (hushed) {
      session++;
      audio.pause();
    } else start();
    refresh();
  };
  refresh();
  start();
}

export async function cinematic(
  host: HTMLElement,
  theme: 'win' | 'loss' | 'break' | 'power' | 'ultimate',
  title: string,
  sub: string,
  speed: Speed,
  hero?: HeroId,
) {
  const big = theme !== 'power';
  const captions = {
    win: 'Victory',
    loss: 'The clock strikes midnight',
    break: 'Incursion detected',
    power: 'Signature move',
    ultimate: 'Ultimate form',
  };
  if (big) sfx(theme === 'loss' ? 'lose' : theme === 'break' ? 'unbound' : 'win');
  else sfx('hit');
  if (speed === 'instant') return;
  const towers = ['break', 'win', 'loss'].includes(theme)
    ? `<div aria-hidden="true" class="skyline">${Array.from(
        { length: 24 },
        (_, i) =>
          `<i style="height:${20 + ((i * 37) % 81)}%;--fall:${(i % 2 ? -1 : 1) * (9 + (i % 9))}deg;--delay:${((i * 17) % 10) * 0.08}s"></i>`,
      ).join('')}</div>`
    : '';
  const html = `<div class="cut ${theme} ${big ? 'major' : ''}" style="${hero ? art(hero) : ''}">
    ${hero ? '<div class="cut-art power-tile"></div>' : ''}
    ${towers}${big ? sparks() : ''}<div class="cut-text"><small>${captions[theme]}</small>
    <div class="cut-title">${safe(title)}</div><div class="cut-sub">${safe(sub)}</div></div>
    ${big ? '<span class="skip-cut">Tap to skip</span>' : ''}</div>`;
  await timedOverlay(
    host,
    html,
    (big ? 2350 : 1150) * (speed === 'fast' ? 0.57 : 1),
  );
}
