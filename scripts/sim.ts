// npm run sim [-- games=1000 seed=1]
// Balance report: bot vs bot, 4 and 5 heroes, the real rules code.
import { aiStats } from '../src/core/ai';
import { HERO_IDS, HEROES } from '../src/core/data';
import { cfg, setConfig } from '../src/core/engine';
import { lineupForSeed, simulateGame } from '../src/core/simulate';
import type { Config } from '../src/core/config';

const args = Object.fromEntries(process.argv.slice(2).map((a: string) => a.split('=')));
const GAMES = Number(args.games ?? 600);
const SEED0 = Number(args.seed ?? 1);
if (args.config) setConfig(JSON.parse(args.config) as Partial<Config>);

function pct(x: number) {
  return (100 * x).toFixed(1) + '%';
}
function quant(arr: number[], q: number) {
  const a = [...arr].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
}
function mean(arr: number[]) {
  return arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
}

const out: string[] = [];
const t0 = Date.now();
let totalErrors = 0;
let totalViolations = 0;
for (const n of [4, 5] as const) {
  const rounds: number[] = [];
  const kos: number[] = [];
  const unboundRounds: number[] = [];
  const firstEngine: number[] = [];
  const finalClock: number[] = [];
  const doomHpLeft: number[] = [];
  const captured: number[] = [];
  const rescued: number[] = [];
  const passes: number[] = [];
  const triggered: number[] = [];
  const actions: number[] = [];
  const engines: number[] = [];
  const l2: number[] = [];
  const l3: number[] = [];
  let l3games = 0;
  const clockFrom = { tick: 0, ko: 0, capture: 0, accelerate: 0 };
  const orders: Record<string, number> = {};
  let heroWins = 0;
  let neverUnbound = 0;
  const heroIn: Record<string, { games: number; wins: number }> = {};
  for (const h of HERO_IDS) heroIn[h] = { games: 0, wins: 0 };
  for (let g = 0; g < GAMES; g++) {
    const seed = SEED0 + g * 7919 + n;
    const lineup = lineupForSeed(seed, n);
    const r = simulateGame(seed, lineup);
    if (r.errors.length) {
      totalErrors++;
      if (totalErrors <= 5) console.error('ERROR', seed, r.errors[0]);
      continue;
    }
    if (r.violations.length) {
      totalViolations++;
      if (totalViolations <= 5) console.error('VIOLATION', seed, r.violations[0]);
      continue;
    }
    const s = r.state;
    const win = s.winner === 'heroes';
    if (win) heroWins++;
    rounds.push(s.round);
    kos.push(s.heroes.reduce((a, h) => a + h.kos, 0));
    if (s.stats.unboundRound) unboundRounds.push(s.stats.unboundRound);
    else neverUnbound++;
    if (s.stats.engineDestroyedRounds.length) firstEngine.push(s.stats.engineDestroyedRounds[0]);
    engines.push(s.stats.engineDestroyedRounds.length);
    for (const u of s.stats.levelUps) (u.level === 2 ? l2 : l3).push(u.round);
    if (s.stats.levelUps.some((u) => u.level === 3)) l3games++;
    finalClock.push(s.clock);
    if (!win) doomHpLeft.push(s.doom.hp / s.doom.maxHp);
    captured.push(s.stats.civiliansCaptured);
    rescued.push(s.stats.civiliansRescued);
    passes.push(s.stats.doomPasses);
    triggered.push(s.stats.gambitsTriggered);
    actions.push(r.actions);
    for (const k of Object.keys(clockFrom) as (keyof typeof clockFrom)[]) clockFrom[k] += s.stats.clockFrom[k];
    for (const [o, c] of Object.entries(s.stats.ordersUsed)) orders[o] = (orders[o] ?? 0) + c;
    for (const h of lineup) {
      heroIn[h].games++;
      if (win) heroIn[h].wins++;
    }
  }
  const played = rounds.length;
  out.push(`\n=== ${n} heroes: ${played} games ===`);
  out.push(`Hero win rate: ${pct(heroWins / played)}   (Doom ${pct(1 - heroWins / played)})`);
  out.push(`Rounds: median ${quant(rounds, 0.5)}  p10 ${quant(rounds, 0.1)}  p90 ${quant(rounds, 0.9)}  mean ${mean(rounds).toFixed(2)}`);
  out.push(`Field dropped: ${pct(unboundRounds.length / played)} of games, median round ${unboundRounds.length ? quant(unboundRounds, 0.5) : '-'}; first Engine falls median round ${firstEngine.length ? quant(firstEngine, 0.5) : '-'}`);
  out.push(`Engines destroyed per game: mean ${mean(engines).toFixed(2)}`);
  out.push(`Level-ups: L2 ${(l2.length / played).toFixed(1)}/game (median round ${l2.length ? quant(l2, 0.5) : '-'}), L3 ${(l3.length / played).toFixed(1)}/game (median round ${l3.length ? quant(l3, 0.5) : '-'}); games with an Ultimate Form ${pct(l3games / played)}`);
  out.push(`KOs per game: mean ${mean(kos).toFixed(2)}  p90 ${quant(kos, 0.9)}`);
  out.push(`Final clock: median ${quant(finalClock, 0.5)} / ${cfg().clockMax}; Doom HP left when Doom wins: median ${doomHpLeft.length ? pct(quant(doomHpLeft, 0.5)) : '-'}`);
  const cf = Object.entries(clockFrom).map(([k, v]) => `${k} ${(v / played).toFixed(1)}`).join(', ');
  out.push(`Clock sources per game: ${cf}`);
  out.push(`Civilians: captured ${mean(captured).toFixed(1)}, rescued ${mean(rescued).toFixed(1)} per game`);
  out.push(`Doom passes ${mean(passes).toFixed(1)}/game; gambits triggered ${mean(triggered).toFixed(1)}/game; actions ${mean(actions).toFixed(0)}/game`);
  out.push(`Orders per game: ${Object.entries(orders).map(([o, c]) => `${o} ${(c / played).toFixed(1)}`).join(', ')}`);
  out.push(`Hero win rate when in the team: ${HERO_IDS.map((h) => `${HEROES[h].initials} ${pct(heroIn[h].wins / Math.max(1, heroIn[h].games))}`).join('  ')}`);
}
out.push(`\nErrors: ${totalErrors}  Invariant violations: ${totalViolations}  AI illegal-action fallbacks: ${aiStats.illegal}${aiStats.lastIllegal ? ' (last: ' + aiStats.lastIllegal + ')' : ''}`);
out.push(`Time: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(out.join('\n'));
