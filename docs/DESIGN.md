# Ironfall — design (what is true now)

## Pitch
- Isometric RTS-lite: one lance of 4 mechs, 3-mission campaign, browser, no build, no deps.
- Feel: readable tactics over APM. Focus fire, terrain, explosives, retreat-to-heal.

## Loop
- Briefing → (Mech lab) → Deploy → battle → Debrief (payout) → next mission. `campaign.js`
- Win: every `primary` objective done → 1.2s countdown → `endMission(true)`. `objectives.js`
- Lose: all player mechs destroyed, or for `STRANDED_GRACE` 6s every survivor is `stranded`, or `disarmed` (no working gun or loaded pod) with no crate that can repair one (`cannotFight`; a running win countdown still wins). Retry keeps credits/upgrades. Save: localStorage `ironfall-campaign`.
- Credits: mission `reward` + side-objective rewards + salvage (enemy `bounty`), banked on win only.
- Lab: 5 upgrades × 3 levels per mech; cost credits, draw power ≤ `POWER_SUPPLY`; sell = full refund. Cooling = +25%/level heat loss (`dissipation`), not reload.

## Content (data; add rows, not code)
- units: `UNIT_TYPES` config.js. kind mech | vehicle | structure. Player `ROSTER` hare, bulwark, lancer, mortar. Vehicle/structure missile kit is fixed `gear`: viper (IR), hawk (radar), jammer truck (jammer + EMP rockets), drone nest (loiter).
- models: `RIGS` config.js (proportions) + `MODELS` models.js (boxes). Every unit type needs both. Mechs: `MECH_MODELS` one draw fn per BODIES part id; destroyed parts `CHARRED`, severed ones not drawn.
- bodies (mechs only): `BODIES` bodies.js via `biped()`: torso, armL/R, legL/R (raider: no arms) + modules reactor, sensor, sink (torso), actL/R (legs), weapons per RIGS muzzle. Part/module `hp` = share of maxHp; torso 0.7. Per-type `resist` {kinetic, thermal, em}; modules `MODULE_RESIST` (EM −0.5).
- damage types: `WEAPON_DAMAGE` bodies.js. mg/cannon kinetic · mortar .6 kin/.4 therm · laser .6 therm/.4 em · blast .5/.5 · heat (burn) thermal.
- missions: `MISSIONS` missions.js: map, spawns, objectives, reward. Landfall · Dry Crossing · Iron Gate.
- objectives: `OBJECTIVE_TYPES` objectives.js: destroy, destroyAll, reach, noLosses, time.
- upgrades: `UPGRADES` config.js; difficulty: `DIFFICULTY` config.js (damage taken multipliers).
- explosives: `explodes: {radius, damage}` on barrel, depot. Neutral; never auto-targeted.
- crates: 40% drop from non-structures, heal 40% maxHp, clamped → `CRATE_*` config.js, `pickUpCrates` game.js. On a mech: every attached part/module +40% of its max (`repairBody`), destroyed ones come back; severed stay gone.
- validation: `test/content.test.js` checks every table's refs and shapes.

