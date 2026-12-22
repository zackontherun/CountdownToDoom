import './styles.css';
import './cinema.css';
import { art, cinematic, icon, installMusic, musicButton, sparks } from './presentation';
import { savedParty, partyUI, guide } from './party';
import { aiChooseAction } from '../core/ai';
import { DEFAULT_CONFIG } from '../core/config';
import { ENGINE_SITES, GAMBITS, HEROES, HERO_IDS, LOCATIONS, LOC_IDS, NAMES, ORDERS, STONES } from '../core/data';
import {
  adjacent, applyAction, botSupplyLeft, cfg, checkAction, checkInvariants, clockTickAmount, heroStat, levelTitle, xpToNext, cloneState, createGame, doomAttackDice,
  doomBoltDice, doomIncome, engineAt, heroById, heroFightDice, heroPowerDice, heroThwartDice, heroesAt, moveCost,
  moveTargets, onlineEngines, orderCost, moveRange,
} from '../core/engine';
import type {
  Action, FightTarget, GambitId, GameEvent, GameState, HeroId, HeroState, LocId, OrderAction, OrderId, Seat,
} from '../core/types';
import { createBoard, type BoardView, type Highlight } from './board';
import { frontDoor, incoming } from './door';
import { me } from './me';
import { allStones, stone, stoneKinds } from './stones';
import { banner, setSound, sfx, showRoll, skipAnimations, toast, unlockAudio, type Speed } from './fx';

// ---------------------------------------------------------------- storage
const SAVE_KEY = 'ctd-save-v1';
const SETTINGS_KEY = 'ctd-settings-v1';
const SETUP_KEY = 'ctd-setup-v1';

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage can be unavailable; the game still works */
  }
}
function load<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function drop(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

interface Settings {
  sound: boolean;
  speed: Speed;
  reduceMotion: boolean;
}
type Difficulty = 'easy' | 'normal' | 'hard';
interface SetupChoice {
  heroes: HeroId[];
  seats: Record<HeroId, Seat>;
  doom: Seat;
  difficulty: Difficulty;
}
const CLOCK_FOR: Record<Difficulty, number> = { easy: DEFAULT_CONFIG.clockMax + 2, normal: DEFAULT_CONFIG.clockMax, hard: DEFAULT_CONFIG.clockMax - 2 };

function defaultSetup(): SetupChoice {
  const seats = {} as Record<HeroId, Seat>;
  for (const h of HERO_IDS) seats[h] = 'human';
  return { heroes: ['cap', 'iron', 'thor', 'hulk'], seats, doom: 'human', difficulty: 'normal' };
}

// ---------------------------------------------------------------- app state
type Pending =
  | { kind: 'none' }
  | { kind: 'move' }
  | { kind: 'fight' }
  | { kind: 'power' }
  | { kind: 'engines'; picks: LocId[] }
  | { kind: 'plot'; picks: { card: GambitId; loc: LocId }[]; card: number | null }
  | { kind: 'order'; order: OrderId; step: string; data: Record<string, unknown> };

const app = {
  screen: 'title' as 'title' | 'setup' | 'game' | 'party',
  s: null as GameState | null,
  view: null as GameState | null,
  pending: { kind: 'none' } as Pending,
  busy: false,
  aiRunning: false,
  settings: { sound: true, speed: 'normal', reduceMotion: false, ...(load<Settings>(SETTINGS_KEY) ?? {}) } as Settings,
  setup: load<SetupChoice>(SETUP_KEY) ?? defaultSetup(),
  privacy: 'none' as 'none' | 'cover' | 'plot' | 'handback',
  undo: null as GameState | null,
  lastSetup: null as SetupChoice | null,
  logOpen: false,
  gen: 0,
};
setSound(app.settings.sound);

// ---------------------------------------------------------------- DOM
const root = document.getElementById('app')!;
root.innerHTML = `
  <section id="screen-title" class="screen"></section>
  <section id="screen-setup" class="screen"></section>
  <section id="screen-party" class="screen" hidden></section>
  <section id="screen-game" class="screen">
    <header id="hud"></header>
    <main id="table">
      <div id="board-wrap"><div id="board-host"></div></div>
      <aside id="panel" aria-live="polite"></aside>
    </main>
  </section>
  <div id="dice" class="overlay"></div>
  <div id="banner" class="overlay"></div>
  <div id="toast" role="status"></div>
  <div id="modal" class="modal" hidden></div>
  <div id="cover" class="cover" hidden></div>`;
const $ = (id: string) => document.getElementById(id)!;
const elTitle = $('screen-title');
const elSetup = $('screen-setup');
const elParty = $('screen-party');
const elGame = $('screen-game');
const elHud = $('hud');
const elPanel = $('panel');
const elDice = $('dice');
const elBanner = $('banner');
const elToast = $('toast');
const elModal = $('modal');
const elCover = $('cover');
const board: BoardView = createBoard($('board-host'), onBoardTap);

installMusic();
const party = partyUI(elParty,{
  title:()=>show('title'), dialog:openModal, close:closeModal, speed:()=>app.settings.speed,
  reduce:()=>app.settings.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  say, enter:()=>{ if (app.screen !== 'party') show('party'); },
});
function say(msg: string) {
  toast(elToast, msg);
}
const door = frontDoor({
  menu: () => show('title'),
  say,
  reduce: () => app.settings.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
});
// On a phone the board and the buttons are stacked, so bring the right one into view.
const stacked = window.matchMedia('(max-aspect-ratio: 1/1), (max-width: 820px)');
function focusBoard() {
  if (stacked.matches) requestAnimationFrame(() => $('board-wrap').scrollIntoView({ behavior: app.settings.reduceMotion ? 'auto' : 'smooth', block: 'start' }));
}
function focusPanel() {
  if (stacked.matches) requestAnimationFrame(() => elPanel.scrollIntoView({ behavior: app.settings.reduceMotion ? 'auto' : 'smooth', block: 'start' }));
}
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
function attr(a: unknown): string {
  return esc(JSON.stringify(a));
}
const LN = (l: LocId) => LOCATIONS[l].name;
const ORDER_ICON: Record<OrderId, string> = {
  bots: '<path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="5" y="6.6" width="6" height="2.6" rx="1" fill="currentColor"/>',
  deploy: '<path d="M8 1.5 14 5v6l-6 3.5L2 11V5z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 5v6M5 8h6" stroke="currentColor" stroke-width="1.8"/>',
  seize: '<rect x="1.3" y="5" width="7.6" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="7.1" y="5" width="7.6" height="6" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  strike: '<path d="M8 1 9.8 5.6 15 6.2 11 9.4 12.3 14.6 8 11.8 3.7 14.6 5 9.4 1 6.2 6.2 5.6z" fill="currentColor"/>',
  sorcery: '<path d="M8 1c.6 3.4 3.6 6.4 7 7-3.4.6-6.4 3.6-7 7-.6-3.4-3.6-6.4-7-7 3.4-.6 6.4-3.6 7-7z" fill="currentColor"/>',
  fortify: '<path d="M8 1.5 14 4v4c0 3.4-2.6 5.8-6 6.8C4.6 13.8 2 11.4 2 8V4z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 8.2 7.3 10 10.8 6.3" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  accelerate: '<path d="M1.5 3.5 7.5 8l-6 4.5zM8 3.5 14 8l-6 4.5z" fill="currentColor"/>',
};
const oIcon = (o: OrderId) => `<svg viewBox="0 0 16 16" class="oi" aria-hidden="true">${ORDER_ICON[o]}</svg>`;
const ICON_EYE_OFF = '<svg viewBox="0 0 48 48" class="cover-ic" aria-hidden="true"><path d="M4 24s7.5-13 20-13 20 13 20 13-7.5 13-20 13S4 24 4 24z" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="24" cy="24" r="6" fill="currentColor"/><path d="M8 40 40 8" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 48 48" class="cover-ic" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M14 25l7 7 13-15" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HN = (h: HeroId) => HEROES[h].name;

// An iPhone only takes a touch as permission to make sound once the finger lifts.
for (const event of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'])
  document.addEventListener(event, () => unlockAudio(), { capture: true, passive: true });
for (const ov of [elDice, elBanner]) ov.addEventListener('click', () => skipAnimations());

// ---------------------------------------------------------------- screens
function show(screen: 'title' | 'setup' | 'game' | 'party') {
  app.screen = screen;
  elTitle.hidden = screen !== 'title';
  elSetup.hidden = screen !== 'setup';
  elGame.hidden = screen !== 'game';
  elParty.hidden = screen !== 'party';
  window.scrollTo(0,0);
  document.body.dataset.screen = screen;
  if (screen === 'title') renderTitle();
  if (screen === 'setup') renderSetup();
  if (screen === 'game') renderGame();
}

function renderTitle() {
  const saved = load<GameState>(SAVE_KEY);
  const canContinue = !!saved && saved.version === 1 && saved.phase !== 'gameOver';
  const quick = savedParty();
  const mine = me();
  elTitle.innerHTML = `
    ${sparks()}
    <div class="title-tools">${musicButton()}<button class="p-plain" data-t="settings" aria-label="Settings">${icon('settings')}</button></div>
    <div class="title-card">
      <h1 class="movie-title" aria-label="Countdown to Doom">
        <span>COUNTDOWN</span><em>TO</em><strong>DOOM</strong>
      </h1>
      <p class="motto">He stole three Infinity Stones. You have until midnight.</p>
      <div class="mode-list">
        ${quick?`<button class="resume" data-t="party-continue">${icon('play')} Resume Party · Round ${Math.floor(quick.turn/quick.players.length)+1}</button>`:''}
        ${canContinue ? `<button class="resume" data-t="continue">${icon('play')} Resume Classic · Round ${saved!.round}</button>` : ''}
        <button data-t="phones" class="mode primary">${icon('crew')}<span><strong>Play on your phones</strong><small>2–6 players &nbsp;·&nbsp; QR or code</small></span>${icon('right')}</button>
        <button data-t="party" class="mode">${icon('play')}<span><strong>Share one screen</strong><small>2–6 players &nbsp;·&nbsp; Pass and play</small></span>${icon('right')}</button>
        <div class="mode-pair">
          <button data-t="callup" class="mode dare">${icon('bolt')}<span><strong>Challenge a friend</strong><small>Send them a personal link</small></span></button>
          <button data-t="solo" class="mode">${icon('time')}<span><strong>60-second solo</strong><small>${mine.best ? `Your best: ${mine.best.toLocaleString('en')}` : 'One thumb'}</small></span></button>
        </div>
      </div>
      <div class="title-links">
        <button data-t="practice">${icon('dice')} Learn in 5 taps</button>
        <button data-t="rules">${icon('help')} Rules</button>
        <button data-t="new">${icon('classic')} Classic</button>
      </div>
    </div>
    <p class="fan-note">${esc(NAMES.fanNote)}</p>`;
}

elTitle.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('[data-t]');
  if (!b) return;
  sfx('click');
  const t = b.getAttribute('data-t');
  if (t === 'callup') return door.callUp();
  if (t === 'solo') return door.solo();
  if (t === 'phones') {
    show('party');
    return party.phones();
  }
  if (t === 'party'||t === 'party-continue'){
    show('party');
    return party.open(t==='party-continue');
  }
  if (t === 'continue') {
    const saved = load<GameState>(SAVE_KEY);
    if (saved) startFromState(saved);
  } else if (t === 'new') show('setup');
  else if (t === 'rules') openModal(guide+'<button class="btn" data-m="rules">Classic rules →</button>');
  else if (t === 'settings') openSettings();
  else if (t === 'practice') party.practice();
});

