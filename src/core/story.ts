// How it ended, what comes after, and who gets which award. Everything here reads the finished
// game. Nothing changes it, so every phone tells the same story.
import { floorOf, minutesLeft, playerName, type Party, type Player } from './party';

const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;

// ---------------------------------------------------------------- endings
export type Ending = { id: string; title: string; text: string };
export function ending(s: Party): Ending {
  const left = minutesLeft(s);
  const f = s.flags;
  const gave = s.players.filter((p) => p.gave);
  if (s.winner === 'heroes') {
    if (f.sacrifice !== undefined && gave.length)
      return {
        id: 'held',
        title: 'The one who held on',
        text: `${playerName(gave[0])} kept the core together until the end. Nobody’s letting them pay for dinner again.`,
      };
    if (s.stood)
      return {
        id: 'late',
        title: 'Five past midnight',
        text: 'The clock struck twelve, and at five past you were still there. Doom would like a refund.',
      };
    if (f.bargain !== undefined)
      return {
        id: 'bargain',
        title: 'Paid in full',
        text: 'You took Doom’s minutes and beat him with them. He’s reading his own small print.',
      };
    if (f.younger !== undefined)
      return {
        id: 'younger',
        title: 'A second Doom',
        text: 'The younger Doom watched the whole thing. He’s thinking about becoming a dentist.',
      };
    if (f.ferry !== undefined || f.variant !== undefined)
      return {
        id: 'home',
        title: 'Everybody gets home',
        text: 'You stopped for people when you didn’t have the time. They turned up when you needed them.',
      };
    if (f.left !== undefined)
      return { id: 'price', title: 'At a price', text: 'You won. Nobody mentions the ferry.' };
    if (left <= 1)
      return {
        id: 'photo',
        title: 'Photo finish',
        text: 'One minute to midnight. Somebody’s going to say that was the plan.',
      };
    if (left >= 7)
      return {
        id: 'early',
        title: 'Home by eleven',
        text: 'You finished so early that Doom is still on his opening speech.',
      };
    return { id: 'win', title: 'Doom falls', text: 'The sky closes, the clock stops, and the city gets its night back.' };
  }
  if (!s.stage)
    return {
      id: 'shield',
      title: 'He never looked up',
      text: 'His shield held all night. Next time, pick two engines and stick to them.',
    };
  if (s.stage === 1)
    return {
      id: 'armour',
      title: 'Barely a dent',
      text: 'You broke his shield, but not his armour. Small hits bounce off, so jump in on each other’s rolls.',
    };
  if (s.boss <= floorOf(s) * 2)
    return {
      id: 'inches',
      title: 'Inches away',
      text: `Doom had ${s.boss} health left. One more friend jumping in would have done it.`,
    };
  if (f.bargain !== undefined)
    return {
      id: 'print',
      title: 'The small print',
      text: 'He gave you 5 minutes and took back 6. He did say there was no catch. Twice.',
    };
  return {
    id: 'midnight',
    title: 'Midnight',
    text: `The clock strikes twelve. Doom had ${s.boss} health left, and he’s being insufferable about it.`,
  };
}

