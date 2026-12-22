// Party's screens as plain strings. Nothing in here changes the game.
import { HEROES, HERO_IDS, LOCATIONS } from '../core/data';
import { events } from '../core/events';
import { average, brief, combo, COST, GROW, extras, formText, jumpShort, kits } from '../core/heroes';
import type { Hint, Lesson } from '../core/guidance';
import { rank } from '../core/minute';
import {
  allowed,
  canJump,
  current,
  currentPlayer,
  down,
  engineHidden,
  eventOf,
  filled,
  floorOf,
  hitFor,
  joining,
  maxEnergy,
  minutesLeft,
  need,
  openRifts,
  partnersFor,
  planHidden,
  planMinutes,
  playerName,
  poolOf,
  questLine,
  round,
  tick,
  totalOf,
  tune,
  type Kind,
  type Party,
  type Player,
  type Roll,
  type Seat,
  waiting,
  type Setup,
} from '../core/party';
import { afterCredits, awards, ending, feats } from '../core/story';
import { calls, type Table } from '../core/table';
import type { HeroId } from '../core/types';
import { BEAM, engineKinds, levels, plans, timelineIds, timelines, type Level } from '../core/world';
import { art, icon, musicButton, safe } from './presentation';

export type View = {
  s: Party;
  table?: Table; // only in a phone room
  me: number; // my seat in a room, or −1 when everyone shares this screen
  target: number;
  open: '' | 'combo';
  hint?: Hint | null;
  lesson?: Lesson & { index: number };
  peek?: boolean;
  host?: boolean;
};

export const name = (p: Seat) => safe(playerName(p));
const s1 = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;
/** A player in the colours of the form they've reached. */
export const look = (p: Player) => art(p.id, p.level);
export const face = (who: HeroId | Player) =>
  `<i class="face" style="${typeof who === 'string' ? art(who) : look(who)}" aria-hidden="true"></i>`;
/** Keep words like jump-in in one piece. */
export const whole = (text: string) => safe(text).replace(/-/g, '\u2011');
/** A face inside a ring that fills up on the way to the next form. */
export const ringed = (s: Party, p: Player) =>
  `<span class="halo l${p.level}" style="--p:${filled(s, p).toFixed(3)}">${face(p)}</span>`;
/** What they've become, or nothing yet. */
export const form = (p: Player) => (p.level > 1 ? HEROES[p.id].levels[p.level - 2].title : '');
const bolts = (n: number) => `<span class="b-cost" aria-label="${n} energy">${icon('bolt').repeat(n)}</span>`;
const pips = (p: Player) =>
  `<span class="pips" aria-label="${p.energy} of ${maxEnergy(p)} energy">${Array.from({ length: maxEnergy(p) }, (_, i) => `<i class="${i < p.energy ? 'on' : ''}"></i>`).join('')}</span>`;
const energy = (p: Player) =>
  `<span class="b-energy" aria-label="${p.energy} of ${maxEnergy(p)} energy">${Array.from({ length: maxEnergy(p) }, (_, i) => `<i class="${i < p.energy ? 'on' : ''}">${icon('bolt')}</i>`).join('')}</span>`;
/** Does this screen control the active hero? */
export const mine = (v: View) =>
  v.me < 0 || v.me === current(v.s) || (!!v.host && !v.table!.seats[current(v.s)].online);
const list = (names: string[], join = 'or') =>
  names.length < 3 ? names.join(` ${join} `) : `${names.slice(0, -1).join(', ')} ${join} ${names[names.length - 1]}`;

// ---------------------------------------------------------------- the frame around the fight
export function topBar(v: View) {
  const left = Math.max(0, minutesLeft(v.s));
  const cost = v.s.phase === 'end' || v.lesson ? 0 : Math.min(left, tick(v.s) + (planHidden(v.s) ? 0 : planMinutes(v.s)));
  const late = left <= Math.max(3, cost);
  const time = left ? `11:${String(60 - left).padStart(2, '0')}` : '12:00';
  return `<button class="b-icon" data-p="${v.lesson ? 'home' : 'menu'}" aria-label="${v.lesson ? 'Leave practice' : 'Game menu'}">${icon(v.lesson ? 'exit' : 'menu')}</button>
    <div class="b-clock ${late ? 'late' : ''}" role="timer" aria-label="${s1(left, 'minute')} to midnight">
      <b>${time}</b>
      <span>${left ? `${left} min to midnight` : 'Midnight'}</span>
      <i class="b-bar"><i style="width:${(100 * (left - cost)) / v.s.limit}%"></i><i class="due" style="width:${(100 * cost) / v.s.limit}%"></i></i>
    </div>${musicButton()}`;
}
export function goal(v: View) {
  const s = v.s;
  if (v.lesson)
    return `<span class="b-step">Practice · ${v.lesson.index + 1} of 5</span>`;
  const text =
    s.phase === 'engines'
      ? down(s)
        ? '<b>1 down.</b> Break one more engine'
        : '<b>Break 2</b> of the 3 engines'
      : s.stage === 1
        ? `<b>Break his armour.</b> ${need(s)} hits in one roll per plate`
        : s.stage === 2
          ? openRifts(s)
            ? '<b>Hit Doom,</b> or close the rifts to slow the clock'
            : '<b>Hit Doom</b> while the rifts are shut'
          : '<b>Finish him together</b>';
  const q = s.quest;
  const quest =
    q.state === 'open'
      ? `<span class="b-quest">${questLine(s)}${q.goal > 1 && q.id !== 'heavy' ? ` · ${Math.min(q.count, q.goal)}/${q.goal}` : ''} <em>+${tune.quest} min</em></span>`
      : q.state === 'done'
        ? `<span class="b-quest done">${icon('yes')} Side mission done</span>`
        : '';
  return `<span class="b-goal-text">${text}</span>${quest}`;
}

