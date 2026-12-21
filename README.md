# Countdown to Doom

**Play:** https://zackontherun.github.io/CountdownToDoom/

A 5-vs-1 board game for one shared screen: 4–5 Avengers race the Doom Clock across Manhattan while one player (or the AI) is Doctor Doom.

Unofficial fan-made game for private play. Not affiliated with or endorsed by Marvel. Every name and line of game text lives in `src/core/data.ts`, so a reskin to original characters only touches that file.

## Run it

```bash
npm install
npm run dev        # play locally with hot reload (opens /dev.html)
npm run build      # dist/index.html + ./index.html: one self-contained file, works offline (commit ./index.html)
npm test           # 23 rules tests, including 300 full bot games
npm run sim        # balance report: 600 bot games each for 4 and 5 heroes (add games=1000)
python3 scripts/ui_check.py   # browser checks on dist/index.html (needs Playwright + Chrome)
```

## Layout

| Path | What it is |
|---|---|
| `src/core/types.ts` | State, actions and events (plain JSON) |
| `src/core/config.ts` | Every tunable number |
| `src/core/data.ts` | Board, heroes, Doom's orders, Gambits, all names |
| `src/core/engine.ts` | The rules: `checkAction`, `applyAction`, invariants, state hash |
| `src/core/ai.ts` | Bots for every seat (heroes and Doom) |
| `src/core/simulate.ts` | Bot-vs-bot games for tests and the sim |
| `src/ui/` | Board (SVG), panels, dice tray, banners, sound, save/resume |
| `tests/engine.test.ts` | Rules tests |
| `scripts/sim.ts`, `scripts/ui_check.py` | Balance report and browser checks |

The core is pure and deterministic: the seeded RNG state lives in the game state, so a saved game resumes with the same future dice, and the same seed plus the same actions always gives the same state hash.
