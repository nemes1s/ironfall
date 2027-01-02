# Iron Hunger

An original isometric squad tactics game: command a lance of four mechs through a three-mission campaign, or a seeded Contract Run across the Crimson Archipelago. Earn credits from objectives and salvage, upgrade mechs in the lab, and keep a dropship fitted and repaired in the ship yard.

## Run

Open `index.html` in a browser. There is no build step and nothing to install.

To play on a phone, run `npm run phone` and open one of the addresses it prints (same Wi-Fi, or Tailscale). Open pages reload when code changes and keep the battle in progress. Anyone on those networks can open the game while it is up; `npm run phone:down` stops it.

### Co-op

`npm run coop` (needs Go 1.23+) starts the co-op server and prints its addresses. Open one, choose **New co-op battle** (two to four players share a lance) or **New duel** (one lance against another), and send the link to friends who can reach that address. No accounts there; on the hosted game, battles with others take one. How it works: [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md).

## Test

Needs Node 22+; the co-op tests also need Go and are skipped without it.

```sh
npm test                  # unit tests + smoke test
npm run playtest          # bots play every mission; bugs, edge cases and balance → playtest/out/report.md
npm run check             # tests, quick playtest, and the mutation check of the playtest itself
npm run test:server       # the co-op server's own tests
node test/browser/account.js # passkeys and email codes in Chrome (first for all three: npm ci --prefix server/world)
npm run test:coop-browser # two Chrome windows play co-op, a third takes over a seat
npm run test:duel-browser # two Chrome windows fight a duel
node test/browser/run.js  # pixel gates in headless Chrome (CHROME=<path> if not the macOS default)
node test/browser/tabs.js # run tab bar on phone and desktop sizes
```

`test/smoke.js` loads the game headless with a fake canvas that throws on bad drawing input. It checks the mech lab, options, sound rules and enemy targeting, then for every mission checks that all objectives are reachable from the landing zone, checks input, sets off a barrel and plays a scripted battle. Last it checks that winning pays out and saves. `node test/smoke.js 9000 1` runs only mission 1 for 9000 frames.

On every pull request and push to `main`, GitHub runs one smoke test per mission, server checks and three isolated Chrome tests. The browser tests use temporary accounts, capture email codes locally and play co-op and duels on a local Go server. All jobs must pass before `main` deploys. The full unit suite and playtest run locally.

The playtest (`playtest/`) plays like a person: bots see only what is on screen and act through mouse and keyboard events. Four personas (a careful tactician, a rusher, a random-input monkey, a random-loadout refitter) play missions and campaign chains with several seeds, while oracles watch for crashes, NaNs, stuck units, dropped orders, softlocks, illegal fits, salvage accounting and non-determinism, and balance is checked against target bands in `playtest/targets.js`. `npm run mutants` plants known bugs to prove each oracle still catches its bug. `npm run autoloop -- --agent claude` hands each finding to a coding agent and keeps the fix only if a new test fails without it and every gate passes. Agents start at [AGENTS.md](AGENTS.md).

## Layout

Plain scripts that share one global scope, loaded in this order by `index.html`:

