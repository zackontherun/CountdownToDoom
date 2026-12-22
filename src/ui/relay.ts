import mqtt, { type MqttClient } from 'mqtt';
import nacl from 'tweetnacl';

export interface Channel {
  readonly open: boolean;
  send(data: string): void;
  close(): void;
  on(event: 'data', fn: (value: unknown) => void): unknown;
  on(event: 'open' | 'close' | 'error', fn: () => void): unknown;
}

class RelayChannel implements Channel {
  open = false;
  private ended = false;
  private handlers = new Map<string, ((data?: unknown) => void)[]>();
  private rx = 0;
  private tx = 0;
  constructor(
    private write: (text: string) => void,
    private release: () => void,
  ) {}
  on(event: string, fn: (data?: unknown) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) || []), fn]);
  }
  private emit(event: string, data?: unknown) {
    for (const fn of this.handlers.get(event) || []) fn(data);
  }
  start() {
    if (this.open || this.ended) return;
    this.open = true;
    this.emit('open');
  }
  receive(text: string) {
    const msg = JSON.parse(text);
    if (!this.open || !msg || !Number.isSafeInteger(msg.id) || msg.id <= this.rx) return;
    this.rx = msg.id;
    if (msg.bye) this.close(false);
    else if (typeof msg.body === 'string') this.emit('data', msg.body);
  }
  send(body: string) {
    if (this.open) this.write(JSON.stringify({ id: ++this.tx, body }));
  }
  close(notify = true) {
    if (this.ended) return;
    this.ended = true;
    if (this.open && notify) this.write(JSON.stringify({ id: ++this.tx, bye: true }));
    this.open = false;
    this.release();
    this.emit('close');
    this.handlers.clear();
  }
}

const encode = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const utf8 = new TextEncoder();
const read = new TextDecoder();

// Use ephemeral per-device box keys. No names, seats, session credentials or
// plaintext game messages are published on the shared broker. No retained data.
export class Relay {
  private pair = nacl.box.keyPair();
  private id = encode(this.pair.publicKey);
  private channels = new Map<string, RelayChannel>();
  private broker?: MqttClient;
  private stopped = false;
  private repeat?: number;
  private gate: Uint8Array;
  private topic: string;

  constructor(
    code: string,
    private host: boolean,
    private ready: () => void,
    private link: (c: Channel) => void,
  ) {
    const material = nacl.hash(utf8.encode('ctd/phone/3/' + code));
    this.gate = material.slice(32);
    this.topic =
      'ctd/phone/3/' + Array.from(material.slice(0, 20), (v) => v.toString(16).padStart(2, '0')).join('');
  }
  start(local: boolean) {
    const socket = mqtt.connect(local ? 'ws://127.0.0.1:9300' : 'wss://public.cloud.shiftr.io', {
      ...(local ? {} : { username: 'public', password: 'public' }),
      clean: true,
      reconnectPeriod: 3000,
      connectTimeout: 6500,
      keepalive: 30,
      queueQoSZero: false,
      clientId: 'ctd' + Array.from(nacl.randomBytes(9), (v) => v.toString(16).padStart(2, '0')).join(''),
    });
    this.broker = socket;
    socket.on('error', () => {
      /* Direct play remains available. */
    });
    socket.on('connect', () =>
      socket.subscribe(this.topic, { qos: 1 }, (err, granted) => {
        if (err || !granted?.length || granted[0].qos === 128 || this.stopped) return;
        this.ready();
        if (!this.host) {
          const announce = () => {
            if (!this.channels.size) this.packet('', 'join');
          };
          announce();
          window.clearInterval(this.repeat);
          this.repeat = window.setInterval(announce, 2000);
        }
      }),
    );
    socket.on('message', (_topic, raw, packet) => {
      if (this.stopped || packet.retain || raw.length > 52000) return;
      try {
        this.route(JSON.parse(raw.toString()));
      } catch {
        /* Ignore unrelated or malformed messages. */
      }
    });
    socket.on('close', () => {
      if (this.stopped) return;
      for (const c of this.channels.values()) c.close(false);
    });
  }
  private packet(to: string, text: string, key = this.gate) {
    if (!this.broker?.connected || this.stopped) return;
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const payload = nacl.secretbox(utf8.encode(text), nonce, key);
    this.broker.publish(this.topic, JSON.stringify([this.id, to, encode(nonce), encode(payload)]), {
      qos: 1,
      retain: false,
    });
  }
  private route(packet: unknown) {
    if (!Array.isArray(packet) || packet.length !== 4 || !packet.every((x) => typeof x === 'string')) return;
    const [from, to, n, data] = packet;
    if (from === this.id || from.length !== 44 || (to !== this.id && !(this.host && to === ''))) return;
    const nonce = decode(n),
      box = decode(data);
    const opened = nacl.secretbox.open(box, nonce, this.gate);
    if (opened) {
      const command = read.decode(opened);
      if (this.host && command === 'join' && !to) {
        if (this.channels.size >= 12 && !this.channels.has(from)) return;
        if (!this.channels.has(from)) this.add(from);
        this.packet(from, 'accept');
      } else if (!this.host && command === 'accept' && !this.channels.size) {
        window.clearInterval(this.repeat);
        this.add(from);
      }
      return;
    }
    const conn = this.channels.get(from);
    if (!conn || to !== this.id) return;
    const plain = nacl.box.open(box, nonce, decode(from), this.pair.secretKey);
    if (plain) conn.receive(read.decode(plain));
  }
  private add(remote: string) {
    const key = nacl.box.before(decode(remote), this.pair.secretKey);
    const c = new RelayChannel(
      (text) => this.packet(remote, text, key),
      () => this.channels.delete(remote),
    );
    this.channels.set(remote, c);
    this.link(c);
    c.start();
  }
  close() {
    this.stopped = true;
    window.clearInterval(this.repeat);
    for (const c of this.channels.values()) c.close(false);
    this.broker?.end(true);
  }
}
