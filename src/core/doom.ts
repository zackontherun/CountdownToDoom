// Doom's voice. Clever, vain, never cruel to the people at the table. All lines are original.
import type { Mood } from './world';

const lines = {
  miss: [
    'I felt a breeze.',
    'Were you aiming at something?',
    'The wall had it coming, I suppose.',
    'Do you need a moment?',
    'Remarkable. You’ve hurt the air.',
    'I’ve had stronger tea.',
  ],
  big: ['That was my good side.', 'Hm. Do that again and I’ll be annoyed.', 'Noted. Resented, but noted.', 'You’ve been practising.'],
  gang: ['Ganging up. How very brave.', 'One at a time, please. I have a system.', 'Is that everyone, or are there more?'],
  combo: ['Who taught you to share?', 'I dislike it when you cooperate.', 'Adorable. Do you have a handshake too?'],
  block: ['I had a whole speech ready.', 'Fine. I have other plans. I have hundreds.', 'You’ve blocked the first draft.', 'Rude.'],
  broken: ['Do you know what that beam cost?', 'I’ll have you know I built that myself.'],
  trap: ['Stay there. Think about what you’ve done.', 'One less of you to listen to.', 'Comfortable? Good.'],
  beam: ['There goes the evening.', 'Tick. Tock. Boom.'],
  engine: ['I have two more. I always have two more.', 'Careful with that. It’s older than your planet.', 'Put that back. You don’t know where it’s been.'],
  armour: ['You broke my shield. Do you know what’s under it? More shield.', 'Oh, good. I was getting bored in there.'],
  rifts: ['You’ve ruined my armour. I’ll ruin your minutes.', 'Let’s see how you do with holes in the sky.'],
  last: ['Enough. I was being polite.', 'You were supposed to be a footnote.'],
  short: ['So close. I’d be proud, if I were someone else.', 'All of that, and I’m still talking.'],
  half: ['Half your time is gone. I’ve barely started mine.', 'You’re halfway to being late.'],
  late: ['You can hear it now, can’t you? The ticking.', 'I’d say your prayers, but quickly.'],
  midnight: ['Midnight. Any last words? Make them short.', 'Time’s up. I did warn you.'],
  stood: ['That’s not how clocks work.', 'No. No, I had this scheduled.'],
  beaten: ['This isn’t over. I have a calendar.', 'I let you win. Write that down.', 'Impossible. I checked the sums twice.'],
  wins: ['Everything ends on time.', 'You were almost interesting.', 'Someone turn off the lights on their way out.'],
};
export type Cue = keyof typeof lines;

/** The same seed always gives the same lines, without touching the game's dice. */
export function speak(cue: Cue, seed: number, count: number): string {
  const list = lines[cue];
  let h = seed >>> 0;
  for (const c of cue) h = Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0;
  return list[((h >>> 7) + count) % list.length];
}
export const allLines = lines;

/** How he introduces himself. One per mood, so you know what kind of evening it will be. */
export const greetings: Record<Mood, [string, string]> = {
  timekeeper: ['You’re late. I’ve already started without you.', 'I only want your time. All of it.'],
  tactician: ['I’ve planned for every one of you.', 'Twice, in some cases. You know who you are.'],
  tyrant: ['Line up. I’d like to choose who goes first.', 'I do so enjoy picking favourites.'],
  collector: ['What lovely energy you all have.', 'I’ll take it from here.'],
};
