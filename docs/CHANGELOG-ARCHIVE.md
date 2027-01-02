# Changelog archive
<!-- Older entries moved from CHANGELOG.md, newest first. -->

2026-12-30 Feat: enemies only chased→`tactics.js` roles, squads, commander tasks, doctrine and faction temper, callouts, scaled by risk. Rsn: user found enemy behaviour naive; tactician stayed 9/9 and high-risk run wins went 29→26, so no compensation. Gate: test/tactics.test.js, TACTICS_PIXELS_OK (red: a sniper backs away)

2026-12-30 Feat: unsellable salvage piled up→junk becomes scrap that pays repairs and builds rare modules, limited salvage picks, condition-based resale, one actuator per set, stacked stores. Rsn: user asked for a use for junk; kit bay expectations include `KIT_RARE_BAYS`, salvage oracle now checks picks and scrap. Gate: test/scrap.test.js, playtest:salvage, SCRAP_PIXELS_OK (red: addScrap is not defined)

2026-12-30 Fix: Shift with 1–4 never added a mech, as Shift turns the 2 key into '@'→the number is read from `e.code`; a held number no longer selects again, so letting go of Shift first keeps the others; Add card in the help. Rsn: user asked for 1, Shift+3, Shift+4. Gate: test/hud.test.js a number picks a mech (red first: only mech 1)

2026-12-30 Feat: the Silent button showed a muted speaker, which reads as sound off→a crossed radar dish (`#cmds` index.html). Rsn: user asked. Gate: none, a drawing: checked by eye at button size, STYLE_PIXELS_OK at 1280 and 390

2026-12-30 Feat: controls help was one flat run of 23 cards→"Controls and info": `HELP` groups them under Selection, Orders, Systems, Screen, Mechs, Field, side by side where there is room; Torso card dropped. Rsn: user asked for categories, that name, and no torso. Gate: test/style.test.js controls help per category (red first), STYLE_PIXELS_OK at 1280 and 390

2026-12-30 Feat: in full screen Esc leaves it instead of pausing→Space pauses and resumes, Esc still does in a window, Centre moved from Space to V; holding Space does not press the Resume it focused. Rsn: user asked for pause on Space. Gate: test/hud.test.js Space pauses (red first)

2026-12-30 Feat: the game always shared the screen with the browser's bars→Full screen button in Options (`js/options.js`), hidden where the browser has none (iPhone). Rsn: user asked. Gate: test/fullscreen.test.js (red first); real Chrome window by hand, headless refuses full screen

2026-12-30 Test: a duel server test failed on about 1 map in 400→its move order went to a fixed spot that can be walled in, so the order ended unseen; it now goes to the other corner, which every map joins. Rsn: CI failed on #18 by chance. Gate: server/duel_test.go TestADuelIsForTwo; 9,000 random maps: old spot walled in on 21, corner on 0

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

2026-12-26 Feat: every mech walked the same sine→`gaitOf` picks bound/plod/stalk/waddle/trot/tripod from the rig and overlays combat, silent, limp, scrub and jump. Rsn: player asked for more automatic contextual gait variety. Gate: test/gait.test.js (red: gaitOf is not defined)

2026-12-26 Fix: two-mech cache wiped on kit hexes→`contractLance` keeps kit mechs off the two-mech light pool so Brannoc still falls back to raiders. Rsn: seed-1 cache spawned kit088,kit088 after House kits gained hexes. Gate: test/run-play.test.js starting two-mech lance can win the seed-1 Ashfall cache (red: cache lost), test/kits.test.js two-mech contract keeps the old light kit (red: kit088,kit088)

2026-12-26 Fix: Refit Briefing with no contract opened a campaign-labelled drop→`showBriefing` returns to the star map until a contract is held. Rsn: lab refit offered Deploy and Restart campaign on an untaken job. Gate: test/run.test.js run briefing with no contract held (red: Mission 1 of 3)

2026-12-25 Feat: co-op had no internet host→Cloudflare container with no way out behind a Worker door (`server/cloudflare/`), creator password, CSP from the Go server. Rsn: user wants nothing in or out but the game. Gate: test/gate.test.js; container run locally with Podman: battle plays, nothing gets out

2026-12-25 Feat: no multiplayer→co-op for 2–4 over a link: lockstep in the browsers (`coop.js`), Go server orders turns and keeps a snapshot (`server/`), portable trig, mechs shared out, pause/rejoin/repair; a page that missed the leader's win is sent back to the lobby. Rsn: user asked for co-op. Gate: test/coop.test.js, server/room_test.go, browser/coop.js COOP_OK

