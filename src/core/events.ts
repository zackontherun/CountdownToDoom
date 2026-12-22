// Multiverse events. Each game deals from a shuffled deck, so nothing repeats in a game.
// Hidden results are fixed by `luck` before anyone votes. Text stays to two short sentences.

/** What an event is allowed to do. Party supplies these, already clamped so that
 *  an event can never win or lose the game by itself. */
export type Tools = {
  time(n: number): void;
  energy(who: number | 'all', n: number): void;
  boost(who: number | 'all', n: number): void;
  harm(n: number, all?: boolean): void;
  heal(n: number): void;
  foil(n: number): void;
  trap(i: number): void;
  drainAll(): void;
  spendUltimate(i: number): void;
  flag(f: Flag): void;
};
export type Flag =
  | 'quiet'
  | 'loud'
  | 'bargain'
  | 'refused'
  | 'ferry'
  | 'left'
  | 'younger'
  | 'variant'
  | 'santa'
  | 'pigeon'
  | 'sacrifice';

/** Who the text is about, and what fate has already decided. */
export type Scene = {
  a: string;
  b: string;
  A: number;
  B: number;
  luck: number; // 0–99
  final: boolean;
  n: number;
};
export type Option = {
  title: string;
  gain: string;
  cost?: string;
  /** The hidden part. Black Widow reads it before the vote. */
  secret?: (c: Scene) => string;
  run: (t: Tools, c: Scene) => string;
};
export type EventDef = {
  tone: 'help' | 'harm' | 'funny' | 'hard' | 'rare';
  /** flash: just happens. vote: pick one of two. offer: one hero volunteers.
   *  hero: vote for a hero. dare: do it for real, then tap. */
  kind: 'flash' | 'vote' | 'offer' | 'hero' | 'dare';
  festive?: boolean;
  early?: boolean; // engines only
  late?: boolean; // only once the shield is down
  title: string;
  text: (c: Scene) => string;
  run?: (t: Tools, c: Scene) => string;
  options?: Option[];
  nobody?: Option; // offers: what happens when no one steps up
};

const lucky = (c: Scene, percent: number) => c.luck < percent;

