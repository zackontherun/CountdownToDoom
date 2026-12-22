// Party: 2–6 heroes against the clock. Everything here is plain data and seeded dice, so every
// phone that replays the same steps sees the same game.
import { HEROES, HERO_IDS, ENGINE_SITES, LOCATIONS } from './data';
import { DIE_FACES } from './config';
import { speak, type Cue } from './doom';
import { events, type EventDef, type Flag, type Option, type Scene, type Tools } from './events';
import { average, combo, COST, formText, GROW, kits, pairKey, type Hit } from './heroes';
import { randInt, seedRng, shuffleInPlace, type RngState } from './rng';
import type { HeroId, LocId } from './types';
import {
  BEAM,
  engineKinds,
  levels,
  moods,
  plans,
  questText,
  timelines,
  type EngineKind,
  type Level,
  type Mood,
  type Plan,
  type QuestId,
  type TimelineId,
} from './world';

export type Seat = { id: HeroId; name: string };
export type Setup = { level: Level; timeline: TimelineId; festive: boolean };
export type Player = Seat & {
  level: 1 | 2 | 3; // the form they've reached
  xp: number; // towards the next one
  energy: number;
  ult: boolean;
  trapped: boolean;
  boost: number; // dice added to the next roll. Can be below zero
  chaos: boolean; // Scarlet Witch has had her energy this turn
  // for the awards at the end
  damage: number;
  best: number;
  jumps: number;
  lifted: number; // hits added to other people's rolls
  freed: number;
  blocks: number;
  misses: number;
  powers: number;
  combos: number;
  kills: number;
  trappedTimes: number;
  gave: number; // sacrifices
  ones: number; // attacks that did exactly 1
  joined: number; // hits in rolls where everyone joined
};
export type Engine = { loc: LocId; kind: EngineKind; hp: number; max: number };
export type Kind = 'attack' | 'power' | 'ultimate' | 'combo';
export type Roll = {
  kind: Kind;
  name: string;
  by: number;
  with: number; // the other half of a combo, or −1
  at: number;
  dice: number[];
  flat: number;
  big: number;
  twin: boolean;
  pierce: boolean;
  smash: boolean; // the best die counts twice
  jumps: number[];
  first: number; // the total before anyone jumped in
};
/** Everyone goes once, in order. Tapping as the ring closes adds up to 3 dice. */
export type Together = {
  why: 'push' | 'stand';
  need: number;
  total: number;
  order: number[];
  rolls: { by: number; dice: number[]; sum: number; grade: number }[];
};
export const GRADES = 3;
export type Waiting = { id: string; scene: Scene };
export type Outcome = 'won' | 'blocked' | 'frozen' | 'broken';

export interface Party {
  version: 2;
  seed: number;
  rng: RngState;
  setup: Setup;
  mood: Mood;
  players: Player[];
  engines: Engine[];
  phase: 'engines' | 'final' | 'end';
  stage: 0 | 1 | 2 | 3; // 1 armour, 2 rifts, 3 last stage
  plates: number;
  maxPlates: number;
  boss: number;
  maxBoss: number;
  rifts: { hp: number; max: number }[];
  clock: number;
  limit: number;
  turn: number;
  ap: number;
  plan: Plan;
  victim: number; // who a trap is meant for
  blocked: '' | 'blocked' | 'frozen' | 'broken';
  foil: number; // plans that will fail
  dealt: number; // hits landed this turn
  armor: number;
  fuse: { at: number; amount: number } | null;
  roll: Roll | null;
  event: Waiting | null;
  together: Together | null;
  deck: string[];
  seen: string[];
  nextEvent: number;
  flags: Partial<Record<Flag, number>>; // the turn it happened
  quest: { id: QuestId; goal: number; at: number; count: number; state: 'open' | 'done' | 'failed' };
  pairs: string[]; // combos used on this side of the shield
  stood: boolean; // midnight has been survived once
  pushes: number;
  winner: 'heroes' | 'doom' | null;
  closest: number; // fewest minutes left at any point
  closer: number; // whose roll got the team over the line, or −1
  said: Partial<Record<Cue, number>>;
  spoke: number;
  log: string[];
  recap: string;
}

export type Step =
  | { do: 'attack' | 'power' | 'ultimate'; at: number }
  | { do: 'combo'; at: number; with: number }
  | { do: 'block' | 'land' | 'push' }
  | { do: 'jump'; by: number }
  | { do: 'join'; by: number; grade: number }
  | { do: 'free'; by: number; who: number }
  | { do: 'pick'; option: number; who: number; votes?: number[] };

export type Theme =
  | 'break'
  | 'win'
  | 'loss'
  | 'power'
  | 'ultimate'
  | 'combo'
  | 'stage'
  | 'stand'
  | 'saved'
  | 'return'
  | 'quest'
  | 'level';
export type Beat =
  | { kind: 'roll'; roll: Roll; total: number }
  | { kind: 'jump'; by: number; name: string; roll: Roll; before: number; total: number }
  | { kind: 'hit'; roll: Roll; at: number; amount: number; total: number; stopped: number; plates: number }
  | { kind: 'spread'; at: number; amount: number; why: 'splash' | 'fuse' | 'event' }
  | { kind: 'engine'; at: number; by: number; text: string }
  | { kind: 'scene'; theme: Theme; title: string; sub: string; who: number[] }
  | { kind: 'doom'; plan: Plan; result: Outcome; text: string; minutes: number; who: number }
  | { kind: 'event'; id: string; result: string } // no result yet means it needs a decision
  | { kind: 'chosen'; id: string; title: string; text: string; who: number; votes?: number[] }
  | { kind: 'join'; by: number; dice: number[]; sum: number; total: number; need: number; grade: number }
  | { kind: 'block' | 'free'; by: number; who: number; text: string }
  | { kind: 'say'; text: string }
  | { kind: 'turn'; by: number };

