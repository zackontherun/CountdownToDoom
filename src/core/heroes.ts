// What each hero can do in Party. The cards and the rules read the same numbers,
// so a button can never promise something the dice don't deliver.
import { HEROES } from './data';
import type { HeroId } from './types';

// A combo costs you both 1 energy. It hits as hard as a power, but each pair gets it twice a game.
export const COST = { power: 2, combo: 1, partner: 1, jump: 1, free: 1 } as const;

export type Hit = {
  dice: number;
  flat?: number; // certain hits
  big?: number; // what a double is worth
  reroll?: boolean; // roll misses again
  twin?: boolean; // every hit counts twice
  pierce?: boolean; // ignores armour
  block?: boolean; // stops Doom's plan
  foil?: number; // Doom's next plans fail
  time?: number; // minutes won back
  splash?: number; // damage to every other target
  fuse?: number; // damage when the turn ends
  boost?: number; // dice for the next player
  crew?: number; // extra dice for each teammate
};

export type Kit = {
  style: string;
  energy: number; // the most energy this hero can hold
  attack: number;
  passive: { name: string; text: string; short: string };
  power: Hit;
  jump: { name: string; text: string; short: string };
  ultimate: Hit & { name: string };
  /** A line for each transformation. Their names are in data.ts, shared with the other modes. */
  forms: [string, string];
};

/** What each transformation adds, on top of the last. The second also unlocks the Ultimate. */
export const GROW = { attack: 1, jump: 1, power: 2 } as const;

export const kits: Record<HeroId, Kit> = {
  cap: {
    style: 'Protects the team',
    energy: 3,
    attack: 4,
    passive: { name: 'Rally', text: 'The player after you rolls 2 extra dice.', short: 'The next player rolls 2 more dice' },
    power: { dice: 11, block: true },
    jump: {
      name: 'Shield Wall',
      text: 'Block Doom’s plan. If it’s already stopped, add 2 dice.',
      short: 'Block his plan' },
    ultimate: { name: 'Shield and Hammer', dice: 12, crew: 1, block: true },
    forms: ['Nobody behind him gets hurt.', 'The hammer moved.'],
  },
  iron: {
    style: 'The most dice',
    energy: 4,
    attack: 5,
    passive: {
      name: 'Arc Reactor',
      text: 'Attacks roll 1 extra die. Holds 4 energy instead of 3.',
      short: 'Attacks roll 1 more die' },
    power: { dice: 18 },
    jump: { name: 'Fire Support', text: 'Add 4 dice.', short: '+4 dice' },
    ultimate: { name: 'Proton Cannon', dice: 23 },
    forms: ['The armour isn’t on him. It’s in him.', 'Every suit he ever built, at once.'],
  },
  thor: {
    style: 'Big doubles',
    energy: 3,
    attack: 4,
    passive: { name: 'Stormcaller', text: 'Doubles hit for 3 when you attack.', short: 'Doubles hit for 3 on attacks' },
    power: { dice: 11, flat: 3, big: 3 },
    jump: { name: 'Lightning Rod', text: 'Add 2 certain hits.', short: '+2 hits' },
    ultimate: { name: 'Godblast', dice: 12, flat: 4, big: 3, splash: 5 },
    forms: ['All of Asgard, in one hammer.', 'The storm answers to him now.'],
  },
  hulk: {
    style: 'Angrier near midnight',
    energy: 3,
    attack: 4,
    passive: {
      name: 'Rage',
      text: 'Roll 1 more die for every quarter of the time that’s gone.',
      short: 'More dice as midnight gets closer' },
    power: { dice: 15, pierce: true },
    jump: {
      name: 'Extra Smash',
      text: 'The best die hits twice and armour is ignored.',
      short: 'Best die twice' },
    ultimate: { name: 'Gamma Quake', dice: 15, big: 3, pierce: true },
    forms: ['Somebody shouldn’t have said that.', 'The ground gives up first.'],
  },
  widow: {
    style: 'Never wastes a shot',
    energy: 3,
    attack: 4,
    passive: {
      name: 'Spycraft',
      text: 'Attacks reroll one miss. Can’t be trapped. Sees what Doom hides.',
      short: 'Attacks reroll one miss' },
    power: { dice: 12, reroll: true, fuse: 2 },
    jump: { name: 'Second Angle', text: 'Roll every miss again.', short: 'Reroll misses' },
    ultimate: { name: 'Widow’s Bite', dice: 12, reroll: true, foil: 1 },
    forms: ['They made her for this. Bad idea.', 'Every debt, paid at once.'],
  },
  witch: {
    style: 'Bends time and luck',
    energy: 3,
    attack: 4,
    passive: {
      name: 'Chaos',
      text: 'Three or more misses in a roll give you 1 energy, once a turn.',
      short: '3 misses give you 1 energy' },
    power: { dice: 11, time: 1 },
    jump: {
      name: 'Rewrite',
      text: 'Roll it all again and keep the better result.',
      short: 'Reroll, keep best' },
    ultimate: { name: 'No More Doom', dice: 10, time: 2 },
    forms: ['She read the book. It read her back.', 'Every reality has one. This one’s angry.'],
  },
};

