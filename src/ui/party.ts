import { focus, rehearsal, suggest, type Action } from '../core/guidance';
import { replay } from '../core/table';
import { Phones, invite, newTicket, restoreTicket, joinCode, validCode } from './phones';
import { connectView, roomView, mission } from './room-view';
import { fire } from './impact';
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
  powerInfo,
  rewind,
  rewards,
  round,
  salvo,
  ticks,
  type Party,
  type Seat,
  type Move,
  type Beat,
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
export const guide = `<div class="rules quick-rules"><h2>One team against Doom</h2>
  ${mission}
  <button data-p="practice" class="gold">${icon('play')} Learn in 5 taps</button>
  <h3>On your turn</h3>
  <p>The gold engine is your target. Tap another engine to switch. <b>The gold button suggests a move.</b> You can also pick either move below it.</p>
  <p><b>Attack</b> rolls dice. Each star takes one health off the target. Armour blocks stars first.</p>
  <p><b>Power hit</b> rolls more dice and uses your hero’s special ability.</p>
  <p><b>Team up</b> blocks Doom’s extra effect and gives the next player two extra dice. It deals no damage.</p>
  <p>Take your time. Only finishing a turn costs time. Power hit and Team up each work once before the shield breaks and once after.</p>
  <h3>On a friend’s turn</h3>
  <p>Call out a plan. On your own phone you can also tap an engine to suggest it. The active player decides.</p>
  <p>When the shield breaks, everyone votes to hit Doom or add time. Voting uses no moves.</p></div>`;

function progress(s: Party) {
  const done = down(s);
  const stages = ['1st engine', '2nd engine', 'Doom'];
  return `<div class="pathway" aria-label="${done} of 2 engines destroyed. ${done === 2 ? 'Shield down' : 'Doom is shielded'}">
    ${stages
      .map((title, i) => {
        const complete = i < done || s.winner === 'heroes';
        return `<span class="${complete ? 'done' : i === done ? 'now' : ''}">${icon(complete ? 'yes' : i === 2 && done < 2 ? 'shield' : 'bolt')}${title}</span>`;
      })
      .join('<i></i>')}
  </div>`;
}

// A miniature version of the real board. Only the next lesson is actionable.
// Recompute each small example on demand so there is no parallel save state.
function practice(step: number, choice: 'salvo' | 'rewind' = 'salvo') {
  const s = rehearsal(step, choice),
    hero = currentPlayer(s);
  const next = `data-p="practice" data-step="${step + 1}"`;
  const attack = (move: 'power' | 'strike') =>
    `<button class="gold" ${next} data-choice="${choice}">${icon(move === 'power' ? 'bolt' : 'dice')}${move === 'power' ? 'Power hit' : 'Attack'} · ${diceCount(s, move === 'power')} dice</button>`;
  const sample = step === 1 ? rehearsal(0) : null;
  const roll = sample ? playParty(sample, 'power', focus(sample)).find((b) => b.kind === 'dice') : null;
  const titles = [
    'Break Doom’s shield',
    'Give your friend a boost',
    'Iron Man takes over',
    'Shield down. Team vote!',
    'Finish Doom',
    'You won together',
  ];
  const captions = [
    'Destroy any 2 engines, then beat Doom before midnight. Roll to hit the gold target.',
    '5 stars = 5 damage. One engine down! Use your second move to save a minute and give Iron Man 2 extra dice.',
    'After two moves, pass the turn. You saved 1 minute, so the clock went from 11 to 10. Hit the next engine.',
    '8 damage! Both engines are down. Your powers recharge. Everyone gets a vote and it costs no moves.',
    `${choice === 'salvo' ? 'The team dealt ' + salvo(s) + ' damage.' : 'The team gained a minute.'} Iron Man still has a move. Get Doom to zero to win.`,
    'In a full game, keep hitting the same engine until it breaks. Destroy two, then defeat Doom before midnight.',
  ];
  const options =
    step === 1
      ? `<button class="gold" ${next}>${icon('shield')}Team up</button>`
      : step === 3
        ? `<div class="trial-vote"><button class="btn" ${next} data-choice="salvo">Team strike <small>−${salvo(s)} health</small></button>
    <button class="btn" ${next} data-choice="rewind">More time <small>+${rewind(s)} min</small></button></div>`
        : step === 5
          ? `<button class="gold" data-m="close">${icon('yes')}Got it</button>`
          : attack(step === 4 ? 'strike' : 'power');
  return `<section class="practice">
    <div class="p-over">${step === 5 ? 'Practice complete' : 'Practice · ' + (step + 1) + ' of 5'}</div>
    ${progress(s)}
    <h2>${titles[step]}</h2>
    ${
      step < 3
        ? `<div class="trial-sites">${s.engines.map((e, i) => `<div class="${e.hp ? (focus(s) === i ? 'selected' : '') : 'down'}">${reactor(i + 10)}<strong>${LOCATIONS[e.loc].name}</strong><span>${e.hp ? e.hp + ' health' : 'Destroyed'}</span></div>`).join('')}</div>`
        : `<div class="trial-dial">DOOM<strong>${s.boss}</strong>${s.boss ? 'health' : 'defeated'}</div>`
    }
    ${step < 5 ? `<div class="trial-actor">${avatar(hero.id)}<b>${name(hero)}</b> · ${s.ap} move${s.ap === 1 ? '' : 's'} left</div>` : ''}
    ${roll ? `<div class="sample-roll" aria-hidden="true">${roll.dice.map((v) => `<i>${'✸'.repeat(v)}</i>`).join('')}</div>` : ''}
    <p role="status">${captions[step]}</p>
    ${options}
  </section>`;
}
const avatar = (id: HeroId) => `<i class="portrait power-tile" aria-hidden="true" style="${art(id)}"></i>`;
const name = (p: Seat) => safe(playerName(p));
const bar = (value: number, max: number) =>
  `<i class="meter"><i style="width:${(value / max) * 100}%"></i></i>`;
