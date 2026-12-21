import {
  canPlay,
  createParty,
  currentPlayer,
  diceCount,
  playParty,
  ticks,
  type Move,
  type Party,
} from './party';

// Keep the same engine in focus until it falls. Pick the weakest surviving
// one for the next objective, including when a phone rejoins from a saved game.
export function focus(s: Party, preferred?: number) {
  if (s.phase !== 'engines') return -1;
  if (preferred !== undefined && s.engines[preferred]?.hp) return preferred;
  return s.engines.reduce((i, e, k, a) => (e.hp && (!a[i].hp || e.hp < a[i].hp) ? k : i), 0);
}

export type Action = Exclude<Move, 'rewind' | 'salvo'>;
export function suggest(s: Party, target: number): Action {
  const fin = s.phase === 'final';
  const life = (fin ? s.boss : s.engines[target].hp) + s.armor;
  const left = s.limit - s.clock;
  const cost = ticks(s);
  const urgent = left <= cost;
  const player = currentPlayer(s);
  // A last attack can win immediately. Don't spend the last minute helping
  // someone who won't get a turn. Wanda's power can also buy an extra minute.
  const canFinish =
    fin &&
    life <=
      2 * diceCount(s, player.ready) +
        (player.ready && player.id === 'thor' ? 2 : 0) +
        (player.ready && player.id === 'hulk' ? diceCount(s, true) : 0);
  if (urgent && player.ready && player.id === 'witch' && s.clock) return 'power';
  if (canPlay(s, 'assist', target) && cost > 1 && left > 1) {
    if (urgent && !canFinish && s.ap === 1) return 'assist';
    if (!urgent && s.ap === 1 && !(fin && life <= 4)) return 'assist';
  }
  if (player.ready && (fin || life > 2 || urgent)) return 'power';
  return 'strike';
}

// Five decisions on a short practice board. This uses real dice, bonuses,
// turn handoff and vote rules but never reads or writes a live game.
export function rehearsal(step: number, vote: 'salvo' | 'rewind' = 'salvo') {
  const game = createParty(
    [
      { id: 'cap', name: '' },
      { id: 'iron', name: '' },
    ],
    124,
  );
  game.engines[0].max = game.engines[0].hp = 5;
  game.engines[1].max = game.engines[1].hp = 8;
  game.boss = game.maxBoss = 8;
  const path: Move[] = ['power', 'assist', 'power', vote, 'strike'];
  for (const move of path.slice(0, step)) playParty(game, move, focus(game));
  return game;
}
