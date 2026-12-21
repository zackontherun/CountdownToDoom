import qr from 'qrcode-generator';
import { HEROES, HERO_IDS } from '../core/data';
import { playerName, powerInfo } from '../core/party';
import { safe, art, icon } from './presentation';
import { invite, type Phones } from './phones';

export const mission = `<div class="mission">
  <div><b>1</b><span>Destroy <strong>any 2 engines</strong> to break Doom’s shield.</span></div>
  <div><b>2</b><span>Hit <strong>Doom</strong> until his health reaches zero.</span></div>
  <div>${icon('time')}<span>You get two moves. Then time drops and the next player goes. Win before zero.</span></div>
</div>`;

export function connectView(code = '', nickname = '') {
  return `<main class="phones">
    <div class="p-over">2–6 players &nbsp; / &nbsp; One phone each</div>
    <h1>${code ? 'Join your friends' : 'Play together'}</h1>
    <p>Everyone’s on one team. Gold shows a suggested move.</p>
    ${mission}
    <div class="phone-form">
      <label>Your name <small>Optional</small><input id="nickname" maxlength="16" autocomplete="off" placeholder="Use my hero’s name" value="${safe(nickname)}"></label>
      ${!code ? `<button class="gold" data-p="host">${icon('plus')} Create room</button><div class="separator">or join a friend</div>` : ''}
      <div class="join-line">
        <label>Room code<input id="room-code" maxlength="6" autocapitalize="characters" inputmode="text" autocomplete="off" spellcheck="false" value="${safe(code)}" placeholder="6 letters or digits"></label>
        <button class="${code ? 'gold' : 'btn'}" data-p="join">Join room ${icon('right')}</button>
      </div>
      <div role="alert" class="entry-error"></div>
    </div>
    <p class="muted">Use nicknames and keep the host’s screen open. The same Wi-Fi works best.</p></main>`;
}

function qrCode(code: string) {
  const q = qr(0, 'M');
  q.addData(invite(code));
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
}
export function roomView(room: Phones) {
  if (room.status !== 'live')
    return `<main class="phones">
    <div class="p-over">Play on your phones</div>
    <h1>${room.status === 'failed' ? 'Connection lost' : room.host ? 'Opening room…' : 'Joining room…'}</h1>
    <p role="status">${safe(room.notice) || 'This can take a few seconds.'}</p>
    ${room.status === 'failed' ? '<button class="gold" data-p="retry">Try again</button>' : ''}
    <button class="btn" data-p="change">Back to room setup</button>
    <button class="btn ghost" data-p="shared">Share one screen</button>
  </main>`;
  const members = room.table.seats;
  const mine = members[room.me];
  const ready = members.length >= 2 && members.every((s) => s.online);
  return `<main class="phones lobby">
    <div class="p-over">Party room &nbsp; / &nbsp; ${members.length} of 6 players</div>
    <h1>${room.host ? 'Invite your friends' : 'You’re in'}</h1>
    <div class="invitation">
      ${room.host ? `<div class="qr" role="img" aria-label="Scan to join room ${room.code}">${qrCode(room.code)}</div>` : ''}
      <div><small>${room.host ? 'Scan or enter this code' : 'Room code'}</small>
      <strong class="room-number">${room.code}</strong>
      <button class="btn" data-p="copy">Copy invite link</button></div>
    </div>
    ${room.notice ? `<p role="alert">${safe(room.notice)}</p>` : ''}
    <div class="room-list">${members
      .map(
        (m, i) =>
          `<div><i class="portrait power-tile" style="${art(m.id)}"></i>
        <span><b>${safe(playerName(m))}${i === room.me ? ' · You' : ''}</b>
        <small>${m.name ? HEROES[m.id].name : HEROES[m.id].role}</small></span>
        <em class="${m.online ? '' : 'away'}">${!m.online ? 'Offline' : i === 0 ? 'Host' : 'Ready'}</em>
        ${room.host && i !== 0 ? `<button aria-label="Remove ${safe(playerName(m))}" data-p="drop" data-index="${i}">${icon('exit')}</button>` : ''}
      </div>`,
      )
      .join('')}</div>
    <details class="room-pick"><summary>Change my hero · ${HEROES[mine.id].name}</summary>
      <div>${HERO_IDS.map(
        (id) => `<button data-p="hero" data-id="${id}" ${members.some((s) => s.id === id) ? 'disabled' : ''}>
        <i class="portrait power-tile" style="${art(id)}"></i><b>${HEROES[id].name}</b>
        <small>${powerInfo(id, false).detail}</small></button>`,
      ).join('')}</div>
    </details>
    ${
      room.host
        ? `<button class="gold" data-p="begin" ${ready ? '' : 'disabled'}>${ready ? 'Start game ' + icon('right') : members.length < 2 ? 'Waiting for a friend' : 'Waiting for reconnection'}</button>
    <p>You go first. Keep this screen open.</p>`
        : `<p role="status">Waiting for ${safe(playerName(members[0]))} to start. Watch for your turn on this phone.</p>`
    }
  </main>`;
}
