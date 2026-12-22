import { describe, expect, it } from 'vitest';
import { HERO_IDS } from '../src/core/data';
import { current, eventOf, joining, type Party, type Step } from '../src/core/party';
import { pilot, skills } from '../src/core/pilot';
import { seedRng } from '../src/core/rng';
import {
  addPlayer,
  applyIntent,
  countVotes,
  Follower,
  frameFor,
  gameOf,
  newTable,
  pack,
  playable,
  replay,
  undecided,
  unpack,
  validTable,
  type Intent,
  type Table,
} from '../src/core/table';

function room(n: number, seed = 11): Table {
  const t = newTable({ level: 'standard' });
  for (let i = 0; i < n; i++) addPlayer(t, `P${i}`, i * 1000);
  expect(send(t, 0, { kind: 'start', seed })).toBe(true);
  return t;
}
const plain = (g: Party) => JSON.stringify(g);
const send = (t: Table, from: number, x: Intent, revision = t.steps.length) => applyIntent(t, from, x, t.seed, revision);
const step = (t: Table, from: number, x: Step, revision?: number) => send(t, from, { kind: 'step', step: pack(x) }, revision);
/** Deal an event straight onto the table by finding a game that starts with it. */
function withEvent(n: number, kind: string): Table {
  for (let seed = 1; seed < 900; seed++) {
    const t = room(n, seed);
    const dice = seedRng(seed);
    for (let i = 0; i < 260; i++) {
      const s = gameOf(t)!;
      if (s.phase === 'end') break;
      if (s.event && eventOf(s)!.kind === kind) return t;
      const x = pilot(s, skills.friends, dice);
      t.steps.push(pack(x));
    }
  }
  throw Error('No ' + kind);
}

describe('steps on the wire', () => {
  it('pack small and come back the same', () => {
    const all: Step[] = [
      { do: 'attack', at: -1 },
      { do: 'power', at: 2 },
      { do: 'ultimate', at: 0 },
      { do: 'combo', with: 5, at: -1 },
      { do: 'block' },
      { do: 'land' },
      { do: 'push' },
      { do: 'jump', by: 3 },
      { do: 'join', by: 4, grade: 3 },
      { do: 'free', by: 0, who: 5 },
      { do: 'pick', option: -1, who: -1 },
      { do: 'pick', option: 1, who: -1, votes: [1, 0, -1, 1] },
      { do: 'pick', option: 0, who: 5, votes: [5, 5, 0, 1, 2, 5] },
    ];
    for (const x of all) {
      expect(pack(x).length).toBeLessThan(10);
      expect(unpack(pack(x))).toEqual(x);
    }
    for (const junk of ['', 'a', 'a3', 'z1', 'j9', 'g14', 'e', 'a0 ', 'l1', '__proto__', 5 as unknown as string, 'e0-9'])
      expect(unpack(junk), String(junk)).toBeNull();
  });
});

