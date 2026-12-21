import { HERO_IDS } from './data';
import { canPlay, createParty, currentPlayer, playParty, type Move, type Party, type Seat } from './party';
import type { HeroId } from './types';

export type Vote = 'salvo' | 'rewind';
export type Call = 'hit' | 'help';
export type Entry = Seat & { online: boolean; vote?: Vote; call?: Call; mark?: number };
export type Step = { move: Move; target: number };
export type Table = {
  seats: Entry[];
  seed: number | null;
  steps: Step[];
  aim?: number;
  result?: [number, number];
};
export type Intent =
  | { kind: 'hero'; id: HeroId }
  | { kind: 'call'; call: Call }
  | { kind: 'aim'; target: number }
  | { kind: 'move'; move: Move; target: number }
  | { kind: 'count' }
  | { kind: 'start'; seed: number }
  | { kind: 'drop'; index: number };

export function addPlayer(t: Table, name: string) {
  const id = HERO_IDS.find((h) => !t.seats.some((s) => s.id === h));
  if (t.seed !== null || !id) return false;
  t.seats.push({ id, name: name.trim().slice(0, 16), online: true });
  return true;
}

// Send only seats, the seed and legal inputs. Every phone reconstructs dice and
// outcomes from the same history. Connection credentials never enter a frame.
export function replay(table: Table): Party | null {
  if (table.seed === null) return null;
  const game = createParty(
    table.seats.map(({ id, name }) => ({ id, name })),
    table.seed,
  );
  for (const step of table.steps) playParty(game, step.move, step.target);
  return game;
}

const validSite = (n: number) => Number.isInteger(n) && n >= 0 && n < 3;

export function validTable(value: unknown): value is Table {
  const t = value as Table;
  if (
    !t ||
    !Array.isArray(t.seats) ||
    !t.seats.length ||
    t.seats.length > HERO_IDS.length ||
    !Array.isArray(t.steps) ||
    t.steps.length > 256 ||
    !(t.seed === null ? !t.steps.length : Number.isSafeInteger(t.seed))
  )
    return false;
  if (t.aim !== undefined && !validSite(t.aim)) return false;
  if (
    t.result !== undefined &&
    (!Array.isArray(t.result) ||
      t.result.length !== 2 ||
      !t.result.every((v) => Number.isInteger(v) && v >= 0) ||
      t.result[0] + t.result[1] > t.seats.length)
  )
    return false;
  if (new Set(t.seats.map((s) => s?.id)).size !== t.seats.length) return false;
  return (
    t.seats.every(
      (s) =>
        s &&
        HERO_IDS.includes(s.id) &&
        (s.mark === undefined || validSite(s.mark)) &&
        typeof s.name === 'string' &&
        s.name.length <= 16 &&
        typeof s.online === 'boolean' &&
        (!s.vote || s.vote === 'salvo' || s.vote === 'rewind') &&
        (!s.call || s.call === 'hit' || s.call === 'help'),
    ) &&
    t.steps.every(
      (s) =>
        s &&
        Number.isInteger(s.target) &&
        s.target >= -1 &&
        s.target < 3 &&
        ['strike', 'power', 'assist', 'salvo', 'rewind'].includes(s.move),
    )
  );
}

export function votingResult(t: Table, game: Party): Vote | undefined {
  const voters = t.seats.filter((s) => s.vote);
  if (!voters.length) return;
  const score = voters.reduce((n, s) => n + (s.vote === 'salvo' ? 1 : -1), 0);
  return score === 0
    ? t.seats[game.turn % t.seats.length].vote || voters[0].vote
    : score > 0
      ? 'salvo'
      : 'rewind';
}

// Only the host applies intents. Bind identity to the connection, never a seat
// number supplied by the sender. Reject old moves after the next action starts.
export function applyIntent(
  t: Table,
  from: number,
  input: Intent,
  seed: number | null,
  revision: number,
): boolean {
  if (!t.seats[from]?.online || t.seed !== seed || t.steps.length !== revision || !input) return false;
  const me = t.seats[from];
  const game = replay(t);
  if (input.kind === 'start') {
    if (
      from ||
      (game && game.phase !== 'end') ||
      !Number.isSafeInteger(input.seed) ||
      t.seats.length < 2 ||
      t.seats.some((s) => !s.online)
    )
      return false;
    delete t.aim;
    delete t.result;
    t.seed = input.seed;
    t.steps = [];
    for (const s of t.seats) {
      delete s.vote;
      delete s.call;
      delete s.mark;
    }
    return true;
  }
  if (input.kind === 'drop') {
    if (
      from ||
      (game && game.phase !== 'end') ||
      !Number.isInteger(input.index) ||
      input.index < 1 ||
      !t.seats[input.index]
    )
      return false;
    t.seats.splice(input.index, 1);
    if (game) {
      delete t.aim;
      delete t.result;
      t.seed = null;
      t.steps = [];
    }
    return true;
  }
  if (!game) {
    if (input.kind !== 'hero' || !HERO_IDS.includes(input.id) || t.seats.some((s) => s.id === input.id))
      return false;
    me.id = input.id;
    return true;
  }
  if (game.phase === 'end') return false;
  const active = game.turn % t.seats.length;
  const commit = (move: Move, target: number) => {
    if (game.phase === 'vote') {
      t.result = [
        t.seats.filter((s) => s.vote === 'salvo').length,
        t.seats.filter((s) => s.vote === 'rewind').length,
      ];
    }
    delete t.aim;
    t.steps.push({ move, target });
    for (const s of t.seats) {
      delete s.vote;
      delete s.call;
      delete s.mark;
    }
    return true;
  };
  if (game.phase === 'vote') {
    if (
      input.kind === 'move' &&
      (input.move === 'rewind' || input.move === 'salvo') &&
      canPlay(game, input.move, -1)
    ) {
      me.vote = input.move;
      if (t.seats.some((s) => s.online && !s.vote)) return true;
    } else if (input.kind !== 'count' || from !== 0 || !me.vote) return false;
    const result = votingResult(t, game);
    return !!result && commit(result, -1);
  }
  const controls = from === active || (from === 0 && !t.seats[active].online);
  if (input.kind === 'aim') {
    if (game.phase !== 'engines' || !validSite(input.target) || !game.engines[input.target].hp) return false;
    // Teammates point at a target. Only the player in control can change the aim.
    if (controls) t.aim = input.target;
    else if (me.mark === input.target) delete me.mark;
    else me.mark = input.target;
    return true;
  }
  if (input.kind === 'call') {
    if (
      controls ||
      (input.call !== 'hit' && input.call !== 'help') ||
      (input.call === 'help' && !currentPlayer(game).link)
    )
      return false;
    if (me.call === input.call) delete me.call;
    else me.call = input.call;
    return true;
  }
  if (input.kind !== 'move' || !controls) return false;
  const { move, target } = input;
  if (!Number.isInteger(target) || target < -1 || target > 2 || !canPlay(game, move, target)) return false;
  return commit(move, target);
}
