# Ironfall

An original isometric squad tactics game: command a lance of four mechs, scout through the fog, and destroy the enemy command bunker.

## Run

Open `index.html` in a browser. There is no build step and nothing to install.

## Test

```sh
node test/smoke.js
```

This loads the game headless with a fake canvas that throws on bad drawing input, checks box selection and move orders, then plays a scripted battle to the end.

## Layout

Plain scripts that share one global scope, loaded in this order by `index.html`:

| File | What it holds |
|---|---|
| `js/config.js` | Every tunable number: unit stats, model proportions, mission layout |
| `js/util.js` | Seeded random, angles, 3D vector helpers |
| `js/map.js` | Map generation, ground painting, walkability, A* pathfinding |
| `js/iso.js` | Isometric projection, camera, the lit box renderer used by models |
| `js/models.js` | Mech, vehicle and building models; leg IK and walk cycle |
| `js/effects.js` | Particles: muzzle flashes, smoke, sparks, explosions, dust |
| `js/game.js` | Game state, fog of war, combat, AI, movement, the update tick |
| `js/render.js` | Drawing the world, minimap and HUD |
| `js/input.js` | Camera control, mouse selection and orders, keyboard |
| `js/main.js` | Game loop and start-up |

Because the scripts share one scope, two files can't declare the same top-level name; the smoke test fails if they do.

The simulation is top-down (`x`, `y` on the ground, `z` up). Only drawing and mouse input go through the isometric projection in `iso.js`.

Planned work: [MUSIC_PLAN.md](MUSIC_PLAN.md).
