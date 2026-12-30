# Changelog
<!-- Newest first. `YYYY-MM-DD Tag: symptom→mechanism. Rsn: why. Gate: check`. Rules: .cursor/rules/design-and-changelog.mdc -->

2026-12-29 Feat: that fix left Silent and radar with little to do in a duel→`duelSweep`: radar, or hearing one, tells a side which square of the map's 8×6 grid holds something, held 3 s; not where, what or how many. Rsn: user liked radar as a hint. Gate: test/duel.test.js radar ×2, warned before they meet (red: hint 0.3 s before contact on a fixed 3 s clock), 4 planted leaks

2026-12-29 Fix: a duel showed red markers, at times whole mechs, in the fog→solo's radar and muzzle flashes read past sight and a hit marked its shooter; in a duel `updateSenses` reads only units on visible ground, `reveal` on a hit is solo's again. Rsn: user saw markers while closing in; enemies are to be seen only outside the fog. Gate: test/duel.test.js no sensor tells (red: told of an enemy 900 px off, told who hit it)

2026-12-29 Feat: no player against player→**Duel** over a link: two stock lances from opposite corners of a mirrored map, barrels, no NPCs; the battle runs only in a Node referee beside the Go server (`js/duel.js`, `server/referee.js`, `server/duel.go`), each page gets just what its side sees and draws it (`js/duel-client.js`); container `lite`→1 CPU, 512 MB. Rsn: user asked for PvP immune to fog cheats, which lockstep cannot give. Gate: test/duel.test.js (10 planted leaks each noticed; red first: Overcharge beam told to nobody), coop.test.js duels, server/duel_test.go, DUEL_OK

2026-12-29 Feat: star map menu wrapped to 346px and stayed pinned over a phone→five grouped tabs fixed along the bottom (`RUN_TABS`), sub-tabs for lab, heraldry and crew, map moved under Jump, shield opens Logo, seed and Modes in Options. Rsn: user chose the tab bar; bots now walk through the tabs, and the world-names test reads the Jump screen. Gate: test/tabs.test.js, test/browser/tabs.js TABS_OK (red: nav 402px tall at 320px)

2026-12-29 Feat: a new player met every rule at once on Landfall→optional Training tour (`TOUR` missions.js, `LESSONS` tour.js): 11 lessons as `lesson` objectives, each target spawns when asked for; first visit leads with it, later a button on the title; stock lance, no save touched. Rsn: user asked for an intro that explains movement, targeting, powers, line of sight, range, heat and damage. Gate: test/tour.test.js (red first; also red: barrage out of reach shelled the Hare, Raiders killed it alone)

2026-12-29 Feat: boards repeated jobs at one difficulty→three distinct jobs at low/mid/high risk, follow-up contracts, 8 priced `CONTRACT_MODS`, threat-budgeted forces with doctrines and faction kit rosters, 6 biomes and 8 carved layouts, intel cards. Rsn: user asked for a deeper generator; pinned tests moved with it (kade roster allowed, hop-2 repro rebuilt as relays, prose golden refreshed, bot shopping test funded, worn-tour regression now ends in a forced cache). Routine pay stays at the old base so one win still buys crew. Gate: test/director.test.js board/modifiers/forces/ground (red: boards repeat a job, biomes: 1)

2026-12-29 Feat: every contract was one destroy or reach→staged, either/or and deadline objectives, secure/survey/cull kinds, `director.js` waves, patrols and elites, five new jobs and a two-stage extract. Rsn: jobs differed in name more than in play. Gate: test/director.test.js, CONTRACT_PIXELS_OK (red: second stage finished before the first; only 7 jobs)

2026-12-29 Feat: contract jobs were four mirrored campaign clones→`CONTRACT_JOBS` adds raid/hunt/extract, employer `HIRE_JOBS`, layout families, rolled sides, and a depth-6 sensor fit. Rsn: user asked to dramatically improve mission generator depth and variety. Gate: test/contracts.test.js board jobs / layouts / sides / raid hunt extract / late fit (red: four templates, assault roads 4, relays sides 1, raid fell back to bunker)

