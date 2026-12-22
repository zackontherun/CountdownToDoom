// The parts that change from game to game: difficulty, Doom's mood, his plans, the
// timeline you land in and the side mission.
import { STONES } from './data';

export type Level = 'casual' | 'standard' | 'legendary';
export type LevelDef = {
  name: string;
  text: string;
  need: number; // hits that break an armour plate
  stand: number; // share of the average roll needed to survive midnight
  wait: number; // seconds to jump in
};
export const levels: Record<Level, LevelDef> = {
  casual: { name: 'Casual', text: 'Families and first games', need: 4, stand: 1, wait: 12 },
  standard: { name: 'Standard', text: 'Friends who like a fight', need: 5, stand: 1.15, wait: 9 },
  legendary: { name: 'Legendary', text: 'You’ll need every trick', need: 5, stand: 1.25, wait: 8 },
};

// ---------------------------------------------------------------- Doom's plans
export type Plan = 'rush' | 'surge' | 'armor' | 'drain' | 'trap' | 'repair' | 'beam';
export const BEAM = 10;
export const plans: Record<Plan, { name: string; short: string; text: string }> = {
  rush: { name: 'Hurry', short: '1 extra minute', text: 'Takes 1 extra minute.' },
  surge: { name: 'Time surge', short: '2 extra minutes', text: 'Takes 2 extra minutes.' },
  armor: { name: 'Reinforce', short: 'Stops the next 3 hits', text: 'Absorbs the next player’s first 3 hits.' },
  drain: { name: 'Power drain', short: 'Drains your energy', text: 'Heroes holding 2 or more energy lose 1.' },
  trap: { name: 'Time trap', short: 'Traps a hero', text: 'Traps a hero. They lose a move on their next turn.' },
  repair: { name: 'Rebuild', short: 'Undoes 5 hits', text: 'Undoes 5 hits on whatever you’ve hit most.' },
  beam: {
    name: 'Midnight beam',
    short: '4 extra minutes',
    text: `Takes 4 extra minutes. You can’t block it. Deal ${BEAM} damage this turn to break it.`,
  },
};

type Weights = Record<Plan, number>;
export type Mood = 'timekeeper' | 'tactician' | 'tyrant' | 'collector';
export const moods: Record<Mood, { title: string; text: string; weights: Weights }> = {
  timekeeper: {
    title: 'The Timekeeper',
    text: 'He goes for the clock.',
    weights: { rush: 5, surge: 4, armor: 2, drain: 1, trap: 2, repair: 1, beam: 3 },
  },
  tactician: {
    title: 'The Tactician',
    text: 'He repairs, reinforces and waits.',
    weights: { rush: 3, surge: 2, armor: 4, drain: 2, trap: 2, repair: 4, beam: 2 },
  },
  tyrant: {
    title: 'The Tyrant',
    text: 'He picks on people.',
    weights: { rush: 3, surge: 2, armor: 2, drain: 2, trap: 5, repair: 1, beam: 3 },
  },
  collector: {
    title: 'The Collector',
    text: 'He wants your energy.',
    weights: { rush: 3, surge: 3, armor: 2, drain: 5, trap: 2, repair: 2, beam: 2 },
  },
};

// ---------------------------------------------------------------- the stones
// Doom has stolen three Infinity Stones, and they hold up his shield. (`engine` is what the code
// called them before they had a story.) Each does what its name says, for whoever is holding it.
export type EngineKind = 'clock' | 'siphon' | 'armory';
export const engineKinds: Record<EngineKind, { name: string; short: string; used: string }> = {
  clock: {
    name: STONES[0],
    short: '+2 min',
    used: 'He takes 2 of your minutes.',
  },
  siphon: {
    name: STONES[1],
    short: '+1 energy each',
    used: 'He takes all your energy.',
  },
  armory: {
    name: STONES[2],
    short: 'Easiest to take',
    used: 'He makes himself more armour.',
  },
};

// ---------------------------------------------------------------- timelines
export type TimelineId = 'home' | 'frost' | 'neon' | 'mirror' | 'giant' | 'lucky' | 'silent' | 'noel';
export type Timeline = {
  name: string;
  text: string;
  tint: string; // hue shift of the city art
  minutes?: number;
  foil?: number; // Doom's first plans fail
  energy?: number; // everyone starts with this much more
  dice?: number; // extra dice on attacks
  tough?: number; // how much harder the stones are to take
  hidden?: boolean; // you can't tell the stones apart until you take one
  secret?: boolean; // Doom's plans stay secret until the shield breaks
  mercy?: boolean; // a poor roll wins back a minute
  gifts?: boolean; // more presents
  unlock?: string;
};
export const timelines: Record<TimelineId, Timeline> = {
  home: { name: 'Our Manhattan', text: 'The one you know. For now.', tint: '0deg' },
  frost: {
    name: 'Frozen Manhattan',
    text: 'Doom’s first 4 plans freeze, but midnight comes 1 minute sooner.',
    tint: '28deg',
    minutes: -1,
    foil: 4,
  },
  neon: {
    name: 'Overcharged Manhattan',
    text: 'Everyone starts with 1 more energy. Midnight comes 1 minute sooner.',
    tint: '95deg',
    energy: 1,
    minutes: -1,
  },
  mirror: {
    name: 'Mirror Manhattan',
    text: 'You can’t tell the stones apart until you take one. You get 1 more minute.',
    tint: '180deg',
    hidden: true,
    minutes: 1,
  },
  giant: {
    name: 'Giant Manhattan',
    text: 'The stones are a quarter harder to take. Every attack rolls 1 more die.',
    tint: '-28deg',
    tough: 1.25,
    dice: 1,
    unlock: 'Win a game',
  },
  lucky: {
    name: 'Second-chance Manhattan',
    text: 'A roll of 2 or less wins back 1 minute. Midnight comes 1 minute sooner.',
    tint: '60deg',
    mercy: true,
    minutes: -1,
  },
  silent: {
    name: 'Silent Manhattan',
    text: 'Doom keeps his plans secret until his shield breaks. You get 1 more minute.',
    tint: '-70deg',
    secret: true,
    minutes: 1,
    unlock: 'Finish 3 games',
  },
  noel: {
    name: 'Christmas Manhattan',
    text: 'Someone in red owes you a favour. Midnight comes 1 minute sooner.',
    tint: '-140deg',
    gifts: true,
    minutes: -1,
  },
};
export const timelineIds = Object.keys(timelines) as TimelineId[];

// ---------------------------------------------------------------- side missions
export type QuestId = 'help' | 'duo' | 'block' | 'heavy' | 'first' | 'all';
export const questText: Record<QuestId, (goal: number, place: string) => string> = {
  help: (n) => `Jump in ${n} times`,
  duo: (n) => (n === 1 ? 'Land a combo' : `Land ${n} combos`),
  block: (n) => `Block ${n} of Doom’s plans`,
  heavy: (n) => `Hit for ${n} or more in one go`,
  first: (_, which) => `Take the ${which} first`,
  all: () => 'Every hero lands a hit of 4 or more',
};
