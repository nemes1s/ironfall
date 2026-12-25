# Ironfall — design (what is true now)

## Pitch
- Isometric RTS-lite: one lance of 4 mechs. Campaign (3 missions) or Contract Run (seeded tour). Browser, no build, no deps.
- Feel: readable tactics over APM. Focus fire, terrain, explosives, retreat-to-heal.

## Loop
- Mode select `showModeSelect` (`main.js`); last command in `ironfall-mode`. Campaign: Briefing → (Mech lab / Ship yard) → Deploy → battle → Debrief (payout) → next mission. `campaign.js`. Save `ironfall-campaign`.
- Contract Run `run.js`: star map (`WORLDS.x,y` + `LANES`) → 3-job board of local powers (`localPowers`: holder, home, adjacent) → briefing → battle → debrief names the hired House. Jump `jumpFee()` (stock drive `JUMP_FEE` 150). Dead hull (`ship.hp` 0) cannot jump. Petition `PETITION_COST` 200 / broker `BROKER_COST` 250. Standing −100..100; hire if ≥ `HIRE_FLOOR` −40. Empire/Covenant jobs after 3 House wins. 8 wins (`TOUR_CONTRACTS`) ends the tour. Wipe deletes `ironfall-run`; campaign save stays.
- Dropship `ship.js`: new campaign/run start `SHIPS.skiff` hull 160, stock `SHIP_ITEMS` on drive/sensors/hold/bay/plate. Jump and win wear hull + one module. Yard `showShipYard`: fit, repair hull (`SHIP_REPAIR_RATE` 3) / module (`SHIP_MODULE_RATE` 80), buy shop modules, buy cutter/hauler/lance (old hull sells at half; non-stock modules return to `shipStores`). Stock bay floor 0.5 = `FIELD_FLOOR`.
- Win: every `primary` objective done → 1.2s countdown → `endMission(true)`. `objectives.js`
- Lose: all player mechs destroyed, or for `STRANDED_GRACE` 6s every survivor is `stranded`, or `disarmed` (no working gun or loaded pod) with no crate that can repair one (`cannotFight`; a running win countdown still wins). Campaign retry keeps credits/upgrades. Run lose is permadeath.
- Credits: mission `reward` + side-objective rewards + `bounty` (kill credits), banked on win only.
- Lab: 5 upgrades × 3 levels per mech; cost credits, draw power ≤ `powerSupply`; sell = full refund. Cooling = +25%/level heat loss (`dissipation`), not reload. Refit hangar (`showRefit`): diagram, mount bays, module cards; select a mount then a card. Shop sells basics; surplus sells at half. Win: `snapshotLance` + `recoverSalvage`. Stock modules reset; field repair floors structure at `shipFieldFloor()` (stock 50%); `repairMech` buys the rest. Lose: no new wear, no salvage. Battle win wears the ship.