2026-12-25 Feat: mechs had no strong move of their own→one ultimate each (`ULTIMATES`, powers.js), `F` / Power button, PWR on cells; bots use them; recharge 100s, as 75s won 87% on hard (band 30–85). Rsn: user asked to spice up controlling a mech. Gate: test/powers.test.js, playtest:power + mutant

2026-12-25 Ref: input changed units directly→`applyOrder` (orders.js), the one door for player actions; `fogTimer` reset per battle, or two players' last battles would split co-op. Rsn: co-op sends orders. Gate: test/orders.test.js (red first)

2026-12-25 Tool: every headless game took 1.8 s to start→`clamp` binds min/max once, same results, about 1 s. Rsn: user said commands are slow. Gate: none, speed only

2026-12-25 Doc: no plan for co-op or per-mech powers→`docs/MULTIPLAYER.md`: lockstep in the browsers, Go server for rooms and command order, one ultimate per mech. Rsn: user asked for a multiplayer design. Gate: none, nothing built yet

2026-12-25 Tool: no way to try the game on a phone while editing→`npm run phone` / `phone:down` (`tools/serve.js`): background server for Wi-Fi and Tailscale, only game files readable, open pages reload on a code change and keep the battle. Rsn: user request. Gate: test/serve.test.js (red first), test/browser/reload.js RELOAD_OK

2026-12-25 Fix: every contract of a template dropped southwest on one road net→seed mirrors the generated layout on x and/or y. Rsn: user asked whether roguelike maps all look the same. Gate: test/contracts.test.js same-template contracts (red: starts 1, roads 1, caches 1, quadrants WS)

2026-12-25 Feat: contract cards named the job but not the drop→each `.contract` shows `mission.briefing`. Rsn: user asked to include mission summaries. Gate: test/run.test.js star map contract cards include each mission summary (red: summaries [])

2026-12-25 Feat: mechs could only walk around rock→jump packs (`jetLight`/`jetMid`/`jetHeavy`/`jetDrop`) spend fuel by distance × weight / thrust; `J` then a walkable landing. Rsn: player asked for jet modules gated by kind, count and weight. Gate: test/jet.test.js (red: refillJets is not defined)

2026-12-25 Feat: a two-mech run could not grow a lance→win salvage recovers torso-left hulls; hangar cap by ship; world stock 0–2 local mechs. Rsn: lower start needs a way to obtain mechs. Gate: test/hangar.test.js recoverable wreck / market / cap (red: hangar stayed Hare+Bulwark)

2026-12-25 Feat: a run had no hired hands→procgen crew, berth cap, optional pilots, upkeep after a win. Rsn: user asked for hireable characters and Crew. Gate: test/crew.test.js pool / cap / upkeep / wounded pilot (red: makeCrew undefined)

2026-12-25 Feat: between-battle screens dumped help and briefings as paragraphs→small wrapping `.card-grid` cards (148px min, 72px help); pause Resume stays in sticky nav. Rsn: user asked for cards over walls of text, then small cards for mobile. Gate: test/style.test.js between-battle screens use small cards (red: no .card-grid), STYLE_PIXELS pause help cards share a row, smoke:cards

2026-12-25 Feat: petition and take spent or briefed with no face→authored faction portraits, crew part-sheet busts, cinematic talk; choices spend only after a pick; matching talker unlocks `petition-favor`. Rsn: user asked for immersive faction dialogues. Gate: test/talk.test.js portrait / petition talk / talker favour (red: openFactionTalk undefined), STYLE_PIXELS talk portrait

2026-12-25 Feat: cosmetics had no purse→persistent `ironfall-heraldry` marks, skins and holos; store on mode select and lab; draw reads `heraldryColors`, sim does not. Rsn: user asked for a heraldry store with its own currency. Gate: test/heraldry.test.js marks / wipe / campaign wear (red: heraldry undefined)

2026-12-25 Bal: two damaged starters faced four-lance contracts→`contractLance` scales generated kits and escorts to the deployed count. Rsn: seed-1 cache was unwinnable at 50% Hare+Bulwark. Gate: test/run-play.test.js starting two-mech lance can win the seed-1 Ashfall cache (red: cache lost)

2026-12-25 Fix: Heraldry from a live run contract returned to Modes→Back goes to briefing while a contract is held. Rsn: opening the store from the lab abandoned the drop. Gate: test/heraldry.test.js heraldry opened from a run briefing (red: back was modes)

