// A sensible player. It fills in for people whose phone has dropped out, and it plays the
// thousands of games that balance the difficulty levels. It never sees hidden results.
import { atLeast, combo, COST, GROW, kits, spread, type Hit } from './heroes';
import {
  allowed,
  canJump,
  canPick,
  current,
  engineHidden,
  eventOf,
  floorOf,
  GRADES,
  hitFor,
  joining,
  minutesLeft,
  need,
  partnersFor,
  planHidden,
  planMinutes,
  play,
  poolOf,
  tick,
  totalOf,
  validTarget,
  type Kind,
  type Party,
  type Step,
} from './party';
import { randInt, type RngState } from './rng';
import { BEAM } from './world';

const TURN = 14; // damage a team does in a typical turn
const SPARK = 3; // what one energy is worth
const PLATE = 6.5;

/** What a minute is worth, in damage. */
const minute = (s: Party) => Math.min(7, TURN / (tick(s) + 1.1)) * (minutesLeft(s) < s.limit / 4 ? 1.35 : 1);

/** Which two engines this team should be breaking. */
export function aims(s: Party): number[] {
  const m = minute(s);
  const n = s.players.length;
  const blind = engineHidden(s) && !s.players.some((p) => p.id === 'widow');
  const cost = (i: number) => {
    const e = s.engines[i];
    if (!e.hp) return -999;
    const perk =
      blind ? 0 : e.kind === 'clock' ? 4 * m : e.kind === 'siphon' ? n * 1.9 * SPARK : PLATE + 1;
    return e.hp - perk * 0.9;
  };
  return [0, 1, 2].sort((a, b) => cost(a) - cost(b)).slice(0, 2);
}

/** What landing this many hits on a target would be worth. */
function worth(s: Party, at: number, hits: number, pierce: boolean, focus: number[]): number {
  const through = pierce ? hits : Math.max(0, hits - s.armor);
  const chip = pierce ? 0 : Math.min(hits, s.armor) * 0.5;
  let v = chip;
  if (s.phase === 'engines') {
    const e = s.engines[at];
    const real = focus.includes(at) ? 1 : 0.35;
    v += Math.min(e.hp, through) * real;
    if (through >= e.hp) v += focus.includes(at) ? 5 : -2;
    // finish what's nearly done
    else if (focus[0] === at || (focus.includes(at) && !s.engines[focus[0]].hp)) v += through * 0.12;
  } else if (s.stage === 1) {
    v += Math.min(s.plates, Math.max(pierce && through ? 1 : 0, Math.floor(through / need(s)))) * PLATE;
  } else if (at >= 0) {
    const r = s.rifts[at];
    const turns = Math.max(0.6, (s.boss - floorOf(s)) / TURN);
    v += (Math.min(r.hp, through) / r.hp) * Math.min(26, turns * minute(s)) * 0.8;
  } else v += Math.min(Math.max(0, s.boss - floorOf(s)), through);
  if (s.plan === 'beam' && !s.blocked && s.dealt < BEAM && s.dealt + through >= BEAM) v += 4 * minute(s);
  return v;
}
const mean = (chance: number[], f: (hits: number) => number) => chance.reduce((v, p, i) => v + (p > 1e-5 ? p * f(i) : 0), 0);

/** How much Doom's plan would hurt if nobody stops it. */
export function threat(s: Party): number {
  if (s.blocked) return 0;
  const m = minute(s);
  // On a guess, his average plan.
  if (planHidden(s) && !s.players.some((p) => p.id === 'widow')) return 5;
  if (planMinutes(s)) return planMinutes(s) * m;
  if (s.plan === 'armor') return s.phase === 'final' && s.stage === 1 ? 4.5 : 3;
  if (s.plan === 'drain') return s.players.filter((p) => p.energy >= 2).length * SPARK;
  if (s.plan === 'trap') return 5;
  return 5;
}
function extras(s: Party, h: Hit, others: number): number {
  let v = (h.time ?? 0) * minute(s) + (h.fuse ?? 0) + (h.boost ?? 0) * 0.83 + (h.foil ?? 0) * 4;
  if (h.block) v += threat(s);
  if (h.splash) v += h.splash * others * 0.6;
  return v;
}