## Content (data; add rows, not code)
- units: `UNIT_TYPES` config.js. kind mech | vehicle | structure. Player `ROSTER` hare, bulwark, lancer, mortar. Turret range 340 (past Lancer 330). Vehicle/structure missile kit is fixed `gear`: viper (IR), hawk (radar), jammer truck (jammer + EMP rockets), drone nest (loiter).
- models: `RIGS` config.js (proportions) + `MODELS` models.js (boxes). Every unit type needs both. Mechs: `MECH_MODELS` one draw fn per BODIES part id; destroyed parts `CHARRED`, severed ones not drawn.
- items: `ITEMS` items.js. Each row: `name, role, size, hp, power, price, shop` plus the role's numbers. Guns also `kind, damage, reload, range, projectileSpeed, splash, heat`. Cores: `reactorHeavy`/`sensorSuite`/`sinkDeep`/`actuatorFast` salvage-only; `sensorLight` in shop.
- bodies (mechs only): `BODIES` bodies.js via `biped()`: torso, armL/R, legL/R (raider: no arms) + `mounts`. Stock `stockFit`/`modulesFromFit`; live defs `u.body.defs` (`moduleOf`). Lancer `gunR` empty. Brute `bruteCannon`. Campaign `stores`/`loadouts`/`fitted`/`damage`. Salvage on win: modules with hp left (part destroyed/torn cap 50%); shot-out lost, including fitted player kit (`captureMech` restores stock); vehicles/buildings `salvage` at 50%. Carriers: M2 brutes, hawk `strikeBay`, nest `loiterBay`. `js/salvage.js`. Part/module `hp` share of maxHp; torso 0.7.
- damage types: `WEAPON_DAMAGE` bodies.js. mg/cannon kinetic · mortar .6 kin/.4 therm · laser .6 therm/.4 em · blast .5/.5 · heat (burn) thermal.
- missions: `MISSIONS` missions.js: map, spawns, objectives, reward, `conditions {hour, air}` (grade.js). Landfall (dawn, mist) · Dry Crossing (noon, dust) · Iron Gate (dusk, smoke).
- run: `FACTIONS` (12 Houses, Empire, Covenant, 8 minors), `WORLDS` 18, `LANES`, `START_WORLD` ashfall. `generateMission` templates assault/relays/cache/gate; seed mirrors the layout on x and/or y (`orientMission`). Relays still clear and road a cache like Dry Crossing. world.js, contracts.js.
- ships: `SHIPS` skiff/cutter/hauler/lance, each with a detailed `silhouette` SVG (hull, canopy, bay, engines); `SHIP_ITEMS` stock vs shop. Tuned drive jump 110. Deep array petition ×0.75. Wide hold repair ×0.7. Yard bay floor 0.62. Heavy plate soak 0.25. ship.js.
- objectives: `OBJECTIVE_TYPES` objectives.js: destroy, destroyAll, reach, noLosses, time.
- upgrades: `UPGRADES` config.js; difficulty: `DIFFICULTY` config.js (damage taken multipliers); Graphics option: `GRAPHICS` config.js (canvas ratio cap, shader, particle density; cosmetic, applies at once) [graphics.test.js].
- explosives: `explodes: {radius, damage}` on barrel, depot. Neutral; never auto-targeted.
- crates: 40% drop from non-structures, heal 40% maxHp, clamped → `CRATE_*` config.js, `pickUpCrates` game.js. On a mech: every attached part/module +40% of its max (`repairBody`), destroyed ones come back; severed stay gone.
- validation: `test/content.test.js` checks every table's refs and shapes.

## Systems
- sim: top-down x,y,z-up; 32px tiles, 64×48 map. Only render/input use iso projection. `iso.js`
- tick: `update(dt)` game.js; runs only in phase `play`; dt clamped 0.05. `main.js`
- random: sim uses seeded `random()` util.js; never `Math.random` in sim (audio/effects may). Cosmetic ground paint uses its own `seededRandom(mission.map.seed)` so trees/tints cannot shift the battle stream.
- ground: `GROUND_LAYERS` ground.js. 128² tiles generated from wrapping noise (`GROUND_TILES`); no image files. Painted once per mission onto `groundCanvas` at angles/scales that never line up, faded by macro waves, weighted by terrain (`layerWeight`); rock tiles get rubble ground, shown where the massif's corners round off. Scorch marks still write into the same canvas.
- mountains: scenery.js. Rock tiles → one height mesh, vertex every half tile (`massifVertex`): rim at `ROCK_HEIGHT` 26, pulled into the rock; inside climbs to ≤ `PEAK_HEIGHT` 56, capped so it hides no more behind than a 26 block. Sim still uses square tiles at 26. Each tile is baked to a sprite on first sight (`rockSprite`, one per tile, ~13 MB for 483 tiles).
- trees: scenery.js. 12 generated sprites (`TREE_SPRITES`: snag, dead, pine, brush), clumped by stand (`placeTrees`); every scrub tile has some (marks slow ground). Walkers knock down what they touch (`knockTrees`, reach size + 3): trees tip away over 0.9s, brush flattens; stays down; cosmetic, scrub still slows; hot-reload snapshot keeps `felled`.
- water: water.js, code only. `paintWater` adds grey wet bank, scum line and depth shading to `groundCanvas`; the ragged shore stays inside water tiles, so drawn water is never walkable. `drawWaterGlints`: drifting lines on visible tiles, timed by `missionTime` (still while paused).
- fog: `explored` / `visible` per tile, lit by player mech optics with line of sight (rock blocks). Player sees own units, units with a fresh identified track, discovered structures (`canSee(team, u, from)` sense.js).
- sensors (sense.js; `SENSORS`/`SIGNATURE`/`DETECT` weapons.js; fitted sensor `sensors` else UNIT_TYPES): reading = signature × (range/d)². optics visual (range = sight × fitted `sight`; size, movement, scrub ×.6), ir thermal (mech heat), radar (by kind, emits), esm hears emitters, contact only. Firing flashes visual+thermal 1.5s. Mech sensor module out → optics only, ×.6.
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
  - countermeasures: `cm` modules (hare flare 6, bulwark/brute smoke 2, lancer chaff 4) fire on their own at incoming missiles (`CM_TRIGGER`) and on a heard lock; `C` holds them (`u.cmHold`, flag "HOLD"). Cell shows `FLR n`/`CHF n`/`SMK n` (`chargesLeft`); a throw names FLARE/CHAFF/SMOKE over the mech for 1.2s (`cmCalls` marks.js). flares/chaff out-shine; smoke blocks optics, IR, lasers, designators, wires (`smokeStop`); chaff cuts radar returns.
  - ring on a locked enemy grows with `lockProgress`; `warnedOf` (esm) or an inbound guided missile (`threatened`) shows red doll frame + "LOCK" and the ring. Enemy missiles draw a threat line to their mark (`telegraphs`).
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
- modules: `MODULE_ROLES` bodies.js (launcher, designator, weapon, …); defs from the unit's fit; working = hp > 0, not hot, not jammed, part `ok` (`isWorking`).
  - weapon: fires its muzzle; reload × fitted/working guns. Identical items form one group with its own cooldown and range (`weaponGroups`, `fireMixed`). A mixed mech closes to the highest-DPS group's range (`engageRange`) and fires other guns when they reach. Stock one-group fits still use chassis `UNIT_TYPES` numbers. reactor: not working → no move/fire; fitted `heat`/`supply`. actuator: all 1, some `limp` .45, none 0; fitted `speed`. sensor: none → sight ×.6. sink: leak from item else .8/s.