## Systems
- sim: top-down x,y,z-up; 32px tiles, 64×48 map. Only render/input use iso projection. `iso.js`
- tick: `update(dt)` game.js; runs only in phase `play`; dt clamped 0.05. `main.js`
- random: sim uses seeded `random()` util.js; never `Math.random` in sim (audio/effects may). Cosmetic ground paint uses its own `seededRandom(mission.map.seed)` so trees/tints cannot shift the battle stream.
- ground: `GROUND_LAYERS` ground.js. 128² tiles generated from wrapping noise (`GROUND_TILES`); no image files. Painted once per mission onto `groundCanvas` at angles/scales that never line up, faded by macro waves, weighted by terrain (`layerWeight`); rock tiles get rubble ground, shown where the massif's corners round off. Scorch marks still write into the same canvas.
- mountains: scenery.js. Rock tiles → one height mesh, vertex every half tile (`massifVertex`): rim at `ROCK_HEIGHT` 26, pulled into the rock; inside climbs to ≤ `PEAK_HEIGHT` 56, capped so it hides no more behind than a 26 block. Sim still uses square tiles at 26. Each tile is baked to a sprite on first sight (`rockSprite`, one per tile, ~13 MB for 483 tiles).
- trees: scenery.js. 12 generated sprites (`TREE_SPRITES`: snag, dead, pine, brush), clumped by stand (`placeTrees`); every scrub tile has some (marks slow ground).
- water: water.js, code only. `paintWater` adds grey wet bank, scum line and depth shading to `groundCanvas`; the ragged shore stays inside water tiles, so drawn water is never walkable. `drawWaterGlints`: drifting lines on visible tiles, timed by `missionTime` (still while paused).
- fog: `explored` / `visible` per tile, lit by player mech optics with line of sight (rock blocks). Player sees own units, units with a fresh identified track, discovered structures (`canSee(team, u, from)` sense.js).
- sensors (sense.js; `SENSORS`/`SIGNATURE`/`DETECT` weapons.js; `sensors` per UNIT_TYPES): reading = signature × (range/d)². optics visual (range = sight; size, movement, scrub ×.6), ir thermal (mech heat), radar (by kind, emits), esm hears emitters, contact only. Firing flashes visual+thermal 1.5s. Mech sensor module out → optics only, ×.6.
  - track per team and unit: q builds/decays → 1 contact .3, 2 identified .8, 3 tracked 2. Unread → blip at last spot, err grows, dropped after 10s. `contacts()` drawn on map + minimap.
  - enemy side: tracks player mechs only. A unit acts on what it identifies, or what a datalink peer does (`ALERT_RADIUS`; everywhere while an enemy relay stands). Damage from a player reveals the shooter (`reveal`).
  - silent (`E`, `u.silent`): radar off, speed ×.7, visual ×.7 (`SIGNATURE.silent`); cell flag "SIL".
- paths: A* 8-way, no corner cut, then line-of-walk shortcuts. `findPath` map.js
  - line test: exact grid traversal `hasClearPath` (sampling missed clipped corners).
  - structures: steps passing within structure size + largest mover size cost +6 tiles (`STRUCTURE_DETOUR`); shortcuts must clear them (`clearOfStructures`). Cost, not wall: attackers can still close in.
- movement: `followPath` game.js. Waypoint reached <5px; a squadmate holding a waypoint → stop beside the last (within 2 × size), pass a corner once the next leg is clear.
  - blocked player mech re-plans from where it stands (once per spot, `plannedAt`); never slides. Enemies slide along walls.
- separation: units push apart each tick; structures fixed. `separateUnits`
- AI: patrol near home; acquire seen mechs within `aggro×LEASH`; alert idle peers over the datalink; head for the track, not the mech; give up when the track drops or leaves the leash; `TARGET_BIAS` scoring. Turrets and bunkers fire only at what they see. `thinkEnemy` game.js
- missiles (missiles.js): `launcher` modules (BODIES) fire `salvo` every `reload` s when the target is in `MUNITIONS` range and no squadmate is in line or near the burst (`tryLaunch`); pod heat holds like a gun. Mortar: 12 laser-guided, 4 per salvo.
  - guidance: `laser` follows a target a friendly `designator` (Hare, range 340, line of sight, not silent) is lasing; `wire` needs its shooter to see a fresh track. `hasContact`, `steer` (turns `turn` rad/s).
  - lock: contact held `lockTime` s before launch, wire also needs the target tracked (`holdLock`); lost contact → `missileLost`, the missile falls. No designator left on a team → laser pods fire unguided.
  - seekers (`SEEKERS`/`SEEKER`: ir, radar, anti-radiation, dual): lock like a wire, then home on the strongest return in their cone, unit or decoy, friend or foe; dual needs heat and radar (decoys bunched together fool it). arm needs an emitter.
  - countermeasures: `cm` modules (hare flare 6, bulwark/brute smoke 2, lancer chaff 4) fire on their own at incoming missiles (`CM_TRIGGER`) and on a heard lock; `C` holds them (`u.cmHold`, flag "HOLD"). flares/chaff out-shine; smoke blocks optics, IR, lasers, designators, wires (`smokeStop`); chaff cuts radar returns.
  - ring on a locked enemy grows with `lockProgress`; a mech with passive receiver (`esm`, Hare) shows red doll frame + "LOCK" (`warnedOf`).
  - flight: lofted `arc`, scatter + lead, sweeps units/rock/ground; bursts on contact or out of `fuel`. Direct hit traced through armor, splash on friend or foe. EMP (`sure`) always reaches a module.
  - drones (`droneBay`, automatic; `DRONES`, `droneTask`): recon orbits its carrier and sees over rock; loiter seeks a remembered blip and dives; strike is piloted, needs the carrier within `link` and no enemy jammer. `jammer` cuts radar returns ×.3 and is loud; `pd` (bulwark/brute) shoots enemy missiles and drones in range, for heat and ammo.