const reactor = (i: number) => `<svg class="reactor" aria-hidden="true" viewBox="0 0 150 158">
  <defs><linearGradient id="steel${i}" x1="0" y1="0" x2="1" y2="0">
    <stop stop-color="#0b101b"/><stop offset=".24" stop-color="#69889a"/><stop offset=".35" stop-color="#0a2038"/><stop offset=".6" stop-color="#032327"/><stop offset=".88" stop-color="#ccffed"/><stop offset="1" stop-color="#183949"/>
  </linearGradient></defs>
  <g stroke="#061420" stroke-width="2" fill="url(#steel${i})">
    <path d="m10 133 33-17h64l33 17-11 13H21Z"/><path d="m31 123 18-62 9 23-2 21h38l-2-21 9-23 18 62-18 9H49Z"/>
    <path d="m52 117 10-82 13-24 13 24 10 82-23 13z"/>
  </g><path d="M75 113V42m-9 69 2-37m16 37-2-37" stroke="currentColor" stroke-width="4"/>
  <circle class="fuel" cx="75" cy="36" r="12" fill="currentColor"/>
  <path d="M75 35V0" stroke="currentColor" stroke-width="4"/>
  <g fill="none" stroke="currentColor" stroke-width="2.4">
    <ellipse class="orbit" cx="75" cy="68" rx="53" ry="14" transform="rotate(-14 75 68)"/>
    <ellipse cx="75" cy="127" rx="57" ry="13"/>
  </g>
  <path class="scar" d="m60 22 12 21-9 16 15 20-11 18M97 44 83 60l9 17-14 9" fill="none" stroke="#ffb27a" stroke-width="3"/></svg>`;

const marks = (v: View, at: number) => {
  const who = v.table?.seats.filter((x) => x.online && x.mark === at) ?? [];
  return who.length
    ? `<span class="b-marks" aria-label="${who.map(name).join(', ')} pointing here">${who.map((x) => face(v.s.players.find((p) => p.id === x.id)!)).join('')}</span>`
    : '';
};
export function targets(v: View) {
  const s = v.s;
  const can = mine(v);
  const aim = (at: number) => `data-p="aim" data-at="${at}" aria-pressed="${v.target === at}"`;
  if (s.phase === 'engines') {
    const spy = engineHidden(s) && !(v.me >= 0 ? s.players[v.me].id === 'widow' : false);
    return s.engines
      .map((e, i) => {
        const k = engineKinds[e.kind];
        const label = !e.hp ? 'Destroyed' : spy ? 'Unknown until one breaks' : k.short;
        return `<button class="b-engine ${e.hp ? '' : 'down'} ${e.hp && e.hp <= e.max * 0.4 ? 'low' : ''} ${v.target === i ? 'aimed' : ''} ${can ? '' : 'watch'}" ${aim(i)} data-zone="${i}" ${e.hp ? '' : 'disabled'}>
          ${marks(v, i)}<strong>${LOCATIONS[e.loc].name}</strong>
          <span class="b-hp">${reactor(i)}<b>${e.hp || ''}</b></span>
          <i class="meter"><i style="width:${(100 * e.hp) / e.max}%"></i></i>
          <small>${label}</small>
        </button>`;
      })
      .join('');
  }
  const rift = (i: number) => {
    const r = s.rifts[i];
    if (!r) return '';
    return `<button class="b-rift ${r.hp ? '' : 'down'} ${v.target === i ? 'aimed' : ''}" ${aim(i)} data-zone="${i}" ${r.hp ? '' : 'disabled'}>
      ${marks(v, i)}<strong>${r.hp ? 'Rift' : 'Closed'}</strong>
      <span class="b-hp"><span class="tear"></span><b>${r.hp || ''}</b></span><small>${r.hp ? '−1 min a turn' : 'Slower clock'}</small></button>`;
  };
  const boss =
    s.stage === 1
      ? `<strong>Doom’s armour</strong><span class="b-hp"><b>${s.plates}</b><em>${s.plates === 1 ? 'plate' : 'plates'}</em></span>
        <i class="b-plates">${Array.from({ length: s.maxPlates }, (_, i) => `<i class="${i < s.plates ? 'on' : ''}"></i>`).join('')}</i>`
      : `<strong>Doom</strong><span class="b-hp"><b>${s.boss}</b></span>
        <i class="meter"><i style="width:${(100 * s.boss) / s.maxBoss}%"></i></i>${s.stage === 3 && s.boss <= floorOf(s) ? '<small>Finish him together</small>' : ''}`;
  return `${rift(0)}<button class="b-boss ${v.target === -1 ? 'aimed' : ''}" ${aim(-1)} data-zone="-1">${marks(v, -1)}${boss}</button>${rift(1)}`;
}

export function plan(v: View) {
  const s = v.s;
  const p = plans[s.plan];
  const hidden = planHidden(s) && !s.blocked && !(v.me >= 0 && s.players[v.me].id === 'widow');
  const base = tick(s);
  const cost = base + (hidden ? 0 : planMinutes(s));
  const state = { '': '', blocked: 'Blocked', frozen: 'Frozen', broken: 'Broken' }[s.blocked];
  const effect = hidden
    ? 'Nobody can see it'
    : s.plan === 'trap' && s.victim >= 0
      ? `Traps ${name(s.players[s.victim])}`
      : s.plan === 'beam'
        ? `Deal ${BEAM} this turn to break it · ${Math.min(BEAM, s.dealt)}/${BEAM}`
        : p.short;
  return `<button class="b-plan ${s.blocked ? 'stopped' : ''} ${s.plan === 'beam' && !s.blocked && !hidden ? 'beam' : ''}" data-p="plan">
    <span class="b-plan-name"><small>Doom’s plan</small><b>${hidden ? 'Hidden' : p.name}</b></span>
    <span class="b-plan-effect">${state ? `<em>${state}</em>` : effect}</span>
    <span class="b-plan-cost"><b>−${cost}${hidden ? '+' : ''} min</b><small>${s.ap === 2 ? 'after 2 moves' : 'after this move'}</small></span></button>`;
}