// ---------------------------------------------------------------- tuning
/** Everything the balance simulation adjusts, in one place. */
export const tune = {
  engine: { armory: 10, clock: 11.5, siphon: 11.5 } as Record<EngineKind, number>, // per player
  engineBase: 9,
  boss: 11,
  bossBase: 10,
  rift: 1.3,
  riftBase: 2,
  plates: [0, 0, 4, 5, 6, 7, 8],
  /** Evens out team sizes that fall between two whole minutes. */
  size: [1, 1, 1, 1.06, 1, 0.975, 1],
  // Each level is tuned for the people it's meant for: beginners, friends who know it, experts.
  minutes: {
    casual: [0, 0, 12, 13, 13, 14, 15],
    standard: [0, 0, 8, 9, 9, 9, 10],
    legendary: [0, 0, 5, 6, 6, 6, 7],
  } as Record<Level, number[]>,
  start: 1,
  /** How much it takes to reach level 2, then level 3. By number of players. */
  xp: [[], [], [4, 6], [3, 6], [3, 6], [3, 5], [3, 5]],
  rally: 3, // minutes from the vote when the shield breaks
  quest: 3,
};

// ---------------------------------------------------------------- reading the game
export const current = (s: Party) => s.turn % s.players.length;
export const currentPlayer = (s: Party) => s.players[current(s)];
export const nextUp = (s: Party) => (s.turn + 1) % s.players.length;
export const round = (s: Party) => Math.floor(s.turn / s.players.length) + 1;
export const playerName = (p: Seat) => p.name || HEROES[p.id].name;
export const down = (s: Party) => s.engines.filter((e) => !e.hp).length;
export const minutesLeft = (s: Party) => s.limit - s.clock;
export const need = (s: Party) => levels[s.setup.level].need;
export const openRifts = (s: Party) => s.rifts.filter((r) => r.hp).length;
export const floorOf = (s: Party) => s.players.length;
export const maxEnergy = (p: Seat) => kits[p.id].energy;
/** How full the ring round a hero's face is, 0 to 1. */
export const xpGoal = (s: Party, p: Player) => (p.level === 3 ? 0 : tune.xp[s.players.length][p.level - 1]);
export const filled = (s: Party, p: Player) => (p.level === 3 ? 1 : Math.min(1, p.xp / xpGoal(s, p)));
/** The stone's name, or where it is in the Manhattan where you can't tell them apart. */
export const stoneName = (s: Party, at: number) =>
  engineHidden(s) ? `${LOCATIONS[s.engines[at].loc].name} stone` : engineKinds[s.engines[at].kind].name;
export const place = (s: Party, at: number) =>
  at < 0 ? 'Doom' : s.phase === 'engines' ? `the ${stoneName(s, at)}` : 'the rift';
export const waiting = (s: Party) => !!(s.roll || s.event || s.together);
/** Minutes this turn will cost if nothing changes. */
export function tick(s: Party) {
  const open = s.phase === 'final' ? openRifts(s) + (s.stage === 3 ? 1 : 0) : 0;
  return 1 + open;
}
export const planMinutes = (s: Party) =>
  s.blocked ? 0 : s.plan === 'rush' ? 1 : s.plan === 'surge' ? 2 : s.plan === 'beam' ? 4 : 0;
export const rage = (s: Party) => Math.min(3, Math.floor((4 * s.clock) / s.limit));
/** What the team can't see yet. Black Widow can. */
export const planHidden = (s: Party) => !!timelines[s.setup.timeline].secret && s.phase === 'engines';
export const engineHidden = (s: Party) => !!timelines[s.setup.timeline].hidden && s.phase === 'engines' && !down(s);

/** What a move will do if it's made now. The buttons and the dice both use this. */
export function hitFor(s: Party, kind: Kind, by = current(s), partner = -1): Hit {
  const p = s.players[by];
  const kit = kits[p.id];
  const extra = p.boost + (p.id === 'hulk' && kind !== 'combo' ? rage(s) : 0);
  if (kind === 'combo') {
    const pair = combo(p.id, s.players[partner].id);
    return { ...pair, dice: Math.max(1, pair.dice + extra + p.level + s.players[partner].level - 2) };
  }
  if (kind === 'power')
    return { ...kit.power, dice: Math.max(1, kit.power.dice + extra + (p.level - 1) * GROW.power) };
  if (kind === 'ultimate')
    return {
      ...kit.ultimate,
      dice: Math.max(1, kit.ultimate.dice + extra + (kit.ultimate.crew ?? 0) * (s.players.length - 1)),
    };
  const dice = kit.attack + (p.level - 1) * GROW.attack + (timelines[s.setup.timeline].dice ?? 0) + extra;
  return { dice: Math.max(1, dice), ...(p.id === 'thor' ? { big: 3 } : {}) };
}
export const expected = (s: Party, kind: Kind, by?: number, partner?: number) =>
  average(hitFor(s, kind, by, partner));

const face = (d: number, big: number) => (d === 2 ? big : d);
export function totalOf(r: Roll) {
  const hits = r.dice.map((d) => face(d, r.big));
  const sum = hits.reduce((a, b) => a + b, 0) + r.flat + (r.smash ? Math.max(...hits) : 0);
  return r.twin ? sum * 2 : sum;
}
/** Dice a hero brings when the whole team rolls, before timing. */
export const poolOf = (s: Party, i: number, why: Together['why']) => {
  const p = s.players[i];
  return (why === 'stand' ? 3 : 2) + p.energy + (p.ult ? 3 : 0);
};
export const standNeed = (s: Party) =>
  Math.round(levels[s.setup.level].stand * s.players.length * 4 * (5 / 6));

/** Whose turn it is in a roll with everyone. */
export const joining = (s: Party) => s.together?.order[s.together.rolls.length] ?? -1;

export const partnersFor = (s: Party) => {
  const me = current(s);
  const p = s.players[me];
  return s.players
    .map((q, i) => ({ i, pair: pairKey(p.id, q.id), q }))
    .filter(({ i, pair, q }) => i !== me && !s.pairs.includes(pair) && q.energy >= COST.partner && p.energy >= COST.combo);
};
export const canJump = (s: Party, i: number) => {
  const r = s.roll;
  const p = s.players[i];
  return !!r && !!p && i !== r.by && i !== r.with && !r.jumps.includes(i) && p.energy >= COST.jump;
};
export function validTarget(s: Party, at: number) {
  if (s.phase === 'engines') return !!s.engines[at]?.hp;
  if (s.phase !== 'final') return false;
  // Nobody finishes Doom alone. At his last few health, only a roll with everyone will do.
  return at === -1 ? s.stage < 3 || s.boss > floorOf(s) : !!s.rifts[at]?.hp;
}