describe('who may do what', () => {
  it('lets the active hero act, the host cover for a dropped phone, and nobody else', () => {
    const t = room(3);
    expect(step(t, 1, { do: 'attack', at: 0 })).toBe(false);
    expect(step(t, 0, { do: 'block' })).toBe(true);
    expect(step(t, 0, { do: 'attack', at: 0 }, 0)).toBe(false); // an old screen
    expect(step(t, 0, { do: 'attack', at: 0 })).toBe(true);
    if (gameOf(t)!.roll) expect(step(t, 0, { do: 'land' })).toBe(true);
    expect(current(gameOf(t)!)).toBe(1);
    expect(step(t, 0, { do: 'attack', at: 0 })).toBe(false);
    t.seats[1].online = false;
    expect(step(t, 0, { do: 'attack', at: 0 })).toBe(true);
    expect(send(t, 1, { kind: 'call', call: 2 })).toBe(false);
    expect(applyIntent(t, 0, { kind: 'step', step: 'b' }, 999, t.steps.length)).toBe(false);
  });
  it('counts two jump-ins sent in the same instant, but not one that arrives after the hit', () => {
    const t = room(4);
    step(t, 0, { do: 'attack', at: 0 });
    const seen = t.steps.length;
    expect(step(t, 1, { do: 'jump', by: 1 }, seen)).toBe(true);
    expect(step(t, 2, { do: 'jump', by: 2 }, seen)).toBe(true);
    expect(step(t, 2, { do: 'jump', by: 2 }, seen)).toBe(false); // a double tap
    expect(step(t, 1, { do: 'jump', by: 3 }, seen)).toBe(false); // in someone else's name
    expect(step(t, 0, { do: 'land' })).toBe(true);
    step(t, 0, { do: 'attack', at: 0 });
    expect(step(t, 3, { do: 'jump', by: 3 }, seen)).toBe(false); // meant for the last roll
  });
  it('needs a yes before spending a friend’s energy on a combo', () => {
    const t = room(3);
    step(t, 0, { do: 'attack', at: 0 });
    if (gameOf(t)!.roll) step(t, 0, { do: 'land' });
    const pair: Step = { do: 'combo', at: 0, with: 2 };
    expect(step(t, 0, pair)).toBe(true);
    expect(t.ask).toEqual({ who: 2, at: 0 });
    const before = t.steps.length;
    expect(send(t, 1, { kind: 'answer', yes: true })).toBe(false);
    expect(send(t, 2, { kind: 'answer', yes: false })).toBe(true);
    expect([t.ask, t.steps.length]).toEqual([undefined, before]);
    step(t, 0, pair);
    expect(send(t, 2, { kind: 'answer', yes: true })).toBe(true);
    expect(t.steps.at(-1)).toBe('c20');
    // a phone that isn't there can't answer, so the game doesn't wait for it
    const u = room(3);
    step(u, 0, { do: 'attack', at: 0 });
    if (gameOf(u)!.roll) step(u, 0, { do: 'land' });
    u.seats[2].online = false;
    expect(step(u, 0, pair)).toBe(true);
    expect(u.steps.at(-1)).toBe('c20');
    // changing your mind cancels the question
    const v = room(3);
    step(v, 0, { do: 'attack', at: 0 });
    if (gameOf(v)!.roll) step(v, 0, { do: 'land' });
    step(v, 0, pair);
    step(v, 0, { do: 'block' });
    expect(v.ask).toBeUndefined();
    // or take it back with a tap, which only the player who asked can do
    const w = room(3);
    step(w, 0, { do: 'attack', at: 0 });
    if (gameOf(w)!.roll) step(w, 0, { do: 'land' });
    expect(send(w, 0, { kind: 'cancel' })).toBe(false); // nothing to take back
    step(w, 0, pair);
    const seen = w.steps.length;
    expect(send(w, 1, { kind: 'cancel' })).toBe(false);
    expect(send(w, 2, { kind: 'cancel' })).toBe(false);
    expect(send(w, 0, { kind: 'cancel' })).toBe(true);
    expect([w.ask, w.steps.length]).toEqual([undefined, seen]);
    expect(send(w, 2, { kind: 'answer', yes: true })).toBe(false); // too late to say yes
    expect(step(w, 0, { do: 'block' })).toBe(true);
  });
  it('points and shouts without moving the game', () => {
    const t = room(3);
    const next = gameOf(t)!.engines.findIndex((e) => e.hp);
    expect(send(t, 1, { kind: 'aim', target: next })).toBe(true);
    expect([t.seats[1].mark, t.aim]).toEqual([next, undefined]);
    expect(send(t, 0, { kind: 'aim', target: 2 })).toBe(true);
    expect(t.aim).toBe(2);
    expect(send(t, 1, { kind: 'aim', target: next })).toBe(true);
    expect(t.seats[1].mark).toBeUndefined();
    expect(send(t, 2, { kind: 'call', call: 4 })).toBe(true);
    expect(send(t, 2, { kind: 'call', call: 44 })).toBe(false);
    expect(t.steps).toEqual([]);
  });
});

