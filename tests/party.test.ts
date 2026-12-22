import { describe, expect, it } from 'vitest';
import { HERO_IDS, HEROES } from '../src/core/data';
import { events } from '../src/core/events';
import { allCombos, average, combo, COST, formText, kits, spread } from '../src/core/heroes';
import {
  allowed,
  canJump,
  createParty,
  current,
  down,
  eventOf,
  filled,
  floorOf,
  hitFor,
  joining,
  maxEnergy,
  minutesLeft,
  need,
  partnersFor,
  play,
  standNeed,
  tick,
  totalOf,
  tune,
  xpGoal,
  type Beat,
  type Party,
  type Setup,
  type Step,
} from '../src/core/party';
import { randInt, seedRng, type RngState } from '../src/core/rng';
import type { HeroId } from '../src/core/types';
import { BEAM, timelineIds, timelines } from '../src/core/world';
import { run } from '../scripts/party-sim';

const team = (...ids: HeroId[]) => ids.map((id) => ({ id, name: '' }));
const game = (ids: HeroId[] = ['cap', 'iron', 'thor'], seed = 5, setup: Partial<Setup> = {}) => {
  const s = createParty(team(...ids), seed, setup);
  s.nextEvent = 999; // no surprises unless a test asks for them
  s.quest.state = 'failed';
  return s;
};
const quiet = (s: Party) => s.players.forEach((p) => (p.energy = 0)); // nobody can jump in
/** Put fixed dice on the table. */
const dice = (s: Party, faces: number[]) => {
  const total = (s.roll!.dice = faces);
  return total;
};
const kinds = (beats: Beat[]) => beats.map((b) => b.kind);
const final = (s: Party, stage: 1 | 2 | 3) => {
  s.phase = 'final';
  s.stage = stage;
  s.players.forEach((p) => (p.level = 3));
  s.engines[0].hp = s.engines[1].hp = 0;
  if (stage > 1) {
    s.plates = 0;
    s.rifts = [
      { hp: 6, max: 6 },
      { hp: 6, max: 6 },
    ];
  }
  return s;
};

describe('setting up', () => {
  it('takes 2 to 6 different heroes and tidies their names', () => {
    expect(() => createParty(team('cap'), 1)).toThrow();
    expect(() => createParty(team('cap', 'cap'), 1)).toThrow();
    expect(() => createParty(team('cap', 'loki' as HeroId), 1)).toThrow();
    const s = createParty([{ id: 'iron', name: '  Sam ' }, { id: 'witch', name: '' }], 1);
    expect(s.players[0].name).toBe('Sam');
    expect(new Set(s.engines.map((e) => e.kind)).size).toBe(3);
    expect(new Set(s.engines.map((e) => e.loc)).size).toBe(3);
  });
  it('changes from game to game but not from phone to phone', () => {
    const look = (seed: number) => {
      const s = createParty(team('cap', 'iron'), seed);
      return [s.mood, s.quest.id, s.engines.map((e) => e.kind + e.loc).join(), s.deck.slice(0, 5).join()].join('|');
    };
    expect(look(3)).toBe(look(3));
    expect(new Set(Array.from({ length: 60 }, (_, i) => look(i))).size).toBe(60);
  });
  it('applies the timeline', () => {
    const base = game();
    for (const id of timelineIds) {
      const s = game(undefined, 5, { timeline: id });
      expect(s.limit).toBe(base.limit + (timelines[id].minutes ?? 0));
    }
    expect(game(undefined, 5, { timeline: 'neon' }).players.every((p) => p.energy === 2)).toBe(true);
    expect(game(undefined, 5, { timeline: 'frost' }).blocked).toBe('frozen');
    expect(hitFor(game(undefined, 5, { timeline: 'giant' }), 'attack').dice).toBe(5);
  });
});

