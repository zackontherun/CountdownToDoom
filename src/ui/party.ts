import { HEROES, HERO_IDS, LOCATIONS } from '../core/data';
import {
  createParty,
  currentPlayer,
  nextPlayer,
  playerName,
  diceCount,
  down,
  playParty,
  canPlay,
  plans,
  powerInfo,
  rewind,
  rewards,
  round,
  salvo,
  ticks,
  type Party,
  type Seat,
  type Move,
} from '../core/party';
import type { HeroId } from '../core/types';
import { sfx, showRoll, type Speed } from './fx';
import { icon, art, safe, cinematic, musicButton } from './presentation';

const key = 'ctd-party-v1';
export function savedParty(): Party | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) || 'null') as Party | null;
    return s?.version === 1 &&
      s.phase !== 'end' &&
      s.players.length >= 2 &&
      s.players.length <= 6 &&
      s.players.every((p) => HERO_IDS.includes(p.id) && typeof p.name === 'string')
      ? s
      : null;
  } catch {
    return null;
  }
}
export const guide = `<div class="rules"><h2>Party Mode</h2>
  <p>Pass one screen around the table. Pick an engine and take <b>two actions</b>. Destroy any two engines to break the shield. Then beat Doom before the clock fills.</p>
  <p><b>Strike</b> as often as you like. Each star on the dice deals one hit.</p>
  <p><b>Power</b> is your personal attack. <b>Team up</b> blocks Doom’s plan and gives the next player two bonus dice. Each is yours to use once, then both recharge when the shield breaks.</p>
  <p>Doom adds one tick after each turn, even when blocked. Check his plan for extra danger. No one gets knocked out.</p>
  <p>When the shield breaks, vote together. Take time back or hit Doom with a team attack. Everyone gets their ultimate form.</p></div>`;
const avatar = (id: HeroId) => `<i class="portrait power-tile" aria-hidden="true" style="${art(id)}"></i>`;
const name = (p: Seat) => safe(playerName(p));
const bar = (value: number, max: number) =>
  `<i class="meter"><i style="width:${(value / max) * 100}%"></i></i>`;
const meter = (
  s: Party,
) => `<div class="p-clock ${s.limit - s.clock <= 4 ? 'critical' : ''}" aria-label="Doom Clock ${s.clock} of ${s.limit}">
   <div>${icon('time')}<b>Doom Clock</b><strong>${s.clock} <small>/ ${s.limit}</small></strong></div>
   <div class="ticks">${Array.from({ length: s.limit }, (_, i) => `<i class="${i < s.clock ? 'spent' : s.phase !== 'end' && i < s.clock + ticks(s) ? 'pending' : ''}"></i>`).join('')}</div></div>`;
const head = (s?: Party) => `<header class="p-head">
  <button data-p="${s ? 'menu' : 'home'}" class="p-plain" aria-label="${s ? 'Game menu' : 'Back to title'}">${icon(s ? 'menu' : 'back')}</button>
  <div class="p-brand">${s ? `Round ${round(s)}` : 'Party Mode'}</div>${s ? meter(s) : '<span class="p-spacer"></span>'}
  ${musicButton()}<button data-p="help" class="p-plain" aria-label="How to play">${icon('help')}</button></header>`;
function setup(players: Seat[]) {
  const n = players.length;
  return `<div class="party-page roster-page">${head()}
    <div class="roster-inner"><div class="p-over">2–6 friends &nbsp; / &nbsp; One screen</div>
    <h1>Choose your team</h1>
    <p>Pick a card for each player. Add names if you like. Doom plays automatically.</p>
    <div class="roster">${HERO_IDS.map((id) => {
      const d = HEROES[id],
        seat = players.find((p) => p.id === id);
      return `<article class="p-card ${seat ? 'on' : ''}" style="${art(id)}">
        <button class="roster-pick" data-p="pick" data-id="${id}" aria-pressed="${!!seat}">
          <span class="card-art power-tile"></span><span class="card-check">${icon(seat ? 'yes' : 'plus')}</span>
          <span class="card-words"><small>${d.role}</small><strong>${d.name}</strong>
          <b>${d.power.name}</b><span>${powerInfo(id, false).detail}</span></span>
        </button>
        ${
          seat
            ? `<input type="text" autocomplete="off" maxlength="16" data-seat="${id}" aria-label="Player name for ${d.name}" value="${safe(seat.name)}" placeholder="Player ${players.indexOf(seat) + 1}">`
            : `<button class="add-seat" data-p="pick" data-id="${id}">Add to team</button>`
        }
        </article>`;
    }).join('')}</div>
    <div class="launch"><div><b>${n} selected</b><span>${n < 2 ? 'Choose at least two heroes' : 'Destroy two engines. Then take down Doom.'}</span></div>
      <button class="gold" data-p="start" ${n < 2 ? 'disabled' : ''}>Start game ${icon('right')}</button>
    </div></div></div>`;
}