describe('team votes', () => {
  it('keeps every vote on the host until everyone is in', () => {
    const t = withEvent(4, 'vote');
    const steps = t.steps.length;
    send(t, 2, { kind: 'vote', option: 1, who: -1 });
    const forOthers = JSON.stringify(frameFor(t, 1));
    expect(forOthers).toContain('"voted":true');
    expect(forOthers).not.toContain('"vote":');
    expect(frameFor(t, 2).seats[2].vote).toEqual({ option: 1, who: -1 });
    expect(frameFor(t, 0).seats[2].vote).toBeUndefined();
    send(t, 0, { kind: 'vote', option: 0, who: -1 });
    send(t, 2, { kind: 'vote', option: 0, who: -1 }); // a change of heart
    send(t, 1, { kind: 'vote', option: 1, who: -1 });
    expect(undecided(t)).toBe(1);
    expect(t.steps).toHaveLength(steps);
    send(t, 3, { kind: 'vote', option: 1, who: -1 });
    // two each: whoever's turn it is settles it
    const lead = current(replay({ ...t, steps: t.steps.slice(0, steps) })!);
    const votes = [0, 1, 0, 1];
    expect(unpack(t.steps[steps])).toEqual({ do: 'pick', option: votes[lead], who: -1, votes });
    expect(t.seats.every((s) => !s.vote)).toBe(true);
  });
  it('doesn’t wait for a dropped phone, and the host can close a vote', () => {
    const t = withEvent(3, 'vote');
    const steps = t.steps.length;
    t.seats[2].online = false;
    send(t, 0, { kind: 'vote', option: 1, who: -1 });
    expect(send(t, 1, { kind: 'count' })).toBe(false);
    expect(send(t, 0, { kind: 'count' })).toBe(true);
    expect(unpack(t.steps[steps])).toMatchObject({ option: 1, votes: [1, -1, -1] });
    // nobody answered at all: the game picks something sensible and moves on
    const u = withEvent(3, 'vote');
    const before = u.steps.length;
    expect(countVotes(u)).toBe(true);
    expect(u.steps).toHaveLength(before + 1);
    expect(countVotes(room(2))).toBe(false);
  });
  it('only lets you volunteer yourself, and takes the first who does', () => {
    const t = withEvent(3, 'offer');
    const steps = t.steps.length;
    expect(send(t, 1, { kind: 'vote', option: 0, who: 2 })).toBe(false);
    expect(send(t, 1, { kind: 'vote', option: -1, who: -1 })).toBe(true);
    expect(t.steps).toHaveLength(steps);
    if (gameOf(t)!.players[2].ult) {
      expect(send(t, 2, { kind: 'vote', option: 0, who: 2 })).toBe(true);
      expect(unpack(t.steps[steps])).toEqual({ do: 'pick', option: 0, who: 2 });
    }
    const u = withEvent(3, 'offer');
    for (const i of [0, 1, 2]) send(u, i, { kind: 'vote', option: -1, who: -1 });
    expect(unpack(u.steps.at(-1)!)).toEqual({ do: 'pick', option: -1, who: -1 });
  });
  it('lets one person judge a dare, and picks heroes by vote', () => {
    const t = withEvent(3, 'dare');
    const lead = current(gameOf(t)!);
    expect(send(t, (lead + 1) % 3, { kind: 'vote', option: 0, who: -1 })).toBe(false);
    expect(send(t, lead, { kind: 'vote', option: 0, who: -1 })).toBe(true);
    const h = withEvent(3, 'hero');
    for (const [i, who] of [[0, 2], [1, 2], [2, 0]]) expect(send(h, i, { kind: 'vote', option: 0, who })).toBe(true);
    expect(unpack(h.steps.at(-1)!)).toEqual({ do: 'pick', option: 0, who: 2, votes: [2, 2, 0] });
  });
});

describe('the lobby', () => {
  it('gives everyone a different hero and only the host the controls', () => {
    const t = newTable();
    for (let i = 0; i < 6; i++) expect(addPlayer(t, 'x'.repeat(30))).toBe(true);
    expect(addPlayer(t, 'late')).toBe(false);
    expect(new Set(t.seats.map((s) => s.id)).size).toBe(6);
    expect(t.seats[0].name).toHaveLength(16);
    expect(send(t, 3, { kind: 'hero', id: t.seats[1].id })).toBe(false);
    expect(send(t, 3, { kind: 'drop', index: 1 })).toBe(false);
    expect(send(t, 0, { kind: 'drop', index: 5 })).toBe(true);
    expect(send(t, 2, { kind: 'hero', id: HERO_IDS[5] })).toBe(true);
    expect(send(t, 1, { kind: 'setup', level: 'legendary' })).toBe(false);
    expect(send(t, 0, { kind: 'setup', level: 'legendary', timeline: 'frost', festive: false })).toBe(true);
    expect(send(t, 0, { kind: 'setup', level: 'impossible' as never })).toBe(false);
    expect(t.setup).toEqual({ level: 'legendary', timeline: 'frost', festive: false });
    t.seats[1].online = false;
    expect(send(t, 0, { kind: 'start', seed: 4 })).toBe(false);
    t.seats[1].online = true;
    expect(send(t, 0, { kind: 'start', seed: 4 })).toBe(true);
    expect(send(t, 0, { kind: 'start', seed: 5 })).toBe(false);
    expect(send(t, 0, { kind: 'setup', level: 'casual' })).toBe(false);
    expect(addPlayer(t, 'too late')).toBe(false);
  });
  it('throws away anything that isn’t a proper table', () => {
    const t = room(3);
    step(t, 0, { do: 'block' });
    expect(validTable(JSON.parse(JSON.stringify(frameFor(t, 1))))).toBe(true);
    const broken: ((x: Record<string, never> & Table) => void)[] = [
      (x) => (x.steps = ['nope']),
      (x) => (x.steps = Array(900).fill('l')),
      (x) => (x.seats = []),
      (x) => (x.seats[1].id = x.seats[0].id),
      (x) => (x.seats[0].name = 'y'.repeat(40)),
      (x) => (x.seats[0].vote = { option: 88, who: 0 }),
      (x) => (x.setup = { ...x.setup, level: 'nope' as never }),
      (x) => (x.seed = 1.5),
      (x) => (x.seats[0].best = -4),
      (x) => (x.aim = 9),
    ];
    for (const ruin of broken) {
      const copy = JSON.parse(JSON.stringify(t));
      ruin(copy);
      expect(validTable(copy), ruin.toString()).toBe(false);
    }
    for (const junk of [null, 5, 'x', {}, { seats: 1 }]) expect(validTable(junk)).toBe(false);
    expect(playable(t)).toBe(true);
    expect(playable({ ...t, steps: ['x', 'l'] })).toBe(false);
  });
});