function renderSetup() {
  const st = app.setup;
  const n = st.heroes.length;
  const ok = n === 4 || n === 5;
  elSetup.innerHTML = `
    <div class="setup">
      <div class="setup-head">
        <button class="btn ghost small" data-s="back">← Back</button>
        <h2>Classic</h2>
        <button class="btn small" data-s="demo">AI demo</button>
      </div>
      <p class="muted">The full board game on one shared screen. One of you can play Doom. He has three stolen Infinity Stones: take two, then take him down before midnight.</p>
      <h3>1 · Pick 4 or 5 heroes <span class="count ${ok ? 'ok' : ''}">${n} picked</span></h3>
      <div class="hero-pick">
        ${HERO_IDS.map((id) => {
          const d = HEROES[id];
          const on = st.heroes.includes(id);
          return `<div class="pick-card ${on ? 'on' : ''}" style="${art(id)}" data-s="toggle" data-hero="${id}" role="button" tabindex="0" aria-pressed="${on}">
            <div class="pick-top"><span class="portrait power-tile"></span>
              <div><div class="pick-name">${d.name}</div><div class="pick-role">${d.role}</div></div>
              <span class="pick-check">${on ? '✓' : ''}</span></div>
            <div class="pick-stats"><span>Health ${d.hp}</span><span>Fight ${d.fight}</span><span>Grab ${d.thwart}</span></div>
            <div class="pick-power"><b>${d.power.name}</b> · ${d.passives.map((p) => p.name).join(' · ')}</div>
            <div class="pick-ult">Levels up to <b>${esc(d.levels[1].title)}</b></div>
            ${on ? `<div class="seat-toggle ${st.seats[id] === 'ai' ? 'ai' : ''}" data-s="seat" data-hero="${id}" role="button" tabindex="0">${st.seats[id] === 'ai' ? 'AI plays this hero' : 'A player'} <small>· tap to switch</small></div>` : ''}
          </div>`;
        }).join('')}
      </div>
      <h3>2 · Who plays Doctor Doom?</h3>
      <div class="seg" role="radiogroup">
        <button class="seg-b ${st.doom === 'human' ? 'on' : ''}" data-s="doom" data-v="human">A player (the classic)</button>
        <button class="seg-b ${st.doom === 'ai' ? 'on' : ''}" data-s="doom" data-v="ai">AI Doom (co-op)</button>
      </div>
      <h3>3 · How far off is midnight?</h3>
      <div class="seg" role="radiogroup">
        <button class="seg-b ${st.difficulty === 'easy' ? 'on' : ''}" data-s="diff" data-v="easy">${CLOCK_FOR.easy} · easier for heroes</button>
        <button class="seg-b ${st.difficulty === 'normal' ? 'on' : ''}" data-s="diff" data-v="normal">${CLOCK_FOR.normal} · standard</button>
        <button class="seg-b ${st.difficulty === 'hard' ? 'on' : ''}" data-s="diff" data-v="hard">${CLOCK_FOR.hard} · harder for heroes</button>
      </div>
      <p class="hint">Play on one shared screen: a tablet, laptop or TV in the middle of the table. Doom's secret plans get a "heroes, look away" screen.</p>
      <div class="setup-go"><button class="btn primary big" data-s="start" ${ok ? '' : 'disabled'}>Start the countdown</button></div>
    </div>`;
}

elSetup.addEventListener('keydown',e=>{
  const t=e.target as HTMLElement;
  if((e.key==='Enter'||e.key===' ')&&t.matches('[role="button"]')) {e.preventDefault();t.click();}
});
elSetup.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('[data-s]');
  if (!b) return;
  sfx('click');
  const t = b.getAttribute('data-s');
  const st = app.setup;
  if (t === 'back') return show('title');
  if (t === 'demo') {
    const seats = {} as Record<HeroId, Seat>;
    for (const h of HERO_IDS) seats[h] = 'ai';
    return startNewGame({ heroes: ['cap', 'iron', 'thor', 'hulk', 'widow'], seats, doom: 'ai', difficulty: 'normal' });
  }
  if (t === 'seat') {
    e.stopPropagation();
    const id = b.getAttribute('data-hero') as HeroId;
    st.seats[id] = st.seats[id] === 'ai' ? 'human' : 'ai';
  } else if (t === 'toggle') {
    const id = b.getAttribute('data-hero') as HeroId;
    if (st.heroes.includes(id)) st.heroes = st.heroes.filter((x) => x !== id);
    else if (st.heroes.length < 5) st.heroes = [...st.heroes, id];
    else say('Five heroes at most. Untick one first.');
  } else if (t === 'doom') st.doom = b.getAttribute('data-v') as Seat;
  else if (t === 'diff') st.difficulty = b.getAttribute('data-v') as Difficulty;
  else if (t === 'start') {
    store(SETUP_KEY, st);
    // keep the team in the order of the roster for a tidy board
    st.heroes = HERO_IDS.filter((h) => st.heroes.includes(h));
    return startNewGame(st);
  }
  store(SETUP_KEY, st);
  renderSetup();
});

/** Why everyone's fighting, before anybody has to choose anything. The computer waits until it's been read. */
let read = Promise.resolve();
let doneReading = () => {};
function openStory(s: GameState) {
  read = new Promise((go) => (doneReading = go));
  const heroes = anyHumanHero(s);
  const doom = s.seats.doom === 'human';
  const both = heroes && doom;
  openModal(`<div class="story-card">${allStones()}
    <h2>Doom stole three Infinity Stones</h2>
    <p>At midnight he’ll use them, and nobody gets a tomorrow.</p>
    <div class="sides">
      ${heroes ? `<p class="for-heroes"><b>${both ? 'Heroes' : 'You’re the Avengers'}</b>The stones hold up his shield. Take any two and it falls. Then you can hurt him.</p>` : ''}
      ${doom ? `<p class="for-doom"><b>${both ? 'Doom' : 'You’re Doom'}</b>Guard your stones, set traps and slow them down. If the clock runs out, you win.</p>` : ''}
    </div>
    <button class="btn primary" data-m="close">Start</button></div>`);
}

function startNewGame(st: SetupChoice) {
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const s = createGame({
    seed,
    heroes: st.heroes,
    seats: { doom: st.doom, heroes: Object.fromEntries(st.heroes.map((h) => [h, st.seats[h] ?? 'human'])) },
    clockMax: CLOCK_FOR[st.difficulty],
  });
  if (!isDemo(s)) openStory(s);
  startFromState(s);
}

function startFromState(s: GameState) {
  // Resume and rematch must keep this table's seats, even after watching a demo.
  const difficulty = (Object.keys(CLOCK_FOR) as Difficulty[]).find(k => CLOCK_FOR[k] === s.clockMax);
  app.lastSetup = {
    heroes: s.heroes.map(h => h.id),
    seats: { ...defaultSetup().seats, ...s.seats.heroes },
    doom: s.seats.doom,
    difficulty: difficulty ?? 'normal',
  };
  app.gen++;
  app.s = s;
  app.view = null;
  app.pending = { kind: 'none' };
  app.privacy = 'none';
  app.undo = null;
  app.busy = false;
  app.aiRunning = false;
  save();
  show('game');
  afterStateChange();
}

function isDemo(s: GameState) {
  return s.seats.doom === 'ai' && s.heroes.every((h) => heroSeat(s, h.id) === 'ai');
}
function save() {
  const s = app.s;
  if (!s || isDemo(s)) return; // watching the AI never overwrites a real saved game
  if (s.phase === 'gameOver') drop(SAVE_KEY);
  else store(SAVE_KEY, s);
}

// ---------------------------------------------------------------- seats
function heroSeat(s: GameState, h: HeroId): Seat {
  return s.seats.heroes[h] ?? 'human';
}
function anyHumanHero(s: GameState) {
  return s.heroes.some((h) => heroSeat(s, h.id) === 'human');
}
function isAITurn(s: GameState): boolean {
  switch (s.phase) {
    case 'setupEngines':
    case 'plot':
    case 'doomTurn':
      return s.seats.doom === 'ai';
    case 'chooseHero':
      return s.heroes.filter((h) => !h.acted).every((h) => heroSeat(s, h.id) === 'ai');
    case 'heroTurn':
      return heroSeat(s, s.turn!.hero) === 'ai';
    default:
      return false;
  }
}
function aiDelay() {
  return app.settings.speed === 'normal' ? 650 : app.settings.speed === 'fast' ? 220 : 30;
}
function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------- acting
async function act(a: Action) {
  const s = app.s;
  if (!s || app.busy || app.aiRunning) return;
  const err = checkAction(s, a);
  if (err) {
    say(err);
    return;
  }
  sfx('click');
  const gen = app.gen;
  const prev = cloneState(s);
  const ev = applyAction(s, a);
  // a plain move (no Gambit sprung, no dice) can be taken back
  app.undo = a.type === 'move' && s.phase === 'heroTurn' && !ev.some((e) => e.k === 'gambit' || e.k === 'roll') ? prev : null;
  const wasBoardPick = app.pending.kind === 'move';
  app.pending = { kind: 'none' };
  save();
  await playEvents(prev, ev);
  if (gen !== app.gen) return;
  afterStateChange();
  if (wasBoardPick) focusPanel();
}

async function runAI() {
  if (app.aiRunning) return;
  const gen = app.gen;
  app.aiRunning = true;
  try {
    while (app.s && app.s.phase !== 'gameOver' && app.gen === gen && isAITurn(app.s)) {
      renderGame();
      await read;
      await sleep(aiDelay());
      if (!app.s || app.gen !== gen || !isAITurn(app.s)) break;
      const s = app.s;
      const prev = cloneState(s);
      const a = aiChooseAction(s);
      const ev = applyAction(s, a);
      app.undo = null;
      save();
      await playEvents(prev, ev);
    }
  } finally {
    if (app.gen === gen) app.aiRunning = false;
  }
  if (app.gen === gen) afterStateChange(true);
}

function afterStateChange(fromAI = false) {
  const s = app.s;
  if (!s || app.screen !== 'game') return;
  if (s.phase === 'gameOver') {
    renderGame();
    return;
  }
  if (s.phase === 'setupEngines' && s.seats.doom === 'human' && app.pending.kind !== 'engines') {
    app.pending = { kind: 'engines', picks: [] };
    focusBoard();
  }
  if (s.phase === 'plot' && s.seats.doom === 'human') {
    if (!s.doom.hand.length) {
      // nothing to plot: skip without exposing anything
      const prev = cloneState(s);
      const ev = applyAction(s, { type: 'plot', placements: [] });
      save();
      void playEvents(prev, ev).then(() => afterStateChange());
      return;
    }
    if (app.privacy === 'none') app.privacy = anyHumanHero(s) ? 'cover' : 'plot';
    if (app.privacy === 'plot' && app.pending.kind !== 'plot') app.pending = { kind: 'plot', picks: [], card: null };
  }
  renderGame();
  if (!fromAI || isAITurn(s)) void runAI();
}

