// What a friend sees when they open the link: Doom, by name, within seconds. Then one minute with
// one thumb, a score, and a single tap to send it back.
import './door.css';
import { board, readCall, sign, tidy, writeCall, type Call } from '../core/call';
import { HEROES, HERO_IDS } from '../core/data';
import { advance, gap, mult, newRun, rank, SECONDS, tap, type Blow, type Run } from '../core/minute';
import type { HeroId } from '../core/types';
import { message, opening, taunts, type Reply } from '../core/words';
import { aura } from './aura';
import { unlockAudio } from './fx';
import { glowOf } from './glow';
import { me, remember } from './me';
import { art, FACES, icon, musicButton, safe } from './presentation';
import { MINT, plainDial, Rift, rgb, type Look } from './rift';
import { sound } from './sound';
import { Strike } from './strike';

const TAU = Math.PI * 2;
const n = (v: number) => v.toLocaleString('en');
/** What a streak makes of a hero: themselves, then the two bigger forms the team game has. */
const formAt = (m: number) => (m > 4 ? 3 : m > 2 ? 2 : 1);
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** The call-up in the address bar, if there is one. */
export const incoming = () => readCall(location.hash, new URLSearchParams(location.search).get('as'));
const home = () => location.origin + location.pathname.replace(/[^/]*$/, '');

