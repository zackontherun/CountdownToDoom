// The rules. Pure and deterministic: (state, action) -> mutated state + events.
// The UI and the bots both go through checkAction/applyAction, so the renderer
// never re-derives a rule.

import { DEFAULT_CONFIG, DIE_FACES, type Config } from './config';
import {
  CIVILIAN_SITES, ENGINE_SITES, GAMBITS, GAMBIT_IDS, HEROES, INITIAL_TRACK, LOCATIONS, LOC_IDS, ORDERS,
} from './data';
import { randInt, seedRng, shuffleInPlace } from './rng';
import type {
  Action, EngineState, GameEvent, GameState, GambitId, HeroId, HeroState, LocId, OrderAction, OrderId, Seat,
} from './types';

// ---------------- config ----------------
let CURRENT: Config = { ...DEFAULT_CONFIG };
export function cfg(): Config {
  return CURRENT;
}
export function setConfig(patch: Partial<Config>): void {
  CURRENT = { ...DEFAULT_CONFIG, ...patch };
}
export function resetConfig(): void {
  CURRENT = { ...DEFAULT_CONFIG };
}

// ---------------- geometry ----------------
export const DIST: Record<LocId, Record<LocId, number>> = (() => {
  const out = {} as Record<LocId, Record<LocId, number>>;
  for (const from of LOC_IDS) {
    const d = {} as Record<LocId, number>;
    for (const l of LOC_IDS) d[l] = 99;
    d[from] = 0;
    const q: LocId[] = [from];
    while (q.length) {
      const cur = q.shift()!;
      for (const n of LOCATIONS[cur].adj) {
        if (d[n] > d[cur] + 1) {
          d[n] = d[cur] + 1;
          q.push(n);
        }
      }
    }
    out[from] = d;
  }
  return out;
})();

export function adjacent(a: LocId, b: LocId): boolean {
  return LOCATIONS[a].adj.includes(b);
}

// ---------------- queries ----------------
export function heroById(s: GameState, id: HeroId): HeroState {
  const h = s.heroes.find((x) => x.id === id);
  if (!h) throw new Error(`hero ${id} not in game`);
  return h;
}
export function activeHero(s: GameState): HeroState | null {
  return s.turn ? heroById(s, s.turn.hero) : null;
}
export function onlineEngines(s: GameState): EngineState[] {
  return s.engines.filter((e) => !e.destroyed);
}
export function engineAt(s: GameState, loc: LocId): EngineState | undefined {
  return s.engines.find((e) => !e.destroyed && e.loc === loc);
}
export function heroesAt(s: GameState, loc: LocId): HeroState[] {
  return s.heroes.filter((h) => h.loc === loc);
}
export function totalBots(s: GameState): number {
  let n = 0;
  for (const l of LOC_IDS) n += s.bots[l];
  return n;
}
export function botSupplyLeft(s: GameState): number {
  return cfg().botSupply - totalBots(s);
}
export function guarded(s: GameState, loc: LocId): boolean {
  return s.bots[loc] > 0;
}
export function orderCost(s: GameState, order: OrderId): number {
  return s.doom.track.indexOf(order) + 1;
}
export function doomAttackDice(s: GameState): number {
  return cfg().doomDice + (s.doom.unbound ? cfg().unboundDiceBonus : 0) + (s.doom.rise ?? 0) * cfg().doomRiseDice;
}
export function doomBoltDice(s: GameState): number {
  return cfg().boltDice + (s.doom.unbound ? cfg().unboundDiceBonus : 0) + (s.doom.rise ?? 0) * cfg().doomRiseDice;
}
export function doomIncome(s: GameState): number {
  return cfg().energyIncome[s.numHeroes] + (s.doom.unbound ? cfg().unboundIncomeBonus : 0) + (s.doom.rise ?? 0) * cfg().doomRiseIncome;
}
export function clockTickAmount(s: GameState): number {
  return cfg().clockBase + onlineEngines(s).length * cfg().clockPerEngine;
}
/** A hero's stat at their current level (Level 2 and 3 can replace base stats). */
export function heroStat(h: { id: HeroId; level?: number }, stat: 'fight' | 'thwart' | 'move'): number {
  const def = HEROES[h.id];
  let v = stat === 'move' ? (cfg().heroMove[h.id] ?? def.move) : def[stat];
  const lv = h.level ?? 1;
  for (let i = 0; i < lv - 1; i++) {
    const L = def.levels[i];
    if (L[stat] !== undefined) v = L[stat]!;
  }
  return v;
}
export function levelTitle(h: { id: HeroId; level?: number }): string {
  const lv = h.level ?? 1;
  return lv === 1 ? HEROES[h.id].name : HEROES[h.id].levels[lv - 2].title;
}
export function raging(h: HeroState): boolean {
  return h.id === 'hulk' && (h.level === 3 || h.hp * 2 <= h.maxHp);
}
export function heroFightDice(s: GameState, h: HeroState): number {
  let n = heroStat(h, 'fight');
  if (h.id !== 'cap' && s.heroes.some((o) => o.id === 'cap' && o.loc === h.loc)) n += 1;
  if (raging(h)) n += 1;
  if (s.turn && s.turn.hero === h.id) n += s.turn.boost;
  return n;
}
export function heroThwartDice(s: GameState, h: HeroState, extra = 0): number {
  let n = heroStat(h, 'thwart') + extra;
  if (h.id !== 'cap' && s.heroes.some((o) => o.id === 'cap' && o.loc === h.loc)) n += 1;
  if (s.turn && s.turn.hero === h.id) n += s.turn.boost;
  return n;
}
export function heroPowerDice(s: GameState, h: HeroState): number {
  const boost = s.turn && s.turn.hero === h.id ? s.turn.boost : 0;
  switch (h.id) {
    case 'cap':
      return (h.level === 3 ? 6 : 4) + boost;
    case 'iron':
      return (h.level === 3 ? 7 : 5) + boost;
    case 'hulk':
      return (h.level === 3 ? 6 : 5) + (raging(h) ? 1 : 0) + boost;
    case 'widow':
      return heroStat(h, 'thwart') + (h.level === 3 ? 3 : cfg().infiltrateBonus) + boost;
    default:
      return 0;
  }
}
export function canMoveTo(s: GameState, h: HeroState, to: LocId): boolean {
  if (to === h.loc) return false;
  if (h.loc === 'AT') return true;
  return DIST[h.loc][to] <= moveRange(h);
}
export function moveTargets(s: GameState, h: HeroState): LocId[] {
  return LOC_IDS.filter((l) => canMoveTo(s, h, l));
}
export function hasFreeMove(h: { id: HeroId }): boolean {
  return cfg().freeMoveHeroes.includes(h.id);
}
export function moveRange(h: { id: HeroId; level?: number }): number {
  return heroStat(h, 'move');
}
export function moveCost(s: GameState, h: HeroState): number {
  if (hasFreeMove(h) && s.turn && s.turn.hero === h.id && !s.turn.freeMoveUsed) return 0;
  return 1;
}

