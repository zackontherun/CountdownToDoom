import { beforeEach, describe, expect, it } from 'vitest';
import { aiChooseAction, aiStats, pAtLeast } from '../src/core/ai';
import { DEFAULT_CONFIG } from '../src/core/config';
import { GAMBITS, GAMBIT_IDS, HEROES } from '../src/core/data';
import {
  applyAction, checkAction, checkInvariants, cloneState, createGame, doomAttackDice, heroById, orderCost, resetConfig, stateHash,
} from '../src/core/engine';
import { lineupForSeed, simulateGame } from '../src/core/simulate';
import type { Action, GambitId, GameState, HeroId, LocId } from '../src/core/types';

const TEAM: HeroId[] = ['cap', 'iron', 'thor', 'hulk'];

function started(seed = 1, heroes: HeroId[] = TEAM): GameState {
  const s = createGame({ seed, heroes });
  applyAction(s, { type: 'placeEngines', locs: ['CP', 'WS', 'CH'] });
  return s;
}
function toHeroTurn(s: GameState, hero: HeroId) {
  if (s.phase === 'plot') applyAction(s, { type: 'plot', placements: [] });
  applyAction(s, { type: 'chooseHero', hero });
}
function clearBoard(s: GameState) {
  for (const l of Object.keys(s.bots) as LocId[]) s.bots[l] = 0;
  for (const g of s.gambits) s.doom.discard.push(g.card);
  s.gambits = [];
}
/** Put a face-down Gambit on the board, taking the card from Doom's cards so the count stays right. */
function injectGambit(s: GameState, loc: LocId, card: GambitId) {
  for (const pile of [s.doom.deck, s.doom.discard, s.doom.hand]) {
    const i = pile.indexOf(card);
    if (i >= 0) {
      pile.splice(i, 1);
      s.gambits.push({ loc, card });
      return;
    }
  }
  throw new Error('no such card left');
}

beforeEach(() => resetConfig());

describe('setup', () => {
  it('needs 4 or 5 different heroes', () => {
    expect(() => createGame({ seed: 1, heroes: ['cap', 'iron', 'thor'] })).toThrow();
    expect(() => createGame({ seed: 1, heroes: ['cap', 'cap', 'thor', 'hulk'] })).toThrow();
    expect(createGame({ seed: 1, heroes: [...TEAM, 'widow'] }).numHeroes).toBe(5);
  });
  it('starts round 1 after Doom places 3 Engines on Engine sites', () => {
    const s = createGame({ seed: 3, heroes: TEAM });
    expect(checkAction(s, { type: 'placeEngines', locs: ['CP', 'TS', 'WS'] })).toMatch(/not an Engine site/);
    expect(checkAction(s, { type: 'placeEngines', locs: ['CP', 'CP', 'WS'] })).toBeTruthy();
    applyAction(s, { type: 'placeEngines', locs: ['CP', 'WS', 'CH'] });
    expect(s.round).toBe(1);
    expect(s.phase).toBe('plot');
    expect(s.engines.map((e) => e.hp)).toEqual([10, 10, 10]);
    expect(s.bots.CP).toBe(2);
    expect(s.bots.EMB).toBe(2);
    // clock ticks 1 + 1 per working engine
    expect(s.clock).toBe(4);
    expect(s.doom.energy).toBe(DEFAULT_CONFIG.energyIncome[4]);
    expect(s.doom.hand.length).toBe(2);
    expect(s.heroes.every((h) => h.loc === 'AT')).toBe(true);
    expect(checkInvariants(s)).toEqual([]);
  });
  it('scales Doom and Engines for 5 heroes', () => {
    const s = started(1, [...TEAM, 'witch']);
    expect(s.doom.maxHp).toBe(DEFAULT_CONFIG.doomHp[5]);
    expect(s.engines[0].maxHp).toBe(DEFAULT_CONFIG.engineHp[5]);
  });
});