describe('a turn', () => {
  it('refuses illegal steps without touching the game or its dice', () => {
    const s = game();
    s.engines[1].hp = 0;
    const before = JSON.stringify(s);
    const bad: Step[] = [
      { do: 'attack', at: 1 },
      { do: 'attack', at: -1 },
      { do: 'attack', at: 7 },
      { do: 'power', at: 0 },
      { do: 'ultimate', at: 0 },
      { do: 'combo', at: 0, with: 0 },
      { do: 'combo', at: 1, with: 1 },
      { do: 'jump', by: 1 },
      { do: 'land' },
      { do: 'push' },
      { do: 'join', by: 0, grade: 0 },
      { do: 'free', by: 0, who: 1 },
      { do: 'pick', option: 0, who: -1 },
    ];
    for (const x of bad) {
      expect(allowed(s, x), JSON.stringify(x)).toBe(false);
      expect(() => play(s, x)).toThrow();
    }
    expect(JSON.stringify(s)).toBe(before);
  });
  it('holds a roll open while a friend could help, and lands it at once when nobody can', () => {
    const s = game();
    expect(kinds(play(s, { do: 'attack', at: 0 }))).toEqual(['roll']);
    expect(s.roll).toBeTruthy();
    expect(allowed(s, { do: 'attack', at: 0 })).toBe(false);
    const total = totalOf(s.roll!);
    const hp = s.engines[0].hp;
    play(s, { do: 'land' });
    expect(s.engines[0].hp).toBe(hp - total);
    expect(s.players[0].energy).toBe(2); // one to start, one for attacking
    quiet(s);
    expect(kinds(play(s, { do: 'attack', at: 0 }))).toContain('hit');
  });
  it('charges energy for a power and never lets it pass the cap', () => {
    const s = game(['iron', 'cap']);
    s.players[0].energy = 4;
    s.players[1].energy = 0;
    play(s, { do: 'attack', at: 2 });
    expect(s.players[0].energy).toBe(4);
    play(s, { do: 'power', at: 2 });
    expect(s.players[0].energy).toBe(4 - COST.power);
  });
  it('costs a minute, plus whatever Doom had planned', () => {
    for (const [plan, minutes] of [
      ['rush', 2],
      ['surge', 3],
      ['beam', 5],
      ['armor', 1],
    ] as const) {
      const s = game();
      quiet(s);
      s.engines.forEach((e) => (e.hp = e.max = 300));
      s.plan = plan;
      s.dealt = 0;
      s.ap = 1;
      s.players[0].boost = -3;
      play(s, { do: 'attack', at: 0 });
      expect(s.clock, plan).toBe(minutes);
      expect(current(s)).toBe(1);
      expect(s.armor).toBe(plan === 'armor' ? 3 : 0);
    }
  });
  it('blocks any plan except the beam, which needs damage or Captain America', () => {
    const s = game();
    s.plan = 'surge';
    play(s, { do: 'block' });
    expect(allowed(s, { do: 'block' })).toBe(false);
    quiet(s);
    play(s, { do: 'attack', at: 0 });
    expect(s.clock).toBe(1);

    const beam = game(['iron', 'cap', 'thor']);
    beam.plan = 'beam';
    expect(allowed(beam, { do: 'block' })).toBe(false);
    play(beam, { do: 'attack', at: 0 });
    play(beam, { do: 'jump', by: 1 });
    expect(beam.blocked).toBe('blocked');

    const hit = game(['iron', 'thor']);
    hit.plan = 'beam';
    hit.ap = 1;
    hit.dealt = BEAM - 1;
    hit.engines[0].hp = 60;
    play(hit, { do: 'attack', at: 0 });
    dice(hit, [1, 1, 0, 0, 0]);
    const beats = play(hit, { do: 'land' });
    expect(beats.find((b) => b.kind === 'doom')).toMatchObject({ result: 'broken', minutes: 1 });
  });
});