2026-12-25 Tool: run bots skipped hangar and hire after the first map visit→tactician deploys, buys a hull, hires, seats a pilot, and buys a skin with marks; run bands replace implicit 8/8. Rsn: lower-start metagame needs the same UI actions as the player. Gate: test/run-play.test.js later-hop hire (red: crew stayed empty) and heraldry skin buy (red: skins stock), mutants hangar / upkeep / portrait / heraldry

2026-12-25 Bal: two-mech tours no longer treated as 8/8 clears→run bands tour win 20–100% and mean wins 1.5–8; full matrix flies seeds 1–5. Rsn: seeds 1–5 finished 1/5, mean 4.2 wins. Gate: playtest run-win / run-wins

2026-12-25 Fix: tactician ping-ponged a side depot and a turret for 1200s→while a primary is open, ignore non-primary side structures; run jobs keep going after a non-wipe loss. Rsn: run-tactician-normal-s5 timeout. Gate: test/run-play.test.js seed-5 tour does not timeout (red: timeout after 3 wins)

2026-12-25 Tool: talk portrait `getImageData` threw on the file:// pixel runner→Chrome `--allow-file-access-from-files`; a tainted canvas fails the empty-box check. Rsn: STYLE_PIXELS talk portrait. Gate: `node test/browser/run.js style` (red: SecurityError tainted canvas)

2026-12-25 Feat: run hangar only sold the original six bipeds→morphology kits add 128 mechs (biped/quad/hex) to market and salvage; campaign `ROSTER` stays four. Rsn: player asked for 128 more mechs including quadrupeds and hexapods. Gate: test/kits.test.js (red: extra 0 !== 128)

2026-12-25 Feat: progression had no persistent crest→Logo constructor (`logo.js`) beside Heraldry; parts unlock on wins and locked wear fails; sim ignores it. Rsn: player asked for a heraldic constructor at the centre of progression. Gate: test/logo.test.js (red: no data-action="logo")

2026-12-25 Feat: Contract Run opened with the campaign four at full kit→hangar instances start Hare+Bulwark at field floor, `RUN_START_CREDITS` 320; spawn/HUD/lab read deployed ids. Rsn: user asked to start rogue-like progression lower. Gate: test/run.test.js new run hangar Hare+Bulwark (red: hangar [])

2026-12-24 Tool: stop hook called unit tests red while 279 passed→per-gate spawn timeout 240s killed the 288s suite and pasted the last ✔ lines; gate cap now 10 min, hook 30 min, a timeout says so. Rsn: suite grew past the original budget. Gate: `node --test test/*.test.js` 279 pass / 0 fail (288s); hook must outlast that run

2026-12-24 Feat: Refit was two lists of named buttons→hangar with lance chips, a damage diagram, mount bays and module cards; select a mount, then tap a matching store card (`showRefit`). Rsn: user asked for a more visual refit, less of a text website. Gate: test/loadout.test.js hangar + selected-mount Fit (red first), test/icons.test.js mount roles, STYLE_PIXELS_OK

2026-12-24 Feat: lance diagrams were one humanoid scaled per mech→each paperdoll is that mech's model boxes, rest pose, seen from behind (`dollShapes`). Rsn: user asked paperdolls to match actual mech shapes. Gate: test/doll.test.js rear-view IoU (red: hare 0.283), DOLL_PIXELS_OK 28

2026-12-24 Fix: a wrapped employer name shoved that contract card's title, pay and button down→`.board` cards share subgrid rows; kicker gap 10px. Rsn: user said the contract row had ugly alignment. Gate: STYLE_PIXELS contract titles aligned (red: 15.9px)

2026-12-24 Fix: a shot-out fitted module returned to stores at 0 when swapped→lost on the win, stock restored on that mount. Rsn: campaign-refitter-easy-s1 salvage oracle. Gate: test/loadout.test.js shot-out fitted (red: lightLaser stored at 0)

2026-12-24 Fix: Contract Run tactician stood off an open cache after a barrel click→re-issue the reach move until a mech is within 1.5 tiles. Rsn: run-tactician-normal-s1 hop-4 timeout. Gate: test/run-play.test.js worn tour lance cache (red: cache open at 84px)

2026-12-24 Fix: leaving lab/yard/refit/star map meant scrolling past the content→sticky `.screen-nav` under the title keeps Briefing / Lab / Yard / Deploy on screen. Rsn: user said scrolling down for navigation feels wasteful. Gate: smoke:ship yard (red: yard leave-screen nav sits below the hulls), STYLE_PIXELS leaveNavInView (red: no `.screen-nav`)