- heat: heat.js. Degrees per node; units = degrees × capacity (part 3, module 1). Sources: shot (weapon `heat` per shot), walking (`HEAT.walk`/px per actuator), reactor (fitted `heat` else 2/s), thermal damage taken × 3.
  - conducts module↔part↔parent (`conduct` .8), leaks (part .06, module .03; × `dissipation`). Hot at `limit` 100 (`overheat` event) until < `restart` 70. Over limit: burns thermal into itself.
  - hold: a weapon whose next shot passes `hold` 85% waits (`readyWeapons`). `H` toggles `heatOverride` on selected player mechs; enemies always hold.
  - sustained fire reaches hold in ~9–14s (lancer, hare, bulwark, raider); mortar never.
- debris: severed parts fly (gravity 700, bounce .35, rock/edge reflect), settle at `DEBRIS.grace` 1.6s, stay as wreckage (cap 80). Cosmetic: no block, no hits. `updateDebris` body.js
- HUD (hud.js, style.css; flat, chamfered, colours = `PALETTE` config.js): counters, map/DATA panel and 9 command buttons top left (`COMMANDS` input.js, same actions as the keys; Hold CM lights with `cmHold`); objectives top right; lance cells bottom left (`cardReadout`: core %, heat gauge, OVR/SIL/LOCK/HOLD/FLR/CHF/SMK/RKT flags). Hidden behind screens. ≤700px wide or ≤520px tall (`compactView` iso.js): one top strip (time, lance, objectives folded to the first open one, tap unfolds; Options as an icon), small map under it, short cells and 6 buttons along the bottom (no centre/zoom buttons, DATA tab, kills, bounty); picked mechs numbered not named; range ring only when one mech is picked. Between-battle screens pin leave nav in sticky `.screen-nav` under the title (`screenNav`); ship strip, star map contract cards with `mission.briefing` summaries (shared subgrid rows), standing meters, mode cards; briefing lance chips.
- damage diagram: `drawPaperdoll` doll.js, rear-view of that mech's model boxes (`dollShapes`; rest pose, fitted guns, left on the left): armor fill by hp (ok/worn <60%/critical <30%), destroyed dark + cross, severed dashed outline, module pips ok/worn/lost/hot/jammed, heat glow > 40% limit, rim as thick as the front plate, crit flash. Same drawing in cells, DATA tab, lab, refit. Field marks and muted terrain: marks.js (`muteTone`; water repainted over it).
- camera: bounds grow by what the panels cover, measured live (`hudCover` input.js). On a wide briefing the lance is centred left of the column (`centerCameraOn(ids, screenX)`).
  - zoom: `camera.zoom` scales the canvas, `ZOOM_MIN` 0.5 – `ZOOM_MAX` 1.75; start `startZoom` = short side/640 in 0.85–1. Client→screen only via `fromClient`/`viewSpan` iso.js; follow: clicking the sole selected mech's card again keeps it centred until any manual camera move (`moveCamera`); its number key twice within `DOUBLE_PRESS_MS` centres once [camera.test.js].
  - touch: drag pans 1:1 with the finger; glide starts only at lift-off, from the last `FLING_WINDOW_MS`, capped `FLING_MAX`, decays `FLING_DECAY`, pinch zooms about the fingers, tap = click, hold `LONG_PRESS_MS` then drag = box. A finger may wobble `TOUCH_DRAG_THRESHOLD` 12px and still tap. Taps hit units within +`TOUCH_SLOP`px.
  - desktop: left-drag box, middle-drag pans, wheel notch / trackpad pinch (ctrlKey) zoom at cursor, two-finger scroll and other wheel deltas pan (`isWheelNotch` heuristic). Box near edge scrolls.
  - page: `touch-action` blocks browser pinch/double-tap zoom; canvas and minimap take all touches; controls help: `.touch-help` on `pointer: coarse`, else `.mouse-help` (index.html `#controls-help`).