// ---------------- creation ----------------
export interface NewGameOpts {
  seed: number;
  heroes: HeroId[];
  seats?: { doom: Seat; heroes?: Partial<Record<HeroId, Seat>> };
  clockMax?: number;
}

function emptyLocRecord(): Record<LocId, number> {
  const r = {} as Record<LocId, number>;
  for (const l of LOC_IDS) r[l] = 0;
  return r;
}

export function createGame(opts: NewGameOpts): GameState {
  const c = cfg();
  if (opts.heroes.length !== 4 && opts.heroes.length !== 5) throw new Error('Pick 4 or 5 heroes');
  if (new Set(opts.heroes).size !== opts.heroes.length) throw new Error('Heroes must be different');
  const n = opts.heroes.length as 4 | 5;
  const rng = seedRng(opts.seed);
  const deck: GambitId[] = [];
  for (const g of GAMBIT_IDS) for (let i = 0; i < GAMBITS[g].count; i++) deck.push(g);
  shuffleInPlace(rng, deck);
  const bots = emptyLocRecord();
  bots.EMB = c.startBotsAtBase;
  const civilians = emptyLocRecord();
  for (const l of CIVILIAN_SITES) civilians[l] = 1;
  const heroSeats: Partial<Record<HeroId, Seat>> = {};
  for (const id of opts.heroes) heroSeats[id] = opts.seats?.heroes?.[id] ?? 'human';
  const ordersUsed = {} as Record<OrderId, number>;
  for (const o of INITIAL_TRACK) ordersUsed[o] = 0;
  return {
    version: 1,
    seed: opts.seed,
    rng,
    numHeroes: n,
    seats: { doom: opts.seats?.doom ?? 'human', heroes: heroSeats },
    heroes: opts.heroes.map((id) => ({
      id, loc: 'AT', hp: HEROES[id].hp, maxHp: HEROES[id].hp, acted: false,
      xp: 0, level: 1, kos: 0, dmgDoom: 0, dmgEngines: 0, botsDestroyed: 0, rescued: 0,
    })),
    doom: {
      loc: 'EMB', hp: c.doomHp[n], maxHp: c.doomHp[n], energy: c.startEnergy,
      track: [...INITIAL_TRACK], hand: [], deck, discard: [], unbound: false, rise: 0,
    },
    engines: [],
    bots,
    civilians,
    gambits: [],
    clock: 0,
    clockMax: opts.clockMax ?? c.clockMax,
    resolve: c.startResolve,
    round: 0,
    phase: 'setupEngines',
    turn: null,
    plotDone: false,
    winner: null,
    winReason: '',
    stats: {
      civiliansCaptured: 0, civiliansRescued: 0, engineDestroyedRounds: [], unboundRound: 0,
      clockFrom: { tick: 0, ko: 0, capture: 0, accelerate: 0 },
      ordersUsed, gambitsTriggered: 0, gambitsDisarmed: 0, doomPasses: 0, levelUps: [],
    },
    actionCount: 0,
    log: [],
  };
}

// ---------------- who acts ----------------
export type Actor = { kind: 'doom' } | { kind: 'team' } | { kind: 'hero'; hero: HeroId } | { kind: 'none' };
export function nextActor(s: GameState): Actor {
  switch (s.phase) {
    case 'setupEngines':
    case 'plot':
    case 'doomTurn':
      return { kind: 'doom' };
    case 'chooseHero':
      return { kind: 'team' };
    case 'heroTurn':
      return { kind: 'hero', hero: s.turn!.hero };
    default:
      return { kind: 'none' };
  }
}

// ---------------- validation ----------------
export function checkAction(s: GameState, a: Action): string | null {
  const c = cfg();
  if (s.phase === 'gameOver') return 'The game is over.';
  switch (a.type) {
    case 'placeEngines': {
      if (s.phase !== 'setupEngines') return 'Not setting up.';
      if (!Array.isArray(a.locs) || a.locs.length !== 3) return 'Choose exactly 3 Engine sites.';
      if (new Set(a.locs).size !== 3) return 'Engine sites must be different.';
      for (const l of a.locs) if (!ENGINE_SITES.includes(l)) return `${l} is not an Engine site.`;
      return null;
    }
    case 'plot': {
      if (s.phase !== 'plot') return 'Not the plot phase.';
      if (a.placements.length > c.gambitPlacePerRound) return `Place at most ${c.gambitPlacePerRound} Gambits.`;
      const hand = [...s.doom.hand];
      const used = new Set<LocId>();
      for (const p of a.placements) {
        const i = hand.indexOf(p.card);
        if (i < 0) return 'That Gambit is not in hand.';
        hand.splice(i, 1);
        if (!LOCATIONS[p.loc]) return 'Unknown location.';
        if (p.loc === 'AT') return 'No Gambits at Avengers Tower.';
        if (used.has(p.loc) || s.gambits.some((g) => g.loc === p.loc)) return 'One Gambit per location.';
        if (heroesAt(s, p.loc).length) return 'Not where a hero stands.';
        used.add(p.loc);
      }
      return null;
    }
    case 'chooseHero': {
      if (s.phase !== 'chooseHero') return 'Not choosing a hero.';
      const h = s.heroes.find((x) => x.id === a.hero);
      if (!h) return 'Hero not in game.';
      if (h.acted) return 'That hero already acted this round.';
      return null;
    }
    case 'endTurn':
      return s.phase === 'heroTurn' ? null : 'Not a hero turn.';
    case 'move':
    case 'fight':
    case 'sabotage':
    case 'rescue':
    case 'recover':
    case 'power':
    case 'resolve':
      return checkHeroAction(s, a);
    case 'order':
      return checkOrder(s, a);
    case 'doomPass':
      return s.phase === 'doomTurn' ? null : "Not Doom's turn.";
  }
  return 'Unknown action.';
}