const meter = (
  s: Party,
) => `<div class="p-clock ${s.limit - s.clock <= 4 ? 'critical' : ''}" aria-label="${s.limit - s.clock} minutes to midnight. You lose at zero.">
   <div>${icon('time')}<b>Midnight in</b><strong>${s.limit - s.clock} <small>min</small></strong></div>
   <div class="ticks">${Array.from({ length: s.limit }, (_, i) => `<i class="${i >= s.limit - s.clock ? '' : s.phase !== 'end' && i >= s.limit - s.clock - ticks(s) ? 'pending' : 'spent'}"></i>`).join('')}</div></div>`;
const head = (s?: Party) => `<header class="p-head">
  <button data-p="${s ? 'menu' : 'home'}" class="p-plain" aria-label="${s ? 'Game menu' : 'Back to title'}">${icon(s ? 'menu' : 'back')}</button>
  <div class="p-brand">${s ? `Round ${round(s)}` : 'Party Mode'}</div>${s ? meter(s) : '<span class="p-spacer"></span>'}
  ${musicButton()}<button data-p="help" class="p-plain" aria-label="How to play">${icon('help')}</button></header>`;
function setup(players: Seat[]) {
  const n = players.length;
  return `<div class="party-page roster-page">${head()}
    <div class="roster-inner"><h1>Choose your team</h1>
    <div class="headcount" role="group" aria-label="Players on one screen"><b>Players</b>
    ${[2, 3, 4, 5, 6].map((count) => `<button data-p="size" data-size="${count}" aria-pressed="${count === n}">${count}</button>`).join('')}</div>
    <p>One hero each. Tap to change heroes. Names are optional.</p>
    <div class="roster">${HERO_IDS.map((id) => {
      const d = HEROES[id],
        seat = players.find((p) => p.id === id);
      return `<article class="p-card ${seat ? 'on' : ''}" style="${art(id)}">
        <button class="roster-pick" data-p="pick" data-id="${id}" aria-pressed="${!!seat}">
          <span class="card-art power-tile"></span><span class="card-check">${icon(seat ? 'yes' : 'plus')}</span>
          <span class="card-words">${avatar(id)}<small>${d.role}</small><strong>${d.name}</strong>
          <b>${d.power.name}</b><span>${powerInfo(id, false).detail}</span></span>
        </button>
        ${
          seat
            ? `<input type="text" autocomplete="off" maxlength="16" data-seat="${id}" aria-label="Player name for ${d.name}" value="${safe(seat.name)}" placeholder="Player ${players.indexOf(seat) + 1} name">`
            : `<button class="add-seat" data-p="pick" data-id="${id}">Add to team</button>`
        }
        </article>`;
    }).join('')}</div>
    <div class="launch"><div><b>${n} selected</b><span>${n < 2 ? 'Choose at least two heroes' : 'Two moves each, then pass the screen.'}</span></div>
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
function city(s: Party, target: number, wait: boolean, room?: Phones) {
  if (s.phase === 'final') {
    const critical = s.boss <= Math.ceil(s.maxBoss / 4);
    return `<div class="boss-board ${critical ? 'finisher' : ''}" data-zone="-1">
      <div class="boss-dial" style="--health:${(100 * s.boss) / s.maxBoss}%">
        <div class="dial-art"></div><i class="life-ring"></i>
        <span>DOOM</span><strong>${s.boss}</strong><span>health left</span></div>
      ${bar(s.boss, s.maxBoss)}
      <span class="p-over">${critical ? 'Final push · Give it everything' : 'Shield down'}</span>
    </div>`;
  }
  return `<div class="sites-row">${s.engines
    .map((e, i) => {
      const picks = room?.table.seats.filter((p) => p.online && p.mark === i) || [];
      const mine = room?.table.seats[room.me].mark === i;
      const damaged = e.hp > 0 && e.hp <= e.max / 3;
      return `<button class="p-engine ${target === i ? 'selected' : ''} ${damaged ? 'damaged' : ''}" data-p="target" data-zone="${i}" ${e.hp ? '' : 'disabled'} aria-pressed="${wait ? mine : i === target}">
    <span class="site-number">${!e.hp ? 'Down' : target === i ? 'Target' : wait ? (mine ? 'Undo pick' : 'Suggest') : 'Tap to aim'}</span>
    ${reactor(i)}
    ${picks.length ? `<span class="marks" aria-label="${picks.map(name).join(', ')} suggest this target">${picks.map((m) => avatar(m.id)).join('')}</span>` : ''}
    <strong>${LOCATIONS[e.loc].name}</strong>
    <span class="p-health">${e.hp ? `${e.hp} health` : 'Destroyed'}</span>
    ${bar(e.hp, e.max)}
    <span class="perk">${!e.hp ? icon('yes') : mine ? 'Your pick' : e.reward === 'short' ? 'Easiest to break' : e.reward === 'time' ? '+2 min if broken' : '+4 dice if broken'}</span>
  </button>`;
    })
    .join('')}</div>`;
}
function watching(s: Party, room?: Phones) {
  const turn = s.turn % s.players.length;
  return !!room && room.me !== turn && !(room.host && !room.table.seats[turn].online);
}
function commands(s: Party, target: number, room?: Phones) {
  const p = currentPlayer(s),
    d = HEROES[p.id],
    next = nextPlayer(s);
  const fin = s.phase === 'final';
  const place = fin ? 'Doom' : LOCATIONS[s.engines[target].loc].name;
  const remaining = s.limit - s.clock,
    cost = ticks(s);
  const canHelp = canPlay(s, 'assist', target);
  const best = suggest(s, target);
  const wait = watching(s, room);
  const me = room?.table.seats[room.me];
  const calls = room?.table.seats.filter((x) => x.online && x.call) || [];
  const hits = calls.filter((x) => x.call === 'hit').length;
  const opinions =
    calls.length === 1
      ? `${name(calls[0])} suggests ${hits ? 'an attack' : 'Team up'}.`
      : calls.length
        ? `Attack · ${hits}  /  Team up · ${calls.length - hits}`
        : '';
  const active = room && room.me !== s.turn % s.players.length;
  const labels = { power: 'Power hit', strike: 'Attack', assist: 'Team up' };
  const help = cost > 1 ? `Save ${cost - 1} min` : s.plan === 'armor' ? 'Block armour' : 'Stop dice loss';
  const extra = {
    cap: `+2 dice for ${name(next)}`,
    iron: 'Biggest roll',
    thor: '+2 hits',
    hulk: 'Doubles hit for 3',
    widow: 'Reroll blanks',
    witch: s.clock ? '+1 min' : 'Time already full',
  }[p.id];
  const description = {
    strike: `Roll ${diceCount(s, false)} dice`,
    power: p.ready ? `${diceCount(s, true)} dice · ${extra}` : fin ? 'Already used' : 'Recharges vs Doom',
    assist: canHelp
      ? `${help} · +2 dice for ${name(next)}`
      : s.countered
        ? 'Doom blocked'
        : fin
          ? 'Already used'
          : 'Recharges vs Doom',
  };
  const urgent = remaining <= cost && s.ap === 1;
  const suggested =
    best === 'assist'
      ? urgent
        ? 'Team up to keep the clock above zero.'
        : `Ask ${name(next)} if they want 2 extra dice.`
      : s.turn === 0 && s.ap === 2
        ? 'Tap Power hit. Each star deals 1 damage.'
        : s.armor
          ? `Doom blocks the first ${s.armor} hit${s.armor === 1 ? '' : 's'}.`
          : urgent
            ? 'Last move before midnight. Make it count!'
            : fin
              ? p.ready
                ? 'Your power is back. Use it on Doom.'
                : 'Bring Doom’s health to zero.'
              : s.engines[target].hp <= 4
                ? 'Try to finish this engine.'
                : 'Keep hitting the gold target.';
  const advice = wait
    ? `${next.id === me!.id ? 'You’re next. ' : ''}${fin ? 'Suggest a move.' : me?.mark !== undefined ? 'Your pick is marked. Tap again to undo.' : 'Tap an engine to suggest a target.'}`
    : suggested;
  const action = (a: Action) => {
    const ready = canPlay(s, a, target);
    const chosen = a === best;
    const symbol = a === 'power' ? 'bolt' : a === 'strike' ? 'dice' : 'shield';
    return `<button class="${chosen ? 'best' : ''}" data-p="move" data-move="${a}" ${ready ? '' : 'disabled'}>
      ${icon(symbol)}<span><b>${labels[a]}${chosen && a !== 'assist' ? `<i> · ${place}</i>` : ''}</b><small>${description[a]}</small></span>${chosen ? icon('right') : ''}
    </button>`;
  };
  const call = (id: 'hit' | 'help', label: string) =>
    `<button data-p="call" data-call="${id}" aria-pressed="${id === me?.call}">${icon(id === me?.call ? 'yes' : id === 'hit' ? 'bolt' : 'shield')}<span><b>${label}</b><small>${id === 'hit' ? `Hit ${place}` : description.assist}</small></span></button>`;
  const order: Action[] = ['strike', 'power', 'assist'];
  return `<div class="command" style="${art(p.id)}">
    <div class="command-top">
    ${avatar(p.id)}<div class="active-player"><small>${wait ? 'Playing now' : active ? 'Offline · Play for' : room ? 'Your turn' : s.ap === 2 && s.turn ? 'Pass to' : 'Your turn'}${p.name ? ' · ' + d.name : ''}</small>
    <strong>${name(p)}</strong></div>
    <div class="actions-left">${s.ap} move${s.ap === 1 ? '' : 's'} left</div>
    <button class="p-plain" data-p="log" aria-label="Recent moves">${icon('log')}</button></div>
    <div class="tip" aria-live="polite">${advice} ${opinions ? `<strong class="chants">${opinions}</strong>` : ''}</div>
    ${
      wait
        ? `<div class="commands calls">${call('hit', 'Suggest attack')}${canHelp ? call('help', 'Suggest team up') : ''}</div>`
        : `<div class="commands moves">${action(best)}${order
            .filter((a) => a !== best)
            .map(action)
            .join('')}</div>`
    }
  </div>`;
}
function vote(s: Party, room?: Phones) {
  const members = room?.table.seats || [];
  const voted = members.filter((p) => p.vote);
  const mine = members[room?.me ?? -1]?.vote;
  const cost = s.ap === 0 ? ticks(s) : 0;
  const time = s.limit - s.clock - cost;
  const message = !rewind(s)
    ? 'You have all your time. Choose Team strike.'
    : time <= 0
      ? time + rewind(s) > 0
        ? 'Choose More time to survive this turn.'
        : 'Midnight will strike after this vote.'
      : 'Compare Doom’s health and the time you’ll have left.';
  const choices = [
    {
      move: 'salvo',
      title: 'Team strike',
      symbol: 'bolt',
      benefit: `Hit for ${salvo(s)}`,
      boss: s.boss - salvo(s),
      left: time,
    },
    {
      move: 'rewind',
      title: 'More time',
      symbol: 'time',
      benefit: `+${rewind(s)} min`,
      boss: s.boss,
      left: time + rewind(s),
    },
  ] as const;
  return `<div class="arena-vote">
    <div class="p-over">Shield down &nbsp; / &nbsp; Free team vote</div>
    <h1>Hit Doom or buy time?</h1>
    <p>${message}</p>
    <div class="vote-choices">
      ${choices
        .map(
          (
            o,
          ) => `<button data-p="move" data-move="${o.move}" aria-pressed="${mine === o.move}" ${o.move === 'rewind' && !rewind(s) ? 'disabled' : ''}>
        ${icon(mine === o.move ? 'yes' : o.symbol)}<strong>${o.title}</strong><b>${o.benefit}</b>
        <span>Doom · ${o.boss} health</span><span class="${o.left <= 0 ? 'fatal' : ''}">${o.left <= 0 ? 'Midnight · Lose' : o.left + ' min left'}</span>
      </button>`,
        )
        .join('')}
    </div>
    ${cost ? `<small>Time shown after this turn (−${cost} min).</small>` : ''}
    ${
      room
        ? `<div class="voters">${members.map((p) => `<span class="${p.vote ? 'voted' : ''}" aria-label="${name(p)} ${p.vote ? 'voted' : 'waiting'}">${avatar(p.id)}${p.vote ? icon('yes') : ''}</span>`).join('')}</div>
      <strong role="status">${mine ? 'Vote in · ' : ''}${voted.length} of ${members.length} voted</strong>`
        : ''
    }
    <p>${room ? (mine ? 'You can change your vote until the last player votes.' : 'Vote on your phone. The team’s choice is revealed together.') : 'Point left or right on three. Tap the majority’s choice.'} ${name(currentPlayer(s))} breaks a tie.</p>
    ${room?.host && mine ? '<button class="btn" data-p="count">Finish vote now</button>' : ''}
    </div>`;
}
function results(s: Party, room?: Phones) {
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
  return `<div class="p-results ${won ? 'won' : ''}"><div class="p-over">Round ${round(s)} &nbsp; / &nbsp; ${s.limit - s.clock} min left</div>
    <h1>${won ? 'Heroes win' : 'Doom wins'}</h1><p>${
      won
        ? `${name(currentPlayer(s))} landed the final hit. ${count(s.limit - s.clock, 'minute')} to spare.`
        : down(s) < 2
          ? 'Midnight. Doom’s shield held. Try focusing on just two engines.'
          : `Midnight. Doom had ${s.boss} HP left.`
    }</p>
    <ul>${awards.join('')}</ul>
    <div class="after-credits">${won ? 'The city wakes up to two suns. One of them is getting closer.' : 'In another Manhattan, the clock starts counting backwards.'}</div>
    <button class="post-link" data-p="credits">${icon('play')} Post-credits scene</button>
    <div class="row">${
      room
        ? room.host
          ? room.table.seats.every((m) => m.online)
            ? '<button class="gold" data-p="begin">Rematch</button>'
            : '<button class="gold" data-p="new-lobby">New room</button>'
          : '<span>Host can start a rematch</span>'
        : `<button class="gold" data-p="again">Rematch ${icon('right')}</button><button class="btn" data-p="roster">Change team</button>`
    }
      <button class="btn ghost" data-p="home">Title</button></div></div>`;
}
function credits(s: Party) {
  const guest = name(currentPlayer(s));
  const occasion = new Date().getMonth() === 11 ? 'Christmas dinner' : 'dinner';
  const friend = name(nextPlayer(s));
  const options = [
    [
      'One extra guest',
      `Halfway through ${occasion}, a portal opens. <strong>${guest}</strong> steps through.`,
      `${guest} is already at the table.`,
      'One question to tell them apart. What do you ask?',
    ],
    [
      'The other group chat',
      `<strong>${friend}</strong> gets a message from a second version of the group chat.`,
      `“Whatever you do, don’t let ${guest} open the last present.”`,
      `${guest}, you’ve got ten seconds. What’s in that box?`,
    ],
    [
      'A very strange receipt',
      `A dinner bill lands in front of <strong>${guest}</strong>. It’s dated tomorrow.`,
      `The last item reads “One Manhattan, slightly damaged.” ${friend} has already left.`,
      `${friend}, what’s your excuse?`,
    ],
    [
      'The wrong timeline',
      `The lights flicker. Everyone remembers ${occasion} except <strong>${guest}</strong>.`,
      `In their universe, ${friend} cooked the whole meal.`,
      `What dish gives away the fake timeline?`,
    ],
  ];
  const [title, opening, twist, question] =
    options[(s.turn + s.players.length + currentPlayer(s).damage) % options.length];
  return `<div class="post-scene">
    <div class="p-over">Road to Secret Wars &nbsp; / &nbsp; Earth 02</div>
    <h2>${title}</h2>
    <p>${opening}</p>
    <p>${twist}</p>
    <p class="post-question">${question}</p>
    <button class="gold" data-m="close">Back to results</button>
  </div>`;
}
function board(s: Party, target: number, room?: Phones) {
  const final = s.phase === 'final',
    wait = watching(s, room);
  const danger = s.phase !== 'end' && s.limit - s.clock <= Math.max(4, ticks(s));
  return `<div class="party-page battlefield ${s.phase} ${danger ? 'danger' : ''}">${head(s)}
    ${
      s.phase === 'vote'
        ? vote(s, room)
        : s.phase === 'end'
          ? results(s, room)
          : `<div class="arena">
      <div class="objective">
        ${progress(s)}
        <h1>${final ? 'Defeat Doom' : down(s) ? 'Destroy one more engine' : 'Destroy any 2 engines'}</h1>
        <p>${final ? 'Get his health to zero before midnight.' : down(s) ? 'One more and the whole team can hit Doom.' : 'Break his shield so you can hit Doom.'}</p>
      </div>
      ${city(s, target, wait, room)}
      <div class="intel">
        <div role="status" class="recap">${s.recap ? safe(s.recap) : wait ? 'Your teammate controls the gold target.' : 'Gold marks your target. Tap another to switch.'}</div>
        <div class="turn-cost">${icon('time')} ${s.ap === 2 ? 'After two moves' : 'After this move'} <b>−${ticks(s)} min${!s.countered && s.plan === 'armor' ? ' · 3 armour' : !s.countered && s.plan === 'drain' ? ' · −2 dice' : ''}</b></div>
      </div>
      ${commands(s, target, room)}
      <div class="turn-order">${s.players
        .map((_, i) => {
          const p = s.players[(s.turn + i) % s.players.length];
          return `<span>${avatar(p.id)}<span>${i === 0 ? 'Now · ' : i === 1 ? 'Next · ' : ''}${name(p)}${room?.table.seats[room.me]?.id === p.id ? ' (you)' : ''}</span></span>`;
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
  let room: Phones | undefined;
  let connecting = false;
  let nickname = '',
    code = '';
  let revision = 0,
    seed: number | null = null;
  const draw = () => {
    if (connecting || (room && (!state || room.status !== 'live'))) {
      const content = room ? roomView(room) : connectView(code, nickname);
      root.innerHTML = `<div class="party-page phone-page">${head()}${content}</div>`;
    } else root.innerHTML = state ? board(state, target, room) : setup(squad);
  };
  function resetRoom() {
    room?.leave();
    room = undefined;
    state = null;
    seed = null;
    revision = 0;
    if (joinCode()) history.replaceState(null, '', location.pathname + location.search);
  }
  function phones(requested = '') {
    resetRoom();
    code = requested;
    connecting = true;
    draw();
    window.scrollTo(0, 0);
  }
  function connect(ticket: ReturnType<typeof newTicket>) {
    connecting = false;
    const current = new Phones(ticket, () => {
      if (room === current) sync();
    });
    room = current;
    room.connect();
  }
  function tryResume() {
    const saved = restoreTicket(),
      requested = joinCode();
    if (saved && (!requested || saved.code === requested)) connect(saved);
    else if (requested) phones(requested);
    else return false;
    return true;
  }
  // Resolve moves locally on every device. If a phone was asleep for several
  // actions, jump straight to the latest position instead of replaying a queue.
  function sync() {
    if (!room || busy) return;
    const table = room.table;
    if (room.status !== 'live') return draw();
    const previous = state,
      next = replay(table);
    const last = table.steps.at(-1);
    const single = last && previous && next && table.seed === seed && table.steps.length === revision + 1;
    const changed = table.seed !== seed || table.steps.length !== revision;
    state = next;
    revision = table.steps.length;
    seed = table.seed;
    if (!next) return draw();
    target = focus(next, table.aim ?? last?.target);
    if ((!previous || changed) && (!previous || previous.phase === 'end')) {
      deps.close();
      window.scrollTo(0, 0);
    }
    if (single) {
      const actor = currentPlayer(previous);
      const final = previous.phase === 'final';
      if (last.target >= 0 && previous.phase === 'engines') {
        root.querySelectorAll<HTMLElement>('.p-engine').forEach((el) => {
          const aimed = Number(el.dataset.zone) === last.target;
          el.classList.toggle('selected', aimed);
          if (previous.engines[Number(el.dataset.zone)].hp)
            el.querySelector('.site-number')!.textContent = aimed
              ? 'Target'
              : watching(previous, room)
                ? 'Suggest'
                : 'Tap to aim';
        });
      }
      void animate(next, actor, final, playParty(previous, last.move, last.target));
    } else draw();
  }
  function resetTarget() {
    if (state) target = focus(state);
  }
  function persist() {
    if (room) return;
    try {
      if (state?.phase === 'end') localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ ...state, target }));
    } catch {
      /* private browsing */
    }
  }
  function open(resume: boolean) {
    connecting = false;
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
    const actor = currentPlayer(s);
    const final = s.phase === 'final';
    const beats = playParty(s, a, target);
    if (s.phase !== 'engines' || !s.engines[target]?.hp) resetTarget();
    persist();
    await animate(s, actor, final, beats);
  }
  async function animate(s: Party, actor: Seat, final: boolean, beats: Beat[]) {
    busy = true;
    root.inert = true;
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
            const hp = e.target < 0 ? s.boss : s.engines[e.target].hp;
            const blast = e.amount > 0 && hp === 0;
            const duration = speed === 'fast' ? (blast ? 530 : 310) : blast ? 1000 : 590;
            if (!deps.reduce()) {
              fire(
                node,
                HEROES[actor.id].color,
                duration,
                blast,
                final,
                final && blast ? s.players.map((p) => HEROES[p.id].color) : [],
              );
              await new Promise((r) => setTimeout(r, duration * 0.24));
            }
            const label = document.createElement('span');
            label.className = 'damage-pop';
            label.textContent = e.amount ? `−${e.amount}` : 'Miss';
            node.append(label);
            node.classList.add('impact');
            sfx(blast ? 'boom' : e.amount ? 'hit' : 'click');
            const value = node.querySelector('.p-health, .boss-dial strong');
            if (value) value.textContent = final ? String(hp) : hp ? hp + ' health' : 'Destroyed';
            const meter = node.querySelector<HTMLElement>('.meter i');
            if (meter) meter.style.width = (100 * hp) / (final ? s.maxBoss : s.engines[e.target].max) + '%';
            if (final)
              node
                .querySelector<HTMLElement>('.boss-dial')
                ?.style.setProperty('--health', `${(100 * hp) / s.maxBoss}%`);
            if (blast && !deps.reduce()) node.classList.add('shattered');
            await new Promise((r) => setTimeout(r, duration * 0.76));
          }
        } else {
          const special = e.theme === 'power';
          const tally = e.theme === 'rally' ? room?.table.result : undefined;
          const verdict = tally
            ? `${tally[0] === tally[1] ? 'Tie broken' : s.vote === 'salvo' ? 'Team strike' : 'More time'} · ${Math.max(...tally)}–${Math.min(...tally)}. `
            : '';
          const assembled = e.theme === 'rally' || e.theme === 'win' ? s.players.map((p) => p.id) : undefined;
          await cinematic(
            deps.banner,
            special && final ? 'ultimate' : e.theme,
            e.title,
            verdict + e.sub,
            speed,
            special ? actor.id : undefined,
            assembled,
          );
        }
      }
    } finally {
      busy = false;
      root.inert = false;
      draw();
      if (room && (room.table.steps.length !== revision || room.table.seed !== seed)) sync();
      if (s.phase === 'end' || s.phase === 'vote') window.scrollTo(0, 0);
    }
  }
  root.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const seat = squad.find((p) => p.id === input.dataset.seat);
    if (seat) seat.name = input.value;
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).id === 'room-code')
      root.querySelector<HTMLButtonElement>('[data-p=join]')?.click();
  });
  function menu() {
    deps.dialog(`<h2>${room ? 'Room ' + room.code : 'Party Mode'}</h2>
      ${room ? `<p>${room.table.seats.map((p, i) => name(p) + (i === room!.me ? ' (you)' : '') + (!p.online ? ' (offline)' : '')).join(' · ')}</p>` : ''}
      <div class="menu-list">
      <button class="btn primary" data-m="close">Resume</button>
      <button class="btn" data-p="help">How to play</button>
      <button class="btn" data-p="log">Recent moves</button>
      <button class="btn" data-m="settings">Settings</button>
      <button class="btn ghost" data-p="home">${room ? (room.host ? 'Close room' : 'Leave room') : state?.phase === 'end' ? 'Back to title' : 'Save and quit to title'}</button></div>`);
  }
  const submit = (e: Event) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-p]');
    if (!b || busy) return;
    const id = b.dataset.id as HeroId;
    sfx('click');
    switch (b.dataset.p) {
      case 'practice':
        deps.dialog(
          practice(Number(b.dataset.step || '0'), b.dataset.choice === 'rewind' ? 'rewind' : 'salvo'),
        );
        document
          .querySelector<HTMLButtonElement>('.practice .gold, .trial-vote button')
          ?.focus({ preventScroll: true });
        return;
      case 'host':
      case 'join': {
        nickname = root.querySelector<HTMLInputElement>('#nickname')!.value.trim();
        const requested = root.querySelector<HTMLInputElement>('#room-code')!.value.trim().toUpperCase();
        if (b.dataset.p === 'join' && !validCode(requested)) {
          root.querySelector('.entry-error')!.textContent = 'Enter the six characters on the host’s screen.';
          return;
        }
        connect(newTicket(nickname, b.dataset.p === 'host' ? undefined : requested));
        return;
      }
      case 'retry':
        room?.connect();
        return;
      case 'shared':
        resetRoom();
        open(false);
        return;
      case 'new-lobby':
      case 'change':
        phones();
        return;
      case 'drop':
        room?.dispatch({ kind: 'drop', index: Number(b.dataset.index) });
        return;
      case 'hero':
        room?.dispatch({ kind: 'hero', id });
        return;
      case 'copy':
        if (room) {
          const url = invite(room.code);
          void (async () => {
            try {
              await navigator.clipboard.writeText(url);
              b.textContent = 'Link copied';
            } catch {
              deps.dialog(
                `<h2>Share this link</h2><p style="overflow-wrap:anywhere;user-select:all">${safe(url)}</p>`,
              );
            }
          })();
        }
        return;
      case 'begin':
        room?.dispatch({ kind: 'start', seed: crypto.getRandomValues(new Uint32Array(1))[0] });
        return;
      case 'call':
        room?.dispatch({ kind: 'call', call: b.dataset.call === 'hit' ? 'hit' : 'help' });
        return;
      case 'count':
        room?.dispatch({ kind: 'count' });
        return;
      case 'home':
        if (room?.host && room.status === 'live' && room.table.seats.length > 1 && state?.phase !== 'end') {
          deps.dialog(
            `<h2>Close the room?</h2><p>This ends the session for everyone.</p><div class="row"><button class="btn primary" data-m="close">Stay</button><button class="btn" data-p="leave">Close room</button></div>`,
          );
          return;
        }
        if (room && !room.host && state && state.phase !== 'end' && room.status === 'live') {
          deps.dialog(
            `<h2>Leave this game?</h2><p>The host will take your turns. To reconnect later, reload this tab instead.</p><div class="row"><button class="btn primary" data-m="close">Stay</button><button class="btn" data-p="leave">Leave</button></div>`,
          );
          return;
        }
      // fall through
      case 'leave':
        deps.close();
        resetRoom();
        connecting = false;
        deps.title();
        return;
      case 'size': {
        const count = Number(b.dataset.size);
        if (squad.length > count) squad = squad.slice(0, count);
        for (const id of HERO_IDS) {
          if (squad.length >= count) break;
          if (!squad.some((p) => p.id === id)) squad.push({ id, name: '' });
        }
        draw();
        return;
      }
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
        if (!state) return;
        if (room) return room.dispatch({ kind: 'aim', target: Number(b.dataset.zone) });
        target = Number(b.dataset.zone);
        persist();
        draw();
        return;
      case 'move':
        if (room) room.dispatch({ kind: 'move', move: b.dataset.move as Move, target });
        else if (state) void play(state, b.dataset.move as Move);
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
  return { open, phones, tryResume, practice: () => deps.dialog(practice(0)) };
}