// ---------------------------------------------------------------- after the credits
type Tale = { when?: (s: Party) => boolean; common?: boolean; title: string; lines: (a: string, b: string) => string[] };
const tales: Tale[] = [
  {
    title: 'Another clock',
    lines: () => ['Everyone’s asleep.', 'On a rooftop across the river, a second clock starts ticking. It’s running backwards.'],
  },
  {
    title: 'The meeting',
    lines: () => ['A long table in the dark. Nine chairs. Nine Dooms.', 'They can’t agree on who sits at the head.'],
  },
  {
    title: 'The wrong coat',
    lines: (a) => [`${a} gets home and hangs up their coat.`, 'There’s one there already. It’s the same coat.'],
  },
  {
    title: 'New message',
    lines: (a, b) => [`${b} has a voice message from tomorrow. It’s their own voice.`, `“If ${a} rings the bell, don’t answer.”`, 'The bell rings.'],
  },
  {
    title: 'The map',
    lines: () => ['Somebody unrolls a map of New York.', 'There are three of them on it now. They overlap.'],
  },
  {
    title: 'Two skies',
    lines: () => ['One city. Two skies.', 'A voice says, “Only one of these gets to stay.” It sounds like it’s smiling.'],
  },
  {
    title: 'Special delivery',
    lines: (_, b) => [`A box turns up at ${b}’s door. No name on it.`, 'Something inside is ticking. It stops when you look at it.'],
  },
  {
    title: 'Five to twelve',
    lines: (a) => [`${a} looks at the kitchen clock. It says 11:55.`, 'It said that an hour ago.'],
  },
  {
    title: 'The queue',
    lines: () => ['Far away, in the place between worlds, there’s a door.', 'There’s a very long queue outside it. Everyone in it is holding a sword.'],
  },
  {
    when: (s) => s.setup.festive,
    common: true,
    title: 'One more plate',
    lines: (a) => [`${a} counts the plates on the table. There’s one more than there were people.`, 'It’s still warm.'],
  },
  {
    when: (s) => s.winner === 'doom',
    title: 'Next door',
    lines: (a) => ['The next Manhattan along is still standing.', `Somebody there who looks a lot like ${a} cracks their knuckles. “Right. Our turn.”`],
  },
  {
    when: (s) => s.flags.pigeon !== undefined,
    title: 'Long live the pigeon',
    lines: () => ['The pigeon has a throne now.', 'It’s made of sandwiches. Two of them are yours.'],
  },
  {
    when: (s) => s.flags.ferry !== undefined,
    title: 'Passenger 201',
    lines: () => ['The ferry captain counts everyone off the boat. Two hundred. Two hundred and one.', 'The last one pays with a coin nobody has minted yet.'],
  },
  {
    when: (s) => s.flags.left !== undefined,
    title: 'The empty ferry',
    lines: (a) => ['The ferry finds a harbour on its own.', `There’s someone waiting on the dock. They ask for ${a}.`],
  },
  {
    when: (s) => s.flags.bargain !== undefined,
    title: 'Page two',
    lines: (a) => ['Doom turns the contract over. There’s a second page.', `${a} signed that one too.`],
  },
  {
    when: (s) => s.flags.younger !== undefined,
    title: 'Night school',
    lines: () => ['A young man fills in a form for evening classes.', 'He leaves the box for his name empty, and ticks “clock repair”.'],
  },
  {
    when: (s) => s.seen.includes('mop'),
    title: 'The night shift',
    lines: () => ['The man with the mop clocks out.', 'According to his timesheet, he started in 1812.'],
  },
  {
    when: (s) => s.flags.santa !== undefined,
    title: 'The other list',
    lines: () => ['A red glove runs down a very long list and stops at Doom.', 'It crosses him off and writes him on the other one.'],
  },
  {
    when: (s) => s.flags.variant !== undefined,
    title: 'Same time next week',
    lines: (a) => [`The other ${a} left a note before they went.`, '“You lose the next one. Don’t worry, I’ll bring snacks.”'],
  },
];
export type Scene = { title: string; lines: string[] };
/** Scenes that grew out of this game come up first. */
export function afterCredits(s: Party): Scene {
  const own = tales.filter((t) => !t.common && t.when?.(s));
  const any = tales.filter((t) => !t.when || (t.common && t.when(s)));
  const spin = (s.seed ^ (s.turn * 2654435761)) >>> 0;
  const list = own.length && spin % 3 ? own : any;
  const pick = list[(spin >>> 5) % list.length];
  const n = s.players.length;
  const a = playerName(s.players[(spin >>> 9) % n]);
  const b = playerName(s.players[((spin >>> 9) + 1) % n]);
  return { title: pick.title, lines: pick.lines(a, b) };
}
export const allTales = tales;