// ---------------------------------------------------------------- event playback
function applyToDisplay(d: GameState, e: GameEvent) {
  switch (e.k) {
    case 'move':
      heroById(d, e.hero).loc = e.to;
      break;
    case 'doomMove':
      d.doom.loc = e.to;
      break;
    case 'heroDamage':
      heroById(d, e.hero).hp = Math.max(1, e.hp);
      break;
    case 'heroHeal':
      heroById(d, e.hero).hp = e.hp;
      break;
    case 'ko': {
      const h = heroById(d, e.hero);
      h.hp = Math.ceil(h.maxHp / 2);
      break;
    }
    case 'doomDamage':
    case 'doomHeal':
      d.doom.hp = e.hp;
      break;
    case 'engineDamage':
    case 'engineRepair': {
      const en = d.engines.find((x) => x.id === e.engine);
      if (en) en.hp = e.hp;
      break;
    }
    case 'engineDestroyed': {
      const en = d.engines.find((x) => x.id === e.engine);
      if (en) en.destroyed = true;
      break;
    }
    case 'unbound':
      d.doom.unbound = true;
      break;
    case 'doomRise':
      d.doom.rise = e.tier;
      break;
    case 'xp':
      heroById(d, e.hero).xp = e.total;
      break;
    case 'levelUp': {
      const h = heroById(d, e.hero);
      h.level = e.level;
      h.maxHp += e.hpGain;
      h.hp = Math.min(h.maxHp, h.hp + e.hpGain + cfg().levelUpHeal);
      break;
    }
    case 'bots':
      d.bots[e.loc] = e.total;
      break;
    case 'botsMove':
      d.bots[e.to] += e.n;
      d.bots[e.from] = 0;
      break;
    case 'rescue':
    case 'capture':
      d.civilians[e.loc] = Math.max(0, d.civilians[e.loc] - e.n);
      break;
    case 'civilians':
      d.civilians[e.loc] = e.total;
      break;
    case 'resolve':
      d.resolve = e.total;
      break;
    case 'energy':
      d.doom.energy = e.total;
      break;
    case 'clock':
      d.clock = e.total;
      break;
    case 'gambitPlaced':
      d.gambits.push({ loc: e.loc, card: 'decoy' });
      break;
    case 'gambit':
      d.gambits = d.gambits.filter((g) => g.loc !== e.loc);
      break;
    case 'order': {
      d.doom.energy -= e.cost;
      d.doom.track = [...d.doom.track.filter((o) => o !== e.order), e.order];
      break;
    }
    case 'round':
      d.round = e.round;
      for (const h of d.heroes) h.acted = false;
      break;
    case 'turnEnd':
      heroById(d, e.hero).acted = true;
      d.turn = null;
      break;
    case 'turnStart':
      d.turn = { hero: e.hero, ap: cfg().heroAP, boost: 0, secondWindUsed: false, powerUsed: false, freeMoveUsed: false, ended: false };
      break;
  }
}

function heroLocIn(d: GameState, id: HeroId): LocId {
  return heroById(d, id).loc;
}

