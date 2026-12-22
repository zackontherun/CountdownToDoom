// What Doom says, and what lands in your friend's chat. All original.
import { HEROES } from './data';
import type { Call, Mark } from './call';
import type { HeroId } from './types';

const n = (score: number) => score.toLocaleString('en');
const pick = <T>(list: T[], seed: number) => list[Math.abs(Math.floor(seed)) % list.length];

/** Two lines for the opening. The second one lands. */
export function opening(call: Call | null, me: string, best: number, seed: number): [string, string] {
  if (!call)
    return pick<[string, string]>(
      [
        ['Another hero. How nice.', 'Do wipe your feet.'],
        ['You’re early.', 'Most people wait until it’s hopeless.'],
        ['Come in. Mind the timeline.', 'I’ve only just finished breaking it.'],
      ],
      seed,
    );
  const from = call.marks[0];
  const you = call.to || me;
  const mine = Math.max(best, call.marks.find((m) => you && m.name.toLowerCase() === you.toLowerCase())?.score ?? 0);
  if (!you)
    return from.score
      ? [`${from.name} hit me for ${n(from.score)}.`, 'You look like you could do worse.']
      : [`${from.name} sent you.`, 'I asked for heroes. I’ll make do.'];
  if (mine && from.score > mine)
    return pick<[string, string]>(
      [
        [`${you}. ${from.name} hit me for ${n(from.score)}.`, `You managed ${n(mine)}. Adorable.`],
        [`${from.name} is laughing at you, ${you}.`, `${n(from.score)} to ${n(mine)}. I’d laugh too.`],
      ],
      seed,
    );
  if (mine && from.score)
    return pick<[string, string]>(
      [
        [`${from.name} tried, ${you}. ${n(from.score)}.`, 'You’re still ahead. Enjoy it while it lasts.'],
        [`Back so soon, ${you}?`, `${from.name} wants a rematch. So do I.`],
      ],
      seed,
    );
  return pick<[string, string]>(
    [
      [`${you}. ${from.name} said you’d come.`, 'They sounded worried. They should be.'],
      [`So you’re the one ${from.name} sent.`, `I was expecting someone taller, ${you}.`],
      [`${you}. You’re late.`, `${from.name} has already begged twice.`],
    ],
    seed,
  );
}

export const taunts = {
  first: ['Adorable.', 'Was that it?', 'Oh, you’re serious.'],
  miss: ['Take your time. I own it.', 'The clock is over here.', 'So close to competent.', 'Try looking at it.'],
  streak: ['Lucky.', 'Stop that.', 'Who taught you this?', 'I’m not worried. This is my calm face.'],
  ultimate: ['That was an antique.', 'You’ll be hearing from my lawyers.', 'Fine. That one hurt.', 'Do you mind?'],
  low: ['Ten seconds. I’ve had longer sneezes.', 'Tick. Tock.'],
};

export type Reply = 'in' | 'out' | '';

/** The message that goes with the link. Written the way a friend would text it. */
export function message(o: {
  me: string;
  hero: HeroId; // who I played
  score: number;
  to: string;
  asHero?: HeroId; // who they'll play
  rival?: Mark; // the score I was sent
  when: string;
  coming: Reply;
}): string {
  const as = HEROES[o.hero].name;
  const plan =
    o.coming === 'in'
      ? ` And I’m in for ${o.when}.`
      : o.coming === 'out'
        ? ` I can’t make ${o.when} though, sorry.`
        : '';
  if (o.rival) {
    const name = o.rival.name;
    if (!o.rival.score) return `${n(o.score)} as ${as}. Your turn, ${name}.${plan}`;
    if (o.score > o.rival.score)
      return `${n(o.score)} as ${as}. That beats your ${n(o.rival.score)}, ${name}. Your move.${plan}`;
    if (o.score === o.rival.score) return `${n(o.score)} as ${as}. Exactly the same as you, ${name}. Rematch.${plan}`;
    return `${n(o.score)} as ${as}. You win this one, ${name}. I want a rematch.${plan}`;
  }
  const team = o.when ? ` Team fight: ${o.when}. You in?` : '';
  if (!o.to)
    return o.score
      ? `60 seconds against Doom. I got ${n(o.score)}. Who can beat it?${team}`
      : `Doom’s here. I need someone for 60 seconds. Go.${team}`;
  const role = o.asHero ? `${o.to}, you’re ${HEROES[o.asHero].name}.` : `${o.to}.`;
  return o.score
    ? `${role} 60 seconds against Doom. I got ${n(o.score)}. Bet you can’t.${team}`
    : `${role} Doom’s here and I need you for 60 seconds. Go.${team}`;
}
