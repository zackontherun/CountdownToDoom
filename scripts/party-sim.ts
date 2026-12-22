// npm run sim:party -- [games per cell] [level] [players]
// Plays Party with tables of different skill, and reports how often they win.
import { hint } from '../src/core/guidance';
import { HERO_IDS } from '../src/core/data';
import { createParty, minutesLeft, play, round, type Party, type Step } from '../src/core/party';
import { pilot, skills, type Skill } from '../src/core/pilot';
import { randInt, seedRng, shuffleInPlace, type RngState } from '../src/core/rng';
import { levels, timelineIds, type Level } from '../src/core/world';
import type { HeroId } from '../src/core/types';

export type Table = 'sharp' | 'friends' | 'fresh' | 'hints' | 'attack';
export function nextStep(s: Party, table: Table, dice: RngState): Step {
  if (table === 'hints' || table === 'attack') {
    if (s.roll) return { do: 'land' };
    if (s.event) return pilot(s, { slip: 0, notice: 0, argue: 1, touch: 1.5 }, dice); // votes at random
    if (s.together) return pilot(s, skills.fresh, dice);
    const h = hint(s).step;
    if (table === 'hints') return h;
    return 'at' in h ? { do: 'attack', at: h.at } : h.do === 'push' ? h : hint(s).step;
  }
  return pilot(s, skills[table] as Skill, dice);
}
export type Tally = {
  wins: number;
  turns: number;
  rounds: number;
  steps: number;
  spare: number;
  stood: number;
  jumps: number;
  combos: number;
  events: number;
  votes: number;
  pushes: number;
  reach: number[]; // how far the losses got: engines, armour, rifts, last stage
};
export function run(o: { games: number; n: number; level: Level; table: Table; from?: number; squad?: HeroId[] }) {
  const t: Tally = { wins: 0, turns: 0, rounds: 0, steps: 0, spare: 0, stood: 0, jumps: 0, combos: 0, events: 0, votes: 0, pushes: 0, reach: [0, 0, 0, 0] };
  for (let g = 0; g < o.games; g++) {
    const seed = (o.from ?? 1) + g;
    const dice = seedRng(seed * 7919);
    const squad = o.squad ?? shuffleInPlace(dice, [...HERO_IDS]).slice(0, o.n);
    const s = createParty(
      squad.map((id) => ({ id, name: '' })),
      seed,
      { level: o.level, timeline: timelineIds[randInt(dice, timelineIds.length)], festive: true },
    );
    let steps = 0;
    while (s.phase !== 'end') {
      if (++steps > 900) throw Error(`Stuck: seed ${seed}`);
      const x = nextStep(s, o.table, dice);
      if (x.do === 'pick') t.votes++;
      play(s, x);
    }
    const won = s.winner === 'heroes';
    t.wins += +won;
    if (!won) t.reach[s.stage]++;
    t.turns += s.turn + 1;
    t.rounds += round(s);
    t.steps += steps;
    t.spare += won ? minutesLeft(s) : 0;
    t.stood += +(s.stood && won);
    t.jumps += s.players.reduce((v, p) => v + p.jumps, 0);
    t.combos += s.players.reduce((v, p) => v + p.combos, 0) / 2;
    t.events += s.seen.length;
    t.pushes += s.pushes;
  }
  return t;
}

if (process.argv[1]?.endsWith('party-sim.ts')) {
  const games = Number(process.argv[2] || 400);
  const only = process.argv[3] as Level | undefined;
  const sizes = process.argv[4] ? [Number(process.argv[4])] : [2, 3, 4, 5, 6];
  const tables: Table[] = ['sharp', 'friends', 'fresh', 'hints', 'attack'];
  console.log('level      players  ' + tables.map((x) => x.padStart(8)).join('') + '   | friends: turns rounds spare  back  jumps combo event push | lost in engines/armour/rifts/last');
  for (const level of (only ? [only] : Object.keys(levels)) as Level[]) {
    for (const n of sizes) {
      const cells = tables.map((table) => run({ games, n, level, table }));
      const f = cells[1];
      const g = games;
      const lost = Math.max(1, g - f.wins);
      console.log(
        level.padEnd(11) + String(n).padEnd(9) + cells.map((c) => ((100 * c.wins) / g).toFixed(0).padStart(7) + '%').join('') +
          '   |        ' + [f.turns / g, f.rounds / g, f.spare / Math.max(1, f.wins), (100 * f.stood) / Math.max(1, f.wins), f.jumps / g, f.combos / g, f.events / g, f.pushes / g].map((v) => v.toFixed(1).padStart(6)).join('') +
          ' | ' + f.reach.map((v) => ((100 * v) / lost).toFixed(0)).join('/'),
      );
    }
  }
}