async function playEvents(prev: GameState, events: GameEvent[]) {
  const gen = app.gen;
  const d = cloneState(prev);
  app.view = d;
  app.busy = true;
  renderGame();
  const sp = app.settings.speed;
  const step = sp === 'normal' ? 380 : sp === 'fast' ? 150 : 0;
  for (const e of events) {
    if (app.gen !== gen) return;
    applyToDisplay(d, e);
    switch (e.k) {
      case 'roll': {
        renderView();
        const color = e.side === 'hero' ? Object.values(HEROES).find((h) => h.name === e.who)?.color : undefined;
        await showRoll(elDice, { ...e, color }, sp, app.settings.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        break;
      }
      case 'move':
      case 'doomMove':
      case 'botsMove':
        renderView();
        if (step) await sleep(step + 120);
        break;
      case 'heroDamage':
        renderView();
        if (e.amount > 0) {
          board.floatText(heroLocIn(d, e.hero), `−${e.amount}`, 'dmg');
          sfx('hit');
        } else if (e.blocked) board.floatText(heroLocIn(d, e.hero), 'BLOCKED', 'heal');
        if (step) await sleep(step);
        break;
      case 'heroHeal':
        renderView();
        board.floatText(heroLocIn(d, e.hero), `+${e.amount}`, 'heal');
        sfx('heal');
        break;
      case 'doomDamage':
        renderView();
        board.floatText(d.doom.loc, `−${e.amount}`, 'dmg-doom');
        board.pulse(d.doom.loc, 'hero');
        sfx('hit');
        if (step) await sleep(step);
        break;
      case 'doomHeal':
        renderView();
        board.floatText(d.doom.loc, `+${e.amount}`, 'heal-doom');
        break;
      case 'engineDamage': {
        renderView();
        const en = d.engines.find((x) => x.id === e.engine)!;
        board.floatText(en.loc, `−${e.amount}`, 'dmg-doom');
        sfx('hit');
        if (step) await sleep(step);
        break;
      }
      case 'engineRepair': {
        renderView();
        const en = d.engines.find((x) => x.id === e.engine)!;
        board.floatText(en.loc, `+${e.amount}`, 'heal-doom');
        break;
      }
      case 'engineDestroyed':
        renderView();
        board.pulse(e.loc, 'hero');
        sfx('boom');
        await banner(elBanner, `${stone(stoneKinds[e.engine])}${STONES[e.engine].toUpperCase()} TAKEN!`, `The clock slows down · +${cfg().engineResolve} Resolve`, 'hero', sp);
        break;
      case 'unbound':
        renderView();
        await cinematic(elBanner, 'break', 'His shield is down', 'Now you can hurt him. He’ll hit back harder, too.', sp);
        break;
      case 'ko':
        renderView();
        sfx('ko');
        await banner(elBanner, `${HN(e.hero).toUpperCase()} IS DOWN!`, `Back to Avengers Tower at half health · Doom Clock +${cfg().koClock}`, 'doom', sp, 1500);
        break;
      case 'gambit':
        renderView();
        board.pulse(e.loc, e.disarmed ? 'hero' : 'doom');
        sfx('gambit');
        await banner(elBanner, e.disarmed ? 'GAMBIT DISARMED' : `GAMBIT: ${GAMBITS[e.card].name.toUpperCase()}!`, e.disarmed ? `Black Widow finds a ${GAMBITS[e.card].name} and defuses it.` : GAMBITS[e.card].text, e.disarmed ? 'hero' : 'doom', sp, 1500);
        break;
      case 'round':
        renderView();
        sfx('round');
        await banner(elBanner, `ROUND ${e.round}`, `The Doom Clock ticks · Doom gains energy and plots`, 'neutral', sp, 900);
        break;
      case 'clock':
        renderView();
        if (e.delta > 0) {
          sfx('tick');
          elHud.querySelector('.clock')?.classList.add('bump');
        }
        if (step) await sleep(step / 2);
        break;
      case 'order':
        renderView();
        sfx('order');
        await banner(elBanner, `DOOM: ${ORDERS[e.order].name.toUpperCase()}`, `${ORDERS[e.order].text} (cost ${e.cost})`, 'doom', sp, 1100);
        break;
      case 'doomPass':
        say('Doom passes and saves his energy.');
        break;
      case 'xp':
        renderView();
        board.floatText(heroLocIn(d, e.hero), `+${e.delta} XP`, 'xp');
        break;
      case 'levelUp': {
        renderView();
        board.pulse(heroLocIn(d, e.hero), 'hero');
        const L = HEROES[e.hero].levels[e.level - 2];
        if (e.level === 3) await cinematic(elBanner,'ultimate',e.title,L.text,sp,e.hero);
        else {
          sfx('win');
          await banner(elBanner, `LEVEL UP: ${e.title.toUpperCase()}`, L.text, 'hero', sp, 1500);
        }
        break;
      }
      case 'doomRise':
        renderView();
        sfx('unbound');
        await banner(elBanner, 'DOOM RISES!', `The countdown feeds his power: +${cfg().doomRiseDice} die on his attacks and +${cfg().doomRiseIncome} energy every round.`, 'doom', sp, 1700);
        break;
      case 'power':
        renderView();
        await cinematic(elBanner,'power',HEROES[e.hero].power.name,HEROES[e.hero].name,sp,e.hero);
        break;
      case 'rescue':
        renderView();
        board.floatText(e.loc, `+${e.n} saved`, 'heal');
        sfx('rescue');
        break;
      case 'capture':
        renderView();
        board.floatText(e.loc, 'captured!', 'dmg');
        if (step) await sleep(step);
        break;
      case 'gameOver':
        renderView();
        elToast.classList.remove('show');
        await cinematic(elBanner, e.winner==='heroes'?'win':'loss',e.winner==='heroes'?'Doom falls':'Doomsday',
          e.winner==='heroes'?`Manhattan survives with ${d.clockMax-d.clock} ticks to spare.`:`Midnight. Doom still had ${d.doom.hp} HP.`,sp);
        break;
      default:
        break;
    }
  }
  if (app.gen !== gen) return;
  app.view = null;
  app.busy = false;
}

// ---------------------------------------------------------------- rendering
function current(): GameState {
  return (app.view ?? app.s)!;
}

function renderGame() {
  if (app.screen !== 'game' || !app.s) return;
  renderView();
  renderPanel();
  renderCover();
}

function renderView() {
  const d = current();
  elGame.classList.toggle('rift',d.doom.unbound);
  renderHud(d);
  board.update(d, highlight());
}

function highlight(): Highlight {
  const s = app.s!;
  const none: Highlight = { selectable: [], selected: [], tone: 'neutral', showEngineSites: false };
  if (app.busy || app.view) return none;
  const p = app.pending;
  if (p.kind === 'engines') return { selectable: ENGINE_SITES.filter((l) => !p.picks.includes(l)), selected: p.picks, tone: 'doom', showEngineSites: true };
  if (p.kind === 'plot' && app.privacy === 'plot') {
    const sel = p.card === null ? [] : plotTargets(s, p);
    return { selectable: sel, selected: p.picks.map((x) => x.loc), tone: 'doom', showEngineSites: false, revealGambits: true };
  }
  if (s.phase === 'heroTurn' && heroSeat(s, s.turn!.hero) === 'human') {
    const h = heroById(s, s.turn!.hero);
    if (p.kind === 'move') return { ...none, selectable: moveTargets(s, h).filter((l) => !checkAction(s, { type: 'move', to: l })), tone: 'hero' };
    if (p.kind === 'fight') return { ...none, selectable: Array.from(new Set(fightOptions(s, h).map((o) => o.loc!))), tone: 'hero' };
    if (p.kind === 'power') return { ...none, selectable: Array.from(new Set(powerOptions(s, h).filter((o) => o.loc).map((o) => o.loc!))), tone: 'hero' };
  }
  if (p.kind === 'order') return { ...none, selectable: orderStepLocs(s, p), selected: orderSelectedLocs(p), tone: 'doom' };
  return none;
}

function renderHud(d: GameState) {
  const max = d.clockMax;
  const segs: string[] = [];
  const cx = 34;
  const cy = 34;
  const r = 27;
  for (let i = 0; i < max; i++) {
    const a0 = (-90 + (360 / max) * i + 1.5) * (Math.PI / 180);
    const a1 = (-90 + (360 / max) * (i + 1) - 1.5) * (Math.PI / 180);
    const on = i < d.clock;
    const late = i >= max - 5;
    segs.push(`<path d="M${(cx + Math.cos(a0) * r).toFixed(2)} ${(cy + Math.sin(a0) * r).toFixed(2)} A${r} ${r} 0 0 1 ${(cx + Math.cos(a1) * r).toFixed(2)} ${(cy + Math.sin(a1) * r).toFixed(2)}" class="seg ${on ? 'on' : ''} ${late ? 'late' : ''}"/>`);
  }
  const hand = (-90 + (360 / max) * d.clock) * (Math.PI / 180);
  const online = d.engines.filter((e) => !e.destroyed).length;
  const tick = d.engines.length ? cfg().clockBase + online * cfg().clockPerEngine : 0;
  const danger = d.clock >= max - 5;
  const doomPct = (100 * d.doom.hp) / d.doom.maxHp;
  elHud.innerHTML = `
    <div class="hud-block round"><div class="hud-k">Round</div><div class="hud-v">${Math.max(1, d.round)}</div></div>
    <div class="hud-block clock ${danger ? 'danger' : ''}" title="Doom wins when the clock reaches ${max}">
      <svg viewBox="0 0 68 68" class="dial">${segs.join('')}
        <line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(hand) * 19).toFixed(1)}" y2="${(cy + Math.sin(hand) * 19).toFixed(1)}" class="hand"/>
        <circle cx="${cx}" cy="${cy}" r="3.5" class="hub"/></svg>
      <div class="clock-text"><div class="hud-k">Doom Clock</div><div class="hud-v">${d.clock}<small>/${max}</small></div><div class="hud-sub">${d.engines.length ? `+${tick} each round` : 'starts next'}</div></div>
    </div>
    <div class="hud-block doom">
      <div class="doom-line"><span class="doom-name">Doctor Doom</span>
        <span class="chip ${d.doom.unbound ? 'unbound' : 'field'}">${d.doom.unbound ? 'Shield down: hit him' : d.engines.length ? `Shield up · take ${online - 1} stone${online === 2 ? '' : 's'}` : 'Placing his stones…'}</span></div>
      <div class="bar doom-bar"><div style="width:${doomPct}%"></div><span>${d.doom.hp}/${d.doom.maxHp}</span></div>
      <div class="doom-energy"><b>${d.doom.energy}</b> energy · ${d.doom.rise ? `<b class="risen">Risen ${d.doom.rise}/${cfg().doomRiseAt.length}</b>` : `Stronger at ${cfg().doomRiseAt[0]}`}</div>
    </div>
    <div class="hud-block resolve" title="Team Resolve: earned by rescuing people and taking stones, spent on powers and boosts"><div class="hud-k">Resolve</div><div class="hud-v">★ ${d.resolve}</div></div>
    <button class="hud-menu btn ghost" data-a="menu" aria-label="Menu">☰</button>`;
}

function apDots(n: number, max: number) {
  let s = '';
  for (let i = 0; i < Math.max(n, max); i++) s += `<span class="ap ${i < n ? 'on' : ''}"></span>`;
  return s;
}

function xpLine(h: HeroState): string {
  const next = xpToNext(h);
  if (next === null) return `<span class="lvl l3">Lv 3</span> ${esc(levelTitle(h))}`;
  const prev = h.level === 1 ? 0 : cfg().xpLevels[0];
  const pct = Math.max(0, Math.min(100, (100 * (h.xp - prev)) / (next - prev)));
  return `<span class="lvl l${h.level}">Lv ${h.level}</span> <span class="xpbar" title="XP ${h.xp}/${next}"><span style="width:${pct}%"></span></span> <small>${h.xp}/${next} XP → ${esc(HEROES[h.id].levels[h.level - 1].title)}</small>`;
}

function heroStrip(s: GameState): string {
  return `<div class="strip">${s.heroes
    .map((h) => {
      const d = HEROES[h.id];
      const pct = (100 * h.hp) / h.maxHp;
      const active = s.turn?.hero === h.id;
      return `<button class="mini ${h.acted ? 'acted' : ''} ${active ? 'active' : ''}" data-a="hero-card" data-hero="${h.id}" style="--hc:${d.color}">
        <span class="token sm" style="background:${d.color}">${d.initials}</span>
        <span class="mini-body"><span class="mini-name">${esc(levelTitle(h))}${heroSeat(s, h.id) === 'ai' ? ' <i>AI</i>' : ''}</span>
        <span class="bar hp"><span style="width:${pct}%"></span></span>
        <span class="mini-meta"><span class="lvl l${h.level}">Lv ${h.level}</span> ${h.hp}/${h.maxHp} · ${LN(h.loc)}${h.acted ? ' · done' : ''}</span></span></button>`;
    })
    .join('')}</div>`;
}

function trackStrip(s: GameState, interactive: boolean): string {
  return `<div class="track ${interactive ? 'interactive' : ''}">${s.doom.track
    .map((o, i) => {
      const cost = i + 1;
      const afford = s.doom.energy >= cost;
      return `<button class="order ${afford ? 'afford' : ''}" ${interactive ? `data-a="order" data-order="${o}"` : `data-a="order-info" data-order="${o}"`} title="${esc(ORDERS[o].text)}">
        <span class="cost">${cost}</span><span class="og">${oIcon(o)}</span><span class="oname">${ORDERS[o].name}</span></button>`;
    })
    .join('')}</div>`;
}

function logBlock(s: GameState): string {
  const lines = s.log.slice(app.logOpen ? -60 : -5).reverse();
  return `<div class="log ${app.logOpen ? 'open' : ''}"><button class="log-head" data-a="log">${app.logOpen ? '▾' : '▸'} Game log</button>
    <ol>${lines.map((l) => `<li class="${l.side}">${esc(l.text)}</li>`).join('')}</ol></div>`;
}

function renderPanel() {
  const s = current(); // Do not leak a roll, level-up or winner before playback.
  let main = '';
  if (s.phase === 'gameOver') main = resultsPanel(s);
  else if (app.busy || app.aiRunning) main = watchingPanel(s);
  else if (s.phase === 'setupEngines') main = s.seats.doom === 'human' ? enginePanel(s) : watchingPanel(s);
  else if (s.phase === 'plot') main = s.seats.doom === 'human' && app.privacy === 'plot' ? plotPanel(s) : watchingPanel(s, 'Doom is plotting in secret…');
  else if (s.phase === 'chooseHero') main = choosePanel(s);
  else if (s.phase === 'heroTurn') main = heroSeat(s, s.turn!.hero) === 'human' ? heroPanel(s) : watchingPanel(s);
  else if (s.phase === 'doomTurn') main = s.seats.doom === 'human' ? doomPanel(s) : watchingPanel(s);
  const showTrack = !(s.phase === 'doomTurn' && s.seats.doom === 'human' && !app.busy) && s.phase !== 'gameOver';
  elPanel.innerHTML = `<div class="panel-main">${main}</div>
    ${heroStrip(current())}
    ${showTrack ? `<div class="sub-h">Doom's orders <small>cost = slot · used orders slide to the end</small></div>${trackStrip(current(), false)}` : ''}
    ${logBlock(s)}`;
}

function watchingPanel(s: GameState, text?: string): string {
  const d = current();
  let who = text ?? '';
  if (!who) {
    if (d.phase === 'heroTurn' && d.turn) who = `${HN(d.turn.hero)} is acting…`;
    else if (d.phase === 'doomTurn' || d.phase === 'plot' || d.phase === 'setupEngines') who = 'Doom is scheming…';
    else if (d.phase === 'chooseHero') who = 'The heroes are choosing…';
    else who = '…';
  }
  const tone = d.phase === 'heroTurn' ? 'hero' : 'doom';
  return `<div class="turn-banner ${tone}">${esc(who)}</div><p class="muted center">Tap the dice or banners to skip ahead.</p>`;
}

const stoneAt = (s: GameState, loc: LocId) => STONES[engineAt(s, loc)?.id ?? 0];
function enginePanel(s: GameState): string {
  const p = app.pending.kind === 'engines' ? app.pending : { kind: 'engines' as const, picks: [] as LocId[] };
  return `<div class="turn-banner doom">DOOM: PLACE YOUR STONES</div>
    <p>Tap <b>3</b> of the glowing places, one for each stone. The heroes will come for them. If they take two, your shield falls. Every stone you keep also speeds up the clock.</p>
    <div class="stone-slots">${stoneKinds.map((k, i) => `<div class="${p.picks[i] ? 'set' : ''}">${stone(k)}<b>${STONES[i]}</b><small>${p.picks[i] ? LN(p.picks[i]) : i === p.picks.length ? 'Tap a place' : ' '}</small></div>`).join('')}</div>
    <div class="row">
      <button class="btn" data-a="eng-random">Random</button>
      <button class="btn" data-a="eng-clear" ${p.picks.length ? '' : 'disabled'}>Clear</button>
      <button class="btn doom-btn" data-a="eng-ok" ${p.picks.length === 3 ? '' : 'disabled'}>Done</button>
    </div>`;
}

function plotTargets(s: GameState, p: Extract<Pending, { kind: 'plot' }>): LocId[] {
  return LOC_IDS.filter((l) => l !== 'AT' && !heroesAt(s, l).length && !s.gambits.some((g) => g.loc === l) && !p.picks.some((x) => x.loc === l));
}

function plotPanel(s: GameState): string {
  const p = app.pending.kind === 'plot' ? app.pending : { kind: 'plot' as const, picks: [], card: null };
  const max = cfg().gambitPlacePerRound;
  const used = new Map<number, boolean>();
  // a card index is "used" if a pick consumed it
  const hand = s.doom.hand;
  const taken: number[] = [];
  for (const pk of p.picks) {
    const i = hand.findIndex((c, idx) => c === pk.card && !taken.includes(idx));
    if (i >= 0) taken.push(i);
  }
  taken.forEach((i) => used.set(i, true));
  return `<div class="turn-banner doom">DOOM: SET YOUR TRAPS</div>
    <p>Hide up to <b>${max}</b> traps on the map. A hero who walks into one sets it off. They can see where a trap is, but not what it does.</p>
    <div class="hand">${hand
      .map((c, i) => `<button class="gcard ${p.card === i ? 'on' : ''} ${used.get(i) ? 'used' : ''}" data-a="plot-card" data-i="${i}" ${used.get(i) || p.picks.length >= max ? 'disabled' : ''}>
        <b>${GAMBITS[c].name}</b><span>${GAMBITS[c].text}</span></button>`)
      .join('')}</div>
    ${p.card !== null ? `<p class="hint">Now tap a location on the map for <b>${GAMBITS[hand[p.card]].name}</b>.</p>` : ''}
    <div class="chips">${p.picks.map((x, i) => `<button class="chip doomchip" data-a="plot-remove" data-i="${i}">${GAMBITS[x.card].name} → ${LN(x.loc)} ✕</button>`).join('')}</div>
    <div class="row"><button class="btn doom-btn" data-a="plot-done">${p.picks.length ? 'Done' : 'No traps this round'}</button></div>`;
}

function choosePanel(s: GameState): string {
  const left = s.heroes.filter((h) => !h.acted);
  return `<div class="turn-banner hero">HEROES: WHO GOES NEXT?</div>
    <p class="muted">${s.round===1?'Fly to one of Doom’s stones, clear the Doombots guarding it, then grab it. Take two and his shield falls.':s.doom.unbound?'His shield is down. Get to Doom and hit him before midnight.':'Choose a fresh hero to take two actions. Doom responds after each turn.'}</p>
    <div class="choose">${left
      .map((h) => {
        const d = HEROES[h.id];
        return `<button class="choose-b" data-a="choose" data-hero="${h.id}" style="--hc:${d.color}">
          <span class="token" style="background:${d.color}">${d.initials}</span>
          <span><b>${d.name}</b>${heroSeat(s, h.id) === 'ai' ? ' <i class="ai">AI</i>' : ''}<br><small>Health ${h.hp}/${h.maxHp} · ${LN(h.loc)}</small></span></button>`;
      })
      .join('')}</div>`;
}

interface Opt {
  label: string;
  a: Action;
  loc?: LocId;
}

function fightOptions(s: GameState, h: HeroState): Opt[] {
  const out: Opt[] = [];
  const locs = h.id === 'iron' ? [h.loc, ...LOCATIONS[h.loc].adj] : [h.loc];
  for (const l of locs) {
    for (const target of ['bots', 'doom'] as const) {
      const a: Action = { type: 'fight', loc: l, target };
      if (!checkAction(s, a)) out.push({ label: target === 'bots' ? `${s.bots[l]} Doombot${s.bots[l] === 1 ? '' : 's'} at ${LN(l)}` : `DOOM at ${LN(l)}`, a, loc: l });
    }
  }
  return out;
}

function powerOptions(s: GameState, h: HeroState): Opt[] {
  const out: Opt[] = [];
  const tryAdd = (label: string, a: Action, loc?: LocId) => {
    if (!checkAction(s, a)) out.push({ label, a, loc });
  };
  const tl = (t: FightTarget, l: LocId) => (t === 'bots' ? `${s.bots[l]} Doombots at ${LN(l)}` : t === 'engine' ? `${stoneAt(s, l)} at ${LN(l)}` : `DOOM at ${LN(l)}`);
  switch (h.id) {
    case 'iron':
      for (const l of [h.loc, ...LOCATIONS[h.loc].adj]) for (const t of ['bots', 'engine', 'doom'] as FightTarget[]) tryAdd(tl(t, l), { type: 'power', loc: l, target: t }, l);
      break;
    case 'hulk':
      for (const t of ['bots', 'engine', 'doom'] as FightTarget[]) tryAdd(tl(t, h.loc), { type: 'power', loc: h.loc, target: t }, h.loc);
      break;
    case 'thor':
      tryAdd(`Blast the Doombots, then ${h.level===3?3:2} hits on the stone here`, { type: 'power', target: 'engine' }, h.loc);
      tryAdd(`Blast the Doombots, then ${h.level===3?3:2} damage to DOOM`, { type: 'power', target: 'doom' }, h.loc);
      tryAdd('Just blast the Doombots', { type: 'power' }, h.loc);
      break;
    case 'witch':
      s.doom.track.forEach((o, i) => tryAdd(`${ORDERS[o].name} (slot ${i + 1})`, { type: 'power', slot: i }));
      break;
    default:
      tryAdd(HEROES[h.id].power.name, { type: 'power' }, h.loc);
  }
  return out;
}

function btn(label: string, sub: string, actAttr: string, ok: string | null, extra = ''): string {
  return `<button class="act ${ok ? 'off' : ''} ${extra}" ${actAttr} ${ok ? `data-reason="${esc(ok)}"` : ''}><b>${label}</b><small>${sub}</small></button>`;
}

function heroPanel(s: GameState): string {
  const t = s.turn!;
  const h = heroById(s, t.hero);
  const d = HEROES[h.id];
  const c = cfg();
  const p = app.pending;
  const header = `<div class="hero-head" style="--hc:${d.color}">
      <span class="token big" style="background:${d.color}">${d.initials}</span>
      <div class="hh-body"><div class="hh-name">${esc(levelTitle(h).toUpperCase())}'S TURN</div>
        <div class="hh-meta">Health ${h.hp}/${h.maxHp} · at ${LN(h.loc)} · Resolve ★ ${s.resolve}</div>
        <div class="hh-xp">${xpLine(h)}</div>
        <div class="hh-ap">Actions ${apDots(t.ap, c.heroAP)}${t.boost ? ` <span class="chip herochip">+${t.boost} dice ready</span>` : ''}</div></div>
      <button class="info-b" data-a="hero-card" data-hero="${h.id}" aria-label="Hero card">i</button></div>`;

  if (p.kind === 'move') {
    const targets = moveTargets(s, h).filter((l) => !checkAction(s, { type: 'move', to: l }));
    return `${header}<div class="pick-h">Move where? <small>${h.loc === 'AT' ? 'Quinjet: anywhere' : `up to ${moveRange(h)} spaces`} · tap the map</small></div>
      <div class="opts">${targets.map((l) => `<button class="opt" data-a="do" data-act="${attr({ type: 'move', to: l })}">${LN(l)}${s.gambits.some((g) => g.loc === l) ? ' <span class="warn">? Trap</span>' : ''}</button>`).join('')}</div>
      <button class="btn ghost" data-a="cancel">Cancel</button>`;
  }
  if (p.kind === 'fight') {
    const opts = fightOptions(s, h);
    return `${header}<div class="pick-h">Fight what? <small>${heroFightDice(s, h)} dice</small></div>
      <div class="opts">${opts.map((o) => `<button class="opt" data-a="do" data-act="${attr(o.a)}">${o.label}</button>`).join('')}</div>
      <button class="btn ghost" data-a="cancel">Cancel</button>`;
  }
  if (p.kind === 'power') {
    const opts = powerOptions(s, h);
    const dice = heroPowerDice(s, h);
    return `${header}<div class="pick-h">${d.power.name} <small>${dice ? dice + ' dice · ' : ''}1 action + ${c.powerResolveCost} Resolve</small></div>
      <p class="muted">${d.power.text}</p>
      <div class="opts">${opts.map((o) => `<button class="opt" data-a="do" data-act="${attr(o.a)}">${o.label}</button>`).join('')}</div>
      <button class="btn ghost" data-a="cancel">Cancel</button>`;
  }

  const moveOk = moveTargets(s, h).some((l) => !checkAction(s, { type: 'move', to: l }));
  const fights = fightOptions(s, h);
  const fightWhy = fights.length ? null : checkAction(s, { type: 'fight', loc: h.loc, target: s.doom.loc === h.loc ? 'doom' : 'bots' }) ?? 'Nothing to fight in range.';
  const sab = checkAction(s, { type: 'sabotage' });
  const res = checkAction(s, { type: 'rescue' });
  const rec = checkAction(s, { type: 'recover' });
  const pows = powerOptions(s, h);
  const powWhy = t.powerUsed ? 'Power already used this turn.' : s.resolve < c.powerResolveCost ? `Powers cost ${c.powerResolveCost} Resolve. Rescue civilians to earn more.` : t.ap < 1 ? 'Not enough actions left.' : pows.length ? null : 'No target for your power here.';
  const boost = checkAction(s, { type: 'resolve', spend: 'boost' });
  const wind = checkAction(s, { type: 'resolve', spend: 'secondWind' });
  const asm = checkAction(s, { type: 'resolve', spend: 'assemble' });
  const eng = engineAt(s, h.loc);
  const mc = moveCost(s, h);
  return `${header}
    <div class="acts">
      ${btn('Move', h.loc === 'AT' ? 'Quinjet anywhere' : `up to ${moveRange(h)} spaces${mc === 0 ? ' · free' : ''}`, 'data-a="mode" data-mode="move"', moveOk ? null : t.ap < 1 ? 'No actions left.' : 'Nowhere to go.')}
      ${btn('Fight', `${heroFightDice(s, h)} dice${h.id === 'iron' ? ' · reach 1' : ''}`, 'data-a="mode" data-mode="fight"', fightWhy)}
      ${btn(eng ? 'Grab the stone' : 'Grab', eng ? `${heroThwartDice(s, h)} dice · ${eng.hp} hit${eng.hp === 1 ? '' : 's'} to go` : 'no stone here', `data-a="do" data-act="${attr({ type: 'sabotage' })}"`, sab)}
      ${btn('Rescue', s.civilians[h.loc] ? `save ${Math.min(c.rescuePerAction, s.civilians[h.loc])} · +Resolve` : 'no civilians here', `data-a="do" data-act="${attr({ type: 'rescue' })}"`, res)}
      ${btn('Recover', `+${h.loc === 'AT' ? c.recoverHealHQ : c.recoverHeal} health`, `data-a="do" data-act="${attr({ type: 'recover' })}"`, rec)}
      ${btn(d.power.name, `power · 1 action + ${c.powerResolveCost}★`, 'data-a="mode" data-mode="power"', powWhy, 'power')}
    </div>
    <div class="sub-h">Spend Resolve ★ ${s.resolve}</div>
    <div class="acts small">
      ${btn(`Boost`, `+${c.boostDice} dice next roll · ${c.boostCost}★`, `data-a="do" data-act="${attr({ type: 'resolve', spend: 'boost' })}"`, boost)}
      ${btn(`Second Wind`, `+1 action · ${c.secondWindCost}★`, `data-a="do" data-act="${attr({ type: 'resolve', spend: 'secondWind' })}"`, wind)}
      ${btn(`Assemble!`, `all heroes to you · ${c.assembleCost}★`, `data-a="do" data-act="${attr({ type: 'resolve', spend: 'assemble' })}"`, asm)}
    </div>
    <div class="row end-row">
      ${app.undo ? '<button class="btn ghost" data-a="undo">↶ Undo move</button>' : ''}
      <button class="btn ${t.ap === 0 ? 'primary pulse' : ''}" data-a="do" data-act="${attr({ type: 'endTurn' })}">End turn${t.ap > 0 ? ` (${t.ap} left)` : ''}</button>
    </div>`;
}

// ---------- Doom's order building
function orderStepLocs(s: GameState, p: Extract<Pending, { kind: 'order' }>): LocId[] {
  const d = s.doom;
  switch (p.order) {
    case 'bots':
      if (p.step === 'from') return LOC_IDS.filter((l) => s.bots[l] > 0);
      if (p.step === 'to') {
        const f = p.data.from as LocId;
        return [f, ...LOCATIONS[f].adj];
      }
      return [];
    case 'strike':
      if (p.step === 'to') return [d.loc, ...LOCATIONS[d.loc].adj];
      return [];
    case 'sorcery':
      if (p.step === 'teleport') return LOC_IDS.filter((l) => l !== d.loc);
      if (p.step === 'bolt') return Array.from(new Set(s.heroes.filter((h) => h.loc === d.loc || adjacent(d.loc, h.loc)).map((h) => h.loc)));
      return [];
    case 'deploy':
      return deployLocs(s);
    default:
      return [];
  }
}
function orderSelectedLocs(p: Extract<Pending, { kind: 'order' }>): LocId[] {
  const out: LocId[] = [];
  if (p.data.from) out.push(p.data.from as LocId);
  if (p.data.to) out.push(p.data.to as LocId);
  if (p.data.locs) out.push(...(p.data.locs as LocId[]));
  return out;
}
function deployLocs(s: GameState): LocId[] {
  return Array.from(new Set<LocId>([s.doom.loc, 'EMB', ...onlineEngines(s).map((e) => e.loc)]));
}

function doomPanel(s: GameState): string {
  const p = app.pending;
  const header = `<div class="turn-banner doom">DOOM ANSWERS <small>${s.doom.energy} energy · one order or pass</small></div>`;
  if (p.kind !== 'order') {
    const last = s.log.slice().reverse().find((l) => l.side === 'hero');
    return `${header}
      ${last ? `<p class="muted">Last: ${esc(last.text)}</p>` : ''}
      <div class="sub-h">Your orders <small>an order costs its slot; once used it slides to the end</small></div>
      ${trackStrip(s, true)}
      <div class="row"><button class="btn" data-a="pass">Pass (keep energy · max ${cfg().energyCap})</button></div>
      <p class="hint">Income next round: +${doomIncome(s)} energy. Clock ticks +${clockTickAmount(s)}.</p>`;
  }
  const o = ORDERS[p.order];
  const cost = orderCost(s, p.order);
  let body = '';
  const opt = (label: string, key: string, val: unknown, cls = '') => `<button class="opt ${cls}" data-a="ostep" data-key="${key}" data-val="${attr(val)}">${label}</button>`;
  const go = (a: OrderAction, label = 'Confirm') => {
    const err = checkAction(s, a);
    return `<button class="btn doom-btn" data-a="do" data-act="${attr(a)}" ${err ? `disabled title="${esc(err)}"` : ''}>${label}</button>${err ? `<p class="warn">${esc(err)}</p>` : ''}`;
  };
  switch (p.order) {
    case 'bots': {
      if (p.step === 'from') body = `<div class="pick-h">Which Doombots?</div><div class="opts">${LOC_IDS.filter((l) => s.bots[l] > 0).map((l) => opt(`${s.bots[l]} at ${LN(l)}`, 'from', l)).join('')}</div>`;
      else if (p.step === 'to') {
        const f = p.data.from as LocId;
        body = `<div class="pick-h">Move them? <small>1 step, together</small></div><div class="opts">${opt(`Stay at ${LN(f)}`, 'to', f)}${LOCATIONS[f].adj.map((l) => opt(`→ ${LN(l)}`, 'to', l)).join('')}</div>`;
      } else {
        const f = p.data.from as LocId;
        const to = p.data.to as LocId;
        const n = Math.min(s.bots[f] + (to !== f ? s.bots[to] : 0), cfg().botAttackDiceCap);
        const hs = heroesAt(s, to);
        body = `<div class="pick-h">Attack whom at ${LN(to)}? <small>${n} dice</small></div><div class="opts">${hs.map((h) => `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'bots', from: f, to, target: h.id })}">${HN(h.id)} (❤ ${h.hp})</button>`).join('')}
          ${to !== f ? `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'bots', from: f, to })}">No attack, just move</button>` : ''}</div>
          ${!hs.length && to === f ? '<p class="warn">No hero there. Move them or go back.</p>' : ''}`;
      }
      break;
    }
    case 'deploy': {
      const locs = (p.data.locs as LocId[]) ?? [];
      const max = Math.min(cfg().deployCount, botSupplyLeft(s));
      body = `<div class="pick-h">Place ${max} Doombots <small>tap places (repeats allowed) · ${botSupplyLeft(s)} left in supply</small></div>
        <div class="opts">${deployLocs(s).map((l) => opt(`${LN(l)} ${locs.filter((x) => x === l).length ? `<b>+${locs.filter((x) => x === l).length}</b>` : ''}`, 'add', l)).join('')}</div>
        <div class="row"><button class="btn ghost" data-a="ostep" data-key="clear" data-val="1">Clear</button>${go({ type: 'order', order: 'deploy', locs })}</div>`;
      break;
    }
    case 'seize': {
      const at = LOC_IDS.filter((l) => s.bots[l] > 0 && s.civilians[l] > 0);
      body = `<p>Capture 1 civilian at: <b>${at.map(LN).join(', ') || 'nowhere'}</b> (+${at.length * cfg().captureClock} Clock).</p>${go({ type: 'order', order: 'seize' })}`;
      break;
    }
    case 'strike': {
      if (p.step === 'to') body = `<div class="pick-h">Move Doom? <small>1 step</small></div><div class="opts">${[s.doom.loc, ...LOCATIONS[s.doom.loc].adj].map((l) => opt(l === s.doom.loc ? `Stay at ${LN(l)}` : `→ ${LN(l)}`, 'to', l)).join('')}</div>`;
      else {
        const to = p.data.to as LocId;
        const hs = heroesAt(s, to);
        body = `<div class="pick-h">Strike whom? <small>${doomAttackDice(s)} dice</small></div><div class="opts">${hs.map((h) => `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'strike', to, target: h.id })}">${HN(h.id)} (❤ ${h.hp})</button>`).join('')}
          ${to !== s.doom.loc ? `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'strike', to })}">Just move</button>` : ''}</div>${!hs.length && to === s.doom.loc ? '<p class="warn">No hero here.</p>' : ''}`;
      }
      break;
    }
    case 'sorcery': {
      if (p.step === 'mode') body = `<div class="opts">${opt(`Mystic Bolt · ${doomBoltDice(s)} dice at a hero here or adjacent`, 'mode', 'bolt')}${opt('Teleport anywhere', 'mode', 'teleport')}</div>`;
      else if (p.step === 'bolt') {
        const hs = s.heroes.filter((h) => h.loc === s.doom.loc || adjacent(s.doom.loc, h.loc));
        body = `<div class="pick-h">Bolt whom? <small>${doomBoltDice(s)} dice</small></div><div class="opts">${hs.map((h) => `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'sorcery', mode: 'bolt', target: h.id })}">${HN(h.id)} at ${LN(h.loc)} (❤ ${h.hp})</button>`).join('') || '<p class="warn">No hero in range.</p>'}</div>`;
      } else {
        body = `<div class="pick-h">Teleport where? <small>tap the map</small></div><div class="opts">${LOC_IDS.filter((l) => l !== s.doom.loc).map((l) => `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'sorcery', mode: 'teleport', to: l })}">${LN(l)}</button>`).join('')}</div>`;
      }
      break;
    }
    case 'fortify': {
      const dmg = onlineEngines(s).filter((e) => e.hp < e.maxHp);
      body = `<div class="opts">${dmg.map((e) => `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'fortify', mode: 'engine', engine: e.id })}">Tighten your grip on the ${STONES[e.id]} (${e.hp}/${e.maxHp})</button>`).join('')}
        ${s.doom.hp < s.doom.maxHp ? `<button class="opt" data-a="do" data-act="${attr({ type: 'order', order: 'fortify', mode: 'heal' })}">Heal Doom +${cfg().doomHeal} (${s.doom.hp}/${s.doom.maxHp})</button>` : ''}</div>
        ${!dmg.length && s.doom.hp >= s.doom.maxHp ? '<p class="warn">Nothing needs it.</p>' : ''}`;
      break;
    }
    case 'accelerate':
      body = `<p>Advance the Doom Clock by <b>${cfg().accelerateClock}</b> (${s.clock} → ${Math.min(s.clockMax, s.clock + cfg().accelerateClock)} of ${s.clockMax}).</p>${go({ type: 'order', order: 'accelerate' })}`;
      break;
  }
  return `${header}<div class="order-head"><span class="cost">${cost}</span>${oIcon(o.id)}<b>${o.name}</b></div><p class="muted">${o.text}</p>${body}
    <button class="btn ghost" data-a="cancel">← Back to your orders</button>`;
}

function resultsPanel(s: GameState): string {
  const heroesWon = s.winner === 'heroes';
  const mvp = [...s.heroes].sort((a, b) => b.dmgDoom + b.dmgEngines + b.rescued - (a.dmgDoom + a.dmgEngines + a.rescued))[0];
  const fav = Object.entries(s.stats.ordersUsed).sort((a, b) => b[1] - a[1])[0];
  return `<div class="turn-banner ${heroesWon ? 'hero' : 'doom'}">${heroesWon ? 'THE HEROES WIN' : 'DOOM WINS'}</div>
    <p>${esc(s.winReason)}</p>
    <table class="stats">
      <tr><td>Rounds played</td><td>${s.round}</td></tr>
      <tr><td>Doom Clock</td><td>${s.clock} / ${s.clockMax}</td></tr>
      <tr><td>Doom's health</td><td>${s.doom.hp} / ${s.doom.maxHp}</td></tr>
      <tr><td>Stones taken</td><td>${s.engines.filter((e) => e.destroyed).length} of 3</td></tr>
      <tr><td>Civilians rescued / captured</td><td>${s.stats.civiliansRescued} / ${s.stats.civiliansCaptured}</td></tr>
      <tr><td>Heroes knocked out</td><td>${s.heroes.reduce((a, h) => a + h.kos, 0)}</td></tr>
      <tr><td>Traps sprung / disarmed</td><td>${s.stats.gambitsTriggered} / ${s.stats.gambitsDisarmed}</td></tr>
      <tr><td>MVP hero</td><td>${HN(mvp.id)} <small>(${mvp.dmgDoom} to Doom, ${mvp.dmgEngines} on stones, ${mvp.rescued} saved)</small></td></tr>
      <tr><td>Doom's favourite order</td><td>${fav && fav[1] ? `${ORDERS[fav[0] as OrderId].name} ×${fav[1]}` : '—'}</td></tr>
    </table>
    <div class="row"><button class="btn primary" data-a="again">Play again</button><button class="btn" data-a="newsetup">New setup</button><button class="btn ghost" data-a="title">Title</button></div>`;
}

// ---------------------------------------------------------------- cover (privacy)
function renderCover() {
  const s = app.s;
  if (!s || app.busy) {
    elCover.hidden = true;
    return;
  }
  if (app.privacy === 'cover') {
    elCover.hidden = false;
    elCover.innerHTML = `<div class="cover-card">${ICON_EYE_OFF}<h2>HEROES, LOOK AWAY</h2>
      <p>Doom is about to set his traps.</p><button class="btn doom-btn big" data-c="reveal">I'm Doom: show my plans</button></div>`;
  } else if (app.privacy === 'handback') {
    elCover.hidden = false;
    elCover.innerHTML = `<div class="cover-card">${ICON_CHECK}<h2>PLANS LOCKED IN</h2>
      <p>Doom, hand the screen back. Heroes can look again.</p><button class="btn primary big" data-c="back">Heroes, continue</button></div>`;
  } else elCover.hidden = true;
}
elCover.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('[data-c]');
  if (!b) return;
  sfx('click');
  const c = b.getAttribute('data-c');
  if (c === 'reveal') {
    app.privacy = 'plot';
    app.pending = { kind: 'plot', picks: [], card: null };
  } else if (c === 'back') app.privacy = 'none';
  renderGame();
  void runAI();
});