describe('playing on somebody else’s turn', () => {
  const roll = (helper: HeroId, faces = [0, 0, 1, 2]) => {
    const s = game(['iron', helper, helper === 'cap' ? 'thor' : 'cap']);
    play(s, { do: 'attack', at: 0 });
    dice(s, faces);
    return s;
  };
  it('lets each hero help in their own way for one energy', () => {
    let s = roll('thor');
    play(s, { do: 'jump', by: 1 });
    expect(totalOf(s.roll!)).toBe(5);
    expect(s.players[1].energy).toBe(0);
    expect(s.players[1].lifted).toBe(2);

    s = roll('hulk');
    s.armor = 3;
    play(s, { do: 'jump', by: 1 });
    expect(totalOf(s.roll!)).toBe(5);
    expect(s.roll!.pierce).toBe(true);

    s = roll('widow');
    play(s, { do: 'jump', by: 1 });
    expect(s.roll!.dice.slice(2)).toEqual([1, 2]);
    expect(totalOf(s.roll!)).toBeGreaterThanOrEqual(3);

    s = roll('witch', [0, 0, 0, 0]);
    play(s, { do: 'jump', by: 1 });
    expect(s.roll!.dice).toHaveLength(4);
    const best = roll('witch', [2, 2, 2, 2]);
    play(best, { do: 'jump', by: 1 });
    expect(totalOf(best.roll!)).toBe(8); // never worse than before

    s = roll('cap');
    play(s, { do: 'jump', by: 1 });
    expect(s.blocked).toBe('blocked');
    expect(s.players[1].blocks).toBe(1);

    s = game(['cap', 'iron', 'thor']);
    play(s, { do: 'attack', at: 0 });
    play(s, { do: 'jump', by: 1 });
    expect(s.roll!.dice).toHaveLength(8);
  });
  it('allows one jump each per roll, never on your own', () => {
    const s = game(['iron', 'thor', 'cap']);
    s.players[1].energy = 3;
    play(s, { do: 'attack', at: 0 });
    expect(canJump(s, 0)).toBe(false);
    play(s, { do: 'jump', by: 1 });
    expect(canJump(s, 1)).toBe(false);
    expect(canJump(s, 2)).toBe(true);
    const beats = play(s, { do: 'jump', by: 2 });
    expect(kinds(beats)).toContain('hit'); // nobody left to wait for
  });
  it('gives every pair a combo of their own, paid for by both, once on each side of the shield', () => {
    expect(Object.keys(allCombos)).toHaveLength(15);
    const names = new Set<string>();
    for (const a of HERO_IDS)
      for (const b of HERO_IDS)
        if (a !== b) {
          names.add(combo(a, b).name);
          expect(combo(a, b)).toBe(combo(b, a));
          expect(average(combo(a, b))).toBeGreaterThan(average({ dice: 5 }) + 1.5);
        }
    expect(names.size).toBe(15);
    const s = game(['iron', 'thor']);
    s.players[0].energy = 1;
    expect(partnersFor(s).map((p) => p.i)).toEqual([1]);
    s.engines[0].hp = s.engines[0].max = 90;
    const beats = play(s, { do: 'combo', at: 0, with: 1 });
    expect(beats[0]).toMatchObject({ kind: 'scene', theme: 'combo', title: 'Supercharge', who: [0, 1] });
    expect(s.players.map((p) => p.energy)).toEqual([0, 0]);
    s.players.forEach((p) => (p.energy = 3));
    expect(allowed(s, { do: 'combo', at: 0, with: 1 })).toBe(false);
  });
  it('traps cost a move until a friend buys it back. Black Widow walks away', () => {
    const s = game(['iron', 'thor', 'widow']);
    s.plan = 'trap';
    s.victim = 1;
    s.ap = 1;
    quiet(s);
    play(s, { do: 'attack', at: 0 });
    expect(s.players[1].trapped).toBe(true);
    expect([current(s), s.ap]).toEqual([1, 1]);
    s.players[2].energy = 1;
    play(s, { do: 'free', by: 2, who: 1 });
    expect([s.ap, s.players[1].trapped, s.players[2].energy]).toEqual([2, false, 0]);
    s.plan = 'trap';
    s.victim = 2;
    s.ap = 1;
    play(s, { do: 'attack', at: 0 });
    if (s.roll) play(s, { do: 'land' });
    expect(s.players[2].trapped).toBe(false);
  });
});