/** The team in turn order. Whoever's playing comes first, larger, with what they have to spend. */
export function crew(v: View) {
  const s = v.s;
  const n = s.players.length;
  const lead = current(s);
  const free = (i: number) => {
    const by = v.me >= 0 ? v.me : s.players.findIndex((p, k) => k !== i && p.energy >= COST.free);
    return by >= 0 && allowed(s, { do: 'free', by, who: i }) ? by : -1;
  };
  const bubble = (i: number) => {
    const call = v.table?.seats[i]?.call;
    return call !== undefined ? `<q>${safe(calls[call])}</q>` : '';
  };
  const stuck = (i: number) => {
    const p = s.players[i];
    if (p.trapped) {
      const by = free(i);
      return by >= 0
        ? `<button class="b-free" data-p="free" data-by="${by}" data-who="${i}">Free ${bolts(1)}</button>`
        : '<em>Trapped</em>';
    }
    return v.table && !v.table.seats[i].online ? '<em>Offline</em>' : '';
  };
  const cls = (i: number) =>
    `${i === v.me ? 'me' : ''} ${v.table && !v.table.seats[i].online ? 'away' : ''} ${s.players[i].trapped ? 'trapped' : ''}`;
  const label = (i: number) => `${name(s.players[i])}, ${form(s.players[i]) || HEROES[s.players[i].id].name}`;
  const p = s.players[lead];
  // The host plays for a phone that has gone. Say so where it doesn't push the moves down.
  const cover = v.me >= 0 && v.me !== lead && mine(v);
  const what = cover ? 'You’re playing for them' : form(p) || (p.name ? HEROES[p.id].name : kits[p.id].style);
  const active = `<div class="b-mate now ${cls(lead)}" style="${look(p)}" data-seat="${lead}">
      <button data-p="card" data-id="${p.id}" aria-label="${label(lead)}, playing now">${ringed(s, p)}</button>
      <div class="b-now"><b>${v.me === lead ? 'Your turn' : name(p)}</b><small class="${!cover && p.level > 1 ? 'form' : ''}">${what}</small>
        <span>${s.phase === 'end' || s.together ? '' : `<em>${s1(Math.max(0, s.ap), 'move')}</em>`}${energy(p)}</span></div>
      ${bubble(lead)}${stuck(lead)}</div>`;
  return (
    active +
    Array.from({ length: n - 1 }, (_, k) => (lead + 1 + k) % n)
      .map((i) => {
        const q = s.players[i];
        return `<div class="b-mate ${cls(i)}" style="${look(q)}" data-seat="${i}">
        <button data-p="card" data-id="${q.id}" aria-label="${label(i)}">${ringed(s, q)}<b>${i === v.me ? 'You' : name(q)}</b>${pips(q)}</button>
        ${bubble(i)}${stuck(i)}</div>`;
      })
      .join('')
  );
}

// ---------------------------------------------------------------- the active hero's moves
const about = (n: number) => `about ${Math.round(n)}`;
function move(o: {
  p: string;
  data?: string;
  title: string;
  sub: string;
  cost?: number;
  tag?: string;
  on: boolean;
  cls?: string;
  mark?: boolean;
}) {
  return `<button class="b-move ${o.cls ?? ''} ${o.mark ? 'hinted' : ''}" data-p="${o.p}" ${o.data ?? ''} ${o.on ? '' : 'disabled'}>
    <span class="b-move-top"><b>${o.title}</b>${o.cost ? bolts(o.cost) : o.tag ? `<em>${o.tag}</em>` : ''}</span><small>${o.sub}</small></button>`;
}
const hitText = (s: Party, kind: Kind, partner = -1, most = 9) => {
  const h = hitFor(s, kind, undefined, partner);
  return [`${h.dice} dice`, ...brief(h)].slice(0, most).join(' · ');
};
const plateText = (s: Party, avg: number) =>
  s.stage === 1 && avg >= need(s) ? ` · ${about(avg)} hits` : ` · ${about(avg)} hits`;