2026-12-24 Test: Contract Run playtest stopped after one battle→run jobs start on the star map and play until 8 wins or wipe. Rsn: user asked whether the roguelike was playtested. Gate: test/run-play.test.js, PLAYTEST_OK 113, run-tactician-normal-s1/s2 won 8/8

2026-12-24 Fix: generated relays left the supply cache on rock with no road→same cache clearing and cross-road as Dry Crossing. Rsn: hop-2 Ashfall relays cache unreachable. Gate: test/contracts.test.js hop-2 cache (red: slack 71.6 > 51.2)

2026-12-24 Feat: between-battle screens were text lists→ship strip, contract cards, standing meters, mode cards, briefing lance chips. Rsn: user asked for a more visual interface. Gate: test/ship.test.js yard and star map hull diagram, test/browser/style-pixels.js ship strip / yard (STYLE_PIXELS)

2026-12-24 Feat: every dropship used one hex diagram→`SHIPS.silhouette` draws skiff, cutter, hauler and lance apart on the strip, yard doll and hull cards. Rsn: user said hulls should look different from each other. Gate: test/ship.test.js hull silhouettes (red: no data-hull), STYLE_PIXELS hull ink

2026-12-24 Feat: hull diagrams were a few boxes and hexes→each `SHIPS.silhouette` is a side-view ship with canopy, bay, panels and engines. Rsn: user asked for less visually primitive hulls. Gate: test/ship.test.js drawn ship (red: skiff has 3 parts), content silhouette too primitive, STYLE_PIXELS hull ink ≥ 28

2026-12-24 Feat: the lance had no dropship→`SHIPS`/`SHIP_ITEMS` hulls, fittings, jump and battle wear, yard repair, buy a new hull; stock drive keeps jump fee 150. Rsn: user asked to fit, repair, and replace the ship. Gate: test/ship.test.js (red: SHIPS/campaign.ship missing), test/content.test.js SHIPS.skiff, smoke:ship yard

2026-12-24 Fix: Ashfall boards hired remote Houses, debrief named the next board’s employer, petitions hid local powers, star map omitted worlds, last mode unused→`localPowers` is holder/home/adjacent; debrief keeps the hired House; every local petition shown; SVG star map; mode select focuses the last command. Rsn: slice-1 run loop skipped plan locality and map. Gate: test/run.test.js local employers / debrief / petitions / last mode / star map (red: hale+quill on Ashfall; Standing with House Hale)

2026-12-24 Feat: only a 3-mission campaign→Contract Run: seeded star map, House/Empire/Covenant/minor contracts, standing, generated battles, permadeath; campaign kept. Rsn: user asked for a roguelike mercenary mode. Gate: test/world.test.js, test/contracts.test.js, test/run.test.js (red: FACTIONS/startRun missing)

2026-12-24 Tool: no hosting config→Cloudflare Worker serves the repo root as static assets, no build step (`wrangler.jsonc`); `.assetsignore` lets out only index.html, style.css and js/. Rsn: publish the game without tests and notes. Gate: none, `npx wrangler deploy --dry-run` lists what is ignored

2026-12-24 Feat: the shader pass was half the render time, 5% of frames over 8 ms on a retina M2 Pro→Graphics option (`GRAPHICS` config.js): medium caps the canvas at 1.5x, low at 1x with the 2D grade and half the particles; `option{key,value}` event resizes at once. Rsn: user reported the new look runs slower. Gate: test/graphics.test.js (red first)

2026-12-24 Feat: number keys selected a mech that could be off screen→the same number twice within 400 ms centres the view on it (`DOUBLE_PRESS_MS` input.js). Rsn: user request. Gate: test/camera.test.js double press (red first)

2026-12-24 Fix: first plant drawn mid-battle froze the picture ~50 ms→all plant pictures baked on `missionStart`. Rsn: visible hitch. Gate: test/graphics.test.js plants (red first)

2026-12-24 Bal: the Lancer sat outside turret fire→turret range 260→340 (`UNIT_TYPES` and `ITEMS.turretMg`); help no longer says it outranges them; two-finger scroll already panned. Rsn: merge of PR #6. Gate: test/content.test.js "turrets reach past the Lancer" (red: turret 260 vs lancer 330)

2026-12-24 Feat: countermeasures dumped with no count, no inbound warning off the Hare, and no name on the throw→cells show `FLR`/`CHF`/`SMK` charges; any mech a missile is after gets LOCK, doll frame, ring and a threat line; a throw is named over the mech for 1.2s. Rsn: user said countermeasures were poorly telegraphed. Gate: test/missiles.test.js charges / inbound / callout, test/telegraph.test.js inbound line, test/hud.test.js FLR 6 (all red first), MISSILE_PIXELS_OK 20, STYLE_PIXELS_OK 160

