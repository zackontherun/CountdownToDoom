// Every name and line of text in the game lives in this file, so the whole
// game can be reskinned (e.g. to original heroes and an original tyrant) by
// editing only this file. Marvel names are used for private home play only.

import type { GambitId, HeroId, LocId, OrderId } from './types';

export const NAMES = {
  game: 'Countdown to Doom',
  tagline: '4–5 heroes vs. 1 Doom',
  villain: 'Doctor Doom',
  villainShort: 'Doom',
  minion: 'Doombot',
  minions: 'Doombots',
  team: 'Avengers',
  hq: 'Avengers Tower',
  base: 'Latverian Embassy',
  clock: 'Doom Clock',
  resolve: 'Resolve',
  assemble: 'Avengers Assemble!',
  fanNote: 'Unofficial fan-made game for private play. Not affiliated with or endorsed by Marvel.',
};

/** What Doom has stolen, in the order he puts them down. They hold up his shield. */
export const STONES = ['Time Stone', 'Power Stone', 'Reality Stone'];

export interface LocationDef {
  id: LocId;
  name: string;
  x: number; // board coordinates, viewBox 700 x 1000 (north up)
  y: number;
  adj: LocId[];
  base?: 'heroes' | 'doom';
  engineSite?: boolean;
  note: string;
}

export const LOCATIONS: Record<LocId, LocationDef> = {
  CP: { id: 'CP', name: 'Central Park', x: 330, y: 150, adj: ['EMB', 'HY', 'TS'], engineSite: true, note: "The city's green heart." },
  EMB: { id: 'EMB', name: 'Latverian Embassy', x: 528, y: 222, adj: ['CP', 'TS', 'AT'], base: 'doom', note: "Doom's sovereign soil. Doombots deploy here." },
  HY: { id: 'HY', name: 'Hudson Yards', x: 158, y: 318, adj: ['CP', 'TS', 'CH'], engineSite: true, note: 'Glass towers over the rail yards.' },
  TS: { id: 'TS', name: 'Times Square', x: 345, y: 335, adj: ['CP', 'EMB', 'HY', 'AT', 'ES'], note: 'A thousand screens. All of them his.' },
  AT: { id: 'AT', name: 'Avengers Tower', x: 545, y: 420, adj: ['EMB', 'TS', 'ES'], base: 'heroes', note: 'Quinjet: a Move from here can go anywhere. Recover heals 4 here. No traps.' },
  ES: { id: 'ES', name: 'Empire State', x: 360, y: 525, adj: ['TS', 'AT', 'CH', 'GV', 'BB'], note: "The city's crossroads." },
  CH: { id: 'CH', name: 'Chelsea Piers', x: 150, y: 545, adj: ['HY', 'ES', 'GV'], engineSite: true, note: 'Warehouses on the waterfront.' },
  GV: { id: 'GV', name: 'Greenwich Village', x: 262, y: 712, adj: ['CH', 'ES', 'WS'], engineSite: true, note: 'Narrow streets, old brownstones.' },
  WS: { id: 'WS', name: 'Wall Street', x: 330, y: 880, adj: ['GV', 'BB'], engineSite: true, note: 'The vaults he covets.' },
  BB: { id: 'BB', name: 'Brooklyn Bridge', x: 545, y: 800, adj: ['ES', 'WS'], engineSite: true, note: "The way out, if it's still standing." },
};

export const LOC_IDS = Object.keys(LOCATIONS) as LocId[];
export const ENGINE_SITES = LOC_IDS.filter((l) => LOCATIONS[l].engineSite);
export const CIVILIAN_SITES = LOC_IDS.filter((l) => !LOCATIONS[l].base);

export interface HeroDef {
  id: HeroId;
  name: string;
  initials: string;
  role: string;
  color: string;
  hp: number;
  move: number; // locations per Move action (every hero: 2)
  fight: number;
  thwart: number;
  passives: { name: string; text: string }[];
  power: { name: string; cost: number; text: string };
  /** Level 2 and Level 3 (the Ultimate Form). Stats given here replace the base ones; hp is added to max health. */
  levels: [LevelDef, LevelDef];
}

