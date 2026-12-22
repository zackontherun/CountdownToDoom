// The one person who uses this device: their name and their best one-minute score.
import { tidy } from '../core/call';
import { HERO_IDS } from '../core/data';
import type { HeroId } from '../core/types';

const KEY = 'ctd-me-v1';
export type Me = { name: string; best: number; hero: HeroId | ''; plays: number };
export function me(): Me {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) || 'null') as Me | null;
    if (m && typeof m.name === 'string' && Number.isFinite(m.best))
      return {
        name: tidy(m.name),
        best: Math.max(0, m.best),
        hero: HERO_IDS.includes(m.hero as HeroId) ? m.hero : '',
        plays: Number(m.plays) || 0,
      };
  } catch {
    /* start again */
  }
  return { name: '', best: 0, hero: '', plays: 0 };
}
export function remember(change: Partial<Me>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...me(), ...change }));
  } catch {
    /* scores still work without storage */
  }
}
export const rename = (name: string) => name.trim() && remember({ name: tidy(name) });
