// A room full of phones. The host keeps this table and is the only one who changes it. Every
// phone gets the seed and the list of steps, and rebuilds the same game from them.
import { HERO_IDS } from './data';
import {
  allowed,
  createParty,
  current,
  eventOf,
  joining,
  play,
  type Beat,
  type Party,
  type Seat,
  type Setup,
  type Step,
} from './party';
import { choose } from './pilot';
import type { HeroId } from './types';
import { levels, timelines, type Level, type TimelineId } from './world';

export type Ballot = { option: number; who: number };
export type Entry = Seat & {
  online: boolean;
  best?: number; // their score from the one-minute fight, for teasing
  vote?: Ballot;
  voted?: boolean; // what other phones are told before the reveal
  mark?: number; // the target they're pointing at
  call?: number; // what they're shouting
};
export type Ask = { who: number; at: number };
export type Table = {
  seats: Entry[];
  setup: Setup;
  seed: number | null;
  steps: string[];
  aim?: number;
  ask?: Ask; // the active player wants a combo, and this hero hasn't answered yet
};
export const MAX_STEPS = 700;
export const calls = ['Block it!', 'Go big!', 'Save it!', 'Help me!', '😂', '😱', '👏', '🔥'];

// ---------------------------------------------------------------- steps, squeezed small
const digit = (n: number) => (n < 0 ? '-' : String(n));
const number = (c: string) => (c === '-' ? -1 : Number(c));
export function pack(x: Step): string {
  switch (x.do) {
    case 'attack':
      return 'a' + digit(x.at);
    case 'power':
      return 'p' + digit(x.at);
    case 'ultimate':
      return 'u' + digit(x.at);
    case 'combo':
      return 'c' + digit(x.with) + digit(x.at);
    case 'block':
      return 'b';
    case 'land':
      return 'l';
    case 'push':
      return 'x';
    case 'jump':
      return 'j' + digit(x.by);
    case 'join':
      return 'g' + digit(x.by) + digit(x.grade);
    case 'free':
      return 'f' + digit(x.by) + digit(x.who);
    case 'pick':
      return 'e' + digit(x.option) + digit(x.who) + (x.votes ?? []).map(digit).join('');
  }
}
const SHAPE = /^(?:[apu][-0-2]|c[0-5][-0-2]|[blx]|j[0-5]|g[0-5][0-3]|f[0-5][0-5]|e[-0-3][-0-5][-0-5]{0,6})$/;
export function unpack(code: string): Step | null {
  if (typeof code !== 'string' || !SHAPE.test(code)) return null;
  const [k, a, b] = code;
  if (k === 'a') return { do: 'attack', at: number(a) };
  if (k === 'p') return { do: 'power', at: number(a) };
  if (k === 'u') return { do: 'ultimate', at: number(a) };
  if (k === 'c') return { do: 'combo', with: number(a), at: number(b) };
  if (k === 'b') return { do: 'block' };
  if (k === 'l') return { do: 'land' };
  if (k === 'x') return { do: 'push' };
  if (k === 'j') return { do: 'jump', by: number(a) };
  if (k === 'g') return { do: 'join', by: number(a), grade: number(b) };
  if (k === 'f') return { do: 'free', by: number(a), who: number(b) };
  const votes = [...code.slice(3)].map(number);
  return { do: 'pick', option: number(a), who: number(b), ...(votes.length ? { votes } : {}) };
}

// ---------------------------------------------------------------- the game so far
const seatsOf = (t: Table) => t.seats.map(({ id, name }) => ({ id, name }));
export function replay(t: Table): Party | null {
  if (t.seed === null) return null;
  const s = createParty(seatsOf(t), t.seed, t.setup);
  for (const code of t.steps) play(s, unpack(code)!);
  return s;
}
/** One step of the game: where it left everyone, and what to show on the way there. */
export type Played = { after: Party; beats: Beat[] };
/** Follows a table as steps arrive, without starting over each time. */
export class Follower {
  game: Party | null = null;
  private key = '';
  private done: string[] = [];
  /**
   * Catch up. Returns what happened, a step at a time, because a phone that's behind has to play each one
   * back as it was. Null means this is a different game and there's nothing to show.
   */
  sync(t: Table): Played[] | null {
    if (t.seed === null) {
      this.game = null;
      this.key = '';
      this.done = [];
      return null;
    }
    const key = JSON.stringify([t.seed, t.setup, seatsOf(t)]);
    const same = key === this.key && this.done.length <= t.steps.length && this.done.every((c, i) => c === t.steps[i]);
    if (!same) {
      this.game = replay(t);
      this.key = key;
      this.done = [...t.steps];
      return null;
    }
    return t.steps.slice(this.done.length).map((code) => {
      const beats = play(this.game!, unpack(code)!);
      this.done.push(code);
      return { after: structuredClone(this.game!), beats };
    });
  }
}
const followers = new WeakMap<Table, Follower>();
/** The current game. Read it, don't change it. */
export function gameOf(t: Table): Party | null {
  let f = followers.get(t);
  if (!f) followers.set(t, (f = new Follower()));
  f.sync(t);
  return f.game;
}