/** The single gate for every step, whoever or whatever sent it. */
export function allowed(s: Party, x: Step): boolean {
  if (s.phase === 'end') return false;
  const p = currentPlayer(s);
  if (x.do === 'jump') return canJump(s, x.by);
  if (x.do === 'land') return !!s.roll;
  if (x.do === 'join')
    return joining(s) === x.by && x.by >= 0 && Number.isInteger(x.grade) && x.grade >= 0 && x.grade <= GRADES;
  if (x.do === 'pick') return !!s.event && canPick(s, x.option, x.who);
  if (waiting(s)) return false;
  if (x.do === 'free') {
    const by = s.players[x.by];
    return !!by && x.by !== x.who && by.energy >= COST.free && !!s.players[x.who]?.trapped;
  }
  if (s.ap < 1) return false;
  // Nothing stops the beam but damage, or Captain America.
  if (x.do === 'block') return !s.blocked && s.plan !== 'beam';
  if (x.do === 'push') return s.phase === 'final' && s.stage === 3;
  if (!('at' in x) || !validTarget(s, x.at)) return false;
  if (x.do === 'attack') return true;
  if (x.do === 'power') return p.energy >= COST.power;
  if (x.do === 'ultimate') return p.ult && p.level === 3;
  return x.do === 'combo' && partnersFor(s).some((q) => q.i === x.with);
}

// ---------------------------------------------------------------- events
export const eventOf = (s: Party): EventDef | null =>
  s.event ? (s.event.id === 'assemble' ? assemble(s) : events[s.event.id]) : null;
/** The vote when the shield breaks. */
function assemble(s: Party): EventDef {
  return {
    tone: 'hard',
    kind: 'vote',
    title: 'Avengers, assemble',
    text: () => 'His shield is gone. You get one move together before he recovers.',
    options: [
      {
        title: 'Hit him now',
        gain: 'Break 1 armour plate',
        run: () => {
          s.plates = Math.max(1, s.plates - 1);
          return 'Everyone hits at once. One plate gone.';
        },
      },
      {
        title: 'Buy some time',
        gain: `+${tune.rally} min`,
        run: (t) => (t.time(tune.rally), `Everyone holds the line. +${tune.rally} minutes.`),
      },
    ],
  };
}
export const needsUltimate = (id: string) => id === 'core';
export function canPick(s: Party, option: number, who: number) {
  const e = eventOf(s);
  if (!e || !Number.isInteger(option) || !Number.isInteger(who)) return false;
  if (e.kind === 'offer') {
    if (option === -1) return who === -1;
    const p = s.players[who];
    return option === 0 && !!p && (!needsUltimate(s.event!.id) || p.ult);
  }
  if (e.kind === 'hero') return option === 0 && !!s.players[who];
  return who === -1 && !!e.options?.[option];
}

function buildDeck(s: Party): string[] {
  const { festive, timeline } = s.setup;
  const gifts = timelines[timeline].gifts;
  const pile = (test: (e: EventDef) => boolean) =>
    shuffleInPlace(
      s.rng,
      Object.keys(events).filter((id) => {
        const e = events[id];
        return e.tone !== 'rare' && (!e.festive || festive || gifts) && test(e);
      }),
    );
  const big = pile((e) => ['vote', 'offer', 'hero'].includes(e.kind));
  const quick = pile((e) => e.kind === 'flash');
  const dares = pile((e) => e.kind === 'dare');
  // Something to argue about first, then a change of pace.
  const deck: string[] = [];
  for (const kind of ['big', 'quick', 'big', 'dare', 'big', 'quick', 'big', 'big', 'quick', 'dare', 'big', 'quick']) {
    const id = (kind === 'big' ? big : kind === 'quick' ? quick : dares).pop();
    if (id) deck.push(id);
  }
  const rare = shuffleInPlace(
    s.rng,
    Object.keys(events).filter((id) => events[id].tone === 'rare' && (!events[id].festive || festive || gifts)),
  );
  if (gifts && !deck.slice(0, 5).includes('sleigh')) deck.splice(1 + randInt(s.rng, 3), 0, 'sleigh');
  else if (randInt(s.rng, 100) < 28) deck.splice(1 + randInt(s.rng, 3), 0, rare[0]);
  return [...new Set(deck)];
}
const fits = (s: Party, id: string) => {
  const e = events[id];
  if (e.early && s.phase !== 'engines') return false;
  if (e.late && s.phase !== 'final') return false;
  if (needsUltimate(id) && !s.players.some((p) => p.ult)) return false;
  return true;
};

// ---------------------------------------------------------------- a new game
export function createParty(entries: Seat[], seed: number, setup?: Partial<Setup>): Party {
  if (
    entries.length < 2 ||
    entries.length > HERO_IDS.length ||
    entries.some((p) => !HERO_IDS.includes(p.id)) ||
    new Set(entries.map((p) => p.id)).size !== entries.length
  )
    throw Error('Choose 2 to 6 different heroes');
  const rules: Setup = { level: 'standard', timeline: 'home', festive: true, ...setup };
  const world = timelines[rules.timeline];
  const level = levels[rules.level];
  if (!world || !level) throw Error('Unknown game setup');
  const rng = seedRng(seed);
  const n = entries.length;
  const sites = shuffleInPlace(rng, [...ENGINE_SITES]);
  const kinds = shuffleInPlace<EngineKind>(rng, ['clock', 'siphon', 'armory']);
  const engines = kinds.map((kind, i) => {
    const hp = Math.round((tune.engineBase + tune.engine[kind] * n) * tune.size[n] * (world.tough ?? 1));
    return { loc: sites[i], kind, hp, max: hp };
  });
  const players: Player[] = entries.map((p) => ({
    id: p.id,
    name: p.name.trim().slice(0, 16),
    level: 1,
    xp: 0,
    energy: Math.min(kits[p.id].energy, tune.start + (world.energy ?? 0)),
    ult: true,
    trapped: false,
    boost: 0,
    chaos: false,
    damage: 0,
    best: 0,
    jumps: 0,
    lifted: 0,
    freed: 0,
    blocks: 0,
    misses: 0,
    powers: 0,
    combos: 0,
    kills: 0,
    trappedTimes: 0,
    gave: 0,
    ones: 0,
    joined: 0,
  }));
  const mood = shuffleInPlace(rng, Object.keys(moods) as Mood[])[0];
  const maxBoss = Math.round((tune.bossBase + tune.boss * n) * tune.size[n]);
  const s: Party = {
    version: 2,
    seed,
    rng,
    setup: rules,
    mood,
    players,
    engines,
    phase: 'engines',
    stage: 0,
    plates: tune.plates[n],
    maxPlates: tune.plates[n],
    boss: maxBoss,
    maxBoss,
    rifts: [],
    clock: 0,
    limit: tune.minutes[rules.level][n] + (world.minutes ?? 0),
    turn: 0,
    ap: 2,
    plan: 'rush',
    victim: -1,
    blocked: '',
    foil: world.foil ?? 0,
    dealt: 0,
    armor: 0,
    fuse: null,
    roll: null,
    event: null,
    together: null,
    deck: [],
    seen: [],
    nextEvent: Math.min(n, 4),
    flags: {},
    quest: newQuest(rng, n),
    pairs: [],
    stood: false,
    pushes: 0,
    winner: null,
    closest: 99,
    closer: -1,
    said: {},
    spoke: -1,
    log: [],
    recap: '',
  };
  s.deck = buildDeck(s);
  if (s.foil) {
    s.foil--;
    s.blocked = 'frozen';
  }
  return s;
}
function newQuest(rng: RngState, n: number): Party['quest'] {
  const id = shuffleInPlace<QuestId>(rng, ['help', 'duo', 'block', 'heavy', 'first', 'all'])[0];
  const goal = { help: n + 1, duo: n > 2 ? 2 : 1, block: 3, heavy: 10, first: 1, all: n }[id];
  return { id, goal, at: randInt(rng, 3), count: 0, state: 'open' };
}
export const questLine = (s: Party) =>
  questText[s.quest.id](s.quest.goal, stoneName(s, s.quest.at));