export function moves(v: View) {
  const s = v.s;
  const me = current(s);
  const p = currentPlayer(s);
  const at = v.target;
  const kit = kits[p.id];
  const L = v.lesson;
  const only = (what: string) => !L || (L.step.do === what && L.index !== 3);
  const pointed = v.hint?.step.do;
  const partners = partnersFor(s);
  const left = s.players.filter((q, i) => i !== me && q.energy >= COST.partner);
  if (v.open === 'combo') return combos(v);
  const comboWhy =
    p.energy < COST.combo
      ? 'You need 1 energy'
      : partners.length
        ? partners.length < 3
          ? `With ${list(partners.map((q) => name(q.q)))}`
          : `${partners.length} friends can join you`
        : left.length
          ? 'You’ve used that one'
          : 'No friend has energy';
  const blockWhy = s.blocked
    ? 'Already stopped'
    : s.plan === 'beam' && !planHidden(s)
      ? 'You can’t block the beam'
      : planHidden(s)
        ? 'Stop whatever it is'
        : planMinutes(s)
          ? `Save ${s1(planMinutes(s), 'minute')}`
          : `Stop ${plans[s.plan].name.toLowerCase()}`;
  const attack = hitFor(s, 'attack');
  const buttons = [
    move({
      p: 'attack',
      title: 'Attack',
      tag: p.energy < maxEnergy(p) ? '+1 energy' : '',
      sub: `${s1(attack.dice, 'die', 'dice')}${plateText(s, average(attack))}`,
      on: only('attack') && allowed(s, { do: 'attack', at }),
      cls: 'attack',
      mark: pointed === 'attack' || L?.step.do === 'attack',
    }),
    move({
      p: 'power',
      title: HEROES[p.id].power.name,
      cost: COST.power,
      sub: p.energy < COST.power ? 'You need 2 energy' : hitText(s, 'power'),
      on: only('power') && allowed(s, { do: 'power', at }),
      cls: 'power',
      mark: pointed === 'power',
    }),
    move({
      p: 'combo',
      title: 'Combo',
      cost: COST.combo,
      sub: comboWhy,
      on: only('combo') && partners.length > 0 && allowed(s, { do: 'combo', at, with: partners[0].i }),
      mark: pointed === 'combo',
    }),
    move({
      p: 'block',
      title: 'Block',
      sub: blockWhy,
      on: only('block') && allowed(s, { do: 'block' }),
      mark: pointed === 'block' || L?.step.do === 'block',
    }),
  ];
  if (p.level === 3 && !L) {
    buttons.push(
      move({
        p: 'ultimate',
        title: kit.ultimate.name,
        tag: s.stage === 3 ? '' : 'Once',
        // Half as wide in the last fight, so just the headlines. Tap your face for the rest.
        sub: p.ult ? hitText(s, 'ultimate', -1, s.stage === 3 ? 3 : 9) : 'Used',
        on: allowed(s, { do: 'ultimate', at }),
        cls: `ultimate ${s.stage === 3 ? '' : 'wide'}`,
      }),
    );
    if (s.stage === 3) {
      const pool = average({ dice: s.players.reduce((n, _, i) => n + poolOf(s, i, 'push'), 0) + s.players.length * 1.5 });
      buttons.push(
        move({
          p: 'push',
          title: 'Assemble',
          tag: 'Everyone',
          sub: `Need ${s.boss} · you’d roll ${about(pool)}`,
          on: allowed(s, { do: 'push' }),
          cls: 'push',
          mark: pointed === 'push',
        }),
      );
    }
  }
  return `${v.hint ? `<p class="b-why">${safe(v.hint.why)} <span>There may be better.</span></p>` : ''}
    <div class="b-moves n${buttons.length}">${buttons.join('')}</div>`;
}
/** A nudge for whoever's playing, tucked into the corner of the sky. */
export const hintButton = (v: View) =>
  !v.lesson && mine(v) && !waiting(v.s) && v.s.phase !== 'end'
    ? `<button class="b-icon b-hint" data-p="hint" aria-label="Need an idea?" aria-pressed="${!!v.hint}">${icon('help')}</button>`
    : '';
function combos(v: View) {
  const s = v.s;
  const p = currentPlayer(s);
  const pairs = partnersFor(s);
  const wide = pairs.length < 4;
  return `<div class="b-who" style="${look(p)}">${face(p)}<span><b>Who’s in?</b><small>${v.table ? 'They have to say yes on their phone' : 'Ask them first. It’s their energy too'}</small></span>
      <button class="b-icon" data-p="close-combo" aria-label="Back">${icon('exit')}</button></div>
    <div class="b-jumps ${wide ? 'solo' : ''}">${pairs
      .map(({ i, q }) => {
        const hit = hitFor(s, 'combo', undefined, i);
        const does = [`${about(average(hit))} hits`, ...(wide ? brief(hit) : [])].join(' · ');
        return `<button class="b-jump" data-p="pair" data-with="${i}" style="${look(q)}">${face(q)}
          <span><small>${name(q)}</small><b>${combo(p.id, q.id).name}</b><small>${does}</small></span>${bolts(1)}</button>`;
      })
      .join('')}</div>`;
}

// ---------------------------------------------------------------- a roll on the table
const DIE = ['', '✸', '✸✸'];
export const die = (d: number, big: number, cls = '') =>
  `<i class="d d${d} ${cls}">${d === 2 ? '✸'.repeat(Math.min(4, big)) : DIE[d]}</i>`;
