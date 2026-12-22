// What this device remembers between games: how many, what you've earned, which worlds are open.
import { earned } from '../core/story';
import type { Party } from '../core/party';
import { timelineIds, type TimelineId } from '../core/world';

const KEY = 'ctd-record-v1';
export type Record_ = { games: number; wins: number; feats: string[]; worlds: string[]; last: string };
export function record(): Record_ {
  const blank: Record_ = { games: 0, wins: 0, feats: [], worlds: [], last: '' };
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null') as Record_ | null;
    if (!r || !Array.isArray(r.feats) || !Array.isArray(r.worlds)) return blank;
    return { ...blank, ...r, games: Number(r.games) || 0, wins: Number(r.wins) || 0 };
  } catch {
    return blank;
  }
}
/** Note a finished game once. Returns the feats that are new. */
export function finished(s: Party): string[] {
  const r = record();
  const fresh = earned(s).filter((id) => !r.feats.includes(id));
  r.games++;
  if (s.winner === 'heroes') r.wins++;
  r.feats.push(...fresh);
  r.last = s.setup.timeline;
  if (!r.worlds.includes(s.setup.timeline)) r.worlds.push(s.setup.timeline);
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* the game doesn't depend on it */
  }
  return fresh;
}
export function unlocked(id: string): boolean {
  const r = record();
  if (id === 'giant') return r.wins > 0;
  if (id === 'silent') return r.games >= 3;
  return true;
}
/** A different Manhattan from last time. The first game is always the plain one. */
export function surprise(): TimelineId {
  const r = record();
  if (!r.games) return 'home';
  const open = timelineIds.filter((id) => unlocked(id) && id !== r.last);
  const fresh = open.filter((id) => !r.worlds.includes(id));
  const list = fresh.length ? fresh : open;
  return list[Math.floor(Math.random() * list.length)];
}