// ---------------------------------------------------------------- playing a step
export function play(s: Party, x: Step): Beat[] {
  if (!allowed(s, x)) throw Error('That move isn’t available');
  const beats: Beat[] = [];
  const say = (cue: Cue, always = false) => {
    // He's clever, not chatty. One remark a turn unless it matters.
    if (!always && s.spoke === s.turn) return;
    s.spoke = s.turn;
    const count = s.said[cue] ?? 0;
    s.said[cue] = count + 1;
    beats.push({ kind: 'say', text: speak(cue, s.seed, count) });
  };
  const note = (line: string) => {
    s.recap = line;
    s.log.unshift(line);
    s.log.length = Math.min(40, s.log.length);
  };
  const scene = (theme: Theme, title: string, sub: string, who: number[] = []) =>
    beats.push({ kind: 'scene', theme, title, sub, who });
  const d6 = (count: number): number[] =>
    Array.from({ length: count }, () => DIE_FACES[randInt(s.rng, DIE_FACES.length)]);
  const charge = (i: number, amount: number) => {
    const p = s.players[i];
    p.energy = Math.max(0, Math.min(maxEnergy(p), p.energy + amount));
  };
  const time = (amount: number, most = s.limit - 1) => {
    // Positive wins minutes back. An event alone can never strike midnight.
    s.clock = amount > 0 ? Math.max(0, s.clock - amount) : Math.max(s.clock, Math.min(most, s.clock - amount));
  };
  const foil = (count: number) => {
    if (count > 0 && !s.blocked) {
      s.blocked = 'frozen';
      count--;
    }
    s.foil += count;
  };
  const trap = (i: number) => {
    const p = s.players[i];
    if (!p || p.id === 'widow' || p.trapped) return false;
    p.trapped = true;
    p.trappedTimes++;
    if (i === current(s) && s.ap === 2) s.ap = 1;
    return true;
  };
  /** Everything useful you do fills the ring round your face. Fill it and you transform. */
  const grow = (i: number, amount: number) => {
    const p = s.players[i];
    if (p.level === 3) return;
    p.xp += amount;
    const goal = xpGoal(s, p);
    if (p.xp < goal) return;
    p.xp -= goal;
    transform([i], (p.level + 1) as 2 | 3);
  };
  const transform = (who: number[], level: 2 | 3) => {
    if (!who.length) return;
    for (const i of who) s.players[i].level = level;
    const one = s.players[who[0]];
    const name = HEROES[one.id].levels[level - 2].title;
    if (who.length === 1) {
      scene('level', name, formText(one.id, level), who);
      note(`${playerName(one)} powered up: ${name}.`);
    } else {
      scene(
        'level',
        level === 2 ? 'Power up' : 'Final form',
        level === 2 ? 'More dice on everything you do.' : 'More dice again. Ultimates are ready.',
        who,
      );
      note(`${who.length} heroes powered up.`);
    }
  };
  /** Taking a stone or breaking the shield lifts everyone who's behind. */
  const lift = (level: 2 | 3) => {
    const who = s.players.map((_, i) => i).filter((i) => s.players[i].level < level);
    for (const i of who) s.players[i].xp = 0;
    transform(who, level);
  };
  /** Move the side mission on by one, or to a given count. */
  const quest = (id: QuestId, to?: number) => {
    const q = s.quest;
    if (q.state !== 'open' || q.id !== id) return;
    q.count = to ?? q.count + 1;
    if (q.count < q.goal) return;
    q.state = 'done';
    time(tune.quest);
    scene('quest', 'Side mission done', `${questLine(s)}. +${tune.quest} minutes.`);
  };

  // ---- damage
  const wreck = (at: number, by: number) => {
    const e = s.engines[at];
    e.hp = 0;
    if (by >= 0) s.players[by].kills++;
    let text = '';
    if (e.kind === 'clock') {
      time(2);
      text = 'You win back 2 minutes.';
    } else if (e.kind === 'siphon') {
      s.players.forEach((_, i) => charge(i, 1));
      text = 'Everyone gets 1 energy.';
    } else text = 'Now he can’t use it for more armour.';
    beats.push({ kind: 'engine', at, by, text });
    note(`${by >= 0 ? playerName(s.players[by]) : 'The blast'} took the ${engineKinds[e.kind].name}. ${text}`);
    if (s.quest.id === 'first' && down(s) === 1) {
      if (at === s.quest.at) quest('first');
      else s.quest.state = 'failed';
    }
    if (by >= 0) grow(by, 1);
    if (down(s) === 1) {
      say('engine', true);
      lift(2);
    }
  };
  const hurt = (at: number, amount: number, by: number) => {
    // Returns what actually came off.
    if (amount <= 0) return 0;
    if (s.phase === 'engines') {
      const e = s.engines[at];
      const done = Math.min(e.hp, amount);
      e.hp -= done;
      if (done && !e.hp) wreck(at, by);
      return done;
    }
    if (at >= 0) {
      const r = s.rifts[at];
      const done = Math.min(r.hp, amount);
      r.hp -= done;
      if (done && !r.hp) {
        note('A rift closes. Doom’s clock slows down.');
        beats.push({ kind: 'engine', at, by, text: 'Each turn costs 1 minute less.' });
      }
      return done;
    }
    if (s.stage < 2) return 0;
    const done = Math.min(Math.max(0, s.boss - floorOf(s)), amount);
    s.boss -= done;
    return done;
  };
  const others = (at: number) => {
    if (s.phase === 'engines') return s.engines.map((_, i) => i).filter((i) => i !== at && s.engines[i].hp);
    if (s.stage < 2) return [];
    return [-1, ...s.rifts.map((_, i) => i)].filter((i) => i !== at && (i < 0 || s.rifts[i].hp));
  };
  const weakest = () => {
    if (s.phase !== 'engines') return -1;
    return s.engines.reduce((b, e, i) => (e.hp && (b < 0 || e.hp < s.engines[b].hp) ? i : b), -1);
  };

  // ---- the things events may do
  const tools: Tools = {
    time,
    energy: (who, amount) => (who === 'all' ? s.players.forEach((_, i) => charge(i, amount)) : charge(who, amount)),
    boost: (who, amount) =>
      (who === 'all' ? s.players : [s.players[who]]).forEach((p) => (p.boost = Math.max(-3, p.boost + amount))),
    harm(amount, all) {
      const hit = (at: number) => {
        // An event softens things up. It never lands the last blow.
        const left = s.phase === 'engines' ? s.engines[at].hp - 1 : at < 0 ? s.boss - floorOf(s) : s.rifts[at].hp - 1;
        const done = hurt(at, Math.min(amount, left), -1);
        if (done) beats.push({ kind: 'spread', at, amount: done, why: 'event' });
      };
      if (s.stage === 1) {
        if (s.plates > 1 && amount >= need(s)) {
          s.plates--;
          beats.push({ kind: 'spread', at: -1, amount, why: 'event' });
        }
        return;
      }
      const first = s.phase === 'engines' ? weakest() : -1;
      for (const at of all ? [first, ...others(first)] : [first]) hit(at);
    },
    heal(amount) {
      if (s.phase === 'engines') {
        const at = s.engines.reduce(
          (b, e, i) => (e.hp && (b < 0 || e.max - e.hp > s.engines[b].max - s.engines[b].hp) ? i : b),
          -1,
        );
        if (at >= 0) s.engines[at].hp = Math.min(s.engines[at].max, s.engines[at].hp + amount);
      } else if (s.stage === 1) s.armor = Math.max(s.armor, 3);
      else s.boss = Math.min(s.stage === 3 ? Math.ceil(s.maxBoss / 2) : s.maxBoss, s.boss + amount);
    },
    foil,
    trap: (i) => void trap(i),
    drainAll: () => s.players.forEach((p) => (p.energy = 0)),
    spendUltimate: (i) => {
      s.players[i].ult = false;
      s.players[i].gave++;
      grow(i, 3);
    },
    flag: (f) => (s.flags[f] = s.turn),
  };
  const runOption = (id: string, option: Option, who: number, votes?: number[]) => {
    const c = { ...s.event!.scene };
    if (who >= 0) {
      c.A = who;
      c.a = playerName(s.players[who]);
    }
    s.event = null;
    const beat: Beat = { kind: 'chosen', id, title: option.title, text: '', who, ...(votes ? { votes } : {}) };
    beats.push(beat);
    beat.text = option.run(tools, c);
    note(beat.text);
    if (who >= 0 && events[id]?.kind === 'offer' && id !== 'core') {
      s.players[who].gave++;
      grow(who, 3);
    }
  };
  const draw = () => {
    while (s.deck.length && !fits(s, s.deck[0])) s.deck.shift();
    const id = s.deck.shift();
    s.nextEvent = s.turn + Math.max(3, s.players.length - 1);
    if (!id) return;
    s.seen.push(id);
    const e = events[id];
    const order = shuffleInPlace(
      s.rng,
      s.players.map((_, i) => i),
    );
    // Traps need someone who can be trapped, wherever there is one.
    const able = (i: number) => +(s.players[i].id === 'widow');
    if (['portal', 'audience'].includes(id)) order.sort((a, b) => able(a) - able(b));
    const [A, B] = order;
    const c: Scene = {
      A,
      B,
      a: playerName(s.players[A]),
      b: playerName(s.players[B]),
      luck: randInt(s.rng, 100),
      final: s.phase === 'final',
      n: s.players.length,
    };
    if (e.kind === 'flash') {
      // The card first, then what it does.
      const beat: Beat = { kind: 'event', id, result: '' };
      beats.push(beat);
      const result = e.run!(tools, c);
      beat.result = `${e.text(c)}\n${result}`;
      note(`${e.title}. ${result}`);
      return;
    }
    s.event = { id, scene: c };
    beats.push({ kind: 'event', id, result: '' });
  };

  // ---- rolling
  const roll = (kind: Kind, at: number, partner = -1) => {
    const by = current(s);
    const p = s.players[by];
    const hit = hitFor(s, kind, by, partner);
    p.boost = 0;
    if (kind === 'power') {
      charge(by, -COST.power);
      p.powers++;
    }
    if (kind === 'ultimate') p.ult = false;
    if (kind === 'combo') {
      charge(by, -COST.combo);
      charge(partner, -COST.partner);
      s.pairs.push(pairKey(p.id, s.players[partner].id));
      p.combos++;
      s.players[partner].combos++;
      quest('duo');
    }
    const dice = d6(hit.dice);
    if (hit.reroll) dice.forEach((d, i) => !d && (dice[i] = d6(1)[0]));
    if (kind === 'attack' && p.id === 'widow') {
      const miss = dice.indexOf(0);
      if (miss >= 0) dice[miss] = d6(1)[0];
    }
    if (p.id === 'witch' && kind !== 'combo' && !p.chaos && dice.filter((d) => !d).length >= 3) {
      p.chaos = true;
      charge(by, 1);
    }
    const name =
      kind === 'attack'
        ? 'Attack'
        : kind === 'power'
          ? HEROES[p.id].power.name
          : kind === 'ultimate'
            ? kits[p.id].ultimate.name
            : combo(p.id, s.players[partner].id).name;
    const r: Roll = {
      kind,
      name,
      by,
      with: partner,
      at,
      dice,
      flat: hit.flat ?? 0,
      big: hit.big ?? 2,
      twin: !!hit.twin,
      pierce: !!hit.pierce,
      smash: false,
      jumps: [],
      first: 0,
    };
    r.first = totalOf(r);
    s.roll = r;
    s.ap--;
    // the parts that don't depend on the dice
    if (hit.block && !s.blocked) {
      s.blocked = 'blocked';
      p.blocks++;
      quest('block');
    }
    if (hit.time) time(hit.time);
    if (kind !== 'attack')
      scene(
        kind === 'ultimate' ? 'ultimate' : kind,
        name,
        kind === 'combo' ? `${playerName(p)} and ${playerName(s.players[partner])}` : playerName(p),
        kind === 'combo' ? [by, partner] : [by],
      );
    beats.push({ kind: 'roll', roll: structuredClone(r), total: r.first });
    if (!s.players.some((_, i) => canJump(s, i))) land();
  };

  const jump = (by: number) => {
    const r = s.roll!;
    const p = s.players[by];
    const before = totalOf(r);
    charge(by, -COST.jump);
    p.jumps++;
    r.jumps.push(by);
    const more = (p.level - 1) * GROW.jump;
    let blocked = false;
    if (p.id === 'cap') {
      blocked = !s.blocked;
      if (blocked) s.blocked = 'blocked';
      r.dice.push(...d6((blocked ? 0 : 2) + more));
    } else if (p.id === 'iron') r.dice.push(...d6(4 + more));
    else if (p.id === 'thor') r.flat += 2 + more;
    else {
      if (p.id === 'hulk') r.smash = r.pierce = true;
      else if (p.id === 'widow') r.dice.forEach((d, i) => !d && (r.dice[i] = d6(1)[0]));
      else {
        const again = { ...r, dice: d6(r.dice.length) };
        if (totalOf(again) > before) r.dice = again.dice;
      }
      r.dice.push(...d6(more));
    }
    const total = totalOf(r);
    p.lifted += total - before;
    beats.push({ kind: 'jump', by, name: kits[p.id].jump.name, roll: structuredClone(r), before, total });
    note(`${playerName(p)} jumped in. ${before === total ? `Still ${total}` : `${before} became ${total}`}.`);
    if (blocked) {
      p.blocks++;
      quest('block');
    }
    quest('help');
    grow(by, 2); // helping fills the ring twice as fast
    // Nobody left who could help: no reason to wait.
    if (!s.players.some((_, i) => canJump(s, i))) land();
  };

  const land = () => {
    const r = s.roll!;
    s.roll = null;
    const p = s.players[r.by];
    const mate = r.with >= 0 ? s.players[r.with] : null;
    const hit = r.kind === 'attack' ? null : hitParts(s, r);
    const total = totalOf(r);
    const stopped = r.pierce ? 0 : Math.min(s.armor, total);
    s.armor -= stopped;
    const through = total - stopped;
    s.dealt += through;
    let amount = 0;
    let plates = 0;
    // Splash is worked out first, while every target is still standing.
    const near = hit?.splash ? others(r.at) : [];
    const final = s.phase === 'final';
    if (final && s.stage === 1 && r.at < 0) {
      plates = Math.min(s.plates, Math.max(r.pierce && through ? 1 : 0, Math.floor(through / need(s))));
      s.plates -= plates;
      amount = plates ? through : 0;
    }
    const where = place(s, r.at);
    const spot: Beat = { kind: 'hit', roll: r, at: r.at, amount: 0, total, stopped, plates };
    beats.push(spot);
    if (!(final && s.stage === 1 && r.at < 0)) amount = hurt(r.at, through, r.by);
    spot.amount = amount;
    const credit = mate ? [p, mate] : [p];
    for (const q of credit) {
      q.damage += Math.round(amount / credit.length);
      q.best = Math.max(q.best, amount);
    }
    if (!amount) p.misses++;
    if (amount === 1) p.ones++;
    if (r.kind === 'attack') charge(r.by, 1);
    const who = mate ? `${playerName(p)} and ${playerName(mate)}` : playerName(p);
    if (plates) note(`${who} broke ${plates === 1 ? 'a plate' : `${plates} plates`} of armour.`);
    else if (final && s.stage === 1) note(`${total} ${total === 1 ? 'hit bounces' : 'hits bounce'} off. You need ${need(s)} in one go.`);
    else if (!(s.phase === 'engines' && !s.engines[r.at].hp) && amount) note(`${who} hit ${where} for ${amount}.`);
    else if (!amount) note(stopped ? `Doom’s armour stopped ${who}.` : `${who} missed.`);
    if (total <= 2 && timelines[s.setup.timeline].mercy) {
      time(1);
      note(`Only ${total}. This Manhattan gives you 1 minute back.`);
    }
    if (hit?.splash)
      for (const at of near) {
        if (s.phase === 'engines' && down(s) >= 2) break;
        const done = hurt(at, hit.splash, r.by);
        if (done) beats.push({ kind: 'spread', at, amount: done, why: 'splash' });
      }
    if (hit?.fuse) s.fuse = { at: r.at, amount: hit.fuse };
    if (hit?.foil) foil(hit.foil);
    if (hit?.boost) s.players[nextUp(s)].boost += hit.boost;
    quest('all', s.players.filter((q) => q.best >= 4).length);
    if (s.quest.id === 'heavy' && through >= s.quest.goal) quest('heavy', through);
    if (!through) say('miss');
    else if (r.jumps.length > 1) say('gang');
    else if (r.kind === 'combo') say('combo');
    else if (through >= 9) say('big');
    if (s.phase !== 'end') for (const i of [r.by, r.with]) if (i >= 0) grow(i, 1);
    advance(r.by);
  };

  // ---- the shield, the armour, the rifts
  const advance = (by: number) => {
    if (s.phase === 'engines' && down(s) >= 2) {
      s.phase = 'final';
      s.stage = 1;
      s.pairs = [];
      s.fuse = null;
      const left = s.engines.find((e) => e.hp)!;
      s.plates = s.maxPlates = tune.plates[s.players.length] + (left.kind === 'armory' ? 1 : 0);
      if (left.kind === 'clock') time(-2);
      if (left.kind === 'siphon') s.players.forEach((p) => (p.energy = 0));
      scene('break', 'Shield down', `He still has the ${engineKinds[left.kind].name}. ${engineKinds[left.kind].used}`, [by]);
      say('armour', true);
      lift(3);
      s.event = { id: 'assemble', scene: { A: by, B: by, a: '', b: '', luck: 0, final: true, n: s.players.length } };
      beats.push({ kind: 'event', id: 'assemble', result: '' });
      return;
    }
    if (s.phase !== 'final') return;
    if (s.stage === 1 && !s.plates) {
      s.stage = 2;
      const n = s.players.length;
      const hp = Math.round(tune.riftBase + tune.rift * n);
      s.rifts = [0, 1].map(() => ({ hp, max: hp }));
      scene('stage', 'His armour is gone', 'He tears open two rifts. Each one costs you a minute every turn.', [by]);
      say('rifts', true);
    }
    if (s.stage === 2 && s.boss <= Math.ceil(s.maxBoss / 2)) {
      s.stage = 3;
      scene('stage', 'The last stage', 'Doom is furious. Finish him together, before he finishes you.', [by]);
      say('last', true);
      returns();
    }
  };
  // Old decisions come back. The scene plays first, then what it does.
  const returns = () => {
    const back = (flag: Flag, title: string, sub: string, effect: () => void) => {
      if (s.flags[flag] === undefined) return;
      note(sub);
      scene('return', title, sub);
      effect();
    };
    const hit = (amount: number) => () => {
      const done = hurt(-1, amount, -1);
      if (done) beats.push({ kind: 'spread', at: -1, amount: done, why: 'event' });
    };
    const hero = s.players.find((q) => q.gave && !q.ult);
    back('bargain', 'Doom collects', 'Remember those 5 minutes? He takes back 6.', () => time(-6));
    back('left', 'An empty ferry', 'It drifts past without a sound. Heroes with energy lose 1.', () =>
      s.players.forEach((_, i) => charge(i, -1)),
    );
    back('pigeon', 'Your ruler returns', 'The pigeon is here for its taxes. You lose 3 minutes.', () => time(-3));
    back('refused', 'You owe him nothing', 'You turned down his deal, so he has nothing on you. +2 minutes.', () => time(2));
    back('quiet', 'The quiet city speaks up', 'They jam Doom’s signal. His next 2 plans fail.', () => foil(2));
    back('loud', 'The loud city sings', 'It’s the wrong song, but it hits Doom for 6.', hit(6));
    back('ferry', 'The ferry comes back', 'Two hundred angry commuters hit Doom for 8.', hit(8));
    back('variant', 'The other you is back', 'They kept their promise. 8 damage.', hit(8));
    back('santa', 'He found you', 'A red sleigh drops out of the clouds and hits Doom for 12.', hit(12));
    if (hero)
      back('sacrifice', 'The core remembers', `${playerName(hero)} held it together. Their Ultimate is back.`, () => {
        hero.ult = true;
      });
  };

  // ---- everyone rolls
  const gather = (why: Together['why'], target: number) => {
    // The hero whose turn it is goes last, so the finish is theirs.
    const n = s.players.length;
    const order = s.players.map((_, k) => (current(s) + 1 + k) % n);
    s.together = { why, need: target, total: 0, order, rolls: [] };
  };
  const join = (by: number, grade: number) => {
    const t = s.together!;
    const p = s.players[by];
    const dice = d6(poolOf(s, by, t.why) + grade);
    const sum = dice.reduce((a, b) => a + b, 0);
    p.energy = 0;
    if (p.ult) p.ult = false;
    p.joined += sum;
    if (t.total < t.need && t.total + sum >= t.need) s.closer = by;
    t.total += sum;
    t.rolls.push({ by, dice, sum, grade });
    beats.push({ kind: 'join', by, dice, sum, total: t.total, need: t.need, grade });
    if (t.rolls.length < s.players.length) return;
    s.together = null;
    const ok = t.total >= t.need;
    if (t.why === 'push') {
      s.pushes++;
      if (ok) {
        s.boss = 0;
        return end(true, by);
      }
      s.boss = Math.max(floorOf(s), s.boss - t.total);
      s.ap = 0;
      note(`${t.need - t.total} short. Doom has ${s.boss} left.`);
      scene('stage', 'Not enough', `${t.need - t.total} short. Doom has ${s.boss} left, and nobody has energy.`);
      say('short', true);
      return;
    }
    if (!ok) {
      note(`${t.need - t.total} short.`);
      return end(false, by);
    }
    s.stood = true;
    const back = Math.max(3, Math.round(s.players.length * 1.1));
    s.limit = Math.max(s.limit, back); // a short game can win back more than it started with
    s.clock = s.limit - back;
    note(`You survived midnight. ${back} minutes left.`);
    scene('saved', 'Still standing', `Midnight comes, and you don’t move. ${back} more minutes.`, []);
    say('stood', true);
  };
  const end = (heroes: boolean, by: number) => {
    s.phase = 'end';
    s.winner = heroes ? 'heroes' : 'doom';
    s.ap = 0;
    scene(
      heroes ? 'win' : 'loss',
      heroes ? 'Doom falls' : 'Midnight',
      heroes
        ? `${minutesLeft(s)} ${minutesLeft(s) === 1 ? 'minute' : 'minutes'} to spare.`
        : s.phase === 'end' && s.stage
          ? `Doom had ${s.boss} health left.`
          : 'His shield never fell.',
      heroes ? s.players.map((_, i) => i) : [by],
    );
    say(heroes ? 'beaten' : 'wins', true);
  };

  // ---- Doom's half of the turn
  const finishTurn = () => {
    const me = current(s);
    if (s.fuse) {
      const f = s.fuse;
      s.fuse = null;
      if (s.stage !== 1 && validTarget(s, f.at)) {
        const done = hurt(f.at, f.amount, me);
        s.players[me].damage += done;
        if (done) beats.push({ kind: 'spread', at: f.at, amount: done, why: 'fuse' });
        advance(me);
        if (s.event) return; // the shield just broke. Pick this up after the vote
      }
    }
    if (s.plan === 'beam' && !s.blocked && s.dealt >= BEAM) s.blocked = 'broken';
    const plan = s.plan;
    const result: Outcome = s.blocked || 'won';
    const minutes = tick(s) + planMinutes(s);
    let text = '';
    if (result === 'won') {
      if (plan === 'armor') s.armor = 3;
      if (plan === 'drain') s.players.forEach((p, i) => p.energy >= 2 && charge(i, -1));
      if (plan === 'repair') tools.heal(5);
      if (plan === 'trap') trap(s.victim);
      text = {
        rush: 'Doom takes an extra minute.',
        surge: 'Doom takes 2 extra minutes.',
        armor: 'The next 3 hits will do nothing.',
        drain: 'Heroes with 2 or more energy lose 1.',
        trap: `${s.victim >= 0 ? playerName(s.players[s.victim]) : 'Nobody'} is trapped.`,
        repair: 'Doom’s side repairs 5.',
        beam: 'The beam takes 4 extra minutes.',
      }[plan];
    } else
      text =
        result === 'blocked'
          ? `${plans[plan].name} blocked.`
          : result === 'broken'
            ? 'You broke the beam.'
            : `${plans[plan].name} fails.`;
    s.clock = Math.min(s.limit, s.clock + minutes);
    s.closest = Math.min(s.closest, minutesLeft(s));
    beats.push({ kind: 'doom', plan, result, text, minutes, who: result === 'won' && plan === 'trap' ? s.victim : -1 });
    note(`${text} −${minutes} min.`);
    if (result === 'won' && (plan === 'trap' || plan === 'beam')) say(plan);
    else if (result === 'broken') say('broken');
    else if (result === 'blocked') say('block');
    s.players.forEach((p, i) => i === me && (p.trapped = false));
    s.players[me].chaos = false;
    if (s.players[me].id === 'cap') s.players[nextUp(s)].boost += 2;
    if (s.clock >= s.limit) {
      if (s.stood) return end(false, me);
      gather('stand', standNeed(s));
      s.ap = -1; // the turn moves on once everyone has rolled
      scene('stand', 'Midnight', `One last roll, all together. You need ${s.together!.need}.`);
      say('midnight', true);
      return;
    }
    beginTurn();
  };
  const beginTurn = () => {
    s.turn++;
    const p = currentPlayer(s);
    s.ap = p.trapped ? 1 : 2;
    s.dealt = 0;
    s.blocked = '';
    s.plan = nextPlan(s);
    if (s.foil) {
      s.foil--;
      s.blocked = 'frozen';
    }
    beats.push({ kind: 'turn', by: current(s) });
    const left = minutesLeft(s) / s.limit;
    if (left <= 0.5 && s.said.half === undefined) say('half');
    if (left <= 0.25 && s.said.late === undefined) say('late');
    if (s.turn >= s.nextEvent) draw();
  };

  // ---- go
  if (x.do === 'attack' || x.do === 'power' || x.do === 'ultimate') roll(x.do, x.at);
  else if (x.do === 'combo') roll('combo', x.at, x.with);
  else if (x.do === 'jump') jump(x.by);
  else if (x.do === 'land') land();
  else if (x.do === 'join') join(x.by, x.grade);
  else if (x.do === 'push') {
    gather('push', s.boss);
    scene('stand', 'Avengers, assemble', `Everyone rolls. You need ${s.boss}.`);
  } else if (x.do === 'block') {
    const me = current(s);
    s.blocked = 'blocked';
    s.ap--;
    s.players[me].blocks++;
    note(`${playerName(s.players[me])} blocked ${plans[s.plan].name}.`);
    beats.push({ kind: 'block', by: me, who: -1, text: `${plans[s.plan].name} blocked` });
    quest('block');
    grow(me, 1);
  } else if (x.do === 'free') {
    charge(x.by, -COST.free);
    s.players[x.by].freed++;
    s.players[x.who].trapped = false;
    if (x.who === current(s)) s.ap++;
    note(`${playerName(s.players[x.by])} freed ${playerName(s.players[x.who])}.`);
    beats.push({ kind: 'free', by: x.by, who: x.who, text: s.recap });
    grow(x.by, 2);
  } else if (x.do === 'pick') {
    const e = eventOf(s)!;
    const id = s.event!.id;
    runOption(id, x.option < 0 ? e.nobody! : e.options![x.option], x.who, x.votes);
    advance(current(s));
  }
  // Carry on until someone has a decision to make.
  while (s.phase !== 'end' && !waiting(s) && s.ap < 1) {
    if (s.ap < 0) beginTurn();
    else finishTurn();
  }
  return beats;
}

