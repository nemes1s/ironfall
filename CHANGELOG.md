# Changelog
<!-- Newest first. `YYYY-MM-DD Tag: symptom→mechanism. Rsn: why. Gate: check`. Rules: .cursor/rules/design-and-changelog.mdc -->

2026-12-24 Feat: the shader pass was half the render time, 5% of frames over 8 ms on a retina M2 Pro→Graphics option (`GRAPHICS` config.js): medium caps the canvas at 1.5x, low at 1x with the 2D grade and half the particles; `option{key,value}` event resizes at once. Rsn: user reported the new look runs slower. Gate: test/graphics.test.js (red first)

2026-12-24 Fix: first plant drawn mid-battle froze the picture ~50 ms→all plant pictures baked on `missionStart`. Rsn: visible hitch. Gate: test/graphics.test.js plants (red first)

2026-12-23 Test: loadouts had no campaign chain or salvage oracle→refitter bot fits random legal modules; campaign jobs carry damage; oracles `illegal-fit` and `salvage` with mutants. Mission bands held; tactician campaign easy/normal 2/2. Rsn: carried damage needed its own run. Gate: test/loadout.test.js playtest flags (red first), mutants "hare deploys a medium cannon" / "shot-out modules still salvage", PLAYTEST_OK 111

2026-12-23 Feat: mechs walked through trees that never moved→any walker knocks down the plants it touches: trees tip away over 0.9s and stay down, brush is trampled flat (`knockTrees`, `updateTrees` scenery.js). Cosmetic only; scrub still slows. Rsn: user asked for mechs to knock down trees. Gate: test/scenery.test.js felling tests (3 red first), SCENERY_PIXELS_OK fall check (fails with knockTrees off)

2026-12-23 Feat: reactors, sensors, sinks and actuators were chassis constants→core items (`reactorHeavy`, `sensorSuite`, `sensorLight`, `sinkDeep`, `actuatorFast`); Dry Crossing brutes carry the salvage-only ones; hawk/nest wrecks yield strike/loiter bays. Rsn: cores must be swappable, and every catalog item must be obtainable. Gate: test/loadout.test.js heavy reactor / sensor suite / actuators / catalog (red first)

2026-12-23 Feat: fitted guns were invisible→arms draw the fitted kind (`drawFittedGuns`); DATA tab and fire sounds use the item. Rsn: mixed loadouts must read at a glance. Gate: test/loadout.test.js HUD names + mixed gun kinds (red first)

2026-12-23 Feat: no way to swap a module between missions→lab Refit per mech (mounts, stores, shop, repairs, power) and a debrief salvage list. Rsn: loadout is the between-mission loop. Gate: test/loadout.test.js refit + debrief (red first), STYLE_PIXELS_OK 111

2026-12-23 Feat: enemy wrecks paid only credits→on a win, modules with hp left go to `campaign.stores`; shop sells basics; surplus sells at half; old saves load as stock (`SAVE_VERSION` 11); kill credits renamed `bounty`. Rsn: salvage is the main source of modules. Gate: test/loadout.test.js salvage/shop/fit/migration (red first)

2026-12-23 Fix: review of the new presentation code: saved tuning like `1` stopped the game loading; enemy routes (opt-in) ran into the fog; barrages evicted wreck fires first; `mediump` shaders coarse on wide phones; lab icon sliders stole focus; grade sliders stayed on the last mission; line and counter-icon sizes not in the menu→all fixed. Rsn: independent diff review. Gate: 8 tests in tuning/debug/telegraph/icons/fx/grade (red first)

2026-12-23 Feat: battle wear vanished between missions→part/armor damage snapshots on a win, free field repair to 50%, credits buy the rest; stock modules never carry damage. Rsn: loadout needs persistent condition. Gate: test/loadout.test.js wear/repair (red first)