| File | What it holds |
|---|---|
| `js/config.js` | Every tunable number: unit stats, model proportions, upgrade costs and power |
| `js/portable-math.js` | Trig that gives the same bits in every browser, for co-op |
| `js/util.js` | Seeded random, angles, 3D vector helpers |
| `js/events.js` | Event bus (`on`, `off`, `emit`): mission start/end, fire, damage, destroy, objective |
| `js/tuning.js` | Registry of every look-and-feel parameter, edited in the debug menu |
| `js/options.js` | The Options panel and its saved settings, including difficulty (tuned in `DIFFICULTY` in `js/config.js`), and the Full screen button |
| `js/missions.js` | The campaign and the training tour: maps, spawns, objectives and rewards per mission |
| `js/world.js` | Houses, Empire, Covenant, minor polities, worlds and jump lanes |
| `js/objectives.js` | Objective types (destroy, reach, no losses, time…) and how they are checked |
| `js/map.js` | Map generation, ground painting, walkability, A* pathfinding |
| `js/iso.js` | Isometric projection, camera, the lit box renderer used by models |
| `js/models.js` | Mech, vehicle and building models; leg IK and walk cycle |
| `js/icons.js` | Stat icons |
| `js/grade.js` | Mission conditions (hour, air) → colour grade, wind, dust |
| `js/audio.js` | Sound effects, synthesised with Web Audio; no audio files |
| `js/effects.js` | Particles: muzzle flashes, smoke, sparks, explosions, dust; plays their sounds |
| `js/game.js` | Game state, fog of war, combat, explosives, AI, movement, the update tick |
| `js/powers.js` | The four ultimates |
| `js/orders.js` | The one door for everything a player does to a battle |
| `js/tour.js` | The training tour: lesson rules, the panel, the first-visit hint |
| `js/refit.js` | The refit bay: mounts, previews, damage and heat charts, lance view, test range |
| `js/coop.js` | Co-op: lobby, turns, snapshots; its server is `server/` |
| `js/duel.js` | Duel: rules, and what each side may know; runs on the server (`server/referee.js`) |
| `js/duel-client.js` | Duel in the browser: draws what the referee reports |
| `js/post.js` | WebGL post pass: two unsharp masks and the colour grade |
| `js/render.js` | Drawing the world and the minimap |
| `js/marks.js` | What the HUD draws on the field (callouts, brackets, target) and the muted terrain |
| `js/palette.js` | Key colours, pushed to canvas, models and CSS |
| `js/telegraph.js` | Targeting and movement lines |
| `js/hud.js` | The HUD panels: counters, objectives, map/DATA tab, lance cells |
| `js/input.js` | Camera control, mouse and touch selection and orders, keyboard |
| `js/contracts.js` | Generated Contract Run missions: jobs, biomes, layouts, threat budgets, modifiers |
| `js/director.js` | In-battle events (reinforcements, supply drops), patrol routes and elites |
| `js/run.js` | Contract Run save, star map, board, travel, standing, diplomacy |
| `js/ship.js` | Dropship hulls, fittings, wear, yard repairs, buying a new ship |
| `js/campaign.js` | Saved progress, credits, upgrades, briefing / mech lab / ship yard / debrief screens |
| `js/account.js` | Accounts: passkey sign-in, download, deletion; its server is `server/world/` |
| `js/debug.js` | Debug menu (backquote key, `?debug`, or Options) |
| `js/main.js` | Game loop and start-up |

Because the scripts share one scope, two files can't declare the same top-level name; the smoke test fails if they do.

Tests and tooling, outside the game:

| Path | What it holds |
|---|---|
| `test/harness.js` | Loads the real scripts headless in a VM; used by every test and the playtest |
| `test/*.test.js` | Unit, content-validation and regression tests (`node --test`) |
| `playtest/` | Autoplay: driver (player input), bots, oracles, metrics, balance targets, runner, mutation check, autoloop |
| `tools/serve.js` | `npm run phone`: serves the game to phones, reloads open pages on code changes |
| `docs/DESIGN.md`, `CHANGELOG.md` | What is true now, and why it changed; kept short for agents |

The simulation is top-down (`x`, `y` on the ground, `z` up). Only drawing and mouse input go through the isometric projection in `iso.js`.

Campaign progress is saved in localStorage under `ironfall-campaign`. A Contract Run uses `ironfall-run` and is deleted when the lance is wiped or the tour of eight contracts is done. Both saves keep the dropship hull, fittings, and spare ship modules.

Adding a mission: append an entry to `MISSIONS` and run `npm test`; it fails if any spawn or objective can't be reached or a field is wrong. A new objective kind is one entry in `OBJECTIVE_TYPES`. Add the mission's number to the list in `.github/workflows/test.yml` too.

Planned work: [MUSIC_PLAN.md](MUSIC_PLAN.md).