## Presentation (cosmetic; never changes a battle)
- tuning: `tunables()` / `tune(key)` tuning.js, one registry; saved in localStorage `ironfall-tuning`; the sim never reads it.
- debug menu (debug.js): backquote key, `?debug`, or Options. Built from `TUNABLES` + this mission's `GRADE_PARAMS`; per-group and full reset, copy as JSON, fps/particle meter only while open; redrawn on `missionStart`.
- colours: `PALETTE` config.js, key yellow `#ffd62e` + slate blue `#2c3f79`, caution orange, danger red; chrome mean HSL S ≤ 0.42. `applyPalette` palette.js pushes to canvas, doll, minimap, livery, CSS vars.
- icons: `icon(name)` icons.js on lab upgrades, stat grid, counters; always beside the name.
- lines: `telegraphs()` telegraph.js. Attack/fire-at-will/threat dashes flow to the target; inbound enemy missiles too; routes end in a diamond; enemy routes off by default, cut at the fog. Only what the player sees or tracks. Aim = `u.aimId/aimedAt` (game.js).
- grade: `gradeFor` grade.js = hour + air; air also sets FX wind and dust colour; override `grade.<mission>.<param>`; briefing names the conditions.
- post (post.js, WebGL 1, before marks and lines): large-radius unsharp (rim light/shade) on a quarter-size blur, small unsharp for detail, then grade. Shaders ask for `highp`. No WebGL, or Graphics low → `flatGrade` (2D, grade only).
- fx (effects.js): cached sprites, own `fxRandom`; `BLASTS` per explosion kind, `impactEffects`, smoke/fire/scorch/prints; cap `fx.max` 900, sheds short-lived before scorch, soot and fires (`LASTING`).
  - drawn ≠ simulated: hits on vehicles/structures pulled toward centre (`surfaceOf`), rockets in side-by-side lanes (`laneOf`), flares drawn lofted.

## Seams (extend here)
- events: `on/off/emit` events.js. `missionStart{mission}` `fire{unit,target,module}` `launch{unit,target,module}` `lock{unit,target}` `countermeasure{unit,kind}` `droneLaunch{unit,drone}` `intercept{unit,target,hit}` `steer{missile}` `missileLost{missile,reason}` `detonate{missile,unit,at}` `damage{target,amount,source,types,round?,part?,module?,face?,pen?}` (amount dealt: after difficulty and armor) `destroy{unit}` `partLost{unit,part,severed}` `moduleLost{unit,module}` `overheat{unit,node}` `crit{unit,kind,part,module}` `impact{shot,unit,at}` (once per round fired) `objective{objective}` `missionEnd{mission,won}`. Listener throws are caught + `console.error`.
- new objective/mission/unit/item/ground/faction/world/template/ship/ship-item = one table row (or `generateMission` branch). smoke checks every spawn/objective reachable.
- new unit: `UNIT_TYPES` + `RIGS` + `MODELS` rows; mechs also a `BODIES` row whose part ids match `MECH_MODELS`; content test enforces (incl. weapon heat per shot < hold).
- new item: one `ITEMS` row; a mount on `BODIES` names `accepts` and `stock`. new ship module: one `SHIP_ITEMS` row; a `SHIP_MOUNTS` bay names `accepts` and `stock`. new module behaviour: a `MODULE_ROLES` role + the code that reads it (`modulesWith(u, role)`). new ground layer: one `GROUND_LAYERS` row (`tile` in `GROUND_TILES` or a `color`, `scale`, `angle`, `strength`, `on` weights); content test checks the tile exists.
- script order (one global scope): config → util → events → tuning → options → missions → world → objectives → bodies → weapons → items → map → iso → ground → scenery → water → models → icons → grade → audio → effects → body → condition → heat → ballistics → sense → missiles → doll → game → post → render → marks → palette → telegraph → hud → input → contracts → run → ship → campaign → salvage → debug → main.