2026-12-28 Fix: `/status` opened with the creator password, which friends get→its own `STATUS_PASSWORD`, own guess limit; a deploy without both passwords stops before it changes anything. Rsn: user shares the creator password. Gate: test/gate.test.js status page (red first)

2026-12-28 Feat: no way to see whether a deploy would end a battle→`/status`: players, battles, names, behind HTTP sign-in with the creator password; no links shown, never wakes the server. Rsn: user asked for a console. Gate: test/gate.test.js status page, server/room_test.go TestStatus (red first)

2026-12-28 Fix: a co-op link opened in Telegram's own browser took a place, and each reopening another→opening shows a name screen, only Join connects; one browser keeps one seat; lobby places of closed pages are freed after 30 s; names shown everywhere, cleaned on both sides. Rsn: user saw 4 players with 2 there, asked for names. Gate: test/coop.test.js "takes no place until Join" / "called by their names", server/room_test.go (red first), browser/coop.js COOP_OK

2026-12-28 Feat: the live game was a hand-made upload without co-op→one Worker on its address: static page exported by the Go server (`-export`), co-op container behind `gate.mjs`; `deploy` job on a tested `main`; keep-awake call is `/awake`, as files no longer reach the container. Rsn: user asked for CI/CD and a server nobody can abuse. Gate: test/gate.test.js (red first), `wrangler deploy --dry-run` in CI, live check after each deploy

2026-12-27 Fix: origin co-op/phone and local Contract Run landed on the same files→kept both: jump goes through `applyOrder`, Power help, overwatch plus spotter lasers, co-op card on the title; phone server also serves talk `assets/`. Rsn: merge without losing either side's intent. Gate: npm test, test/orders.test.js, test/coop.test.js, test/talk.test.js cache-bust, test/serve.test.js portraits (red: 404)

2026-12-27 Fix: later co-op tests timed out reconnecting or saw Catching up instead of a leave notice→close each test's pages before the next; `coopNote` shows a live notice before "Catching up…". Rsn: leftover headless tabs kept stepping; merge kept local draw/sim so catch-up hid the handover (red: timed out: back in; leave input Catching up…). Gate: test/coop.test.js

2026-12-27 Tool: `npm test` ran co-op beside the rest of the suite→`tools/unit.js` runs other unit files first, then `test/coop.test.js`. Rsn: co-op uses the real clock; parallel load timed out on orders/room (red: npm test, four players / pause). Gate: npm test

2026-12-27 Bal: starting Hare+Bulwark died on the assault turret or a 1000 hp bunker→two-mech jobs skip turrets; bunker hull scales with lance/4 (500 at the open); index `?v=` bumped so a cached `game.js` cannot keep 1000. Rsn: user said the starting bunker was unkillable with the starting lance. Gate: test/run-play.test.js seed-6 assault (red: bunker 280, run over), test/run.test.js two-mech bunker 500 (red: 1000)

2026-12-27 Feat: star map dumped jump, petition, market and standing under the board→Jump and Diplomacy submenu screens; market stays on Hangar. Rsn: user asked to nest that kind of stuff under a submenu. Gate: test/run.test.js star map keeps the board (red: showJump is not defined)

2026-12-26 Feat: a server restart ended every co-op battle→signed seat keys, `recover`/`restore`: the furthest browser copy goes to all; key kept in `server/.coop-key` or the Durable Object. Rsn: user asked. Gate: server/room_test.go, test/coop.test.js "outlives a crash" (red first), browser/coop.js COOP_OK