function reactor(i: number) {
  return `<svg class="reactor" aria-hidden="true" viewBox="0 0 150 158">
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
    </g></svg>`;
}
function city(s: Party, target: number) {
  if (s.phase === 'final')
    return `<div class="boss-board" data-zone="-1">
    <div class="boss-dial"><div class="dial-art"></div><span>DOOM</span><strong>${s.boss}</strong><span>of ${s.maxBoss} HP</span></div>
    ${bar(s.boss, s.maxBoss)}<span class="p-over">Shield down</span></div>`;
  return `<div class="sites-row">${s.engines
    .map(
      (
        e,
        i,
      ) => `<button class="p-engine ${target === i ? 'selected' : ''}" data-p="target" data-zone="${i}" ${e.hp ? '' : 'disabled'} aria-pressed="${i === target}">
    <span class="site-number">${!e.hp ? 'Offline' : target === i ? 'Targeted' : `Engine 0${i + 1}`}</span>
    ${reactor(i)}<strong>${LOCATIONS[e.loc].name}</strong>
    <span class="p-health">${e.hp ? `${e.hp} / ${e.max} HP` : 'Destroyed'}</span>
    ${bar(e.hp, e.max)}<span class="perk">${e.hp ? rewards[e.reward] : icon('yes')}</span>
  </button>`,
    )
    .join('')}</div>`;
}
function instruction(s: Party, target: number) {
  const p = currentPlayer(s);
  if (s.clock + ticks(s) >= s.limit)
    return s.clock + 1 < s.limit && !s.countered && p.link
      ? 'Team up to stop the extra ticks or try to finish the fight.'
      : 'Last chance! The clock fills at the end of this turn.';
  if (!p.ready && (!p.link || s.countered))
    return s.phase === 'final'
      ? 'Strike to damage Doom. Each star deals one hit.'
      : 'Pick an engine, then strike. Each star deals one hit.';
  if (s.phase === 'final')
    return p.ready
      ? 'Your ultimate is ready. Hit Doom before the clock fills.'
      : 'Every hit counts. Finish Doom before the clock fills.';
  if (s.turn === 0 && s.ap === 2) return 'Pick any engine, then tap your gold power to attack.';
  if (s.turn === 0 && s.countered) return 'Plan blocked. Use your gold power or strike to finish your turn.';
  if (s.turn === 0 && p.ready) return 'One action left. Use your power or team up to stop the extra tick.';
  if (s.turn === 0) return 'One action left. Strike again or team up to stop the extra tick.';
  if (!s.countered && p.link && ticks(s) > 1)
    return 'Team up to block the extra tick and boost your teammate.';
  if (s.engines[target].hp <= 4) return 'This engine is nearly down. A strike might finish it.';
  return 'Focus on two engines. You can change targets before any attack.';
}
function commands(s: Party, target: number) {
  const p = currentPlayer(s),
    d = HEROES[p.id],
    next = nextPlayer(s);
  const fin = s.phase === 'final',
    special = powerInfo(p.id, fin);
  const action = (a: Move, label: string, detail: string, symbol: 'dice' | 'bolt' | 'shield') =>
    `<button data-p="move" data-move="${a}" ${canPlay(s, a, target) ? '' : 'disabled'}>${icon(symbol)}<span><b>${label}</b><small>${detail}</small></span></button>`;
  return `<div class="command" style="${art(p.id)}"><div class="command-top">
    ${avatar(p.id)}<div class="active-player"><small>${p.name ? d.name + ' · ' : ''}${fin ? d.levels[1].title : 'Your turn'}</small>
    <strong>${name(p)}</strong></div><div class="actions-left">${s.ap} action${s.ap === 1 ? '' : 's'} left</div>
    <button class="p-plain" data-p="log" aria-label="Recent moves">${icon('log')}</button></div>
    <div class="tip" aria-live="polite">${instruction(s, target)}</div>
    <div class="commands">
      ${action('strike', 'Strike', `Roll ${diceCount(s, false)} dice`, 'dice')}
      ${action('power', d.power.name, p.ready ? `${diceCount(s, true)} dice · ${special.detail}` : fin ? 'Ultimate used' : 'Recharges at shield break', 'bolt')}
      ${action('assist', 'Team up', p.link && !s.countered ? `Block plan · +2 dice for ${name(next)}` : s.countered ? 'Plan blocked' : fin ? 'Team up used' : 'Recharges at shield break', 'shield')}
    </div></div>`;
}
function vote(s: Party) {
  return `<div class="arena-vote"><div class="p-over">The incursion &nbsp; / &nbsp; Team vote</div>
    <h1>Two worlds collide</h1><p>${safe(s.last)}</p><p>The shield is down. Everyone’s powers recharge. Vote by show of hands. ${name(currentPlayer(s))} breaks a tie.</p>
    <div class="vote-choices">
      <button data-p="move" data-move="salvo">${icon('bolt')}<strong>Team strike</strong><span>Deal ${salvo(s)} damage to Doom</span></button>
      <button data-p="move" data-move="rewind" ${rewind(s) ? '' : 'disabled'}>${icon('time')}<strong>Rewind</strong><span>Turn the clock back ${rewind(s)} tick${rewind(s) === 1 ? '' : 's'}</span></button>
    </div>
    ${s.ap === 0 ? `<p>After the vote, Doom adds ${ticks(s)} tick${ticks(s) === 1 ? '' : 's'}.</p>` : ''}
    </div>`;
}
function results(s: Party) {
  const won = s.winner === 'heroes';
  const sorted = [...s.players].sort((a, b) => b.damage + 4 * b.assists - (a.damage + 4 * a.assists));
  const used = new Set<string>();
  const count = (value: number, word: string) => `${value} ${word}${value === 1 ? '' : 's'}`;
  const awards = sorted.map((p, i) => {
    const options: [string, string, number][] = [
      ['Absolute cinema', `${p.best} damage in one hit`, p.best],
      ['Best supporting act', `${count(p.assists, 'plan')} blocked`, p.assists * 5],
      ['Wrecking crew', `${count(p.kills, 'engine')} destroyed`, p.kills * 10],
      ['Doom’s intern', `${count(p.misses, 'attack')} did no damage`, p.misses * 4],
      ['Power trip', `${count(p.powers, 'power')} used`, p.powers * 3],
      ['The closer', 'Landed the final hit', won && p.id === currentPlayer(s).id ? 20 : 0],
    ];
    const [label, detail] =
      i === 0
        ? ['Team MVP', `${p.damage} damage · ${count(p.assists, 'assist')}`]
        : options
            .filter(([title, , points]) => points > 0 && !used.has(title))
            .sort((a, b) => b[2] - a[2])[0] || ['On the front line', `${p.damage} damage`];
    used.add(label);
    return `<li>${avatar(p.id)}<div><b>${name(p)}</b><small>${detail}</small></div><strong>${label}</strong></li>`;
  });
  return `<div class="p-results ${won ? 'won' : ''}"><div class="p-over">Round ${round(s)} &nbsp; / &nbsp; Clock ${s.clock} of ${s.limit}</div>
    <h1>${won ? 'Heroes win' : 'Doom wins'}</h1><p>${
      won
        ? `${name(currentPlayer(s))} landed the final hit. ${count(s.limit - s.clock, 'tick')} to spare.`
        : down(s) < 2
          ? 'Midnight. Doom’s shield held. Try focusing on just two engines.'
          : `Midnight. Doom had ${s.boss} HP left.`
    }</p>
    <ul>${awards.join('')}</ul>
    <div class="after-credits">${won ? 'The city wakes up to two suns. One of them is getting closer.' : 'In another Manhattan, the clock starts counting backwards.'}</div>
    <button class="post-link" data-p="credits">${icon('play')} Post-credits scene</button>
    <div class="row"><button class="gold" data-p="again">Rematch ${icon('right')}</button><button class="btn" data-p="roster">Change team</button><button class="btn ghost" data-p="home">Title</button></div></div>`;
}
function credits(s: Party) {
  const guest = name(currentPlayer(s));
  const occasion = new Date().getMonth() === 11 ? 'Christmas dinner' : 'dinner';
  return `<div class="post-scene">
    <div class="p-over">Incoming transmission &nbsp; / &nbsp; Earth 02</div>
    <h2>One extra guest</h2>
    <p>Halfway through ${occasion}, a portal opens. <strong>${guest}</strong> steps through.</p>
    <p>${guest} is already at the table.</p>
    <p class="post-question">You get one question to spot the impostor. What do you ask?</p>
    <button class="gold" data-m="close">Back to results</button>
  </div>`;
}
function board(s: Party, target: number) {
  const final = s.phase === 'final',
    plan = plans[s.plan];
  const danger = s.phase !== 'end' && s.limit - s.clock <= Math.max(4, ticks(s));
  return `<div class="party-page battlefield ${s.phase} ${danger ? 'danger' : ''}">${head(s)}
    ${
      s.phase === 'vote'
        ? vote(s)
        : s.phase === 'end'
          ? results(s)
          : `<div class="arena">
      <div class="objective"><div class="p-over">${final ? 'Final stand' : `Manhattan &nbsp; / &nbsp; ${down(s)} of 2 down`}</div>
      <h1>${final ? 'Defeat Doom' : down(s) ? 'Destroy one more engine' : 'Destroy any two engines'}</h1></div>
      ${city(s, target)}
      <div class="intel"><span>${s.countered ? 'Plan blocked' : `Doom · ${plan.name}`}</span><b>${s.countered ? 'Clock +1' : ticks(s) > 1 ? `Clock +${ticks(s)} this turn` : `Clock +1 &nbsp;·&nbsp; ${plan.effect}`}</b>
      ${s.armor ? `<em>${s.armor} shield left</em>` : ''}</div>
      ${commands(s, target)}
      <div class="turn-order">${s.players
        .map((_, i) => {
          const p = s.players[(s.turn + i) % s.players.length];
          return `<span>${avatar(p.id)}<span>${i === 0 ? 'Now · ' : i === 1 ? 'Next · ' : ''}${name(p)}</span></span>`;
        })
        .join('')}</div>
    </div>`
    }</div>`;
}