/** What this roll will do if it lands now, and what would make it better. */
export function verdict(s: Party, r: Roll): string {
  const total = totalOf(r);
  const through = r.pierce ? total : Math.max(0, total - s.armor);
  const soak = total - through;
  if (s.phase === 'final' && s.stage === 1) {
    const goal = need(s);
    const plates = Math.min(s.plates, Math.max(r.pierce && through ? 1 : 0, Math.floor(through / goal)));
    const more = goal - (through % goal);
    return plates
      ? `Breaks ${s1(plates, 'plate')}. ${more} more for another.`
      : `Not enough. <b>${more} more</b> breaks a plate.`;
  }
  const hp = r.at < 0 ? s.boss - floorOf(s) : s.phase === 'engines' ? s.engines[r.at].hp : s.rifts[r.at].hp;
  const what = r.at < 0 ? 'Doom' : s.phase === 'engines' ? LOCATIONS[s.engines[r.at].loc].name : 'the rift';
  const beam =
    s.plan === 'beam' && !s.blocked && !planHidden(s) && s.dealt + through < BEAM
      ? ` ${BEAM - s.dealt - through} more to break the beam.`
      : '';
  if (r.at >= 0 && through >= hp) return `<b>${s.phase === 'engines' ? 'Breaks' : 'Closes'} ${what}!</b>${beam}`;
  if (soak && !through) return `His armour stops all of it.${beam}`;
  const short = r.at >= 0 && hp - through <= 6 ? ` <b>${hp - through} more</b> finishes it.` : '';
  return `${soak ? `Armour stops ${soak}. ` : ''}${through} damage to ${what}.${short}${beam}`;
}
/** Dice shrink so the whole roll fits in one or two rows. */
const dieSize = (count: number) => {
  const rows = count < 13 ? 1 : count < 25 ? 2 : 3;
  const across = Math.ceil(count / rows);
  return Math.floor(Math.min(rows > 1 ? 29 : 38, (344 - (across - 1) * 5) / across));
};
export function tray(s: Party, r: Roll) {
  const by = s.players[r.by];
  const mate = r.with >= 0 ? s.players[r.with] : null;
  const total = totalOf(r);
  const extra = +!!r.flat + +r.smash + +r.twin;
  return `<div class="b-tray" style="${look(by)};--d:calc(${dieSize(r.dice.length + extra * 1.6)}px * var(--k))">
    <div class="t-head">${face(by)}${mate ? face(mate) : ''}<b>${safe(r.name)}</b><small>${name(by)}${mate ? ` + ${name(mate)}` : ''}</small></div>
    <div class="t-dice">${r.dice.map((d) => die(d, r.big)).join('')}${r.flat ? `<i class="d flat">+${r.flat}</i>` : ''}${r.smash ? '<i class="d flat">best ×2</i>' : ''}${r.twin ? '<i class="d flat">all ×2</i>' : ''}</div>
    <div class="t-total"><b>${total}</b><span>${total === 1 ? 'hit' : 'hits'}</span></div>
    <p class="t-note">${verdict(s, r)}</p></div>`;
}
export const jumpText = (s: Party, p: Player) => jumpShort(p.id, p.level, !!s.blocked);
export function rollControls(v: View) {
  const s = v.s;
  const r = s.roll!;
  const can = s.players.map((_, i) => i).filter((i) => canJump(s, i));
  const land = `<button class="b-land" data-p="land"><span>${r.kind === 'attack' ? 'Land the hit' : 'Let it land'}</span></button>`;
  if (v.lesson)
    return `<div class="b-jumps">${can.map((i) => jumpButton(v, i, true)).join('')}</div>`;
  if (v.me >= 0) {
    const helper = can.includes(v.me);
    const waiting = list(can.filter((i) => i !== v.me).map((i) => name(s.players[i])));
    if (helper) return `<div class="b-jumps solo">${jumpButton(v, v.me, true)}</div>`;
    if (mine(v))
      return `<p class="b-say">${can.length ? `${waiting} can still jump in.` : 'Nobody can help.'}</p>${land}`;
    const why = r.jumps.includes(v.me) ? 'You’re in. Nice.' : r.with === v.me ? 'That’s your combo. Hold on.' : 'You need energy to jump in.';
    return `<p class="b-say">${why}</p>${shouts(v)}`;
  }
  return `<p class="b-say">${can.length ? `Who’s jumping in? It costs them ${bolts(1)}` : 'Nobody has the energy to jump in.'}</p>
    <div class="b-jumps n${can.length}">${can.map((i) => jumpButton(v, i)).join('')}</div>${land}`;
}
function jumpButton(v: View, i: number, big = false) {
  const p = v.s.players[i];
  return `<button class="b-jump ${big ? 'big' : ''} ${v.lesson ? 'hinted' : ''}" data-p="jump" data-by="${i}" style="${look(p)}">${face(p)}
    <span><small>${big ? 'Jump in' : name(p)}</small><b>${kits[p.id].jump.name}</b><small>${jumpText(v.s, p)}</small></span>${bolts(1)}</button>`;
}
const shouts = (v: View) =>
  `<div class="b-shouts" role="group" aria-label="Shout to the team">${calls.map((c, i) => `<button data-p="call" data-call="${i}" aria-pressed="${v.table?.seats[v.me]?.call === i}">${safe(c)}</button>`).join('')}</div>`;

// ---------------------------------------------------------------- somebody else's turn
export function watching(v: View) {
  const s = v.s;
  const me = s.players[v.me];
  const p = currentPlayer(s);
  const ask = v.table?.ask;
  if (ask && ask.who === v.me) {
    const c = combo(p.id, me.id);
    return `<div class="b-ask" style="${look(p)}">${face(p)}${face(me)}
      <h3>${name(p)} wants you for ${c.name}</h3><p>${hitText(s, 'combo', v.me)}. It costs you 1 energy.</p>
      <div><button class="b-yes" data-p="answer" data-yes="1">Let’s go</button><button data-p="answer" data-yes="">Not now</button></div></div>`;
  }
  const soon = (v.me - current(s) + s.players.length) % s.players.length;
  const say = ask ? `${name(p)} is asking ${name(s.players[ask.who])} for a combo` : soon === 1 ? 'You’re next' : 'Tap a target to point at it';
  return `<p class="b-say">${say}</p>
    <div class="b-ready ${me.energy ? '' : 'empty'}" style="${look(me)}">${face(me)}<span><small>${me.energy ? 'Ready to jump in' : 'Attack on your turn to charge up'}</small><b>${kits[me.id].jump.name}</b><small>${jumpText(s, me)}</small></span>${bolts(1)}</div>
    ${shouts(v)}`;
}
export const asking = (v: View) => {
  const ask = v.table!.ask!;
  const q = v.s.players[ask.who];
  return `<div class="b-ask" style="${look(q)}">${face(currentPlayer(v.s))}${face(q)}
    <h3>Waiting for ${name(q)}</h3><p>${combo(currentPlayer(v.s).id, q.id).name}. They’ll see it on their phone.</p>
    <div><button data-p="cancel-ask">Do something else</button></div></div>`;
};