// ---------------------------------------------------------------- input
function onBoardTap(loc: LocId) {
  const s = app.s;
  if (!s || app.busy || app.aiRunning) return;
  const p = app.pending;
  if (p.kind === 'engines') {
    if (!ENGINE_SITES.includes(loc)) return say(`You can’t keep a stone at ${LN(loc)}.`);
    p.picks = p.picks.includes(loc) ? p.picks.filter((x) => x !== loc) : p.picks.length < 3 ? [...p.picks, loc] : p.picks;
    sfx('click');
    renderGame();
    if (p.picks.length === 3) focusPanel();
    return;
  }
  if (p.kind === 'plot' && app.privacy === 'plot') {
    if (p.card === null) return say('Pick a trap first.');
    if (!plotTargets(s, p).includes(loc)) return say('Not there: no heroes, no Tower, one trap per place.');
    p.picks.push({ card: s.doom.hand[p.card], loc });
    p.card = null;
    sfx('click');
    renderGame();
    return focusPanel();
  }
  if (s.phase === 'heroTurn' && heroSeat(s, s.turn!.hero) === 'human') {
    const h = heroById(s, s.turn!.hero);
    if (p.kind === 'move') return void act({ type: 'move', to: loc });
    if (p.kind === 'fight') {
      const opts = fightOptions(s, h).filter((o) => o.loc === loc);
      if (opts.length === 1) return void act(opts[0].a);
      return say(opts.length ? 'Choose the target in the panel.' : 'Nothing to fight there.');
    }
    if (p.kind === 'power') {
      const opts = powerOptions(s, h).filter((o) => o.loc === loc);
      if (opts.length === 1) return void act(opts[0].a);
      return say(opts.length ? 'Choose the target in the panel.' : 'No target there.');
    }
  }
  if (p.kind === 'order' && s.phase === 'doomTurn') {
    const ok = orderStepLocs(s, p);
    if (!ok.includes(loc)) return say('Not a valid place for this order.');
    if (p.order === 'deploy') {
      const locs = (p.data.locs as LocId[]) ?? [];
      if (locs.length < Math.min(cfg().deployCount, botSupplyLeft(s))) p.data.locs = [...locs, loc];
      return renderGame();
    }
    if (p.order === 'sorcery' && p.step === 'teleport') return void act({ type: 'order', order: 'sorcery', mode: 'teleport', to: loc });
    if (p.order === 'sorcery' && p.step === 'bolt') {
      const hs = s.heroes.filter((h) => h.loc === loc);
      if (hs.length === 1) return void act({ type: 'order', order: 'sorcery', mode: 'bolt', target: hs[0].id });
      return say('Pick the hero in the panel.');
    }
    return orderStep(p.step === 'from' ? 'from' : 'to', loc);
  }
  // default: describe the location
  const parts: string[] = [];
  const e = s.engines.find((x) => x.loc === loc);
  if (e) parts.push(e.destroyed ? `the ${STONES[e.id]} was here` : `${STONES[e.id]}, ${e.hp} to go`);
  if (s.doom.loc === loc) parts.push('DOOM');
  if (s.bots[loc]) parts.push(`${s.bots[loc]} Doombot${s.bots[loc] > 1 ? 's' : ''}`);
  if (s.civilians[loc]) parts.push(`${s.civilians[loc]} civilian${s.civilians[loc] > 1 ? 's' : ''}`);
  if (s.gambits.some((g) => g.loc === loc)) parts.push('a hidden trap');
  const hs = heroesAt(s, loc).map((h) => HEROES[h.id].initials);
  if (hs.length) parts.push(hs.join(', '));
  say(`${LN(loc)}: ${parts.join(' · ') || 'quiet'}. ${LOCATIONS[loc].note}`);
}

