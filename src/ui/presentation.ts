import { HEROES, HERO_IDS } from '../core/data';
import type { HeroId } from '../core/types';
import { timedOverlay, sfx, type Speed } from './fx';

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
export const art = (id: HeroId) => {
  const index = HERO_IDS.indexOf(id);
  return `--hc:${HEROES[id].color};--px:${(index % 3) * 50}%;--py:${index > 2 ? 100 : 0}%`;
};
export const sparks = () =>
  `<div class="embers" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(13 * i + 3) % 100}%;animation-duration:${6 + (i % 8)}s;animation-delay:-${(i * 1.378) % 12}s"></i>`).join('')}</div>`;
export const musicButton = () =>
  `<button class="music-button" data-music aria-label="Avengers theme">${icon('music')}<span>Avengers theme</span></button>`;
export function installMusic() {
  const dock = document.createElement('aside');
  dock.className = 'theme-dock';
  dock.hidden = true;
  dock.setAttribute('aria-label', 'Soundtrack player');
  document.body.prepend(dock);
  const id = 'XNCQZ0wxphY';
  let local = '';
  function close() {
    dock.hidden = true;
    dock.replaceChildren();
    document.body.classList.remove('music-on', 'local-track');
    if (local) URL.revokeObjectURL(local);
    local = '';
  }
  function open() {
    document.body.classList.add('music-on');
    dock.hidden = false;
    window.scrollTo(0, 0);
    dock.innerHTML = `<div class="sound-head"><b>${icon('music')} The Avengers</b>
      <button aria-label="Stop music and close" data-stop>${icon('exit')}</button></div>
      <div class="source"><iframe title="The Avengers by Alan Silvestri • MarvelMusicVEVO" src="https://www.youtube-nocookie.com/embed/${id}?playsinline=1&amp;loop=1&amp;playlist=${id}&amp;autoplay=1" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>
      <div class="sound-foot"><a href="https://www.youtube.com/watch?v=${id}" rel="noopener" target="_blank">Open on YouTube ↗</a>
      <label>Use local audio<input aria-label="Use local audio" type="file" accept="audio/*"></label></div>`;
    dock.querySelector('[data-stop]')!.addEventListener('click', close);
    const input = dock.querySelector('input')!;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const audio = document.createElement('audio');
      audio.loop = true;
      audio.controls = true;
      if (local) URL.revokeObjectURL(local);
      local = URL.createObjectURL(file);
      audio.src = local;
      dock.querySelector('.source')!.replaceChildren(audio);
      dock.querySelector('b')!.textContent = file.name;
      document.body.classList.add('local-track');
      void audio.play().catch(() => {
        /* native controls remain available */
      });
    };
  }
  document.addEventListener('click', (e) => {
    if ((e.target as Element).closest('[data-music]')) dock.hidden ? open() : close();
  });
}
export async function cinematic(
  host: HTMLElement,
  theme: string,
  title: string,
  sub: string,
  speed: Speed,
  hero?: HeroId,
) {
  const big = ['win', 'loss', 'break', 'ultimate', 'rally'].includes(theme);
  const captions: Record<string, string> = {
    win: 'Victory',
    loss: 'The clock strikes midnight',
    break: 'Incursion detected',
    power: 'Signature move',
    ultimate: 'Ultimate form',
    rally: 'Together as one',
    team: 'Backup incoming',
    destroy: 'Manhattan',
    doom: 'Doom responds',
  };
  if (big) sfx(theme === 'loss' ? 'lose' : theme === 'break' ? 'unbound' : 'win');
  else sfx(theme === 'destroy' ? 'boom' : theme === 'doom' ? 'order' : theme === 'team' ? 'rescue' : 'hit');
  if (speed === 'instant') return;
  const html = `<div class="cut ${theme} ${big ? 'major' : ''}" style="${hero ? art(hero) : ''}">
    ${hero ? '<div class="cut-art power-tile"></div>' : ''}
    ${big ? sparks() : ''}<div class="cut-text"><small>${captions[theme] || ''}</small>
    <div class="cut-title">${safe(title)}</div><div class="cut-sub">${safe(sub)}</div></div>
    ${big ? '<span class="skip-cut">Tap to skip</span>' : ''}</div>`;
  await timedOverlay(
    host,
    html,
    (big ? 2350 : theme === 'power' ? 750 : 1220) * (speed === 'fast' ? 0.57 : 1),
  );
}