export const events: Record<string, EventDef> = {
  // ---------------------------------------------------------------- it just happens
  winter: {
    tone: 'help',
    kind: 'flash',
    title: 'Somebody else’s winter',
    text: () => 'A blizzard from a colder reality rolls in. Doom’s machines freeze over.',
    run: (t) => (t.foil(1), 'Doom’s next plan fails.'),
  },
  mothers: {
    tone: 'funny',
    kind: 'flash',
    title: 'Family call',
    text: () => 'Every phone in Manhattan rings at once. It’s everyone’s mother. Doom has to take his.',
    run: (t) => (t.foil(1), 'Doom’s next plan fails.'),
  },
  traffic: {
    tone: 'harm',
    kind: 'flash',
    title: 'Double rush hour',
    text: () => 'Two Manhattans are now sharing one set of roads.',
    run: (t) => (t.time(-2), 'You lose 2 minutes.'),
  },
  again: {
    tone: 'help',
    kind: 'flash',
    title: 'You’ve done this before',
    text: () => 'Everyone remembers fighting this fight already. Last time, you were better at it.',
    run: (t) => (t.boost('all', 1), 'Everyone gets 1 extra die on their next roll.'),
  },
  scrape: {
    tone: 'harm',
    kind: 'flash',
    early: true,
    title: 'The cities touch',
    text: () => 'The other Manhattan scrapes along ours. Windows break in both.',
    run: (t) => (t.time(-1), t.harm(3, true), 'You lose 1 minute. Every engine takes 3 damage.'),
  },
  parcel: {
    tone: 'funny',
    kind: 'flash',
    title: 'Wrong address',
    text: (c) => `A parcel drops out of a portal. The label says “To ${c.a}, love from the other ${c.b}.”`,
    run: (t, c) => (t.energy(c.A, 3), `${c.a} is fully charged. ${c.b} has some explaining to do.`),
  },
  understudy: {
    tone: 'funny',
    kind: 'flash',
    title: 'The understudy',
    text: (c) => `${c.a} is swapped for a ${c.a} from a world where dice are illegal.`,
    run: (t, c) => (
      t.boost(c.A, -1), t.energy(c.A, 2), `${c.a} gets 2 energy, but rolls 1 fewer die next time.`
    ),
  },
  applause: {
    tone: 'help',
    kind: 'flash',
    title: 'A studio audience',
    text: () => 'In one reality, this is a TV show. The crowd is on your side.',
    run: (t) => (t.energy('all', 1), 'Everyone gets 1 energy.'),
  },
  skip: {
    tone: 'harm',
    kind: 'flash',
    title: 'Somebody skipped ahead',
    text: () => 'The next two minutes simply don’t happen. Neither do Doom’s.',
    run: (t) => (t.time(-2), t.foil(1), 'You lose 2 minutes. Doom’s next plan fails.'),
  },
  cracker: {
    tone: 'help',
    kind: 'flash',
    festive: true,
    title: 'The biggest cracker',
    text: () => 'Everyone in every reality pulls a Christmas cracker at the same time.',
    run: (t) => (t.energy('all', 1), 'Everyone gets 1 energy and a paper hat.'),
  },
  carols: {
    tone: 'funny',
    kind: 'flash',
    festive: true,
    title: 'One more verse',
    text: () => 'Carol singers from another Earth block the street. They know one verse. They’re committed to it.',
    run: (t) => (t.foil(1), 'Doom can’t concentrate. His next plan fails.'),
  },

  // ---------------------------------------------------------------- pick one
  cities: {
    tone: 'hard',
    kind: 'vote',
    title: 'Two other New Yorks',
    text: () => 'Two other cities are fading out. You can only hold one door open.',
    options: [
      {
        title: 'Save the quiet one',
        gain: '+3 min',
        cost: 'The loud one is gone',
        run: (t) => (t.time(3), t.flag('quiet'), 'The quiet city gives you 3 minutes. They won’t forget.'),
      },
      {
        title: 'Save the loud one',
        gain: 'Everyone +1 energy',
        cost: 'The quiet one is gone',
        run: (t) => (t.energy('all', 1), t.flag('loud'), 'The loud city cheers. You can hear it from here.'),
      },
    ],
  },
  bargain: {
    tone: 'hard',
    kind: 'vote',
    title: 'Doom makes an offer',
    text: () => 'Doom offers you 5 minutes. He says there’s no catch. He says it twice.',
    options: [
      {
        title: 'Take the minutes',
        gain: '+5 min now',
        cost: 'There’s a catch',
        secret: () => 'He takes 6 minutes back in the last stage.',
        run: (t) => (t.time(5), t.flag('bargain'), 'You take 5 minutes. Doom writes something down.'),
      },
      {
        title: 'Turn him down',
        gain: 'Everyone +1 energy',
        run: (t) => (t.energy('all', 1), t.flag('refused'), 'You refuse. Everyone feels taller.'),
      },
    ],
  },
  loop: {
    tone: 'funny',
    kind: 'vote',
    title: 'Stuck in a loop',
    text: (c) => `The last two minutes start again. ${c.a} has already told the same joke twice.`,
    options: [
      {
        title: 'Let it run',
        gain: '+3 min',
        cost: 'Doom’s side repairs 6',
        run: (t) => (t.time(3), t.heal(6), 'You get 3 minutes back. So does Doom’s repair crew.'),
      },
      {
        title: 'Smash the loop',
        gain: '8 damage',
        cost: '−1 min',
        run: (t) => (t.harm(8), t.time(-1), 'The loop shatters for 8 damage. Nobody laughs at the joke.'),
      },
    ],
  },
  ferry: {
    tone: 'hard',
    kind: 'vote',
    title: 'The last ferry',
    text: () => 'A ferry is stuck between two realities. People are waving at you from the deck.',
    options: [
      {
        title: 'Go and get them',
        gain: 'They’ll remember',
        cost: '−2 min',
        run: (t) => (t.time(-2), t.flag('ferry'), 'Everyone gets off safely. The captain asks for your names.'),
      },
      {
        title: 'Keep hitting Doom',
        gain: '7 damage',
        cost: 'So will they',
        run: (t) => (t.harm(7), t.flag('left'), 'You land 7 damage. The ferry drifts out of sight.'),
      },
    ],
  },
  portal: {
    tone: 'funny',
    kind: 'vote',
    title: 'Something in the portal',
    text: () => 'A portal opens. Something useful is in there. Something else is breathing.',
    options: [
      {
        title: 'Reach in',
        gain: 'Could be great',
        cost: 'Could bite',
        secret: (c) => (lucky(c, 60) ? 'It’s safe. Everyone gets 2 energy.' : `It traps ${c.a} and costs 2 minutes.`),
        run: (t, c) =>
          lucky(c, 60)
            ? (t.energy('all', 2), 'It’s a box of batteries. Everyone gets 2 energy.')
            : (t.trap(c.A), t.time(-2), `It has ${c.a} by the sleeve. You lose 2 minutes.`),
      },
      {
        title: 'Close it, slowly',
        gain: '+2 min',
        run: (t) => (t.time(2), 'You back away. Nobody makes eye contact. You save 2 minutes.'),
      },
    ],
  },
  overload: {
    tone: 'hard',
    kind: 'vote',
    title: 'Fry the grid',
    text: () => 'You could overload the city’s power and burn everything Doom has plugged in.',
    options: [
      {
        title: 'Do it',
        gain: '7 damage to every target',
        cost: 'Everyone drops to 0 energy',
        run: (t) => (t.harm(7, true), t.drainAll(), 'Every target takes 7. So does every phone charger in Manhattan.'),
      },
      {
        title: 'Keep the lights on',
        gain: '+2 min',
        run: (t) => (t.time(2), 'The city stays bright. You save 2 minutes.'),
      },
    ],
  },
  younger: {
    tone: 'hard',
    kind: 'vote',
    title: 'A younger Doom',
    text: () => 'A younger Doom steps out of the light. He hasn’t done anything wrong yet.',
    options: [
      {
        title: 'Trust him',
        gain: 'He knows how Doom thinks',
        cost: 'He’s still Doom',
        secret: (c) => (lucky(c, 65) ? 'He means it. Doom’s next 3 plans fail.' : 'He’s taking notes. Doom repairs 9.'),
        run: (t, c) =>
          lucky(c, 65)
            ? (t.foil(3), t.flag('younger'), 'He turns on himself. Doom’s next 3 plans fail.')
            : (t.heal(9), 'He was taking notes for later. Doom’s side repairs 9.'),
      },
      {
        title: 'Send him home',
        gain: '+2 min',
        run: (t) => (t.time(2), 'You send him back with advice. You save 2 minutes.'),
      },
    ],
  },
  variant: {
    tone: 'hard',
    kind: 'vote',
    title: 'Another you',
    text: (c) => `Another ${c.a} falls out of the sky, badly hurt, and asks who won.`,
    options: [
      {
        title: 'Look after them',
        gain: 'They’ll owe you one',
        cost: '−2 min',
        run: (t, c) => (t.time(-2), t.flag('variant'), `You patch up the other ${c.a}. They promise to come back.`),
      },
      {
        title: 'Ask for advice',
        gain: 'Everyone +1 die next roll',
        run: (t) => (t.boost('all', 1), '“Hit it harder,” they say. Everyone gets 1 extra die.'),
      },
    ],
  },
  tomorrow: {
    tone: 'hard',
    kind: 'vote',
    title: 'Borrow from tomorrow',
    text: () => 'You can borrow minutes from tomorrow morning. Tomorrow would like them back.',
    options: [
      {
        title: 'Borrow them',
        gain: '+4 min',
        cost: 'Doom’s side repairs 8',
        run: (t) => (t.time(4), t.heal(8), 'You get 4 minutes. Doom gets a head start on tomorrow.'),
      },
      {
        title: 'Leave tomorrow alone',
        gain: 'Everyone +1 die next roll',
        run: (t) => (t.boost('all', 1), 'You’ll do it with what you’ve got. Everyone gets 1 extra die.'),
      },
    ],
  },
  subway: {
    tone: 'funny',
    kind: 'vote',
    title: 'Subway or rooftops?',
    text: () => 'You need to cross town. The subway is faster, unless it isn’t.',
    options: [
      {
        title: 'Take the subway',
        gain: 'Maybe +4 min',
        cost: 'Maybe −2 min',
        secret: (c) => (lucky(c, 55) ? 'It’s running. You save 4 minutes.' : 'Signal failure. You lose 2 minutes.'),
        run: (t, c) =>
          lucky(c, 55)
            ? (t.time(4), 'Every signal is green. You save 4 minutes.')
            : (t.time(-2), 'Signal failure. Across every reality. You lose 2 minutes.'),
      },
      {
        title: 'Take the rooftops',
        gain: '+1 min',
        run: (t) => (t.time(1), 'Good for the legs. You save 1 minute.'),
      },
    ],
  },
  button: {
    tone: 'funny',
    kind: 'vote',
    title: 'Do not press',
    text: () => 'There’s a big red button. The label says DO NOT PRESS. The label looks nervous.',
    options: [
      {
        title: 'Press it',
        gain: 'Something happens',
        cost: 'Something happens',
        secret: (c) =>
          lucky(c, 45) ? 'It deals 10 damage.' : lucky(c, 70) ? 'It’s the lift. Nothing happens.' : 'You lose 3 minutes.',
        run: (t, c) =>
          lucky(c, 45)
            ? (t.harm(10), 'It was the self-destruct. 10 damage.')
            : lucky(c, 70)
              ? 'A lift arrives. Nobody gets in.'
              : (t.time(-3), 'It was the snooze button, but for Doom. You lose 3 minutes.'),
      },
      {
        title: 'Walk away',
        gain: 'Everyone +1 die next roll',
        run: (t) => (t.boost('all', 1), 'Look at all this self-control. Everyone gets 1 extra die.'),
      },
    ],
  },
  split: {
    tone: 'hard',
    kind: 'vote',
    title: 'One battery left',
    text: () => 'You can power the shelters or your weapons. It’s a long night for both.',
    options: [
      {
        title: 'The shelters',
        gain: '+3 min',
        cost: 'Heroes with energy lose 1',
        run: (t) => (t.energy('all', -1), t.time(3), 'The shelters stay lit. You gain 3 minutes.'),
      },
      {
        title: 'The weapons',
        gain: 'Everyone +1 energy',
        cost: '−1 min',
        run: (t) => (t.energy('all', 1), t.time(-1), 'Everyone gets 1 energy. Nobody mentions the shelters.'),
      },
    ],
  },

  // ---------------------------------------------------------------- one hero steps up
  core: {
    tone: 'hard',
    kind: 'offer',
    title: 'Someone has to hold it',
    text: () => 'The core is about to blow. One hero can hold it together, but it’ll burn out their Ultimate.',
    options: [
      {
        title: 'Hold the core',
        gain: '+5 min for the team',
        cost: 'You lose your Ultimate',
        run: (t, c) => (
          t.spendUltimate(c.A), t.time(5), t.flag('sacrifice'), `${c.a} holds the core. The team gains 5 minutes.`
        ),
      },
    ],
    nobody: {
      title: 'Nobody moves',
      gain: '−2 min',
      run: (t) => (t.time(-2), 'Everyone looks at everyone else. The core blows. You lose 2 minutes.'),
    },
  },
  door: {
    tone: 'hard',
    kind: 'offer',
    title: 'Hold the door',
    text: () => 'The door home is closing. Whoever holds it won’t be much use for a while.',
    options: [
      {
        title: 'Hold it',
        gain: '+4 min for the team',
        cost: 'You’re trapped and lose all your energy',
        run: (t, c) => (
          t.energy(c.A, -9), t.trap(c.A), t.time(4), `${c.a} holds the door. The team gains 4 minutes.`
        ),
      },
    ],
    nobody: {
      title: 'Let it close',
      gain: '−1 min',
      run: (t) => (t.time(-1), 'The door shuts. It was probably fine. You lose 1 minute.'),
    },
  },
  audience: {
    tone: 'funny',
    kind: 'offer',
    title: 'Doom wants a word',
    text: () => 'Doom wishes to speak to one of you. He has a chair ready. And slides.',
    options: [
      {
        title: 'Sit through it',
        gain: 'Doom’s next 2 plans fail',
        cost: 'You’re trapped',
        run: (t, c) => (t.trap(c.A), t.foil(2), `${c.a} sits through 94 slides. Doom’s next 2 plans fail.`),
      },
    ],
    nobody: {
      title: 'Leave him waiting',
      gain: 'He picks someone himself',
      run: (t, c) => (t.trap(c.B), `Doom sends for ${c.b} anyway.`),
    },
  },

  // ---------------------------------------------------------------- vote for a hero
  slice: {
    tone: 'funny',
    kind: 'hero',
    title: 'The last slice',
    text: () => 'One slice of pizza survived the end of its universe. Who deserves it?',
    options: [
      {
        title: 'Give it to them',
        gain: 'Full energy and +2 dice',
        run: (t, c) => (t.energy(c.A, 4), t.boost(c.A, 2), `${c.a} gets the slice, full energy and 2 extra dice.`),
      },
    ],
  },

  // ---------------------------------------------------------------- do it for real
  toast: {
    tone: 'funny',
    kind: 'dare',
    title: 'Raise a glass',
    text: () => 'Everyone names one thing they’d save from this reality. Then drink to it.',
    options: [
      { title: 'We did it', gain: 'Everyone +1 energy', run: (t) => (t.energy('all', 1), 'Cheers. Everyone gets 1 energy.') },
      { title: 'We’re shy', gain: 'Nothing', run: () => 'The universe is a little disappointed.' },
    ],
  },
  shout: {
    tone: 'funny',
    kind: 'dare',
    title: 'Loud enough for the neighbours',
    text: () => 'On three, everybody shouts “Assemble!” One, two…',
    options: [
      { title: 'We did it', gain: '+2 min', run: (t) => (t.time(2), 'They heard that in the other Manhattan. +2 minutes.') },
      { title: 'We’re indoors', gain: 'Nothing', run: () => 'Somewhere, a neighbour is grateful.' },
    ],
  },
  kind: {
    tone: 'funny',
    kind: 'dare',
    title: 'Say something nice',
    text: () => 'Everyone pays the person on their left one real compliment. Sarcasm doesn’t count.',
    options: [
      { title: 'We did it', gain: '+2 min', run: (t) => (t.time(2), 'Doom had no plan for this. +2 minutes.') },
      { title: 'Not a chance', gain: 'Nothing', run: () => 'Doom nods. He understands completely.' },
    ],
  },
  pose: {
    tone: 'funny',
    kind: 'dare',
    title: 'Poster shot',
    text: () => 'Everyone strikes a hero pose and holds it for five seconds. No laughing.',
    options: [
      { title: 'We nailed it', gain: '6 damage', run: (t) => (t.harm(6), 'The poster alone does 6 damage.') },
      { title: 'Someone laughed', gain: 'Everyone +1 die', run: (t) => (t.boost('all', 1), 'Worth it. Everyone gets 1 extra die.') },
    ],
  },

  // ---------------------------------------------------------------- once in a while
  pigeon: {
    tone: 'rare',
    kind: 'vote',
    title: 'Your new ruler',
    text: () => 'A pigeon steps through from a reality ruled by pigeons. It expects you to bow.',
    options: [
      {
        title: 'Bow',
        gain: '+4 min',
        cost: 'It’ll be back',
        run: (t) => (t.time(4), t.flag('pigeon'), 'The pigeon is satisfied. For now. +4 minutes.'),
      },
      {
        title: 'Stand tall',
        gain: 'Everyone +1 die next roll',
        run: (t) => (t.boost('all', 1), 'You refuse. The pigeon respects that. Everyone gets 1 extra die.'),
      },
    ],
  },
  mop: {
    tone: 'rare',
    kind: 'flash',
    title: 'The night shift',
    text: () => 'A man with a mop says you’ve missed a spot. He wipes 4 minutes off the clock and leaves.',
    run: (t) => (t.time(4), 'You gain 4 minutes. Nobody got his name.'),
  },
  sleigh: {
    tone: 'rare',
    kind: 'vote',
    festive: true,
    title: 'Crash landing',
    text: () => 'A red sleigh comes down on Fifth Avenue. The driver is fine, and he owes you one.',
    options: [
      {
        title: 'Open the sack now',
        gain: 'Everyone +2 energy',
        run: (t) => (t.energy('all', 2), 'Batteries included. Everyone gets 2 energy.'),
      },
      {
        title: 'Save it for later',
        gain: 'He’ll find you',
        secret: () => 'He hits Doom for 12 in the last stage.',
        run: (t) => (t.flag('santa'), 'He taps his nose, checks a list and takes off.'),
      },
    ],
  },
};
export type EventId = keyof typeof events;

export const eventIds = Object.keys(events);