export function partyUI(
  root: HTMLElement,
  deps: {
    title: () => void;
    dialog: (html: string) => void;
    close: () => void;
    speed: () => Speed;
    reduce: () => boolean;
    banner: HTMLElement;
    dice: HTMLElement;
  },
) {
  let state: Party | null = null;
  let target = 0,
    busy = false;
  let squad: Seat[] = HERO_IDS.slice(0, 4).map((id) => ({ id, name: '' }));
  const draw = () => {
    root.innerHTML = state ? board(state, target) : setup(squad);
  };
  function resetTarget() {
    if (!state) return;
    target =
      state.phase === 'engines'
        ? state.engines.reduce((i, e, k, a) => (e.hp && (!a[i].hp || e.hp < a[i].hp) ? k : i), 0)
        : -1;
  }
  function persist() {
    try {
      if (state?.phase === 'end') localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ ...state, target }));
    } catch {
      /* private browsing */
    }
  }
  function open(resume: boolean) {
    state = resume ? savedParty() : null;
    if (state) {
      squad = state.players.map(({ name, id }) => ({ name, id }));
      resetTarget();
      const last = (state as Party & { target?: number }).target;
      if (last !== undefined && state.engines[last]?.hp && state.phase === 'engines') target = last;
    }
    draw();
    window.scrollTo(0, 0);
  }
  function start() {
    state = createParty(squad, crypto.getRandomValues(new Uint32Array(1))[0]);
    resetTarget();
    persist();
    draw();
    window.scrollTo(0, 0);
  }
  async function play(s: Party, a: Move) {
    if (busy || !canPlay(s, a, target)) return;
    busy = true;
    root.inert = true;
    const actor = currentPlayer(s);
    const final = s.phase === 'final';
    const beats = playParty(s, a, target);
    if (s.phase !== 'engines' || !s.engines[target]?.hp) resetTarget();
    persist();
    const speed = deps.speed();
    try {
      for (const e of beats) {
        if (e.kind === 'dice') {
          await showRoll(
            deps.dice,
            {
              side: 'hero',
              who: name(actor),
              label: e.title,
              color: HEROES[actor.id].color,
              dice: e.dice,
              hits: e.hits,
            },
            speed,
            deps.reduce(),
          );
        } else if (e.kind === 'impact') {
          const node = root.querySelector<HTMLElement>(`[data-zone="${e.target}"]`);
          if (node && speed !== 'instant') {
            const label = document.createElement('span');
            label.className = 'damage-pop';
            label.textContent = e.amount ? `−${e.amount}` : 'Miss';
            node.append(label);
            node.classList.add('impact');
            sfx(e.amount ? 'hit' : 'click');
            await new Promise((r) => setTimeout(r, speed === 'fast' ? 210 : 420));
          }
        } else {
          const special = e.theme === 'power';
          await cinematic(
            deps.banner,
            special && final ? 'ultimate' : e.theme,
            e.title,
            e.sub,
            speed,
            special ? actor.id : undefined,
          );
        }
      }
    } finally {
      busy = false;
      root.inert = false;
      draw();
      if (s.phase === 'end' || s.phase === 'vote') window.scrollTo(0, 0);
    }
  }
  root.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const seat = squad.find((p) => p.id === input.dataset.seat);
    if (seat) seat.name = input.value;
  });
  function menu() {
    deps.dialog(`<h2>Party Mode</h2><div class="menu-list">
      <button class="btn primary" data-m="close">Resume</button>
      <button class="btn" data-p="help">How to play</button>
      <button class="btn" data-p="log">Recent moves</button>
      <button class="btn" data-m="settings">Settings</button>
      <button class="btn ghost" data-p="home">${state?.phase === 'end' ? 'Back' : 'Save and quit'} to title</button></div>`);
  }
  const submit = (e: Event) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (!b || busy) return;
    const id = b.dataset.id as HeroId;
    sfx('click');
    switch (b.dataset.p) {
      case 'home':
        deps.close();
        deps.title();
        return;
      case 'pick': {
        if (squad.some((p) => p.id === id)) squad = squad.filter((p) => p.id !== id);
        else squad.push({ id, name: '' });
        draw();
        return;
      }
      case 'roster':
        open(false);
        return;
      case 'start':
        if (savedParty())
          return deps.dialog(
            `<h2>Start a new game?</h2><p>This replaces your unfinished Party game. Classic saves are separate.</p><div class="row"><button class="btn primary" data-p="replace">Start new</button><button class="btn" data-p="resume">Resume game</button></div>`,
          );
        start();
        return;
      case 'resume':
        deps.close();
        open(true);
        return;
      case 'again':
      case 'replace':
        deps.close();
        start();
        return;
      case 'target':
        target = Number(b.dataset.zone);
        persist();
        draw();
        return;
      case 'move':
        if (state) void play(state, b.dataset.move as Move);
        return;
      case 'menu':
        menu();
        return;
      case 'credits':
        if (state?.phase === 'end') {
          sfx('unbound');
          deps.dialog(credits(state));
        }
        return;
      case 'help':
        deps.dialog(guide);
        return;
      case 'log':
        deps.dialog(
          `<h2>Recent moves</h2><div class="recent">${state?.log.map((l) => `<p>${safe(l)}</p>`).join('') || 'No moves yet.'}</div>`,
        );
        return;
    }
  };
  root.addEventListener('click', submit);
  document.getElementById('modal')!.addEventListener('click', submit);
  return { open };
}
