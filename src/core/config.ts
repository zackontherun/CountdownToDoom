// Every tunable number lives here. The balance sim (npm run sim) reads the
// same object, so a change here is a change everywhere.

import type { HeroId } from './types';

export interface Config {
  heroAP: number;
  clockMax: number;
  clockBase: number; // ticks every round no matter what
  clockPerEngine: number; // extra tick per working Doom Engine
  koClock: number;
  captureClock: number;
  accelerateClock: number;
  doomHp: { 4: number; 5: number };
  engineHp: { 4: number; 5: number };
  energyIncome: { 4: number; 5: number };
  unboundIncomeBonus: number;
  unboundBurst: number; // energy Doom gains the moment the field drops
  energyCap: number;
  startEnergy: number;
  deployCount: number;
  botSupply: number;
  fortifyAmount: number;
  doomHeal: number;
  startBotsPerEngine: number;
  startBotsAtBase: number;
  newCiviliansPerRound: number;
  maxCiviliansPerLoc: number;
  startResolve: number;
  resolveCap: number;
  engineResolve: number;
  doomDice: number;
  boltDice: number;
  unboundDiceBonus: number;
  botAttackDiceCap: number;
  gambitDraw: number;
  gambitHandMax: number;
  gambitPlacePerRound: number;
  fieldThreshold: number; // the field stays up while working engines >= this
  ambushBots: number;
  shockDamage: number;
  siphonEnergy: number;
  decoyEnergy: number;
  boostDice: number;
  boostCost: number;
  secondWindCost: number;
  assembleCost: number;
  recoverHeal: number;
  recoverHealHQ: number;
  rescuePerAction: number;
  chaosDrain: number;
  powerResolveCost: number;
  chaosClock: number;
  freeMoveHeroes: HeroId[];
  heroMove: Partial<Record<HeroId, number>>;
  infiltrateBonus: number;
  xpLevels: [number, number]; // total XP needed for level 2 and level 3
  xpBots: number; // an action that destroys Doombots
  xpEngineHit: number; // an action that damages an Engine
  xpEngineKill: number; // bonus for destroying an Engine
  xpDoomHit: number; // an action that damages Doom
  xpRescue: number; // an action that rescues civilians
  xpKO: number; // getting knocked out (comeback)
  levelUpHeal: number; // extra healing on level-up, on top of the max-health gain
  doomRiseAt: number[]; // Clock marks where Doom Rises (+income each)
  doomRiseIncome: number;
  doomRiseDice: number; // extra dice on Doom's own attacks per Rise
}

export const DEFAULT_CONFIG: Config = {
  heroAP: 2,
  clockMax: 27,
  clockBase: 1,
  clockPerEngine: 1,
  koClock: 2,
  captureClock: 1,
  accelerateClock: 2,
  doomHp: { 4: 26, 5: 34 },
  engineHp: { 4: 10, 5: 12 },
  energyIncome: { 4: 7, 5: 8 },
  unboundIncomeBonus: 2,
  unboundBurst: 3,
  energyCap: 12,
  startEnergy: 0,
  deployCount: 3,
  botSupply: 16,
  fortifyAmount: 3,
  doomHeal: 3,
  startBotsPerEngine: 2,
  startBotsAtBase: 2,
  newCiviliansPerRound: 2,
  maxCiviliansPerLoc: 3,
  startResolve: 2,
  resolveCap: 10,
  engineResolve: 2,
  doomDice: 5,
  boltDice: 4,
  unboundDiceBonus: 1,
  botAttackDiceCap: 6,
  gambitDraw: 2,
  gambitHandMax: 4,
  gambitPlacePerRound: 2,
  fieldThreshold: 2,
  ambushBots: 2,
  shockDamage: 2,
  siphonEnergy: 3,
  decoyEnergy: 1,
  boostDice: 2,
  boostCost: 1,
  secondWindCost: 2,
  assembleCost: 3,
  recoverHeal: 2,
  recoverHealHQ: 4,
  rescuePerAction: 2,
  chaosDrain: 2,
  powerResolveCost: 1,
  chaosClock: 1,
  freeMoveHeroes: [],
  heroMove: {},
  infiltrateBonus: 1,
  xpLevels: [4, 8],
  xpBots: 1,
  xpEngineHit: 1,
  xpEngineKill: 2,
  xpDoomHit: 1,
  xpRescue: 1,
  xpKO: 2,
  levelUpHeal: 2,
  doomRiseAt: [9, 18],
  doomRiseIncome: 1,
  doomRiseDice: 1,
};

// Die faces: 0 = blank, 1 = HIT, 2 = POW (two hits).
export const DIE_FACES = [0, 0, 1, 1, 1, 2] as const;
export const DIE_MEAN = 5 / 6;