- shots: `fire`/`updateShots`/`resolveShot` game.js; `WEAPONS` weapons.js (spread, lead); ballistics.js. Each tick sweeps the flight segment against unit cylinders and rocks.
  - aim error = spread × moving / off-axis / sensor lost / hot barrel (`SPREAD`); misses fly to range × `MISS_REACH`; splash and stray rounds hit friend or foe.
  - rock in the way (`hasShot` ballistics.js): units don't pick that target; ordered and chasing units walk until it clears; turrets hold. Lobbed shells exempt. A lance with no working gun plays on. [ballistics.test.js]
  - a mech holds fire while a squadmate is in line (`clearShot`); if standing it steps to the nearest spot with a shot (`sidestep`). A barrel inside rock fires from the centre line (`gunPoint`).
- damage: `damage(target, amount, source, {types, from, at, burn, ray, face, pen})` game.js; difficulty multiplier first. Non-mechs: one hp pool.
  - armor: only weapon hits (`pen`): `strike` body.js, `resolvePen` ballistics.js. eff = plate / max(cos θ, cos 70°); pen < ½ eff bounces, < eff scales by pen/eff. Every hit wears the plate (`ARMOR.ablate`, thermal ×2). EM ignores armor, hits modules in full, structure ×.3. Module chance ×2 clean, ×1 partial, 0 bounce (EM adds). Shells hit `top`; barrel blast pen 30.
  - overpen: traced rounds only, not grazes: pen ≥ eff + `depth` → part takes `overpenKeep` .45 of the damage left, pen drops by eff + depth, round goes on through the parts on its line, then units behind (`flyThrough` game.js; laser too). Depths: mech torso 40, limbs 20; tank 40, turret 30, bunker 80, relay 70, depot 80, barrel 60.
  - data: `WEAPONS.pen` mg 20 · laser 70 · cannon 60 · mortar 40. Plates front/side/rear/top + `depth`: BODIES per part (limbs ×.7), UNIT_TYPES `armor` (relay/depot/barrel 0). Burn, heat and direct `damage()` without `pen` skip armor.
  - direct round on a mech: `raycastBody` through part `box`es (torso frame; legs hull frame) → first part and face; a round that clips none grazes the nearest.
  - splash and undirected hit: side from attacker bearing vs torso (`sideOf`), part by `faces` weight (`pickPart`). Module chance `MODULE_HIT` 15% × (1 + em share) (`pickModule`). body.js
  - resist per type; module overflow → its part → parent (torso). Torso has no parent. `u.hp` = maxHp × min(torso, reactor) share (`syncHp`); dies when either hits 0.
  - destroyed severable part: sever chance `SEVER` .25 + 1.5 × overkill/max → `debris`; else stays as `destroyed`.