export interface LevelDef {
  title: string;
  hp: number;
  fight?: number;
  thwart?: number;
  move?: number;
  text: string;
}

export const HEROES: Record<HeroId, HeroDef> = {
  cap: {
    id: 'cap', name: 'Captain America', initials: 'CA', role: 'Leader', color: '#3d7bff',
    hp: 11, move: 2, fight: 3, thwart: 3,
    passives: [
      { name: 'Shield', text: 'Takes 1 less damage from every attack.' },
      { name: 'Leader', text: 'Other heroes at his location roll +1 die on Fight and Grab.' },
    ],
    power: { name: 'Shield Throw', cost: 1, text: 'Roll 4 dice. Each hit destroys a Doombot here or adjacent (here first). Leftover hits ricochet into Doom if his shield is down and he’s unguarded and in range.' },
    levels: [
      { title: 'Sentinel of Liberty', hp: 2, fight: 4, text: 'Fight 4. +2 max health.' },
      { title: 'Worthy', hp: 2, thwart: 4, text: 'Shield blocks 2 damage per attack. Shield Throw rolls 6 dice. Grab 4. +2 max health.' },
    ],
  },
  iron: {
    id: 'iron', name: 'Iron Man', initials: 'IM', role: 'Blaster', color: '#ff5a3c',
    hp: 10, move: 2, fight: 3, thwart: 3,
    passives: [
      { name: 'Repulsors', text: 'Can Fight targets in adjacent locations.' },
    ],
    power: { name: 'Unibeam', cost: 1, text: 'Roll 5 dice at one target here or adjacent: Doombots, an unguarded stone, or Doom once his shield is down.' },
    levels: [
      { title: 'Extremis', hp: 2, thwart: 4, text: 'Grab 4. +2 max health.' },
      { title: 'Ultimate Iron Man', hp: 2, fight: 4, move: 3, text: 'Unibeam rolls 7 dice. Fight 4. Moves up to 3 locations. +2 max health.' },
    ],
  },
  thor: {
    id: 'thor', name: 'Thor', initials: 'TH', role: 'Striker', color: '#4fd1ff',
    hp: 13, move: 2, fight: 4, thwart: 1,
    passives: [
      { name: 'Lightning', text: 'Each POW he rolls against Doombots destroys 1 extra.' },
    ],
    power: { name: 'Thunderstrike', cost: 1, text: 'Destroy every Doombot here, then hit a stone here for 2, or Doom for 2 once his shield is down.' },
    levels: [
      { title: 'Odinforce', hp: 2, fight: 5, text: 'Fight 5. +2 max health.' },
      { title: 'Rune King Thor', hp: 3, thwart: 2, text: 'Thunderstrike also blasts every Doombot in adjacent locations and deals 3 damage. Grab 2. +3 max health.' },
    ],
  },
  hulk: {
    id: 'hulk', name: 'Hulk', initials: 'HK', role: 'Bruiser', color: '#5ccf5c',
    hp: 15, move: 2, fight: 4, thwart: 1,
    passives: [
      { name: 'Rage', text: '+1 die on his attacks while at or below half health.' },
    ],
    power: { name: 'Hulk Smash', cost: 1, text: 'Roll 5 dice at one target here (Doombots, a stone, or Doom once his shield is down), ignoring Doombot guards.' },
    levels: [
      { title: 'Savage Hulk', hp: 3, fight: 5, text: 'Fight 5. +3 max health.' },
      { title: 'World Breaker', hp: 3, text: 'Rage is always on. Hulk Smash rolls 6 dice. +3 max health.' },
    ],
  },
  widow: {
    id: 'widow', name: 'Black Widow', initials: 'BW', role: 'Infiltrator', color: '#ffb02e',
    hp: 9, move: 2, fight: 2, thwart: 4,
    passives: [
      { name: 'Spycraft', text: 'Traps never affect her. Moving onto one reveals and removes it.' },
    ],
    power: { name: 'Infiltrate', cost: 1, text: 'Grab a stone here with +1 die, ignoring Doombot guards.' },
    levels: [
      { title: 'Red Room Serum', hp: 2, thwart: 5, text: 'Grab 5. +2 max health.' },
      { title: 'Red Ledger', hp: 2, fight: 3, text: 'Infiltrate rolls +3 dice instead of +1. Fight 3. +2 max health.' },
    ],
  },
  witch: {
    id: 'witch', name: 'Scarlet Witch', initials: 'SW', role: 'Controller', color: '#e04ad0',
    hp: 9, move: 2, fight: 3, thwart: 3,
    passives: [
      { name: 'Hex', text: 'Rerolls her blanks once on every roll.' },
    ],
    power: { name: 'Chaos Magic', cost: 1, text: "Push one of Doom's orders to the back of his list, drain 2 of his energy, and turn the Doom Clock back 1." },
    levels: [
      { title: 'Darkhold', hp: 2, thwart: 4, text: 'Grab 4. +2 max health.' },
      { title: 'Nexus Being', hp: 2, fight: 4, text: 'Hex rerolls blanks twice. Chaos Magic turns the Clock back 2 and drains 3 energy. Fight 4. +2 max health.' },
    ],
  },
};