describe('whole rooms', () => {
  it('play to the end with every phone seeing the same game', () => {
    for (let n = 2; n <= 6; n++) {
      const t = room(n, 40 + n);
      const phones = t.seats.map(() => new Follower());
      const dice = seedRng(n);
      phones.forEach((p) => p.sync(t));
      for (let i = 0; i < 700; i++) {
        const s = gameOf(t)!;
        if (s.phase === 'end') break;
        if (i % 41 === 40) t.seats[n - 1].online = !t.seats[n - 1].online; // a flaky phone
        if (s.event) {
          const e = eventOf(s)!;
          t.seats.forEach((seat, from) => {
            if (!gameOf(t)!.event || !seat.online) return;
            send(t, from, e.kind === 'hero' ? { kind: 'vote', option: 0, who: (from + 1) % n } : { kind: 'vote', option: e.kind === 'offer' ? -1 : from % 2, who: -1 });
          });
          if (gameOf(t)!.event === s.event) send(t, 0, { kind: 'count' });
        } else if (s.together) {
          const by = joining(s);
          expect(step(t, t.seats[by].online ? by : 0, { do: 'join', by, grade: 2 })).toBe(true);
        } else {
          const x = pilot(s, skills.friends, dice);
          const from = 'by' in x ? x.by : current(s);
          if (!t.seats[from].online && from !== current(s)) step(t, current(s), { do: 'land' });
          else {
            step(t, t.seats[from].online ? from : 0, x);
            if (t.ask) send(t, t.ask.who, { kind: 'answer', yes: true });
          }
        }
        // frames survive the trip as text, and each phone keeps up
        phones.forEach((p, k) => {
          if (k === 1 && i % 7) return; // this one only checks in now and then
          const frame = JSON.parse(JSON.stringify(frameFor(t, k))) as Table;
          expect(validTable(frame)).toBe(true);
          p.sync(frame);
        });
      }
      phones.forEach((p) => p.sync(t));
      const s = gameOf(t)!;
      expect(s.phase, `${n} players`).toBe('end');
      expect(phones.every((p) => plain(p.game!) === plain(s))).toBe(true);
      expect(plain(replay(t)!)).toBe(plain(s));
      expect(JSON.stringify(frameFor(t, 0)).length).toBeLessThan(6000);
    }
  }, 60000);
  it('shows a phone that fell behind the latest position, and starts fresh for a new game', () => {
    const t = room(2);
    const phone = new Follower();
    expect(phone.sync(t)).toBeNull(); // first look: nothing to animate
    step(t, 0, { do: 'block' });
    expect(phone.sync(t)!.map((x) => x.beats.map((b) => b.kind))).toEqual([['block']]);
    expect(phone.sync(t)).toEqual([]);
    const next = { ...t, seed: 77, steps: [] };
    expect(phone.sync(next)).toBeNull();
    expect(phone.game!.seed).toBe(77);
    expect(phone.sync({ ...next, seed: null })).toBeNull();
    expect(phone.game).toBeNull();
  });
  it('plays a queue of moves back one at a time, each as it was', () => {
    for (const seed of [3, 4, 5, 6]) {
      const t = room(3);
      const phone = new Follower();
      phone.sync(t);
      const dice = seedRng(seed);
      while (gameOf(t)!.phase !== 'end') t.steps.push(pack(pilot(gameOf(t)!, skills.friends, dice)));
      const played = phone.sync(t)!;
      expect(played.length).toBe(t.steps.length);
      expect(plain(played.at(-1)!.after)).toBe(plain(replay(t)!));
      played.forEach((x, i) => {
        if (i % 9 === 0) expect(plain(x.after)).toBe(plain(replay({ ...t, steps: t.steps.slice(0, i + 1) })!));
        // Nobody can tap into a finish, land a roll or answer an event that isn't on their screen yet.
        const was = played[i - 1]?.after;
        for (const b of x.beats) {
          if (b.kind === 'join') expect(was!.together).toBeTruthy();
          // (a roll nobody can help with lands by itself in the same step)
          if (b.kind === 'hit') expect(was?.roll ?? x.beats.find((q) => q.kind === 'roll')).toBeTruthy();
          if (b.kind === 'chosen') expect(was!.event).toBeTruthy();
        }
      });
    }
  });
});