- crits (mechs, `CRIT` weapons.js, `flagCrit` body.js): penetrating ray through central 15% of a face (`core`) → live module in that part, no roll. Ammo gun destroyed → cook-off `WEAPONS.cookoff` × module max into its part (mg .5, cannon 1.5, mortar 2; laser none). Reactor hit (not burn) at ≥ restart → torso takes module max thermal + half its heat. Override shot past hold: jam 3s with chance 2 × excess share.
- modules: `MODULE_ROLES` bodies.js (launcher, designator, weapon, …); working = hp > 0, not hot, not jammed, part `ok` (`isWorking`).
  - weapon: fires its muzzle; reload × fitted/working guns. reactor: not working → no move/fire. actuator: all 1, some `limp` .45, none 0. sensor: none → sight ×.6. sink: leak .8/s.
- heat: heat.js. Degrees per node; units = degrees × capacity (part 3, module 1). Sources: shot (weapon `heat` per shot), walking (`HEAT.walk`/px per actuator), reactor 2/s, thermal damage taken × 3.
  - conducts module↔part↔parent (`conduct` .8), leaks (part .06, module .03; × `dissipation`). Hot at `limit` 100 (`overheat` event) until < `restart` 70. Over limit: burns thermal into itself.
  - hold: a weapon whose next shot passes `hold` 85% waits (`readyWeapons`). `H` toggles `heatOverride` on selected player mechs; enemies always hold.
  - sustained fire reaches hold in ~9–14s (lancer, hare, bulwark, raider); mortar never.
- debris: severed parts fly (gravity 700, bounce .35, rock/edge reflect), settle at `DEBRIS.grace` 1.6s, stay as wreckage (cap 80). Cosmetic: no block, no hits. `updateDebris` body.js
- HUD (hud.js, style.css; flat, chamfered, colours = `PALETTE` config.js): counters, map/DATA panel and 9 command buttons top left (`COMMANDS` input.js, same actions as the keys); objectives top right; lance cells bottom left (`cardReadout`: core %, heat gauge, OVR/SIL/LOCK/HOLD/RKT flags). Hidden behind screens. ≤700px wide or ≤520px tall: no DATA tab, cells and buttons along the bottom, objectives folded to the first open one (tap unfolds).
- controls help: `.touch-help` on `pointer: coarse`, else `.mouse-help` (index.html `#controls-help`).
- damage diagram: `drawPaperdoll` doll.js, wireframe per mech (`BUILD`, `dollShapes`): armor fill by hp (ok/worn <60%/critical <30%), destroyed dark + cross, severed dashed outline, module pips ok/worn/lost/hot/jammed, heat glow > 40% limit, rim as thick as the front plate, crit flash. Same drawing in cells, DATA tab, lab. Field marks and muted terrain: marks.js (`muteTone`; water repainted over it).
- camera: bounds grow by what the panels cover, measured live (`hudCover` input.js). On a wide briefing the lance is centred left of the column (`centerCameraOn(ids, screenX)`).
  - zoom: `camera.zoom` scales the canvas, `ZOOM_MIN` 0.5 – `ZOOM_MAX` 1.75; start `startZoom` = short side/640 in 0.7–1. Client→screen only via `fromClient`/`viewSpan` iso.js.
  - touch: drag pans (fling decays `FLING_DECAY`), pinch zooms about the fingers, tap = click, hold `LONG_PRESS_MS` then drag = box. A finger may wobble `TOUCH_DRAG_THRESHOLD` 12px and still tap. Taps hit units within +`TOUCH_SLOP`px.
  - desktop: left-drag box, middle-drag pans, wheel notch / trackpad pinch (ctrlKey) zoom at cursor, other wheel deltas pan (`isWheelNotch` heuristic). Box near edge scrolls.
  - follow: clicking the sole selected mech's card again keeps it centred until any manual camera move (`moveCamera`).
  - page: `touch-action` blocks browser pinch/double-tap zoom; canvas and minimap take all touches.