/** The fixed extras of a roll that has already been thrown. */
function hitParts(s: Party, r: Roll): Hit {
  const p = s.players[r.by];
  if (r.kind === 'combo') return combo(p.id, s.players[r.with].id);
  return r.kind === 'power' ? kits[p.id].power : kits[p.id].ultimate;
}

function nextPlan(s: Party): Plan {
  const w = { ...moods[s.mood].weights };
  const last = s.plan;
  const left = minutesLeft(s);
  w[last] = Math.ceil(w[last] / 3); // rarely the same trick twice
  if (s.turn < 2) w.beam = w.surge = 0;
  if (s.turn < 3) w.trap = 0;
  if (s.phase === 'final') {
    w.surge += 1;
    w.beam += s.stage === 3 ? 3 : 1;
    if (s.stage === 1) w.repair = 0;
  }
  // One plan alone should never strike midnight.
  const spare = left - tick(s);
  if (spare <= 4) w.beam = 0;
  if (spare <= 2) w.surge = 0;
  if (s.players.filter((p) => p.energy >= 2).length < 2) w.drain = 0;
  const damaged = s.phase === 'engines' ? s.engines.some((e) => e.hp && e.hp < e.max) : s.boss < s.maxBoss;
  if (!damaged) w.repair = 0;
  const free = s.players.map((p, i) => ({ p, i })).filter(({ p, i }) => !p.trapped && p.id !== 'widow' && i !== current(s));
  if (!free.length) w.trap = 0;
  const all = (Object.keys(w) as Plan[]).flatMap((k) => Array<Plan>(w[k]).fill(k));
  const plan = all[randInt(s.rng, all.length)];
  s.victim = plan === 'trap' ? free[randInt(s.rng, free.length)].i : -1;
  return plan;
}