2026-12-23 Feat: mixed guns shared one chassis cooldown and range→identical items fire as a group with their own reload and reach; the mech closes to the highest-DPS group. Rsn: each mount is independent. Gate: test/loadout.test.js mixed range/reload/close (red first)

2026-12-23 Ref: mech modules were chassis tables→`ITEMS` + `BODIES.mounts`; live defs on `u.body.defs` via `moduleOf`. Stock fits keep every playtest hash. Rsn: loadout needs swappable modules without moving seeded battles. Gate: test/loadout.test.js, playtest hashes vs `/tmp/ironfall-loadout/hashes-before.json` (105/105 identical)

2026-12-23 Feat: no way to tune looks in play→debug menu (backquote, `?debug`, Options) built from the tuning registry plus this mission's grade; group and full reset, JSON copy, frame meter. Rsn: user asked for every new parameter exposed. Gate: test/debug.test.js 7 (red first), DEBUG_PIXELS_OK 12 at 1280 and 390 wide (fails on a widened row)

2026-12-23 Feat: effects were flat circles→layered flashes, fire, shaded smoke that drifts with the mission wind, shock rings, scorch, craters, footprints; mortar/fuel/wreck/air blasts differ; MG bursts, rocket lanes, chaff foil, flares; no more draws from the battle's `random()`, so seeded battles play out differently. Rsn: user asked for realism, judged by independent agents (two fresh judges passed all 9 effects ≥ 7/10 from frame strips). Gate: test/fx.test.js 17, FX_MOTION_PIXELS_OK 9 (fails with particles frozen)

2026-12-23 Feat: every mission looked alike→conditions per mission (hour, air) set the colour grade, haze, wind and dust, shown on the briefing. Rsn: user asked. Gate: test/grade.test.js, POST_PIXELS_OK "each mission tints the same grey its own way"

2026-12-23 Feat: flat picture→WebGL 1 post pass: large-radius unsharp for lit rims, small-radius for detail, then the grade; 2D blend fallback. Rsn: user asked for a dual unsharp mask. Gate: test/browser/post-pixels.js POST_PIXELS_OK 12

2026-12-23 Feat: orders and enemy aim were invisible→flowing lines to the target (yours and theirs) and route lines with a destination diamond, only from what your side sees. Rsn: user asked to telegraph targeting and movement. Gate: test/telegraph.test.js, FX_MOTION_PIXELS_OK "dashes run toward the target"

2026-12-23 Feat: key colour teal→yellow over deep blue (UI, range rings, livery, beams); caution moved to orange, danger to red, one `PALETTE`. Rsn: user asked; yellow needed caution to move away from amber. Gate: test/style.test.js "no teal is left" (red first), STYLE_PIXELS_OK 91

2026-12-23 Feat: upgrades and stats were text only→stat icons beside their names in the mech lab, stat grid and counters. Rsn: user asked. Gate: test/icons.test.js (red first)

2026-12-23 Tool: browser gates needed a hand-driven tab→`node test/browser/run.js` runs them in headless Chrome; a tuning registry (`tuning.js`) holds every presentation number. Rsn: gates must run unattended; the debug menu needs one source. Gate: test/tuning.test.js, all `*_PIXELS_OK` through the runner

2026-12-23 Feat: PR #4 (touch, phone HUD, CI) duplicated the local touch controls and targeted the old HUD→kept the local controls and HUD; took its foldable objectives on small screens, 12px tap wobble for fingers, `100dvh`, separate touch/mouse help and the smoke CI workflow. Dropped its card-bar All button and ❚❚ button (the command panel has both). Rsn: merge without losing either side's intent. Gate: test/camera.test.js "wobbly touch tap", test/hud.test.js "unfolds the list" + "not rewritten" (wobble and rewrite red first), smoke:touch

2026-12-23 Fix: the Mortar walked in place for good beside a crowded spot→"stop beside the last" reaches 2 × its size, not 1. Rsn: two neighbours held it 15px off a 14px reach; found by the playtest once the new battles ran differently. Gate: test/regressions.test.js "crowded spot" (red first), playtest:stuck