describe('transformations', () => {
  const forms = (beats: Beat[]) =>
    beats.flatMap((b) => (b.kind === 'scene' && b.theme === 'level' ? [{ title: b.title, who: b.who }] : []));
  it('fill a ring with everything useful you do, twice as fast for helping', () => {
    const s = game(['iron', 'thor', 'cap', 'widow']);
    const xp = () => s.players.map((p) => p.xp);
    tune.xp[4].forEach((goal) => expect(goal).toBeGreaterThan(2));
    s.engines[0].hp = s.engines[0].max = 90;
    play(s, { do: 'attack', at: 0 });
    play(s, { do: 'jump', by: 1 });
    expect(xp()).toEqual([0, 2, 0, 0]);
    play(s, { do: 'land' });
    expect(xp()).toEqual([1, 2, 0, 0]);
    expect(filled(s, s.players[1])).toBeCloseTo(2 / tune.xp[4][0]);
    play(s, { do: 'block' });
    expect(xp()).toEqual([2, 2, 0, 0]);
    s.players[1].trapped = true;
    s.players[3].energy = 1;
    play(s, { do: 'free', by: 3, who: 1 });
    expect(xp()).toEqual([2, 2, 0, 2]);
  });
  it('take Thor to Odinforce, then Rune King, each with its own name and more dice', () => {
    const s = game(['thor', 'iron', 'cap', 'widow']);
    const thor = s.players[0];
    s.engines[0].hp = s.engines[0].max = 200;
    const before = { attack: hitFor(s, 'attack').dice, power: hitFor(s, 'power').dice };
    thor.xp = xpGoal(s, thor) - 1;
    quiet(s);
    expect(forms(play(s, { do: 'attack', at: 0 }))).toEqual([{ title: 'Odinforce', who: [0] }]);
    expect(thor).toMatchObject({ level: 2, xp: 0 });
    expect(hitFor(s, 'attack').dice).toBe(before.attack + 1);
    expect(hitFor(s, 'power').dice).toBe(before.power + 2);
    expect(allowed(s, { do: 'ultimate', at: 0 })).toBe(false);
    thor.xp = xpGoal(s, thor) - 1;
    const beats = play(s, { do: 'block' });
    expect(forms(beats)[0]).toEqual({ title: 'Rune King Thor', who: [0] });
    expect(thor.level).toBe(3);
    expect(filled(s, thor)).toBe(1);
    // Everyone else is still on their first form, and the Ultimate is his alone.
    expect(s.players.slice(1).map((p) => p.level)).toEqual([1, 1, 1]);
    s.turn = 4;
    s.ap = 2;
    expect(allowed(s, { do: 'ultimate', at: 0 })).toBe(true);
  });
  it('give every hero two names of their own and make every jump-in stronger', () => {
    const names = HERO_IDS.flatMap((id) => HEROES[id].levels.map((l) => l.title));
    expect(new Set(names).size).toBe(12);
    for (const id of HERO_IDS) {
      for (const level of [2, 3] as const) expect(formText(id, level).length).toBeLessThan(70);
      const gain = (level: 1 | 3) => {
        let sum = 0;
        for (let seed = 1; seed <= 200; seed++) {
          const s = game([id === 'iron' ? 'thor' : 'iron', id, 'widow'].slice(0, id === 'widow' ? 2 : 3) as HeroId[], seed);
          s.players[1].level = level;
          s.blocked = 'blocked';
          s.players[2] && (s.players[2].energy = 1);
          s.players[1].energy = 1;
          s.engines[0].hp = s.engines[0].max = 200;
          play(s, { do: 'attack', at: 0 });
          const b = play(s, { do: 'jump', by: 1 })[0];
          if (b.kind === 'jump') sum += b.total - b.before;
        }
        return sum / 200;
      };
      expect(gain(3), id).toBeGreaterThan(gain(1) + 1);
    }
  });
  it('lift everyone who’s behind when an engine or the shield breaks', () => {
    const s = game(['iron', 'thor', 'cap']);
    quiet(s);
    s.players[1].level = 2;
    s.players[1].xp = 2;
    s.engines[0].hp = 1;
    s.players[0].boost = 5;
    const first = forms(play(s, { do: 'attack', at: 0 }));
    expect(first).toEqual([{ title: 'Power up', who: [0, 2] }]);
    expect(s.players[1].xp).toBe(2); // nothing lost by being ahead
    quiet(s);
    s.players[0].level = 3;
    s.engines[1].hp = 1;
    s.players[0].boost = 5;
    expect(forms(play(s, { do: 'attack', at: 1 }))).toEqual([{ title: 'Final form', who: [1, 2] }]);
    expect(s.players.every((p) => p.level === 3)).toBe(true);
  });
});