export function frontDoor(deps: { menu(): void; say(text: string): void; reduce(): boolean }) {
  const root = document.createElement('section');
  root.id = 'door';
  root.className = 'door';
  root.hidden = true;
  document.body.append(root);

  let rift: Rift;
  let strike: Strike;
  let view: HTMLElement;
  let call: Call | null = null;
  let hero: HeroId = 'cap';
  let reached = 1; // the form their streak has given them
  let run: Run | null = null;
  let mode: 'cold' | 'pick' | 'fight' | 'after' | 'panel' = 'cold';
  let scene = 0;
  let raf = 0;
  let previous = 0;
  let frozen = 0;
  let nudge: (() => void) | null = null; // a tap moves the opening along
  let second = -1;
  let beat = 0;
  let passed = 0;
  let shown = 0;
  let coming: Reply = '';
  let c = { x: 0, y: 0, r: 100 };
  const want: Partial<Look> = {};
  const $ = <T extends HTMLElement>(q: string) => root.querySelector<T>(q)!;

  // ---------------------------------------------------------------- set up and take down
  function build() {
    root.innerHTML = `<div class="door-view">
        <div class="door-city"></div>
        <div class="door-bust"><i></i></div>
        <div class="door-cut"><i></i><b></b></div>
        <div class="door-poster"><i></i><p><small></small><strong></strong></p></div>
      </div>
      <div class="door-hud">
        <div class="door-clock"><small></small><b></b></div>
        <div class="door-line" aria-live="polite"></div>
        <div class="door-tip"></div>
        <div class="door-score" hidden><span class="door-times"></span><b>0</b><div class="door-next"><i></i><span></span></div></div>
        <div class="door-cheer"></div>
        <div class="door-form"></div>
      </div>
      <div class="door-panel" hidden></div>
      <button class="door-exit" data-d="menu">${icon('menu')}<span>Menu</span></button>
      ${musicButton()}`;
    view = $('.door-view');
    rift = new Rift();
    strike = new Strike();
    strike.calm = deps.reduce();
    view.prepend(rift.canvas);
    view.insertBefore(strike.canvas, $('.door-cut'));
    root.classList.toggle('still', !rift.live);
    root.classList.toggle('calm', strike.calm);
    layout();
  }
  function layout() {
    if (root.hidden) return;
    const w = root.clientWidth;
    const h = root.clientHeight;
    const wide = w > h * 0.9;
    c = wide
      ? { x: w * 0.36, y: h * 0.47, r: Math.min(h * 0.31, w * 0.2) }
      : { x: w / 2, y: Math.min(h * 0.37, w * 0.84), r: Math.min(w * 0.375, h * 0.2) };
    Object.assign(rift.look, c);
    strike.size(w, h);
    strike.origin = { x: c.x, y: c.y };
    root.style.setProperty('--cx', `${c.x}px`);
    root.style.setProperty('--cy', `${c.y}px`);
    root.style.setProperty('--cr', `${c.r}px`);
    root.style.setProperty('--ih', `${Math.max(h, (wide ? Math.min(w * 0.46, h * 0.66) : w) / 0.4616)}px`);
    root.style.setProperty('--cut-h', `${(w * 1.16) / 0.4616}px`);
    root.classList.toggle('wide', wide);
  }
  function start() {
    close();
    root.hidden = false;
    document.body.classList.add('at-door');
    build();
    previous = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function close() {
    scene++;
    nudge = null;
    cancelAnimationFrame(raf);
    if (!root.hidden) rift?.stop();
    root.hidden = true;
    root.innerHTML = '';
    document.body.classList.remove('at-door');
    document.getElementById('hello')?.remove();
  }
  function leave() {
    close();
    if (location.hash && !/^#join=/i.test(location.hash))
      history.replaceState(null, '', location.pathname + location.search.replace(/[?&]as=\w+/, ''));
    deps.menu();
  }
  /** Wait, unless the visitor taps to hurry things along. False means the scene has changed. */
  function hold(ms: number, hurry = true) {
    const mine = scene;
    return new Promise<boolean>((done) => {
      const end = () => {
        clearTimeout(timer);
        if (nudge === end) nudge = null;
        done(mine === scene);
      };
      const timer = window.setTimeout(end, ms);
      if (hurry) nudge = end;
    });
  }

  // ---------------------------------------------------------------- the opening
  async function cold() {
    mode = 'cold';
    const store = me();
    const clock = $('.door-clock');
    const now = new Date();
    const hour = now.getHours() % 12 || 12;
    const here = `${hour}:${String(now.getMinutes()).padStart(2, '0')}`;
    const small = clock.querySelector('small')!;
    const big = clock.querySelector('b')!;
    small.textContent = 'Where you are';
    big.textContent = here;
    clock.className = 'door-clock centre';
    document.getElementById('hello')?.remove();
    // Count the time already spent looking at the still version while the page loaded.
    const waited = performance.now();
    if (!(await hold(Math.max(450, 1500 - (waited > 4000 ? 0 : waited))))) return;
    small.textContent = '';
    clock.classList.add('glitch');
    for (let i = 0; i < 9; i++) {
      big.textContent = i < 8 ? `${1 + Math.floor(Math.random() * 12)}:${10 + Math.floor(Math.random() * 49)}` : '11:59';
      if (!(await hold(48, false))) return;
    }
    clock.classList.remove('glitch');
    small.textContent = 'Where Doom is';
    sound.slam();
    strike.jolt(12);
    rift.wave(c.x, c.y, 1, rgb('#ffd890'));
    Object.assign(want, { open: 1, lid: 0 });
    root.classList.add('lit');
    if (!(await hold(1150))) return;
    clock.classList.add('through');
    Object.assign(want, { lid: 0.62 });
    rift.wave(c.x, c.y, 0.5, MINT);
    const [one, two] = opening(call, store.name, store.best, Math.random() * 1e6);
    if (!(await speak(one))) return;
    if (!(await hold(750))) return;
    want.lid = 0.85;
    if (!(await speak(two))) return;
    if (!(await hold(1250))) return;
    $('.door-line').textContent = '';
    const chosen = call?.hero;
    if (chosen) return slam(chosen);
    pick();
  }
  async function speak(text: string) {
    const line = $('.door-line');
    const words = text.split(' ');
    line.innerHTML = words.map((w) => `<span>${safe(w)}</span>`).join(' ');
    const spans = [...line.children] as HTMLElement[];
    line.classList.add('on');
    let quick = false;
    const mine = scene;
    for (const s of spans) {
      s.classList.add('said');
      if (quick) continue;
      sound.word();
      rift.look.lid = Math.min(1, rift.look.lid + 0.1);
      const t0 = performance.now();
      const ms = 95 + Math.min(110, s.textContent!.length * 13);
      if (!(await hold(ms))) return false;
      if (performance.now() - t0 < ms - 25) quick = true;
    }
    return mine === scene;
  }
  function pick() {
    mode = 'pick';
    Object.assign(want, { lid: 0.5, dim: 0.7 });
    const panel = $('.door-panel');
    panel.hidden = false;
    panel.className = 'door-panel choose';
    panel.innerHTML = `<h2>Who are you?</h2>
      <div class="faces">${HERO_IDS.map(
        (id, i) =>
          `<button data-d="be" data-id="${id}" style="${art(id)};--i:${i}" aria-label="${HEROES[id].name}"><span>${HEROES[id].name}</span></button>`,
      ).join('')}</div>`;
  }
  async function slam(id: HeroId) {
    hero = id;
    mode = 'cold';
    const panel = $('.door-panel');
    panel.hidden = true;
    panel.innerHTML = '';
    $('.door-line').textContent = '';
    remember({ hero: id });
    dress(id);
    want.lid = 0;
    const poster = $('.door-poster');
    const who = call?.to || me().name;
    poster.querySelector('small')!.textContent = who ? `${who}, you’re` : 'You’re';
    poster.querySelector('strong')!.textContent = HEROES[id].name;
    if (!(await hold(170, false))) return;
    poster.classList.add('on');
    sound.slam();
    strike.jolt(15);
    sound.hit(id, 1);
    if (!(await hold(1650))) return;
    poster.classList.add('off');
    root.classList.add('armed');
    $('.door-clock').className = 'door-clock top';
    Object.assign(want, { lid: 0.5, dim: 0.35, energy: MINT });
    ready();
  }

  // ---------------------------------------------------------------- the fight
  function dress(id: HeroId, level = 1) {
    reached = level;
    root.setAttribute('style', art(id, level));
    layout();
  }
  const ink = () => glowOf(hero, reached).ink;
  /** Where the hero's face is on the screen, and how big. */
  function head() {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const f = FACES[hero];
    const tall = parseFloat(root.style.getPropertyValue('--ih'));
    const across = tall * 0.4616;
    const top = root.classList.contains('wide') ? 0 : c.y + c.r * 0.72;
    const mid = top ? w / 2 : w - Math.min(w * 0.46, h * 0.66) / 2;
    return { x: mid + (f.across - 0.5) * across, y: top + (h - top) * 0.4 + tall * 0.012, r: (across / f.zoom) * 0.46 };
  }
  let naming = 0;
  /** A streak powers them up. Missing takes it away again. */
  async function become(level: number) {
    dress(hero, level);
    const at = head();
    const name = $('.door-form');
    name.textContent = HEROES[hero].levels[level - 2].title;
    name.classList.remove('on');
    void name.offsetWidth;
    name.classList.add('on');
    clearTimeout(naming);
    naming = window.setTimeout(() => name.classList.remove('on'), 1250);
    strike.streak(at, ink(), 620);
    strike.ring(at, ink(), at.r * 0.5, root.clientHeight * 0.7, 560, 10);
    strike.burst(at, ink(), 60, 700, 220, 3);
    strike.jolt(level > 2 ? 17 : 12);
    rift.wave(at.x, at.y, 1.2, rgb(ink()));
    if (level > 2)
      for (let i = 0; i < 2; i++) strike.hit(hero, { x: i ? root.clientWidth + 30 : -30, y: at.y - 160 }, at, 1, i * 80, level);
    want.energy = rgb(ink());
    sound.slam();
    sound.hit(hero, 1, level > 2 ? 7 : 0);
    buzz([30, 30, 90]);
    // Long enough to see it, short enough to keep the rhythm.
    frozen = 9999;
    if (!(await hold(level > 2 ? 520 : 430, false))) return false;
    frozen = 0;
    return true;
  }
  function ready() {
    run = newRun((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    mode = 'fight';
    frozen = 0;
    passed = 0;
    shown = 0;
    second = -1;
    beat = 0;
    if (reached > 1) dress(hero);
    strike.clear();
    Object.assign(want, { open: 1, crack: 0, fury: 0, lid: 0.5, dim: 0.35 });
    rift.look.crack = 0;
    root.classList.remove('late', 'last', 'over');
    const score = $('.door-score');
    score.hidden = false;
    $('.door-tip').innerHTML = '<b>Tap</b> when the hand hits the light';
    $('.door-line').textContent = '';
    count(true);
  }
  const ladder = () => board(call?.marks ?? []).reverse();
  const place = (turn: number, r = 1.035) => {
    const a = turn * TAU - Math.PI / 2;
    return { x: c.x + Math.cos(a) * c.r * r, y: c.y + Math.sin(a) * c.r * r };
  };
  const source = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    return root.classList.contains('wide') ? { x: w * 0.78, y: h * 0.62 } : { x: w / 2, y: h * 0.8 };
  };

  function press(e: PointerEvent | KeyboardEvent) {
    if (mode === 'cold') {
      nudge?.();
      return;
    }
    if (mode !== 'fight' || !run || frozen > 0) return;
    // Judge the moment the finger landed, not the frame that noticed.
    const late = (e.timeStamp - previous) / 1000;
    const shift = (Math.abs(late) < 0.1 ? late : 0) - 0.02;
    const last = run.state === 'last';
    const early = run.state === 'ready';
    const b = tap(run, shift);
    if (!b) return;
    if (last) return finish();
    if (b.grade === 'miss') {
      if (early) {
        $('.door-tip').innerHTML = 'Wait for the <b>light</b>, then tap';
        sound.tap();
        return;
      }
      return missed(b);
    }
    land(b);
  }
  function land(b: Blow) {
    const at = place(b.at);
    const power = Math.min(1, 0.2 + (b.mult - 1) * 0.17 + (b.grade === 'perfect' ? 0.14 : 0));
    if (run!.hits === 1) {
      $('.door-tip').textContent = '';
      say(any(taunts.first));
    }
    strike.hit(hero, source(), at, power, 0, reached);
    rift.wave(at.x, at.y, 0.5 + power * 0.5, rgb(ink()));
    rift.look.lid = 0.12;
    sound.hit(hero, power, run!.combo);
    if (b.grade === 'perfect') sound.perfect();
    const inner = place(b.at, 0.74);
    strike.pop(b.grade === 'perfect' ? 'PERFECT' : `+${b.gain}`, inner, b.grade === 'perfect' ? '#fff3c4' : '#ffffff', b.grade === 'perfect' ? 23 : 21);
    buzz(b.grade === 'perfect' ? 18 : 10);
    flash();
    const next = formAt(b.mult);
    const bigger = b.up && next > reached;
    if (b.up && !bigger) {
      strike.pop(`×${b.mult}`, { x: c.x, y: c.y + 14 }, '#ffd47c', 74, 820);
      sound.up(b.mult);
    }
    if (run!.combo === 12 || run!.combo === 24) say(any(taunts.streak));
    const share = (b.mult - 1) / 4;
    const h = rgb(ink());
    want.energy = MINT.map((v, i) => v + (h[i] - v) * share * 0.85) as Look['energy'];
    want.crack = Math.min(0.82, run!.hits / 58);
    count();
    void bigBit(bigger ? next : 0, b.ultimate);
  }
  /** One thing at a time when a streak earns two. */
  async function bigBit(level: number, ult: boolean) {
    if (level && !(await become(level))) return;
    if (ult) await ultimate();
  }
  async function ultimate() {
    const cut = $('.door-cut');
    frozen = 9999;
    cut.querySelector('b')!.textContent = HEROES[hero].power.name;
    cut.classList.remove('on');
    void cut.offsetWidth;
    cut.classList.add('on');
    sound.rise(0.42);
    want.lid = 1;
    if (!(await hold(520, false))) return;
    const shade = rgb(ink());
    for (let i = 0; i < 5; i++) {
      const at = place(Math.random(), 0.3 + Math.random() * 0.6);
      strike.hit(hero, source(), at, 1, i * 70, reached);
      window.setTimeout(() => rift?.wave(at.x, at.y, 1, shade), i * 70);
    }
    sound.hit(hero, 1);
    window.setTimeout(() => sound.hit(hero, 1), 150);
    strike.jolt(18);
    buzz([30, 40, 60]);
    strike.pop(`+${n(200 * mult(run!))}`, { x: c.x, y: c.y }, '#ffffff', 54, 900);
    want.lid = 0.5;
    if (run!.hits > 10) say(any(taunts.ultimate));
    if (!(await hold(360, false))) return;
    cut.classList.remove('on');
    frozen = 0;
  }
  function missed(b: Blow) {
    sound.miss();
    buzz([40]);
    strike.jolt(6);
    root.classList.remove('ouch');
    void root.offsetWidth;
    root.classList.add('ouch');
    strike.pop(b.grade === 'miss' ? '−1 sec' : 'Too late', { x: c.x, y: c.y + c.r * 1.02 }, '#ff7a6b', 22);
    want.lid = 0.8;
    want.energy = MINT;
    if (reached > 1) dress(hero);
    if (b.broke > 5 || Math.random() < 0.3) say(any(taunts.miss));
    count();
  }
  function flash() {
    const bust = $('.door-bust');
    bust.classList.remove('lit');
    void bust.offsetWidth;
    bust.classList.add('lit');
  }
  let hush = 0;
  function say(text: string) {
    const line = $('.door-line');
    line.innerHTML = `<span class="said">${safe(text)}</span>`;
    line.classList.add('on');
    sound.word();
    clearTimeout(hush);
    hush = window.setTimeout(() => line.classList.remove('on'), 1700);
  }
  function cheer(text: string) {
    const el = $('.door-cheer');
    el.textContent = text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }
  function buzz(pattern: number | number[]) {
    if (!strike.calm) navigator.vibrate?.(pattern);
  }
  /** Score, multiplier and the next name to beat. */
  function count(reset = false) {
    const r = run!;
    const marks = ladder();
    while (marks[passed] && r.score > marks[passed].score) {
      cheer(`You passed ${marks[passed].name}`);
      sound.up(4);
      passed++;
    }
    const next = marks[passed];
    const floor = passed ? marks[passed - 1].score : 0;
    const bar = $('.door-next');
    const m = mult(r);
    const badge = $('.door-times');
    badge.textContent = m > 1 ? `×${m}` : '';
    badge.dataset.m = String(m);
    bar.classList.toggle('none', !marks.length);
    bar.querySelector('span')!.innerHTML = next
      ? `<b>${n(next.score - r.score)}</b> to beat ${safe(next.name)}`
      : marks.length
        ? 'You’re in front'
        : '';
    bar.querySelector('i')!.style.width = next
      ? `${Math.min(100, ((r.score - floor) / Math.max(1, next.score - floor)) * 100)}%`
      : '100%';
    if (reset) {
      shown = r.score;
      $('.door-score > b').textContent = '0';
    }
  }
  async function finish() {
    const r = run!;
    mode = 'after';
    const good = r.final >= 0.45;
    const mine = scene;
    root.classList.remove('last');
    $('.door-tip').textContent = '';
    frozen = 9999;
    if (good) {
      const verdict = r.final === 1 ? 'PERFECT' : r.final > 0.8 ? 'SUPERB' : 'GOOD';
      HERO_IDS.forEach((_, i) => {
        const a = (i / 6) * TAU;
        const from = { x: c.x + Math.cos(a) * root.clientWidth, y: c.y + Math.sin(a) * root.clientHeight };
        strike.hit(hero, i ? from : source(), { x: c.x, y: c.y }, 1, i * 45, reached);
      });
      sound.hit(hero, 1);
      buzz([20, 30, 90]);
      strike.pop(verdict, { x: c.x, y: c.y - c.r * 0.3 }, '#ffd47c', 46, 1300);
      Object.assign(want, { crack: 1, lid: 1 });
      if (!(await hold(420, false))) return;
      // Copy the dial straight after drawing it, then let the pieces go.
      rift.draw(performance.now(), true);
      if (rift.live) strike.shatter(rift.canvas, c, c.r * 1.1);
      sound.shatter();
      rift.wave(c.x, c.y, 1.5, [1, 0.95, 0.8]);
      root.classList.add('over', 'saved');
      Object.assign(want, { open: 0.16, lid: 0, fury: 0, crack: 0, energy: rgb('#7fc4ff') });
      rift.look.open = 0.3;
    } else {
      strike.pop('Missed', { x: c.x, y: c.y - c.r * 0.3 }, '#ff7a6b', 40, 1300);
      Object.assign(want, { fury: 1, lid: 1, open: 1 });
      root.classList.add('over');
      sound.toll();
    }
    $('.door-clock b').textContent = good ? '11:59:59' : '12:00:00';
    say(good ? 'You’ve broken my clock.' : 'Midnight. As promised.');
    r.score = Math.max(0, r.score);
    if (!(await hold(1900, false)) || mine !== scene) return;
    const old = me();
    remember({ best: Math.max(old.best, r.score), plays: old.plays + 1, hero, name: call?.to || old.name });
    result(r.score, r.score > old.best && old.best > 0);
  }

  // ---------------------------------------------------------------- what happened, and the reply
  function result(score: number, best: boolean) {
    mode = 'panel';
    coming = '';
    const [, title, quip] = rank(score);
    const sender = call?.marks[0];
    const beat = sender?.score ? score - sender.score : 0;
    const panel = $('.door-panel');
    $('.door-score').hidden = true;
    $('.door-line').classList.remove('on');
    $('.door-clock').className = 'door-clock gone';
    root.classList.add('judged');
    const head = sender?.score
      ? beat > 0
        ? `You beat ${safe(sender.name)} by ${n(beat)}`
        : beat < 0
          ? `${safe(sender.name)} wins by ${n(-beat)}`
          : `Level with ${safe(sender.name)}`
      : best
        ? 'New personal best'
        : safe(title);
    panel.hidden = false;
    panel.className = `door-panel verdict ${beat < 0 ? 'behind' : ''}`;
    const known = me().name;
    panel.innerHTML = `
      <p class="v-head">${head}</p>
      <h2 class="v-score" data-to="${score}">0</h2>
      <p class="v-rank"><b>${safe(title)}.</b> ${safe(quip)}</p>
      <ol class="v-board"></ol>
      ${
        call?.when
          ? `<div class="v-rsvp"><span>${safe(sender!.name)}’s team fight: <b>${safe(call.when)}</b></span>
          <div><button data-d="come" data-v="in">I’m in</button><button data-d="come" data-v="out">Can’t make it</button></div></div>`
          : ''
      }
      ${call?.to ? '' : `<label class="v-name"><span>Sign it</span><input data-f="me" maxlength="16" autocomplete="given-name" placeholder="Your name" value="${safe(known)}"></label>`}
      ${sender ? '<p class="v-text"></p>' : ''}
      <div class="v-go">
        ${
          sender
            ? `<button class="v-send" data-d="reply">${icon('right')}<span>Send it to ${safe(sender.name)}</span></button>`
            : `<button class="v-send" data-d="callup">${icon('crew')}<span>Challenge a friend</span></button>`
        }
        <button data-d="again">Go again</button>
        ${sender ? '<button data-d="callup">Challenge others</button>' : ''}
        <button data-d="menu">Team fight</button>
      </div>`;
    // roll the number up
    const el = panel.querySelector<HTMLElement>('.v-score')!;
    const t0 = performance.now();
    const mine = scene;
    const roll = (now: number) => {
      if (mine !== scene || !el.isConnected) return;
      const t = strike.calm ? 1 : Math.min(1, (now - t0) / 900);
      el.textContent = n(Math.round(score * (1 - (1 - t) ** 3)));
      if (t < 1) requestAnimationFrame(roll);
    };
    requestAnimationFrame(roll);
    if (beat >= 0) sound.win();
    refresh(score);
  }
  function reply(score: number) {
    const name = call?.to || me().name || 'Someone';
    const sender = call!.marks[0];
    const marks = sign(call!.marks, { name, score, hero });
    const link = writeCall({ to: sender.name, marks, when: '', hero: sender.hero });
    return {
      text: message({ me: name, hero, score, to: sender.name, rival: sender, when: call!.when, coming }),
      url: home() + link,
      marks,
    };
  }
  function refresh(score: number) {
    const name = call?.to || me().name || 'You';
    const marks = board(sign(call?.marks ?? [], { name, score, hero }));
    const list = $('.v-board');
    list.hidden = marks.length < 2;
    list.innerHTML = marks
      .map(
        (m) =>
          `<li class="${m.name === name ? 'me' : ''}" style="${art(m.hero)}"><i class="face"></i><span>${safe(m.name)}</span><b>${n(m.score)}</b></li>`,
      )
      .join('');
    const text = root.querySelector('.v-text');
    if (text && call) text.textContent = reply(score).text;
    root.querySelectorAll<HTMLElement>('.v-rsvp button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === coming)));
  }

  // ---------------------------------------------------------------- calling up a friend
  let form = { to: '', hero: '' as HeroId | '', when: '' };
  function callUp() {
    if (root.hidden) {
      start();
      Object.assign(rift.look, { open: 0.5, lid: 0.3 });
    }
    scene++;
    nudge = null;
    mode = 'panel';
    frozen = 9999;
    root.classList.add('judged', 'calling');
    $('.door-score').hidden = true;
    $('.door-clock').className = 'door-clock gone';
    $('.door-line').textContent = '';
    $('.door-tip').textContent = '';
    Object.assign(want, { open: 0.34, lid: 0.4, dim: 1, fury: 0, crack: 0, energy: MINT });
    form = { to: '', hero: any(HERO_IDS.filter((h) => h !== me().hero)), when: form.when };
    const mine = me();
    const panel = $('.door-panel');
    panel.hidden = false;
    panel.className = 'door-panel callup';
    panel.innerHTML = `
      <h2>Call up a friend</h2>
      <p class="c-lead">They get a hero, ${mine.best ? `60 seconds and your ${n(mine.best)} to beat` : 'a clock and 60 seconds'}. No app, no sign-up.</p>
      <div class="c-row">
        <label><span>Their name</span><input data-f="to" maxlength="16" autocomplete="off" placeholder="Anyone"></label>
        <label><span>Your name</span><input data-f="me" maxlength="16" autocomplete="given-name" placeholder="Your name" value="${safe(mine.name)}"></label>
      </div>
      <div class="faces" role="radiogroup" aria-label="Their hero">${HERO_IDS.map(
        (id) =>
          `<button data-d="give" data-id="${id}" role="radio" style="${art(id)}" aria-label="${HEROES[id].name}"><span>${HEROES[id].name}</span></button>`,
      ).join('')}</div>
      <label class="c-when"><span>When’s the team fight? <em>Optional</em></span><input data-f="when" maxlength="32" autocomplete="off" placeholder="Christmas night, 8 pm" value="${safe(form.when)}"></label>
      <div class="chat"><img alt="" width="600" height="315"><b></b><p></p></div>
      <div class="v-go">
        <button class="v-send" data-d="send">${icon('right')}<span>Send</span></button>
        <button data-d="wa"><span>WhatsApp</span></button>
        <button data-d="copy"><span>Copy</span></button>
        ${mine.best ? '' : `<button data-d="solo">${icon('play')}<span>Set a score first</span></button>`}
      </div>`;
    preview();
  }
  const cards: Record<string, string> = {
    fight: '60 seconds to midnight',
    ...Object.fromEntries(HERO_IDS.map((h) => [h, `${HEROES[h].name}, we need you`])),
  };
  function draft() {
    const mine = me();
    const to = tidy(form.to);
    const as = form.hero || undefined;
    const from = mine.name || 'A friend';
    const text = message({
      me: from,
      hero: mine.hero || 'iron',
      score: mine.best,
      to,
      asHero: as,
      when: tidy(form.when, 32),
      coming: '',
    });
    const url =
      home() +
      writeCall({ to, marks: [{ name: from, score: mine.best, hero: mine.hero || 'iron' }], when: form.when, hero: as });
    return { text, url, card: as || 'fight' };
  }
  function preview() {
    const d = draft();
    const chat = $('.chat');
    const img = chat.querySelector('img')!;
    const src = `./cards/${d.card}.jpg?v=1`;
    if (img.getAttribute('src') !== src) img.src = src;
    chat.querySelector('b')!.textContent = cards[d.card];
    chat.querySelector('p')!.textContent = d.text;
    root.querySelectorAll<HTMLElement>('.callup .faces button').forEach((b) =>
      b.setAttribute('aria-checked', String(b.dataset.id === form.hero)),
    );
  }

  // ---------------------------------------------------------------- sending
  const whatsapp = (text: string, url: string) =>
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener');
  async function copy(text: string, url: string) {
    const all = `${text}\n${url}`;
    try {
      await navigator.clipboard.writeText(all);
    } catch {
      const box = document.createElement('textarea');
      box.value = all;
      root.append(box);
      box.select();
      document.execCommand('copy');
      box.remove();
    }
    deps.say('Copied. Paste it into any chat.');
  }
  async function send(text: string, url: string) {
    if (!navigator.share) return void whatsapp(text, url);
    try {
      await navigator.share({ text, url });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') whatsapp(text, url);
    }
  }

  // ---------------------------------------------------------------- every frame
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    const l = rift.look;
    for (const k of ['open', 'lid', 'fury', 'crack', 'dim', 'lookX', 'lookY'] as const) {
      const to = want[k];
      if (to !== undefined) l[k] += (to - l[k]) * (1 - Math.exp(-dt * (k === 'lid' ? 9 : k === 'open' ? 3.2 : 5)));
    }
    if (want.energy) l.energy = l.energy.map((v, i) => v + (want.energy![i] - v) * (1 - Math.exp(-dt * 4))) as Look['energy'];
    if (mode === 'fight' && run && frozen <= 0) step(dt, now);
    if (mode !== 'fight') {
      want.lookX = Math.sin(now / 1900) * 0.5;
      want.lookY = Math.cos(now / 2700) * 0.3;
    }
    if (run && shown !== run.score && mode !== 'panel') {
      shown += Math.ceil((run.score - shown) * Math.min(1, dt * 14));
      if (Math.abs(run.score - shown) < 4) shown = run.score;
      $('.door-score > b').textContent = n(shown);
    }
    const k = strike.shake(now);
    view.style.transform = k.x || k.y ? `translate(${k.x.toFixed(1)}px,${k.y.toFixed(1)}px)` : '';
    rift.draw(now);
    strike.draw(now, mode === 'fight' && run ? (g) => face(g, now) : rift.live ? undefined : (g) => plainDial(g, rift.look));
  }
  function step(dt: number, now: number) {
    const r = run!;
    const before = r.state;
    const b = advance(r, dt);
    const a = r.hand * TAU - Math.PI / 2;
    want.lookX = Math.cos(a);
    want.lookY = Math.sin(a);
    if (b?.grade === 'pass') missed(b);
    if (r.state === 'run') {
      const left = Math.ceil(r.left);
      const t = 60 - r.left;
      $('.door-clock b').textContent = `11:59:${String(Math.floor(t)).padStart(2, '0')}`;
      if (left !== second) {
        second = left;
        sound.tick(left <= 10);
        if (left === 10) {
          root.classList.add('late');
          say(any(taunts.low));
        }
      }
      want.fury = r.left < 10 ? 0.15 + (1 - r.left / 10) * 0.5 : 0;
    } else if (r.state === 'ready') $('.door-clock b').textContent = `11:59:${60 - SECONDS}`;
    if (before === 'run' && r.state === 'last') {
      root.classList.add('last');
      root.classList.remove('late');
      $('.door-clock b').textContent = '11:59:59';
      clearTimeout(hush);
      $('.door-line').classList.remove('on');
      $('.door-tip').innerHTML = '<b>Last hit.</b> Tap when the ring closes';
      Object.assign(want, { fury: 0.95, lid: 0.9 });
      sound.rise(1.6);
      beat = now;
      sound.heart();
      // a breath before it starts closing
      frozen = 1000;
      window.setTimeout(() => {
        if (run === r) frozen = 0;
      }, 1000);
    }
    if (r.state === 'last' && now - beat > 560) {
      beat = now;
      sound.heart();
    }
    if (r.state === 'done' && mode === 'fight') void finish();
  }
  // The moving parts: the light, the hand and the ring that closes at the end.
  function face(g: CanvasRenderingContext2D, now: number) {
    const r = run!;
    if (!rift.live) plainDial(g, rift.look);
    const own = ink();
    if (reached > 1) {
      const at = head();
      aura(g, hero, at.x, at.y, at.r, reached, now, 0.8);
    }
    const R = c.r * 1.035;
    const arc = (from: number, to: number, w: number, style: string, a = 1, rad = R) => {
      g.globalAlpha = a;
      g.beginPath();
      g.arc(c.x, c.y, rad, from * TAU - Math.PI / 2, to * TAU - Math.PI / 2);
      g.lineWidth = w;
      g.lineCap = 'round';
      g.strokeStyle = style;
      g.stroke();
      g.globalAlpha = 1;
    };
    if (r.state === 'last') {
      const near = Math.max(0, 1 - Math.abs(r.ring - 1) / 0.5);
      const rad = Math.max(1, R * r.ring);
      arc(0, 1, 26, '#ff5a3c', 0.16 + near * 0.2, rad);
      arc(0, 1, 9, '#ffb48a', 0.6, rad);
      arc(0, 1, 3, '#ffffff', 1, rad);
      arc(0, 1, 5 + near * 7, near > 0.8 ? '#ffffff' : '#ffd47c', 0.5 + near * 0.5);
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin(now / 90);
    const a = r.light - r.half;
    const b = r.light + r.half;
    arc(a, b, 34, own, 0.2 + pulse * 0.14);
    arc(a, b, 17, own, 0.95);
    const mid = r.half * 0.38;
    arc(r.light - mid, r.light + mid, 11, '#ffffff', 1);
    // tail behind the hand
    const dir = r.dir;
    for (let i = 7; i > 0; i--) arc(r.hand - dir * i * 0.011, r.hand - dir * (i - 1) * 0.011, 7, '#ffe9bd', 0.3 * (1 - i / 8));
    const t = r.hand * TAU - Math.PI / 2;
    const p = (k: number) => [c.x + Math.cos(t) * c.r * k, c.y + Math.sin(t) * c.r * k] as const;
    for (const [w, style, al] of [
      [13, '#ffce7a', 0.22],
      [5.5, '#ffe2a8', 0.75],
      [2.4, '#ffffff', 1],
    ] as const) {
      g.globalAlpha = al;
      g.beginPath();
      g.moveTo(...p(0.68));
      g.lineTo(...p(1.09));
      g.lineWidth = w;
      g.lineCap = 'round';
      g.strokeStyle = style;
      g.stroke();
    }
    g.globalAlpha = 1;
    const [x, y] = p(1.035);
    const close = Math.max(0, 1 - Math.abs(gap(r.hand, r.light)) / 0.09);
    const rad = 17 + close * 13;
    const shine = g.createRadialGradient(x, y, 0, x, y, rad);
    shine.addColorStop(0, '#ffffff');
    shine.addColorStop(0.3, '#ffdf9ecc');
    shine.addColorStop(1, '#ffdf9e00');
    g.fillStyle = shine;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    // four hits to the next multiplier
    if (mult(r) < 5 && r.state === 'run')
      for (let i = 0; i < 4; i++) arc(-0.1 + i * 0.052, -0.063 + i * 0.052, 3.5, i < r.combo % 4 ? '#ffd47c' : '#ffffff', i < r.combo % 4 ? 1 : 0.2, c.r * 1.2);
  }
  // ---------------------------------------------------------------- input
  root.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('button, input, label, a, .door-panel')) return;
    unlockAudio();
    e.preventDefault();
    press(e);
  });
  document.addEventListener('keydown', (e) => {
    if (root.hidden || (e.target as Element)?.closest?.('input, button')) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (!e.repeat) press(e);
    }
  });
  root.addEventListener('input', (e) => {
    const f = e.target as HTMLInputElement;
    if (f.dataset.f === 'me') remember({ name: tidy(f.value) });
    if (f.dataset.f === 'to') form.to = f.value;
    if (f.dataset.f === 'when') form.when = f.value;
    if (root.querySelector('.callup')) preview();
    else if (run && mode === 'panel') refresh(run.score);
  });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-d]');
    if (!b) return;
    sound.tap();
    const d = b.dataset.d;
    const id = b.dataset.id as HeroId;
    if (d === 'menu') leave();
    else if (d === 'be') void slam(id);
    else if (d === 'give') {
      form.hero = form.hero === id ? '' : id;
      preview();
    } else if (d === 'come') {
      coming = coming === b.dataset.v ? '' : (b.dataset.v as Reply);
      refresh(run!.score);
    } else if (d === 'again') again();
    else if (d === 'callup') callUp();
    else if (d === 'solo') solo();
    else if (d === 'reply') {
      if (!call?.to && !me().name) {
        $<HTMLInputElement>('[data-f="me"]').focus();
        deps.say('Add your name first, so they know it’s you.');
        return;
      }
      const r = reply(run!.score);
      void send(r.text, r.url);
    } else if (d === 'send' || d === 'wa' || d === 'copy') {
      if (!me().name) {
        $<HTMLInputElement>('.callup [data-f="me"]').focus();
        deps.say('Add your name first, so they know it’s you.');
        return;
      }
      const m = draft();
      if (d === 'send') void send(m.text, m.url);
      else if (d === 'wa') whatsapp(m.text, m.url);
      else void copy(m.text, m.url);
    }
  });
  addEventListener('resize', () => {
    if (!root.hidden) layout();
  });
  document.addEventListener('visibilitychange', () => {
    previous = performance.now();
  });

  function again() {
    scene++;
    const panel = $('.door-panel');
    panel.hidden = true;
    panel.innerHTML = '';
    root.classList.remove('judged', 'calling', 'over', 'saved', 'late', 'last');
    root.classList.add('armed');
    $('.door-clock').className = 'door-clock top';
    ready();
  }
  function open(next: Call | null) {
    call = next;
    start();
    void cold();
  }
  /** From the menu: no introductions, just the fight. */
  function solo() {
    call = null;
    start();
    root.classList.add('lit');
    Object.assign(rift.look, { open: 0.6, lid: 0.2 });
    $('.door-clock').className = 'door-clock gone';
    const mine = me();
    if (mine.hero) void slam(mine.hero);
    else pick();
  }
  return {
    open,
    solo,
    callUp,
    close,
    get active() {
      return !root.hidden;
    },
    // for automated checks
    get run() {
      return run;
    },
    get mode() {
      return mode;
    },
  };
}