## Seams (extend here)
- events: `on/off/emit` events.js. `missionStart{mission}` `fire{unit,target,module}` `launch{unit,target,module}` `lock{unit,target}` `countermeasure{unit,kind}` `droneLaunch{unit,drone}` `intercept{unit,target,hit}` `steer{missile}` `missileLost{missile,reason}` `detonate{missile,unit,at}` `damage{target,amount,source,types,round?,part?,module?,face?,pen?}` (amount dealt: after difficulty and armor) `destroy{unit}` `partLost{unit,part,severed}` `moduleLost{unit,module}` `overheat{unit,node}` `crit{unit,kind,part,module}` `impact{shot,unit,at}` (once per round fired) `objective{objective}` `missionEnd{mission,won}`. Listener throws are caught + `console.error`.
- new objective kind: one `OBJECTIVE_TYPES` entry `{fields, count?, check→'done'|'failed'|null, settle?}`.
- new unit: `UNIT_TYPES` + `RIGS` + `MODELS` rows; mechs also a `BODIES` row whose part ids match `MECH_MODELS`; content test enforces (incl. weapon heat per shot < hold).
- new module behaviour: a `MODULE_ROLES` role + the code that reads it (`modulesWith(u, role)`).
- new mission: `MISSIONS` row; smoke checks every spawn/objective reachable.
- new ground layer: one `GROUND_LAYERS` row (`tile` in `GROUND_TILES` or a `color`, `scale`, `angle`, `strength`, `on` weights); content test checks the tile exists.
- script order (one global scope): config → util → events → options → missions → objectives → bodies → weapons → map → iso → ground → scenery → water → models → audio → effects → body → heat → ballistics → sense → missiles → doll → game → render → marks → hud → input → campaign → main.

## Invariants (gate in brackets)
- a round never deals more than its damage, however many things it goes through [playtest:damage-conservation, armor.test.js]
- armor never negative; a bounce without EM costs no hp [playtest:armor, armor.test.js]
- nothing but a drone senses through rock; no enemy unit shows without a fresh identified track [playtest:perception, sense.test.js]
- an enemy never acts on a mech its side has no track of [sense.test.js]
- never NaN in unit x,y,hp,heading,torso,gaitPhase,cooldown,moveBlend or shots [playtest:nan]
- hp ≤ maxHp [playtest:hp-overflow]; units in bounds, movers on walkable tiles [playtest:bounds/unwalkable]
- selection only holds live player units [playtest:selection, regressions:wrecks]
- credits ≥ 0; power used ≤ supply; levels 0..3 [playtest:economy]
- overlay shown iff phase ≠ play [playtest:overlay]; time frozen while paused [playtest:pause]
- body: every node hp in 0..max, state matches hp, mech alive iff torso and reactor stand [playtest:body, body.test.js]
- only a weapon module alive, on an intact part, not hot or jammed, with a working reactor fires [playtest:fired-module, heat.test.js]
- held fire never overheats or burns; heat conducts without being made or lost [heat.test.js]
- every round fired resolves exactly once, within its flight time [playtest:shot-accounting, ballistics.test.js]
- a guided missile turns only while its designator or wire shooter has contact; point defense never fires on its own side or past range; drones stay on the map [playtest:missile/point-defense/drone, missiles.test.js, drones.test.js]
- rockets stay finite, burn a second of fuel per second flown and never outlive it [playtest:missile, missiles.test.js]
- a launcher's range reaches from where the mech stops to fire (0.85 × unit range) [content.test.js]
- debris finite, settled after grace + 0.1s, never moves once settled, never inside rock, count ≤ max [playtest:debris, debris.test.js]
- a unit with a route moves (player 8s, enemy 15s); mechs that can't walk are exempt [playtest:stuck]
- a lance that can't walk or can't shoot ends the battle [body.test.js, regressions:stranded]
- a move order ends within 96px of its target unless replaced [playtest:order-dropped, regressions]
- primaries done → win within 6s [playtest:softlock]
- same seed + same inputs → same result [playtest:nondeterminism]
- event listeners never throw [playtest:listener-error]
- every walkable tile can be scrolled clear of the HUD and clicked, at any window size and zoom [regressions:HUD; browser elementFromPoint sweep]
- the ground under the pointer/fingers stays put while zooming; clicks hit what is drawn at any zoom [camera.test.js; test/browser/zoom-pixels.js]
- the damage diagram shows each part/module state in its colour; every lance cell holds diagram, name and figures [doll.test.js; doll-pixels.js]; panels fit the window without overlapping, buttons ≥ 40px; screens open at their top, titles clear of Options; ground muted, selection and range rings teal [hud.test.js, style.test.js, test/browser/style-pixels.js]
- every spawn/objective reachable from the landing zone [smoke]
- ground tiles wrap without a seam; overlay coverage stays partial; paintGround never draws `random()` [ground.test.js]
- painted ground has detail, no tile-border grid, and no self-repeat at any layer period; road/scrub/water read apart from open ground [test/browser/ground-pixels.js]
- massif rim = `ROCK_HEIGHT`, never drawn outside rock tiles, peaks never hide more behind them than a 26 block; plants dull, rooted, only and always on scrub [scenery.test.js]
- massif tops are textured, not flat; stands don't read bright green [test/browser/scenery-pixels.js]
- water paint stays on water tiles, shore width varies; glints sit on wet texels and move with mission time [water.test.js]
- shore is uneven and lighter than open water; only water pixels move [test/browser/water-pixels.js]

