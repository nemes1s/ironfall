# Changelog
<!-- Newest first. `YYYY-MM-DD Tag: symptom→mechanism. Rsn: why. Gate: check`. Rules: .cursor/rules/design-and-changelog.mdc -->

2026-12-25 Fix: every contract of a template dropped southwest on one road net→seed mirrors the generated layout on x and/or y. Rsn: user asked whether roguelike maps all look the same. Gate: test/contracts.test.js same-template contracts (red: starts 1, roads 1, caches 1, quadrants WS)

2026-12-25 Feat: contract cards named the job but not the drop→each `.contract` shows `mission.briefing`. Rsn: user asked to include mission summaries. Gate: test/run.test.js star map contract cards include each mission summary (red: summaries [])

2026-12-24 Fix: a finger drag moved the map about twice as far as the finger, and a swipe glided 4x its length→the glide ran during the drag too, and its speed came from the last two events; it now starts at lift-off, averaged over 100 ms, capped and shorter (`flingOf` input.js). Rsn: user said map move by finger is too quick. Gate: test/camera.test.js "stays under the finger" / "a glide is short" (red: 380px for a 200px drag, 486px glide)

2026-12-24 Feat: panels covered 56% of a portrait phone→one top strip, small map, short cells, one row of 6 orders (beside the cells on short windows); pinch and the cells replace zoom and centre buttons. Rsn: user said the phone UI is too cluttered. Gate: STYLE_PIXELS "panels leave" at --size 390x664 (red: 44%)

2026-12-24 Feat: name callouts and four range rings overlapped on a phone, mechs drawn at 0.7x→numbers only, ring only for a single picked mech, start zoom 0.85 (`compactView`, `startZoom`). Rsn: user said things are hard to see. Gate: test/hud.test.js "on a phone the field is less busy" (red first); zoom: none, a look choice

2026-12-24 Fix: a wrapped employer name shoved that contract card's title, pay and button down→`.board` cards share subgrid rows; kicker gap 10px. Rsn: user said the contract row had ugly alignment. Gate: STYLE_PIXELS contract titles aligned (red: 15.9px)

2026-12-24 Fix: a shot-out fitted module returned to stores at 0 when swapped→lost on the win, stock restored on that mount. Rsn: campaign-refitter-easy-s1 salvage oracle. Gate: test/loadout.test.js shot-out fitted (red: lightLaser stored at 0)

2026-12-24 Fix: Contract Run tactician stood off an open cache after a barrel click→re-issue the reach move until a mech is within 1.5 tiles. Rsn: run-tactician-normal-s1 hop-4 timeout. Gate: test/run-play.test.js worn tour lance cache (red: cache open at 84px)

2026-12-24 Fix: generated relays left the supply cache on rock with no road→same cache clearing and cross-road as Dry Crossing. Rsn: hop-2 Ashfall relays cache unreachable. Gate: test/contracts.test.js hop-2 cache (red: slack 71.6 > 51.2)

2026-12-24 Test: Contract Run playtest stopped after one battle→run jobs start on the star map and play until 8 wins or wipe. Rsn: user asked whether the roguelike was playtested. Gate: test/run-play.test.js, PLAYTEST_OK 113, run-tactician-normal-s1/s2 won 8/8

2026-12-24 Fix: leaving lab/yard/refit/star map meant scrolling past the content→sticky `.screen-nav` under the title keeps Briefing / Lab / Yard / Deploy on screen. Rsn: user said scrolling down for navigation feels wasteful. Gate: smoke:ship yard (red: yard leave-screen nav sits below the hulls), STYLE_PIXELS leaveNavInView (red: no `.screen-nav`)

2026-12-24 Feat: hull diagrams were a few boxes and hexes→each `SHIPS.silhouette` is a side-view ship with canopy, bay, panels and engines. Rsn: user asked for less visually primitive hulls. Gate: test/ship.test.js drawn ship (red: skiff has 3 parts), content silhouette too primitive, STYLE_PIXELS hull ink ≥ 28

2026-12-24 Feat: every dropship used one hex diagram→`SHIPS.silhouette` draws skiff, cutter, hauler and lance apart on the strip, yard doll and hull cards. Rsn: user said hulls should look different from each other. Gate: test/ship.test.js hull silhouettes (red: no data-hull), STYLE_PIXELS hull ink

2026-12-24 Feat: between-battle screens were text lists→ship strip, contract cards, standing meters, mode cards, briefing lance chips. Rsn: user asked for a more visual interface. Gate: test/ship.test.js yard and star map hull diagram, test/browser/style-pixels.js ship strip / yard (STYLE_PIXELS)