// ---------------------------------------------------------------- seats and frames
export const newTable = (setup?: Partial<Setup>): Table => ({
  seats: [],
  setup: { level: 'casual', timeline: 'home', festive: true, ...setup },
  seed: null,
  steps: [],
});
export function addPlayer(t: Table, name: string, best = 0) {
  const id = HERO_IDS.find((h) => !t.seats.some((s) => s.id === h));
  if (t.seed !== null || !id) return false;
  t.seats.push({ id, name: name.trim().slice(0, 16), online: true, ...(best > 0 ? { best } : {}) });
  return true;
}
/** What one phone is allowed to know. Nobody else's vote leaves the host before the reveal. */
export function frameFor(t: Table, index: number): Table {
  return {
    ...t,
    seats: t.seats.map((s, i) => {
      const { vote, ...open } = s;
      return { ...open, ...(vote ? { voted: true, ...(i === index ? { vote } : {}) } : {}) };
    }),
  };
}
const whole = (v: unknown, from: number, to: number) => Number.isInteger(v) && (v as number) >= from && (v as number) <= to;
export function validTable(value: unknown): value is Table {
  const t = value as Table;
  if (!t || typeof t !== 'object' || !Array.isArray(t.seats) || !Array.isArray(t.steps)) return false;
  if (!t.seats.length || t.seats.length > HERO_IDS.length || t.steps.length > MAX_STEPS) return false;
  if (!(t.seed === null ? !t.steps.length : Number.isSafeInteger(t.seed))) return false;
  if (!t.setup || !(t.setup.level in levels) || !(t.setup.timeline in timelines) || typeof t.setup.festive !== 'boolean')
    return false;
  if (t.aim !== undefined && !whole(t.aim, -1, 2)) return false;
  if (t.ask !== undefined && !(t.ask && whole(t.ask.who, 0, 5) && whole(t.ask.at, -1, 2))) return false;
  if (new Set(t.seats.map((s) => s?.id)).size !== t.seats.length) return false;
  return (
    t.seats.every(
      (s) =>
        s &&
        HERO_IDS.includes(s.id) &&
        typeof s.name === 'string' &&
        s.name.length <= 16 &&
        typeof s.online === 'boolean' &&
        (s.best === undefined || whole(s.best, 0, 99999)) &&
        (s.voted === undefined || typeof s.voted === 'boolean') &&
        (s.mark === undefined || whole(s.mark, -1, 2)) &&
        (s.call === undefined || whole(s.call, 0, calls.length - 1)) &&
        (s.vote === undefined || (s.vote && whole(s.vote.option, -1, 3) && whole(s.vote.who, -1, 5))),
    ) && t.steps.every((code) => !!unpack(code))
  );
}
/** A stored or received table might be well formed and still not be a legal game. */
export function playable(t: Table): boolean {
  try {
    return t.seed === null || !!replay(t);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- what phones can ask for
export type Intent =
  | { kind: 'hero'; id: HeroId }
  | { kind: 'setup'; level?: Level; timeline?: TimelineId; festive?: boolean }
  | { kind: 'start'; seed: number }
  | { kind: 'drop'; index: number }
  | { kind: 'aim'; target: number }
  | { kind: 'call'; call: number }
  | { kind: 'step'; step: string }
  | { kind: 'answer'; yes: boolean }
  | { kind: 'cancel' }
  | { kind: 'vote'; option: number; who: number }
  | { kind: 'count' };

/** Who decides for the active hero. The host steps in when that phone has gone. */
export const controls = (t: Table, s: Party, from: number) =>
  from === current(s) || (from === 0 && !t.seats[current(s)].online);

function commit(t: Table, x: Step) {
  if (t.steps.length >= MAX_STEPS) return false;
  t.steps.push(pack(x));
  delete t.ask;
  if (x.do !== 'jump' && x.do !== 'free') delete t.aim;
  for (const s of t.seats) {
    delete s.vote;
    if (x.do !== 'jump') {
      delete s.mark;
      delete s.call;
    }
  }
  return true;
}
/** Anyone still being waited for? */
export const undecided = (t: Table) => t.seats.filter((s) => s.online && !s.vote).length;

/** Add up the votes and move on. With nobody's vote, the pilot decides so the game never stalls. */
export function countVotes(t: Table): boolean {
  const s = gameOf(t);
  const e = s && eventOf(s);
  if (!s || !e) return false;
  const lead = current(s);
  const key = (b: Ballot) => (e.kind === 'hero' ? b.who : b.option);
  const votes = t.seats.map((q) => (q.vote ? key(q.vote) : -1));
  const cast = votes.filter((v) => v >= 0);
  if (e.kind === 'offer') return commit(t, { do: 'pick', option: -1, who: -1 });
  if (e.kind === 'dare') return commit(t, { do: 'pick', option: cast[0] ?? 1, who: -1 });
  if (!cast.length) return commit(t, choose(s));
  const score = (v: number) => cast.filter((x) => x === v).length;
  const most = Math.max(...cast.map(score));
  // A tie goes to whoever's turn it is, then round the table from them.
  const around = votes.map((_, k) => votes[(lead + k) % votes.length]);
  const win = around.find((v) => v >= 0 && score(v) === most)!;
  return commit(t, e.kind === 'hero' ? { do: 'pick', option: 0, who: win, votes } : { do: 'pick', option: win, who: -1, votes });
}

/**
 * The host's gate for every message. `from` comes from the connection, never from the message.
 * `revision` is how many steps the sender had seen.
 */
export function applyIntent(t: Table, from: number, x: Intent, seed: number | null, revision: number): boolean {
  const me = t.seats[from];
  if (!x || !me?.online || t.seed !== seed) return false;
  const s = gameOf(t);
  const over = !!s && s.phase === 'end';

  if (x.kind === 'start') {
    if (from || (s && !over) || !Number.isSafeInteger(x.seed) || t.seats.length < 2) return false;
    if (t.seats.some((q) => !q.online)) return false;
    t.seed = x.seed;
    t.steps = [];
    delete t.aim;
    delete t.ask;
    for (const q of t.seats) {
      delete q.vote;
      delete q.mark;
      delete q.call;
    }
    return true;
  }
  if (x.kind === 'drop') {
    if (from || (s && !over) || !whole(x.index, 1, t.seats.length - 1)) return false;
    t.seats.splice(x.index, 1);
    t.seed = null;
    t.steps = [];
    delete t.aim;
    delete t.ask;
    return true;
  }
  if (x.kind === 'setup') {
    if (from || (s && !over)) return false;
    if (x.level !== undefined && !(x.level in levels)) return false;
    if (x.timeline !== undefined && !(x.timeline in timelines)) return false;
    // Changing the rules after a game starts a fresh one, so the old result can't be replayed wrongly.
    t.seed = null;
    t.steps = [];
    t.setup = {
      level: x.level ?? t.setup.level,
      timeline: x.timeline ?? t.setup.timeline,
      festive: typeof x.festive === 'boolean' ? x.festive : t.setup.festive,
    };
    return true;
  }
  if (!s) {
    if (x.kind !== 'hero' || !HERO_IDS.includes(x.id) || t.seats.some((q) => q.id === x.id)) return false;
    me.id = x.id;
    return true;
  }
  if (over) return false;
  if (x.kind === 'call') {
    if (!whole(x.call, 0, calls.length - 1)) return false;
    me.call = x.call;
    return true;
  }

  const upToDate = revision === t.steps.length;
  if (x.kind === 'vote') {
    const e = eventOf(s);
    if (!upToDate || !e) return false;
    const b: Ballot = { option: x.option, who: x.who };
    if (e.kind === 'offer') {
      // Stepping up is always your own choice, never somebody else's.
      if (x.option === 0) return x.who === from && allowed(s, { do: 'pick', ...b }) && commit(t, { do: 'pick', ...b });
      if (x.option !== -1) return false;
      me.vote = { option: -1, who: -1 };
    } else {
      if (!allowed(s, { do: 'pick', ...b })) return false;
      // One person judges a dare: whoever's turn it is.
      if (e.kind === 'dare') return controls(t, s, from) && commit(t, { do: 'pick', ...b });
      me.vote = b;
    }
    if (!undecided(t)) countVotes(t);
    return true;
  }
  if (x.kind === 'count') return from === 0 && upToDate && !!s.event && countVotes(t);

  const lead = controls(t, s, from);
  if (x.kind === 'aim') {
    if (!whole(x.target, -1, 2) || !upToDate) return false;
    if (s.phase === 'engines' ? !s.engines[x.target]?.hp : x.target >= 0 && !s.rifts[x.target]?.hp) return false;
    if (lead) t.aim = x.target;
    else if (me.mark === x.target) delete me.mark;
    else me.mark = x.target;
    return true;
  }
  if (x.kind === 'answer') {
    const ask = t.ask;
    if (!ask || !upToDate || ask.who !== from) return false;
    delete t.ask;
    if (!x.yes) return true;
    const step: Step = { do: 'combo', with: ask.who, at: ask.at };
    return !allowed(s, step) || commit(t, step);
  }
  if (x.kind === 'cancel') return lead && !!t.ask && delete t.ask;
  if (x.kind !== 'step') return false;
  const step = unpack(x.step);
  if (!step || !allowed(s, step)) return false;
  if (step.do === 'jump') {
    // Two friends can tap in the same instant. Both count, as long as it's still the same roll.
    if (step.by !== from || revision > t.steps.length) return false;
    return t.steps.slice(revision).every((c) => c[0] === 'j') && commit(t, step);
  }
  if (!upToDate) return false;
  if (step.do === 'free') return step.by === from && commit(t, step);
  if (step.do === 'join') return (step.by === from || (!from && !t.seats[joining(s)]?.online)) && commit(t, step);
  if (step.do === 'pick' || !lead) return false;
  if (step.do === 'combo' && step.with !== from) {
    if (!t.seats[step.with].online) return commit(t, step);
    t.ask = { who: step.with, at: step.at };
    return true;
  }
  return commit(t, step);
}