## Invariants (gate in brackets)
- a round never deals more than its damage, however many things it goes through [playtest:damage-conservation, armor.test.js]; armor never negative; a bounce without EM costs no hp [playtest:armor, armor.test.js]
- nothing but a drone senses through rock; no enemy unit shows without a fresh identified track [playtest:perception, sense.test.js]; an enemy never acts on a mech its side has no track of [sense.test.js]
- never NaN in unit x,y,hp,heading,torso,gaitPhase,cooldown,moveBlend or shots [playtest:nan]; hp ≤ maxHp [playtest:hp-overflow]; units in bounds, movers on walkable tiles [playtest:bounds/unwalkable]
- selection only holds live player units [playtest:selection, regressions:wrecks]; credits ≥ 0; power used ≤ supply; levels 0..3 [playtest:economy]; overlay shown iff phase ≠ play [playtest:overlay]; time frozen while paused [playtest:pause]; player fits legal [playtest:illegal-fit]; salvage only on a win, never a shot-out module [playtest:salvage]
- body: every node hp in 0..max, state matches hp, mech alive iff torso and reactor stand [playtest:body, body.test.js]
- only a weapon module alive, on an intact part, not hot or jammed, with a working reactor fires [playtest:fired-module, heat.test.js]
- held fire never overheats or burns; heat conducts without being made or lost [heat.test.js]; every round fired resolves exactly once, within its flight time [playtest:shot-accounting, ballistics.test.js]
- a guided missile turns only while its designator or wire shooter has contact; point defense never fires on its own side or past range; drones stay on the map [playtest:missile/point-defense/drone, missiles.test.js, drones.test.js]
- rockets stay finite, burn a second of fuel per second flown and never outlive it [playtest:missile, missiles.test.js]
- a launcher's range reaches from where the mech stops to fire (0.85 × unit range) [content.test.js]
- debris finite, settled after grace + 0.1s, never moves once settled, never inside rock, count ≤ max [playtest:debris, debris.test.js]
- a unit with a route moves (player 8s, enemy 15s); mechs that can't walk are exempt [playtest:stuck]
- a lance that can't walk or can't shoot ends the battle [body.test.js, regressions:stranded]
- a move order ends within 96px of its target unless replaced [playtest:order-dropped, regressions]; primaries done → win within 6s [playtest:softlock]
- same seed + same inputs → same result [playtest:nondeterminism]; event listeners never throw [playtest:listener-error]
- every walkable tile can be scrolled clear of the HUD and clicked, at any window size and zoom [regressions:HUD; browser elementFromPoint sweep]
- the ground under the pointer/fingers stays put while zooming; clicks hit what is drawn at any zoom [camera.test.js; test/browser/zoom-pixels.js]
- the damage diagram shows each part/module state in its colour; every lance cell holds diagram, name and figures; each mech's diagram matches that mech's rear-view model [doll.test.js; doll-pixels.js]; panels fit the window without overlapping, buttons ≥ 40px; panels leave ≥ 60% of a phone screen to the battle; screens open at their top, titles clear of Options; leave-screen nav stays in view without scrolling and after content scroll [style-pixels leaveNavInView, smoke:ship yard]; contract cards share employer, title, summary, pay and button rows when a name wraps [style-pixels contract titles aligned]; each star-map card shows its mission briefing [run.test.js star map contract cards include each mission summary]; a store card offers Fit only for the selected mount [loadout.test.js]; ground muted, selection and range rings key yellow, no teal anywhere, UI blue mean S ≤ 0.42 [hud.test.js, style.test.js, test/browser/style-pixels.js]
- every spawn/objective reachable from the landing zone [smoke], including generated contracts [contracts.test.js hop-2 cache]
- Run: same seed+choices → same board; employers local to the current world or a neighbour; travel only on a lane; standing in −100..100; debrief names the hired power; wipe clears `ironfall-run` and leaves campaign [run.test.js]
- Ship: new campaign/run start a fitted skiff; jump wears hull and one module; dead hull never jumps; stock drive jump fee 150; yard repair spends credits; buying a hull returns non-stock modules [ship.test.js, content.test.js]
- 12 Houses, 18 connected worlds, kit types exist [world.test.js, content.test.js]; generated missions match MISSIONS shape; same-template contracts vary drop, roads and cache tile [contracts.test.js]
- effects and tuning never draw `random()` [fx.test.js]; bad saved tuning is ignored [tuning.test.js]; lines never reveal an unseen unit; an inbound enemy missile draws a threat line [telegraph.test.js]; a `cm` cell shows remaining charges, an inbound missile warns its mark without ESM, a throw is named over the mech [missiles.test.js, hud.test.js, MISSILE_PIXELS]
- every tunable has a debug control; a group reset touches only its group [debug.test.js, debug-pixels.js]
- post overshoots at edges, each mission grades grey differently, adds < 6 ms on a GPU [post-pixels.js]
- fire dies, smoke climbs, attack dashes run toward the target, barrage stays under the particle cap [fx-motion-pixels.js]
- ground tiles wrap without a seam, overlay coverage partial, no `random()` [ground.test.js]; detail, no tile grid or self-repeat, road/scrub/water read apart [ground-pixels.js]
- massif rim = `ROCK_HEIGHT`, never drawn outside rock tiles, peaks never hide more behind them than a 26 block; plants dull, rooted, only and always on scrub; massif tops textured [scenery.test.js, scenery-pixels.js]
- water paint stays on water tiles, shore uneven and lighter, only water moves [water.test.js, water-pixels.js]

