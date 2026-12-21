import { describe, expect, it } from 'vitest';
import { addPlayer, applyIntent, replay, validTable, type Table, type Intent } from '../src/core/table';
import { currentPlayer } from '../src/core/party';

function room(n = 2) {
  const t: Table = { seats: [], seed: null, steps: [] };
  for (let i = 0; i < n; i++) addPlayer(t, 'player' + i);
  return t;
}
const act = (t: Table, from: number, input: Intent) => applyIntent(t, from, input, t.seed, t.steps.length);
const start = { kind: 'start', seed: 117 } as const;
const hit = { kind: 'move', move: 'power', target: 0 } as const;

describe('Party on phones', () => {
  it('requires two to six distinct seats and reserves Start for the host', () => {
    const t = room(1);
    expect(act(t, 0, start)).toBe(false);
    expect(addPlayer(t, 'Second')).toBe(true);
    expect(act(t, 1, { kind: 'hero', id: 'cap' })).toBe(false);
    expect(act(t, 1, { kind: 'hero', id: 'thor' })).toBe(true);
    expect(act(t, 1, start)).toBe(false);
    expect(act(t, 1, { kind: 'drop', index: 1 })).toBe(false);
    expect(act(t, 0, start)).toBe(true);
    expect(addPlayer(t, 'Late')).toBe(false);
    expect(act(t, 0, { kind: 'drop', index: 1 })).toBe(false);
    expect(addPlayer(room(6), 'Seventh')).toBe(false);
  });
  it('rejects duplicate, stale and out-of-turn moves without consuming dice', () => {
    const t = room();
    act(t, 0, start);
    expect(act(t, 1, hit)).toBe(false);
    expect(act(t, 0, { ...hit, target: 8 })).toBe(false);
    expect(act(t, 0, hit)).toBe(true);
    expect(act(t, 0, hit)).toBe(false);
    expect(applyIntent(t, 0, { ...hit, move: 'strike' }, t.seed, 0)).toBe(false);
    expect(applyIntent(t, 0, { ...hit, move: 'strike' }, 24, 1)).toBe(false);
    expect(t.steps.length).toBe(1);
    expect(replay(t)?.ap).toBe(1);
  });
  it('allows advice between turns and the host to cover an offline player', () => {
    const t = room();
    act(t, 0, start);
    expect(act(t, 1, { kind: 'call', call: 'help' })).toBe(true);
    expect(t.steps.length).toBe(0);
    act(t, 0, hit);
    expect(t.seats[1].call).toBeUndefined();
    act(t, 0, { ...hit, move: 'assist' });
    expect(act(t, 0, hit)).toBe(false);
    t.seats[1].online = false;
    expect(act(t, 1, hit)).toBe(false);
    expect(act(t, 0, hit)).toBe(true);
    const recovered: Table = JSON.parse(JSON.stringify(t));
    recovered.seats[1].online = true;
    expect(replay(t)).toEqual(replay(recovered));
    expect(act(recovered, 0, { ...hit, move: 'strike' })).toBe(false);
  });
  it('distinguishes a teammate suggestion from a live change of target', () => {
    const t = room(3);
    act(t, 0, start);
    const before = replay(t);
    expect(act(t, 0, { kind: 'aim', target: 1 })).toBe(true);
    expect(act(t, 1, { kind: 'aim', target: 2 })).toBe(true);
    expect(t.aim).toBe(1);
    expect(t.seats[1].mark).toBe(2);
    expect(act(t, 1, { kind: 'aim', target: 2 })).toBe(true);
    expect(t.seats[1].mark).toBeUndefined();
    expect(act(t, 2, { kind: 'aim', target: -1 })).toBe(false);
    expect(act(t, 0, { kind: 'aim', target: 3 })).toBe(false);
    expect(validTable({ ...t, aim: 1.5 })).toBe(false);
    expect(act(t, 1, { kind: 'aim', target: 0 })).toBe(true);
    expect(replay(t)).toEqual(before);
    expect(act(t, 0, { ...hit, target: 1 })).toBe(true);
    expect(t.aim).toBeUndefined();
    expect(t.seats[1].mark).toBeUndefined();
    expect(t.steps).toHaveLength(1);
    expect(applyIntent(t, 1, { kind: 'aim', target: 0 }, t.seed, 0)).toBe(false);
  });
  it('rejects bogus seats and malformed histories', () => {
    expect(validTable(room())).toBe(true);
    expect(validTable({ ...room(), steps: [hit] })).toBe(false);
    expect(validTable({ ...room(), seed: 4, steps: [{ move: 'power', target: '__proto__' }] })).toBe(false);
    expect(validTable({ ...room(), seats: [{ id: 'invalid', name: 'guest', online: true }] })).toBe(false);
  });
  it.each([2, 3, 4, 5, 6])('resolves votes and replays all moves for %i phones', (n) => {
    const t = room(n);
    act(t, 0, start);
    let didVote = false;
    for (let i = 0; i < 128; i++) {
      const game = replay(t)!;
      if (game.phase === 'end') break;
      const current = game.turn % n;
      if (game.phase === 'vote') {
        const old = t.steps.length;
        for (let j = 0; j < n; j++) {
          const vote = j < n / 2 ? 'salvo' : 'rewind';
          if (j === 0) expect(act(t, 0, { ...hit, move: 'rewind', target: -1 })).toBe(true);
          expect(t.steps.length).toBe(old);
          expect(act(t, j, { ...hit, move: vote, target: -1 })).toBe(true);
        }
        expect(replay(t)!.vote).toBe(n % 2 || current < n / 2 ? 'salvo' : 'rewind');
        expect(t.steps.length).toBe(old + 1);
        expect(t.result).toEqual([Math.ceil(n / 2), Math.floor(n / 2)]);
        didVote = true;
      } else {
        const target = game.phase === 'final' ? -1 : game.engines.findIndex((e) => e.hp > 0);
        const hero = currentPlayer(game);
        const move = hero.ready ? 'power' : hero.link && game.plan === 'rush' ? 'assist' : 'strike';
        expect(act(t, current, { kind: 'move', target, move })).toBe(true);
      }
    }
    expect(didVote).toBe(true);
    expect(replay(t)!.phase).toBe('end');
    expect(replay(JSON.parse(JSON.stringify(t)))).toEqual(replay(t));
    expect(act(t, 0, { kind: 'start', seed: 2 })).toBe(true);
    expect(t.steps).toEqual([]);
    expect(t.result).toBeUndefined();
  });
});