describe('engines and the finale', () => {
  const bring = (kind: string, leave = false) => {
    const s = game(['iron', 'thor', 'cap']);
    s.players.forEach((p) => (p.energy = 0));
    s.clock = 6;
    const at = s.engines.findIndex((e) => (leave ? e.kind !== kind : e.kind === kind));
    s.engines[at].hp = 1;
    if (leave) {
      const other = s.engines.findIndex((e, i) => i !== at && e.kind !== kind);
      s.engines[other].hp = 0;
    }
    s.players.forEach((p) => (p.energy = leave && kind === 'siphon' ? 2 : 0));
    s.players.forEach((p) => (p.level = leave ? 2 : 1));
    play(s, { do: 'attack', at });
    if (s.roll) {
      dice(s, [1, 1, 1, 1, 1]);
      play(s, { do: 'land' });
    }
    return s;
  };
  it('rewards you for breaking an engine and punishes the one you leave', () => {
    expect(bring('clock').clock).toBe(4);
    expect(bring('siphon').players.map((p) => p.energy)).toEqual([2, 1, 1]);
    expect(bring('armory').players.map((p) => p.level)).toEqual([2, 2, 2]);
    const n = 3;
    expect(bring('clock', true).clock).toBeGreaterThanOrEqual(8);
    expect(bring('siphon', true).players.every((p) => !p.energy)).toBe(true);
    expect(bring('armory', true).plates).toBe(tune.plates[n] + 1);
    expect(bring('clock', true).plates).toBe(tune.plates[n]);
  });
  it('asks for a team decision when the shield breaks, then gives the same hero their last move', () => {
    const s = bring('armory', true);
    expect([s.phase, s.stage]).toEqual(['final', 1]);
    expect(s.players.map((p) => p.level)).toEqual([3, 3, 3]);
    expect(eventOf(s)!.options).toHaveLength(2);
    expect(allowed(s, { do: 'attack', at: -1 })).toBe(false);
    const plates = s.plates;
    play(s, { do: 'pick', option: 0, who: -1, votes: [0, 0, 1] });
    expect(s.plates).toBe(plates - 1);
    expect([current(s), s.ap]).toEqual([0, 1]);
  });
  it('needs enough hits in one go to break armour, and counts every full set', () => {
    for (const [faces, broken] of [
      [[1, 1, 1, 1], 0],
      [[1, 1, 1, 2], 1],
      [[2, 2, 2, 2, 2], 2],
    ] as const) {
      const s = final(game(['iron', 'thor'], 5, { level: 'standard' }), 1);
      expect(need(s)).toBe(5);
      const plates = s.plates;
      play(s, { do: 'attack', at: -1 });
      dice(s, [...faces]);
      play(s, { do: 'land' });
      expect(plates - s.plates, faces.join()).toBe(broken);
    }
    const hulk = final(game(['hulk', 'thor']), 1);
    hulk.players[0].energy = 2;
    play(hulk, { do: 'power', at: -1 });
    dice(hulk, [1, 0, 0]);
    const plates = hulk.plates;
    play(hulk, { do: 'land' });
    expect(hulk.plates).toBe(plates - 1); // ignores armour
  });
  it('makes each open rift cost a minute every turn', () => {
    const s = final(game(), 2);
    expect(tick(s)).toBe(3);
    s.rifts[0].hp = 0;
    expect(tick(s)).toBe(2);
    s.stage = 3;
    expect(tick(s)).toBe(3);
  });
  it('never lets one hero finish Doom, however hard they hit', () => {
    const s = final(game(['iron', 'thor', 'cap']), 3);
    s.boss = 20;
    s.maxBoss = 40;
    quiet(s);
    s.rifts.forEach((r) => (r.hp = 0));
    s.players[0].boost = 60;
    play(s, { do: 'attack', at: -1 });
    expect(s.boss).toBe(floorOf(s));
    expect(allowed(s, { do: 'attack', at: -1 })).toBe(false);
    expect(allowed(s, { do: 'push' })).toBe(true);
  });
  it('finishes with everybody in turn, and good timing adds dice', () => {
    const s = final(game(['iron', 'thor', 'cap']), 3);
    s.boss = 9;
    s.players[1].energy = 3;
    play(s, { do: 'push' });
    expect(s.together!.order).toEqual([1, 2, 0]); // whoever called it goes last
    expect(joining(s)).toBe(1);
    expect(allowed(s, { do: 'join', by: 0, grade: 3 })).toBe(false);
    expect(allowed(s, { do: 'join', by: 1, grade: 4 })).toBe(false);
    const beats = play(s, { do: 'join', by: 1, grade: 3 });
    // two dice, three energy, an unused Ultimate and perfect timing
    expect((beats[0] as Extract<Beat, { kind: 'join' }>).dice).toHaveLength(2 + 3 + 3 + 3);
    expect(s.players[1]).toMatchObject({ energy: 0, ult: false });
    play(s, { do: 'join', by: 2, grade: 0 });
    s.together!.total = 0;
    s.together!.need = 1000;
    play(s, { do: 'join', by: 0, grade: 0 });
    expect(s.phase).toBe('final');
    expect(current(s)).toBe(1); // falling short ends the turn
    s.boss = floorOf(s);
    play(s, { do: 'push' });
    while (s.together) {
      s.together.need = 0;
      play(s, { do: 'join', by: joining(s), grade: 3 });
    }
    expect([s.phase, s.winner, s.boss]).toEqual(['end', 'heroes', 0]);
    expect(allowed(s, { do: 'block' })).toBe(false);
  });
  it('gives the team one last stand at midnight, and only one', () => {
    const doom = (ok: boolean) => {
      const s = game(['iron', 'thor']);
      quiet(s);
      s.engines.forEach((e) => (e.hp = e.max = 200));
      s.clock = s.limit - 1;
      s.ap = 1;
      play(s, { do: 'attack', at: 0 });
      expect(s.together).toMatchObject({ why: 'stand', need: standNeed(s) });
      s.together!.need = ok ? 0 : 999;
      while (s.together) play(s, { do: 'join', by: joining(s), grade: 1 });
      return s;
    };
    expect(doom(false)).toMatchObject({ phase: 'end', winner: 'doom' });
    const s = doom(true);
    expect([s.phase, s.stood, minutesLeft(s) > 1]).toEqual(['engines', true, true]);
    quiet(s);
    s.clock = s.limit - 1;
    s.ap = 1;
    play(s, { do: 'attack', at: 0 });
    expect([s.phase, s.winner]).toEqual(['end', 'doom']);
  });
});