// Every pair has its own move. Each works once before the shield breaks and once after.
export type Combo = Hit & { name: string };
const pairs: Record<string, Combo> = {
  'cap+iron': { name: 'Mirror Beam', dice: 13, splash: 4 },
  'cap+thor': { name: 'Thunderclap', dice: 11, big: 3, block: true },
  'cap+hulk': { name: 'Launch Pad', dice: 17, pierce: true },
  'cap+widow': { name: 'Pincer Move', dice: 11, reroll: true, boost: 2 },
  'cap+witch': { name: 'Time Shield', dice: 7, block: true, time: 1 },
  'iron+thor': { name: 'Supercharge', dice: 17 },
  'iron+hulk': { name: 'Meteor Drop', dice: 12, big: 4 },
  'iron+widow': { name: 'Back Door', dice: 12, reroll: true, pierce: true },
  'iron+witch': { name: 'Phantom Squad', dice: 8, twin: true },
  'thor+hulk': { name: 'World Shaker', dice: 11, flat: 3, splash: 3 },
  'thor+widow': { name: 'Silent Thunder', dice: 10, flat: 2, foil: 1 },
  'thor+witch': { name: 'Red Lightning', dice: 10, big: 3, splash: 5 },
  'hulk+widow': { name: 'Bait and Smash', dice: 10, big: 3, reroll: true },
  'hulk+witch': { name: 'Gravity Well', dice: 10, pierce: true, time: 1 },
  'widow+witch': { name: 'Smoke and Mirrors', dice: 9, reroll: true, foil: 1 },
};
export const pairKey = (a: HeroId, b: HeroId) => (pairs[`${a}+${b}`] ? `${a}+${b}` : `${b}+${a}`);
export const combo = (a: HeroId, b: HeroId) => pairs[pairKey(a, b)];
export const allCombos = pairs;

/** What changes at level 2 or 3, in one line. */
export const formText = (id: HeroId, level: 2 | 3) =>
  level === 2
    ? `Attacks and jump-ins roll 1 more die. ${HEROES[id].power.name} rolls ${GROW.power} more.`
    : `More dice again. The Ultimate is ready: ${kits[id].ultimate.name}.`;
/** A jump-in on a small button. It says what will happen now, at this level. */
export function jumpShort(id: HeroId, level: number, blocked: boolean) {
  const more = (level - 1) * GROW.jump;
  const plus = more ? `, +${more} ${more === 1 ? 'die' : 'dice'}` : '';
  return {
    cap: blocked ? `+${2 + more} dice` : more ? `Block${plus}` : 'Block his plan',
    iron: `+${4 + more} dice`,
    thor: `+${2 + more} hits`,
    hulk: more ? `Best ×2${plus}` : 'Best die twice',
    widow: more ? `Reroll${plus}` : 'Reroll misses',
    witch: more ? `Reroll${plus}` : 'Reroll, keep best',
  }[id];
}

const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Everything a hit does besides rolling dice, in plain words. */
export function extras(hit: Hit): string[] {
  const out: string[] = [];
  if (hit.flat) out.push(`+${s(hit.flat, 'hit')}`);
  if (hit.twin) out.push('every hit counts twice');
  if (hit.big) out.push(`doubles hit for ${hit.big}`);
  if (hit.reroll) out.push('rerolls misses');
  if (hit.pierce) out.push('ignores armour');
  if (hit.splash) out.push(`${hit.splash} damage to other targets`);
  if (hit.fuse) out.push(`+${hit.fuse} damage as the turn ends`);
  if (hit.block) out.push('blocks Doom’s plan');
  if (hit.foil) out.push(hit.foil === 1 ? 'Doom’s next plan fails' : `Doom’s next ${hit.foil} plans fail`);
  if (hit.time) out.push(`+${hit.time} min`);
  if (hit.boost) out.push(`next player +${hit.boost} dice`);
  return out;
}
/** The same, short enough for a button. */
export function brief(hit: Hit): string[] {
  const out: string[] = [];
  if (hit.flat) out.push(`+${s(hit.flat, 'hit')}`);
  if (hit.twin) out.push('all ×2');
  if (hit.big) out.push(`doubles hit for ${hit.big}`);
  if (hit.reroll) out.push('rerolls misses');
  if (hit.pierce) out.push('ignores armour');
  if (hit.splash) out.push(`${hit.splash} to the rest`);
  if (hit.fuse) out.push(`+${hit.fuse} later`);
  if (hit.block) out.push('blocks his plan');
  if (hit.foil) out.push('his next plan fails');
  if (hit.time) out.push(`+${hit.time} min`);
  if (hit.boost) out.push(`next player +${hit.boost} dice`);
  return out;
}
/** Average hits before armour. Shown as "about 6" on buttons. */
export function average(hit: Hit): number {
  const big = hit.big ?? 2;
  const once = (3 + big) / 6;
  const die = hit.reroll ? once + once / 3 : once;
  return (hit.dice * die + (hit.flat ?? 0)) * (hit.twin ? 2 : 1);
}

const chances = new Map<string, number[]>();
/** The chance of every possible total, before armour. chance[7] is the chance of exactly 7. */
export function spread(hit: Pick<Hit, 'dice' | 'flat' | 'big' | 'reroll' | 'twin'>): number[] {
  const big = hit.big ?? 2;
  const key = [hit.dice, hit.flat, big, +!!hit.reroll, +!!hit.twin].join();
  const known = chances.get(key);
  if (known) return known;
  const [none, one, two] = hit.reroll ? [1 / 9, 2 / 3, 2 / 9] : [1 / 3, 1 / 2, 1 / 6];
  let out = [1];
  for (let d = 0; d < hit.dice; d++) {
    const next = Array<number>(out.length + big).fill(0);
    out.forEach((p, i) => {
      next[i] += p * none;
      next[i + 1] += p * one;
      next[i + big] += p * two;
    });
    out = next;
  }
  const flat = Array<number>(hit.flat ?? 0).fill(0);
  out = [...flat, ...out];
  if (hit.twin) out = out.flatMap((p) => [p, 0]);
  chances.set(key, out);
  return out;
}
/** The chance of rolling at least this much. */
export const atLeast = (chance: number[], total: number) =>
  chance.reduce((sum, p, i) => sum + (i >= total ? p : 0), 0);