function checkHeroAction(s: GameState, a: Action): string | null {
  const c = cfg();
  if (s.phase !== 'heroTurn' || !s.turn) return 'Not a hero turn.';
  const t = s.turn;
  const h = heroById(s, t.hero);
  const needAP = (n: number) => (t.ap >= n ? null : 'Not enough actions left.');
  switch (a.type) {
    case 'move': {
      if (!LOCATIONS[a.to]) return 'Unknown location.';
      if (!canMoveTo(s, h, a.to)) return 'Out of reach.';
      return needAP(moveCost(s, h));
    }
    case 'fight': {
      const e = needAP(1);
      if (e) return e;
      if (a.loc !== h.loc && !(h.id === 'iron' && adjacent(h.loc, a.loc))) return 'Target out of range.';
      if (a.target === 'bots') return s.bots[a.loc] > 0 ? null : 'No Doombots there.';
      if (a.target === 'doom') {
        if (s.doom.loc !== a.loc) return 'Doom is not there.';
        if (!s.doom.unbound) return "Doom's Force Field is up. Destroy 2 Engines first.";
        if (guarded(s, a.loc)) return 'Doombots guard Doom. Fight them first.';
        return null;
      }
      return 'Bad target.';
    }
    case 'sabotage': {
      const e = needAP(1);
      if (e) return e;
      if (!engineAt(s, h.loc)) return 'No working Engine here.';
      if (guarded(s, h.loc)) return 'Doombots guard this Engine. Fight them first.';
      return null;
    }
    case 'rescue': {
      const e = needAP(1);
      if (e) return e;
      if (s.civilians[h.loc] <= 0) return 'No civilians here.';
      if (guarded(s, h.loc)) return 'Doombots guard the civilians. Fight them first.';
      return null;
    }
    case 'recover': {
      const e = needAP(1);
      if (e) return e;
      return h.hp < h.maxHp ? null : 'Already at full health.';
    }
    case 'power': {
      if (t.powerUsed) return 'Power already used this turn.';
      if (s.resolve < c.powerResolveCost) return `Powers cost ${c.powerResolveCost} Resolve. Rescue civilians to earn more.`;
      const e = needAP(HEROES[h.id].power.cost);
      if (e) return e;
      return checkPower(s, h, a);
    }
    case 'resolve': {
      if (a.spend === 'boost') {
        if (t.boost > 0) return 'Boost already active.';
        return s.resolve >= c.boostCost ? null : 'Not enough Resolve.';
      }
      if (a.spend === 'secondWind') {
        if (t.secondWindUsed) return 'Second Wind already used this turn.';
        return s.resolve >= c.secondWindCost ? null : 'Not enough Resolve.';
      }
      if (a.spend === 'assemble') {
        if (s.resolve < c.assembleCost) return 'Not enough Resolve.';
        if (!s.heroes.some((o) => o.id !== h.id && o.loc !== h.loc)) return 'Everyone is already here.';
        return null;
      }
      return 'Bad spend.';
    }
  }
  return 'Unknown action.';
}

function checkPower(s: GameState, h: HeroState, a: Extract<Action, { type: 'power' }>): string | null {
  const loc = h.loc;
  switch (h.id) {
    case 'cap': {
      const any = s.bots[loc] > 0 || LOCATIONS[loc].adj.some((l) => s.bots[l] > 0);
      const doomInRange = s.doom.unbound && (s.doom.loc === loc || adjacent(loc, s.doom.loc));
      return any || doomInRange ? null : 'No Doombots (or exposed Doom) in range.';
    }
    case 'iron': {
      const tl = a.loc ?? loc;
      if (tl !== loc && !adjacent(loc, tl)) return 'Target out of range.';
      return checkTarget(s, tl, a.target, false, true);
    }
    case 'thor': {
      if (a.target === 'bots') return 'Choose an Engine, Doom, or nothing.';
      if (a.target === 'engine' && !engineAt(s, loc)) return 'No working Engine here.';
      if (a.target === 'doom' && !(s.doom.loc === loc && s.doom.unbound)) return 'Doom is not exposed here.';
      const reach = h.level === 3 ? [loc, ...LOCATIONS[loc].adj] : [loc];
      if (!reach.some((l) => s.bots[l] > 0) && !a.target) return 'Nothing to strike here.';
      return null;
    }
    case 'hulk':
      return checkTarget(s, loc, a.target, true, true);
    case 'widow': {
      if (!engineAt(s, loc)) return 'No working Engine here.';
      return null;
    }
    case 'witch': {
      if (a.slot === undefined || a.slot < 0 || a.slot >= s.doom.track.length) return 'Choose one of Doom’s orders.';
      return null;
    }
  }
  return 'Unknown power.';
}

function checkTarget(s: GameState, loc: LocId, target: string | undefined, ignoreGuard: boolean, engineOk: boolean): string | null {
  if (target === 'bots') return s.bots[loc] > 0 ? null : 'No Doombots there.';
  if (target === 'engine') {
    if (!engineOk) return 'Cannot target Engines.';
    if (!engineAt(s, loc)) return 'No working Engine there.';
    if (!ignoreGuard && guarded(s, loc)) return 'Doombots guard that Engine.';
    return null;
  }
  if (target === 'doom') {
    if (s.doom.loc !== loc) return 'Doom is not there.';
    if (!s.doom.unbound) return "Doom's Force Field is up.";
    if (!ignoreGuard && guarded(s, loc)) return 'Doombots guard Doom.';
    return null;
  }
  return 'Choose a target.';
}

function checkOrder(s: GameState, a: OrderAction): string | null {
  const c = cfg();
  if (s.phase !== 'doomTurn') return "Not Doom's turn.";
  const cost = orderCost(s, a.order);
  if (cost <= 0) return 'Unknown order.';
  if (s.doom.energy < cost) return `Needs ${cost} energy.`;
  const d = s.doom;
  switch (a.order) {
    case 'bots': {
      if (!LOCATIONS[a.from] || !LOCATIONS[a.to]) return 'Unknown location.';
      if (s.bots[a.from] <= 0) return 'No Doombots there.';
      if (a.to !== a.from && !adjacent(a.from, a.to)) return 'Doombots move 1 step.';
      if (a.target) {
        const t = s.heroes.find((h) => h.id === a.target);
        if (!t || t.loc !== a.to) return 'That hero is not there.';
      }
      if (a.to === a.from && !a.target) return 'Move or attack.';
      return null;
    }
    case 'deploy': {
      if (!a.locs.length || a.locs.length > c.deployCount) return `Place 1 to ${c.deployCount} Doombots.`;
      if (a.locs.length > botSupplyLeft(s)) return 'Not enough Doombots left in the supply.';
      const ok = new Set<LocId>([d.loc, 'EMB', ...onlineEngines(s).map((e) => e.loc)]);
      for (const l of a.locs) if (!ok.has(l)) return 'Deploy at Doom, the Embassy or a working Engine.';
      return null;
    }
    case 'seize':
      return LOC_IDS.some((l) => s.bots[l] > 0 && s.civilians[l] > 0) ? null : 'No civilians next to Doombots.';
    case 'strike': {
      if (a.to !== d.loc && !adjacent(d.loc, a.to)) return 'Doom moves 1 step.';
      if (a.target) {
        const t = s.heroes.find((h) => h.id === a.target);
        if (!t || t.loc !== a.to) return 'That hero is not there.';
      }
      if (a.to === d.loc && !a.target) return 'Move or attack.';
      return null;
    }
    case 'sorcery': {
      if (a.mode === 'bolt') {
        const t = s.heroes.find((h) => h.id === a.target);
        if (!t) return 'Choose a hero.';
        if (t.loc !== d.loc && !adjacent(d.loc, t.loc)) return 'Mystic Bolt reaches 1 step.';
        return null;
      }
      if (a.mode === 'teleport') {
        if (!LOCATIONS[a.to]) return 'Unknown location.';
        return a.to !== d.loc ? null : 'Doom is already there.';
      }
      return 'Bad mode.';
    }
    case 'fortify': {
      if (a.mode === 'engine') {
        const e = s.engines.find((x) => x.id === a.engine);
        if (!e || e.destroyed) return 'No such working Engine.';
        return e.hp < e.maxHp ? null : 'That Engine is undamaged.';
      }
      if (a.mode === 'heal') return d.hp < d.maxHp ? null : 'Doom is unhurt.';
      return 'Bad mode.';
    }
    case 'accelerate':
      return null;
  }
  return 'Unknown order.';
}