describe('Command Track', () => {
  it('costs the slot number, and a used order slides to the back', () => {
    const s = started();
    toHeroTurn(s, 'cap');
    applyAction(s, { type: 'endTurn' });
    expect(s.phase).toBe('doomTurn');
    s.doom.energy = 12;
    const before = [...s.doom.track];
    expect(orderCost(s, 'accelerate')).toBe(7);
    applyAction(s, { type: 'order', order: 'accelerate' });
    expect(s.doom.energy).toBe(5);
    expect(s.doom.track).toEqual(before);
    expect(s.clock).toBe(6);
  });
  it('moves the chosen order to the end', () => {
    const s = started();
    toHeroTurn(s, 'cap');
    applyAction(s, { type: 'endTurn' });
    s.doom.energy = 12;
    applyAction(s, { type: 'order', order: 'deploy', locs: ['EMB', 'CP', 'WS'] });
    expect(s.doom.track[6]).toBe('deploy');
    expect(s.doom.track[0]).toBe('bots');
    expect(s.doom.energy).toBe(10);
    expect(s.bots.EMB).toBe(3);
  });
  it('refuses orders Doom cannot afford', () => {
    const s = started();
    toHeroTurn(s, 'cap');
    applyAction(s, { type: 'endTurn' });
    s.doom.energy = 2;
    expect(checkAction(s, { type: 'order', order: 'accelerate' })).toMatch(/energy/);
    expect(checkAction(s, { type: 'doomPass' })).toBeNull();
  });
});

describe('heroes', () => {
  it('get 2 actions, move up to 2 steps, and can Quinjet anywhere from the Tower', () => {
    const s = started();
    toHeroTurn(s, 'hulk');
    expect(s.turn!.ap).toBe(2);
    clearBoard(s);
    applyAction(s, { type: 'move', to: 'WS' }); // Tower -> anywhere
    expect(heroById(s, 'hulk').loc).toBe('WS');
    expect(checkAction(s, { type: 'move', to: 'ES' })).toBeNull(); // WS->BB->ES is 2
    expect(checkAction(s, { type: 'move', to: 'TS' })).toMatch(/reach/); // 3 steps
  });
  it('cannot Sabotage or Rescue where Doombots stand guard', () => {
    const s = started();
    toHeroTurn(s, 'iron');
    s.gambits = [];
    applyAction(s, { type: 'move', to: 'CP' });
    expect(s.bots.CP).toBe(2);
    expect(checkAction(s, { type: 'sabotage' })).toMatch(/guard/);
    expect(checkAction(s, { type: 'rescue' })).toMatch(/guard/);
    expect(checkAction(s, { type: 'fight', loc: 'CP', target: 'bots' })).toBeNull();
  });
  it('Hulk Smash and Infiltrate ignore guards; powers cost 1 Resolve', () => {
    const s = started(5, ['hulk', 'widow', 'cap', 'iron']);
    toHeroTurn(s, 'hulk');
    s.gambits = [];
    applyAction(s, { type: 'move', to: 'CP' });
    const r = s.resolve;
    expect(checkAction(s, { type: 'power', target: 'engine' })).toBeNull();
    applyAction(s, { type: 'power', target: 'engine' });
    expect(s.resolve).toBe(r - 1);
    expect(s.engines[0].hp).toBeLessThanOrEqual(10);
    s.resolve = 0;
    applyAction(s, { type: 'endTurn' });
    applyAction(s, { type: 'doomPass' });
    applyAction(s, { type: 'chooseHero', hero: 'widow' });
    applyAction(s, { type: 'move', to: 'CP' });
    expect(checkAction(s, { type: 'power' })).toMatch(/Resolve/);
    s.resolve = 2;
    expect(checkAction(s, { type: 'power' })).toBeNull();
  });
  it("Captain America's shield blocks 1 damage from attacks but not from Shock Grid", () => {
    const s = started();
    toHeroTurn(s, 'cap');
    clearBoard(s);
    injectGambit(s, 'TS', 'shock');
    applyAction(s, { type: 'move', to: 'TS' });
    expect(heroById(s, 'cap').hp).toBe(11 - 2);
    applyAction(s, { type: 'endTurn' });
    s.doom.energy = 12;
    s.doom.loc = 'TS';
    const hp = heroById(s, 'cap').hp;
    const ev = applyAction(s, { type: 'order', order: 'strike', to: 'TS', target: 'cap' });
    const roll = ev.find((e) => e.k === 'roll') as { hits: number };
    const dmg = ev.find((e) => e.k === 'heroDamage') as { amount: number; blocked: number };
    if (roll.hits > 0) expect(dmg.blocked).toBe(1);
    expect(dmg.amount).toBe(Math.max(0, roll.hits - 1));
    if (s.heroes[0].kos === 0) expect(heroById(s, 'cap').hp).toBe(hp - Math.max(0, roll.hits - 1));
  });
  it('Boost adds 2 dice to the next roll only', () => {
    const s = started();
    toHeroTurn(s, 'thor');
    clearBoard(s);
    s.bots.TS = 5;
    applyAction(s, { type: 'move', to: 'TS' });
    applyAction(s, { type: 'resolve', spend: 'boost' });
    const ev = applyAction(s, { type: 'fight', loc: 'TS', target: 'bots' });
    const roll = ev.find((e) => e.k === 'roll') as { dice: number[] };
    expect(roll.dice.length).toBe(HEROES.thor.fight + 2);
    expect(s.turn?.boost ?? 0).toBe(0);
  });
  it('Second Wind gives +1 action once; Assemble brings everyone', () => {
    const s = started();
    toHeroTurn(s, 'iron');
    clearBoard(s);
    s.resolve = 10;
    applyAction(s, { type: 'move', to: 'GV' });
    applyAction(s, { type: 'move', to: 'WS' });
    expect(s.turn!.ap).toBe(0);
    applyAction(s, { type: 'resolve', spend: 'secondWind' });
    expect(s.turn!.ap).toBe(1);
    expect(checkAction(s, { type: 'resolve', spend: 'secondWind' })).toMatch(/already/);
    applyAction(s, { type: 'resolve', spend: 'assemble' });
    expect(s.heroes.every((h) => h.loc === 'WS')).toBe(true);
    expect(s.resolve).toBe(10 - 2 - 3);
  });
  it('Chaos Magic pushes an order back, drains energy, and turns the clock back 1', () => {
    const s = started(2, ['witch', 'cap', 'iron', 'thor']);
    toHeroTurn(s, 'witch');
    const clock = s.clock;
    s.doom.energy = 5;
    const first = s.doom.track[0];
    applyAction(s, { type: 'power', slot: 0 });
    expect(s.doom.track[6]).toBe(first);
    expect(s.doom.energy).toBe(3);
    expect(s.clock).toBe(clock - 1);
  });
});