## Balance (targets `playtest/targets.js`; last full run 2026-12-23, 5 seeds)
- bots: tactician fires through heat while fighting, back to hold on any hot pip, scouts silent; rusher leaves override on, seeks a crate when gunless.
- Win rate tactician: easy 100% · normal 73% (target 60–95) · hard 47% (target 30–85). Rusher: easy 100% · normal 40% (target 10–70) · hard 7%.
- Dry Crossing is the spike: tactician 2/5 normal, 0/5 hard; Iron Gate 4/5, 3/5.
- damage share: mortar 34% · bulwark 27% · lancer 24% · hare 15% (band 8–50%). Friendly fire 1%.
- enemy seekers hit 28% without an answer (band 15–80%), 5% with one (≤ 10%).
- side objectives: fuel depots done in 0% (Landfall) / 12% (Iron Gate) of wins (target ≥ 20%). Out of band.

## Gates
- `npm test`: unit tests (`test/*.test.js`) + smoke (`test/smoke.js`). ~4 min.
- CI (`.github/workflows/test.yml`): smoke only, one job per mission.
- `npm run playtest:quick` (~2 min) / `npm run playtest` (105 jobs, ~14 min) → `PLAYTEST_OK`.
- `npm run mutants`: 30 planted defects, each must be caught by its oracle → `MUTANTS_OK 30/30`. Jobs are pinned; a balance change can move a battle off them (rescan, repin).
- browser-only: `test/browser/{zoom,doll,ground,sense,missile,enemy,style}-pixels.js`, `test/browser/{scenery,water}-pixels.js` (CDP Runtime.evaluate in a live battle) → `*_PIXELS_OK`.
- `npm run check`: all of the above.
- stop hook `.cursor/hooks.json`: reruns test + quick playtest when code changed since last green.
- `npm run autoloop -- --agent claude`: playtest → agent fix → gates → commit per finding.

## Open
- Fuel depot side objectives rarely done: the tactician shoots primaries first and the bunker ends the battle in 1.2s, so depots only fall by accident. Bot priority or objective design? (design call)
- Enemies never use heat override; a stranded mech can't be recovered except by a crate under it.
- Player mechs catch on wall corners by design (commit adc0b13) — kept; re-plan added so orders still arrive.
- Crate on a full-health mech is consumed for nothing. Intended?
- Mouse wheel vs trackpad scroll is guessed from delta shape (`isWheelNotch`); unusual mice may pan instead of zoom. Not tested on real iOS/Android hardware yet.
