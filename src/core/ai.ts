// Heuristic bots for every seat. They plan with expected dice values (no
// peeking at future rolls) and only ever submit actions that pass checkAction.
// Doom's bot never reads hidden information it shouldn't; the hero bot never
// looks at face-down Gambits.

import { DIE_MEAN } from './config';
import {
  DIST, adjacent, hasFreeMove, heroPowerDice, heroStat, moveRange, raging, botSupplyLeft, cfg, checkAction, clockTickAmount, doomAttackDice, doomBoltDice, doomIncome,
  engineAt, heroById, heroFightDice, heroesAt, moveCost, onlineEngines, orderCost,
} from './engine';
import { ENGINE_SITES, HEROES, LOCATIONS, LOC_IDS } from './data';
import type { Action, EngineState, GambitId, GameState, HeroId, HeroState, LocId, OrderAction, OrderId } from './types';

// ---------- dice maths ----------
const HIT_DIST: number[][] = (() => {
  const out: number[][] = [[1]];
  const face = [2 / 6, 3 / 6, 1 / 6]; // P(0), P(1), P(2)
  for (let n = 1; n <= 14; n++) {
    const prev = out[n - 1];
    const cur = new Array(prev.length + 2).fill(0);
    prev.forEach((p, k) => {
      for (let f = 0; f < 3; f++) cur[k + f] += p * face[f];
    });
    out.push(cur);
  }
  return out;
})();

/** P(total hits >= k) with n dice */
export function pAtLeast(n: number, k: number): number {
  if (k <= 0) return 1;
  const d = HIT_DIST[Math.max(0, Math.min(14, n))];
  let p = 0;
  for (let i = k; i < d.length; i++) p += d[i];
  return p;
}

function perDie(h: HeroState): number {
  return h.id === 'witch' ? DIE_MEAN + (2 / 6) * DIE_MEAN : DIE_MEAN;
}

// ---------- shared valuations ----------
function engineDestroyBonus(s: GameState): number {
  const c = cfg();
  const online = onlineEngines(s).length;
  const dropsField = !s.doom.unbound && online === c.fieldThreshold;
  return 5 + (dropsField ? 9 : 0) + c.engineResolve * 0.5;
}

function roundsLeftEstimate(s: GameState): number {
  const rate = Math.max(1.5, clockTickAmount(s) + 1.2);
  return Math.max(1, (s.clockMax - s.clock) / rate);
}

// ---------------------------------------------------------------------------
// HERO BOT
// ---------------------------------------------------------------------------

interface LocalModel {
  bots: number;
  engineHp: number; // 0 = none / destroyed
  civ: number;
  doomHere: boolean;
  doomHp: number;
  hp: number;
  powerUsed: boolean;
  resolve: number;
}

interface LocalStep {
  kind: 'fightBots' | 'sabotage' | 'rescue' | 'fightDoom' | 'recover' | 'power';
  value: number;
  apply: (m: LocalModel) => void;
  cost: number;
  target?: 'bots' | 'engine' | 'doom';
}

function botValue(s: GameState, loc: LocId): number {
  let v = 0.45;
  if (engineAt(s, loc)) v += 0.55;
  if (s.civilians[loc] > 0) v += 0.45;
  if (s.doom.loc === loc && s.doom.unbound) v += 0.9;
  return v;
}

function civValue(s: GameState, loc: LocId): number {
  // more urgent when Doombots are close enough to grab them this round
  const near = LOCATIONS[loc].adj.some((l) => s.bots[l] > 0) || s.doom.loc === loc;
  return near ? 1.5 : 1.05;
}

function doomHpValue(s: GameState): number {
  return 1.6;
}

function resolveValue(s: GameState): number {
  // Resolve is scarcer early; once Doom is exposed every die counts
  return s.doom.unbound ? 0.6 : 0.85;
}

