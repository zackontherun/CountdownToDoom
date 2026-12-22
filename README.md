# Countdown to Doom

[Play Countdown to Doom](https://zackontherun.github.io/CountdownToDoom/)

**Call up a friend** makes a personal link. Pick their name and hero, and chat apps show a matching picture. They tap it, Doom speaks to them by name, and they’re playing a one-minute, one-thumb fight within seconds. One tap sends their score back to you with your name on the board. Names, scores and plans travel in the part of the link after the `#`, which browsers never send to a server.

**Party Mode** is for 2–6 friends on one team, with one phone each or one shared screen. Choose **Learn in 5 taps** for a short practice round.

1. **Take any two of the three stones.** They hold up his shield. Each does what its name says: the Time Stone wins back minutes, the Power Stone gives everyone energy, and the Reality Stone is the easiest to take. Doom uses whichever one you leave him.
2. **Smash his armour**, then hit him or close the rifts that speed up the clock.
3. **Finish him together.** Everyone taps in as the ring closes, one after another.

Each turn is two moves. Attacking charges you up, your power and combos spend it, and blocking stops whatever Doom has planned. Doom shows his next plan before he does it.

- **Every hero can act on someone else’s turn.** Spend 1 energy to jump in on a friend’s roll, each in their own way. Thor calls lightning, Scarlet Witch rerolls it, Captain America blocks Doom’s plan.
- **Every pair of heroes has a combo.** Both players pay, and both have to agree.
- **Every hero has two bigger forms.** Attacking, blocking and helping fill the ring round your face. Thor takes the Odinforce, then becomes Rune King Thor. The last form unlocks an Ultimate.
- **The multiverse interrupts.** Votes, offers, dares and sacrifices, with no repeats in a game. On phones, votes stay hidden until everyone’s in, and some choices come back later.
- **Midnight isn’t always the end.** Get everyone’s timing right and you win a few minutes back.

There are three difficulty levels, eight timelines, four moods for Doom, side missions, several endings and random scenes after the credits.

| Mode | How it works |
|---|---|
| Play on your phones | One player opens a room. Friends scan the code, tap the link or type six characters. Each phone shows only what that player can do. |
| Share one screen | The same rules on one phone, tablet or laptop. Point to vote, and hand it round. |
| Classic | The full Manhattan map, four or five heroes, hidden traps and a human or computer Doom. |

## Phone connections

Keep the host’s tab open. Any phone can refresh and get its seat back, including the host’s. If a phone drops out, the host’s phone plays for that hero until they return, and a friend with the code can take over. Nobody holds the game up: rolls, votes and combo requests all move on by themselves. If a network blocks connections, try a common Wi-Fi network or use Share one screen.

Only the host’s phone plays the soundtrack. Tap the music button on another phone to turn it on there too.

Live rooms use PeerJS Cloud for signalling and WebRTC data channels with the library's default connection services. If a direct connection stalls, a guest automatically tries an encrypted WebSocket relay on the shared public shiftr.io broker. Messages use ephemeral TweetNaCl keys with no retained publications. The public services can see connection metadata and may be unavailable. Use nicknames and share room codes only with your group. The host checks every move, then sends the seats and the list of moves. Each browser works out the same rolls from them. Another phone’s vote is never sent before the reveal. Reconnection details stay on the phone and work for 45 minutes. Shared-screen games run without a room service.

Games save separately in this browser. Music plays through one native audio element across every screen. A packaged track starts on page load when the browser permits it, or on the first tap or key press. The music switch remembers mute separately from sound effects. Under Settings, choose a file to play a local track for this session. It stays on the device.

Unofficial fan-made game for private play. Not affiliated with or endorsed by Marvel.

## Development

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run sim                 # Classic balance
npm run sim:party -- 1000   # Party balance by group size and strategy
```

The development entry is `dev.html`. To include a shared soundtrack, place `theme.mp3` at the repository root before building. The build copies the supplied `portraits/` and `art/` folders and audio into `dist/` and loads these files from beside the HTML. Without that file, the music control opens the device picker. The build creates the game at `dist/index.html` and copies it to `index.html`. Publish tested changes and the matching root HTML to `main`. GitHub Actions checks the build and deploys it to the existing Pages site.

The build also writes one small page per hero (`thor/`, `iron/` and so on) plus `fight/`. They hold the preview tags for chat apps, then pass the visitor on to the game with everything after the `#` intact. Set `SITE_URL` when publishing somewhere else, because preview pictures need a full address. Run `python3 scripts/make_cards.py` to redraw the pictures in `cards/`.

Browser checks use Python Playwright after a build. Serve `dist/` at `http://127.0.0.1:8282` first. Add `?menu` to the address to skip the opening that new visitors see.

| Check | What it does |
|---|---|
| `scripts/door_check.py` | Follows a call-up from the link to the reply and back |
| `scripts/party_check.py` | Plays 15 whole shared-screen games on eight screen sizes and checks every button fits |
| `scripts/phones_check.py` | Plays whole games on 2–6 separate phones. Phones refresh, die and get replaced, and all of them must agree after every move |
| `scripts/ui_check.py` | Plays Classic |

`phones_check.py` needs a PeerServer on port 9000 with path `/` and a STUN listener on 127.0.0.1 port 3478. Add `relay` to test the backup path, which needs an MQTT broker with WebSocket support at `ws://127.0.0.1:9300`. The local addresses apply only on localhost or 127.0.0.1 with `?peer=local` or `?peer=relay`.

`npm run sim:party -- 1000` plays every level at every team size with five kinds of player, from experts to a table that follows the hints. Each level is tuned for the people it’s meant for: Casual for beginners (80–90% wins), Standard for friends who know the game (60–75%), Legendary for experts (35–50%). Following the hints on Standard wins fewer than one game in three.

## Code

| Path | Contents |
|---|---|
| `src/core/minute.ts` | The one-minute fight: timing, multiplier, scoring and titles |
| `src/core/call.ts`, `src/core/words.ts` | Call-up links, the score board, Doom’s opening lines and the messages people send |
| `src/ui/door.ts` | The opening, the fight, the result and the call-up screen |
| `src/ui/rift.ts`, `src/ui/strike.ts`, `src/ui/sound.ts` | Live clock effect, hero attacks and sound effects |
| `src/core/party.ts` | Party rules: moves, rolls, clock, plans, forms, finale and endings |
| `src/core/heroes.ts` | Every hero’s passive, power, jump-in, Ultimate and combos |
| `src/core/world.ts` | Levels, timelines, Doom’s moods and plans, side missions |
| `src/core/events.ts` | Multiverse events and what they lead to |
| `src/core/doom.ts`, `src/core/story.ts` | What Doom says, endings, awards and the scenes after the credits |
| `src/core/pilot.ts`, `scripts/party-sim.ts` | Simulated players and the balance report |
| `src/core/guidance.ts` | Hints and the five-tap practice |
| `src/core/table.ts` | Room seats, voting, move validation and replay |
| `src/ui/party.ts`, `src/ui/views.ts` | Party’s screens: what happens when, and what they say |
| `src/ui/arena.ts`, `src/ui/aura.ts`, `src/ui/glow.ts` | The battlefield, the light round each hero, and every form’s colours |
| `src/ui/phones.ts`, `src/ui/room-view.ts` | Phone connections, recovery and the lobby |
| `src/ui/relay.ts` | Encrypted fallback for phone connections |
| `src/core/data.ts` | Shared locations, roster and Classic card text |
| `src/core/types.ts`, `src/core/config.ts` | Classic game state and tuning |
| `src/core/engine.ts`, `src/core/ai.ts` | Classic actions, validation and computer seats |
| `src/core/rng.ts` | Seeded dice and shuffling for both modes |
| `src/ui/` | Screens, board, art, sound, player and saves |
| `tests/` | Rules, saved game and simulation tests |

The random generator state is part of each save. Repeating the same actions from the same save produces the same dice.