// ---------------- application ----------------
function log(s: GameState, ev: GameEvent[], side: 'hero' | 'doom' | 'sys', text: string) {
  ev.push({ k: 'log', side, text });
  s.log.push({ n: s.log.length ? s.log[s.log.length - 1].n + 1 : 1, round: s.round, side, text });
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300);
}

function endGame(s: GameState, winner: 'heroes' | 'doom', reason: string, ev: GameEvent[]) {
  if (s.phase === 'gameOver') return;
  s.phase = 'gameOver';
  s.winner = winner;
  s.winReason = reason;
  s.turn = null;
  ev.push({ k: 'gameOver', winner, reason });
  log(s, ev, 'sys', reason);
}

function addClock(s: GameState, delta: number, reason: 'tick' | 'ko' | 'capture' | 'accelerate', ev: GameEvent[]) {
  if (s.phase === 'gameOver' || delta <= 0) return;
  const c = cfg();
  const before = s.clock;
  s.clock = Math.min(s.clockMax, s.clock + delta);
  const d = s.clock - before;
  s.stats.clockFrom[reason] += d;
  ev.push({ k: 'clock', delta: d, total: s.clock, reason });
  if (s.clock >= s.clockMax) endGame(s, 'doom', 'DOOMSDAY. The Doom Clock struck midnight and Doom rules the city.', ev);
  else {
    const marks = c.doomRiseAt.filter((m) => s.clock >= m).length;
    while ((s.doom.rise ?? 0) < marks) {
      s.doom.rise = (s.doom.rise ?? 0) + 1;
      ev.push({ k: 'doomRise', tier: s.doom.rise });
      log(s, ev, 'doom', `DOOM RISES (${s.doom.rise}/${c.doomRiseAt.length}): his power grows. +${c.doomRiseIncome} energy every round from now on.`);
    }
  }
}

function addEnergy(s: GameState, delta: number, reason: string, ev: GameEvent[]) {
  const before = s.doom.energy;
  s.doom.energy = Math.max(0, Math.min(cfg().energyCap, s.doom.energy + delta));
  const d = s.doom.energy - before;
  if (d !== 0) ev.push({ k: 'energy', delta: d, total: s.doom.energy, reason });
}

function addResolve(s: GameState, delta: number, reason: string, ev: GameEvent[]) {
  const before = s.resolve;
  s.resolve = Math.max(0, Math.min(cfg().resolveCap, s.resolve + delta));
  const d = s.resolve - before;
  if (d !== 0) ev.push({ k: 'resolve', delta: d, total: s.resolve, reason });
}

interface Roll {
  dice: number[];
  rerolled?: number[];
  hits: number;
  pows: number;
}

function rollDice(s: GameState, n: number, hexes: number): Roll {
  const dice: number[] = [];
  for (let i = 0; i < n; i++) dice.push(DIE_FACES[randInt(s.rng, 6)]);
  let final = dice;
  let rerolled: number[] | undefined;
  for (let pass = 0; pass < hexes; pass++) {
    if (!final.some((d) => d === 0)) break;
    rerolled = final.map((d) => (d === 0 ? DIE_FACES[randInt(s.rng, 6)] : d));
    final = rerolled;
  }
  let hits = 0;
  let pows = 0;
  for (const d of final) {
    hits += d;
    if (d === 2) pows++;
  }
  return { dice, rerolled, hits, pows };
}

function heroRoll(s: GameState, h: HeroState, n: number, label: string, ev: GameEvent[]): Roll {
  const r = rollDice(s, n, h.id === 'witch' ? (h.level === 3 ? 2 : 1) : 0);
  ev.push({ k: 'roll', side: 'hero', who: HEROES[h.id].name, label, dice: r.dice, rerolled: r.rerolled, hits: r.hits });
  if (s.turn && s.turn.hero === h.id) s.turn.boost = 0;
  return r;
}

function doomRoll(s: GameState, n: number, who: string, label: string, ev: GameEvent[]): Roll {
  const r = rollDice(s, n, 0);
  ev.push({ k: 'roll', side: 'doom', who, label, dice: r.dice, hits: r.hits });
  return r;
}

function damageHero(s: GameState, h: HeroState, raw: number, isAttack: boolean, ev: GameEvent[]) {
  if (s.phase === 'gameOver') return;
  let amount = raw;
  let blocked = 0;
  if (isAttack && h.id === 'cap' && amount > 0) {
    blocked = Math.min(amount, h.level === 3 ? 2 : 1);
    amount -= blocked;
  }
  if (amount <= 0) {
    ev.push({ k: 'heroDamage', hero: h.id, amount: 0, blocked, hp: h.hp });
    if (blocked) log(s, ev, 'hero', `${HEROES[h.id].name}'s shield blocks it.`);
    return;
  }
  h.hp -= amount;
  ev.push({ k: 'heroDamage', hero: h.id, amount, blocked, hp: Math.max(0, h.hp) });
  if (h.hp <= 0) koHero(s, h, ev);
}

export function xpToNext(h: HeroState): number | null {
  if (h.level >= 3) return null;
  return cfg().xpLevels[h.level - 1];
}

function gainXp(s: GameState, h: HeroState, n: number, ev: GameEvent[]) {
  if (n <= 0 || h.level >= 3) return;
  h.xp += n;
  ev.push({ k: 'xp', hero: h.id, delta: n, total: h.xp });
  while (h.level < 3 && h.xp >= cfg().xpLevels[h.level - 1]) {
    const L = HEROES[h.id].levels[h.level - 1];
    h.level = (h.level + 1) as 2 | 3;
    h.maxHp += L.hp;
    const heal = Math.min(h.maxHp - h.hp, L.hp + cfg().levelUpHeal);
    h.hp += heal;
    s.stats.levelUps.push({ hero: h.id, level: h.level, round: s.round });
    ev.push({ k: 'levelUp', hero: h.id, level: h.level as 2 | 3, title: L.title, hpGain: L.hp });
    log(s, ev, 'hero', `${HEROES[h.id].name} reaches Level ${h.level}: ${L.title.toUpperCase()}! ${L.text}`);
  }
}