describe('events', () => {
  const ids = Object.keys(events);
  const put = (id: string, ids: HeroId[] = ['iron', 'thor', 'cap'], stage: 0 | 1 | 2 | 3 = 0) => {
    const s = game(ids);
    if (stage) final(s, stage);
    quiet(s);
    s.players.forEach((p) => (p.energy = 1));
    s.engines.forEach((e) => e.hp && (e.hp = Math.min(e.hp, 9)));
    s.clock = 5;
    s.event = {
      id,
      scene: { A: 0, B: 1, a: 'Iron Man', b: 'Thor', luck: 0, final: !!stage, n: 3 },
    };
    return s;
  };
  it('has over 30, short enough to read out, and never a dead end', () => {
    expect(ids.length).toBeGreaterThan(30);
    for (const id of ids) {
      const e = events[id];
      const text = e.text({ A: 0, B: 1, a: 'Christopherson', b: 'Alexandria', luck: 0, final: false, n: 6 });
      expect(text.length, id).toBeLessThan(150);
      expect(e.kind === 'flash' ? !!e.run : !!e.options!.length, id).toBe(true);
      if (e.kind === 'offer') expect(e.nobody, id).toBeTruthy();
      if (e.kind === 'vote' || e.kind === 'dare') expect(e.options, id).toHaveLength(2);
    }
  });
  it('never wins or loses the game by itself, whatever is chosen and however it turns out', () => {
    for (const id of ids) {
      const e = events[id];
      if (e.kind === 'flash') continue;
      for (const stage of [0, 1, 2, 3] as const) {
        if (e.early && stage) continue;
        for (const luck of [0, 40, 50, 60, 66, 99]) {
          const picks =
            e.kind === 'offer'
              ? [[0, 0], [0, 1], [0, 2], [-1, -1]]
              : e.kind === 'hero'
                ? [[0, 0], [0, 2]]
                : [[0, -1], [1, -1]];
          for (const [option, who] of picks) {
            const s = put(id, undefined, stage);
            s.event!.scene.luck = luck;
            s.clock = s.limit - 1;
            const beats = play(s, { do: 'pick', option, who });
            expect(s.phase, id).not.toBe('end');
            expect(down(s), id).toBe(stage ? 2 : 0);
            check(s);
            const text = (beats.find((b) => b.kind === 'chosen') as Extract<Beat, { kind: 'chosen' }>).text;
            expect(text, id).not.toMatch(/undefined|NaN/);
          }
        }
      }
    }
  });
  it('only lets someone give up an Ultimate they still have', () => {
    const s = put('core');
    s.players[0].ult = false;
    expect(allowed(s, { do: 'pick', option: 0, who: 0 })).toBe(false);
    expect(allowed(s, { do: 'pick', option: 0, who: 1 })).toBe(true);
    expect(allowed(s, { do: 'pick', option: 0, who: 9 })).toBe(false);
    play(s, { do: 'pick', option: 0, who: 1 });
    expect(s.players[1]).toMatchObject({ ult: false, gave: 1 });
  });
  it('brings old decisions back in the last stage', () => {
    const last = (flags: Party['flags']) => {
      const s = final(game(['iron', 'thor', 'cap']), 2);
      quiet(s);
      s.maxBoss = 60;
      s.boss = 31;
      s.limit = 30;
      s.clock = 4;
      s.flags = flags;
      s.players[0].boost = 6;
      const beats = play(s, { do: 'attack', at: -1 });
      expect(s.stage).toBe(3);
      return { s, back: beats.filter((b) => b.kind === 'scene' && b.theme === 'return').map((b) => (b as { title: string }).title) };
    };
    const plain = last({}).s;
    expect(last({ bargain: 1 }).s.clock).toBe(plain.clock + 6);
    expect(last({ santa: 1 }).s.boss).toBe(plain.boss - 12);
    expect(last({ ferry: 2, pigeon: 3 }).back).toEqual(['Your ruler returns', 'The ferry comes back']);
  });
});

