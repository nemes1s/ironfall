# Changelog
<!-- Newest first. `YYYY-MM-DD Tag: symptom→mechanism. Rsn: why. Gate: check`. Rules: .cursor/rules/design-and-changelog.mdc -->

2026-12-30 Fix: Repair mech charged for a worn fitted part and left it worn, one fitted before a battle could not be repaired, and the next part on that mount, stock too, fought at the old wear→wear is only `campaign.fitted[].condition`: `mendMech` mends it, `fittedRepairCost` bills it as the inventory does (6 cr/pt, a leg set once), `applyCondition` skips another part's record; surface towns too. Rsn: user asked about items that cannot be repaired. Gate: test/racks.test.js wear belongs to the part (red: 240 cr spent, still 0.6; new laser at 0.6)

2026-12-30 Feat: refit listed Stores, builds and Shop in one column with no figures, and grey cards did not say why→tabs Inventory (was Stores) / Shop / Build, cards grouped by mount, each names its mount, mech or missing credits or power; specs against the fitted part on hover, printed on phones; Stock is a card; Power and Stock tiles dropped as repeats (`racks.js`). Rsn: user could not tell which part is better or what the grey ones were for. The refitter bot presses the tabs; the last-card pixel check now expects other-mech parts. Gate: test/racks.test.js (6 red first), SCRAP_PIXELS_OK with a real mouse

2026-12-30 Fix: putting the stock reactor back left a mech drawing 9 of 8 power, and the stats missed Tuned actuators→`powerShort` guards `fitStock` as it does `fitStore`; `fitStats` counts speed. Rsn: found while making Stock a card. Gate: test/racks.test.js a part the reactor cannot feed (red first)

2026-12-30 Bal: early wipes and a flat late run→`RUN_CURVE` sizes foes by chassis and condition, eases in 3–4 mech lances, grows `field.might` and pay without cap; `resizeContract` refits taken jobs. Rsn: 10/16 wipes came in the first four fights, foes stopped growing at 10 wins. Gate: test/run-balance.test.js, playtest:run-early

2026-12-30 Bal: repairs cost more than a new hull→run mech repair 6→2 cr/pt. Rsn: Bulwark 3084 cr to fix vs 1800 to buy. Gate: test/run-balance.test.js

2026-12-30 Bal: two-mech risk tiers felt alike, Fire support was deadliest→per-tier force and might for ≤2 mechs, standoff force ×0.8. Rsn: 92/100/88% wins by tier; standoff 73% vs swarm 98%. A harder standoff cut overshot, so its gate sits at 90%. Gate: test/run-balance.test.js

2026-12-30 Bal: scrap came late, rare drops flooded→fading +12 scrap per run win, builds 20% cheaper, one rare per win. Rsn: ~7 scrap early, 1–2 rares per late win; the salvage oracle skips capped rares. Gate: test/run-balance.test.js, playtest:salvage

2026-12-30 Bal: half of surface fights were cut off, supply and reserves idle→factions regroup after 3–6 days, supply 7→5 and −1 per fight, reserves 2:00→0:45/1:00. Rsn: 27/53 cut off, 1/53 dry, median win 86s; pinned values in surface/landform tests follow. Gate: test/run-balance.test.js

2026-12-30 Bal: free time bonus, trivial upkeep, fragile Hare→`CONTRACT_PAR` limits for 500 cr, run hull repair 24/pt, crew pay ×3, Hare hull ×1.25 in runs. Rsn: bonus always won, 18–25 cr costs, Hare 86/163 losses. Gate: test/run-balance.test.js, playtest:run-time-bonus/run-hare, RUN_BALANCE_OK

2026-12-30 Test: two mutants went unnoticed→`missile homes without track` was pinned to three battles that no longer lose a laser contact, `spread ignores distance` was hidden by clean mg far at 44% of a 45% floor in six battles; both play the shared `NORMAL` six, and spread is judged by the laser. Rsn: MUTANTS_FAIL 37/39 since #22; mg far is 49% over 45 battles, so no band or oracle changed. Gate: npm run mutants (red: both MISSED)

2026-12-30 Feat: contracts were a flat list per world→hex surface operations (`surface.js`, `surface-view.js`): 14-day marches with supply, alert, roaming forces, sites, events and shifting borders; the hex feeds `generateMission` `site`. Surface tab holds Map and List. Rsn: user asked for a strategic hex layer; tab tests follow the renamed tab, programmatic `showStarMap` keeps the list so bots and older tests still run. Gate: test/surface.test.js, SURFACE_OK (red: surfLand is not defined)

2026-12-30 Feat: generated maps looked alike→10 whole-map `LANDFORM` templates, analysed sites, mission shapes, A* roads, built places, per-biome look and rule (`fieldcraft.js`), no repeats on a board. Rsn: user found layouts samey; winding routes 5%→39%, one or two approaches 24%→53%. Director test reads `map.landform` in place of carve strokes; prose golden refreshed. Gate: test/landform.test.js, LANDFORM_PIXELS_OK (red: too few winding routes)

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