function orderStep(key: string, val: unknown) {
  const s = app.s!;
  const p = app.pending;
  if (p.kind !== 'order') return;
  sfx('click');
  if (p.order === 'bots') {
    if (key === 'from') {
      p.data.from = val;
      p.step = 'to';
    } else if (key === 'to') {
      p.data.to = val;
      p.step = 'target';
    }
  } else if (p.order === 'strike' && key === 'to') {
    p.data.to = val;
    p.step = 'target';
  } else if (p.order === 'sorcery' && key === 'mode') {
    p.step = val as string;
  } else if (p.order === 'deploy') {
    if (key === 'add') {
      const locs = (p.data.locs as LocId[]) ?? [];
      if (locs.length < Math.min(cfg().deployCount, botSupplyLeft(s))) p.data.locs = [...locs, val as LocId];
      else say(`That's all ${locs.length}. Confirm or clear.`);
    } else if (key === 'clear') p.data.locs = [];
  }
  renderGame();
}

elPanel.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('[data-a],[data-reason]') as HTMLElement | null;
  if (!b) return;
  const reason = b.getAttribute('data-reason');
  if (reason) return say(reason);
  const a = b.getAttribute('data-a');
  const s = app.s!;
  // read-only taps work at any time, even while the AI plays or dice roll
  if (a === 'hero-card') return openHeroCard(b.getAttribute('data-hero') as HeroId);
  if (a === 'log') {
    app.logOpen = !app.logOpen;
    return renderPanel();
  }
  if (a === 'order-info') {
    const o = ORDERS[b.getAttribute('data-order') as OrderId];
    return say(`${o.name} (cost ${orderCost(s, o.id)}): ${o.text}`);
  }
  if (app.busy || app.aiRunning) return;
  switch (a) {
    case 'do':
      return void act(JSON.parse(b.getAttribute('data-act')!) as Action);
    case 'mode':
      sfx('click');
      app.pending = { kind: b.getAttribute('data-mode') as 'move' | 'fight' | 'power' };
      if (app.pending.kind === 'move') focusBoard();
      if (app.pending.kind === 'power') {
        const h = heroById(s, s.turn!.hero);
        const opts = powerOptions(s, h);
        // single-choice powers fire at once
        if (opts.length === 1 && (h.id === 'cap' || h.id === 'widow')) return void act(opts[0].a);
      }
      return renderGame();
    case 'cancel':
      app.pending = s.phase === 'doomTurn' ? { kind: 'none' } : { kind: 'none' };
      return renderGame();
    case 'undo':
      if (app.undo) {
        app.s = app.undo;
        app.undo = null;
        app.pending = { kind: 'none' };
        save();
        sfx('click');
        renderGame();
      }
      return;
    case 'choose':
      return void act({ type: 'chooseHero', hero: b.getAttribute('data-hero') as HeroId });
    case 'hero-card':
      return openHeroCard(b.getAttribute('data-hero') as HeroId);
    case 'order-info': {
      const o = ORDERS[b.getAttribute('data-order') as OrderId];
      return say(`${o.name} (cost ${orderCost(s, o.id)}): ${o.text}`);
    }
    case 'order': {
      const o = b.getAttribute('data-order') as OrderId;
      const cost = orderCost(s, o);
      if (s.doom.energy < cost) return say(`${ORDERS[o].name} needs ${cost} energy. You have ${s.doom.energy}.`);
      sfx('click');
      const step = o === 'bots' ? 'from' : o === 'strike' ? 'to' : o === 'sorcery' ? 'mode' : 'confirm';
      app.pending = { kind: 'order', order: o, step, data: o === 'deploy' ? { locs: [] } : {} };
      return renderGame();
    }
    case 'ostep':
      return orderStep(b.getAttribute('data-key')!, JSON.parse(b.getAttribute('data-val')!));
    case 'pass':
      return void act({ type: 'doomPass' });
    case 'eng-random': {
      const pool = [...ENGINE_SITES].sort(() => Math.random() - 0.5);
      app.pending = { kind: 'engines', picks: pool.slice(0, 3) };
      return renderGame();
    }
    case 'eng-clear':
      app.pending = { kind: 'engines', picks: [] };
      return renderGame();
    case 'eng-ok':
      if (app.pending.kind === 'engines') return void act({ type: 'placeEngines', locs: app.pending.picks });
      return;
    case 'plot-card':
      if (app.pending.kind === 'plot') {
        app.pending.card = Number(b.getAttribute('data-i'));
        sfx('click');
        renderGame();
        focusBoard();
      }
      return;
    case 'plot-remove':
      if (app.pending.kind === 'plot') {
        app.pending.picks.splice(Number(b.getAttribute('data-i')), 1);
        renderGame();
      }
      return;
    case 'plot-done':
      if (app.pending.kind === 'plot') {
        const placements = app.pending.picks;
        if (anyHumanHero(s)) app.privacy = 'handback';
        else app.privacy = 'none';
        return void act({ type: 'plot', placements });
      }
      return;
    case 'log':
      app.logOpen = !app.logOpen;
      return renderPanel();
    case 'again':
      return startNewGame(app.lastSetup ?? app.setup);
    case 'newsetup':
      return show('setup');
    case 'title':
      return show('title');
  }
});

