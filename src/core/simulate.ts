// Bot-vs-bot games for the balance report and the bug hunt.
import { aiChooseAction } from './ai';
import { HERO_IDS } from './data';
import { applyAction, checkInvariants, createGame } from './engine';
import { randInt, seedRng } from './rng';
import type { GameState, HeroId } from './types';

export interface SimResult {
  state: GameState;
  actions: number;
  violations: string[];
  errors: string[];
}

export function lineupForSeed(seed: number, n: 4 | 5): HeroId[] {
  const st = seedRng(seed ^ 0x5eed);
  const pool = [...HERO_IDS];
  const out: HeroId[] = [];
  while (out.length < n) out.push(pool.splice(randInt(st, pool.length), 1)[0]);
  return out;
}

export function simulateGame(seed: number, heroes: HeroId[], opts: { maxActions?: number; checkEvery?: boolean } = {}): SimResult {
  const s = createGame({ seed, heroes, seats: { doom: 'ai', heroes: Object.fromEntries(heroes.map((h) => [h, 'ai'])) } });
  const rst = seedRng(seed ^ 0xa1);
  const rnd = () => randInt(rst, 1_000_000) / 1_000_000;
  const max = opts.maxActions ?? 5000;
  const violations: string[] = [];
  const errors: string[] = [];
  let n = 0;
  while (s.phase !== 'gameOver' && n < max) {
    let a;
    try {
      a = aiChooseAction(s, rnd);
      applyAction(s, a);
    } catch (e) {
      errors.push(`${(e as Error).message} :: ${JSON.stringify(a)}`);
      break;
    }
    n++;
    if (opts.checkEvery !== false) {
      const v = checkInvariants(s);
      if (v.length) {
        violations.push(`after ${JSON.stringify(a)}: ${v.join('; ')}`);
        break;
      }
    }
  }
  if (s.phase !== 'gameOver' && !errors.length) errors.push(`did not finish in ${max} actions`);
  return { state: s, actions: n, violations, errors };
}
