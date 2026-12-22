// The three stones Doom has taken. Same colours and cuts everywhere: on the cards, the board, the
// beams that feed his shield, and the moment you take one.
import type { EngineKind } from '../core/world';

export const stoneInk: Record<EngineKind, string> = { clock: '#3dff7c', siphon: '#bb5cff', armory: '#ff3b52' };
export const stoneKinds: EngineKind[] = ['clock', 'siphon', 'armory'];

// Each cut has its own outline, so they can be told apart without the colours.
const cuts: Record<EngineKind, { edge: string; light: string; dark: string; lines: string }> = {
  clock: {
    edge: 'M0-44 27-24 27 22 0 44-27 22-27-24Z',
    light: 'M0-44 27-24 13-14 0-22-13-14-27-24Z',
    dark: 'M0 44 27 22 13 13 0 21-13 13-27 22Z',
    lines: 'M-13-14V13M13-14V13M-27-24-13-14 0-22 13-14 27-24M-27 22-13 13 0 21 13 13 27 22M0-44V-22M0 44V21',
  },
  siphon: {
    edge: 'M-17-38H17L38-15V15L17 38H-17L-38 15V-15Z',
    light: 'M-17-38H17L38-15 18-8 8-18H-8L-18-8-38-15Z',
    dark: 'M-17 38H17L38 15 18 8 8 18H-8L-18 8-38 15Z',
    lines: 'M-8-18H8L18-8V8L8 18H-8L-18 8V-8ZM-17-38-8-18M17-38 8-18M38-15 18-8M38 15 18 8M17 38 8 18M-17 38-8 18M-38 15-18 8M-38-15-18-8',
  },
  armory: {
    edge: 'M0-45 34-10 22 30 0 45-22 30-34-10Z',
    light: 'M0-45 34-10 0-3-34-10Z',
    dark: 'M0 45 22 30 0-3-22 30Z',
    lines: 'M-34-10 0-3 34-10M0-45V-3L22 30M0-3-22 30M0-3V45',
  },
};
/** The stone by itself, centred on 0,0 and about 90 units tall. */
export const cutStone = (kind: EngineKind, ink = stoneInk[kind]) => {
  const c = cuts[kind];
  return `<path d="${c.edge}" fill="${ink}" fill-opacity=".72" stroke="#fff" stroke-opacity=".85" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="${c.light}" fill="#fff" fill-opacity=".55"/><path d="${c.dark}" fill="#02060a" fill-opacity=".34"/>
    <path d="${c.lines}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.7" stroke-linejoin="round"/>`;
};
/** Doom's grip on it. It loosens as you hit, and it's gone when the stone is yours. */
export const claws =
  '<g class="claws" fill="#1b2832" stroke="#9fb6c2" stroke-width="2.4" stroke-linejoin="round"><path d="M-52-34Q-50-52-30-54L-24-45Q-38-43-41-27Z"/><path d="M52-34Q50-52 30-54L24-45Q38-43 41-27Z"/><path d="M-52 34Q-50 52-30 54L-24 45Q-38 43-41 27Z"/><path d="M52 34Q50 52 30 54L24 45Q38 43 41 27Z"/></g>';
export const stone = (kind: EngineKind | '', held = false) =>
  `<svg class="stone" style="--ink:${kind ? stoneInk[kind] : '#8fa6b2'}" aria-hidden="true" viewBox="-56 -56 112 112">${cutStone(kind || 'clock', kind ? undefined : '#5d7280')}${held ? claws : ''}</svg>`;
/** All three, for telling people what's at stake. */
export const allStones = () => `<div class="stones">${stoneKinds.map((k) => stone(k)).join('')}</div>`;
