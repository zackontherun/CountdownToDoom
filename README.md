# Countdown to Doom

[Play on one shared screen](https://zackontherun.github.io/CountdownToDoom/)

**Party Mode** is a cooperative game for 2–6 people. Pick one card each and enter names if you like. Take two actions, then pass the screen. Destroy any two engines, vote on a team attack or a clock rewind, and beat Doom before midnight. A signature attack and Team Up are available to each player once per phase. Both recharge at the shield break.

**Classic** keeps the full Manhattan map, four or five heroes, secret Gambits and a human or computer opponent. Any seat can be automated. The Classic demo leaves your game intact.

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

The development entry is `dev.html`. To include a shared soundtrack, place `theme.mp3` at the repository root before building. The build copies the audio into `dist/` and loads it from beside the HTML. Without that file, the music control opens the device picker. The build creates the game at `dist/index.html` and copies it to `index.html`. Publish tested changes and the matching root HTML to `main`. GitHub Actions checks the build and deploys it to the existing Pages site.

Browser checks use Python Playwright after a build. Run `python3 scripts/party_check.py` for Party or `python3 scripts/ui_check.py` for Classic. Set `CHROME_PATH` for a custom Chromium executable. The Party check exercises native audio playback, screen transitions, mute and resume.

## Code

| Path | Contents |
|---|---|
| `src/core/party.ts` | Party actions, powers, clock, rewards, vote and outcome |
| `src/core/data.ts` | Shared locations, roster and Classic card text |
| `src/core/types.ts`, `src/core/config.ts` | Classic game state and tuning |
| `src/core/engine.ts`, `src/core/ai.ts` | Classic actions, validation and computer seats |
| `src/core/rng.ts` | Seeded dice and shuffling for both modes |
| `src/ui/` | Screens, board, art, sound, player and saves |
| `tests/` | Rules, saved game and simulation tests |

The random generator state is part of each save. Repeating the same actions from the same save produces the same dice.
