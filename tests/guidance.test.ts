import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../src/core/data';
import { focus, rehearsal, suggest } from '../src/core/guidance';
import { canPlay, createParty, currentPlayer, diceCount, down, playParty, ticks } from '../src/core/party';

const players = HERO_IDS.map((id) => ({ id, name: '' }));
describe('Party guidance', () => {
  it('starts with a complete board and teaches the real handoff before the vote', () => {
    const s = rehearsal(0);
    const first = focus(s);
    expect(down(s)).toBe(0);
    expect(s.engines[first].hp).toBe(5);
    expect(suggest(s, first)).toBe('power');
    const hit = playParty(s, 'power', first);
    expect(hit.find((e) => e.kind === 'dice')).toMatchObject({ hits: 5 });
    expect(s).toEqual(rehearsal(1));
    expect(focus(s, first)).toBe(1);
    expect(suggest(s, focus(s))).toBe('assist');
    playParty(s, 'assist', focus(s));
    expect(s).toEqual(rehearsal(2));
    expect(currentPlayer(s).id).toBe('iron');
    expect(s.limit - s.clock).toBe(10);
    expect(diceCount(s, true)).toBe(12);
    playParty(s, 'power', focus(s));
    expect(s).toEqual(rehearsal(3));
    expect(s.phase).toBe('vote');
    expect(down(s)).toBe(2);
  });
  it.each(['rewind', 'salvo'] as const)(
    'teaches both outcomes of the %s vote without using a move',
    (vote) => {
      const s = rehearsal(4, vote);
      expect(s.ap).toBe(1);
      expect(s.boss).toBe(vote === 'salvo' ? 3 : 8);
      expect(s.clock).toBe(vote === 'salvo' ? 1 : 0);
      expect(diceCount(s, false)).toBe(8);
      expect(rehearsal(5, vote).winner).toBe('heroes');
    },
  );
  it('keeps the selected target and does not spend the last move on an impossible handoff', () => {
    const s = createParty(players, 10);
    expect(focus(s, 2)).toBe(2);
    s.engines[2].hp = 0;
    expect(focus(s, 2)).not.toBe(2);
    s.phase = 'final';
    s.plan = 'surge';
    s.clock = s.limit - 2;
    s.ap = 1;
    s.boss = 1;
    expect(suggest(s, -1)).toBe('power');
    s.boss = 70;
    expect(suggest(s, -1)).toBe('assist');
    s.clock++;
    expect(suggest(s, -1)).toBe('power');
  });
  it('always suggests legal actions and reaches an ending at every table size', () => {
    for (let size = 2; size <= 6; size++) {
      for (let seed = 1; seed <= 20; seed++) {
        const s = createParty(players.slice(0, size), seed);
        let target = focus(s);
        for (let step = 0; step < 180 && !s.winner; step++) {
          const move =
            s.phase === 'vote'
              ? s.clock && (step % 2 || s.limit - s.clock <= ticks(s))
                ? 'rewind'
                : 'salvo'
              : suggest(s, target);
          if (!canPlay(s, move, target)) throw Error(`Illegal ${move} for ${size} seats, seed ${seed}`);
          playParty(s, move, target);
          target = focus(s, target);
        }
        expect(s.winner).toBeTruthy();
      }
    }
  });
});