function koHero(s: GameState, h: HeroState, ev: GameEvent[]) {
  const from = h.loc;
  h.kos++;
  h.hp = Math.ceil(h.maxHp / 2);
  h.loc = 'AT';
  ev.push({ k: 'ko', hero: h.id });
  ev.push({ k: 'move', hero: h.id, from, to: 'AT', how: 'ko' });
  log(s, ev, 'doom', `${HEROES[h.id].name} is KNOCKED OUT and retreats to Avengers Tower.`);
  gainXp(s, h, cfg().xpKO, ev);
  if (s.turn && s.turn.hero === h.id) {
    s.turn.ap = 0;
    s.turn.ended = true;
  }
  addClock(s, cfg().koClock, 'ko', ev);
}

function damageDoom(s: GameState, h: HeroState, raw: number, ev: GameEvent[]) {
  if (s.phase === 'gameOver' || raw <= 0) return;
  const amount = Math.min(raw, s.doom.hp);
  s.doom.hp -= amount;
  h.dmgDoom += amount;
  ev.push({ k: 'doomDamage', amount, hp: s.doom.hp });
  if (s.doom.hp <= 0) endGame(s, 'heroes', 'DOOM FALLS. The heroes have saved the city.', ev);
}

function damageEngine(s: GameState, h: HeroState, e: EngineState, raw: number, ev: GameEvent[]) {
  if (s.phase === 'gameOver' || raw <= 0 || e.destroyed) return;
  const c = cfg();
  const amount = Math.min(raw, e.hp);
  e.hp -= amount;
  h.dmgEngines += amount;
  ev.push({ k: 'engineDamage', engine: e.id, amount, hp: e.hp });
  if (e.hp <= 0) {
    e.destroyed = true;
    s.stats.engineDestroyedRounds.push(s.round);
    ev.push({ k: 'engineDestroyed', engine: e.id, loc: e.loc });
    log(s, ev, 'hero', `The Doom Engine at ${LOCATIONS[e.loc].name} is DESTROYED!`);
    addResolve(s, c.engineResolve, 'engine', ev);
    if (!s.doom.unbound && onlineEngines(s).length < c.fieldThreshold) {
      s.doom.unbound = true;
      s.stats.unboundRound = s.round;
      ev.push({ k: 'unbound' });
      log(s, ev, 'doom', "The Force Field collapses. DOOM UNBOUND! Doom can now be hurt, and he hits harder.");
      addEnergy(s, c.unboundBurst, 'unbound', ev);
    }
  }
}

function destroyBots(s: GameState, h: HeroState, loc: LocId, n: number, ev: GameEvent[]): number {
  const k = Math.max(0, Math.min(n, s.bots[loc]));
  if (k > 0) {
    s.bots[loc] -= k;
    h.botsDestroyed += k;
    ev.push({ k: 'bots', loc, delta: -k, total: s.bots[loc], reason: 'destroyed' });
  }
  return k;
}

function addBots(s: GameState, loc: LocId, n: number, reason: string, ev: GameEvent[]): number {
  const k = Math.max(0, Math.min(n, botSupplyLeft(s)));
  if (k > 0) {
    s.bots[loc] += k;
    ev.push({ k: 'bots', loc, delta: k, total: s.bots[loc], reason });
  }
  return k;
}

function captureAt(s: GameState, loc: LocId, ev: GameEvent[]) {
  if (s.bots[loc] > 0 && s.civilians[loc] > 0) {
    s.civilians[loc] -= 1;
    s.stats.civiliansCaptured += 1;
    ev.push({ k: 'capture', loc, n: 1 });
    log(s, ev, 'doom', `Doombots capture a civilian at ${LOCATIONS[loc].name}.`);
    addClock(s, cfg().captureClock, 'capture', ev);
  }
}

function drawGambits(s: GameState, n: number) {
  const d = s.doom;
  for (let i = 0; i < n; i++) {
    if (!d.deck.length) {
      d.deck = d.discard;
      d.discard = [];
      shuffleInPlace(s.rng, d.deck);
    }
    const g = d.deck.pop();
    if (!g) break;
    d.hand.push(g);
  }
  while (d.hand.length > cfg().gambitHandMax) d.discard.push(d.hand.shift()!);
}

function startRound(s: GameState, ev: GameEvent[]) {
  const c = cfg();
  s.round += 1;
  ev.push({ k: 'round', round: s.round });
  log(s, ev, 'sys', `— Round ${s.round} —`);
  for (const h of s.heroes) h.acted = false;
  const tick = clockTickAmount(s);
  addClock(s, tick, 'tick', ev);
  if (s.phase === 'gameOver') return;
  addEnergy(s, doomIncome(s), 'income', ev);
  drawGambits(s, c.gambitDraw);
  s.phase = 'plot';
  s.plotDone = false;
}

function endHeroTurn(s: GameState, ev: GameEvent[]) {
  if (!s.turn) return;
  const h = heroById(s, s.turn.hero);
  h.acted = true;
  ev.push({ k: 'turnEnd', hero: h.id });
  s.turn = null;
  if (s.phase !== 'gameOver') s.phase = 'doomTurn';
}

function afterDoomTurn(s: GameState, ev: GameEvent[]) {
  if (s.phase === 'gameOver') return;
  if (s.heroes.some((h) => !h.acted)) {
    s.phase = 'chooseHero';
    return;
  }
  endRound(s, ev);
}

function endRound(s: GameState, ev: GameEvent[]) {
  const c = cfg();
  for (const l of LOC_IDS) {
    captureAt(s, l, ev);
    if (s.phase === 'gameOver') return;
  }
  for (let i = 0; i < c.newCiviliansPerRound; i++) {
    const open = CIVILIAN_SITES.filter((l) => s.civilians[l] < c.maxCiviliansPerLoc);
    if (!open.length) break;
    const l = open[randInt(s.rng, open.length)];
    s.civilians[l] += 1;
    ev.push({ k: 'civilians', loc: l, delta: 1, total: s.civilians[l] });
  }
  startRound(s, ev);
}

function triggerGambit(s: GameState, h: HeroState, loc: LocId, ev: GameEvent[]) {
  const i = s.gambits.findIndex((g) => g.loc === loc);
  if (i < 0) return;
  const g = s.gambits[i];
  s.gambits.splice(i, 1);
  s.doom.discard.push(g.card);
  const name = GAMBITS[g.card].name;
  if (h.id === 'widow') {
    s.stats.gambitsDisarmed++;
    ev.push({ k: 'gambit', card: g.card, loc, hero: h.id, disarmed: true });
    log(s, ev, 'hero', `Black Widow uncovers and disarms a Gambit: ${name}.`);
    return;
  }
  s.stats.gambitsTriggered++;
  ev.push({ k: 'gambit', card: g.card, loc, hero: h.id, disarmed: false });
  log(s, ev, 'doom', `GAMBIT! ${name} springs on ${HEROES[h.id].name}.`);
  const c = cfg();
  switch (g.card) {
    case 'ambush': {
      const k = addBots(s, loc, c.ambushBots, 'ambush', ev);
      if (k > 0) {
        const r = doomRoll(s, k, 'Doombots', 'Ambush', ev);
        damageHero(s, h, r.hits, true, ev);
      }
      break;
    }
    case 'shock':
      damageHero(s, h, c.shockDamage, false, ev);
      break;
    case 'snare':
      if (s.turn && s.turn.hero === h.id) s.turn.ap = 0;
      break;
    case 'gaze': {
      const from = s.doom.loc;
      s.doom.loc = loc;
      if (from !== loc) ev.push({ k: 'doomMove', from, to: loc, how: 'teleport' });
      const r = doomRoll(s, doomBoltDice(s), 'Doom', "Doom's Gaze", ev);
      damageHero(s, h, r.hits, true, ev);
      break;
    }
    case 'decoy':
      addEnergy(s, c.decoyEnergy, 'decoy', ev);
      break;
    case 'siphon':
      addEnergy(s, c.siphonEnergy, 'siphon', ev);
      break;
  }
}