2026-12-24 Fix: UI blues read royal (mean S 0.67)→chrome tokens pulled toward slate, deep `#2c3f79`. Rsn: user said the average UI blue was too saturated. Gate: test/style.test.js "average UI blue is slate" (red: mean 0.669), STYLE_PIXELS_OK 160

2026-12-24 Fix: a finger drag moved the map about twice as far as the finger, and a swipe glided 4x its length→the glide ran during the drag too, and its speed came from the last two events; it now starts at lift-off, averaged over 100 ms, capped and shorter (`flingOf` input.js). Rsn: user said map move by finger is too quick. Gate: test/camera.test.js "stays under the finger" / "a glide is short" (red: 380px for a 200px drag, 486px glide)

2026-12-24 Feat: panels covered 56% of a portrait phone→one top strip, small map, short cells, one row of 6 orders (beside the cells on short windows); pinch and the cells replace zoom and centre buttons. Rsn: user said the phone UI is too cluttered. Gate: STYLE_PIXELS "panels leave" at --size 390x664 (red: 44%)

2026-12-24 Feat: name callouts and four range rings overlapped on a phone, mechs drawn at 0.7x→numbers only, ring only for a single picked mech, start zoom 0.85 (`compactView`, `startZoom`). Rsn: user said things are hard to see. Gate: test/hud.test.js "on a phone the field is less busy" (red first); zoom: none, a look choice

2026-12-23 Feat: mechs walked through trees that never moved→any walker knocks down the plants it touches: trees tip away over 0.9s and stay down, brush is trampled flat (`knockTrees`, `updateTrees` scenery.js). Cosmetic only; scrub still slows. Rsn: user asked for mechs to knock down trees. Gate: test/scenery.test.js felling tests (3 red first), SCENERY_PIXELS_OK fall check (fails with knockTrees off)

2026-12-23 Test: loadouts had no campaign chain or salvage oracle→refitter bot fits random legal modules; campaign jobs carry damage; oracles `illegal-fit` and `salvage` with mutants. Mission bands held; tactician campaign easy/normal 2/2. Rsn: carried damage needed its own run. Gate: test/loadout.test.js playtest flags (red first), mutants "hare deploys a medium cannon" / "shot-out modules still salvage", PLAYTEST_OK 111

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

2026-12-23 Feat: every hit was the same kind of hit→weak spot (central 15% of a face, penetrating rounds) takes a module outright; destroyed ammo guns cook off in their part; a reactor hit at ≥70° breaches into the torso; override fire past the hold line can jam a gun 3s; card flashes the part, jam pip. Rsn: swingy moments that reward aim and punish heat abuse. Gate: test/crits.test.js (6 red before), playtest:fired-module jammed + mutant "jammed module fires", DOLL_PIXELS_OK 31 (red with flash off)

2026-12-23 Feat: a round stopped at the first thing it hit→direct fire with pen ≥ plate/cos + part `depth` goes through: the part takes 45% of what is left, the rest flies on to the next part, then the next unit, with the leftover pen (`strike`, `flyThrough`). Shells and grazes never; structures too deep for current guns. Rsn: big guns on thin targets should punch through. Gate: test/armor.test.js overpen (4 red before), playtest:damage-conservation + mutant "overpenetration duplicates damage"

2026-12-23 Tool: a disarmed bot mech stood forever (timeout hard M1 s4)→tactician remembers every crate it saw; mechs without a gun walk to any of them. Rsn: a player would; repairs keep the mission open. Gate: test/regressions.test.js "disarmed mech to a crate" (red: went exploring)

2026-12-23 Feat: every round did full damage wherever it landed→armor per part/face (`pen` per weapon vs plate / cos θ): bounce under half, partial under all, else through; hits wear plates, EM passes through, a clean hit doubles the module chance; non-mechs armored; doll rims show front plate. Rsn: where and what you shoot with must matter. Gate: test/armor.test.js (5 red before), doll.test.js rim, playtest:armor + mutant "bounce still damages", DOLL_PIXELS_OK 28 (red with rim off)

2026-12-23 Feat: a hit picked a part by side weights, whatever line the round flew→each part has a `box`; direct rounds are traced (`raycastBody` ballistics.js, `hitRay` body.js) to the first part on their line, a round in the hit cylinder that clips no box grazes the nearest one; splash keeps the side weights. Gunners aim at the torso; mg spread .17→.15 to keep far hits in band. Rsn: where you stand decides what you break. Gate: test/armor.test.js (5 red before); content: box inside the hit cylinder