elHud.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('[data-a="menu"]');
  if (b) openMenu();
});

// ---------------------------------------------------------------- modals
function openModal(html: string) {
  elModal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true"><button class="modal-x" data-m="close" aria-label="Close">✕</button>${html}</div>`;
  elModal.hidden = false;
  elModal.querySelector<HTMLElement>('.modal-x')?.focus({preventScroll:true});
}
function closeModal() {
  doneReading();
  elModal.hidden = true;
  elModal.innerHTML = '';
}
elModal.addEventListener('click', (e) => {
  const t = e.target as Element;
  if (t === elModal) return closeModal();
  const b = t.closest('[data-m]');
  if (!b) return;
  const m = b.getAttribute('data-m');
  sfx('click');
  if (m === 'close') closeModal();
  else if (m === 'rules') openRules();
  else if (m === 'settings') openSettings();
  else if (m === 'quit') {
    closeModal();
    app.gen++;
    app.aiRunning = app.busy = false;
    app.view = null;
    skipAnimations();
    show('title');
  } else if (m === 'restart') {
    closeModal();
    startNewGame(app.lastSetup ?? app.setup);
  } else if (m === 'sound') {
    app.settings.sound = !app.settings.sound;
    setSound(app.settings.sound);
    store(SETTINGS_KEY, app.settings);
    openSettings();
  } else if (m === 'speed') {
    app.settings.speed = b.getAttribute('data-v') as Speed;
    store(SETTINGS_KEY, app.settings);
    openSettings();
  } else if (m === 'motion') {
    app.settings.reduceMotion = !app.settings.reduceMotion;
    document.body.classList.toggle('reduce-motion', app.settings.reduceMotion);
    store(SETTINGS_KEY, app.settings);
    openSettings();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !elModal.hidden) closeModal();
});

