[![make.fun](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/xuqian193/best-space-exploration-game-20261204-1200/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/xuqian193/best-space-exploration-game-20261204-1200/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)

# Farlight — Chart the Ember Reach

A complete, original space exploration game for the [make.fun bounty](https://make.fun/bounty/best-space-exploration-game-20261204-1200). It runs in a desktop browser from static files with no network requests, played with keyboard and mouse.

You command the survey vessel **SSV Farlight** on a 60-sol expedition across the Ember Reach: 12 star systems, plus one hidden. Chart systems, survey planets from orbit, land the rover to collect samples, manage fuel and hull, dodge asteroid fields and solar flares, trade at the Reach Station — and recover the 3 fragments of the Ancient Beacon to reveal the hidden system and win. Lose the ship, or run out of sols, and the expedition ends.

## How to play

- **Star chart (Tab):** click a system to warp there. Warps cost fuel and one sol.
- **Flight:** W / arrows thrust, A / D steer, S brakes. Fly close to a planet and press **E** to survey its sites, **F** to land the rover. **R** refines 5 helium-3 into 25 fuel — or, with no helium, emergency-synthesizes 20 fuel for 40 credits. **D** docks at the Reach Station (Hearthgate system). **Slingshot:** sweep past a planet inside its gold gravity ring, moving along the tangent, and the planet lends you speed plus 18 fuel — the dashed gold arc shows the flyby before you take it.
- **Surface:** drive the rover with WASD / arrows. Collect 3 samples, dodge the red storm cells, and return to the lander before its power runs out. Craters slow you down. **Q** aborts the run early (samples kept, half a sol, the site stays untouched).
- **Station:** buy fuel and hull repairs, sell survey data, alloys and crystals, install upgrades (Engine, Deep Scanner, Cargo Bay, Shield Plating). The cargo bay caps how much alloy, helium-3 and crystal you can carry.
- **Encounters:** warps sometimes bring a solar flare, a raider, a derelict freighter or a drifting cache — each with a choice to make.
- **M** mute · **H** help · **Esc** pause · **R** new expedition on the end screen.

## Scoring

Systems charted ×100, discoveries ×50, data ×2, alloys ×1, crystals ×2, credits, beacon fragments ×500. The end screen shows the full expedition report.

## Files

- `game/` — the playable game (static files only; `index.html` + `src/*.js`). All art is procedural canvas drawing and all sound is synthesized with WebAudio — no image or audio assets, no network requests.
- `game/src/config.js` — tuning, names, encounter texts and the outpost logs.
- `game/src/world.js` — galaxy generation (seeded, deterministic).
- `game/src/sim.js` — flight physics, survey, rover, station economy, encounters, scoring.
- `game/src/render.js` — all drawing: starfield, planets, ship, rover, HUD, discovery log.
- `game/src/input.js` — keyboard and mouse input.
- `game/src/audio.js` — synthesized sound effects (WebAudio).
- `game/src/random.js` — seeded RNG and small math helpers.
- `game/src/shots.js` — screenshot staging: drives the real simulation into each shot's state.
- `screenshots/` — 4 real renders of the game's own code (title, flight, surface, victory).
- `tests/game.test.mjs` + `tests/render.test.mjs` — unit + playtest coverage: `node --test tests/game.test.mjs tests/render.test.mjs` (61 tests: 48 game + 13 render).
- `main.ts` — the entrypoint: copies `game/` + `screenshots/` to `/output` and writes `dossier.json` with `buildDossier` from `vendor/makefun-game.ts` (kit copy, unchanged).
- `shots.json` — the four screenshot definitions.

## Run it

```sh
node serve.ts            # serves game/ at http://localhost:8080
# or: python3 -m http.server --directory game
```

Build the hand-in (twice, to check byte-identical output):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Credits

An original game: its idea, art, sounds, music and names were made for this entry. No commercial game was copied. Built with the make.fun kit (see `vendor/makefun-game.ts`, unchanged from the kit).
