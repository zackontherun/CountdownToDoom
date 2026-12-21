// Party plays on a smaller board. No changes to the Classic config or saved games.
import { ENGINE_SITES, HEROES, HERO_IDS, LOCATIONS } from './data';
import { DIE_FACES } from './config';
import { randInt, seedRng, shuffleInPlace, type RngState } from './rng';
import type { HeroId, LocId } from './types';

export type Seat = { id: HeroId; name: string };
type Player = Seat & {
  link: boolean;
  ready: boolean;
  damage: number;
  best: number;
  assists: number;
  powers: number;
  misses: number;
  kills: number;
};
type Reward = 'time' | 'charge' | 'short';
type Engine = { loc: LocId; hp: number; max: number; reward: Reward };
export type Plan = 'rush' | 'armor' | 'drain' | 'surge';
export type Move = 'strike' | 'power' | 'assist' | 'rewind' | 'salvo';
export interface Party {
  version: 1;
  rng: RngState;
  players: Player[];
  engines: Engine[];
  phase: 'engines' | 'vote' | 'final' | 'end';
  winner: 'heroes' | 'doom' | null;
  boss: number;
  maxBoss: number;
  clock: number;
  limit: number;
  turn: number;
  ap: number;
  plan: Plan;
  countered: boolean;
  bonus: number;
  passDice: number;
  armor: number;
  log: string[];
  last: string;
  // Short, persistent feedback after the animation has faded.
  recap?: string;
  vote: 'salvo' | 'rewind' | null;
}
export type Beat =
  | { kind: 'dice'; dice: number[]; hits: number; title: string }
  | { kind: 'impact'; amount: number; target: number }
  | {
      kind: 'scene';
      theme: 'break' | 'win' | 'loss' | 'destroy' | 'team' | 'doom' | 'power' | 'rally';
      title: string;
      sub: string;
    };

export const currentPlayer = (s: Party) => s.players[s.turn % s.players.length];
export const nextPlayer = (s: Party) => s.players[(s.turn + 1) % s.players.length];
export const round = (s: Party) => Math.floor(s.turn / s.players.length) + 1;
export const playerName = (p: Seat) => p.name || HEROES[p.id].name;
export const down = (s: Party) => s.engines.filter((e) => !e.hp).length;
export const rewind = (s: Party) => Math.min(s.clock, Math.ceil(s.players.length / 2));
export const salvo = (s: Party) => s.players.length * 2 + 1;
export const rewards: Record<Reward, string> = {
  time: 'Gain 2 min',
  charge: '+4 dice next roll',
  short: 'Easiest target',
};
export const plans = {
  rush: { name: 'Accelerate', effect: '+1 extra tick' },
  surge: { name: 'Time surge', effect: '+2 extra ticks' },
  armor: { name: 'Reinforce', effect: 'Absorb 3 hits next turn' },
  drain: { name: 'Power drain', effect: 'Next roll loses 2 dice' },
};
export const ticks = (s: Party) => 1 + (s.countered ? 0 : s.plan === 'rush' ? 1 : s.plan === 'surge' ? 2 : 0);
export function createParty(entries: Seat[], seed: number): Party {
  if (
    entries.length < 2 ||
    entries.length > HERO_IDS.length ||
    entries.some((p) => !HERO_IDS.includes(p.id)) ||
    new Set(entries.map((p) => p.id)).size !== entries.length
  )
    throw Error('Choose 2 to 6 different heroes');
  const rng = seedRng(seed);
  const sites = shuffleInPlace(rng, [...ENGINE_SITES]);
  const options = shuffleInPlace<Reward>(rng, ['charge', 'time', 'short']);
  const n = entries.length;
  const engines = options.map((reward, i) => {
    const hp = 7 * n + (reward === 'short' ? -2 : reward === 'charge' ? 1 : 4);
    return { loc: sites[i], hp, max: hp, reward };
  });
  const players = entries.map((p) => ({
    id: p.id,
    name: p.name.trim().slice(0, 16),
    link: true,
    ready: true,
    damage: 0,
    best: 0,
    assists: 0,
    powers: 0,
    misses: 0,
    kills: 0,
  }));
  const maxBoss = 14 * n + 3;
  return {
    version: 1,
    players,
    engines,
    rng,
    phase: 'engines',
    boss: maxBoss,
    maxBoss,
    clock: 0,
    limit: 5 * n + 1,
    turn: 0,
    ap: 2,
    plan: 'rush',
    countered: false,
    bonus: 0,
    passDice: 0,
    armor: 0,
    winner: null,
    last: '',
    vote: null,
    log: [],
  };
}