// ---------------------------------------------------------------- events and votes
/** A window into somewhere else. Every event opens on a different corner of the supplied art. */
export const glimpse = (id: string) => {
  let n = 7;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return `<i class="b-glimpse" aria-hidden="true" style="--hue:${(n * 47) % 360}deg;--px:${(n * 13) % 100}%;--py:${(n * 29) % 100}%;--pic:var(--${n % 2 ? 'city' : 'storm'})"></i>`;
};
export function sheet(v: View) {
  const s = v.s;
  const w = s.event!;
  const e = eventOf(s)!;
  const c = w.scene;
  const me = v.me >= 0 ? s.players[v.me] : null;
  const seat = v.table?.seats[v.me];
  const lead = current(s);
  const widow = s.players.findIndex((p) => p.id === 'widow');
  const secret = (i: number) => e.options?.[i]?.secret?.(c);
  const spy = widow >= 0 && e.options?.some((_, i) => secret(i));
  const knows = spy && (v.me >= 0 ? v.me === widow : !!v.peek);
  const option = (i: number, o = e.options![i], p = 'vote', data = '') =>
    `<button class="b-option" data-p="${p}" data-option="${i}" data-who="-1" ${data} aria-pressed="${seat?.vote ? seat.vote.option === i && seat.vote.who < 0 : false}">
      <b>${o.title}</b><span class="gain">${o.gain}</span>${o.cost ? `<span class="price">${o.cost}</span>` : ''}
      ${knows && secret(i) ? `<span class="secret">${icon('shield')} ${secret(i)}</span>` : ''}</button>`;
  const heroes = (label: string, test: (i: number) => boolean) =>
    `<div class="b-heroes" role="group" aria-label="${label}" style="--cols:${s.players.length > 4 ? 3 : s.players.length}">${s.players
      .map((p, i) =>
        test(i)
          ? `<button data-p="vote" data-option="0" data-who="${i}" style="${look(p)}" aria-pressed="${seat?.vote?.who === i}">${face(p)}<b>${name(p)}</b></button>`
          : '',
      )
      .join('')}</div>`;
  let body = '';
  let foot = '';
  if (e.kind === 'offer') {
    const o = e.options![0];
    const able = (i: number) => allowed(s, { do: 'pick', option: 0, who: i });
    const deal = `<div class="b-deal"><span class="gain">${o.gain}</span><span class="price">${o.cost}</span></div>`;
    if (me)
      body = `${deal}<div class="b-options">${
        able(v.me)
          ? `<button class="b-option brave" data-p="vote" data-option="0" data-who="${v.me}"><b>I’ll do it</b><span class="gain">${o.title}</span></button>`
          : '<p class="b-say">You’ve already used your Ultimate.</p>'
      }${`<button class="b-option" data-p="vote" data-option="-1" data-who="-1" aria-pressed="${seat?.vote?.option === -1}"><b>Not me</b><span class="price">If nobody does: ${e.nobody!.gain.toLowerCase()}</span></button>`}</div>`;
    else
      body = `${deal}<p class="b-say">Who’s stepping up?</p>${heroes('Who steps up', able)}
        <button class="b-option" data-p="vote" data-option="-1" data-who="-1"><b>${e.nobody!.title}</b><span class="price">${e.nobody!.gain}</span></button>`;
  } else if (e.kind === 'hero') {
    const o = e.options![0];
    body = `<div class="b-deal"><span class="gain">${o.gain}</span></div>${heroes('Vote for a hero', () => true)}`;
  } else if (e.kind === 'dare') {
    const judge = mine(v);
    body = judge
      ? `<div class="b-options">${option(0)}${option(1)}</div>`
      : `<p class="b-say">Do it for real. ${name(s.players[lead])} decides if it counts.</p>`;
  } else body = `<div class="b-options">${option(0)}${option(1)}</div>`;
  if (v.lesson) foot = '';
  else if (v.table && e.kind !== 'dare') {
    const seats = v.table.seats;
    const wait = undecidedNames(v);
    foot = `<div class="b-voters">${seats.map((x) => `<span class="${x.voted || x.vote ? 'in' : ''} ${x.online ? '' : 'away'}">${face(s.players.find((p) => p.id === x.id)!)}</span>`).join('')}</div>
      <p class="b-say">${seat?.vote ? `Waiting for ${wait}. You can still change your mind.` : e.kind === 'offer' ? 'First to say yes gets it.' : 'Your vote stays secret until everyone’s in.'}</p>
      ${v.host && seat?.vote ? '<button class="b-text" data-p="count">Count the votes now</button>' : ''}`;
  } else if (!v.table && (e.kind === 'vote' || e.kind === 'hero'))
    foot = `<p class="b-say">On three, everybody points. ${name(s.players[lead])} breaks a tie. Then tap the winner.</p>`;
  if (spy && v.me < 0 && !v.lesson)
    foot += `<button class="b-text" data-p="peek">${v.peek ? 'Hide it' : `Everyone else look away: ${name(s.players[widow])} can peek`}</button>`;
  return `<div class="b-sheet ${e.tone}" role="dialog" aria-label="${safe(e.title)}">${glimpse(w.id)}
    <small class="b-tag">${w.id === 'assemble' ? 'Shield down' : e.tone === 'rare' ? 'Very rare' : e.festive ? 'Season’s greetings' : 'Multiverse event'}</small>
    <h2>${e.title}</h2><p class="b-story">${safe(e.text(c))}</p>${body}${foot}<i class="b-timer"></i></div>`;
}
const undecidedNames = (v: View) => {
  const t = v.table!;
  const slow = t.seats.filter((x) => x.online && !x.vote && !x.voted).map((x) => (x === t.seats[v.me] ? 'you' : name(x)));
  return slow.length > 2 ? `${slow.length} more` : slow.length ? list(slow, 'and') : 'the count';
};