function openMenu() {
  openModal(`<h2>Menu</h2><div class="menu-list">
    <button class="btn" data-m="rules">How to play</button>
    <button class="btn" data-m="settings">Settings</button>
    ${musicButton()}
    <button class="btn" data-m="restart">Restart with the same setup</button>
    <button class="btn ghost" data-m="quit">Save and quit to title</button></div>`);
}

function openSettings() {
  const st = app.settings;
  openModal(`<h2>Settings</h2>
    <div class="set-row"><span>Sound effects</span><button class="btn small" data-m="sound">${st.sound ? 'On' : 'Off'}</button></div>
    <div class="set-row"><span>Animation speed</span><span class="seg">${(['normal', 'fast', 'instant'] as Speed[]).map((v) => `<button class="seg-b ${st.speed === v ? 'on' : ''}" data-m="speed" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</span></div>
    <div class="set-row"><span>Reduce motion</span><button class="btn small" data-m="motion">${st.reduceMotion ? 'On' : 'Off'}</button></div>
    <div class="set-row"><span>Music</span>${musicButton()}</div>
    <div class="set-row"><span>Custom soundtrack</span><button class="btn small" data-track>Choose file</button></div>
    <p class="hint">A custom track loops for this session and stays on this device. Music and sound effects have separate controls.</p>`);
}

function openHeroCard(id: HeroId) {
  const d = HEROES[id];
  const s = current();
  const h = s?.heroes.find((x) => x.id === id);
  openModal(`<div class="hero-card" style="--hc:${d.color}">
    <div class="hc-top"><span class="token big" style="background:${d.color}">${d.initials}</span><div><h2>${d.name}</h2><div class="pick-role">${d.role}</div></div></div>
    <div class="pick-stats"><span>Health ${h ? `${h.hp}/${h.maxHp}` : d.hp}</span><span>Fight ${heroStat(h ?? { id }, 'fight')}</span><span>Grab ${heroStat(h ?? { id }, 'thwart')}</span><span>Move ${heroStat(h ?? { id }, 'move')}</span></div>
    ${h ? `<p class="hh-xp">${xpLine(h)}</p>` : ''}
    ${d.passives.map((p) => `<p><b>${p.name}.</b> ${p.text}</p>`).join('')}
    <p class="power-line"><b>Power: ${d.power.name}</b> <small>(1 action + 1 Resolve, once per turn)</small><br>${d.power.text}</p>
    <div class="path">
      <div class="step ${!h || h.level >= 1 ? 'got' : ''}"><span class="lvl l1">Lv 1</span> <b>${d.name}</b><br><small>Start of the game</small></div>
      ${d.levels.map((L, i) => `<div class="step ${h && h.level >= i + 2 ? 'got' : ''}"><span class="lvl l${i + 2}">Lv ${i + 2}</span> <b>${esc(L.title)}</b> <small>at ${cfg().xpLevels[i]} XP</small><br>${esc(L.text)}</div>`).join('')}
    </div>
    ${h ? `<p class="muted">This game: ${h.dmgDoom} damage to Doom · ${h.dmgEngines} on stones · ${h.botsDestroyed} Doombots · ${h.rescued} rescued · ${h.kos} KOs</p>` : ''}
  </div>`);
}

function openRules() {
  const c = cfg();
  openModal(`<div class="rules">
  <h2>How to play</h2>
  <p class="lead">4–5 heroes against one Doctor Doom. Everyone shares one screen. Doom is played by one person (or the AI).</p>
  <div class="rules-stones">${allStones()}<p>Doom has stolen three Infinity Stones. At midnight he uses them, and nobody gets a tomorrow.</p></div>
  <h3>How each side wins</h3>
  <ul>
    <li><b>Heroes:</b> the stones hold up Doom's shield. Take <b>any 2 of the 3</b> and it falls. Then you can hurt him (and he hits harder). Bring his health to 0 to win.</li>
    <li><b>Doom:</b> hold on to your stones and run down the clock. You win when it reaches midnight (27 by default).</li>
  </ul>
  <h3>A round</h3>
  <ol>
    <li>The Clock ticks: +${c.clockBase}, plus ${c.clockPerEngine} for each stone Doom still has.</li>
    <li>Doom gains energy and secretly sets up to ${c.gambitPlacePerRound} <b>traps</b>. Heroes look away.</li>
    <li>The heroes choose who goes next. That hero takes a turn (2 actions), then <b>Doom answers with one order</b>. Repeat until every hero has gone.</li>
    <li>End of round: wherever Doombots stand with civilians, they capture one (+1 Clock each). ${c.newCiviliansPerRound} new civilians appear.</li>
  </ol>
  <h3>Hero actions (2 per turn)</h3>
  <ul>
    <li><b>Move</b> up to 2 spaces. From Avengers Tower, the Quinjet goes anywhere.</li>
    <li><b>Fight</b>: roll your Fight dice at Doombots (each hit destroys one) or at Doom once his shield is down.</li>
    <li><b>Grab</b>: roll your Grab dice at a stone where you stand. Each hit loosens it. When it’s down to 0, it’s yours.</li>
    <li><b>Rescue</b> up to ${c.rescuePerAction} civilians where you stand (+1 Resolve each).</li>
    <li><b>Recover</b> ${c.recoverHeal} health (${c.recoverHealHQ} at Avengers Tower).</li>
    <li><b>Power</b>: your hero's special move. Costs 1 action + ${c.powerResolveCost} Resolve, once per turn.</li>
  </ul>
  <p><b>Guarded:</b> where Doombots stand, you can't Grab, Rescue or hit Doom until you clear them. Hulk Smash and Black Widow's Infiltrate ignore this.</p>
  <p><b>Dice:</b> each die is blank (2 faces), <b>HIT</b> (3 faces) or <b>POW</b> = 2 hits (1 face).</p>
  <h3>Levelling up</h3>
  <p>Heroes earn XP for doing hero things, at most once per kind per action: +${c.xpBots} for destroying Doombots, +${c.xpEngineHit} for loosening a stone (+${c.xpEngineKill} more for taking it), +${c.xpDoomHit} for hurting Doom, +${c.xpRescue} for a rescue, and +${c.xpKO} for getting knocked out. At <b>${c.xpLevels[0]} XP</b> a hero reaches Level 2 (a stat boost). At <b>${c.xpLevels[1]} XP</b> they reach Level 3, their <b>Ultimate Form</b>: ${Object.values(HEROES).map((h) => h.levels[1].title).join(', ')}. Each level adds max health and heals.</p>
  <p><b>Doom Rises</b> too: when the Clock reaches ${c.doomRiseAt.join(' and ')}, he gets +${c.doomRiseDice} die on his own attacks and +${c.doomRiseIncome} energy each round.</p>
  <h3>Resolve ★ (team pool)</h3>
  <p>Earned by rescuing civilians (+1 each) and taking stones (+${c.engineResolve}). Spend it on powers (${c.powerResolveCost}), <b>Boost</b> +${c.boostDice} dice on your next roll (${c.boostCost}), <b>Second Wind</b> +1 action (${c.secondWindCost}) or <b>Avengers Assemble!</b>, where every hero jumps to you (${c.assembleCost}).</p>
  <p><b>KO:</b> a hero at 0 health goes back to Avengers Tower at half health. The Clock jumps +${c.koClock}. Nobody is ever out of the game.</p>
  <h3>Doom's orders</h3>
  <p>Doom has 7 orders in a row. An order costs its position (1–7 energy), and after use it slides to the end. Cheap orders now mean expensive ones later, so plan the sequence. Doom gets ${c.energyIncome[4]} energy a round with 4 heroes or ${c.energyIncome[5]} with 5 (+${c.unboundIncomeBonus} once his shield is down), and can bank up to ${c.energyCap}.</p>
  <ul>${Object.values(ORDERS).map((o) => `<li><b>${o.name}</b>: ${o.text}</li>`).join('')}</ul>
  <h3>Doom's traps</h3>
  <p>When a hero walks into one, it goes off:</p>
  <ul>${Object.values(GAMBITS).map((g) => `<li><b>${g.name}</b> (×${g.count}): ${g.text}</li>`).join('')}</ul>
  <p>Black Widow is immune, and she disarms any trap she walks into.</p>
  <h3>Tips</h3>
  <ul>
    <li><b>Heroes:</b> split up early and go for every stone. Rescue civilians to fund powers. When his shield drops, Assemble on Doom.</li>
    <li><b>Doom:</b> guard the stone they’re after, punish lone heroes, keep cheap orders flowing, and save Accelerate for the end.</li>
  </ul>
  <p class="fan-note">${esc(NAMES.fanNote)}</p></div>`);
}

// ---------------------------------------------------------------- boot
document.body.classList.toggle('reduce-motion', app.settings.reduceMotion);
type Hot = { snapshot?: (f: () => unknown) => void; ready?: (f: (d: { s?: GameState | null }) => void) => void; data?: { s?: GameState | null } };
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
// a republish reloads the page: hand the game in progress back to the new version
hot?.snapshot?.(() => ({ s: app.screen === 'game' && app.s && !isDemo(app.s) && app.s.phase !== 'gameOver' ? app.s : null }));
function boot(data: { s?: GameState | null } | undefined) {
  const call = incoming();
  if (data && data.s && data.s.version === 1) startFromState(data.s);
  else if (call) {
    show('title');
    door.open(call);
  } else if (party.tryResume()) show('party');
  else {
    show('title');
    if ((window as { ctdOpening?: boolean }).ctdOpening) door.open(null);
  }
}
window.addEventListener('hashchange', () => {
  const call = incoming();
  if (call) {
    show('title');
    door.open(call);
  } else if (app.screen === 'title' && !door.active && party.tryResume()) show('party');
});
if (hot?.ready) hot.ready(boot);
else boot(hot?.data);

// test hook for automated checks (no effect on play)
(window as unknown as { __ctd: unknown }).__ctd = {
  get state() {
    return app.s;
  },
  get busy() {
    return app.busy || app.aiRunning;
  },
  get pending() {
    return app.pending;
  },
  get privacy() {
    return app.privacy;
  },
  get door() {
    return door;
  },
  get party() {
    return party;
  },
  setSpeed(v: Speed) {
    app.settings.speed = v;
  },
  invariants() {
    return app.s ? checkInvariants(app.s) : [];
  },
};