2026-12-24 Feat: the lance had no dropship→`SHIPS`/`SHIP_ITEMS` hulls, fittings, jump and battle wear, yard repair, buy a new hull; stock drive keeps jump fee 150. Rsn: user asked to fit, repair, and replace the ship. Gate: test/ship.test.js (red: SHIPS/campaign.ship missing), test/content.test.js SHIPS.skiff, smoke:ship yard

2026-12-24 Fix: Ashfall boards hired remote Houses, debrief named the next board’s employer, petitions hid local powers, star map omitted worlds, last mode unused→`localPowers` is holder/home/adjacent; debrief keeps the hired House; every local petition shown; SVG star map; mode select focuses the last command. Rsn: slice-1 run loop skipped plan locality and map. Gate: test/run.test.js local employers / debrief / petitions / last mode / star map (red: hale+quill on Ashfall; Standing with House Hale)

2026-12-24 Feat: only a 3-mission campaign→Contract Run: seeded star map, House/Empire/Covenant/minor contracts, standing, generated battles, permadeath; campaign kept. Rsn: user asked for a roguelike mercenary mode. Gate: test/world.test.js, test/contracts.test.js, test/run.test.js (red: FACTIONS/startRun missing)

2026-12-24 Tool: no hosting config→Cloudflare Worker serves the repo root as static assets, no build step (`wrangler.jsonc`); `.assetsignore` lets out only index.html, style.css and js/. Rsn: publish the game without tests and notes. Gate: none, `npx wrangler deploy --dry-run` lists what is ignored

2026-12-24 Feat: number keys selected a mech that could be off screen→the same number twice within 400 ms centres the view on it (`DOUBLE_PRESS_MS` input.js). Rsn: user request. Gate: test/camera.test.js double press (red first)

2026-12-24 Feat: the shader pass was half the render time, 5% of frames over 8 ms on a retina M2 Pro→Graphics option (`GRAPHICS` config.js): medium caps the canvas at 1.5x, low at 1x with the 2D grade and half the particles; `option{key,value}` event resizes at once. Rsn: user reported the new look runs slower. Gate: test/graphics.test.js (red first)

2026-12-24 Fix: first plant drawn mid-battle froze the picture ~50 ms→all plant pictures baked on `missionStart`. Rsn: visible hitch. Gate: test/graphics.test.js plants (red first)

2026-12-24 Bal: the Lancer sat outside turret fire→turret range 260→340 (`UNIT_TYPES` and `ITEMS.turretMg`); help no longer says it outranges them; two-finger scroll already panned. Rsn: merge of PR #6. Gate: test/content.test.js "turrets reach past the Lancer" (red: turret 260 vs lancer 330)

2026-12-24 Feat: countermeasures dumped with no count, no inbound warning off the Hare, and no name on the throw→cells show `FLR`/`CHF`/`SMK` charges; any mech a missile is after gets LOCK, doll frame, ring and a threat line; a throw is named over the mech for 1.2s. Rsn: user said countermeasures were poorly telegraphed. Gate: test/missiles.test.js charges / inbound / callout, test/telegraph.test.js inbound line, test/hud.test.js FLR 6 (all red first), MISSILE_PIXELS_OK 20, STYLE_PIXELS_OK 160

2026-12-24 Fix: UI blues read royal (mean S 0.67)→chrome tokens pulled toward slate, deep `#2c3f79`. Rsn: user said the average UI blue was too saturated. Gate: test/style.test.js "average UI blue is slate" (red: mean 0.669), STYLE_PIXELS_OK 160

2026-12-24 Feat: lance diagrams were one humanoid scaled per mech→each paperdoll is that mech's model boxes, rest pose, seen from behind (`dollShapes`). Rsn: user asked paperdolls to match actual mech shapes. Gate: test/doll.test.js rear-view IoU (red: hare 0.283), DOLL_PIXELS_OK 28

2026-12-24 Feat: Refit was two lists of named buttons→hangar with lance chips, a damage diagram, mount bays and module cards; select a mount, then tap a matching store card (`showRefit`). Rsn: user asked for a more visual refit, less of a text website. Gate: test/loadout.test.js hangar + selected-mount Fit (red first), test/icons.test.js mount roles, STYLE_PIXELS_OK

2026-12-24 Tool: stop hook called unit tests red while 279 passed→per-gate spawn timeout 240s killed the 288s suite and pasted the last ✔ lines; gate cap now 10 min, hook 30 min, a timeout says so. Rsn: suite grew past the original budget. Gate: `node --test test/*.test.js` 279 pass / 0 fail (288s); hook must outlast that run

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