// ---------------------------------------------------------------- everyone rolls
export function together(v: View, ready: boolean) {
  const s = v.s;
  const t = s.together!;
  const by = joining(s);
  const p = s.players[by];
  const left = Math.max(0, t.need - t.total);
  const my = v.me < 0 || v.me === by;
  const last = t.rolls.length === t.order.length - 1;
  const dice = p ? poolOf(s, by, t.why) : 0;
  // Half the team stands on each side of the number, in the order they'll go.
  const half = Math.ceil(t.order.length / 2);
  const line = (from: number, to: number) =>
    `<div class="g-line">${t.order
      .slice(from, to)
      .map((i) => {
        const r = t.rolls.find((x) => x.by === i);
        return `<span class="${r ? 'in' : i === by ? 'now' : ''}" data-join="${i}" style="${look(s.players[i])}">${face(s.players[i])}<b>${r ? `+${r.sum}` : ''}</b></span>`;
      })
      .join('')}</div>`;
  return `<div class="b-together ${t.why}" style="${p ? look(p) : ''}">
    <div class="g-goal">${line(0, half)}<div><small>${t.why === 'push' ? 'Finish Doom' : 'Last stand'}</small>
      <div class="g-sum"><b>${t.total}</b><span>of ${t.need}</span></div></div>${line(half, t.order.length)}</div>
    <p class="g-left">${left ? `${left} to go${last ? '. It’s all on this one' : ''}` : 'You’ve got it. Pile on!'}</p>
    <div class="g-dial"></div><div class="g-bust">${p ? '<i></i><u class="g-heart"></u>' : ''}</div>
    <div class="g-turn">${
      !p
        ? ''
        : my
          ? ready
            ? `<h2>Tap as the ring closes</h2><p>${dice} dice, and up to 3 more for timing</p>`
            : `<h2>${v.me < 0 ? `Pass to ${name(p)}` : 'You’re up'}</h2><button class="b-land" data-p="ready"><span>I’m ready</span></button>`
          : `<h2>${name(p)}’s up</h2><p>${dice} dice. Cheer them on.</p>`
    }</div></div>`;
}

// ---------------------------------------------------------------- the end
export function results(v: View, fresh: string[], canShare: boolean) {
  const s = v.s;
  const won = s.winner === 'heroes';
  const e = ending(s);
  const left = minutesLeft(s);
  const online = v.table?.seats.every((x) => x.online);
  return `<div class="b-end ${won ? 'won' : 'lost'}">
    <small class="b-tag">${won ? 'Heroes win' : 'Doom wins'} · Round ${round(s)}${won ? ` · ${s1(left, 'minute')} left` : ''}</small>
    <h1>${e.title}</h1><p class="e-text">${safe(e.text)}</p>
    <ol class="e-awards">${awards(s)
      .map(
        (a, i) =>
          `<li style="${look(s.players[a.who])};--i:${i}">${face(s.players[a.who])}<span><small>${name(s.players[a.who])}</small><b>${a.title}</b><small>${safe(a.text)}</small></span></li>`,
      )
      .join('')}</ol>
    ${fresh.length ? `<div class="e-feats">${fresh.map((id) => `<span>${icon('yes')} New: <b>${feats.find((f) => f.id === id)!.name}</b></span>`).join('')}</div>` : ''}
    <button class="e-credits" data-p="credits">${icon('play')} There’s a scene after the credits</button>
    <div class="e-go">
      ${
        v.table
          ? v.host
            ? `<button class="b-gold" data-p="begin" ${online ? '' : 'disabled'}>${online ? 'Same team, new universe' : 'Waiting for everyone to reconnect'}</button><button data-p="lobby">Change rules</button>`
            : `<p class="b-say">${name(v.table.seats[0])} can start the next one.</p>`
          : '<button class="b-gold" data-p="again">Same team, new universe</button><button data-p="roster">Change team</button>'
      }
      ${canShare ? '<button data-p="brag">Tell the group chat</button>' : ''}<button data-p="home">Menu</button></div></div>`;
}
export function brag(s: Party) {
  const won = s.winner === 'heroes';
  const left = minutesLeft(s);
  const a = awards(s);
  const who = (i: number) => playerName(s.players[i]);
  const joke = a.find((x) => ['Doom’s intern', 'All that for one damage', 'Main character syndrome', 'Professional hostage'].includes(x.title)) ?? a[1];
  return won
    ? `We beat Doom with ${s1(left, 'minute')} left. ${who(a[0].who)} was MVP. ${who(joke.who)} got “${joke.title}”.`
    : `Doom beat us. He had ${s.stage ? `${s.boss} health left` : 'his shield up the whole time'}. ${who(joke.who)} got “${joke.title}”. We need more people.`;
}
export function credits(s: Party) {
  const c = afterCredits(s);
  return `<div class="post-scene"><small class="b-tag">After the credits</small><h2>${c.title}</h2>
    ${c.lines.map((l, i) => `<p style="--i:${i}">${safe(l)}</p>`).join('')}
    <button class="b-gold" data-m="close">Back to the awards</button></div>`;
}

