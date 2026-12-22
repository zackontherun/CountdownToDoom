// A call-up is a link. Names and scores travel in the part after the #, which browsers never
// send to a server. There is no account and no database.
import { HERO_IDS } from './data';
import type { HeroId } from './types';

export type Mark = { name: string; score: number; hero: HeroId };
export type Call = {
  to: string; // who it's for. Empty for a group
  marks: Mark[]; // newest first. The first one sent the link. A score of 0 means they haven't played
  when: string; // when the team is playing, if they said
  hero?: HeroId;
};
export const MAX_MARKS = 6;
export const MAX_SCORE = 99999;

const LONG = { name: 16, when: 32 };
export function tidy(text: string, most = LONG.name): string {
  const plain = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(plain).slice(0, most).join('').trim();
}
const pack = (text: string) =>
  encodeURIComponent(text).replace(/[.!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** Everything after the page address, for example  thor/#Marcus/Zach.9120.iron  */
export function writeCall(call: Call): string {
  const marks = call.marks
    .slice(0, MAX_MARKS)
    .map((m) => `${pack(tidy(m.name))}.${Math.max(0, Math.min(MAX_SCORE, Math.round(m.score)))}.${m.hero}`);
  const when = tidy(call.when, LONG.when);
  return `${call.hero ?? 'fight'}/#${[pack(tidy(call.to)), ...marks, ...(when ? ['@' + pack(when)] : [])].join('/')}`;
}

export function readCall(hash: string, as?: string | null): Call | null {
  if (hash.length > 1200 || !hash.startsWith('#') || /^#join=/i.test(hash)) return null;
  try {
    const [to, ...rest] = hash.slice(1).split('/');
    const marks: Mark[] = [];
    let when = '';
    for (const part of rest) {
      if (part.startsWith('@')) {
        when = tidy(decodeURIComponent(part.slice(1)), LONG.when);
        continue;
      }
      const [name, score, hero] = part.split('.');
      if (!/^\d{1,5}$/.test(score || '') || !HERO_IDS.includes(hero as HeroId)) return null;
      const who = tidy(decodeURIComponent(name));
      if (who && marks.length < MAX_MARKS) marks.push({ name: who, score: Number(score), hero: hero as HeroId });
    }
    if (!marks.length) return null;
    const hero = HERO_IDS.includes(as as HeroId) ? (as as HeroId) : undefined;
    return { to: tidy(decodeURIComponent(to)), marks, when, ...(hero ? { hero } : {}) };
  } catch {
    return null;
  }
}

/** Sign the board. You go first, because you're sending it. Everyone keeps their best. */
export function sign(marks: Mark[], mine: Mark): Mark[] {
  const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
  const old = marks.find((m) => same(m.name, mine.name));
  const best = old && old.score > mine.score ? { ...old, name: mine.name } : mine;
  return [best, ...marks.filter((m) => !same(m.name, mine.name))].slice(0, MAX_MARKS);
}
export const board = (marks: Mark[]) => marks.filter((m) => m.score).sort((a, b) => b.score - a.score);