2026-12-23 Fix: a lance whose last mech lost its gun stood forever (timeout in 5/105 jobs)→the stranded rule also loses a lance with no live gun and no crate that could repair one (`cannotFight` game.js). Rsn: playtest timeout; all primaries are destroy targets. Gate: test/body.test.js "no gun left" (red: still playing)

2026-12-23 Bal: far shots hit 92–97% in battle, so misses barely happened→spread mg .06→.17, cannon .04→.16, laser .012→.05, mortar .05→.09; new hit-rate bands (near/far) and friendly-fire ≤ 5%. Now far: mg 50%, cannon 63%, laser 76%. Win rates above band (tactician normal 100%, hard 87%), retune after armor/sensors/missiles. Rsn: spread must make range matter. Gate: playtest:hit-rate (3 red before); mutants "spread ignores distance", "misses never resolve" 21/21

2026-12-23 Fix: a gun barrel poking into a rock corner made a one-gun mech walk into its target forever→`gunPoint` fires from the centre line then. Rsn: playtest:stuck, hare 21px from a raider. Gate: test/ballistics.test.js "barrel poking into a rock corner" (red: 0 shots)

2026-12-23 Fix: units stood firing into rock, so battles ran to the 1200s cap→`hasShot`: skip covered targets, keep walking until the line clears; lobbed shells exempt. Rsn: 8 of 9 timeouts had rock between shooter and target. Gate: test/ballistics.test.js rock tests (4 red before)

2026-12-23 Feat: every aimed round hit, and only its target→weapons.js/ballistics.js: seeded spread (moving, off-axis, sensor lost, hot barrel), lead, misses fly on to range × 1.3 into any unit or rock, splash hurts both sides, mechs hold fire and sidestep when a squadmate is in line. Overheat mutant repinned (14/90 jobs still catch it). Rsn: misses are geometric, friendly fire is real. Gate: test/ballistics.test.js (7 red before); playtest:shot-accounting

2026-12-23 Fix: a mech boxed by two squadmates stepped left and right forever→`sidestep` picks the nearest spot (up to 4 × `SIDESTEP` each way) it can walk straight to and shoot from, else holds. Rsn: playtest:stuck, lancer never fired. Gate: test/ballistics.test.js "behind two squadmates" (red: 0 shots)

2026-12-22 Ref: shots hit only if the target stood within size+12 of the aim point on arrival→ballistics.js `sweepSegment`/`cylinderEntry` test each tick's flight segment against the target's cylinder (radius, ground to `unitTop`); lasers are a raycast. Rsn: seam for physical spread, armor rays. Gate: suite 77/77 + smoke + PLAYTEST_OK before and after

2026-12-22 Feat: no zoom, and a finger drag drew a selection box, so phones could only scroll via minimap→`camera.zoom` 0.5–1.75 (canvas scale, `fromClient`/`viewSpan` iso.js); touch drag pans with fling, pinch zooms about the fingers, hold 400ms then drag = box; wheel/trackpad pinch zoom at cursor, trackpad scroll + middle-drag pan; box at edge scrolls; 2nd click on a selected card follows (replaces dblclick centre); phones start at 0.7. Rsn: mobile play. Gate: test/camera.test.js (11 red before), regressions:HUD at ZOOM_MIN/MAX + 2 phone sizes (red with zoom-less south bound), test/browser/zoom-pixels.js ZOOM_PIXELS_OK

2026-12-22 Tool: bots never pressed H, so override, overheating and burn went unplayed (overheat mutant caught in 1/90 jobs)→driver `heatOverride()` + view `override`/`hot` (OVR and hot pips on the card); tactician fires through while fighting, back to hold on any hot pip; rusher leaves it on. Walls/lost-arm/overheat mutants repinned to 3 detecting jobs each. Rsn: oracles must see the feature played. Gate: mutants "overheated module still works" now 9/90 jobs; MUTANTS_OK 19/19

2026-12-22 Bal: torso hp share 0.6→0.7. Landfall losses per tactician win 3.2→1.2 (target 0.3–2.5); all win-rate bands now hold (tactician normal 93%, hard 73%; rusher normal 47%, hard 20%). Rsn: limbs soak hits but torsos still fell first. Gate: playtest balance/losses