export type Idea = { step: Step; value: number };
/** Every move the active player could make now, best first. */
export function ideas(s: Party): Idea[] {
  const me = current(s);
  const p = s.players[me];
  const focus = aims(s);
  const out: Idea[] = [];
  const full = p.energy >= kits[p.id].energy;
  const targets = (s.phase === 'engines' ? [0, 1, 2] : [-1, 0, 1]).filter((t) => validTarget(s, t));
  const add = (step: Step, value: number) => allowed(s, step) && out.push({ step, value });
  const score = (kind: Kind, at: number, partner = -1) => {
    const h = hitFor(s, kind, me, partner);
    return mean(spread(h), (hits) => worth(s, at, hits, !!h.pierce, focus)) + extras(s, h, targets.length - 1);
  };
  const late = minutesLeft(s) <= tick(s) + planMinutes(s);
  for (const at of targets) {
    add({ do: 'attack', at }, score('attack', at) + (full ? 0 : SPARK));
    add({ do: 'power', at }, score('power', at) - COST.power * SPARK * (full ? 0.7 : 1));
    // An Ultimate spent on an engine is one Doom never feels.
    add({ do: 'ultimate', at }, score('ultimate', at) - (s.phase === 'engines' ? 11 : s.stage === 3 ? 4 : 6));
    for (const { i } of partnersFor(s))
      add({ do: 'combo', at, with: i }, score('combo', at, i) - (COST.combo * (full ? 0.7 : 1) + COST.partner) * SPARK);
  }
  add({ do: 'block' }, threat(s) * (late ? 1.6 : 1));
  if (s.phase === 'final' && s.stage === 3) {
    const pool = s.players.reduce((v, _, i) => v + poolOf(s, i, 'push') + 1.5, 0);
    const chance = atLeast(spread({ dice: Math.round(pool) }), s.boss);
    const last = late || minutesLeft(s) <= (tick(s) + 1) * 1.5;
    add({ do: 'push' }, chance > 0.8 ? 60 * chance : chance > (last ? 0.3 : 0.62) ? 26 * chance : 2);
  }
  return out.sort((a, b) => b.value - a.value);
}

/** Who should jump in on the roll that's on the table, and what it's worth to them. */
export function helpers(s: Party): { by: number; value: number }[] {
  const r = s.roll;
  if (!r) return [];
  const focus = aims(s);
  const now = totalOf(r);
  const v = (hits: number, pierce = r.pierce) => worth(s, r.at, hits, pierce, focus);
  const base = v(now);
  return s.players
    .flatMap((p, by) => {
      if (!canJump(s, by)) return [];
      let gain = 0;
      const each = r.twin ? 2 : 1;
      const more = (p.level - 1) * GROW.jump;
      const dice = (count: number, from = now) => mean(spread({ dice: count, big: r.big }), (x) => v(from + x * each));
      if (p.id === 'cap') gain = (s.blocked ? dice(2 + more) : dice(more) + threat(s)) - base;
      else if (p.id === 'iron') gain = dice(4 + more) - base;
      else if (p.id === 'thor') gain = v(now + (2 + more) * each) - base;
      else if (p.id === 'hulk')
        gain =
          mean(spread({ dice: more, big: r.big }), (x) =>
            v(now + (Math.max(...r.dice.map((d) => (d === 2 ? r.big : d))) + x) * each, true),
          ) - base;
      else if (p.id === 'widow') gain = dice(r.dice.filter((d) => !d).length + more) - base;
      else
        gain =
          mean(spread({ dice: r.dice.length, flat: r.flat, big: r.big, twin: r.twin }), (x) =>
            v(Math.max(now, x) + Math.round(more * 0.83) * each),
          ) - base;
      // A turn closer to a new form is worth having too.
      if (p.level < 3) gain += 0.6;
      const price = p.energy >= kits[p.id].energy ? SPARK * 0.55 : SPARK;
      return [{ by, value: gain - price }];
    })
    .sort((a, b) => b.value - a.value);
}