export const HERO_IDS = Object.keys(HEROES) as HeroId[];

export interface OrderDef {
  id: OrderId;
  name: string;
  text: string;
  glyph: string;
}

export const ORDERS: Record<OrderId, OrderDef> = {
  bots: { id: 'bots', name: 'Doombot Strike', glyph: '⚙', text: 'All Doombots at one location may move 1 step together, then attack a hero there (1 die each).' },
  deploy: { id: 'deploy', name: 'Deploy', glyph: '⬢', text: "Place 3 Doombots at Doom's location, the Embassy and/or his stones." },
  seize: { id: 'seize', name: 'Seize the City', glyph: '⛓', text: 'Wherever Doombots stand with civilians, capture 1 civilian (+1 Clock each).' },
  strike: { id: 'strike', name: 'Doom Strikes', glyph: '✊', text: 'Doom may move 1 step, then attacks a hero there: 5 dice (6 once his shield is down).' },
  sorcery: { id: 'sorcery', name: 'Sorcery', glyph: '✶', text: 'Mystic Bolt: 4 dice (5 once his shield is down) at a hero here or adjacent. Or Teleport anywhere.' },
  fortify: { id: 'fortify', name: 'Fortify', glyph: '⛨', text: 'Tighten his grip on a stone by 3, or heal Doom by 3.' },
  accelerate: { id: 'accelerate', name: 'Accelerate', glyph: '⏩', text: 'Advance the Doom Clock by 2.' },
};

export const INITIAL_TRACK: OrderId[] = ['bots', 'deploy', 'seize', 'strike', 'sorcery', 'fortify', 'accelerate'];

export interface GambitDef {
  id: GambitId;
  name: string;
  text: string;
  count: number;
}

export const GAMBITS: Record<GambitId, GambitDef> = {
  ambush: { id: 'ambush', name: 'Doombot Ambush', count: 3, text: '2 Doombots appear and attack the hero (2 dice).' },
  shock: { id: 'shock', name: 'Shock Grid', count: 3, text: 'The hero takes 2 damage.' },
  snare: { id: 'snare', name: 'Temporal Snare', count: 2, text: 'The hero loses all remaining actions this turn.' },
  gaze: { id: 'gaze', name: "Doom's Gaze", count: 2, text: 'Doom teleports here and fires a Mystic Bolt at the hero.' },
  decoy: { id: 'decoy', name: 'Decoy', count: 4, text: 'Nothing here. Doom gains 1 energy.' },
  siphon: { id: 'siphon', name: 'Power Siphon', count: 2, text: 'Nothing here, but Doom gains 3 energy.' },
};

export const GAMBIT_IDS = Object.keys(GAMBITS) as GambitId[];