## Balance (targets `playtest/targets.js`; last full run 2026-12-24, 5 seeds)
- bots: tactician fires through heat while fighting, back to hold on any hot pip, scouts silent, re-issues an open reach until a mech is within 1.5 tiles; rusher leaves override on, seeks a crate when gunless; refitter buys/fits random legal modules, then fights as tactician.
- Win rate tactician: easy 100% · normal 73% (target 60–95) · hard 47% (target 30–85). Rusher: easy 100% · normal 20% (target 10–70) · hard 7%.
- Campaign chain (tactician, damage+salvage carried): easy 2/2 · normal 2/2 · hard 1/2. Dry Crossing tactician 4/5 normal, 1/5 hard; Iron Gate 2/5, 2/5. campaign-refitter-hard-s2 times out.
- damage share: mortar 34% · lancer 26% · bulwark 26% · hare 14% (band 8–50%). Friendly fire 1%.
- enemy seekers hit 29% without an answer (band 15–80%), 6% with one (≤ 10%).
- side objectives: fuel depots done in 0% (Landfall) / 0% (Iron Gate) of wins (target ≥ 20%). Out of band. Run jobs: tactician normal 2/2 tours 8/8; bands unset.

## Gates
- `npm test` unit+smoke (~7 min); CI smoke per campaign mission. Run jobs fly the star-map tour (`play.js`). `playtest:quick` / `playtest` → `PLAYTEST_OK`. `mutants` → `MUTANTS_OK`. browser `*_PIXELS_OK`. `npm run check`. `npm run phone` (tools/serve.js): serves index.html, style.css, js/ only; code change reloads open pages via the `claude.hot` snapshot (main.js), battle kept; stoppable only from this computer [serve.test.js; browser/reload.js `RELOAD_OK`].

## Open
- Fuel depot side objectives rarely done: the tactician shoots primaries first and the bunker ends the battle in 1.2s, so depots only fall by accident. Bot priority or objective design? (design call)
- Enemies never use heat override; stranded recovery only via crate; wall-corner catch kept. Full-health crate consumed. Wheel heuristic. No iOS/Android pass. Run bands unset (2 tour seeds). Hulls differ by hp/price and silhouette, not jump or repair.