2026-12-26 Fix: co-op froze silently when a line died, retried with no screen, leaving looked like a drop and could leave others paused→silence watchdog + server `beat`, backoff, lost screen, `leave` message, asked first, missing players named on the strip, seat kept for a closed tab; 1.25× catch-up drops leftover delay. Rsn: user asked. Gate: test/coop.test.js, server/room_test.go (red first), browser/coop.js COOP_OK

2026-12-26 Fix: no range rings on phones in co-op→they were hidden with more than one mech picked, and two are a player's own; now up to two. Rsn: user missed them. Gate: test/hud.test.js (red first)

2026-12-26 Fix: Take contract did nothing→index scripts share `?v=` so a cached `util.js` cannot load without `hashSeed` beside new `prose.js`. Rsn: click threw `hashSeed is not defined` and left the star map. Gate: test/talk.test.js index scripts share a cache-bust query (red: unbusted local asset: style.css, js/util.js, js/prose.js)

2026-12-26 Feat: take-talk and contract copy were one name slot-fill→`prose.js` seeds voice × job × place × weather × standing × depth into names, card summaries, briefings, petition/broker/crew lines. Rsn: user asked to expand writing into combinatorial meaningful variation. Gate: test/prose.test.js same parties still yield many briefings / take talk is spoken (red: 48 seeds, 1 briefing; "Redwake Syndicates wants Ashfall cache done against House Nacre.")

2026-12-26 Fix: a retina fight painted 4× pixels and clipped overlay grain on every face→High caps at 1.5×, Medium at 1.25×, grain is source-over and skips faces under 10 px, `drawBoxes` fills without a seam stroke, scenery blits with smoothing off, uniform 2×2 rock tiles share one blit, smoke/fire/sparks stamp on a CSS-size layer. Rsn: user reported extremely slow performance. Gate: PERF_PIXELS 1280 and 1920 (red: 32.3 ms / 44.3 ms; later 1080p 33.5), FX_MOTION barrage (red: 17.4 ms), test/graphics.test.js (red: high 2)

2026-12-26 Bal: an endless run kept opening-strength jobs→`generateMission` adds `min(4, floor(contractsWon/2))` escorts. Rsn: infinite Contract Run would snowball with no heat. Gate: test/contracts.test.js later contracts field more enemies (red: depth 8 spawned 12, same as depth 0)

2026-12-26 Feat: Contract Run ended at eight wins→no win cap; board and save stay after every win, wipe is the only end. Rsn: user asked for an infinite rogue-like. Gate: test/run.test.js a Contract Run keeps going after eight wins (red: run save cleared after wins)

2026-12-26 Feat: title mixed Play facts with Campaign cosmetics→`showModeSelect` splits Play/Company, names Start/Continue from saves, confirms New run and Restart campaign. Rsn: user asked to implement the clearer title flow. Gate: test/run.test.js mode select splits Play from Company / names start or continue / new run and restart ask (red: Choose a command; Start campaign false; new run wiped seed 9)

2026-12-26 Feat: three drones and Scout-only bays→orbiters picket/spotter/relay/decoy plus `kitBayKinds` and named bays (Hare/Lancer/Mortar/Raider); strike stays Mortar salvage. Rsn: user asked to execute the nuanced drone map. Gate: test/kits.test.js kit drone bays follow role morph and look (red: picketBay missing), test/drones.test.js spotter/decoy/relay/picket (red: DRONES.picket undefined)

2026-12-26 Bal: every kit could fit a drone bay→only Scout kits (`role` Scout) get empty torso `bay`; Assault/Sniper/Artillery stay gun-only. Rsn: user said not every kit, they need balancing. Gate: test/kits.test.js only Scout kit mechs have an empty torso drone bay (red: kit001–kit127 non-scouts still had bay)

2026-12-26 Feat: kit mechs had no drone bay→empty torso `bay` on every `kit*` (`kits.js`); stock stays empty so enemy kits do not all launch recon. Rsn: only Hare could fit a bay, which blocked the 128-kit hangar. Gate: test/kits.test.js every kit mech has an empty torso drone bay a bay module can fit (red: missing kit000–kit127)

