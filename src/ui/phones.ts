import Peer from 'peerjs';
import { Relay, type Channel } from './relay';
import { HERO_IDS } from '../core/data';
import { current, type Step } from '../core/party';
import {
  addPlayer,
  applyIntent,
  countVotes,
  frameFor,
  gameOf,
  newTable,
  pack,
  playable,
  undecided,
  validTable,
  type Intent,
  type Table,
} from '../core/table';
import type { HeroId } from '../core/types';

const storage = 'ctd-phones-2';
const FRESH = 45 * 60 * 1000; // come back within this long and your seat is still yours
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const random = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => alphabet[x % alphabet.length]).join('');
export const validCode = (code: string) => /^[A-HJ-NP-Z2-9]{6}$/.test(code);
// New rules, new rooms: an old tab can't join a new game by accident.
const prefix = 'countdowntodoom-v2-';
export const invite = (code: string) =>
  location.origin +
  location.pathname +
  (['localhost', '127.0.0.1'].includes(location.hostname) ? location.search : '') +
  '#join=' +
  code;
export const joinCode = () => location.hash.match(/^#join=([A-HJ-NP-Z2-9]{6})$/i)?.[1]?.toUpperCase() || '';
type Ticket = {
  code: string;
  name: string;
  secret: string;
  hosting: boolean;
  best?: number;
  at?: number;
  lost?: boolean; // the room couldn't be found last time
  saved?: { table: Table; keys: string[] };
};
export type Gap = { index: number; id: HeroId; name: string };
type Wire =
  | { type: 'join'; secret: string; name: string; best?: number; seat?: number }
  | { type: 'action'; input: Intent; seed: number | null; revision: number }
  | { type: 'frame'; table: Omit<Table, 'steps'> & { steps: string }; index: number }
  | { type: 'gaps'; open: Gap[] }
  | { type: 'error'; reason: string }
  | { type: 'ping' | 'pong' | 'leave' };

export function restoreTicket(): Ticket | null {
  try {
    const data = JSON.parse(localStorage.getItem(storage) || 'null') as Ticket | null;
    if (!data || !validCode(data.code) || !(Date.now() - (data.at ?? 0) < FRESH)) return null;
    if (data.hosting && (!data.saved || !validTable(data.saved.table) || !playable(data.saved.table))) return null;
    return data;
  } catch {
    return null;
  }
}
export function newTicket(name: string, code?: string, best = 0): Ticket {
  return { code: code || random(6), name: name.trim().slice(0, 16), secret: random(26), hosting: !code, best };
}
function send(c: Channel, message: Wire) {
  if (c.open) {
    try {
      c.send(JSON.stringify(message));
    } catch {
      c.close();
    }
  }
}
function parse(data: unknown): Wire | null {
  if (typeof data !== 'string' || data.length > 24000) return null;
  try {
    return JSON.parse(data) as Wire;
  } catch {
    return null;
  }
}

export class Phones {
  table: Table = newTable();
  gaps: Gap[] = []; // empty seats in a game that's already going
  me = -1;
  status: 'connecting' | 'live' | 'failed' = 'connecting';
  notice = '';
  private keys: string[] = [];
  private links = new Map<string, Channel>();
  private parent?: Channel;
  private peer?: Peer;
  private relay?: Relay;
  private fallbackTimer?: number;
  private cycle = 0;
  private timer?: number;
  private pulse?: number;
  private retryTimer?: number;
  private retryCount = 0;
  private sent = false;
  private last = new Map<Channel, number>();
  private opened = false;
  get host() {
    return this.ticket.hosting;
  }
  get code() {
    return this.ticket.code;
  }
  get pending() {
    return this.sent;
  }

  constructor(
    private ticket: Ticket,
    private update: () => void,
  ) {
    if (this.host) {
      this.me = 0;
      if (ticket.saved) {
        this.table = ticket.saved.table;
        this.keys = ticket.saved.keys;
        this.table.seats.forEach((s, i) => (s.online = i === 0));
      } else {
        addPlayer(this.table, ticket.name, ticket.best);
        this.keys = [ticket.secret];
      }
    }
  }

  private persist() {
    if (this.host) this.ticket.saved = { table: this.table, keys: this.keys };
    this.ticket.at = Date.now();
    try {
      localStorage.setItem(storage, JSON.stringify(this.ticket));
    } catch {
      /* optional recovery */
    }
  }
  connect() {
    this.shutdown();
    this.status = 'connecting';
    this.sent = false;
    this.notice = this.retryCount ? 'Reconnecting to the room…' : '';
    this.update();
    // Use a local PeerServer only for explicit loopback tests. Live games use
    // PeerJS Cloud signalling and browser data channels. No account required.
    const test = ['127.0.0.1', 'localhost'].includes(location.hostname)
      ? new URLSearchParams(location.search).get('peer')
      : null;
    const local = test === 'local' || test === 'relay';
    const cycle = this.cycle;
    const fallback = () => {
      if (cycle !== this.cycle || this.relay || (!this.host && this.status === 'live')) return;
      const service = new Relay(
        this.code,
        this.host,
        () => {
          if (this.relay !== service || !this.host || this.status === 'live') return;
          this.live();
          this.publish();
        },
        (c) => {
          if (this.relay !== service) return;
          if (this.host) this.accept(c);
          else if (this.status !== 'live') {
            const old = this.parent;
            this.join(c);
            old?.close();
          } else c.close();
        },
      );
      this.relay = service;
      service.start(local);
    };
    this.timer = window.setTimeout(
      () => this.retry('Couldn’t reach the room. Check the code and try the same Wi-Fi.'),
      20000,
    );
    this.pulse = window.setInterval(() => {
      const client = this.peer;
      if (client?.disconnected && !client.destroyed) {
        try {
          client.reconnect();
        } catch {
          /* Retry on next pulse. */
        }
      }
      for (const [c, time] of this.last) {
        if (Date.now() - time > 20000) {
          this.last.delete(c);
          c.close();
        } else if (this.host) send(c, { type: 'ping' });
      }
    }, 5000);
    if (this.host || test === 'relay') fallback();
    else this.fallbackTimer = window.setTimeout(fallback, 3200);
    if (test === 'relay') return;
    const server = local
      ? {
          host: location.hostname,
          port: 9000,
          path: '/',
          secure: false,
          config: { iceServers: [{ urls: 'stun:127.0.0.1:3478' }] },
        }
      : {};
    const id = prefix + this.code;
    let client: Peer;
    try {
      client = new Peer(this.host ? id : prefix + random(20), { ...server, debug: 0 });
    } catch {
      return fallback();
    }
    this.peer = client;
    client.on('error', (err) => {
      if (client !== this.peer) return;
      if (this.status === 'live' && this.host && err.type !== 'unavailable-id') return;
      if (this.status === 'live' && this.parent?.open) return;
      if (err.type === 'unavailable-id') return this.retry('Room code in use. Wait a few seconds and retry.');
      fallback();
    });
    client.on('disconnected', () => {
      if (this.peer !== client || this.status !== 'live') return;
      if (this.host) {
        this.notice = 'Reconnecting • New players may need to wait.';
        this.update();
      }
    });
    client.on('connection', (c) => {
      if (this.host && this.peer === client && c.serialization === 'raw') this.accept(c);
      else c.close();
    });
    client.on('open', () => {
      if (client !== this.peer) return;
      if (this.host) {
        this.live();
        this.publish();
      } else if (!this.parent) this.join(client.connect(id, { serialization: 'raw', reliable: true }));
    });
  }

  private live() {
    delete this.ticket.lost;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.fallbackTimer);
    this.status = 'live';
    this.notice = '';
    this.retryCount = 0;
    this.opened = true;
    this.persist();
  }
  private retry(reason: string) {
    this.shutdown();
    if ((this.opened || this.ticket.saved) && this.retryCount++ < 4) {
      this.status = 'connecting';
      this.notice = 'Reconnecting to the room…';
      this.retryTimer = window.setTimeout(() => this.connect(), 1800 + this.retryCount * 600);
      this.update();
    } else this.fail(reason);
  }
  private fail(reason: string) {
    this.shutdown();
    // Next time they open the game, start at the menu. Their seat still waits behind the room's own link.
    if (!this.host) {
      this.ticket.lost = true;
      this.persist();
    }
    this.status = 'failed';
    this.notice = reason;
    this.update();
  }
  private watch(c: Channel, receive: (msg: Wire) => void, close: () => void) {
    const cycle = this.cycle;
    let closed = false;
    const finish = () => {
      if (closed || this.cycle !== cycle) return;
      closed = true;
      this.last.delete(c);
      close();
    };
    c.on('open', () => this.last.set(c, Date.now()));
    c.on('error', finish);
    c.on('close', finish);
    c.on('data', (data) => {
      if (closed || this.cycle !== cycle) return;
      const m = parse(data);
      if (!m) return;
      this.last.set(c, Date.now());
      if (m.type === 'ping') send(c, { type: 'pong' });
      else if (m.type !== 'pong') receive(m);
    });
  }
  private join(c: Channel) {
    this.parent = c;
    c.on('open', () => {
      if (c !== this.parent) return c.close();
      const { name, secret, best } = this.ticket;
      send(c, { type: 'join', name, secret, best });
    });
    this.watch(
      c,
      (m) => {
        if (this.parent !== c) return;
        if (m.type === 'error')
          return this.fail(typeof m.reason === 'string' ? m.reason.slice(0, 160) : 'Room closed.');
        if (m.type === 'gaps') {
          if (!Array.isArray(m.open)) return;
          this.gaps = m.open
            .slice(0, 6)
            .filter((g) => g && Number.isInteger(g.index) && HERO_IDS.includes(g.id) && typeof g.name === 'string')
            .map((g) => ({ ...g, name: g.name.slice(0, 16) }));
          window.clearTimeout(this.timer);
          window.clearTimeout(this.fallbackTimer);
          return this.update();
        }
        if (m.type !== 'frame' || !m.table || typeof m.table.steps !== 'string') return;
        const table = { ...m.table, steps: m.table.steps ? m.table.steps.split('.') : [] } as Table;
        if (!validTable(table) || !Number.isInteger(m.index) || !table.seats[m.index]) return;
        this.gaps = [];
        this.table = table;
        this.me = m.index;
        this.sent = false;
        this.live();
        this.update();
      },
      () => {
        if (this.parent !== c) return;
        this.parent = undefined;
        if (this.status === 'live')
          this.retry('The host has dropped out. Ask them to open the game again on the same phone.');
      },
    );
  }
  private accept(c: Channel) {
    let secret = '';
    const reject = (reason: string) => {
      send(c, { type: 'error', reason });
      window.setTimeout(() => c.close(), 300);
    };
    this.watch(
      c,
      (m) => {
        if (!secret && m.type === 'join') {
          if (
            typeof m.name !== 'string' ||
            typeof m.secret !== 'string' ||
            !/^[A-HJ-NP-Z2-9]{26}$/.test(m.secret)
          )
            return;
          const index = this.keys.indexOf(m.secret);
          if (index === 0) return reject('That seat is reserved.');
          if (index < 0) {
            const best = Number.isInteger(m.best) ? Math.max(0, Math.min(99999, m.best!)) : 0;
            const over = gameOf(this.table)?.phase === 'end';
            if (this.table.seed !== null && !over) {
              // The game has started. A new phone can still pick up for one that dropped out.
              const seat = m.seat === undefined ? undefined : this.table.seats[m.seat];
              if (!seat || !m.seat || seat.online) {
                const open = this.table.seats.flatMap((q, i) => (i && !q.online ? [{ index: i, id: q.id, name: q.name }] : []));
                if (!open.length) return reject('They’ve already started. Wait for the next game.');
                return send(c, { type: 'gaps', open });
              }
              this.keys[m.seat] = m.secret;
              seat.online = true;
            } else {
              if (over) {
                // Late for the last game, in time for the next.
                this.table.seed = null;
                this.table.steps = [];
              }
              if (!addPlayer(this.table, m.name, best)) return reject('Room full. Six players are already here.');
              this.keys.push(m.secret);
            }
          } else this.table.seats[index].online = true;
          secret = m.secret;
          const old = this.links.get(secret);
          this.links.set(secret, c);
          old?.close();
          this.publish();
          return;
        }
        if (!secret || this.links.get(secret) !== c) return;
        const index = this.keys.indexOf(secret);
        if (m.type === 'leave') {
          if (this.table.seed === null) this.dispatch({ kind: 'drop', index });
          else c.close();
        } else if (m.type === 'action') {
          if (applyIntent(this.table, index, m.input, m.seed, m.revision)) this.publish();
          else this.frame(secret, c);
        }
      },
      () => {
        if (this.links.get(secret) !== c) return;
        this.links.delete(secret);
        const seat = this.table.seats[this.keys.indexOf(secret)];
        if (seat) {
          seat.online = false;
          delete seat.call;
          delete seat.mark;
          delete seat.vote;
          // Don't leave the others waiting for an answer that isn't coming.
          if (this.table.ask && this.keys.indexOf(secret) === this.table.ask.who) delete this.table.ask;
          if (gameOf(this.table)?.event && !undecided(this.table) && this.table.seats.some((q) => q.vote))
            countVotes(this.table);
          this.publish();
        }
      },
    );
  }
  private frame(secret: string, c: Channel) {
    const index = this.keys.indexOf(secret);
    const table = frameFor(this.table, index);
    send(c, { type: 'frame', table: { ...table, steps: table.steps.join('.') }, index });
  }
  /** Pick up for a phone that dropped out of a game in progress. */
  takeOver(index: number) {
    if (!this.parent?.open) return;
    const { name, secret, best } = this.ticket;
    send(this.parent, { type: 'join', name, secret, best, seat: index });
  }
  /** Host only: keep the game moving when a timer runs out or a phone has gone. */
  force(what: Step | 'votes' | 'ask') {
    if (!this.host || this.status !== 'live') return;
    const t = this.table;
    const s = gameOf(t);
    if (!s || s.phase === 'end') return;
    let ok = false;
    if (what === 'votes') ok = countVotes(t);
    else if (what === 'ask') ok = !!t.ask && delete t.ask;
    else {
      // Acts for whoever's step this is, whether or not their phone is there.
      const from = 'by' in what ? what.by : current(s);
      const seat = t.seats[from];
      const was = seat.online;
      seat.online = true;
      ok = applyIntent(t, from, { kind: 'step', step: pack(what) }, t.seed, t.steps.length);
      seat.online = was;
    }
    if (ok) this.publish();
  }
  private publish() {
    this.persist();
    this.links.forEach((c, secret) => this.frame(secret, c));
    this.update();
  }
  dispatch(input: Intent) {
    // One message at a time, except shouts and jump-ins, which mustn't wait their turn.
    const quick = input.kind === 'call' || (input.kind === 'step' && input.step[0] === 'j');
    if (this.status !== 'live' || (this.sent && !quick)) return;
    const seed = this.table.seed,
      revision = this.table.steps.length;
    if (!this.host) {
      if (!this.parent?.open) return this.retry('Host disconnected.');
      this.sent = true;
      send(this.parent, { type: 'action', input, seed, revision });
    } else if (applyIntent(this.table, 0, input, seed, revision)) {
      if (input.kind === 'drop') {
        const [secret] = this.keys.splice(input.index, 1);
        const c = this.links.get(secret);
        this.links.delete(secret);
        if (c) {
          send(c, { type: 'error', reason: 'The host removed your seat.' });
          window.setTimeout(() => c.close(), 300);
        }
      }
      this.publish();
    }
  }
  leave() {
    if (this.parent) send(this.parent, { type: 'leave' });
    this.links.forEach((c) => send(c, { type: 'error', reason: 'The host closed this room.' }));
    try {
      localStorage.removeItem(storage);
    } catch {
      /* private mode */
    }
    window.setTimeout(() => this.shutdown(), 180);
  }
  private shutdown() {
    this.cycle++;
    window.clearTimeout(this.fallbackTimer);
    this.relay?.close();
    this.relay = undefined;
    const p = this.peer;
    this.peer = this.parent = undefined;
    window.clearInterval(this.pulse);
    window.clearTimeout(this.timer);
    window.clearTimeout(this.retryTimer);
    this.last.clear();
    this.links.clear();
    if (this.host) this.table.seats.forEach((s, i) => (s.online = !i));
    p?.destroy();
  }
}