function moveHero(s: GameState, h: HeroState, to: LocId, how: 'walk' | 'fly' | 'quinjet' | 'assemble', ev: GameEvent[]) {
  const from = h.loc;
  h.loc = to;
  ev.push({ k: 'move', hero: h.id, from, to, how });
}

export function applyAction(s: GameState, a: Action): GameEvent[] {
  const err = checkAction(s, a);
  if (err) throw new Error(err);
  const ev: GameEvent[] = [];
  const c = cfg();
  s.actionCount++;
  switch (a.type) {
    case 'placeEngines': {
      a.locs.forEach((loc, i) => {
        s.engines.push({ id: i, loc, hp: c.engineHp[s.numHeroes], maxHp: c.engineHp[s.numHeroes], destroyed: false });
        addBots(s, loc, c.startBotsPerEngine, 'setup', ev);
      });
      log(s, ev, 'doom', `Doom raises his Engines at ${a.locs.map((l) => LOCATIONS[l].name).join(', ')}.`);
      startRound(s, ev);
      break;
    }
    case 'plot': {
      for (const p of a.placements) {
        const i = s.doom.hand.indexOf(p.card);
        s.doom.hand.splice(i, 1);
        s.gambits.push({ loc: p.loc, card: p.card });
        ev.push({ k: 'gambitPlaced', loc: p.loc });
      }
      if (a.placements.length) log(s, ev, 'doom', `Doom places ${a.placements.length} secret Gambit${a.placements.length > 1 ? 's' : ''}.`);
      s.plotDone = true;
      s.phase = 'chooseHero';
      break;
    }
    case 'chooseHero': {
      s.turn = { hero: a.hero, ap: c.heroAP, boost: 0, secondWindUsed: false, powerUsed: false, freeMoveUsed: false, ended: false };
      s.phase = 'heroTurn';
      ev.push({ k: 'turnStart', hero: a.hero });
      break;
    }
    case 'endTurn':
      endHeroTurn(s, ev);
      break;
    case 'doomPass':
      s.stats.doomPasses++;
      ev.push({ k: 'doomPass' });
      log(s, ev, 'doom', 'Doom bides his time.');
      afterDoomTurn(s, ev);
      break;
    case 'order':
      applyOrder(s, a, ev);
      afterDoomTurn(s, ev);
      break;
    default: {
      const h = heroById(s, s.turn!.hero);
      const before = { bots: h.botsDestroyed, eng: h.dmgEngines, doom: h.dmgDoom, resc: h.rescued, kills: s.stats.engineDestroyedRounds.length };
      applyHeroAction(s, a, ev);
      if (s.phase !== 'gameOver') {
        let xp = 0;
        if (h.botsDestroyed > before.bots) xp += c.xpBots;
        if (h.dmgEngines > before.eng) xp += c.xpEngineHit;
        if (s.stats.engineDestroyedRounds.length > before.kills) xp += c.xpEngineKill;
        if (h.dmgDoom > before.doom) xp += c.xpDoomHit;
        if (h.rescued > before.resc) xp += c.xpRescue;
        gainXp(s, h, xp, ev);
      }
      if (s.turn && s.turn.ended && s.phase === 'heroTurn') endHeroTurn(s, ev);
      break;
    }
  }
  return ev;
}

function applyHeroAction(s: GameState, a: Action, ev: GameEvent[]) {
  const c = cfg();
  const t = s.turn!;
  const h = heroById(s, t.hero);
  const name = HEROES[h.id].name;
  switch (a.type) {
    case 'move': {
      const cost = moveCost(s, h);
      if (hasFreeMove(h) && !t.freeMoveUsed) t.freeMoveUsed = true;
      t.ap -= cost;
      const from = h.loc;
      const how = from === 'AT' && DIST[from][a.to] > moveRange(h) ? 'quinjet' : moveRange(h) > 1 ? 'fly' : 'walk';
      moveHero(s, h, a.to, how, ev);
      log(s, ev, 'hero', `${name} ${how === 'quinjet' ? 'takes the Quinjet' : 'moves'} to ${LOCATIONS[a.to].name}.`);
      triggerGambit(s, h, a.to, ev);
      break;
    }
    case 'fight': {
      t.ap -= 1;
      const r = heroRoll(s, h, heroFightDice(s, h), 'Fight', ev);
      if (a.target === 'bots') {
        const extra = h.id === 'thor' ? r.pows : 0;
        const k = destroyBots(s, h, a.loc, r.hits + extra, ev);
        log(s, ev, 'hero', `${name} fights: ${k} Doombot${k === 1 ? '' : 's'} destroyed.`);
      } else {
        log(s, ev, 'hero', `${name} hits Doom for ${r.hits}.`);
        damageDoom(s, h, r.hits, ev);
      }
      break;
    }
    case 'sabotage': {
      t.ap -= 1;
      const e = engineAt(s, h.loc)!;
      const r = heroRoll(s, h, heroThwartDice(s, h), 'Sabotage', ev);
      log(s, ev, 'hero', `${name} sabotages the Engine for ${r.hits}.`);
      damageEngine(s, h, e, r.hits, ev);
      break;
    }
    case 'rescue': {
      t.ap -= 1;
      const n = Math.min(c.rescuePerAction, s.civilians[h.loc]);
      s.civilians[h.loc] -= n;
      h.rescued += n;
      s.stats.civiliansRescued += n;
      ev.push({ k: 'rescue', hero: h.id, loc: h.loc, n });
      log(s, ev, 'hero', `${name} rescues ${n} civilian${n === 1 ? '' : 's'}.`);
      addResolve(s, n, 'rescue', ev);
      break;
    }
    case 'recover': {
      t.ap -= 1;
      const amt = Math.min(h.maxHp - h.hp, h.loc === 'AT' ? c.recoverHealHQ : c.recoverHeal);
      h.hp += amt;
      ev.push({ k: 'heroHeal', hero: h.id, amount: amt, hp: h.hp });
      log(s, ev, 'hero', `${name} recovers ${amt} health.`);
      break;
    }
    case 'resolve': {
      if (a.spend === 'boost') {
        addResolve(s, -c.boostCost, 'boost', ev);
        t.boost = c.boostDice;
        log(s, ev, 'hero', `${name} spends Resolve: +${c.boostDice} dice on the next roll.`);
      } else if (a.spend === 'secondWind') {
        addResolve(s, -c.secondWindCost, 'secondWind', ev);
        t.secondWindUsed = true;
        t.ap += 1;
        log(s, ev, 'hero', `${name} finds a Second Wind: +1 action.`);
      } else {
        addResolve(s, -c.assembleCost, 'assemble', ev);
        for (const o of s.heroes) if (o.id !== h.id && o.loc !== h.loc) moveHero(s, o, h.loc, 'assemble', ev);
        log(s, ev, 'hero', `AVENGERS ASSEMBLE! Every hero joins ${name} at ${LOCATIONS[h.loc].name}.`);
      }
      break;
    }
    case 'power':
      applyPower(s, h, a, ev);
      break;
  }
}

