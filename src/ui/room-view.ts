import qr from 'qrcode-generator';
import { HEROES, HERO_IDS } from '../core/data';
import { kits } from '../core/heroes';
import { playerName } from '../core/party';
import { levels } from '../core/world';
import { invite, type Phones } from './phones';
import { art, icon, musicButton, safe } from './presentation';
import { face, seatTitle } from './views';

const head = (label = 'Back') =>
  `<header class="p-head"><button class="b-icon" data-p="home" aria-label="${label}">${icon('back')}</button>${musicButton()}</header>`;

export function connectView(code = '', nickname = '') {
  return `${head()}<main class="phones">
    <h1>${code ? 'Get in here' : 'Play on your phones'}</h1>
    <p>${code ? 'Doom’s already started. Add your name and join.' : 'One phone each. No app, no sign-up. It also works if you’re not in the same room.'}</p>
    <div class="phone-form">
      <label>Your name<input id="nickname" maxlength="16" autocomplete="given-name" placeholder="What do people call you?" value="${safe(nickname)}"></label>
      ${code ? '' : `<button class="b-gold" data-p="host">${icon('plus')} Start a room</button><div class="separator">or join a friend’s</div>`}
      <div class="join-line">
        <label>Room code<input id="room-code" maxlength="6" autocapitalize="characters" inputmode="text" autocomplete="off" spellcheck="false" value="${safe(code)}" placeholder="6 characters"></label>
        <button class="${code ? 'b-gold' : 'b-plain'}" data-p="join">Join</button>
      </div>
      <div role="alert" class="entry-error"></div>
    </div></main>`;
}

function qrCode(code: string) {
  const q = qr(0, 'M');
  q.addData(invite(code));
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true });
}
export function roomView(room: Phones, picker: string) {
  if (room.gaps.length)
    return `${head()}<main class="phones"><h1>They’ve started</h1>
      <p>Somebody’s phone has dropped out. Take over their hero?</p>
      <div class="room-list">${room.gaps
        .map(
          (g) =>
            `<button data-p="takeover" data-index="${g.index}" style="${art(g.id)}">${face(g.id)}<span><b>${HEROES[g.id].name}</b><small>${g.name ? `${safe(g.name)} was playing` : 'Nobody’s playing them'}</small></span>${icon('right')}</button>`,
        )
        .join('')}</div></main>`;
  if (room.status !== 'live')
    return `${head()}<main class="phones">
    <h1>${room.status === 'failed' ? 'Lost the room' : room.host ? 'Opening your room' : 'Finding the room'}</h1>
    <p role="status">${safe(room.notice) || 'This takes a few seconds.'}</p>
    ${room.status === 'failed' ? '<button class="b-gold" data-p="retry">Try again</button>' : ''}
    <button class="b-plain" data-p="phones">Use a different code</button>
    <button class="b-text" data-p="shared">Share one screen instead</button>
  </main>`;
  const t = room.table;
  const members = t.seats;
  const mine = members[room.me];
  const ready = members.length >= 2 && members.every((s) => s.online);
  return `${head('Leave')}<main class="phones lobby">
    <h1>${room.host ? 'Get everyone in' : 'You’re in'}</h1>
    <div class="invitation">
      ${room.host ? `<div class="qr" role="img" aria-label="Scan to join room ${room.code}">${qrCode(room.code)}</div>` : ''}
      <div><small>${room.host ? 'Scan it, or enter this code' : 'Room code'}</small>
      <strong class="room-number">${room.code}</strong>
      <button class="b-plain" data-p="copy">Send the link</button></div>
    </div>
    ${room.notice ? `<p role="alert">${safe(room.notice)}</p>` : ''}
    <div class="room-list">${members
      .map((m, i) => {
        const title = seatTitle(m.best);
        return `<div style="${art(m.id)}">${face(m.id)}
        <span><b>${safe(playerName(m))}${i === room.me ? ' (you)' : ''}</b>
        <small>${m.name ? HEROES[m.id].name : kits[m.id].style}</small>${title ? `<small>${title} · ${m.best!.toLocaleString('en')}</small>` : ''}</span>
        <em class="${m.online ? '' : 'away'}">${!m.online ? 'Offline' : i === 0 ? 'Host' : 'Ready'}</em>
        ${room.host && i !== 0 ? `<button class="b-icon" aria-label="Remove ${safe(playerName(m))}" data-p="drop" data-index="${i}">${icon('exit')}</button>` : ''}
      </div>`;
      })
      .join('')}</div>
    <details class="room-pick"><summary>Change hero <b>${HEROES[mine.id].name}</b></summary>
      <div>${HERO_IDS.map((id) => {
        const taken = members.some((s) => s.id === id);
        return `<button data-p="hero" data-id="${id}" ${taken ? 'disabled' : ''} style="${art(id)}">${face(id)}<b>${HEROES[id].name}</b>
        <small>${taken ? (id === mine.id ? 'You' : 'Taken') : kits[id].style}</small></button>`;
      }).join('')}</div>
    </details>
    ${
      room.host
        ? `${picker}<button class="b-gold" data-p="begin" ${ready ? '' : 'disabled'}>${ready ? `Start with ${members.length} heroes` : members.length < 2 ? 'Waiting for a friend' : 'Waiting for someone to reconnect'}</button>`
        : `<p role="status">${levels[t.setup.level].name} game. Waiting for ${safe(playerName(members[0]))} to start.</p>`
    }
  </main>`;
}
