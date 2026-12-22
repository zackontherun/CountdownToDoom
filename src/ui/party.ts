// Runs Party on screen: plays each step back as a short scene, takes input, and keeps rooms moving.
import './battle.css';
import { HEROES, HERO_IDS } from '../core/data';
import { greetings } from '../core/doom';
import { events as EVENTS } from '../core/events';
import { focus, hint as hintFor, lessons, type Hint } from '../core/guidance';
import {
  allowed,
  canJump,
  createParty,
  current,
  eventOf,
  joining,
  minutesLeft,
  play,
  playerName,
  totalOf,
  xpGoal,
  type Beat,
  type Party,
  type Seat,
  type Setup,
  type Step,
} from '../core/party';
import { kits } from '../core/heroes';
import { pilot, skills } from '../core/pilot';
import { seedRng } from '../core/rng';
import { Follower, pack, type Played, type Table } from '../core/table';
import type { HeroId } from '../core/types';
import { engineKinds, levels, moods, plans, timelines, type Level, type TimelineId } from '../core/world';
import { Arena } from './arena';
import { aura } from './aura';
import { glowOf } from './glow';
import { me as myself, rename } from './me';
import { type Speed } from './fx';
import { invite, joinCode, newTicket, Phones, restoreTicket, validCode } from './phones';
import { FACES, hushMusic, PORTRAIT, safe } from './presentation';
import { finished, surprise, unlocked } from './record';
import { connectView, roomView } from './room-view';
import { sound } from './sound';
import { allStones, stone, stoneInk } from './stones';
import {
  asking,
  brag,
  credits,
  crew,
  face,
  form,
  glimpse,
  goal,
  guide,
  heroCard,
  hintButton,
  look,
  mine,
  moves,
  name,
  plan,
  results,
  rollControls,
  roster,
  rulesPicker,
  sheet,
  targets,
  together,
  topBar,
  tray,
  watching,
  whole,
  type View,
} from './views';

export { guide };
const KEY = 'ctd-party-v2';
const RULES = 'ctd-party-rules-v1';
type Rules = { level: Level; world: TimelineId | ''; festive: boolean; squad?: Seat[] };

const inkOf = (p: { id: HeroId; level: number }) => glowOf(p.id, p.level).ink;
export function savedParty(): Party | null {
  try {
    localStorage.removeItem('ctd-party-v1'); // the old rules can't be carried on with the new ones
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Party | null;
    return s?.version === 2 &&
      s.phase !== 'end' &&
      Array.isArray(s.players) &&
      s.players.length >= 2 &&
      s.players.every((p) => HERO_IDS.includes(p.id) && typeof p.name === 'string') &&
      s.setup.level in levels &&
      s.setup.timeline in timelines
      ? s
      : null;
  } catch {
    return null;
  }
}
const GRADE = ['Missed the ring', 'In time', 'Good timing', 'Perfect'];
const same = (a: number[], b: number[]) => a.map((d, i) => d === b[i]);