function applyPower(s: GameState, h: HeroState, a: Extract<Action, { type: 'power' }>, ev: GameEvent[]) {
  const t = s.turn!;
  const def = HEROES[h.id].power;
  t.powerUsed = true;
  t.ap -= def.cost;
  addResolve(s, -cfg().powerResolveCost, 'power', ev);
  ev.push({ k: 'power', hero: h.id });
  const loc = h.loc;
  switch (h.id) {
    case 'cap': {
      const r = heroRoll(s, h, heroPowerDice(s, h), def.name, ev);
      let left = r.hits;
      let total = 0;
      left -= destroyBots(s, h, loc, left, ev);
      total = r.hits - left;
      const adj = [...LOCATIONS[loc].adj].sort((x, y) => s.bots[y] - s.bots[x]);
      for (const l of adj) {
        if (left <= 0) break;
        const k = destroyBots(s, h, l, left, ev);
        left -= k;
        total += k;
      }
      log(s, ev, 'hero', `Shield Throw! ${total} Doombot${total === 1 ? '' : 's'} destroyed.`);
      // the ricochet: leftover hits strike an exposed, unguarded Doom in range
      const dl = s.doom.loc;
      if (left > 0 && s.doom.unbound && (dl === loc || adjacent(loc, dl)) && !guarded(s, dl)) {
        log(s, ev, 'hero', `The shield ricochets into Doom for ${left}!`);
        damageDoom(s, h, left, ev);
      }
      break;
    }
    case 'iron': {
      const tl = a.loc ?? loc;
      const r = heroRoll(s, h, heroPowerDice(s, h), def.name, ev);
      applyHitsToTarget(s, h, tl, a.target!, r.hits, ev, 'Unibeam');
      break;
    }
    case 'hulk': {
      const r = heroRoll(s, h, heroPowerDice(s, h), def.name, ev);
      applyHitsToTarget(s, h, loc, a.target!, r.hits, ev, 'HULK SMASH');
      break;
    }
    case 'thor': {
      let k = destroyBots(s, h, loc, s.bots[loc], ev);
      if (h.level === 3) for (const l of LOCATIONS[loc].adj) k += destroyBots(s, h, l, s.bots[l], ev);
      log(s, ev, 'hero', `Thunderstrike! ${k} Doombot${k === 1 ? '' : 's'} blasted.`);
      const dmg = h.level === 3 ? 3 : 2;
      if (a.target === 'engine') {
        const e = engineAt(s, loc);
        if (e) damageEngine(s, h, e, dmg, ev);
      } else if (a.target === 'doom' && s.doom.loc === loc && s.doom.unbound) {
        damageDoom(s, h, dmg, ev);
      }
      break;
    }
    case 'widow': {
      const e = engineAt(s, loc)!;
      const r = heroRoll(s, h, heroPowerDice(s, h), def.name, ev);
      log(s, ev, 'hero', `Black Widow slips past the guards and sabotages for ${r.hits}.`);
      damageEngine(s, h, e, r.hits, ev);
      break;
    }
    case 'witch': {
      const slot = a.slot!;
      const [o] = s.doom.track.splice(slot, 1);
      s.doom.track.push(o);
      addEnergy(s, -(cfg().chaosDrain + (h.level === 3 ? 1 : 0)), 'chaos', ev);
      const back = cfg().chaosClock + (h.level === 3 ? 1 : 0);
      if (back > 0 && s.clock > 0) {
        const d = Math.min(back, s.clock);
        s.clock -= d;
        ev.push({ k: 'clock', delta: -d, total: s.clock, reason: 'chaos' });
      }
      log(s, ev, 'hero', `Chaos Magic! ${ORDERS[o].name} is pushed to the back of Doom's plans, he loses energy, and the Doom Clock slips back.`);
      break;
    }
  }
}

function applyHitsToTarget(s: GameState, h: HeroState, loc: LocId, target: string, hits: number, ev: GameEvent[], label: string) {
  const name = HEROES[h.id].name;
  if (target === 'bots') {
    const k = destroyBots(s, h, loc, hits, ev);
    log(s, ev, 'hero', `${label}! ${k} Doombot${k === 1 ? '' : 's'} destroyed.`);
  } else if (target === 'engine') {
    const e = engineAt(s, loc)!;
    log(s, ev, 'hero', `${label}! ${name} hits the Engine for ${hits}.`);
    damageEngine(s, h, e, hits, ev);
  } else {
    log(s, ev, 'hero', `${label}! ${name} hits Doom for ${hits}.`);
    damageDoom(s, h, hits, ev);
  }
}