2026-12-23 Fix: the DATA tab's table ran past its window once mechs carried kit ("Pd" too)→the mech name heads the table; `PD`. Rsn: seen by the pixel gate, not by eye. Gate: STYLE_PIXELS_OK 91 (red first: data table fits the window), now checks every mech

2026-12-23 Bal: missile hits were unmeasured→the playtest reports enemy seeker hit rate per type, with and without an answer; bands `ir/radar countered ≤ 10%`, `bare 15–80%`. Rsn: countermeasures must clearly matter. Gate: playtest:missile-hit, mutant "flares never decoy"

2026-12-23 Feat: no enemy used seekers, jamming or drones→heat and radar missile launchers, a jammer truck (EMP rockets, so EM reaches your mechs) and a drone nest, placed across all three missions; Lancer beam pen 45 → 70 (through tanks' fronts and raiders). Rsn: something for locks, countermeasures and point defense to do. Gate: test/enemies.test.js (4 red first), test/armor.test.js "lancer's beam", ENEMY_PIXELS_OK 14

2026-12-23 Test: body tests rolled limb severing from whatever stream the mission's spawns left→seeded in setup. Rsn: adding units turned them red. Gate: none (test isolation; asserts unchanged)
2026-12-23 Feat: nothing flew but missiles and nothing shot them down→drone bays (recon sees over rock, loiter hunts a blip, piloted strike falls to a jammer's link cut), jammer and point-defense modules (bulwark/brute carry PD); `perception` and `damage-conservation` now fail the run (they were only warnings). Rsn: scouting, standoff strike and counters to them. Gate: test/drones.test.js (6 red before; map-edge red with clamp reverted), mutants "point defense ignores range", "ground reading passed off as aerial", drone checks in test/browser/missile-pixels.js
2026-12-23 Fix: the mech lab threw on opening, and SIL/LOCK/RKT flags ran over a cell's core figure, and "Zoom out" wrapped beside the ninth button→the lab draws each mech with stats, team and an id no lock can match; flags wrap, phone cells are taller, landscape buttons wider, the briefing column narrows on small windows. Rsn: the lock warning reads a battle unit, and the new flags arrived after the cells were sized. Gate: test/hud.test.js "lab draws a diagram", STYLE_PIXELS_OK (both red first)

2026-12-23 Feat: every missile only needed line or designation→IR, radar, anti-radiation and dual seekers that decoys can draw off, and flare/chaff/smoke dispensers that fire on their own (`C` holds; hare, bulwark/brute, lancer). Smoke blocks light: sight, designators, wires, lasers. Rsn: something to do about a lock; EM and seekers reach the field with the missile tank. Gate: test/missiles.test.js (8 red before), playtest:missile, MISSILE_PIXELS_OK 14

2026-12-23 Feat: rockets only flew straight where aimed→laser-guided (mortar, needs the Hare's designator) and wire-guided missiles need a lock held before launch, steer only on live contact and fall when it is lost; lock ring on enemies, red doll frame + "LOCK" on a mech whose passive receiver hears it. Rsn: spotter play and something to counter. Gate: test/missiles.test.js (6 red before), playtest:missile + mutant "missile homes without track", MISSILE_PIXELS_OK 11

2026-12-23 Fix: "Mission complete" ran under Options, the landscape-phone briefing opened scrolled past its title, empty upgrade pips looked like missing glyphs→headings start below the button, a new screen opens at its top, pips are bars. Rsn: seen in captures; the pixel gate had passed all three. Gate: test/browser/style-pixels.js STYLE_PIXELS_OK (red first on all three)

2026-12-23 Feat: HUD was a top bar, corner minimap and stat cards→MechCommander layout in a flat FUI style: map/DATA panel and command buttons top left, lance cells with wireframe damage diagrams bottom left (js/hud.js), callouts, brackets and target mark over muted terrain (js/marks.js; water repainted in full colour), same style on briefing, lab, pause and debrief; the lance sits beside the briefing column. Rsn: user wanted a military HUD near MechCommander; approved the mockup. Gate: test/hud.test.js, test/style.test.js, test/doll.test.js, STYLE_PIXELS_OK, DOLL_PIXELS_OK (old look: STYLE_PIXELS_FAIL no #cmds, #tasks)

2026-12-23 Feat: every weapon was a gun→launcher modules fire ammo-limited rocket salvoes (`js/missiles.js`, `MUNITIONS`: HE, shaped charge, EMP) that fly a lofted path, miss by geometry, burn fuel and go through the armor path; the mortar carries 12 HE rockets; a loaded pod cooks off and counts against "no guns left"; cell shows `RKT n`; snapshot keeps rockets (`SAVE_VERSION` 7). Rsn: base for locks, seekers and countermeasures; EM gets a source. Gate: test/missiles.test.js (8 red before), content reach check, playtest:missile + mutant "missile fuel never burns", MISSILE_PIXELS_OK 6

2026-12-23 Tool: armor and fired-module findings reported an oracle name in place of the reason→detail string restored in invariants.js. Rsn: a bad search-and-replace of mine; mutant "jammed module fires" could not match. Gate: npm run mutants -- --only jammed (MISSED before)

2026-12-23 Feat: water was flat blue tiles with square edges and no movement→code-painted ragged shore with grey wet bank (matches muted ground), scum line and depth shading, plus drifting glints (js/water.js; replaces the `water`/`ripples` ground layers). Rsn: user wanted water to match the ground, with no texture files. Gate: test/water.test.js, test/browser/water-pixels.js (red: border 100%, shore lum 77 vs open 78, moves 0%)

2026-12-23 Fix: the rusher bot ordered a gunless mortar to attack the bunker for 800s→with no gun left it ignores targets and walks to a crate it sees, else explores. Rsn: balance run timed out on rusher normal M3. Gate: regressions "rusher stops attacking" (mission-rusher-normal-m3-s2)

2026-12-23 Feat: enemies spotted anything inside `aggro`, through rock, and chased the true position→they act only on their side's tracks, shared over a datalink (`ALERT_RADIUS`, everywhere while a relay stands), chase the last known spot; being shot reveals the shooter; `E` runs selected mechs silent (radar off, speed ×.7, visual ×.7, doll "SIL"); the tactician scouts silently. Rsn: detection must cut both ways, and gives relays a job. Gate: test/sense.test.js (5 red before), test/doll.test.js, regressions "scouts silently", DOLL_PIXELS_OK 35

2026-12-23 Feat: rock was flat one-height blocks and scrub identical green lollipops→code-generated massif (half-tile height mesh, ridges, strata, rubble; rim still 26, peaks hide no more than a block) and 12 wasteland plant sprites in clumps (js/scenery.js). Rsn: user wanted mountains and trees to match the ground, with no texture files. Gate: test/scenery.test.js, test/browser/scenery-pixels.js (red: rockDetail 2.7, green 73%)

2026-12-23 Feat: anything within sight radius was seen, through rock and however quiet→sensors (optics, IR, radar, passive ESM) read signatures over line of sight into per-team tracks (contact, identified, tracked) that build and decay; only fresh identified tracks draw, the rest are blips; fog is lit by optics with line of sight; firing and heat give units away. js/sense.js. Rsn: detection is a game to play (scout, hide, listen). Balance now easy (rusher hard 67%), retune with content. Gate: test/sense.test.js (6 red before), playtest:perception + mutant "fog ignores line of sight", SENSE_PIXELS_OK 4

2026-12-23 Ref: detection was two ad-hoc checks (player fog test, enemy aggro radius)→one seam `canSee(team, u, from)` js/sense.js. Rsn: sensor tracks replace it next. Gate: none (no behaviour change: same replay hashes before and after, npm test green)