2026-12-26 Tool: stop hook called unit tests red after 600s→per-gate cap 20 min, hook 45 min; loaded runs took 655–761s, check run 389 pass in 534s. Rsn: kit/run/talk tests grew past the 10 min budget. Gate: `npm run check` 389 pass / 0 fail, PLAYTEST_OK, MUTANTS_OK 36/36

2026-12-26 Fix: Cinder talk still showed the old 280×380 primitive face→talk portrait/scene `<img>` src appends `?v=` `TALK_ART` so the browser cannot keep the pre-paint PNG. Rsn: disk files were painted 768×1024; the live plate reused the cached URL. Gate: test/talk.test.js petition/take/crew talk src includes `?v=` (red: `assets/portraits/unsworn.png` with no query)

2026-12-26 Feat: kit chicken and humanoid bipeds were one hull each→`kitLook` families (dart/hopper/strider/gunbird, trooper/bruiser/marksman/gunner) with matching `KIT_STANCE`. Rsn: user asked for more variety after the biped mix. Gate: test/kits.test.js kit bipeds are not one chicken hull and one humanoid hull (red: chicken hulls 1 of 44)

2026-12-26 Feat: talk portraits and faction scenes were primitive fills→Photoshop Firefly concept paintings; talk plate shows `assets/scenes/<id>.png` and painted crew busts `crew-N.png`. Rsn: user asked for actually painted concept art, not generated primitives. Gate: test/talk.test.js painted portraits/scenes (red: unique ~280–440), STYLE_PIXELS talk portrait/scene painted

2026-12-26 Bal: kit catalog was 48 biped / 40 quad / 40 hex, all kit bipeds chicken-kneed→96 bipeds split chicken and humanoid, 20 quads, 12 hexes (`kits.js`). Rsn: user said mechs should be mostly bipeds of chicken and humanoid configs. Gate: test/kits.test.js kit mechs are mostly bipeds, split chicken and humanoid (red: kit bipeds 48)

2026-12-26 Feat: Heraldry store was name-and-price cards→`liverySvg` plates on store, wear picks and worn mech; holos draw chevron/halo/bar marks. Rsn: user said a visual cosmetic store cannot be text-only. Gate: test/heraldry.test.js store and wear cards show each livery (red: 0 livery plates), HERALDRY_PIXELS_OK 28

2026-12-26 Feat: unit hulls were flat lit fills→shared 64² grain on box faces plus cosmetic soot, dirt, heat wash and hit stamps (`skins.js`). Rsn: user asked for efficient dynamic unit textures (charred, dirty). Gate: test/skins.test.js (red: skinTile is not defined), SKINS_PIXELS_OK 3

2026-12-26 Fix: run Refit left the big diagram blank→bay canvas names the chassis and the hangar id (`data-type`/`data-mech`), same as the lance chips. Rsn: Contract Run keys are `m1`…, so `previewMech` looked up `BODIES.m3`. Gate: test/doll.test.js run refit diagram uses the hangar chassis (red: data-type="m1")

2026-12-26 Fix: quad and hex paperdolls were a slanted row of diamonds→top-down rest-pose boxes, front at the top, each leg its own pad. Rsn: lab capture of Harrier 2 and Mule 3 did not read as walkers. Gate: test/doll.test.js quad and hex diagrams read as top-down walkers (red: quad legs sit in one row), quad-doll-pixels.js

2026-12-26 Fix: kit quads and hexes read as bipeds→idle feet plant farther apart and the damage diagram uses a rear-three-quarter so front and back legs stay separate. Rsn: uncached battle capture showed Harrier 2 and Mule 3 as two-legged. Gate: test/kits.test.js idle quads and hexes keep neighbouring feet apart on screen (red: quad min 3.53), test/doll.test.js quad and hex diagrams keep front and back legs apart (red: quadFL=quadBL)