function applyOrder(s: GameState, a: OrderAction, ev: GameEvent[]) {
  const c = cfg();
  const d = s.doom;
  const cost = orderCost(s, a.order);
  d.energy -= cost;
  d.track.splice(d.track.indexOf(a.order), 1);
  d.track.push(a.order);
  s.stats.ordersUsed[a.order]++;
  ev.push({ k: 'order', order: a.order, cost });
  const oname = ORDERS[a.order].name;
  switch (a.order) {
    case 'bots': {
      if (a.to !== a.from) {
        const n = s.bots[a.from];
        s.bots[a.to] += n;
        s.bots[a.from] = 0;
        ev.push({ k: 'botsMove', from: a.from, to: a.to, n });
      }
      log(s, ev, 'doom', `${oname}: Doombots ${a.to !== a.from ? `march to ${LOCATIONS[a.to].name}` : 'attack'}.`);
      if (a.target) {
        const h = heroById(s, a.target);
        const r = doomRoll(s, Math.min(s.bots[a.to], c.botAttackDiceCap), 'Doombots', oname, ev);
        damageHero(s, h, r.hits, true, ev);
      }
      break;
    }
    case 'deploy': {
      for (const l of a.locs) addBots(s, l, 1, 'deploy', ev);
      log(s, ev, 'doom', `${oname}: ${a.locs.length} Doombots join the fight.`);
      break;
    }
    case 'seize': {
      log(s, ev, 'doom', `${oname}!`);
      for (const l of LOC_IDS) {
        captureAt(s, l, ev);
        if (s.phase === 'gameOver') return;
      }
      break;
    }
    case 'strike': {
      if (a.to !== d.loc) {
        const from = d.loc;
        d.loc = a.to;
        ev.push({ k: 'doomMove', from, to: a.to, how: 'walk' });
      }
      if (a.target) {
        const h = heroById(s, a.target);
        log(s, ev, 'doom', `DOOM STRIKES at ${HEROES[h.id].name}!`);
        const r = doomRoll(s, doomAttackDice(s), 'Doom', oname, ev);
        damageHero(s, h, r.hits, true, ev);
      } else {
        log(s, ev, 'doom', `Doom advances to ${LOCATIONS[d.loc].name}.`);
      }
      break;
    }
    case 'sorcery': {
      if (a.mode === 'bolt') {
        const h = heroById(s, a.target);
        log(s, ev, 'doom', `Mystic Bolt at ${HEROES[h.id].name}!`);
        const r = doomRoll(s, doomBoltDice(s), 'Doom', 'Mystic Bolt', ev);
        damageHero(s, h, r.hits, true, ev);
      } else {
        const from = d.loc;
        d.loc = a.to;
        ev.push({ k: 'doomMove', from, to: a.to, how: 'teleport' });
        log(s, ev, 'doom', `Doom teleports to ${LOCATIONS[a.to].name}.`);
      }
      break;
    }
    case 'fortify': {
      if (a.mode === 'engine') {
        const e = s.engines.find((x) => x.id === a.engine)!;
        const amt = Math.min(c.fortifyAmount, e.maxHp - e.hp);
        e.hp += amt;
        ev.push({ k: 'engineRepair', engine: e.id, amount: amt, hp: e.hp });
        log(s, ev, 'doom', `Fortify: the Engine at ${LOCATIONS[e.loc].name} is repaired by ${amt}.`);
      } else {
        const amt = Math.min(c.doomHeal, d.maxHp - d.hp);
        d.hp += amt;
        ev.push({ k: 'doomHeal', amount: amt, hp: d.hp });
        log(s, ev, 'doom', `Fortify: Doom's armour reseals (+${amt}).`);
      }
      break;
    }
    case 'accelerate':
      log(s, ev, 'doom', 'Accelerate! The Doom Clock lurches forward.');
      addClock(s, c.accelerateClock, 'accelerate', ev);
      break;
  }
}

// ---------------- utilities ----------------
export function cloneState(s: GameState): GameState {
  return JSON.parse(JSON.stringify(s));
}

export function stateHash(s: GameState): string {
  const { log: _log, ...rest } = s;
  const str = JSON.stringify(rest);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function checkInvariants(s: GameState): string[] {
  const c = cfg();
  const bad: string[] = [];
  let bots = 0;
  for (const l of LOC_IDS) {
    if (!Number.isInteger(s.bots[l]) || s.bots[l] < 0) bad.push(`bots ${l}=${s.bots[l]}`);
    bots += s.bots[l];
    if (!Number.isInteger(s.civilians[l]) || s.civilians[l] < 0 || s.civilians[l] > c.maxCiviliansPerLoc) bad.push(`civ ${l}=${s.civilians[l]}`);
    if (LOCATIONS[l].base && s.civilians[l] !== 0) bad.push(`civilians at base ${l}`);
  }
  if (bots > c.botSupply) bad.push(`bots over supply ${bots}`);
  for (const h of s.heroes) {
    if (h.hp < 1 || h.hp > h.maxHp || !Number.isInteger(h.hp)) bad.push(`hero ${h.id} hp ${h.hp}`);
    const want = h.xp >= c.xpLevels[1] ? 3 : h.xp >= c.xpLevels[0] ? 2 : 1;
    if (h.level !== want && !(h.level === 3 && want === 3)) bad.push(`hero ${h.id} level ${h.level} with xp ${h.xp}`);
    let mh = HEROES[h.id].hp;
    for (let i = 0; i < h.level - 1; i++) mh += HEROES[h.id].levels[i].hp;
    if (h.maxHp !== mh) bad.push(`hero ${h.id} maxHp ${h.maxHp} != ${mh}`);
    if (!LOCATIONS[h.loc]) bad.push(`hero ${h.id} loc ${h.loc}`);
  }
  const d = s.doom;
  if (d.hp < 0 || d.hp > d.maxHp) bad.push(`doom hp ${d.hp}`);
  if (d.hp === 0 && s.winner !== 'heroes') bad.push('doom at 0 but heroes did not win');
  if (d.energy < 0 || d.energy > c.energyCap) bad.push(`energy ${d.energy}`);
  if (new Set(d.track).size !== 7 || d.track.length !== 7) bad.push(`track ${d.track.join(',')}`);
  for (const e of s.engines) {
    if (e.hp < 0 || e.hp > e.maxHp) bad.push(`engine ${e.id} hp ${e.hp}`);
    if (e.destroyed !== (e.hp <= 0)) bad.push(`engine ${e.id} destroyed flag`);
  }
  if (s.engines.length && s.engines.length !== 3) bad.push('engine count');
  const online = onlineEngines(s).length;
  if (s.engines.length === 3 && d.unbound !== online < c.fieldThreshold) bad.push('unbound flag mismatch');
  if (s.clock < 0 || s.clock > s.clockMax) bad.push(`clock ${s.clock}`);
  if (s.clock >= s.clockMax && s.winner !== 'doom') bad.push('clock full but doom did not win');
  if (s.resolve < 0 || s.resolve > c.resolveCap) bad.push(`resolve ${s.resolve}`);
  const cards = d.deck.length + d.hand.length + d.discard.length + s.gambits.length;
  const total = GAMBIT_IDS.reduce((a, g) => a + GAMBITS[g].count, 0);
  if (cards !== total) bad.push(`gambit cards ${cards}/${total}`);
  if (d.hand.length > c.gambitHandMax) bad.push('hand over max');
  const mlocs = s.gambits.map((g) => g.loc);
  if (new Set(mlocs).size !== mlocs.length) bad.push('two gambits in one location');
  if (mlocs.includes('AT')) bad.push('gambit at tower');
  if (s.phase === 'heroTurn') {
    if (!s.turn) bad.push('heroTurn without turn');
    else {
      if (heroById(s, s.turn.hero).acted) bad.push('active hero already acted');
      if (s.turn.ap < 0) bad.push(`negative ap ${s.turn.ap}`);
    }
  } else if (s.turn) bad.push(`turn set in phase ${s.phase}`);
  if (s.phase === 'gameOver' && !s.winner) bad.push('gameOver without winner');
  return bad;
}