/** Things that must be true after every single step. */
function check(s: Party) {
  expect(s.clock).toBeGreaterThanOrEqual(0);
  expect(s.clock).toBeLessThanOrEqual(s.limit);
  for (const e of [...s.engines, ...s.rifts]) {
    expect(e.hp).toBeGreaterThanOrEqual(0);
    expect(e.hp).toBeLessThanOrEqual(e.max);
  }
  for (const p of s.players) {
    expect(p.energy).toBeGreaterThanOrEqual(0);
    expect(p.energy).toBeLessThanOrEqual(maxEnergy(p));
    if (p.id === 'widow') expect(p.trapped).toBe(false);
  }
  expect(s.plates).toBeGreaterThanOrEqual(0);
  if (s.winner !== 'heroes') expect(s.boss).toBeGreaterThanOrEqual(floorOf(s));
  expect([s.roll, s.event, s.together].filter(Boolean).length).toBeLessThanOrEqual(1);
  expect(JSON.stringify(s)).not.toMatch(/null,null|NaN/);
}
/** Any legal step at all, however silly. */
function anything(s: Party, rng: RngState): Step {
  const n = s.players.length;
  const all: Step[] = [{ do: 'block' }, { do: 'land' }, { do: 'push' }];
  for (const at of [-1, 0, 1, 2]) {
    all.push({ do: 'attack', at }, { do: 'power', at }, { do: 'ultimate', at });
    for (let i = 0; i < n; i++) all.push({ do: 'combo', at, with: i });
  }
  for (let i = 0; i < n; i++) {
    all.push({ do: 'jump', by: i }, { do: 'join', by: i, grade: randInt(rng, 4) });
    for (let k = 0; k < n; k++) all.push({ do: 'free', by: i, who: k });
  }
  for (const option of [-1, 0, 1]) for (let who = -1; who < n; who++) all.push({ do: 'pick', option, who });
  const open = all.filter((x) => allowed(s, x));
  expect(open.length, `stuck in ${s.phase}`).toBeGreaterThan(0);
  return open[randInt(rng, open.length)];
}

