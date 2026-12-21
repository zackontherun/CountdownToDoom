// npm run sim:party -- [games per row]
import { createParty, playParty, currentPlayer, round } from '../src/core/party';
import { suggest } from '../src/core/guidance';
import { HERO_IDS } from '../src/core/data';
import { randInt, seedRng, shuffleInPlace } from '../src/core/rng';

const games = Number(process.argv[2] || 1000);
console.log('players\tpolicy\twin rate\tturns\trounds\tboss HP\tvote\tall used power');
for (const n of [2, 3, 4, 5, 6]) {
  for (const policy of ['attack', 'suggested', 'cover', 'mixed']) {
    let wins = 0,
      turns = 0,
      rounds = 0,
      wasted = 0,
      minPowers = 0,
      breaks = 0;
    for (let seed = 1; seed <= games; seed++) {
      const rng = seedRng(seed * 77);
      const squad = shuffleInPlace(rng, [...HERO_IDS])
        .slice(0, n)
        .map((id) => ({ id, name: '' }));
      const s = createParty(squad, seed);
      let votes = 0;
      for (let j = 0; s.phase !== 'end' && j < 300; j++) {
        const t = s.engines
          .map((e, i) => ({ hp: e.hp, i }))
          .filter((t) => t.hp)
          .sort((a, b) => a.hp - b.hp);
        const roll = randInt(rng, 10);
        const cover =
          !s.countered &&
          currentPlayer(s).link &&
          s.ap === 1 &&
          (policy === 'cover' || (policy === 'mixed' && roll < 4));
        const choice =
          s.phase === 'vote'
            ? (votes++, roll > 4 || !s.clock ? 'salvo' : 'rewind')
            : cover
              ? 'assist'
              : currentPlayer(s).ready
                ? 'power'
                : 'strike';
        const target =
          s.phase === 'final' ? -1 : t[policy === 'mixed' && roll < 2 ? randInt(rng, t.length) : 0]?.i;
        playParty(s, policy === 'suggested' && s.phase !== 'vote' ? suggest(s, target) : choice, target);
      }
      if (!s.winner) throw Error('Game stuck');
      wins += +(s.winner === 'heroes');
      turns += s.turn + 1;
      rounds += round(s);
      wasted += Math.max(0, s.boss);
      breaks += votes;
      minPowers += +s.players.every((p) => p.powers > 0);
    }
    console.log(
      [
        n,
        policy,
        ...[wins, turns, rounds, wasted, breaks, minPowers].map((x) => (x / games).toFixed(2)),
      ].join('\t'),
    );
  }
}