// A signature can be used once on each side of the shield break. Values shown in the UI
// and applied to the roll come from the same definition.
export function powerInfo(id: HeroId, final: boolean) {
  const extra = final ? 2 : 0;
  const profile = {
    cap: { dice: 6, detail: 'Give the next player 2 dice' },
    iron: { dice: 8, detail: 'Maximum firepower' },
    thor: { dice: 5, detail: 'Add 2 hits' },
    hulk: { dice: 6, detail: 'Double hits count as 3' },
    widow: { dice: 5, detail: 'Reroll all blanks once' },
    witch: { dice: 5, detail: 'Get 1 min back' },
  }[id];
  return { ...profile, dice: profile.dice + extra };
}
export const diceCount = (s: Party, power: boolean) =>
  Math.max(1, s.bonus + (power ? powerInfo(currentPlayer(s).id, s.phase === 'final').dice : 4));
function nextPlan(s: Party): Plan {
  const choices: Plan[] =
    s.phase === 'final' ? ['surge', 'armor', 'rush', 'drain', 'surge'] : ['armor', 'rush', 'drain', 'rush'];
  return choices[randInt(s.rng, choices.length)];
}
export function canPlay(s: Party, a: Move, target: number) {
  if (s.phase === 'end') return false;
  if (s.phase === 'vote') return a === 'salvo' || (a === 'rewind' && rewind(s) > 0);
  if (a === 'assist') return currentPlayer(s).link && !s.countered;
  if (a !== 'strike' && a !== 'power') return false;
  if (a === 'power' && !currentPlayer(s).ready) return false;
  return s.phase === 'final' ? target === -1 : !!s.engines[target]?.hp;
}
export function playParty(s: Party, a: Move, target: number): Beat[] {
  if (!canPlay(s, a, target)) throw Error('Unavailable party action');
  const beats: Beat[] = [];
  const p = currentPlayer(s);
  const who = playerName(p);
  const record = (line: string) => {
    s.log.unshift(line);
    s.log.length = Math.min(30, s.log.length);
  };
  const scene = (theme: Extract<Beat, { kind: 'scene' }>['theme'], title: string, sub: string) =>
    beats.push({ kind: 'scene', theme, title, sub });
  const end = (heroes: boolean) => {
    s.phase = 'end';
    s.winner = heroes ? 'heroes' : 'doom';
    scene(
      heroes ? 'win' : 'loss',
      heroes ? 'Manhattan survives' : 'Doomsday',
      heroes
        ? `${who} lands the final blow with ${s.limit - s.clock} minute${s.limit - s.clock === 1 ? '' : 's'} left.`
        : `The clock struck midnight. Doom had ${s.boss} HP left.`,
    );
  };
  if (a === 'salvo' || a === 'rewind') {
    s.vote = a;
    s.phase = 'final';
    s.players.forEach((h) => (h.ready = h.link = true));
    const amount = a === 'salvo' ? salvo(s) : rewind(s);
    if (a === 'salvo') s.boss -= amount;
    else s.clock -= amount;
    s.last =
      a === 'salvo'
        ? `Team strike dealt ${amount} damage.`
        : `The team won back ${amount} minute${amount === 1 ? '' : 's'}.`;
    s.recap = s.last;
    record(s.last);
    scene('rally', 'Assemble!', s.last + ' All ultimate powers ready.');
    // Breaking the shield on the second action postpones the counter until after the vote.
    if (s.ap) return beats;
  } else if (a === 'assist') {
    s.countered = true;
    p.assists++;
    p.link = false;
    s.passDice += 2;
    s.ap--;
    s.last = `${who} blocked ${plans[s.plan].name}. ${playerName(nextPlayer(s))} gets +2 dice.`;
    s.recap = `${who} blocked Doom. ${playerName(nextPlayer(s))} gets +2 dice.`;
    record(s.last);
    scene('team', 'Team up', s.last);
  } else {
    const special = a === 'power';
    const fin = s.phase === 'final';
    const name = special ? HEROES[p.id].power.name : 'Attack';
    if (special) {
      p.powers++;
      p.ready = false;
      scene('power', name, fin ? HEROES[p.id].levels[1].title : who);
    }
    const roll = () => DIE_FACES[randInt(s.rng, DIE_FACES.length)];
    const dice: number[] = Array.from({ length: diceCount(s, special) }, roll);
    s.bonus = 0;
    let flat = 0;
    if (special) {
      if (p.id === 'widow')
        dice.forEach((d, i) => {
          if (!d) dice[i] = roll();
        });
      if (p.id === 'hulk')
        dice.forEach((d, i) => {
          if (d === 2) dice[i] = 3;
        });
      if (p.id === 'thor') flat = 2;
      if (p.id === 'cap') s.passDice += 2;
      if (p.id === 'witch') s.clock = Math.max(0, s.clock - 1);
    }
    const raw = dice.reduce((v, d) => v + d, 0) + flat;
    const stopped = Math.min(s.armor || 0, raw);
    s.armor = (s.armor || 0) - stopped;
    const hits = raw - stopped;
    beats.push({
      kind: 'dice',
      dice,
      hits,
      title: name + (flat ? ' · +2 hits' : '') + (stopped ? ` · ${stopped} blocked` : ''),
    });
    const t = s.engines[target];
    const amount = Math.min(hits, fin ? s.boss : t.hp);
    if (fin) s.boss -= amount;
    else t.hp -= amount;
    p.damage += amount;
    p.best = Math.max(p.best, amount);
    if (!amount) p.misses++;
    s.ap--;
    beats.push({ kind: 'impact', target, amount });
    const place = fin ? 'Doom' : LOCATIONS[t.loc].name;
    s.last = `${who} dealt ${amount} damage to ${place}.`;
    s.recap = amount
      ? `${who} hit ${place} for ${amount}. ${fin ? s.boss : t.hp} health left.`
      : stopped
        ? `Doom blocked ${who}’s attack.`
        : `${who} missed. No damage.`;
    record(s.last);
    if (fin && !s.boss) {
      end(true);
      return beats;
    }
    if (!fin && t.hp === 0) {
      p.kills++;
      if (t.reward === 'time') s.clock = Math.max(0, s.clock - 2);
      if (t.reward === 'charge') s.bonus += 4;
      const reward = t.reward === 'short' ? '' : ` · ${rewards[t.reward]}`;
      s.last = `${who} destroyed the ${place} engine${reward}.`;
      s.recap = s.last;
      record(s.last);
      if (down(s) === 2) {
        s.phase = 'vote';
        scene('break', 'Shield shattered', s.last);
        return beats;
      }
      scene('destroy', 'Engine down', s.last);
    }
  }
  if (s.ap === 0) {
    const total = ticks(s);
    const threat = plans[s.plan];
    s.clock = Math.min(s.limit, s.clock + total);
    s.armor = !s.countered && s.plan === 'armor' ? 3 : 0;
    s.bonus += s.passDice - (!s.countered && s.plan === 'drain' ? 2 : 0);
    const response = s.countered ? 'Plan blocked' : threat.name;
    const note = `−${total} min${s.armor ? ' · 3 hits shielded' : !s.countered && s.plan === 'drain' ? ' · −2 dice next roll' : ''}`;
    record(`${response} · ${note}`);
    if (s.clock === s.limit) {
      end(false);
      return beats;
    }
    scene('doom', response, `${note} • ${playerName(nextPlayer(s))} goes next`);
    s.turn++;
    s.ap = 2;
    s.countered = false;
    s.passDice = 0;
    s.plan = nextPlan(s);
  }
  return beats;
}