describe('field, KO, captures, gambits', () => {
  it('Doom cannot be hurt until 2 Engines fall; then DOOM UNBOUND', () => {
    const s = started();
    toHeroTurn(s, 'hulk');
    clearBoard(s);
    s.doom.loc = 'TS';
    applyAction(s, { type: 'move', to: 'TS' });
    expect(checkAction(s, { type: 'fight', loc: 'TS', target: 'doom' })).toMatch(/Field/);
    s.engines[0].hp = 0;
    s.engines[0].destroyed = true;
    s.engines[1].hp = 1;
    s.heroes[3].loc = 'WS';
    s.doom.energy = 0;
    applyAction(s, { type: 'power', target: 'engine' });
    // 5 dice at 1 hp: destroyed unless all blanks
    if (s.engines[1].destroyed) {
      expect(s.doom.unbound).toBe(true);
      expect(s.doom.energy).toBe(DEFAULT_CONFIG.unboundBurst);
    }
    expect(checkInvariants(s)).toEqual([]);
  });
  it('a KO sends the hero to the Tower at half health, ends their turn and adds 2 to the clock', () => {
    const s = started();
    toHeroTurn(s, 'iron');
    clearBoard(s);
    injectGambit(s, 'TS', 'shock');
    heroById(s, 'iron').hp = 2;
    applyAction(s, { type: 'move', to: 'TS' });
    const im = heroById(s, 'iron');
    expect(im.kos).toBe(1);
    expect(im.loc).toBe('AT');
    expect(im.hp).toBe(5);
    expect(s.clock).toBe(4 + 2);
    expect(s.phase).toBe('doomTurn');
    expect(checkInvariants(s)).toEqual([]);
  });
  it('Doombots standing with civilians capture one at the end of the round', () => {
    const s = started();
    clearBoard(s);
    s.bots.TS = 1;
    s.civilians.TS = 2;
    applyAction(s, { type: 'plot', placements: [] });
    const clock = s.clock;
    for (const h of TEAM) {
      applyAction(s, { type: 'chooseHero', hero: h });
      applyAction(s, { type: 'endTurn' });
      applyAction(s, { type: 'doomPass' });
    }
    // capture (+1), then round 2 ticks (+4)
    expect(s.civilians.TS).toBeLessThanOrEqual(2 + 2);
    expect(s.stats.civiliansCaptured).toBe(1);
    expect(s.clock).toBe(clock + 1 + 4);
    expect(s.round).toBe(2);
  });
  it('Gambit placement rules, triggering, and Black Widow disarming', () => {
    const s = started(9, ['widow', 'cap', 'iron', 'thor']);
    s.doom.hand = ['ambush', 'snare'];
    s.doom.deck = s.doom.deck.filter((_, i) => i < s.doom.deck.length); // keep
    const bad: Action[] = [
      { type: 'plot', placements: [{ card: 'ambush', loc: 'AT' }] },
      { type: 'plot', placements: [{ card: 'ambush', loc: 'TS' }, { card: 'snare', loc: 'TS' }] },
      { type: 'plot', placements: [{ card: 'siphon', loc: 'TS' }] },
    ];
    for (const b of bad) expect(checkAction(s, b)).toBeTruthy();
    // fix the card count: the test swapped the hand, so rebuild a legal deck
    const all: string[] = [];
    for (const g of GAMBIT_IDS) for (let i = 0; i < GAMBITS[g].count; i++) all.push(g);
    for (const c of ['ambush', 'snare']) all.splice(all.indexOf(c), 1);
    s.doom.deck = all as never;
    s.doom.discard = [];
    applyAction(s, { type: 'plot', placements: [{ card: 'ambush', loc: 'TS' }, { card: 'snare', loc: 'ES' }] });
    expect(s.gambits.length).toBe(2);
    applyAction(s, { type: 'chooseHero', hero: 'widow' });
    applyAction(s, { type: 'move', to: 'TS' });
    expect(s.gambits.length).toBe(1);
    expect(s.stats.gambitsDisarmed).toBe(1);
    expect(s.turn!.ap).toBe(1);
    applyAction(s, { type: 'endTurn' });
    applyAction(s, { type: 'doomPass' });
    applyAction(s, { type: 'chooseHero', hero: 'iron' });
    applyAction(s, { type: 'move', to: 'ES' });
    expect(s.turn!.ap).toBe(0); // Temporal Snare
    expect(s.stats.gambitsTriggered).toBe(1);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe('winning and losing', () => {
  it('Doom wins the moment the clock reaches Doomsday', () => {
    const s = started();
    toHeroTurn(s, 'cap');
    applyAction(s, { type: 'endTurn' });
    s.clock = DEFAULT_CONFIG.clockMax - 1;
    s.doom.energy = 12;
    applyAction(s, { type: 'order', order: 'accelerate' });
    expect(s.winner).toBe('doom');
    expect(s.phase).toBe('gameOver');
    expect(checkAction(s, { type: 'doomPass' })).toMatch(/over/);
  });
  it('the heroes win when Doom reaches 0', () => {
    const s = started();
    toHeroTurn(s, 'hulk');
    clearBoard(s);
    for (const e of s.engines.slice(0, 2)) {
      e.hp = 0;
      e.destroyed = true;
    }
    s.doom.unbound = true;
    s.doom.loc = 'TS';
    s.doom.hp = 1;
    applyAction(s, { type: 'move', to: 'TS' });
    for (let i = 0; i < 20 && s.phase !== 'gameOver'; i++) {
      s.turn!.ap = 2;
      applyAction(s, { type: 'fight', loc: 'TS', target: 'doom' });
    }
    expect(s.winner).toBe('heroes');
    expect(s.doom.hp).toBe(0);
  });
});

describe('determinism and saving', () => {
  it('same seed and same actions give the same state hash', () => {
    const play = () => {
      const s = createGame({ seed: 77, heroes: [...TEAM, 'widow'] });
      const hashes: string[] = [];
      let n = 0;
      while (s.phase !== 'gameOver' && n++ < 400) {
        applyAction(s, aiChooseAction(s, () => 0.5));
        hashes.push(stateHash(s));
      }
      return hashes;
    };
    expect(play()).toEqual(play());
  });
  it('a JSON save mid-game resumes identically', () => {
    const s = createGame({ seed: 99, heroes: TEAM });
    for (let i = 0; i < 60; i++) applyAction(s, aiChooseAction(s, () => 0.3));
    const saved = JSON.parse(JSON.stringify(s)) as GameState;
    const a = cloneState(s);
    const b = saved;
    for (let i = 0; i < 40 && a.phase !== 'gameOver'; i++) {
      const act = aiChooseAction(a, () => 0.3);
      applyAction(a, act);
      applyAction(b, act);
      expect(stateHash(b)).toBe(stateHash(a));
    }
  });
});

describe('dice maths', () => {
  it('P(at least k hits) is sane', () => {
    expect(pAtLeast(1, 0)).toBe(1);
    expect(pAtLeast(1, 1)).toBeCloseTo(4 / 6, 6);
    expect(pAtLeast(1, 2)).toBeCloseTo(1 / 6, 6);
    expect(pAtLeast(1, 3)).toBe(0);
  });
});

describe('bug hunt: bot games', () => {
  it('300 full bot games (4 and 5 heroes) finish with no errors, illegal actions or broken invariants', () => {
    aiStats.illegal = 0;
    for (let g = 0; g < 300; g++) {
      const n = g % 2 ? 5 : 4;
      const r = simulateGame(5000 + g, lineupForSeed(5000 + g, n as 4 | 5));
      expect(r.errors).toEqual([]);
      expect(r.violations).toEqual([]);
      expect(r.state.phase).toBe('gameOver');
    }
    expect(aiStats.illegal).toBe(0);
  });
});

describe('progression', () => {
  it('earns XP once per kind per action and levels up at 4 and 8 XP with more health', () => {
    const s = started();
    toHeroTurn(s, 'thor');
    clearBoard(s);
    s.bots.TS = 6;
    applyAction(s, { type: 'move', to: 'TS' });
    const thor = heroById(s, 'thor');
    expect(thor.xp).toBe(0); // a move earns nothing
    for (let i = 0; i < 20 && thor.xp === 0; i++) {
      s.turn!.ap = 2;
      if (s.bots.TS === 0) s.bots.TS = 6;
      applyAction(s, { type: 'fight', loc: 'TS', target: 'bots' });
    }
    expect(thor.xp).toBe(1); // many Doombots in one action = +1
    thor.xp = 3;
    if (s.bots.TS === 0) s.bots.TS = 6;
    let ev: ReturnType<typeof applyAction> = [];
    for (let i = 0; i < 20 && thor.level === 1; i++) {
      s.turn!.ap = 2;
      if (s.bots.TS === 0) s.bots.TS = 6;
      ev = applyAction(s, { type: 'fight', loc: 'TS', target: 'bots' });
    }
    expect(thor.level).toBe(2);
    expect(ev.some((e) => e.k === 'levelUp' && e.level === 2 && e.title === 'God of Thunder')).toBe(true);
    expect(thor.maxHp).toBe(13 + 2);
    expect(checkInvariants(s)).toEqual([]);
  });
  it('a KO gives a comeback +2 XP', () => {
    const s = started();
    toHeroTurn(s, 'iron');
    clearBoard(s);
    injectGambit(s, 'TS', 'shock');
    heroById(s, 'iron').hp = 1;
    applyAction(s, { type: 'move', to: 'TS' });
    expect(heroById(s, 'iron').xp).toBe(DEFAULT_CONFIG.xpKO);
  });
  it('Ultimate Forms: Sentinel of Liberty blocks 2, Rune King Thor blasts adjacent Doombots, Nexus Being turns the clock back 2', () => {
    const s = started(4, ['cap', 'thor', 'witch', 'hulk']);
    for (const h of s.heroes) {
      h.xp = 8;
      h.level = 3;
      h.maxHp = HEROES[h.id].hp + HEROES[h.id].levels[0].hp + HEROES[h.id].levels[1].hp;
      h.hp = h.maxHp;
    }
    expect(checkInvariants(s)).toEqual([]);
    toHeroTurn(s, 'thor');
    clearBoard(s);
    s.bots.TS = 2;
    s.bots.CP = 3;
    s.bots.ES = 1;
    applyAction(s, { type: 'move', to: 'TS' });
    applyAction(s, { type: 'power' });
    expect(s.bots.TS + s.bots.CP + s.bots.ES).toBe(0);
    applyAction(s, { type: 'endTurn' });
    s.doom.energy = 12;
    s.doom.loc = 'AT';
    const hp = heroById(s, 'cap').hp;
    const ev = applyAction(s, { type: 'order', order: 'strike', to: 'AT', target: 'cap' });
    const roll = ev.find((e) => e.k === 'roll') as { hits: number };
    expect(heroById(s, 'cap').hp).toBe(Math.max(1, hp - Math.max(0, roll.hits - 2)) === heroById(s, 'cap').hp ? heroById(s, 'cap').hp : -1);
    const dmg = ev.find((e) => e.k === 'heroDamage') as { blocked: number };
    expect(dmg.blocked).toBe(Math.min(2, roll.hits));
    applyAction(s, { type: 'chooseHero', hero: 'witch' });
    const clock = s.clock;
    s.doom.energy = 5;
    applyAction(s, { type: 'power', slot: 0 });
    expect(s.clock).toBe(clock - 2);
    expect(s.doom.energy).toBe(2);
  });
  it('Doom Rises at Clock 9 and 18: +1 attack die each', () => {
    const s = started();
    toHeroTurn(s, 'cap');
    applyAction(s, { type: 'endTurn' });
    expect(s.doom.rise).toBe(0);
    s.clock = 8;
    s.doom.energy = 12;
    const ev = applyAction(s, { type: 'order', order: 'accelerate' });
    expect(ev.some((e) => e.k === 'doomRise')).toBe(true);
    expect(s.doom.rise).toBe(1);
    expect(doomAttackDice(s)).toBe(DEFAULT_CONFIG.doomDice + 1);
  });
});