// ---------------------------------------------------------------- choosing a team
export const rulesPicker = (setup: Setup, surprise: boolean, open: (id: string) => boolean) => `
  <div class="r-level" role="group" aria-label="Difficulty">${(Object.keys(levels) as Level[])
    .map(
      (l) =>
        `<button data-p="level" data-level="${l}" aria-pressed="${l === setup.level}"><b>${levels[l].name}</b><small>${levels[l].text}</small></button>`,
    )
    .join('')}</div>
  <details class="r-more"><summary>Which Manhattan? <b>${surprise ? 'Surprise me' : timelines[setup.timeline].name}</b></summary>
    <div class="r-worlds"><button data-p="world" data-world="" aria-pressed="${surprise}"><b>Surprise me</b><small>A different one each game</small></button>
    ${timelineIds
      .map((id) => {
        const w = timelines[id];
        const ok = open(id);
        return `<button data-p="world" data-world="${id}" aria-pressed="${!surprise && setup.timeline === id}" ${ok ? '' : 'disabled'}><b>${w.name}</b><small>${ok ? w.text : `Locked. ${w.unlock}`}</small></button>`;
      })
      .join('')}</div>
    <label class="r-festive"><input type="checkbox" data-festive ${setup.festive ? 'checked' : ''}> Christmas surprises</label></details>`;

export function roster(players: Seat[], rules: string) {
  const n = players.length;
  return `<header class="p-head"><button class="b-icon" data-p="home" aria-label="Back to title">${icon('back')}</button><h1>Choose your team</h1>${musicButton()}</header>
    <div class="roster-inner">
    <p>One hero each. Names make the jokes better.</p>
    <div class="roster">${HERO_IDS.map((id) => {
      const d = HEROES[id];
      const k = kits[id];
      const seat = players.find((p) => p.id === id);
      return `<article class="r-card ${seat ? 'on' : ''}" style="${art(id)}">
        <button class="r-pick" data-p="pick" data-id="${id}" aria-pressed="${!!seat}">
          <span class="r-check">${icon(seat ? 'yes' : 'plus')}</span>
          <span class="r-words"><strong>${d.name}</strong><small>${k.style}</small><b>${icon('up')} ${d.levels[1].title}</b></span></button>
        ${seat ? `<input type="text" autocomplete="off" maxlength="16" data-seat="${id}" aria-label="Who’s playing ${d.name}?" value="${safe(seat.name)}" placeholder="Who’s this?">` : ''}
        </article>`;
    }).join('')}</div>${rules}</div>
    <div class="launch"><b>${n < 2 ? 'Pick at least 2 heroes' : s1(n, 'hero', 'heroes')}</b><button class="b-gold" data-p="start" ${n < 2 ? 'disabled' : ''}>Start ${icon('right')}</button></div>`;
}
export function heroCard(id: HeroId, s?: Party) {
  const d = HEROES[id];
  const k = kits[id];
  const p = s?.players.find((q) => q.id === id);
  const row = (label: string, title: string, text: string, cost = '') =>
    `<div><small>${label}</small><b>${title} ${cost}</b><p>${text}</p></div>`;
  return `<div class="hero-sheet" style="${art(id, p?.level)}"><div class="h-art"></div><h2>${p?.name ? `${safe(p.name)} · ` : ''}${d.name}</h2><p class="h-style">${k.style}</p>
    ${row('Always on', k.passive.name, k.passive.text)}
    ${row('On your turn', d.power.name, [`${k.power.dice + GROW.power * ((p?.level ?? 1) - 1)} dice`, ...extras(k.power)].join(', ') + '.', bolts(COST.power))}
    ${row('On a friend’s roll', k.jump.name, k.jump.text, bolts(COST.jump))}
    ${row('Once, in your final form', k.ultimate.name, [`${k.ultimate.dice} dice`, ...(k.ultimate.crew ? ['1 more for each teammate'] : []), ...extras(k.ultimate)].join(', ') + '.')}
    <ol class="h-forms">${d.levels
      .map(
        (l, i) =>
          `<li class="${p && p.level > i + 1 ? 'got' : ''}"><b>${l.title}</b><small>${formText(id, (i + 2) as 2 | 3)}</small></li>`,
      )
      .join('')}</ol>
    <p class="h-how">Attack, block and help to fill the ring round your face. Fill it to transform.</p>
    <button class="b-gold" data-m="close">Got it</button></div>`;
}
export const seatTitle = (best?: number) => (best ? rank(best)[1] : '');

export const guide = `<div class="rules quick-rules"><h2>How to play</h2>
  <p class="lead">Beat Doom together before midnight.</p>
  <button data-p="practice" class="b-gold">${icon('play')} Learn in 5 taps</button>
  <ol class="g-steps"><li><b>Break any 2 engines</b> to bring down his shield.</li><li><b>Smash his armour,</b> then hit Doom.</li><li><b>Finish him together.</b> Everyone taps in, one after another.</li></ol>
  <h3>Your turn: 2 moves</h3>
  <p><b>Attack</b> rolls dice and gives you 1 energy. Each star is 1 hit.</p>
  <p><b>Your power</b> costs 2 energy and hits much harder.</p>
  <p><b>Combo</b> hits as hard as a power, but you and a friend pay 1 energy each. They have to agree.</p>
  <p><b>Block</b> stops whatever Doom is planning.</p>
  <h3>Everyone else’s turn</h3>
  <p><b>Jump in.</b> After any roll, spend 1 energy to change it. Every hero does it differently.</p>
  <p><b>Free a friend</b> who’s been trapped. That costs 1 energy too.</p>
  <h3>Power up</h3>
  <p>Everything you do fills the ring round your face, and helping fills it twice as fast. Fill it and you transform. Thor becomes Odinforce, then Rune King. Your second form unlocks your Ultimate.</p>
  <h3>The clock</h3>
  <p>Every turn costs 1 minute, plus Doom’s plan if you let it happen. If midnight strikes, you get one last stand together. Only one.</p>
  <h3>Surprises</h3>
  <p>The multiverse is falling apart. Vote on what to do, and remember what you chose. Some of it comes back at the end.</p></div>`;
export const eventCount = Object.keys(events).length;
