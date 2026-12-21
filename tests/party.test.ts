import { describe, it, expect } from 'vitest';
import { HERO_IDS } from '../src/core/data';
import {
  canPlay,
  createParty,
  currentPlayer,
  diceCount,
  down,
  playParty,
  powerInfo,
  rewind,
  salvo,
  ticks,
  type Party,
} from '../src/core/party';

const seats = HERO_IDS.map((id) => ({ id, name: '' }));
const party = (count = 4, seed = 42) => createParty(seats.slice(0, count), seed);
const site = (s: Party, reward: string) => s.engines.findIndex((e) => e.reward === reward);

describe('shared-screen Party Mode', () => {
  it('takes two to six unique seats, trims names and randomises three unique sites', () => {
    expect(() => createParty(seats.slice(0, 1), 42)).toThrow();
    expect(() => createParty([...seats, seats[0]], 42)).toThrow();
    expect(() => createParty([seats[0], seats[0]], 42)).toThrow();
    const s = createParty([{ ...seats[1], name: '  Sam ' }, seats[5]], 1);
    expect(currentPlayer(s).name).toEqual('Sam');
    expect(new Set(s.engines.map((e) => e.loc)).size).toBe(3);
    expect(new Set(s.engines.map((e) => e.reward)).size).toBe(3);
  });
  it('blocks invalid attacks without advancing the random state', () => {
    const s = party();
    s.engines[0].hp = 0;
    const before = JSON.stringify(s);
    for (const index of [0, -1, 9]) expect(() => playParty(s, 'strike', index)).toThrow();
    expect(() => playParty(s, 'salvo', -1)).toThrow();
    expect(JSON.stringify(s)).toBe(before);
  });
  it('passes the screen after two actions, with a single team up and a single signature per phase', () => {
    const s = party(2);
    expect(ticks(s)).toBe(2);
    playParty(s, 'assist', 0);
    expect(s.ap).toBe(1);
    expect(canPlay(s, 'assist', 0)).toBe(false);
    expect(ticks(s)).toBe(1);
    playParty(s, 'power', 0);
    expect(s.clock).toBe(1);
    expect(s.ap).toBe(2);
    expect(currentPlayer(s).id).toBe('iron');
    expect(diceCount(s, false)).toBe(8); // Two from the block and two from the first signature.
    playParty(s, 'strike', 1);
    expect(diceCount(s, false)).toBe(4);
    playParty(s, 'strike', 2);
    expect(currentPlayer(s).id).toBe('cap');
    expect(canPlay(s, 'assist', 0)).toBe(false);
    expect(canPlay(s, 'power', 0)).toBe(false);
  });
  it('saves and resumes between actions with identical dice and outcomes', () => {
    const s = party(6, 510);
    playParty(s, 'power', 1);
    const loaded = JSON.parse(JSON.stringify(s));
    expect(playParty(loaded, 'strike', 2)).toEqual(playParty(s, 'strike', 2));
    expect(loaded).toEqual(s);
  });
  it('applies the telegraphed shield or drain to the following turn', () => {
    const s = party();
    s.plan = 'armor';
    playParty(s, 'strike', 0);
    playParty(s, 'strike', 1);
    expect(s.armor).toBe(3);
    s.plan = 'drain';
    const beats = playParty(s, 'power', 2);
    const roll = beats.find((e) => e.kind === 'dice')!;
    const raw = roll.dice.reduce((total, x) => total + x, 0);
    expect(roll.hits).toBe(Math.max(0, raw - 3));
    expect(s.armor).toBe(Math.max(0, 3 - raw));
    playParty(s, 'strike', 0);
    expect(s.armor).toBe(0);
    expect(diceCount(s, false)).toBe(2);
    playParty(s, 'strike', 2);
    expect(diceCount(s, false)).toBe(4);
  });
  it('charges the next roll, pauses for a vote and resumes the same turn with stronger powers', () => {
    const s = party();
    s.turn = 2; // This signature includes two guaranteed hits.
    const t = site(s, 'charge');
    s.engines[site(s, 'short')].hp = 0;
    s.engines[t].hp = 1;
    s.players.forEach((p) => (p.link = false));
    const actions = playParty(s, 'power', t);
    expect(actions.at(-1)).toMatchObject({ theme: 'break' });
    expect(s.phase).toBe('vote');
    expect(down(s)).toBe(2);
    expect(canPlay(s, 'strike', -1)).toBe(false);
    expect(canPlay(s, 'rewind', -1)).toBe(false);
    playParty(s, 'salvo', -1);
    expect(s.boss).toBe(s.maxBoss - salvo(s));
    expect(s.ap).toBe(1);
    expect(s.turn).toBe(2);
    expect(s.players.every((p) => p.ready && p.link)).toBe(true);
    expect(diceCount(s, true)).toBe(powerInfo('thor', false).dice + 2 + 4);
    expect(canPlay(s, 'strike', 0)).toBe(false);
    expect(canPlay(s, 'salvo', -1)).toBe(false);
    playParty(s, 'power', -1);
    expect(s.bonus).toBe(0);
    expect(s.turn).toBe(3);
  });
  it('grants time before voting, even on the last action, and defers the counter until after the vote', () => {
    const s = party();
    s.turn = 2;
    s.clock = s.limit - 1;
    s.ap = 1;
    s.engines[site(s, 'short')].hp = 0;
    const t = site(s, 'time');
    s.engines[t].hp = 1;
    playParty(s, 'power', t);
    expect(s.clock).toBe(s.limit - 3);
    expect(s.ap).toBe(0);
    expect(s.phase).toBe('vote');
    const after = s.clock - rewind(s) + ticks(s);
    playParty(s, 'rewind', -1);
    expect(s.clock).toBe(after);
    expect(s.turn).toBe(3);
    expect(s.ap).toBe(2);
    expect(s.boss).toBe(s.maxBoss);
  });
  it('allows a last-action win before midnight and does not permit moves after the result', () => {
    const s = party();
    s.turn = 2;
    s.clock = s.limit - 1;
    s.ap = 1;
    s.phase = 'final';
    s.boss = 1;
    const loss = structuredClone(s);
    playParty(s, 'power', -1);
    expect(s.winner).toBe('heroes');
    expect(s.boss).toBe(0);
    expect(currentPlayer(s).damage).toBe(1);
    expect(canPlay(s, 'strike', -1)).toBe(false);
    playParty(loss, 'assist', -1);
    expect(loss.winner).toBe('doom');
    expect(loss.clock).toBe(loss.limit);
    expect(canPlay(loss, 'power', -1)).toBe(false);
  });
  it.each([2, 3, 4, 5, 6])('finishes at %i players without negative HP or duplicate votes', (n) => {
    for (let seed = 0; seed < 40; seed++) {
      const s = party(n, seed);
      let votes = 0;
      for (let i = 0; i < 100 && s.phase !== 'end'; i++) {
        if (s.phase === 'vote') {
          votes++;
          playParty(s, seed % 2 && rewind(s) ? 'rewind' : 'salvo', -1);
          continue;
        }
        const target = s.phase === 'final' ? -1 : s.engines.findIndex((e) => e.hp > 0);
        const move = currentPlayer(s).ready
          ? 'power'
          : s.ap === 1 && ticks(s) > 1 && canPlay(s, 'assist', target)
            ? 'assist'
            : 'strike';
        playParty(s, move, target);
      }
      expect(votes).toBeLessThanOrEqual(1);
      expect(s.phase).toBe('end');
      expect(s.engines.every((e) => e.hp >= 0)).toBe(true);
      expect(s.winner === 'heroes' ? s.boss === 0 : s.clock === s.limit).toBe(true);
      expect(s.players.every((p) => p.powers <= 2 && p.assists <= 2)).toBe(true);
    }
  });
});