describe('whole games', () => {
  it('survive 500 tables that press anything they’re allowed to', () => {
    const seen = new Set<string>();
    for (let g = 0; g < 500; g++) {
      const rng = seedRng(g + 1);
      const ids = [...HERO_IDS].sort(() => randInt(rng, 3) - 1).slice(0, 2 + (g % 5));
      const setup = { level: (['casual', 'standard', 'legendary'] as const)[g % 3], timeline: timelineIds[g % 8], festive: g % 2 === 0 };
      const s = createParty(team(...ids), g * 13, setup);
      const steps: Step[] = [];
      while (s.phase !== 'end') {
        const x = anything(s, rng);
        steps.push(x);
        play(s, x);
        check(s);
        expect(steps.length).toBeLessThan(700);
      }
      expect(new Set(s.seen).size).toBe(s.seen.length); // no event twice in a game
      if (!setup.festive && setup.timeline !== 'noel') expect(s.seen.some((id) => events[id].festive)).toBe(false);
      s.seen.forEach((id) => seen.add(id));
      expect(s.winner).toBeTruthy();
      if (g % 25 === 0) {
        // another phone, given only the steps, reaches the same place
        const twin = createParty(team(...ids), g * 13, setup);
        steps.forEach((x) => play(twin, x));
        expect(twin).toEqual(s);
      }
    }
    expect(seen.size).toBeGreaterThan(28);
  }, 60000);
  it('resumes from a save with the same dice', () => {
    const s = game();
    play(s, { do: 'attack', at: 0 });
    const loaded = JSON.parse(JSON.stringify(s)) as Party;
    expect(play(loaded, { do: 'jump', by: 1 })).toEqual(play(s, { do: 'jump', by: 1 }));
    expect(loaded).toEqual(s);
  });
  it('knows its own odds', () => {
    for (const kit of Object.values(kits))
      for (const hit of [kit.power, kit.ultimate]) {
        const chance = spread(hit);
        expect(chance.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
        expect(chance.reduce((a, p, i) => a + p * i, 0)).toBeCloseTo(average(hit), 6);
      }
  });
});

describe('balance', () => {
  // A quick guard with room for noise. `npm run sim:party -- 2000` gives the real figures.
  const rate = (o: Omit<Parameters<typeof run>[0], 'games'>) => (100 * run({ games: 160, ...o }).wins) / 160;
  it('keeps each level near its target for the people it’s meant for', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const casual = rate({ n, level: 'casual', table: 'fresh' });
      const standard = rate({ n, level: 'standard', table: 'friends' });
      const legendary = rate({ n, level: 'legendary', table: 'sharp' });
      expect(casual, `casual ${n}`).toBeGreaterThan(71);
      expect(casual, `casual ${n}`).toBeLessThan(96);
      expect(standard, `standard ${n}`).toBeGreaterThan(54);
      expect(standard, `standard ${n}`).toBeLessThan(82);
      expect(legendary, `legendary ${n}`).toBeGreaterThan(29);
      expect(legendary, `legendary ${n}`).toBeLessThan(63);
    }
  }, 60000);
  it('gets harder at every level for the same people', () => {
    for (const n of [2, 4, 6]) {
      const [easy, fair, hard] = (['casual', 'standard', 'legendary'] as const).map((level) => rate({ n, level, table: 'friends' }));
      expect(easy).toBeGreaterThan(fair + 8);
      expect(fair).toBeGreaterThan(hard + 15);
    }
  }, 60000);
  it('doesn’t hand the win to a table that only follows hints', () => {
    for (const n of [2, 4, 6])
      expect(rate({ n, level: 'standard', table: 'hints' })).toBeLessThan(rate({ n, level: 'standard', table: 'friends' }) - 25);
  }, 60000);
});