2026-12-22 Fix: a lance whose last mechs lost their legs stood alive for good beside turrets, so the battle never ended→mission lost once every surviving mech is `stranded` (no live actuator on an intact leg) for `STRANDED_GRACE` 6s; a running win countdown still wins; a hot reactor doesn't count. Rsn: immobile-but-alive must not softlock. Gate: test/body.test.js stranded tests; regressions "a lance that can no longer walk" replays mission-rusher-hard-m3-s5 (red: timeout after 1200s)

2026-12-22 Feat: cards showed one hp bar→paperdoll canvas per card (`drawPaperdoll` doll.js, 32×52 doll units): part box filled from the bottom by hp (ok/worn <60%/critical <30%), destroyed dark + red cross, severed outline only, module pips (ok/worn/lost/hot), part heat glow above 40% limit, yellow frame + OVR when heat override is on. Phone cards keep 65px with a smaller doll and 13px name. Rsn: telegraph body and heat state. Gate: test/doll.test.js (8 red); test/browser/doll-pixels.js DOLL_PIXELS_OK 26 checks at 390px and 795px (red on blank doll and on cut-off names)

2026-12-22 Feat: sustained fire ran guns hot→`readyWeapons` skips a module whose next shot passes `HEAT.hold` 85% of limit; `H` toggles `heatOverride` on selected player mechs (fire through, overheat, burn); enemies always hold. Cooling upgrade is now +25%/level heat loss (`dissipation`), reload stays base; lab shows Cooling ×. Rsn: heat discipline the player can break on purpose. Gate: test/heat.test.js sustained-fire/override/H/cooling (red: hare peak 101, H no-op, reload cut); mutant "overheated module still works"→fired-module

2026-12-22 Feat: no heat→heat.js: firing heats the weapon module (per shot, bodies.js), walking heats working actuators, a working reactor heats itself; heat conducts module↔part↔parent (`HEAT.conduct`), leaks per node (sinks ×0.8); hot at `HEAT.limit` 100 (`overheat` event) until < `restart` 70 and then doesn't work; while hot it burns thermal damage into itself; thermal hits heat the node struck. Sustained fire reaches hold in ~9–14s (mortar never). Rsn: overheating system. Gate: test/heat.test.js (9 red); new `fired-module` oracle + mutant "lost arm still fires"; content check heat per shot below hold

2026-12-22 Feat: limbs only broke→a destroyed severable part tears off with chance `SEVER` 0.25 + 1.5×overkill/max; it becomes debris (body.js): flies outward, bounces off ground/rock/map edge, settles for good at `DEBRIS.grace` 1.6s, stays as wreckage (cap 80), seeded random, in hot-reload snapshot (SAVE_VERSION 5). Rsn: severing reads as loss. Gate: test/debris.test.js; new `debris` oracle + mutant "debris never settles"

2026-12-22 Feat: mech models were one function→`MECH_MODELS` models.js: one draw fn per BODIES part id (legs per side in `drawLegs`); destroyed parts draw `CHARRED`, severed ones vanish. Content checks bodies (parents, faces, doll rects, roles, muzzles, damage shares). Rsn: render puppet shares body part ids. Gate: test/content.test.js (MODELS parts = BODIES parts; broken-body case)

2026-12-22 Feat: modules do things→`MODULE_ROLES`: weapon per muzzle (reload × fitted/working), actuators (one leg limps 0.45, none 0; route kept), sensor (sight ×0.6), reactor (off: no move/fire); crates repair every attached node, broken ones too. Stuck oracle skips mechs that can't walk; new `body` oracle (node hp in range, state matches hp, alive iff torso+reactor). Rsn: losing a part or module must cost what it carries. Gate: test/body.test.js modules block; mutants "part hp goes below zero"→body, "crate heal not clamped"→hp-overflow (now patches body repair)

2026-12-22 Feat: mechs had one hp pool→`BODIES` bodies.js: torso, arms, legs + modules, each hp share and kinetic/thermal/em resist; side from attacker bearing to torso, weighted part roll, module hit 15% (EM up to ×2), spill module→part→parent; `u.hp` = maxHp × min(torso, reactor); dies on either. Rsn: positional damage. Gate: test/body.test.js

2026-12-22 Ref: damage() takes `{types, from}`; `WEAPON_DAMAGE` bodies.js splits each weapon/blast into kinetic/thermal/em; shots keep their firing spot. Rsn: positional damage needs type and direction. Gate: suite green before/after (no behaviour change)

2026-12-22 Tool: autoloop playtest→agent→gates→commit per finding; rejects fixes without a test that fails on the old code. Rsn: unattended bug fixing must stay red-green. Gate: playtest/autoloop-selftest.js (AUTOLOOP_SELFTEST_OK 3/3)