/** A rough score for a position. Only used to compare the options of an event. */
function standing(s: Party): number {
  const m = minute(s);
  let left = 0;
  if (s.phase === 'engines') {
    const sure = aims(s);
    left += sure.reduce((v, i) => v + s.engines[i].hp, 0) + (s.plates * PLATE) / 1.4 + s.boss;
  } else {
    left += s.plates * PLATE + s.boss;
    left += s.rifts.reduce((v, r) => v + (r.hp ? 6 : 0), 0);
  }
  let v = minutesLeft(s) * m - left;
  for (const p of s.players)
    v += p.energy * SPARK + (p.ult ? 8 : 0) - (p.trapped ? 5 : 0) + p.boost * 0.83;
  v += s.foil * 4 + (s.blocked ? 3 : 0) - s.armor;
  const f = s.flags;
  // It knows what the card says, not the secret.
  if (f.bargain !== undefined) v -= 3.5 * m;
  for (const k of ['ferry', 'variant', 'santa', 'quiet'] as const) if (f[k] !== undefined) v += 9;
  if (f.left !== undefined) v -= 5;
  if (f.pigeon !== undefined) v -= 1.5 * m;
  return v;
}
/** The best answer to an event. Hidden luck is averaged out, not read. */
export function choose(s: Party): Step & { do: 'pick' } {
  const e = eventOf(s)!;
  const options: { option: number; who: number }[] = [];
  if (e.kind === 'offer' || e.kind === 'hero') {
    s.players.forEach((_, who) => options.push({ option: 0, who }));
    if (e.kind === 'offer') options.push({ option: -1, who: -1 });
  } else e.options!.forEach((_, option) => options.push({ option, who: -1 }));
  let best = { option: options[0].option, who: options[0].who, value: -Infinity };
  for (const o of options) {
    if (!canPick(s, o.option, o.who)) continue;
    let value = 0;
    for (const luck of [10, 30, 50, 70, 90]) {
      const t = structuredClone(s);
      t.event!.scene.luck = luck;
      play(t, { do: 'pick', ...o });
      value += t.phase === 'end' ? -99 : standing(t);
    }
    if (value > best.value) best = { ...o, value };
  }
  // Dares are for people. The pilot assumes a good-natured table.
  if (e.kind === 'dare') return { do: 'pick', option: 0, who: -1 };
  return { do: 'pick', option: best.option, who: best.who };
}

export type Skill = {
  slip: number; // how often they do something else entirely
  notice: number; // how often a useful jump-in is spotted
  argue: number; // how often a vote goes the wrong way
  touch: number; // timing on the closing ring, 0–3
};
export const skills = {
  sharp: { slip: 0, notice: 1, argue: 0, touch: 2.6 },
  friends: { slip: 0.12, notice: 0.7, argue: 0.3, touch: 1.7 },
  fresh: { slip: 0.3, notice: 0.4, argue: 0.5, touch: 1.1 },
} satisfies Record<string, Skill>;

/** The next step for a table where everybody plays at this skill. */
export function pilot(s: Party, skill: Skill, dice: RngState): Step {
  const luck = (chance: number) => randInt(dice, 1000) < chance * 1000;
  if (s.together) {
    // spread around their usual timing, never outside 0–3
    const grade = Math.floor(skill.touch) + +luck(skill.touch % 1) + (luck(0.3) ? 1 : 0) - (luck(0.3) ? 1 : 0);
    return { do: 'join', by: joining(s), grade: Math.max(0, Math.min(GRADES, grade)) };
  }
  if (s.event) {
    if (luck(skill.argue)) {
      const e = eventOf(s)!;
      const open: { option: number; who: number }[] =
        e.kind === 'offer' || e.kind === 'hero'
          ? s.players.map((_, who) => ({ option: 0, who }))
          : e.options!.map((_, option) => ({ option, who: -1 }));
      if (e.kind === 'offer') open.push({ option: -1, who: -1 });
      const fair = open.filter((o) => canPick(s, o.option, o.who));
      return { do: 'pick', ...fair[randInt(dice, fair.length)] };
    }
    return choose(s);
  }
  if (s.roll) {
    const helper = helpers(s).find((h) => h.value > 0.35);
    if (helper && luck(skill.notice)) return { do: 'jump', by: helper.by };
    return { do: 'land' };
  }
  // Let a trapped friend out when it buys back a whole move.
  const me = current(s);
  const n = s.players.length;
  for (let k = 0; k < Math.min(3, n); k++) {
    const who = (me + k) % n;
    if (!s.players[who].trapped) continue;
    const by = s.players.findIndex((p, i) => i !== who && p.energy >= 2);
    if (by >= 0 && luck(skill.notice)) return { do: 'free', by, who };
  }
  const list = ideas(s);
  if (!list.length) return { do: 'block' };
  if (luck(skill.slip)) return list[randInt(dice, list.length)].step;
  return list[0].step;
}
/** What a hero's combo with a partner would do. Handy for labels. */
export const comboWith = (s: Party, i: number) => combo(s.players[current(s)].id, s.players[i].id);
