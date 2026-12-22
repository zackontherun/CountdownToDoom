# Countdown to Doom

[Play Countdown to Doom](https://zackontherun.github.io/CountdownToDoom/)

**Call up a friend** makes a personal link. Pick their name and hero, and chat apps show a matching picture. They tap it, Doom speaks to them by name, and they’re playing a one-minute, one-thumb fight within seconds. One tap sends their score back to you with your name on the board. Names, scores and plans travel in the part of the link after the `#`, which browsers never send to a server.

**Party Mode** is for 2–6 friends on one team. Choose **Learn in 5 taps** to play a short practice round without changing a saved game. Destroy any two engines to bring down Doom’s shield, then reduce his health to zero before midnight. The clock advances after each turn, so you have time to talk. Everyone gets two moves per turn. Power hit and Team up each recharge when the shield breaks.

- **Play on your phones** lets one player create a room. Friends scan the QR code or enter the six-character code, then tap Join room. The host starts once everyone has joined. Only the active player controls the attack. Teammates can mark a target or suggest a move without spending a turn. After the shield breaks each phone votes once, with the active player breaking ties.
- **Share one screen** uses the same rules. Choose the player count, pick one hero per person, pass the device after two moves, and vote by a show of hands.
- **Classic** keeps the full Manhattan map, four or five heroes, secret Gambits and a human or computer opponent on one screen. The AI demo is in the Classic setup screen.

Follow the gold target and suggested move or tap a different engine to change targets. The next move and the cost of ending your turn appear on the board. The vote previews both the time remaining and Doom’s health for each choice.

## Phone connections

Keep the host’s tab open. Each phone can reload in its original tab to reconnect. The host holds the move history and can take a disconnected player's turns. Closing the room ends the session. If a network blocks connections, try a common Wi-Fi network or use Share one screen.

Live rooms use PeerJS Cloud for signalling and WebRTC data channels with the library's default connection services. If a direct connection stalls, a guest automatically tries an encrypted WebSocket relay on the shared public shiftr.io broker. Messages use ephemeral TweetNaCl keys with no retained publications. The public services can see connection metadata and may be unavailable. Use nicknames and share room codes only with your group. The host validates moves and transmits seats, votes and a replayable sequence of actions. Each browser computes the same rolls locally. Reconnection information stays in session storage. Shared-screen games run without a room service.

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

Browser checks use Python Playwright after a build. `python3 scripts/door_check.py` follows a call-up from the link to the reply and back. Add `?menu` to the address to skip the opening that new visitors see. Run `python3 scripts/party_check.py` for Party or `python3 scripts/ui_check.py` for Classic. Set `CHROME_PATH` for a custom Chromium executable. The Party check covers native playback, the practice round, saved games, voting and rematches at all five group sizes.

For a multi-device check, serve `dist/` at `http://127.0.0.1:8282` and run a local PeerServer on port 9000 with path `/`. Loopback-only hosts also need a STUN listener on 127.0.0.1 port 3478. Run `python3 scripts/phones_check.py`. The local connection settings apply only on localhost or 127.0.0.1 with `?peer=local`. The browser check uses isolated mobile contexts with actual WebRTC connections. To test the backup path, run an MQTT broker with WebSocket support at `ws://127.0.0.1:9300` and set `ROOM_URL=http://127.0.0.1:8282/?peer=relay` when running the same check.

## Code

| Path | Contents |
|---|---|
| `src/core/minute.ts` | The one-minute fight: timing, multiplier, scoring and titles |
| `src/core/call.ts`, `src/core/words.ts` | Call-up links, the score board, Doom’s opening lines and the messages people send |
| `src/ui/door.ts` | The opening, the fight, the result and the call-up screen |
| `src/ui/rift.ts`, `src/ui/strike.ts`, `src/ui/sound.ts` | Live clock effect, hero attacks and sound effects |
| `src/core/party.ts` | Party actions, powers, clock, rewards, vote and outcome |
| `src/core/guidance.ts` | Suggested targets, moves and the five-step practice game |
| `src/core/table.ts` | Room seats, voting, move validation and replay |
| `src/ui/phones.ts` | Phone connections and recovery |
| `src/ui/relay.ts` | Encrypted fallback for phone connections |
| `src/core/data.ts` | Shared locations, roster and Classic card text |
| `src/core/types.ts`, `src/core/config.ts` | Classic game state and tuning |
| `src/core/engine.ts`, `src/core/ai.ts` | Classic actions, validation and computer seats |
| `src/core/rng.ts` | Seeded dice and shuffling for both modes |
| `src/ui/` | Screens, board, art, sound, player and saves |
| `tests/` | Rules, saved game and simulation tests |

The random generator state is part of each save. Repeating the same actions from the same save produces the same dice.