2026-12-22 Tool: stop hook reruns unit+smoke+quick playtest when code hash changed since last green; red → follow-up to agent. Rsn: no agent stops on red. Gate: planted failing test → followup_message

2026-12-22 Test: mutants.js plants 15 defects (NaN, stuck, walls, heal overflow, economy, softlock, overlay, pause, selection, misclick, dropped order, crash, listener, nondeterminism, damage share); each must be caught, baseline clean. Rsn: oracles that can't fail prove nothing. Gate: MUTANTS_OK 15/15

2026-12-22 Tool: harness IRONFALL_PATCH=<module> applies a source patch to every load; no-op patches throw. Rsn: prove a test red with its fix reverted, no git games. Gate: regressions red under revert patches

2026-12-22 Tool: stuck/order-dropped findings carry exact unit + neighbours state. Rsn: exact-state regression tests without frame tracing. Gate: none (reporting)

2026-12-22 Fix: HUD covered south-edge ground (worse in narrow windows: cards stack over minimap)→camera south bound + live `hudCover()`. Rsn: up to 45 walkable tiles could never be clicked. Gate: regressions:every walkable tile can be scrolled clear of the HUD (4 window sizes); browser elementFromPoint sweep 0/2307 covered

2026-12-22 Tool: harness lays out HUD panels per style.css (incl. @media ≤700px, card wrap); driver reads panel rects from the page. Rsn: headless clicks meet the panels a player does. Gate: harness rects = browser rects at 591×684

2026-12-22 Fix: squad stood forever round a shared route corner→pass a held waypoint once the next leg is clear. Rsn: rusher M2 lance frozen. Gate: regressions:a squad sharing a route waypoint gets past it

2026-12-22 Fix: routes squeezed between barrels narrower than a mech→structure clearance on half-tile lattice costs +6 tiles; shortcuts must clear structures. Rsn: bulwark pushed against barrels forever (M2). Gate: regressions:routes go around structures

2026-12-22 Fix: mech walked in place when a squadmate held its final spot→stop beside it. Rsn: formation slots overlap at walls. Gate: regressions:a mech whose spot a squadmate blocks stops next to it

2026-12-22 Fix: order dropped after a sub-pixel crowd push→re-plan whenever moved since last plan (`plannedAt`). Rsn: lancer M2 hard stood still. Gate: regressions:a mech pushed right after planning still arrives

2026-12-22 Fix: ~28% of move orders from wall-hugging spots silently dropped→exact grid traversal in `hasClearPath` + re-plan from here instead of skipping. Rsn: line sampling missed clipped corners. Gate: regressions:move orders arrive from wall-hugging spots, playtest:order-dropped

2026-12-22 Fix: wreck selectable in the frame its mech died→`playerUnits`/`unitUnderPointer` skip hp≤0. Rsn: keys 1–4 selected wrecks. Gate: regressions:wrecks

2026-12-22 Tool: autoplay playtest: driver (player I/O only), personas tactician/rusher/monkey, invariants, metrics, balance bands, worker pool, report. Rsn: find bugs/balance as a player would. Gate: PLAYTEST_OK + mutants

2026-12-22 Ref: objectives → `OBJECTIVE_TYPES` registry objectives.js. Rsn: new objective kinds without touching game.js. Gate: test/objectives.test.js (custom kind)

2026-12-22 Feat: event bus events.js; game emits missionStart/fire/damage/destroy/objective/missionEnd. Rsn: metrics, audio, mods hook in without edits. Gate: test/events.test.js

2026-12-22 Test: content validation for every data table. Rsn: bad rows fail at load, not mid-battle. Gate: test/content.test.js (broken-content case)

2026-12-22 Ref: headless loader extracted to test/harness.js; smoke uses it. Rsn: one harness for unit, smoke, playtest. Gate: smoke green before/after

2026-12-22 Feat: ground was flat per-tile fill→procedural 128² tiles layered at unaligned angles/scales, terrain-weighted (`GROUND_LAYERS` ground.js); paint uses its own `seededRandom`, so ground edits no longer move battles (this switch moved every seeded battle once). Rsn: Warhead-style ground without shipping textures. Gate: test/ground.test.js (6 red before); test/browser/ground-pixels.js GROUND_PIXELS_OK (old ground failed: detail 1.8, tile-border 3.55 vs inside 0.19)

2026-12-22 Doc: rules for design doc + changelog, red-green-refactor, architecture, playtest loop (.cursor/rules). Rsn: agents keep docs/tests current. Gate: none (docs)