export function partyUI(
  root: HTMLElement,
  deps: {
    title: () => void;
    dialog: (html: string) => void;
    close: () => void;
    speed: () => Speed;
    reduce: () => boolean;
    say: (text: string) => void;
    enter: () => void; // bring this screen to the front
  },
) {
  const ui = document.createElement('div');
  let arena: Arena | null = null;
  let screen: '' | 'roster' | 'connect' | 'lobby' | 'battle' = '';

  let state: Party | null = null; // the real position
  let shown: Party | null = null; // what the screen has caught up to
  let target = 0;
  let open: View['open'] = '';
  let hint: Hint | null = null;
  let peek = false;
  let ready = false;
  let busy = false;
  let behind = false;
  let lesson = -1;
  let turnKey = '';
  let fresh: string[] = [];
  let counted = '';
  let run = 0; // goes up whenever the screen changes, so old scenes stop

  let squad: Seat[] = HERO_IDS.slice(0, 4).map((id) => ({ id, name: '' }));
  let rules: Rules = { level: 'casual', world: '', festive: new Date().getMonth() === 11 };
  try {
    const saved = JSON.parse(localStorage.getItem(RULES) || 'null') as Rules | null;
    if (saved && saved.level in levels) {
      rules = { ...rules, level: saved.level, world: saved.world in timelines ? saved.world : '', festive: !!saved.festive };
      if (saved.squad?.length && saved.squad.every((p) => HERO_IDS.includes(p.id))) squad = saved.squad;
    }
  } catch {
    /* defaults are fine */
  }
  const keepRules = () => {
    try {
      localStorage.setItem(RULES, JSON.stringify({ ...rules, squad }));
    } catch {
      /* optional */
    }
  };

  let room: Phones | undefined;
  let follower = new Follower();
  let code = '';
  let deadline = { key: '', at: 0 };
  let asked = -1; // whoever we're waiting on for a combo
  let timer = 0;

  // ---------------------------------------------------------------- the page
  const $ = <T extends HTMLElement>(q: string) => ui.querySelector<T>(q);
  const painted = new Map<string, string>();
  function put(q: string, html: string) {
    if (painted.get(q) === html) return;
    const el = $(q);
    if (!el) return;
    const tray = el.querySelector('.b-tray'); // already on the table, so it doesn't drop in again
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    painted.set(q, html);
    el.innerHTML = html;
    if (tray) el.querySelector('.b-tray')?.classList.add('kept');
    if (focused?.p) {
      const again = [...el.querySelectorAll<HTMLElement>(`[data-p="${focused.p}"]`)];
      (again.find((x) => x.dataset.id === focused.id && x.dataset.at === focused.at) ?? again[0])?.focus({ preventScroll: true });
    }
  }
  function mount(kind: typeof screen, again = false) {
    deps.enter();
    if (!arena) {
      arena = new Arena(deps.reduce());
      root.replaceChildren(arena.el, ui, arena.strike.canvas);
    }
    if (screen !== kind || again) {
      run++;
      busy = behind = false;
      screen = kind;
      painted.clear();
      ui.className = `party-ui ${kind}`;
      ui.innerHTML =
        kind === 'battle'
          ? `<header class="b-top"></header><div class="b-goal"></div>
             <div class="b-sky"><p class="b-line" aria-live="polite"></p><div class="b-corner"></div><div class="b-slot"></div></div>
             <div class="b-plan-row"></div><div class="b-targets"></div>
             <div class="b-deck"><div class="b-crew"></div><div class="b-coach"></div><div class="b-command"></div></div>
             <div class="b-over"></div><div class="b-cut" aria-live="polite"></div>
             <p class="b-link" role="status"></p>`
          : '<div class="p-body"></div>';
      window.scrollTo(0, 0);
      if (kind !== 'battle') arena.idle();
      wake(kind === 'battle');
    }
    if (kind !== 'battle') arena.watch(kind === 'roster' ? null : ui, []);
  }
  function unmount() {
    run++;
    window.clearTimeout(timer);
    window.clearTimeout(pulse);
    wake(false);
    arena?.stop();
    arena = null;
    screen = '';
    painted.clear();
    root.replaceChildren();
    state = shown = null;
    lesson = -1;
  }
  // Keep the screen on while a game is going.
  let lock: { release(): Promise<void> } | null = null;
  let awake = false;
  function wake(on: boolean) {
    awake = on;
    if (!on) {
      void lock?.release().catch(() => {});
      lock = null;
    } else if (!lock && !document.hidden)
      void (navigator as { wakeLock?: { request(kind: string): Promise<{ release(): Promise<void> }> } }).wakeLock
        ?.request('screen')
        .then((l) => {
          if (awake) lock = l;
          else void l.release();
        })
        .catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) lock = null;
    else if (awake) {
      wake(true);
      if (room) onRoom();
    }
  });
  addEventListener('resize', () => arena?.measure());

  const seat = () => (room ? room.me : -1);
  const view = (): View => ({
    s: shown!,
    table: room?.table,
    me: seat(),
    target,
    open,
    hint,
    peek,
    host: !!room?.host,
    ...(lesson >= 0 ? { lesson: { ...lessons[lesson], index: lesson } } : {}),
  });

  function paint() {
    if (!arena || screen !== 'battle' || !shown) return;
    const s = shown;
    const v = view();
    ui.dataset.stage = String(s.phase === 'final' ? s.stage : s.phase === 'end' ? 'end' : 0);
    ui.classList.toggle('busy', busy);
    ui.classList.toggle('lesson', lesson >= 0);
    ui.classList.toggle('mine', !busy && mine(v));
    // Around one screen, the helpers' buttons take the place of the line of faces.
    ui.classList.toggle('helping', !busy && lesson < 0 && ((!!s.roll && v.me < 0) || (open === 'combo' && !s.roll)));
    ui.style.setProperty('--others', String(s.players.length - 1));
    ui.style.setProperty('--wait', `${levels[s.setup.level].wait}s`);
    put('.b-top', topBar(v));
    put('.b-goal', goal(v));
    put('.b-plan-row', plan(v));
    put('.b-targets', targets(v));
    put('.b-crew', crew(v));
    put('.b-corner', busy ? '' : hintButton(v));
    put('.b-coach', lesson >= 0 ? `<b>${lessons[lesson].title}</b><p>${lessons[lesson].text}</p>` : '');
    if (!busy) {
      put('.b-slot', s.roll ? tray(s, s.roll) : '');
      put(
        '.b-command',
        s.event || s.together || s.phase === 'end'
          ? ''
          : s.roll
            ? rollControls(v)
            : v.table?.ask && v.me === current(s)
              ? asking(v)
              : mine(v)
                ? moves(v)
                : watching(v),
      );
      put(
        '.b-over',
        s.phase === 'end' ? results(v, fresh, true) : s.event ? sheet(v) : s.together ? together(v, ready || (seat() >= 0 && joining(s) === seat())) : '',
      );
    }
    arena.scene(s);
    const lit = (q: string, seatOf: (el: HTMLElement) => string | undefined, r?: number) =>
      [...ui.querySelectorAll<HTMLElement>(q)].flatMap((el) => {
        const p = s.players[Number(seatOf(el))];
        return p?.level > 1 ? [{ el: el.querySelector('.face') ?? el, hero: p.id, level: p.level, r }] : [];
      });
    arena.auras = s.together
      ? [...lit('.g-line span', (el) => el.dataset.join), ...lit('.g-heart', () => String(joining(s)), innerWidth * 0.3)]
      : s.phase === 'end'
        ? []
        : lit('.b-mate', (el) => el.dataset.seat);
    const stones = [...ui.querySelectorAll<HTMLElement>('.b-engine')].map((el, i) => ({
      el,
      ink: el.style.getPropertyValue('--ink') || '#8fa6b2',
      full: s.phase === 'engines' ? s.engines[i].hp / s.engines[i].max : 0,
    }));
    ui.classList.toggle('gathering', !!s.together);
    arena.watch($('.g-dial') ?? $('.b-sky'), stones);
  }
  /** Nothing is moving: hand over to whoever's next. */
  function settle() {
    if (!shown || !arena) return;
    paint();
    if (shown.phase === 'end') {
      const key = `${shown.seed}:${shown.turn}`;
      if (counted !== key && lesson < 0) {
        counted = key;
        fresh = finished(shown);
        painted.delete('.b-over');
        paint();
      }
    }
    announceTurn();
    ringUp();
    schedule();
    heartbeat();
  }
  function announceTurn() {
    const s = shown!;
    const key = `${s.seed}:${s.turn}`;
    if (key === turnKey) return;
    turnKey = key;
    if (seat() >= 0 && current(s) === seat() && s.phase !== 'end') navigator.vibrate?.([30, 60, 30]);
  }

  // You can hear it once the shield is down, or when midnight's close. It quickens as time runs out.
  let pulse = 0;
  function heartbeat() {
    window.clearTimeout(pulse);
    const s = shown;
    // One phone in a room is enough.
    if (!s || !arena || screen !== 'battle' || s.phase === 'end' || lesson >= 0 || (room && !room.host)) return;
    const left = minutesLeft(s);
    const heat = Math.max(s.phase === 'final' ? 0.2 + 0.2 * (s.stage - 1) : 0, left <= 4 ? 1 - left * 0.18 : 0);
    if (!heat) return;
    pulse = window.setTimeout(
      () => {
        if (!document.hidden && !s.together) {
          sound.heart(0.3 + heat * 0.45);
          arena?.wave(arena.centre(null), 0.1 + heat * 0.16, '#ff5a3c');
        }
        heartbeat();
      },
      1900 - heat * 1050,
    );
  }

  // ---------------------------------------------------------------- pacing
  let skip: (() => void) | null = null;
  const pace = () => (deps.speed() === 'instant' ? 0 : deps.speed() === 'fast' ? 0.55 : 1);
  /** Wait for a scene. A tap moves on. False means the screen has changed. */
  function hold(ms: number): Promise<boolean> {
    const mineRun = run;
    const wait = ms * pace() * (behind ? 0.6 : 1);
    if (wait <= 0) return Promise.resolve(mineRun === run);
    return new Promise((done) => {
      const end = () => {
        window.clearTimeout(t);
        if (skip === end) skip = null;
        done(mineRun === run);
      };
      const t = window.setTimeout(end, wait);
      skip = end;
    });
  }
  const buzz = (p: number | number[]) => !deps.reduce() && navigator.vibrate?.(p);
  const mate = (i: number) => $(`[data-seat="${i}"] .face`);
  const zone = (at: number) => $(`[data-zone="${at}"]`);
  const spot = (at: number) =>
    at < 0 && shown?.phase === 'final' ? arena!.centre(null) : arena!.centre(zone(at), shown?.phase === 'engines' ? 0.3 : 0.5);

  let hush = 0;
  function doomSays(text: string) {
    const line = $('.b-line');
    if (!line || !arena) return;
    line.innerHTML = text
      .split(' ')
      .map((w, i) => `<span style="--i:${i}">${safe(w)}</span>`)
      .join(' ');
    line.classList.remove('on');
    void line.offsetWidth;
    line.classList.add('on');
    arena.stare();
    const words = text.split(' ').length;
    for (let i = 0; i < Math.min(6, words); i++) window.setTimeout(() => sound.word(), i * 95);
    window.clearTimeout(hush);
    hush = window.setTimeout(() => line.classList.remove('on'), 1700 + words * 260);
  }
  /** A title across the screen. */
  async function cut(html: string, ms: number, cls = '') {
    const el = $('.b-cut');
    if (!el || !pace()) return hold(0);
    el.className = `b-cut on ${cls}`;
    el.innerHTML = html;
    const ok = await hold(ms);
    if (ok) {
      el.className = 'b-cut';
      el.innerHTML = '';
    }
    return ok;
  }
  /** Something to read, in the space where the moves are about to appear. */
  async function aside(html: string, ms: number) {
    const el = $('.b-command');
    if (!el || !pace()) return hold(0);
    painted.delete('.b-command');
    el.innerHTML = html;
    ui.classList.add('telling');
    const ok = await hold(ms);
    ui.classList.remove('telling');
    if (ok) el.innerHTML = '';
    return ok;
  }
  const bigCut = (tag: string, title: string, sub: string, who: number[] = [], extra = '') =>
    `<div class="cut-big ${extra}">${who.length ? `<div class="cut-line" style="--n:${who.length}">${who.map((i, k) => `<i style="${look(shown!.players[i])};--i:${k}"></i>`).join('')}</div>` : ''}
      <small>${tag}</small><b>${safe(title)}</b><p>${safe(sub)}</p></div>`;

  // ---------------------------------------------------------------- one beat at a time
  async function show(b: Beat, d: Party, after: Party): Promise<boolean> {
    const a = arena!;
    switch (b.kind) {
      case 'say':
        doomSays(b.text);
        return true;

      case 'roll': {
        d.roll = b.roll;
        d.ap = Math.max(0, d.ap - 1);
        paint();
        put('.b-slot', tray(d, b.roll));
        const el = $('.b-tray');
        el?.classList.add('tumble');
        sound.rattle(b.roll.dice.length);
        a.look(spot(b.roll.at), 1600);
        if (!(await hold(b.roll.kind === 'attack' ? 620 : 820))) return false;
        el?.classList.remove('tumble');
        el?.classList.add('landed');
        sound.clack(b.total);
        return hold(b.total ? 300 : 520);
      }
      case 'jump': {
        const before = d.roll!;
        const p = d.players[b.by];
        d.roll = b.roll;
        put('.b-slot', tray(d, b.roll));
        const kept = same(b.roll.dice, before.dice);
        [...ui.querySelectorAll('.b-tray .t-dice .d')].forEach((x, i) => {
          if (i < b.roll.dice.length && !kept[i]) x.classList.add('new');
        });
        $('.b-tray')?.classList.add('landed', 'lifted');
        $('.b-tray')?.style.setProperty('--who', inkOf(p));
        fill(d, after, [b.by]);
        p.energy = Math.max(0, p.energy - 1);
        sound.hit(p.id, 0.35, 2 + b.roll.jumps.length * 2);
        a.strike.ring(a.centre($('.t-total')), inkOf(p), 10, 90);
        buzz(14);
        const gain = b.total - b.before;
        return cut(
          `<div class="cut-help" style="${look(p)}"><i></i><span><small>${name(p)} jumps in</small><b>${b.name}</b></span><em>${gain > 0 ? `+${gain}` : after.blocked === 'blocked' && p.id === 'cap' && gain === 0 ? 'Blocked' : '+0'}</em></div>`,
          950,
          'side',
        );
      }
      case 'hit':
        fill(d, after, [b.roll.by, b.roll.with].filter((i) => i >= 0));
        return strike(b, d);

      case 'spread': {
        const at = spot(b.at);
        lower(d, b.at, b.amount);
        a.strike.burst(at, b.why === 'event' ? '#c59bff' : '#ffd47c', 18, 260);
        a.strike.ring(at, b.why === 'event' ? '#c59bff' : '#ffd47c', 8, 70);
        a.strike.pop(`−${b.amount}`, at, '#ffe9bd', 28);
        sound.boom(0.4);
        paint();
        return hold(420);
      }
      case 'engine': {
        const at = spot(b.at);
        const el = zone(b.at);
        const kind = d.phase === 'engines' ? d.engines[b.at].kind : null;
        const ink = kind ? stoneInk[kind] : '#ffb45c';
        if (kind) d.engines[b.at].hp = 0;
        else d.rifts[b.at].hp = 0;
        el?.classList.add('boom');
        a.strike.rocks(at, '#4d6a72', 16, 620);
        a.strike.burst(at, ink, 60, 560);
        a.strike.ring(at, ink, 10, 190, 620, 8);
        a.wave(at, 1.1);
        a.strike.jolt(17);
        a.blink();
        sound.boom(1.2);
        buzz([20, 40, 80]);
        paint();
        return cut(
          kind
            ? `<div class="cut-note got" style="--ink:${ink}">${stone(kind)}<small>${b.by >= 0 ? `${safe(playerName(d.players[b.by]))} got the` : 'You got the'}</small><b>${engineKinds[kind].name}</b><p>${b.text}</p></div>`
            : `<div class="cut-note"><b>Rift closed</b><p>${b.text}</p></div>`,
          kind ? 1700 : 1250,
        );
      }
      case 'scene':
        return scene(b, d, after);

      case 'doom': {
        const row = $('.b-plan');
        a.look(a.centre(row), 1500);
        row?.classList.add(b.result === 'won' ? 'fires' : 'fails');
        if (b.result === 'won') sound.doom();
        else sound.shield();
        if (b.who >= 0) {
          d.players[b.who].trapped = true;
          const m = a.centre(mate(b.who));
          a.strike.ring(m, '#c59bff', 60, 14, 520, 5);
        }
        const from = d.clock;
        const loud =
          b.result === 'won' && b.plan !== 'rush'
            ? cut(`<div class="cut-note doom"><small>Doom’s plan</small><b>${plans[b.plan].name}</b><p>${b.text}</p></div>`, 1050)
            : null;
        for (let i = 1; i <= b.minutes; i++) {
          d.clock = Math.min(d.limit, from + i);
          sound.tick(d.limit - d.clock <= 4);
          paint();
          $('.b-clock')?.classList.add('jump');
          if (!(await hold(b.minutes > 3 ? 120 : 190))) return false;
        }
        if (loud) return loud;
        return hold(b.result === 'won' ? 260 : 420);
      }
      case 'turn': {
        d.turn++;
        d.roll = null;
        for (const k of ['ap', 'plan', 'blocked', 'victim', 'dealt', 'armor'] as const) (d[k] as unknown) = after[k];
        d.players = structuredClone(after.players);
        open = '';
        hint = null;
        target = focus(d, target);
        const p = d.players[b.by];
        paint();
        const you = seat() === b.by;
        if (seat() >= 0 && !you) return hold(180);
        sound.turn();
        return cut(
          `<div class="cut-turn" style="${look(p)}"><i></i><b>${you ? 'Your turn' : name(p)}</b></div>`,
          seat() < 0 ? 780 : 700,
          'side',
        );
      }
      case 'block':
        fill(d, after, [b.by]);
        d.blocked = 'blocked';
        d.ap = Math.max(0, d.ap - 1);
        sound.shield();
        a.strike.ring(a.centre($('.b-plan')), '#83ffda', 12, 160, 520, 6);
        a.blink();
        paint();
        return hold(520);
      case 'free':
        fill(d, after, [b.by]);
        d.players[b.who].trapped = false;
        if (b.who === current(d)) d.ap = after.ap;
        a.strike.ring(a.centre(mate(b.who)), '#ffd47c', 10, 90);
        sound.up(2);
        paint();
        return hold(420);

      case 'event': {
        const e = b.result ? b.result.split('\n') : null;
        sound.portal();
        a.wave(a.centre(null), 0.9);
        d.seen = after.seen;
        paint();
        if (!e) return hold(420);
        const title = b.id in EVENTS ? EVENTS[b.id].title : '';
        d.players = structuredClone(after.players);
        const ok = await cut(
          `<div class="cut-card ${EVENTS[b.id]?.tone ?? ''}">${glimpse(b.id)}<small>Multiverse event</small><b>${title}</b><p>${safe(e[0])}</p><strong>${safe(e[1])}</strong><span>Tap to carry on</span></div>`,
          4600,
          'dim',
        );
        d.clock = after.clock;
        paint();
        return ok;
      }
      case 'chosen': {
        put('.b-over', '');
        const e = d.event ? eventOf(d) : null;
        d.event = null;
        const who = b.who >= 0 ? d.players[b.who] : null;
        sound.portal();
        if (b.votes?.some((v) => v >= 0) && e) {
          // Everyone's vote lands at once.
          const sides = e.kind === 'hero' ? [...new Set(b.votes.filter((v) => v >= 0))] : [0, 1];
          const label = (v: number) => (e.kind === 'hero' ? name(d.players[v]) : e.options![v].title);
          sound.boom(0.5);
          if (
            !(await cut(
              `<div class="cut-votes">${sides
                .map(
                  (v) =>
                    `<div class="${label(v) === (who ? name(who) : b.title) ? 'won' : ''}"><b>${label(v)}</b><p>${b.votes!.map((x, i) => (x === v ? face(d.players[i]) : '')).join('')}</p><em>${b.votes!.filter((x) => x === v).length}</em></div>`,
                )
                .join('')}</div>`,
              1900,
              'dim',
            ))
          )
            return false;
        }
        d.players = structuredClone(after.players);
        d.plates = Math.min(d.plates, Math.max(after.plates, 0)) || d.plates;
        const picked = e?.options?.find((o) => o.title === b.title) ?? (e?.nobody?.title === b.title ? e.nobody : null);
        const what = picked ? [`<b class="gain">${picked.gain}</b>`, picked.cost ? `<b class="price">${picked.cost}</b>` : ''].join('') : '';
        const ok = await cut(
          `<div class="cut-card done ${e?.tone ?? ''}"><small>${who ? name(who) : safe(b.title)}</small>${who ? `<i class="hero-strip" style="${look(who)}"></i>` : ''}<strong>${safe(b.text)}</strong><p class="cut-what">${what}</p></div>`,
          2900,
          'dim',
        );
        d.clock = after.clock;
        d.blocked = after.blocked;
        paint();
        return ok;
      }
      case 'join': {
        const t = d.together!;
        const p = d.players[b.by];
        a.closeRing(b.grade);
        const from = a.centre($('.g-heart'));
        const to = a.centre(null);
        const power = Math.min(1, 0.35 + b.sum / 14);
        a.strike.pop(GRADE[b.grade], { x: to.x, y: to.y - a.dial.r * 0.9 }, b.grade === 3 ? '#fff3c4' : '#ffffff', b.grade === 3 ? 34 : 25, 900);
        for (let i = 0; i < 1 + Math.min(4, Math.floor(b.sum / 3)); i++)
          a.strike.hit(p.id, from, { x: to.x + (Math.random() - 0.5) * a.dial.r, y: to.y + (Math.random() - 0.5) * a.dial.r }, power, i * 85, p.level);
        a.wave(to, power, inkOf(p));
        sound.hit(p.id, power, 3 + t.rolls.length * 2);
        buzz(b.by === seat() ? [30, 30, 60] : 20);
        if (!(await hold(320))) return false;
        t.total = b.total;
        t.rolls.push({ by: b.by, dice: b.dice, sum: b.sum, grade: b.grade });
        a.strike.pop(`+${b.sum}`, to, inkOf(p), 62, 1000);
        const now = joining(d);
        put('.b-over', together({ ...view(), s: d }, false));
        if (now < 0) $('.b-together')?.classList.add('all');
        a.blink(0.15);
        const over = t.total >= t.need && t.total - b.sum < t.need;
        if (over) sound.up(4);
        ready = false;
        return hold(over ? 1150 : 850);
      }
    }
  }

  /** Fill the ring for something just done. The transformation itself has its own scene. */
  function fill(d: Party, after: Party, who: number[]) {
    for (const i of who) {
      const p = d.players[i];
      const q = after.players[i];
      if (!p || p.level === 3) continue;
      p.xp = q.level > p.level ? xpGoal(d, p) : q.xp;
    }
  }
  function lower(d: Party, at: number, amount: number) {
    if (d.phase === 'engines') d.engines[at].hp = Math.max(0, d.engines[at].hp - amount);
    else if (at < 0) {
      if (d.stage === 1) d.plates = Math.max(1, d.plates - 1);
      else d.boss = Math.max(0, d.boss - amount);
    } else d.rifts[at].hp = Math.max(0, d.rifts[at].hp - amount);
  }
  async function strike(b: Extract<Beat, { kind: 'hit' }>, d: Party): Promise<boolean> {
    const a = arena!;
    const r = b.roll;
    const to = spot(b.at);
    const team = [r.by, r.with, ...r.jumps].filter((i) => i >= 0);
    const power = Math.min(1, 0.2 + b.total / 15);
    const wide = d.phase === 'final' ? a.dial.r * 0.8 : 44;
    const near = () => ({ x: to.x + (Math.random() - 0.5) * wide, y: to.y + (Math.random() - 0.5) * wide * 0.7 });
    const el = $('.b-tray');
    el?.classList.add('fly');
    if (!(await hold(150))) return false;
    d.roll = null;
    put('.b-slot', '');
    put('.b-command', '');
    if (!b.total) {
      a.strike.hit(d.players[r.by].id, a.centre(mate(r.by)), { x: to.x + 70, y: to.y - 60 }, 0.1, 0, d.players[r.by].level);
      a.strike.pop('Miss', to, '#ffab98', 34);
      sound.miss();
      return hold(620);
    }
    team.forEach((i, k) => {
      const id = d.players[i].id;
      a.strike.hit(id, a.centre(mate(i)), near(), k ? power * 0.7 : power, k * 110, d.players[i].level);
      if (pace()) window.setTimeout(() => sound.hit(id, power), k * 110 * pace());
    });
    if (r.kind !== 'attack')
      for (let i = 0; i < (r.kind === 'ultimate' ? 6 : 3); i++)
        a.strike.hit(d.players[team[i % team.length]].id, a.centre(mate(team[i % team.length])), near(), power, 120 + i * 90, d.players[team[i % team.length]].level);
    const stopped = d.phase === 'final' && d.stage === 1 && b.at < 0 && !b.plates;
    if (!(await hold(130 + team.length * 60))) return false;
    a.wave(to, 0.45 + power * 0.8, inkOf(d.players[r.by]));
    a.strike.jolt(4 + power * 14);
    a.blink(0.08);
    zone(b.at)?.classList.add('impact');
    if (b.plates) {
      d.plates -= b.plates;
      a.strike.rocks(to, '#7b8f9b', 7 * b.plates, 560);
      a.strike.pop(b.plates > 1 ? `${b.plates} plates!` : 'Plate broken', to, '#fff3c4', 34, 950);
      sound.boom(0.9);
      buzz([15, 30, 40]);
    } else if (stopped || !b.amount) {
      a.strike.pop(stopped ? 'Bounced off' : b.stopped ? 'Blocked' : 'No damage', to, '#c9d8de', 28, 850);
      sound.shield();
    } else {
      lower(d, b.at, b.amount);
      a.strike.pop(`−${b.amount}`, to, '#ffffff', 34 + Math.min(34, b.amount * 1.6), 900);
      buzz(12 + b.amount);
    }
    paint();
    return hold(b.amount > 8 ? 720 : 560);
  }

  async function scene(b: Extract<Beat, { kind: 'scene' }>, d: Party, after: Party): Promise<boolean> {
    const a = arena!;
    const who = b.who[0] ?? -1;
    const p = who >= 0 ? d.players[who] : null;
    switch (b.theme) {
      case 'power':
        d.players[who].energy = Math.max(0, d.players[who].energy - 2);
        sound.rise(0.35);
        return cut(`<div class="cut-band" style="${look(p!)}"><i></i><b>${safe(b.title)}</b></div>`, 780);
      case 'combo': {
        const q = d.players[b.who[1]];
        sound.rise(0.6);
        const ok = await cut(
          `<div class="cut-pair"><i style="${look(p!)}"></i><i style="${look(q)}"></i><p><small>${name(p!)} + ${name(q)}</small><b>${safe(b.title)}</b></p></div>`,
          1350,
        );
        sound.hit(p!.id, 0.8);
        sound.hit(q.id, 0.8);
        return ok;
      }
      case 'ultimate': {
        sound.rise(0.8);
        d.players[who].ult = false;
        const ok = await cut(
          `<div class="cut-poster" style="${look(p!)}"><i></i><p><small>${name(p!)}</small><b>${safe(b.title)}</b></p></div>`,
          1700,
        );
        sound.slam();
        return ok;
      }
      case 'level':
        return b.who.length === 1 ? transform(b, d, after) : transformAll(b, d, after);
      case 'quest':
        sound.win();
        d.quest = after.quest;
        d.clock = Math.min(d.clock, after.clock);
        paint();
        return cut(`<div class="cut-note good"><small>Side mission</small><b>Done</b><p>${safe(b.sub)}</p></div>`, 1400);
      case 'break': {
        a.shatter();
        sound.shatter();
        sound.doom();
        buzz([40, 60, 120]);
        d.phase = 'final';
        d.stage = 1;
        d.plates = d.maxPlates = after.maxPlates;
        d.players = structuredClone(after.players);
        target = -1;
        ui.classList.add('shift');
        if (!(await hold(700))) return false;
        paint();
        const ok = await cut(bigCut('You have two stones', 'Shield down', b.sub, [], 'break'), 2500);
        ui.classList.remove('shift');
        return ok;
      }
      case 'stage': {
        const stage = b.title === 'His armour is gone' ? 2 : b.title === 'The last stage' ? 3 : d.stage;
        const changed = stage !== d.stage;
        d.stage = stage as Party['stage'];
        d.together = null;
        if (stage === 2) d.rifts = structuredClone(after.rifts).map((r) => ({ hp: r.max, max: r.max }));
        d.boss = Math.min(d.boss, stage === 2 ? d.boss : after.boss);
        if (!changed) d.boss = after.boss;
        put('.b-over', '');
        if (changed) {
          a.wave(a.centre(null), 1.4);
          a.strike.jolt(20);
          sound.doom();
          sound.boom(1.3);
          buzz([60, 40, 100]);
        } else sound.miss();
        paint();
        return cut(bigCut(stage === 3 && changed ? 'Doom has had enough' : changed ? 'He isn’t finished' : 'So close', b.title, b.sub, [], `stage s${stage}`), 2500);
      }
      case 'return':
        sound.portal();
        a.wave(a.centre(null), 1);
        d.clock = after.clock;
        paint();
        return cut(bigCut('You decided this earlier', b.title, b.sub, [], 'return'), 2700);
      case 'stand': {
        const midnight = b.title === 'Midnight';
        put('.b-command', '');
        d.together = structuredClone(after.together ?? d.together);
        if (midnight) {
          d.clock = d.limit;
          paint();
          sound.toll();
          buzz([200, 200, 200]);
        } else sound.rise(1);
        ready = false;
        return cut(bigCut(midnight ? 'The clock strikes' : 'Everyone at once', b.title, b.sub, d.players.map((_, i) => i), midnight ? 'midnight' : 'assemble'), midnight ? 2700 : 2100);
      }
      case 'saved':
        d.together = null;
        d.stood = true;
        put('.b-over', '');
        d.clock = after.clock;
        sound.win();
        a.wave(a.centre(null), 1.5);
        a.strike.jolt(12);
        paint();
        return cut(bigCut('Impossible', b.title, b.sub, d.players.map((_, i) => i), 'level'), 2500);
      case 'win': {
        d.together = null;
        d.boss = 0;
        put('.b-over', '');
        d.players.forEach((q, i) =>
          a.strike.hit(q.id, { x: a.dial.x + Math.cos(i * 1.7) * 500, y: a.dial.y + Math.sin(i * 1.7) * 700 }, a.centre(null), 1, i * 70, q.level),
        );
        sound.slam();
        if (!(await hold(560))) return false;
        a.shatter();
        sound.shatter();
        buzz([40, 40, 200]);
        a.wave(a.centre(null), 1.6);
        d.phase = 'end';
        d.winner = 'heroes';
        paint();
        if (!(await hold(650))) return false;
        sound.win();
        return cut(bigCut('Avengers win', b.title, b.sub, b.who, 'victory'), 2700);
      }
      case 'loss':
        d.together = null;
        put('.b-over', '');
        d.phase = 'end';
        d.winner = 'doom';
        paint();
        sound.toll();
        buzz(400);
        return cut(bigCut('The clock strikes twelve', b.title, b.sub, [], 'midnight'), 2700);
    }
  }

  /** Where a hero's eyes are when their portrait fills the screen. */
  function eyes(id: HeroId, w: number, h: number) {
    const f = FACES[id];
    const wide = Math.max(w, h / PORTRAIT);
    const tall = wide * PORTRAIT;
    const x = Math.min(0, Math.max(w - wide, w / 2 - f.across * wide));
    const y = Math.min(0, Math.max(h - tall, h * 0.3 - f.down * tall));
    return { x: x + f.across * wide, y: y + f.down * tall, r: Math.min(h * 0.36, (wide * 0.6) / f.zoom) };
  }
  type Scene = Extract<Beat, { kind: 'scene' }>;
  function become(d: Party, after: Party, i: number) {
    d.players[i].level = after.players[i].level;
    d.players[i].xp = after.players[i].xp;
  }
  /** One hero becomes something bigger. The screen is theirs for a moment. */
  async function transform(b: Scene, d: Party, after: Party): Promise<boolean> {
    const a = arena!;
    const i = b.who[0];
    const p = d.players[i];
    const level = after.players[i].level;
    const ink = inkOf(after.players[i]);
    const el = $('.b-cut');
    if (!el || !pace()) {
      become(d, after, i);
      return hold(0);
    }
    const top = level === 3;
    const w = innerWidth;
    const h = innerHeight;
    const at = eyes(p.id, w, h);
    const box = ui.getBoundingClientRect();
    el.className = 'b-cut on';
    el.innerHTML = `<div class="cut-form ${top ? 'top' : ''}" style="${look(p)}"><i></i><u></u>
      <p class="f-one"><small>${name(p)}</small><em>${kits[p.id].forms[level - 2]}</em></p>
      <p class="f-two"><small>${name(p)} is now</small><b>${safe(b.title)}</b><span>${whole(b.sub)}</span></p></div>`;
    const poster = el.firstElementChild as HTMLElement;
    // Everything in reach comes to them.
    const charge = top ? 1150 : 950;
    sound.rise((charge / 1000) * pace());
    a.strike.gather(at, ink, top ? 130 : 90, charge * pace(), Math.hypot(w, h) * 0.6);
    if (!(await hold(charge))) return false;
    // The light that arrives is the new form's, and it changes everything it touches.
    poster.setAttribute('style', look(after.players[i]));
    poster.classList.add('lit');
    a.strike.streak(at, ink, 900);
    a.strike.ring(at, ink, at.r * 0.5, Math.max(w, h) * 0.75, 720, 13);
    a.strike.burst(at, ink, 90, 900, 260, 3);
    a.strike.jolt(top ? 22 : 15);
    for (let k = 0; k < (top ? 4 : 2); k++)
      a.strike.hit(p.id, { x: k % 2 ? w + 30 : -30, y: h * (0.2 + k * 0.17) }, { x: at.x, y: at.y }, 1, k * 95, level);
    const stay = top ? 2100 : 1650;
    a.strike.hold(stay * pace(), (g, t) =>
      aura(g, p.id, at.x, at.y, at.r, level, performance.now(), t < 0.12 ? 2.2 - t * 9 : Math.min(1, (1 - t) * 6) * 1.1),
    );
    sound.slam();
    sound.hit(p.id, 1);
    if (top) sound.hit(p.id, 1, 7);
    buzz(i === seat() ? [40, 40, 180] : 40);
    become(d, after, i);
    if (top) p.ult = after.players[i].ult;
    paint();
    if (!(await hold(stay))) return false;
    // and it closes down to the face in the team row, where the light stays on
    const home = a.centre(mate(i));
    poster.style.setProperty('--cx', `${home.x - box.left}px`);
    poster.style.setProperty('--cy', `${home.y - box.top}px`);
    poster.classList.add('close');
    if (!(await hold(330))) return false;
    el.className = 'b-cut';
    el.innerHTML = '';
    a.strike.ring(home, ink, 14, 90, 420, 5);
    a.strike.burst(home, ink, 26, 300);
    sound.up(level);
    return hold(180);
  }
  /** Taking a stone or breaking the shield lifts everyone who was behind. */
  async function transformAll(b: Scene, d: Party, after: Party): Promise<boolean> {
    const a = arena!;
    const el = $('.b-cut');
    for (const i of b.who) become(d, after, i);
    if (!el || !pace()) return hold(0);
    el.className = 'b-cut on';
    el.innerHTML = `<div class="cut-all" style="--n:${b.who.length}">
      <p><b>${safe(b.title)}</b><span>${safe(b.sub)}</span></p>
      <div>${b.who.map((i, k) => `<i style="${look(d.players[i])};--i:${k}"><b>${safe(form(d.players[i]))}</b></i>`).join('')}</div></div>`;
    sound.rise(0.35 * pace());
    if (!(await hold(420))) return false;
    [...el.querySelectorAll('i')].forEach((x, k) => {
      const p = d.players[b.who[k]];
      const c = a.centre(x, 0.4);
      a.strike.hit(p.id, { x: c.x, y: innerHeight + 40 }, c, 0.8, k * 110, p.level);
      if (pace()) window.setTimeout(() => sound.hit(p.id, 0.7, 2 + k), k * 110 * pace());
    });
    a.strike.jolt(12);
    buzz([30, 30, 30, 30, 120]);
    paint();
    if (!(await hold(1750 + b.who.length * 130))) return false;
    el.className = 'b-cut';
    el.innerHTML = '';
    return true;
  }

  /** Play back what happened, then land on the real position whatever the scenes did. */
  async function perform(before: Party, played: Played[], now: Party) {
    const mineRun = run;
    busy = true;
    let from = before;
    for (const { after, beats } of played) {
      const d = (shown = structuredClone(from));
      paint();
      try {
        for (const b of beats) if (!(await show(b, d, after))) break;
      } catch (error) {
        console.warn('A scene was cut short', error);
      }
      if (mineRun !== run) return;
      from = after;
    }
    busy = false;
    shown = now;
    target = focus(now, room?.table.aim ?? target);
    const el = $('.b-cut');
    if (el) {
      el.className = 'b-cut';
      el.innerHTML = '';
    }
    painted.delete('.b-over');
    painted.delete('.b-slot');
    settle();
  }

  // ---------------------------------------------------------------- the closing ring
  let ringFor = '';
  function ringUp() {
    if (!shown?.together || busy || !arena || arena.ringing) return;
    const s = shown;
    const by = joining(s);
    const key = `${s.seed}:${s.turn}:${s.together!.why}:${s.together!.rolls.length}`;
    if (ringFor === key) return;
    const my = seat() < 0 ? ready : by === seat();
    if (seat() < 0 && !ready) return;
    ringFor = key;
    const mineRun = run;
    window.setTimeout(
      () => {
        if (mineRun !== run || busy || !arena || shown !== s) return;
        sound.rise(1.5);
        void arena.ring(inkOf(s.players[by])).then((grade) => {
          if (mineRun !== run || !my || shown !== s) return;
          act({ do: 'join', by, grade });
        });
      },
      pace() ? (seat() < 0 ? 250 : 900) : 0,
    );
  }

  // ---------------------------------------------------------------- doing things
  function save() {
    if (room || lesson >= 0) return;
    try {
      if (!state || state.phase === 'end') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* private browsing */
    }
  }
  function act(step: Step) {
    if (busy || !shown) return;
    if (room) return room.dispatch({ kind: 'step', step: pack(step) });
    if (!state || !allowed(state, step)) return;
    const before = structuredClone(state);
    const beats = play(state, step);
    open = '';
    hint = null;
    peek = false;
    save();
    const at = lesson;
    void perform(before, [{ after: state, beats }], state).then(async () => {
      if (at < 0 || lesson !== at) return;
      if (!(await hold(500))) return;
      practise(at + 1);
    });
  }
  function begin(s: Party, saved = false) {
    lesson = -1;
    state = shown = s;
    target = focus(s);
    ready = false;
    ringFor = turnKey = '';
    fresh = [];
    mount('battle', true);
    arena!.strike.clear();
    save();
    if (saved) return settle();
    void intro(s);
  }
  /** What Doom's done and how to stop him, where you are, and what he's like tonight. */
  async function intro(s: Party) {
    busy = true;
    paint();
    const world = timelines[s.setup.timeline];
    const [one, two] = greetings[s.mood];
    sound.slam();
    const story = `<div class="cut-big story">${allStones()}<small>${levels[s.setup.level].name} · ${s.players.length} heroes</small>
      <b>Doom stole three Infinity Stones</b><p>At midnight he’ll use them, and nobody gets a tomorrow. Take any two and his shield falls.</p></div>`;
    const ok =
      (await cut(story, 4200)) &&
      (s.setup.timeline === 'home' || (await cut(bigCut('Tonight you’re in', world.name, world.text, s.players.map((_, i) => i), 'open'), 3000))) &&
      (doomSays(one), await aside(`<div class="cut-doom"><small>Doom tonight</small><b>${moods[s.mood].title}</b><p>${moods[s.mood].text}</p></div>`, 2300));
    if (!ok) return;
    busy = false;
    doomSays(two);
    settle();
    if (room) onRoom();
  }

  // ---------------------------------------------------------------- practice
  function practise(index: number) {
    if (index >= lessons.length) {
      lesson = -1;
      unmount();
      deps.title();
      deps.dialog(`<div class="post-scene"><small class="b-tag">Practice done</small><h2>You’re ready</h2>
        <p>Take two stones, smash his armour, then finish him together. Help each other’s rolls. That’s how you win.</p>
        <button class="b-gold" data-p="phones">Play on your phones</button><button class="b-text" data-p="shared">Share one screen</button><button class="b-text" data-m="close">Later</button></div>`);
      return;
    }
    lesson = index;
    room = undefined;
    state = shown = lessons[index].make();
    target = focus(state);
    ready = index === 4;
    ringFor = '';
    mount('battle', !index);
    painted.clear();
    settle();
  }

  // ---------------------------------------------------------------- rooms
  function leaveRoom() {
    room?.leave();
    room = undefined;
    follower = new Follower();
    window.clearTimeout(timer);
    hushMusic(false);
    if (joinCode()) history.replaceState(null, '', location.pathname + location.search);
  }
  function phones(requested = '') {
    leaveRoom();
    state = shown = null;
    code = requested;
    mount('connect');
    painted.clear();
    put('.p-body', connectView(code, myself().name));
  }
  function connect(ticket: ReturnType<typeof newTicket>) {
    const next = new Phones(ticket, () => room === next && onRoom());
    room = next;
    follower = new Follower();
    state = shown = null;
    if (!next.host) hushMusic(true);
    next.connect();
  }
  const link = (text: string) => {
    const el = $('.b-link');
    if (el) el.textContent = text;
  };
  function onRoom() {
    if (!room) return;
    const t = room.table;
    if (room.status !== 'live') {
      if (screen === 'battle' && room.status === 'connecting') return link(room.notice || 'Reconnecting…');
      mount('lobby');
      return put('.p-body', roomView(room, ''));
    }
    link('');
    if (t.seed === null) {
      follower.sync(t);
      state = shown = null;
      mount('lobby');
      const more = $<HTMLDetailsElement>('.r-more')?.open;
      const pick = $<HTMLDetailsElement>('.room-pick')?.open;
      put('.p-body', roomView(room, rulesPicker({ ...t.setup, level: rules.level, festive: rules.festive }, !rules.world, unlocked)));
      if (more) $<HTMLDetailsElement>('.r-more')!.open = true;
      if (pick) $<HTMLDetailsElement>('.room-pick')!.open = true;
      return;
    }
    if (busy) {
      behind = follower.game !== null;
      return;
    }
    void follow(t);
  }
  async function follow(t: Table) {
    const before = follower.game ? structuredClone(follower.game) : null;
    let played: Played[] | null;
    try {
      played = follower.sync(t);
    } catch {
      return deps.say('This phone has an older version. Reload the page.');
    }
    const after = follower.game!;
    state = after;
    target = focus(after, t.aim ?? (screen === 'battle' ? target : undefined));
    if (!before || played === null) {
      deps.close();
      if (t.steps.length) begin(after, true);
      else begin(after);
      return;
    }
    if (screen !== 'battle') mount('battle');
    if (t.ask) asked = t.ask.who;
    else if (asked >= 0) {
      if (!played.length && seat() === current(after)) deps.say(`${playerName(after.players[asked])} can’t right now`);
      asked = -1;
    }
    // A phone that has been asleep jumps to now instead of sitting through a queue.
    if (played.reduce((n, x) => n + x.beats.length, 0) > 26 || document.hidden) {
      shown = after;
      painted.clear();
      return settle();
    }
    if (played.length) {
      await perform(before, played, after);
      if (behind) {
        behind = false;
        onRoom();
      }
      return;
    }
    shown = after;
    settle();
  }

  // The host's clock. Nobody has to answer for the game to go on.
  function schedule() {
    window.clearTimeout(timer);
    if (!room?.host || busy || !shown || shown.phase === 'end' || room.status !== 'live') return;
    const s = shown;
    const t = room.table;
    const here = (i: number) => !!t.seats[i]?.online;
    const lead = current(s);
    let wait = 0;
    let then: () => void;
    let what = '';
    const luck = () => seedRng((Math.random() * 2 ** 32) >>> 0);
    if (s.roll) {
      const can = s.players.some((_, i) => canJump(s, i) && here(i));
      what = 'roll' + s.roll.jumps.length;
      wait = can ? (s.roll.jumps.length ? 6000 : levels[s.setup.level].wait * 1000) : 900;
      then = () => room!.force({ do: 'land' });
    } else if (s.event) {
      what = 'event';
      wait = eventOf(s)!.kind === 'dare' ? (here(lead) ? 90000 : 12000) : 45000;
      then = () => room!.force('votes');
    } else if (s.together) {
      const by = joining(s);
      what = 'join' + by;
      wait = here(by) ? 9500 : 2400;
      then = () => {
        room!.force({ do: 'join', by, grade: here(by) ? 0 : 1 });
      };
    } else if (t.ask) {
      what = 'ask';
      wait = 15000;
      then = () => room!.force('ask');
    } else if (!here(lead)) {
      what = 'away' + s.ap;
      wait = 4200;
      then = () => {
        const x = pilot(s, skills.friends, luck());
        room!.force(x.do === 'free' && !here(x.by) ? { do: 'block' } : x);
        // Whatever it chose, never sit there.
        if (room!.table.steps.length === t.steps.length && !t.ask) room!.force({ do: 'attack', at: focus(s) });
      };
    } else return;
    const key = `${t.seed}:${t.steps.length}:${what}`;
    if (deadline.key !== key) deadline = { key, at: Date.now() + wait };
    timer = window.setTimeout(() => {
      if (room?.host && !busy && shown === s) then();
      else schedule();
    }, Math.max(0, deadline.at - Date.now()));
  }

  function tryResume() {
    const saved = restoreTicket();
    const requested = joinCode();
    if (saved && (requested ? saved.code === requested : !saved.lost)) {
      mount('lobby');
      connect(saved);
    } else if (requested) phones(requested);
    else return false;
    return true;
  }

  // ---------------------------------------------------------------- one shared screen
  function choose() {
    leaveRoom();
    state = shown = null;
    lesson = -1;
    mount('roster');
    draft();
  }
  function draft() {
    const more = $<HTMLDetailsElement>('.r-more')?.open;
    const at = window.scrollY;
    put('.p-body', roster(squad, rulesPicker({ level: rules.level, timeline: rules.world || 'home', festive: rules.festive }, !rules.world, unlocked)));
    if (more) $<HTMLDetailsElement>('.r-more')!.open = true;
    window.scrollTo(0, at);
  }
  const setup = (): Setup => ({
    level: rules.level,
    timeline: rules.world && unlocked(rules.world) ? rules.world : surprise(),
    festive: rules.festive,
  });
  const roll32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
  function openShared(resume: boolean) {
    const s = resume ? savedParty() : null;
    if (s) begin(s, true);
    else choose();
  }
  function start() {
    keepRules();
    deps.close();
    begin(createParty(squad, roll32(), setup()));
  }

  // ---------------------------------------------------------------- input
  root.addEventListener('pointerdown', (e) => {
    if (screen !== 'battle' || !arena) return;
    if (arena.ringing && shown?.together && !(e.target as Element).closest('.b-top')) {
      const my = seat() < 0 || joining(shown) === seat();
      if (my && arena.tap(e.timeStamp) !== null) e.preventDefault();
      return;
    }
    if (busy && !(e.target as Element).closest('.b-top, .b-jump')) skip?.();
  });
  document.addEventListener('keydown', (e) => {
    if (screen !== 'battle' || (e.key !== ' ' && e.key !== 'Enter')) return;
    if (arena?.ringing && shown?.together && (seat() < 0 || joining(shown) === seat())) {
      e.preventDefault();
      arena.tap(e.timeStamp);
    }
  });
  root.addEventListener('input', (e) => {
    const f = e.target as HTMLInputElement;
    const p = squad.find((x) => x.id === f.dataset.seat);
    if (p) {
      p.name = f.value.slice(0, 16);
      painted.delete('.p-body');
    }
  });
  root.addEventListener('change', (e) => {
    const f = e.target as HTMLInputElement;
    if (!('festive' in f.dataset)) return;
    rules.festive = f.checked;
    keepRules();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).id === 'room-code') $<HTMLButtonElement>('[data-p=join]')?.click();
  });

  function menu() {
    const t = room?.table;
    deps.dialog(`<h2>${room ? `Room ${room.code}` : 'Paused'}</h2>
      ${t ? `<p>${t.seats.map((p, i) => `${name(p)}${i === room!.me ? ' (you)' : ''}${p.online ? '' : ' (offline)'}`).join(', ')}</p>` : ''}
      <div class="menu-list"><button class="btn primary" data-m="close">Carry on</button>
      <button class="btn" data-p="help">How to play</button><button class="btn" data-p="log">What just happened?</button>
      ${room ? '<button class="btn" data-p="copy">Copy the invite link</button>' : ''}
      <button class="btn" data-m="settings">Settings</button>
      <button class="btn ghost" data-p="home">${room ? (room.host ? 'Close the room' : 'Leave the room') : shown?.phase === 'end' ? 'Back to the menu' : 'Save and quit'}</button></div>`);
  }
  async function shareText(text: string, url: string) {
    try {
      if (navigator.share) return await navigator.share({ text, url });
      throw Error('no share sheet');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        deps.say('Copied. Paste it into any chat.');
      } catch {
        deps.dialog(`<h2>Share this</h2><p class="copy-me">${safe(text)}<br>${safe(url)}</p>`);
      }
    }
  }

  const submit = (e: Event) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (!b || (b as HTMLButtonElement).disabled) return;
    const d = b.dataset;
    const id = d.id as HeroId;
    const at = Number(d.at);
    if (d.p !== 'land') sound.tap();
    switch (d.p) {
      // ---- moves
      case 'attack':
      case 'power':
      case 'ultimate':
        return act({ do: d.p, at: target });
      case 'block':
        return act({ do: 'block' });
      case 'push':
        return act({ do: 'push' });
      case 'land':
        return act({ do: 'land' });
      case 'jump':
        return act({ do: 'jump', by: Number(d.by) });
      case 'free':
        return act({ do: 'free', by: Number(d.by), who: Number(d.who) });
      case 'combo':
        open = 'combo';
        return paint();
      case 'close-combo':
        open = '';
        return paint();
      case 'pair':
        open = '';
        return act({ do: 'combo', at: target, with: Number(d.with) });
      case 'answer':
        return room?.dispatch({ kind: 'answer', yes: !!d.yes });
      case 'cancel-ask':
        asked = -1;
        return room?.dispatch({ kind: 'cancel' });
      case 'aim':
        if (busy || !shown || lesson >= 0) return;
        if (room) {
          if (mine(view())) target = at;
          room.dispatch({ kind: 'aim', target: at });
        } else target = at;
        hint = null;
        return paint();
      case 'vote': {
        const option = Number(d.option);
        const who = Number(d.who);
        if (room) return room.dispatch({ kind: 'vote', option, who });
        return act({ do: 'pick', option, who });
      }
      case 'count':
        return room?.dispatch({ kind: 'count' });
      case 'call':
        return room?.dispatch({ kind: 'call', call: Number(d.call) });
      case 'ready':
        ready = true;
        paint();
        return ringUp();
      case 'peek':
        peek = !peek;
        return paint();
      case 'hint':
        if (!shown || busy) return;
        hint = hint ? null : hintFor(shown, target);
        return paint();
      case 'plan': {
        if (!shown) return;
        return deps.say(plans[shown.plan].text);
      }
      // ---- information
      case 'card':
        return deps.dialog(heroCard(id, shown ?? undefined));
      case 'menu':
        return menu();
      case 'help':
        return deps.dialog(room ? guide.replace(/<button data-p="practice"[\s\S]*?<\/button>/, '') : guide);
      case 'log':
        return deps.dialog(`<h2>What just happened</h2><div class="recent">${shown?.log.map((l) => `<p>${safe(l)}</p>`).join('') || '<p>Nothing yet.</p>'}</div>`);
      case 'credits':
        if (shown?.phase === 'end') {
          sound.portal();
          deps.dialog(credits(shown));
        }
        return;
      case 'brag':
        if (shown) void shareText(brag(shown), location.origin + location.pathname);
        return;
      case 'practice':
        return practice();
      // ---- rooms
      case 'host':
      case 'join': {
        const nick = $<HTMLInputElement>('#nickname')!.value.trim();
        rename(nick);
        const wanted = $<HTMLInputElement>('#room-code')!.value.trim().toUpperCase();
        if (d.p === 'join' && !validCode(wanted)) {
          $('.entry-error')!.textContent = 'Enter the 6 characters on the host’s screen.';
          return;
        }
        return connect(newTicket(nick, d.p === 'host' ? undefined : wanted, myself().best));
      }
      case 'takeover':
        return room?.takeOver(Number(d.index));
      case 'retry':
        return room?.connect();
      case 'drop':
        return room?.dispatch({ kind: 'drop', index: Number(d.index) });
      case 'hero':
        return room?.dispatch({ kind: 'hero', id });
      case 'copy':
        if (room) void shareText('Doom’s here. Get in this room.', invite(room.code));
        return;
      case 'begin':
        if (!room?.host) return;
        keepRules();
        room.dispatch({ kind: 'setup', ...setup() });
        return room.dispatch({ kind: 'start', seed: roll32() });
      case 'lobby':
        return room?.dispatch({ kind: 'setup', level: rules.level });
      case 'phones':
        deps.close();
        return phones();
      case 'shared':
        deps.close();
        return choose();
      // ---- choosing a team
      case 'level':
        rules.level = d.level as Level;
        keepRules();
        if (room) return room.dispatch({ kind: 'setup', level: rules.level });
        return draft();
      case 'world':
        rules.world = (d.world as TimelineId) || '';
        keepRules();
        if (room) return onRoom();
        return draft();
      case 'pick':
        if (squad.some((p) => p.id === id)) squad = squad.filter((p) => p.id !== id);
        else squad.push({ id, name: '' });
        return draft();
      case 'roster':
        return choose();
      case 'start':
        if (savedParty())
          return deps.dialog(
            '<h2>Start a new game?</h2><p>You’ve got one on the go. Starting again replaces it.</p><div class="menu-list"><button class="btn primary" data-p="replace">Start new</button><button class="btn" data-p="resume">Go back to it</button></div>',
          );
        return start();
      case 'resume':
        deps.close();
        return openShared(true);
      case 'again':
        if (state) squad = state.players.map(({ id: h, name: who }) => ({ id: h, name: who }));
        return start();
      case 'replace':
        return start();
      // ---- leaving
      case 'home':
        if (room?.status === 'live' && shown && shown.phase !== 'end')
          return deps.dialog(
            room.host
              ? '<h2>Close the room?</h2><p>This ends the game for everyone.</p><div class="menu-list"><button class="btn primary" data-m="close">Stay</button><button class="btn" data-p="leave">Close it</button></div>'
              : '<h2>Leave the game?</h2><p>Your hero carries on without you. Open the invite link again to come back.</p><div class="menu-list"><button class="btn primary" data-m="close">Stay</button><button class="btn" data-p="leave">Leave</button></div>',
          );
      // fall through
      case 'leave':
        deps.close();
        leaveRoom();
        unmount();
        return deps.title();
    }
  };
  root.addEventListener('click', submit);
  document.getElementById('modal')!.addEventListener('click', submit);

  // A short round on its own board. A saved game is still there afterwards.
  const practice = () => {
    deps.close();
    leaveRoom();
    practise(0);
  };
  return {
    open: openShared,
    phones,
    tryResume,
    practice,
    // for automated checks
    get state() {
      return shown;
    },
    get busy() {
      return busy;
    },
    get lesson() {
      return lesson;
    },
    get room() {
      return room;
    },
    get arena() {
      return arena;
    },
    act,
    minutes: () => (shown ? minutesLeft(shown) : 0),
    names: () => shown?.players.map(playerName) ?? [],
    total: () => (shown?.roll ? totalOf(shown.roll) : 0),
  };
}
