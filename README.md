# Ironfall

An original isometric squad tactics game: command a lance of four mechs through a three-mission campaign, earn credits from objectives and salvage, and upgrade your mechs in the mech lab between missions.

## Run

Open `index.html` in a browser. There is no build step and nothing to install.

## Test

```sh
node test/smoke.js              # everything
node test/smoke.js 9000 1       # only mission 1, 9000 frames; handy for running missions in parallel
```

This loads the game headless with a fake canvas that throws on bad drawing input. It checks the mech lab, options, sound rules and enemy targeting, then for every mission checks that all objectives are reachable from the landing zone, checks input, sets off a barrel and plays a scripted battle. Last it checks that winning pays out and saves.

GitHub runs it on every pull request and every push to `main`, one job per mission.

## Layout

Plain scripts that share one global scope, loaded in this order by `index.html`:

| File | What it holds |
|---|---|
| `js/config.js` | Every tunable number: unit stats, model proportions, upgrade costs and power |
| `js/util.js` | Seeded random, angles, 3D vector helpers |
| `js/options.js` | The Options panel and its saved settings, including difficulty (tuned in `DIFFICULTY` in `js/config.js`) |
| `js/missions.js` | The campaign: maps, spawns, objectives and rewards per mission |
| `js/map.js` | Map generation, ground painting, walkability, A* pathfinding |
| `js/iso.js` | Isometric projection, camera, the lit box renderer used by models |
| `js/models.js` | Mech, vehicle and building models; leg IK and walk cycle |
| `js/audio.js` | Sound effects, synthesised with Web Audio; no audio files |
| `js/effects.js` | Particles: muzzle flashes, smoke, sparks, explosions, dust; plays their sounds |
| `js/game.js` | Game state, fog of war, combat, explosives, AI, movement, objectives, the update tick |
| `js/render.js` | Drawing the world, minimap and HUD |
| `js/input.js` | Camera control, mouse and touch selection and orders, keyboard |
| `js/campaign.js` | Saved progress, credits, upgrades, briefing / mech lab / debrief screens |
| `js/main.js` | Game loop and start-up |

Because the scripts share one scope, two files can't declare the same top-level name; the smoke test fails if they do.

The simulation is top-down (`x`, `y` on the ground, `z` up). Only drawing and mouse input go through the isometric projection in `iso.js`.

Campaign progress is saved in the browser's localStorage under `ironfall-campaign`.

Adding a mission: append an entry to `MISSIONS` and run the smoke test; it fails if any spawn or objective can't be reached. Add its number to the list in `.github/workflows/test.yml` too.

Planned work: [MUSIC_PLAN.md](MUSIC_PLAN.md).
