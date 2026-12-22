// Hints for people on their first game, and the short practice round. A hint is a decent idea,
// never the best one. It doesn't watch your friends' energy, plan combos or time an Ultimate.
import { HEROES } from './data';
import { average, combo, COST } from './heroes';
import {
  allowed,
  createParty,
  current,
  currentPlayer,
  floorOf,
  hitFor,
  minutesLeft,
  need,
  partnersFor,
  place,
  planMinutes,
  playerName,
  poolOf,
  tick,
  totalOf,
  play,
  type Party,
  type Step,
} from './party';
import { seedRng } from './rng';
import { plans } from './world';

/** The stone a new team should keep hitting: the one that's nearly loose. */
export function focus(s: Party, preferred?: number) {
  if (s.phase !== 'engines') return preferred !== undefined && s.rifts[preferred]?.hp ? preferred : -1;
  if (preferred !== undefined && s.engines[preferred]?.hp) return preferred;
  return s.engines.reduce((b, e, i) => (e.hp && (b < 0 || e.hp < s.engines[b].hp) ? i : b), -1);
}

export type Hint = { step: Step; why: string };
export function hint(s: Party, target?: number): Hint {
  const p = currentPlayer(s);
  const at = focus(s, target);
  const try_ = (step: Step, why: string): Hint | null => (allowed(s, step) ? { step, why } : null);
  const pool = average({ dice: s.players.reduce((v, _, i) => v + poolOf(s, i, 'push'), 0) });
  const cost = tick(s) + planMinutes(s);
  // Easy to spot: a friend sitting on two or more.
  const partner = partnersFor(s).find(({ q }) => q.energy >= 2);
  const last = minutesLeft(s) <= cost;
  return (
    (s.stage === 3 && (pool > s.boss || last || s.boss <= floorOf(s))
      ? try_({ do: 'push' }, 'Everyone together can probably finish him now.')
      : null) ??
    (planMinutes(s) >= 2 && s.ap === 1
      ? try_({ do: 'block' }, `${plans[s.plan].name} would cost you ${planMinutes(s)} more minutes.`)
      : null) ??
    (partner
      ? try_({ do: 'combo', at, with: partner.i }, `${playerName(partner.q)} has energy too. Ask them.`)
      : null) ??
    (p.energy >= COST.power && !(s.stage === 1 && average(hitFor(s, 'power')) < need(s))
      ? try_({ do: 'power', at }, `${HEROES[p.id].power.name} hits harder than a normal attack.`)
      : null) ??
    try_({ do: 'attack', at }, `Hit ${place(s, at)} and get 1 energy.`) ??
    try_({ do: 'push' }, 'Only the whole team can finish him.') ?? { step: { do: 'block' }, why: 'Stop Doom’s plan.' }
  );
}
/** Names for a combo button. */
export const pairWith = (s: Party, i: number) => combo(s.players[current(s)].id, s.players[i].id);

// ---------------------------------------------------------------- the five-tap practice
// Real rules and real dice on a small board. Each lesson starts from a set position, so it always
// shows what it says it will. Nothing here touches a saved game.
export type Lesson = { title: string; text: string; step: Step; make: () => Party };
const start = () => {
  const s = createParty(
    [
      { id: 'cap', name: '' },
      { id: 'iron', name: '' },
    ],
    7,
    { level: 'casual', timeline: 'home', festive: false },
  );
  s.engines.forEach((e, i) => (e.hp = e.max = [6, 14, 16][i]));
  s.deck = [];
  s.nextEvent = 99;
  s.quest.state = 'failed';
  s.players.forEach((p) => (p.energy = 2));
  return s;
};
/** Find dice that tell the story. The search is fixed, so everyone gets the same ones. */
const rig = (make: (seed: number) => Party, good: (s: Party) => boolean) => {
  for (let seed = 1; seed < 400; seed++) {
    const s = make(seed);
    if (good(s)) return s;
  }
  throw Error('No lesson found');
};
const second = () =>
  rig(
    (seed) => {
      const s = start();
      s.rng = seedRng(seed);
      play(s, { do: 'attack', at: 0 });
      return s;
    },
    (s) => {
      if (!s.roll || totalOf(s.roll) !== 3) return false;
      const after = structuredClone(s);
      play(after, { do: 'jump', by: 1 });
      return after.engines[0].hp === 0;
    },
  );
export const lessons: Lesson[] = [
  {
    title: 'Go for a stone',
    text: 'Doom stole three Infinity Stones, and they hold up his shield. Take any two before midnight and it falls.',
    step: { do: 'attack', at: 0 },
    make: () =>
      rig(
        (seed) => {
          const s = start();
          s.rng = seedRng(seed);
          return s;
        },
        (s) => {
          const next = structuredClone(s);
          play(next, { do: 'attack', at: 0 });
          return JSON.stringify(next) === JSON.stringify(second());
        },
      ),
  },
  {
    title: 'Jump in for a friend',
    text: 'Three hits won’t get it. On any roll, a teammate can spend 1 energy to help. You’re Iron Man now.',
    step: { do: 'jump', by: 1 },
    make: second,
  },
  {
    title: 'Block Doom’s plan',
    text: 'Every turn costs 1 minute, and Doom always has a plan. This one costs 2 more. Use your last move to stop it.',
    step: { do: 'block' },
    make: () => {
      const s = second();
      play(s, { do: 'jump', by: 1 });
      s.plan = 'surge';
      return s;
    },
  },
  {
    title: 'Decide together',
    text: 'The multiverse is breaking, so expect surprises. On your own phones, votes stay secret until everyone’s in.',
    step: { do: 'pick', option: 0, who: -1 },
    make: () => {
      const s = second();
      play(s, { do: 'jump', by: 1 });
      s.event = {
        id: 'cities',
        scene: { A: 0, B: 1, a: 'Captain America', b: 'Iron Man', luck: 50, final: false, n: 2 },
      };
      return s;
    },
  },
  {
    title: 'Finish him together',
    text: 'Nobody beats Doom alone. Everyone goes once. Tap as the ring closes to hit harder.',
    step: { do: 'join', by: 0, grade: 3 },
    make: () =>
      rig(
        (seed) => {
          const s = start();
          s.phase = 'final';
          s.stage = 3;
          s.engines[0].hp = s.engines[1].hp = 0;
          s.plates = 0;
          s.boss = 9;
          s.maxBoss = 30;
          s.rifts = [
            { hp: 0, max: 5 },
            { hp: 0, max: 5 },
          ];
          s.players.forEach((p) => {
            p.ult = false;
            p.level = 3;
          });
          s.rng = seedRng(seed);
          play(s, { do: 'push' });
          play(s, { do: 'join', by: 1, grade: 2 });
          return s;
        },
        (s) =>
          [5, 6].includes(s.together!.total) &&
          [0, 1, 2, 3].every((grade) => {
            const next = structuredClone(s);
            play(next, { do: 'join', by: 0, grade });
            return next.winner === 'heroes';
          }),
      ),
  },
];