function localSteps(s: GameState, h: HeroState, loc: LocId, m: LocalModel, apLeft: number, allowPower: boolean): LocalStep[] {
  const steps: LocalStep[] = [];
  const pd = perDie(h);
  const capHere = h.id !== 'cap' && s.heroes.some((o) => o.id === 'cap' && o.loc === loc);
  const rage = h.id === 'hulk' && (h.level === 3 || m.hp * 2 <= h.maxHp) ? 1 : 0;
  const fightDice = heroStat(h, 'fight') + (capHere ? 1 : 0) + rage;
  const unbound = s.doom.unbound;
  const engVal = (hp: number, dmg: number) => {
    const d = Math.min(hp, dmg);
    return d * 0.65 + (d >= hp - 0.05 ? engineDestroyBonus(s) : 0) * (d >= hp - 0.05 ? 1 : 0) + (d / Math.max(1, hp)) * 1.2;
  };
  const doomVal = (dmg: number) => {
    const d = Math.min(m.doomHp, dmg);
    return d * doomHpValue(s) + (d >= m.doomHp - 0.05 ? 40 : 0);
  };
  if (m.bots > 0) {
    const kills = Math.min(m.bots, fightDice * pd + (h.id === 'thor' ? fightDice / 6 : 0));
    steps.push({ kind: 'fightBots', cost: 1, value: kills * botValue(s, loc), target: 'bots', apply: (x) => (x.bots = Math.max(0, x.bots - kills)) });
  } else {
    if (m.engineHp > 0) {
      const dmg = heroStat(h, 'thwart') * pd;
      steps.push({ kind: 'sabotage', cost: 1, value: engVal(m.engineHp, dmg), apply: (x) => (x.engineHp = Math.max(0, x.engineHp - dmg)) });
    }
    if (m.civ > 0) {
      const n = Math.min(cfg().rescuePerAction, m.civ);
      steps.push({ kind: 'rescue', cost: 1, value: n * civValue(s, loc), apply: (x) => (x.civ -= n) });
    }
    if (m.doomHere && unbound && m.doomHp > 0) {
      const dmg = fightDice * pd;
      steps.push({ kind: 'fightDoom', cost: 1, value: doomVal(dmg), target: 'doom', apply: (x) => (x.doomHp = Math.max(0, x.doomHp - dmg)) });
    }
  }
  // recover
  if (m.hp < h.maxHp) {
    const heal = Math.min(h.maxHp - m.hp, loc === 'AT' ? cfg().recoverHealHQ : cfg().recoverHeal);
    const danger = m.hp <= 4 ? 0.55 : m.hp <= h.maxHp / 2 ? 0.3 : 0.12;
    steps.push({ kind: 'recover', cost: 1, value: heal * danger, apply: (x) => (x.hp += heal) });
  }
  // powers
  if (allowPower && !m.powerUsed && m.resolve >= cfg().powerResolveCost) {
    const cost = HEROES[h.id].power.cost;
    const rv = resolveValue(s) * cfg().powerResolveCost;
    if (cost <= apLeft) {
      switch (h.id) {
        case 'cap': {
          let adjBots = 0;
          for (const l of LOCATIONS[loc].adj) adjBots += s.bots[l];
          const kills = Math.min(m.bots + adjBots, (h.level === 3 ? 6 : 4) * pd);
          const dl = s.doom.loc;
          const doomInRange = unbound && (dl === loc || adjacent(loc, dl));
          if (doomInRange && m.bots === 0 && s.bots[dl] === 0) {
            const dmg = (h.level === 3 ? 6 : 4) * pd;
            steps.push({ kind: 'power', cost, value: doomVal(dmg) - rv, apply: (x) => { if (x.doomHere) x.doomHp = Math.max(0, x.doomHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          } else if (kills > 0.1) {
            const here = Math.min(m.bots, kills);
            steps.push({ kind: 'power', cost, value: here * botValue(s, loc) + (kills - here) * 0.5 - rv, apply: (x) => { x.bots = Math.max(0, x.bots - here); x.powerUsed = true; x.resolve -= 1; } });
          }
          break;
        }
        case 'iron': {
          const dmg = (h.level === 3 ? 7 : 5) * pd;
          if (m.bots > 0) {
            const k = Math.min(m.bots, dmg);
            steps.push({ kind: 'power', cost, target: 'bots', value: k * botValue(s, loc) - rv, apply: (x) => { x.bots = Math.max(0, x.bots - k); x.powerUsed = true; x.resolve -= 1; } });
          } else if (m.doomHere && unbound) {
            steps.push({ kind: 'power', cost, target: 'doom', value: doomVal(dmg) - rv, apply: (x) => { x.doomHp = Math.max(0, x.doomHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          } else if (m.engineHp > 0) {
            steps.push({ kind: 'power', cost, target: 'engine', value: engVal(m.engineHp, dmg) - rv, apply: (x) => { x.engineHp = Math.max(0, x.engineHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          }
          break;
        }
        case 'hulk': {
          const dmg = ((h.level === 3 ? 6 : 5) + rage) * pd;
          if (m.doomHere && unbound) {
            steps.push({ kind: 'power', cost, target: 'doom', value: doomVal(dmg) - rv, apply: (x) => { x.doomHp = Math.max(0, x.doomHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          }
          if (m.engineHp > 0) {
            steps.push({ kind: 'power', cost, target: 'engine', value: engVal(m.engineHp, dmg) - rv, apply: (x) => { x.engineHp = Math.max(0, x.engineHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          }
          if (m.bots > 0) {
            const k = Math.min(m.bots, dmg);
            steps.push({ kind: 'power', cost, target: 'bots', value: k * botValue(s, loc) - rv, apply: (x) => { x.bots = Math.max(0, x.bots - k); x.powerUsed = true; x.resolve -= 1; } });
          }
          break;
        }
        case 'thor': {
          const k = m.bots;
          let v = k * botValue(s, loc);
          if (h.level === 3) for (const l of LOCATIONS[loc].adj) v += s.bots[l] * 0.5;
          let target: 'engine' | 'doom' | undefined;
          const td = h.level === 3 ? 3 : 2;
          if (m.doomHere && unbound) {
            v += doomVal(td);
            target = 'doom';
          } else if (m.engineHp > 0) {
            v += engVal(m.engineHp, td);
            target = 'engine';
          }
          if (v > 0) {
            steps.push({ kind: 'power', cost, target, value: v - rv, apply: (x) => { x.bots = 0; if (target === 'doom') x.doomHp = Math.max(0, x.doomHp - 2); else if (target === 'engine') x.engineHp = Math.max(0, x.engineHp - 2); x.powerUsed = true; x.resolve -= 1; } });
          }
          break;
        }
        case 'widow': {
          if (m.engineHp > 0) {
            const dmg = (heroStat(h, 'thwart') + (h.level === 3 ? 3 : cfg().infiltrateBonus)) * pd;
            steps.push({ kind: 'power', cost, target: 'engine', value: engVal(m.engineHp, dmg) + (m.bots > 0 ? 0.6 : 0) - rv, apply: (x) => { x.engineHp = Math.max(0, x.engineHp - dmg); x.powerUsed = true; x.resolve -= 1; } });
          }
          break;
        }
        case 'witch': {
          // Value of denying Doom: push his cheapest useful order, drain energy, clock back
          const v = Math.min(s.doom.energy, cfg().chaosDrain) * 0.45 + 0.5 + Math.min(s.clock, cfg().chaosClock + (h.level === 3 ? 1 : 0)) * 1.0;
          steps.push({ kind: 'power', cost, value: v - rv, apply: (x) => { x.powerUsed = true; x.resolve -= 1; } });
          break;
        }
      }
    }
  }
  return steps;
}

function initialModel(s: GameState, h: HeroState, loc: LocId, powerUsed: boolean): LocalModel {
  const e = engineAt(s, loc);
  return {
    bots: s.bots[loc],
    engineHp: e ? e.hp : 0,
    civ: s.civilians[loc],
    doomHere: s.doom.loc === loc,
    doomHp: s.doom.hp,
    hp: h.hp,
    powerUsed,
    resolve: s.resolve,
  };
}

/** Greedy plan with expected values for `ap` actions at `loc`. */
function planAt(s: GameState, h: HeroState, loc: LocId, ap: number, powerUsed: boolean): { value: number; first: LocalStep | null; model: LocalModel } {
  const m = initialModel(s, h, loc, powerUsed);
  let value = 0;
  let first: LocalStep | null = null;
  let left = ap;
  let guard = 0;
  while (left > 0 && guard++ < 6) {
    const steps = localSteps(s, h, loc, m, left, true).filter((x) => x.cost <= left);
    if (!steps.length) break;
    // value per AP for fair comparison
    steps.sort((a, b) => b.value / b.cost - a.value / a.cost);
    const best = steps[0];
    if (best.value <= 0.05) break;
    if (!first) first = best;
    value += best.value;
    best.apply(m);
    left -= best.cost;
  }
  return { value, first, model: m };
}

function threatAt(s: GameState, h: HeroState, loc: LocId): number {
  // expected damage the hero might take before their next turn at `loc`
  let t = 0;
  if (DIST[s.doom.loc][loc] <= 1) t += doomAttackDice(s) * DIE_MEAN * 0.55;
  let botsNear = s.bots[loc];
  for (const l of LOCATIONS[loc].adj) botsNear = Math.max(botsNear, s.bots[l]);
  t += Math.min(6, botsNear) * DIE_MEAN * 0.35;
  if (h.id === 'cap') t = Math.max(0, t - 0.8);
  return t;
}

function riskAt(s: GameState, h: HeroState, loc: LocId, hpAfter: number): number {
  let r = 0;
  if (s.gambits.some((g) => g.loc === loc)) r += h.id === 'widow' ? -0.6 : 1.1;
  const t = threatAt(s, h, loc);
  r += t * 0.12;
  if (hpAfter <= t + 1) r += 2.2;
  else if (hpAfter <= t + 3) r += 0.8;
  if (loc === 'AT') r -= 0.2;
  return r;
}

/** Number of Move actions needed and the first step on the way. */
function travel(s: GameState, h: HeroState, from: LocId, to: LocId): { moves: number; next: LocId | null } {
  if (from === to) return { moves: 0, next: null };
  const mv = moveRange(h);
  if (from === 'AT') return { moves: 1, next: to };
  const d = DIST[from][to];
  if (d <= mv) return { moves: 1, next: to };
  // pick a step that reduces distance; prefer one without a known gambit marker
  const opts = LOC_IDS.filter((l) => l !== from && DIST[from][l] <= mv && DIST[l][to] === d - mv);
  const viaAT = mv >= DIST[from].AT ? 'AT' : null;
  let moves = Math.ceil(d / mv);
  if (viaAT && 1 + 1 < moves) return { moves: 2, next: 'AT' };
  opts.sort((a, b) => Number(s.gambits.some((g) => g.loc === a)) - Number(s.gambits.some((g) => g.loc === b)));
  return { moves, next: opts[0] ?? null };
}

interface HeroPlan {
  dest: LocId;
  value: number;
  first: LocalStep | null;
  moves: number;
  next: LocId | null;
}

function crowdFactor(s: GameState, h: HeroState, loc: LocId): number {
  // other heroes who still have to act and are already there will do that work
  const others = s.heroes.filter((o) => o.id !== h.id && !o.acted && o.loc === loc).length;
  return Math.pow(0.7, others);
}

export function bestHeroPlan(s: GameState, h: HeroState, ap: number, powerUsed: boolean, freeMove: boolean): HeroPlan {
  let best: HeroPlan | null = null;
  for (const dest of LOC_IDS) {
    const tr = travel(s, h, h.loc, dest);
    if (tr.moves > 0 && tr.next === null) continue;
    let movesAP = tr.moves;
    if (freeMove && movesAP > 0) movesAP -= 1;
    const apAfter = ap - movesAP;
    if (apAfter < 0) {
      // can't arrive this turn: value = positioning for next turn only
      const p = planAt(s, h, dest, 3, false);
      const v = 0.3 * p.value * crowdFactor(s, h, dest) - riskAt(s, h, tr.next ?? dest, h.hp) - movesAP * 0.4;
      if (!best || v > best.value) best = { dest, value: v, first: null, moves: tr.moves, next: tr.next };
      continue;
    }
    const now = planAt(s, h, dest, apAfter, powerUsed);
    const later = planAt(s, h, dest, 3, false);
    const hpAfter = now.model.hp;
    const v = now.value * crowdFactor(s, h, dest) + 0.25 * later.value * crowdFactor(s, h, dest) - riskAt(s, h, dest, hpAfter) - tr.moves * 0.15;
    if (!best || v > best.value) best = { dest, value: v, first: now.first, moves: tr.moves, next: tr.next };
  }
  return best!;
}

function heroAct(s: GameState): Action {
  const t = s.turn!;
  const h = heroById(s, t.hero);
  const c = cfg();

  // Avengers Assemble: when Doom is exposed and the team is scattered
  if (s.doom.unbound && h.loc === s.doom.loc && s.resolve >= c.assembleCost && t.ap >= 1) {
    const far = s.heroes.filter((o) => o.id !== h.id && !o.acted && DIST[o.loc][s.doom.loc] >= 2 && o.loc !== 'AT').length;
    if (far >= 2 && s.bots[h.loc] <= 2) {
      const a: Action = { type: 'resolve', spend: 'assemble' };
      if (!checkAction(s, a)) return a;
    }
  }

  const freeMove = hasFreeMove(h) && !t.freeMoveUsed;
  if (t.ap <= 0 && !freeMove) {
    // Second Wind when something big is right here
    if (!t.secondWindUsed && s.resolve >= c.secondWindCost) {
      const p = planAt(s, h, h.loc, 1, t.powerUsed);
      if (p.value >= 3.2) return { type: 'resolve', spend: 'secondWind' };
    }
    return { type: 'endTurn' };
  }
  const plan = bestHeroPlan(s, h, t.ap, t.powerUsed, freeMove);
  if (!plan || plan.value <= 0.05) {
    // nothing useful: recover if hurt, else end
    if (h.hp < h.maxHp && t.ap >= 1) return { type: 'recover' };
    return { type: 'endTurn' };
  }
  if (plan.moves > 0 && plan.next) {
    const a: Action = { type: 'move', to: plan.next };
    if (!checkAction(s, a)) return a;
    return { type: 'endTurn' };
  }
  const step = plan.first;
  if (!step) return { type: 'endTurn' };
  let a: Action;
  switch (step.kind) {
    case 'fightBots':
      a = { type: 'fight', loc: h.loc, target: 'bots' };
      break;
    case 'fightDoom':
      a = { type: 'fight', loc: h.loc, target: 'doom' };
      break;
    case 'sabotage':
      a = { type: 'sabotage' };
      break;
    case 'rescue':
      a = { type: 'rescue' };
      break;
    case 'recover':
      a = { type: 'recover' };
      break;
    case 'power':
      a = powerAction(s, h, step);
      break;
  }
  // Boost a roll that matters
  const isRoll = a.type === 'fight' || a.type === 'sabotage' || (a.type === 'power' && h.id !== 'witch' && h.id !== 'thor');
  if (isRoll && t.boost === 0 && s.resolve >= c.boostCost) {
    const big = step.value >= 4 || (step.kind === 'fightDoom' && s.resolve >= 2) || (step.target === 'doom');
    const reserve = s.doom.unbound ? 1 : 3;
    if (big && s.resolve - c.boostCost >= reserve - 1) {
      const b: Action = { type: 'resolve', spend: 'boost' };
      if (!checkAction(s, b)) return b;
    }
  }
  if (checkAction(s, a)) {
    return t.ap > 0 && h.hp < h.maxHp ? { type: 'recover' } : { type: 'endTurn' };
  }
  return a;
}

function powerAction(s: GameState, h: HeroState, step: LocalStep): Action {
  switch (h.id) {
    case 'iron':
    case 'hulk':
      return { type: 'power', loc: h.loc, target: step.target ?? 'bots' };
    case 'thor':
      return { type: 'power', target: step.target };
    case 'witch': {
      // push the order Doom can most cheaply use to hurt us
      const pref: OrderId[] = ['strike', 'bots', 'seize', 'accelerate', 'sorcery', 'deploy', 'fortify'];
      let slot = 0;
      let bestScore = -1;
      s.doom.track.forEach((o, i) => {
        const sc = (7 - i) * 1 + (7 - pref.indexOf(o)) * 0.6;
        if (sc > bestScore) {
          bestScore = sc;
          slot = i;
        }
      });
      return { type: 'power', slot };
    }
    default:
      return { type: 'power' };
  }
}

function teamChoose(s: GameState): Action {
  let best: { id: HeroId; v: number } | null = null;
  for (const h of s.heroes) {
    if (h.acted) continue;
    const p = bestHeroPlan(s, h, cfg().heroAP, false, hasFreeMove(h));
    // heroes in danger go first, and so do heroes that can finish something big
    const v = p.value + (h.hp <= threatAt(s, h, h.loc) + 1 ? 1.5 : 0);
    if (!best || v > best.v) best = { id: h.id, v };
  }
  return { type: 'chooseHero', hero: best!.id };
}

// ---------------------------------------------------------------------------
// DOOM BOT
// ---------------------------------------------------------------------------
export const DOOM_TUNING = { DMG_VAL: 0.38, LAMBDA: 0.25, LAMBDA_LAST: 0.16 };
const DMG_VAL_REF = () => DOOM_TUNING.DMG_VAL;

function heroThreatTo(s: GameState, loc: LocId): number {
  // how much hero pressure a location is under (heroes there count most)
  let t = 0;
  for (const h of s.heroes) {
    const d = h.loc === 'AT' ? 1 : DIST[h.loc][loc];
    const reach = moveRange(h);
    if (d === 0) t += 1;
    else if (d <= reach) t += h.acted ? 0.35 : 0.7;
    else if (d <= reach * 2) t += 0.25;
  }
  return t;
}

function engineHpValue(s: GameState, e: EngineState): number {
  const online = onlineEngines(s).length;
  const critical = !s.doom.unbound && online === cfg().fieldThreshold;
  return (critical ? 0.95 : 0.6) + 0.15 * roundsLeftEstimate(s) / 3;
}

function attackValue(s: GameState, h: HeroState, dice: number): number {
  const shield = h.id === 'cap' ? 1 : 0;
  const pKo = pAtLeast(dice, h.hp + shield);
  const expDmg = Math.max(0, dice * DIE_MEAN - shield);
  let v = pKo * (cfg().koClock + 2.2) + Math.min(expDmg, h.hp) * DMG_VAL_REF();
  // hurting heroes who are about to wreck an Engine or Doom
  if (engineAt(s, h.loc) || (s.doom.unbound && DIST[h.loc][s.doom.loc] <= 1)) v += expDmg * 0.12;
  if (h.acted) v *= 0.92; // they already used this round
  return v;
}

function doomDanger(s: GameState, at: LocId, bots: number): number {
  if (!s.doom.unbound) return 0;
  let d = 0;
  for (const h of s.heroes) {
    const dist = h.loc === 'AT' ? 1 : DIST[h.loc][at];
    const can = h.acted ? 0.45 : 1;
    if (dist === 0) d += can * heroFightDice(s, h) * DIE_MEAN * 2;
    else if (dist <= moveRange(h)) d += can * heroFightDice(s, h) * DIE_MEAN * 1.3;
    else if (h.id === 'iron' && dist <= 3) d += can * 2;
  }
  const guardFactor = bots >= 3 ? 0.3 : bots >= 1 ? 0.6 : 1;
  return d * guardFactor;
}

function doomHpVal(s: GameState): number {
  const frac = s.doom.hp / s.doom.maxHp;
  return 0.55 + (1 - frac) * 0.9;
}

interface Cand {
  a: OrderAction;
  v: number;
}

function deployPlan(s: GameState, n: number): { locs: LocId[]; value: number } {
  const allowed = Array.from(new Set<LocId>([s.doom.loc, 'EMB', ...onlineEngines(s).map((e) => e.loc)]));
  const extra: Record<string, number> = {};
  const locs: LocId[] = [];
  let value = 0;
  for (let i = 0; i < n; i++) {
    let bestL: LocId | null = null;
    let bestV = -1;
    for (const l of allowed) {
      const have = s.bots[l] + (extra[l] ?? 0);
      let v = 0.12;
      const e = engineAt(s, l);
      if (e) v += (0.35 + 0.55 * heroThreatTo(s, l)) * (engineHpValue(s, e) + 0.2);
      if (s.doom.unbound && l === s.doom.loc) v += 0.5 + 0.7 * heroThreatTo(s, l);
      if (s.civilians[l] > 0 && heroesAt(s, l).length === 0) v += 0.35;
      v *= Math.pow(0.72, have);
      if (v > bestV) {
        bestV = v;
        bestL = l;
      }
    }
    if (!bestL) break;
    locs.push(bestL);
    extra[bestL] = (extra[bestL] ?? 0) + 1;
    value += bestV;
  }
  return { locs, value };
}

function doomCandidates(s: GameState): Cand[] {
  const out: Cand[] = [];
  const c = cfg();
  const d = s.doom;
  const clockWinBonus = (gain: number) => (s.clock + gain >= s.clockMax ? 100 : 0);

  // Doombot Strike
  for (const from of LOC_IDS) {
    if (s.bots[from] <= 0) continue;
    for (const to of [from, ...LOCATIONS[from].adj]) {
      const n = s.bots[from] + (to !== from ? s.bots[to] : 0);
      let base = 0;
      if (to !== from) {
        // guarding value shift + capture setup
        const gainGuard = (engineAt(s, to) ? 0.4 * heroThreatTo(s, to) : 0) + (s.civilians[to] > 0 && !heroesAt(s, to).length ? 0.45 * Math.min(s.civilians[to], 1) : 0);
        const loseGuard = (engineAt(s, from) ? 0.5 * heroThreatTo(s, from) : 0) + (s.civilians[from] > 0 ? 0.3 : 0) + (s.doom.unbound && s.doom.loc === from ? 1.2 : 0);
        base = gainGuard - loseGuard;
      }
      const heroes = heroesAt(s, to);
      if (heroes.length) {
        for (const h of heroes) {
          out.push({ a: { type: 'order', order: 'bots', from, to, target: h.id }, v: base + attackValue(s, h, Math.min(n, c.botAttackDiceCap)) });
        }
      } else if (to !== from && base > 0) {
        out.push({ a: { type: 'order', order: 'bots', from, to }, v: base });
      }
    }
  }
  // Deploy
  const supply = Math.min(c.deployCount, botSupplyLeft(s));
  if (supply > 0) {
    const p = deployPlan(s, supply);
    if (p.locs.length) out.push({ a: { type: 'order', order: 'deploy', locs: p.locs }, v: p.value });
  }
  // Seize
  const caps = LOC_IDS.filter((l) => s.bots[l] > 0 && s.civilians[l] > 0).length;
  if (caps > 0) out.push({ a: { type: 'order', order: 'seize' }, v: caps * c.captureClock * 1.05 + clockWinBonus(caps * c.captureClock) });
  // Doom Strikes
  for (const to of [d.loc, ...LOCATIONS[d.loc].adj]) {
    const dangerShift = d.unbound ? (doomDanger(s, d.loc, s.bots[d.loc]) - doomDanger(s, to, s.bots[to])) * doomHpVal(s) * 0.5 : 0;
    for (const h of heroesAt(s, to)) {
      out.push({ a: { type: 'order', order: 'strike', to, target: h.id }, v: attackValue(s, h, doomAttackDice(s)) + dangerShift });
    }
    if (to !== d.loc && dangerShift > 0.3) out.push({ a: { type: 'order', order: 'strike', to }, v: dangerShift });
  }
  // Sorcery
  for (const h of s.heroes) {
    if (h.loc === d.loc || adjacent(d.loc, h.loc)) {
      out.push({ a: { type: 'order', order: 'sorcery', mode: 'bolt', target: h.id }, v: attackValue(s, h, doomBoltDice(s)) });
    }
  }
  if (d.unbound) {
    const here = doomDanger(s, d.loc, s.bots[d.loc]);
    if (here > 1) {
      let bestL: LocId | null = null;
      let bestD = here;
      for (const l of LOC_IDS) {
        if (l === d.loc) continue;
        const dd = doomDanger(s, l, s.bots[l]) + (s.gambits.some((g) => g.loc === l) ? -0.3 : 0);
        if (dd < bestD) {
          bestD = dd;
          bestL = l;
        }
      }
      if (bestL) out.push({ a: { type: 'order', order: 'sorcery', mode: 'teleport', to: bestL }, v: (here - bestD) * doomHpVal(s) * 0.55 });
    }
  }
  // Fortify
  for (const e of onlineEngines(s)) {
    if (e.hp < e.maxHp) {
      const amt = Math.min(c.fortifyAmount, e.maxHp - e.hp);
      const threat = heroThreatTo(s, e.loc);
      out.push({ a: { type: 'order', order: 'fortify', mode: 'engine', engine: e.id }, v: amt * engineHpValue(s, e) * (threat > 0.6 ? 1.15 : 0.7) });
    }
  }
  if (d.hp < d.maxHp && d.unbound) {
    const amt = Math.min(c.doomHeal, d.maxHp - d.hp);
    out.push({ a: { type: 'order', order: 'fortify', mode: 'heal' }, v: amt * doomHpVal(s) });
  }
  // Accelerate
  out.push({ a: { type: 'order', order: 'accelerate' }, v: c.accelerateClock * 1.0 + clockWinBonus(c.accelerateClock) });
  return out;
}

function doomAct(s: GameState): Action {
  const c = cfg();
  const d = s.doom;
  const heroesLeft = s.heroes.filter((h) => !h.acted).length; // activations left after this one
  const income = doomIncome(s);
  // energy is worth less when it would overflow the cap next round
  const overflow = Math.max(0, d.energy + income - c.energyCap);
  let best: Cand | null = null;
  let bestNet = 0;
  for (const cand of doomCandidates(s)) {
    if (checkAction(s, cand.a)) continue;
    const cost = orderCost(s, cand.a.order);
    const lambda = heroesLeft === 0 ? DOOM_TUNING.LAMBDA_LAST : DOOM_TUNING.LAMBDA;
    const effCost = Math.max(0, cost - overflow * 0.6);
    const net = cand.v - lambda * effCost;
    if (net > bestNet) {
      bestNet = net;
      best = cand;
    }
  }
  return best ? best.a : { type: 'doomPass' };
}

function doomPlaceEngines(s: GameState, rnd: () => number): Action {
  const combos: LocId[][] = [];
  for (let i = 0; i < ENGINE_SITES.length; i++)
    for (let j = i + 1; j < ENGINE_SITES.length; j++)
      for (let k = j + 1; k < ENGINE_SITES.length; k++) combos.push([ENGINE_SITES[i], ENGINE_SITES[j], ENGINE_SITES[k]]);
  const scored = combos.map((cb) => {
    let sc = 0;
    for (const l of cb) sc += DIST.AT[l] + DIST.EMB[l] * 0.4;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) sc += DIST[cb[i]][cb[j]] * 0.5;
    return { cb, sc: sc + rnd() * 1.5 };
  });
  scored.sort((a, b) => b.sc - a.sc);
  return { type: 'placeEngines', locs: scored[0].cb };
}

const GAMBIT_POWER: Record<GambitId, number> = { ambush: 3, gaze: 2.6, shock: 2.2, snare: 2.4, siphon: 1.0, decoy: 0.6 };

function doomPlot(s: GameState): Action {
  const c = cfg();
  const hand = [...s.doom.hand].sort((a, b) => GAMBIT_POWER[b] - GAMBIT_POWER[a]);
  const locScore: { l: LocId; v: number }[] = [];
  for (const l of LOC_IDS) {
    if (l === 'AT' || heroesAt(s, l).length || s.gambits.some((g) => g.loc === l)) continue;
    let v = 0;
    const e = engineAt(s, l);
    if (e) v += 1.3;
    if (s.civilians[l] > 0) v += 0.4 * s.civilians[l];
    if (s.doom.unbound && s.doom.loc === l) v += 1.4;
    // proximity of heroes (they move next round)
    let prox = 0;
    for (const h of s.heroes) {
      const dd = h.loc === 'AT' ? 1 : DIST[h.loc][l];
      if (dd <= moveRange(h)) prox += 0.6;
      else if (dd <= moveRange(h) + 1) prox += 0.25;
    }
    v *= 0.5 + prox * 0.5;
    v += prox * 0.3;
    locScore.push({ l, v });
  }
  locScore.sort((a, b) => b.v - a.v);
  const placements: { card: GambitId; loc: LocId }[] = [];
  for (const card of hand) {
    if (placements.length >= c.gambitPlacePerRound) break;
    // Doom's Gaze drags Doom into the open: avoid once exposed and hurt
    if (card === 'gaze' && s.doom.unbound && s.doom.hp < s.doom.maxHp * 0.6) continue;
    const spot = locScore.find((x) => !placements.some((p) => p.loc === x.l));
    if (!spot) break;
    placements.push({ card, loc: spot.l });
  }
  return { type: 'plot', placements };
}

// ---------------------------------------------------------------------------
export const aiStats = { illegal: 0, lastIllegal: '' };

export function aiChooseAction(s: GameState, rnd: () => number = Math.random): Action {
  let a: Action;
  switch (s.phase) {
    case 'setupEngines':
      a = doomPlaceEngines(s, rnd);
      break;
    case 'plot':
      a = doomPlot(s);
      break;
    case 'chooseHero':
      a = teamChoose(s);
      break;
    case 'heroTurn':
      a = heroAct(s);
      break;
    case 'doomTurn':
      a = doomAct(s);
      break;
    default:
      throw new Error('No action in phase ' + s.phase);
  }
  const err = checkAction(s, a);
  if (err) {
    // Safety net: never submit an illegal action. Counted so tests can fail on it.
    aiStats.illegal++;
    aiStats.lastIllegal = `${err} ${JSON.stringify(a)}`;
    if (s.phase === 'heroTurn') return { type: 'endTurn' };
    if (s.phase === 'doomTurn') return { type: 'doomPass' };
    if (s.phase === 'plot') return { type: 'plot', placements: [] };
    throw new Error(`AI produced an illegal action: ${err} ${JSON.stringify(a)}`);
  }
  return a;
}

export const _test = { travel, planAt, bestHeroPlan, doomCandidates, pAtLeast };
// referenced to keep tree-shaking honest in tests
void moveCost;