// ---------------------------------------------------------------- awards
export type Award = { who: number; title: string; text: string };
type Prize = { title: string; score: (p: Player, s: Party, i: number) => number; text: (p: Player, s: Party) => string };
const help = (p: Player) => p.jumps + p.freed + p.blocks;
const value = (p: Player) => p.damage + p.lifted * 1.5 + p.blocks * 4 + p.freed * 3 + p.joined * 0.7 + p.gave * 6;
const prizes: Prize[] = [
  {
    title: 'Saved Christmas',
    score: (_, s, i) => (s.winner === 'heroes' && s.setup.festive && s.closer === i ? 95 : 0),
    text: () => 'Rolled the hit that finished Doom.',
  },
  {
    title: 'Saved the day',
    score: (_, s, i) => (s.winner === 'heroes' && !s.setup.festive && s.closer === i ? 95 : 0),
    text: () => 'Rolled the hit that finished Doom.',
  },
  {
    title: 'Took one for the team',
    score: (p) => p.gave * 78,
    text: (p) => (p.gave > 1 ? `Stepped up ${p.gave} times when nobody else would.` : 'Stepped up when somebody had to.'),
  },
  {
    title: 'All that for one damage',
    score: (p) => p.ones * 62,
    text: (p) =>
      p.ones > 1 ? `Hit for exactly 1. ${p.ones === 2 ? 'Twice' : `${p.ones} times`}.` : 'Wound up, went in, hit for exactly 1.',
  },
  {
    title: 'The real Avenger',
    score: (p) => help(p) * 11,
    text: (p) => `Helped somebody else ${many(help(p), 'time')}.`,
  },
  {
    title: 'Main character syndrome',
    score: (p) => (help(p) <= 2 ? p.damage * 1.15 : 0),
    text: (p) => `${p.damage} damage. Helped ${help(p) ? many(help(p), 'time') : 'nobody'}.`,
  },
  {
    title: 'Doom’s intern',
    score: (p) => (p.misses > 1 ? p.misses * 38 : 0),
    text: (p) => `${p.misses} attacks did nothing. He’s offered them a job.`,
  },
  {
    title: 'Professional hostage',
    score: (p) => (p.trappedTimes > 1 ? p.trappedTimes * 27 : 0),
    text: (p) => `Trapped ${p.trappedTimes} times. Knows the guards by name.`,
  },
  {
    title: 'Get-out-of-jail friend',
    score: (p) => p.freed * 26,
    text: (p) => `Freed a teammate ${many(p.freed, 'time')}.`,
  },
  {
    title: 'Clutch',
    score: (p) => p.lifted * 4.2,
    text: (p) => `Added ${many(p.lifted, 'hit')} to other people’s rolls.`,
  },
  {
    title: 'Human shield',
    score: (p) => (p.blocks > 1 ? p.blocks * 17 : 0),
    text: (p) => `Stopped ${p.blocks} of Doom’s plans.`,
  },
  {
    title: 'Absolute cinema',
    score: (p) => p.best * 2.6,
    text: (p) => `One hit for ${p.best}.`,
  },
  {
    title: 'Wrecking crew',
    score: (p) => p.kills * 34,
    text: (p) => `Finished off ${many(p.kills, 'engine')}.`,
  },
  {
    title: 'Plays well with others',
    score: (p) => p.combos * 15,
    text: (p) => `Landed ${many(p.combos, 'combo')}.`,
  },
  {
    title: 'Power trip',
    score: (p) => p.powers * 21,
    text: (p) => `Used their power ${many(p.powers, 'time')}.`,
  },
  {
    title: 'Quietly excellent',
    score: () => 1,
    text: (p) => `${p.damage} damage and no fuss.`,
  },
];
/** Everybody gets exactly one, and nobody shares. The MVP is picked first. */
export function awards(s: Party): Award[] {
  const order = s.players.map((_, i) => i).sort((a, b) => value(s.players[b]) - value(s.players[a]));
  const mvp = order[0];
  const star = s.players[mvp];
  const out: Award[] = [
    { who: mvp, title: 'Team MVP', text: `${star.damage} damage, and helped ${many(help(star), 'time')}.` },
  ];
  const rest = new Set(order.slice(1));
  const open = new Set(prizes);
  while (rest.size) {
    let best = { score: -1, who: -1, prize: prizes[prizes.length - 1] };
    for (const who of rest)
      for (const prize of open) {
        const score = prize.score(s.players[who], s, who);
        if (score > best.score) best = { score, who, prize };
      }
    out.push({ who: best.who, title: best.prize.title, text: best.prize.text(s.players[best.who], s) });
    rest.delete(best.who);
    // The last one is a safety net, so it never runs out.
    if (best.prize !== prizes[prizes.length - 1]) open.delete(best.prize);
  }
  return out;
}

// ---------------------------------------------------------------- feats
export type Feat = { id: string; name: string; text: string; test: (s: Party) => boolean };
const won = (s: Party) => s.winner === 'heroes';
export const feats: Feat[] = [
  { id: 'win', name: 'Not today', text: 'Beat Doom', test: won },
  { id: 'late', name: 'Five past midnight', text: 'Win after the clock strikes twelve', test: (s) => won(s) && s.stood },
  { id: 'legend', name: 'Legendary', text: 'Win on Legendary', test: (s) => won(s) && s.setup.level === 'legendary' },
  { id: 'hands', name: 'All hands', text: 'Everyone jumps in at least once in one game', test: (s) => s.players.every((p) => p.jumps) },
  { id: 'six', name: 'Full house', text: 'Win with six heroes', test: (s) => won(s) && s.players.length === 6 },
  { id: 'two', name: 'Just us two', text: 'Win with two heroes', test: (s) => won(s) && s.players.length === 2 },
  { id: 'deal', name: 'Bad influence', text: 'Take Doom’s deal and still win', test: (s) => won(s) && s.flags.bargain !== undefined },
  { id: 'nodeal', name: 'No, thank you', text: 'Turn down Doom’s deal and win', test: (s) => won(s) && s.flags.refused !== undefined },
  { id: 'big', name: 'Overkill', text: 'Hit for 20 or more in one go', test: (s) => s.players.some((p) => p.best >= 20) },
  { id: 'kind', name: 'Nobody left behind', text: 'Go back for the ferry and win', test: (s) => won(s) && s.flags.ferry !== undefined },
  { id: 'hold', name: 'Hold this', text: 'Give up your Ultimate for the team', test: (s) => s.flags.sacrifice !== undefined },
  { id: 'coo', name: 'Pigeon diplomat', text: 'Bow to your new ruler', test: (s) => s.flags.pigeon !== undefined },
];
export const earned = (s: Party) => (s.phase === 'end' ? feats.filter((f) => f.test(s)).map((f) => f.id) : []);
