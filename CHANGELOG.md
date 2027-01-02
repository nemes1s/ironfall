# Changelog
<!-- Newest first. `YYYY-MM-DD Tag: symptom→mechanism. Rsn: why. Gate: check`. Rules: .cursor/rules/design-and-changelog.mdc -->

2027-01-02 Fix: the deploy of #38 went live but its run failed→the check began a second after the upload, while the old version still answered; its wait looked for the battles' address, which the old page has too. Now `test/live.sh` looks for the new build and is run again until all of it passes. Rsn: a red deploy. Gate: test/gate.test.js (red first)

2027-01-01 Fix: a page left open on "Delete account" of one account deleted whichever was signed in since in another window→every request names the account the page shows (`as`), and `surely` in api.mjs refuses delete, download, passkey and email changes for any other (409 `other`). Rsn: review. Gate: test/accounts.test.js, test/account.test.js (red first), ACCOUNT_OK

2027-01-01 Fix: after a won contract a recovered mech vanished if the lance was short, mechs that stayed home lost their damage, and pilots of destroyed mechs were never casualties→`settleRunLance` goes: pilots of who fought, then the losses, then recovered hulls into the free bays; an own hull keeps its id and pilot; `snapshotLance` touches only who fought. Rsn: review. Gate: test/hangar.test.js ×5 (red first)

2027-01-01 Fix: after a run was loaded, new hands got the ids of old ones, so firing or seating one hit the other→`migrateRun` counts on from the highest id, as mechs and stores do. Rsn: review. Gate: test/crew.test.js (red: c1,c1,c2)

2027-01-01 Fix: the yard sold a hull with fewer bays or berths than mechs or crew aboard→`shipTooSmall` refuses it and the card says what has to go. Rsn: review. Gate: test/ship.test.js (red first)

2027-01-01 Fix: `npm run autoloop` committed, reset and cleaned the folder it was started in, so edits made there meanwhile were lost or ended up in its commits→it runs itself in a git worktree on its branch and brings the reports back; the tree need not be clean. Rsn: review. Gate: autoloop:selftest, where someone edits during each round (red: old loop)

2027-01-01 Fix: drawing a wreck's scorch mark took 16 numbers from the battle's `random()`, so a picture decided what came next→`markWreck` draws with `fxRandom`. Rsn: review. Gate: test/regressions.test.js scorch mark (red first), playtest:quick, mutants (two defects pinned to other battles, as every battle now runs differently)

2027-01-01 Fix: a page that reloaded with new code during the test range went on as the real mission, with one mech and its loss→the snapshot holds `testRange`, `start` opens the range again. Rsn: review. Gate: test/refit.test.js hot reload (red first)

2027-01-01 Feat: between battles nothing said who you are, and the Roster tab sold mechs without showing your credits→a Callsign card beside the credits on Roster, Mech lab and Heraldry (beside the marks) while signed in (`callsignCard` account.js); Roster shows credits to everyone. Rsn: user asked. Gate: test/account.test.js (red for each tab without it)

2027-01-01 Fix: two requests that overtook each other gave one account two seats; a seat key that was replaced got in again after a crash, and after signing out or deleting the account→each claim has a number that only goes up (`seats.opened`), the battle server honours the latest in any room (`claim` main.go), the Worker keeps them 12 h as keyed hashes and starts the server with them (`COOP_GIVEN`) and passes seat calls on one at a time; sign-out sends the seat's page away (`seats.session`), deletion gives the seat up. Rsn: review of 4a. Gate: test/battles.test.js (red first), server/account_test.go

2027-01-01 Fix: after the container's sleep no battle could be opened: `seat()` trusted a note that it was up→`inside` looks whether it runs each time. Rsn: review of 4a. Gate: test/battles.test.js "the next battle waits" (the stand-in container now answers only while it runs)

2027-01-01 Feat: anyone with the password opened battles, anyone with a link took a seat, and one person could have many→hosted, battles with others need an account (piece 4a of docs/ONLINE.md): `world` opens rooms and gives seats (`POST room`, `room/join`, `battle`; table `seats`; service binding to `Rooms` in `worker.mjs`), the door lets in only rooms it opened, seat keys carry the callsign; one battle at a time, the next 5 min after the last began; opening the game elsewhere takes the seat over, the first page offers **Play here** and stays out. Battle password and typed names gone; `npm run coop` has no accounts, players are "Player 1–4". Rsn: owner's choice, and the shared world needs to know who plays. Gate: test/battles.test.js, server/account_test.go, test/account.test.js (31 planted defects caught), COOP_OK, DUEL_OK, ACCOUNT_OK

2027-01-01 Doc: one shared world cannot wait for anyone's **End day**, and raids and PVP had no plan (#33, #34, #35)→`docs/ONLINE.md` stage 4 redesigned: 10 s a move, raids for the campaign and co-op, duels for a stake, battles settled by replaying the orders; every battle on a server needs an account, one at a time on one device, no battle password; ten pieces to build. Rsn: user asked; owner chose pace, stake, no ratings, accounts and limits. Gate: none, a design; its throwaway tests are listed there under Checked

2027-01-01 Fix: "Is it you?" forgot what was asked: signed in again, nothing happened and the address had to be typed twice→the page keeps it (`accountNext`) and goes on after the sign-in, only if it is the same account; delete goes back to its question, a new passkey waits for a tap. Rsn: user adding an email. Gate: test/account.test.js (red first), ACCOUNT_OK

2027-01-01 Feat: who loses a passkey loses the account→sign in, join or add a second way in by 6-digit code from login@iron-hunger.online (`POST code`, `code/done`, `code/new`, `email/remove`; `codes`, `mails`, `players.email_hash`). The address is never stored or logged, only an HMAC with `EMAIL_KEY`; while accounts are closed strangers get no mail. Needs the secret `EMAIL_KEY` and the domain onboarded with Email preview off. Rsn: stage 3b of docs/ONLINE.md. Gate: test/accounts.test.js (26 planted defects caught), ACCOUNT_OK

2027-01-01 Fix: signed in, no callsign or sign-out to be found, and opening `#account` again did nothing→the address kept `#account` on the menu, so the link was no change; the menu now clears it and shows `Account: <callsign>` while signed in. A slow answer no longer covers a battle begun meanwhile. Rsn: user could not find the account after Back to menu. Gate: test/account.test.js (red first), ACCOUNT_OK

2027-01-01 Feat: the shared world needs to know who is who→passkey accounts: `/api/` on the page's Worker (`server/world/api.mjs`, D1 in the EU, `@simplewebauthn/server`), screens at `#account` and `#privacy` (`account.js`): generated callsign, sign in, second passkey, download, delete. Keeps no email, name or IP; on no menu, and a new account takes the creator password until the world opens. The deploy token needs D1 Edit. Rsn: stage 3a of docs/ONLINE.md. Gate: test/accounts.test.js, ACCOUNT_OK

2027-01-01 Ref: page, co-op and duels shared one Worker and address, where accounts would sit next to battles→`world` (page, `wrangler.world.jsonc`) at iron-hunger.online, `ironfall` (battles) at battle.iron-hunger.online; the page is told where (`-battles`, `COOP_AT`), the door lets in only `SITE`, lets it read answers, and sends its own front page there, the old workers.dev address too. Rsn: user asked for separate Workers. Gate: test/gate.test.js (11 red first), COOP_OK and DUEL_OK across two addresses through the real door (`test/browser/apart.js`)

2026-12-31 Fix: every visit was reported to Google (fonts) and its IP address kept a week in Cloudflare's log→own fonts in `assets/fonts/` with their licence, no outside host in page or Content-Security-Policy, `invocation_logs` false. Semi Condensed is the complete font (its licence reserves the name for uncut files): 117 KB of fonts, was 51; same widths. Rsn: user wants no personal data kept but email. Gate: test/gate.test.js, test/serve.test.js (3 red first)

2026-12-31 Feat: game renamed Ironfall→Iron Hunger: title, share text, status sign-in, docs, the `Iron fall` motto; one `GAME_NAME` config.js, which `showLogo` compares instead of a typed name (Back would have left the title). Save keys, Worker, repo and Go module keep `ironfall`. Rsn: user chose the name with iron-hunger.online. Gate: test/logo.test.js Iron Hunger wherever a player reads it, back to the title (3 red first)

2026-12-31 Feat: Inventory tabs and the visual bay both claimed the refit screen→Fit/Lance/Storage stays; Storage reuses grouped cards, specs, stock and power refusal (`shopHtml` racks.js). Rsn: merge origin racks without dropping the bay. Gate: test/racks.test.js, SCRAP_PIXELS_OK

2026-12-31 Fix: playtest flagged relay-drone contacts over rock and spotter-guided rockets→contact-only readings keep their drone (`readSignal`), missile oracle accepts spotters. Rsn: refitter bot fits rare drones. Gate: test/regressions.test.js relay and spotter (red first)

2026-12-31 Feat: no way to try a fit before battle→test range from the refit bay (`startTestRange`). Rsn: feel a loadout at no cost. Gate: test/refit.test.js

2026-12-31 Feat: refit was a text list with blind one-click fitting→visual bay with previews, one filtered list, DPS/heat charts, model and lance views, card numbers include upgrades (`showRefit` refit.js). Rsn: see what a module changes before paying. Gate: test/refit.test.js, refit-pixels.js

2026-12-31 Fix: one kind of swapped gun fired with chassis stats, refit hid core bonuses→`swappedGun` in `applyFitStats`, `refitReadout` uses battle stats. Rsn: Bulwark with two lances fired 16 dmg at 140. Gate: test/refit.test.js

2026-12-30 Fix: Second force intel read "close. 0:45"→restored "Reserve at". Rsn: words dropped when the time became `RESERVE_AT`. Gate: test/run-balance.test.js

2026-12-30 Doc: progress and position live in one browser→`docs/ONLINE.md`, a proposal: shared world, passkey or email-code sign-in, a keyed hash instead of the address, deletion, `world`/`battles`/`admin` Workers, admin behind Cloudflare Access, on `iron-hunger.online`. Rsn: user asked for a design. Gate: none, nothing built; travel and surface rules replayed on a second copy, 2,400 of 2,400 the same; saves cross between addresses in real Chrome only with two header changes

2026-12-30 Fix: Repair mech charged for a worn fitted part and left it worn, one fitted before a battle could not be repaired, and the next part on that mount, stock too, fought at the old wear→wear is only `campaign.fitted[].condition`: `mendMech` mends it, `fittedRepairCost` bills it as the inventory does (6 cr/pt, a leg set once), `applyCondition` skips another part's record; surface towns too. Rsn: user asked about items that cannot be repaired. Gate: test/racks.test.js wear belongs to the part (red: 240 cr spent, still 0.6; new laser at 0.6)

2026-12-30 Feat: refit listed Stores, builds and Shop in one column with no figures, and grey cards did not say why→tabs Inventory (was Stores) / Shop / Build, cards grouped by mount, each names its mount, mech or missing credits or power; specs against the fitted part on hover, printed on phones; Stock is a card; Power and Stock tiles dropped as repeats (`racks.js`). Rsn: user could not tell which part is better or what the grey ones were for. The refitter bot presses the tabs; the last-card pixel check now expects other-mech parts. Gate: test/racks.test.js (6 red first), SCRAP_PIXELS_OK with a real mouse

2026-12-30 Fix: putting the stock reactor back left a mech drawing 9 of 8 power, and the stats missed Tuned actuators→`powerShort` guards `fitStock` as it does `fitStore`; `fitStats` counts speed. Rsn: found while making Stock a card. Gate: test/racks.test.js a part the reactor cannot feed (red first)

2026-12-30 Test: two mutants went unnoticed→`missile homes without track` was pinned to three battles that no longer lose a laser contact, `spread ignores distance` was hidden by clean mg far at 44% of a 45% floor in six battles; both play the shared `NORMAL` six, and spread is judged by the laser. Rsn: MUTANTS_FAIL 37/39 since #22; mg far is 49% over 45 battles, so no band or oracle changed. Gate: npm run mutants (red: both MISSED)

2026-12-30 Bal: early wipes and a flat late run→`RUN_CURVE` sizes foes by chassis and condition, eases in 3–4 mech lances, grows `field.might` and pay without cap; `resizeContract` refits taken jobs. Rsn: 10/16 wipes came in the first four fights, foes stopped growing at 10 wins. Gate: test/run-balance.test.js, playtest:run-early

2026-12-30 Bal: repairs cost more than a new hull→run mech repair 6→2 cr/pt. Rsn: Bulwark 3084 cr to fix vs 1800 to buy. Gate: test/run-balance.test.js

2026-12-30 Bal: two-mech risk tiers felt alike, Fire support was deadliest→per-tier force and might for ≤2 mechs, standoff force ×0.8. Rsn: 92/100/88% wins by tier; standoff 73% vs swarm 98%. A harder standoff cut overshot, so its gate sits at 90%. Gate: test/run-balance.test.js

2026-12-30 Bal: scrap came late, rare drops flooded→fading +12 scrap per run win, builds 20% cheaper, one rare per win. Rsn: ~7 scrap early, 1–2 rares per late win; the salvage oracle skips capped rares. Gate: test/run-balance.test.js, playtest:salvage

2026-12-30 Bal: half of surface fights were cut off, supply and reserves idle→factions regroup after 3–6 days, supply 7→5 and −1 per fight, reserves 2:00→0:45/1:00. Rsn: 27/53 cut off, 1/53 dry, median win 86s; pinned values in surface/landform tests follow. Gate: test/run-balance.test.js

2026-12-30 Bal: free time bonus, trivial upkeep, fragile Hare→`CONTRACT_PAR` limits for 500 cr, run hull repair 24/pt, crew pay ×3, Hare hull ×1.25 in runs. Rsn: bonus always won, 18–25 cr costs, Hare 86/163 losses. Gate: test/run-balance.test.js, playtest:run-time-bonus/run-hare, RUN_BALANCE_OK

2026-12-30 Feat: contracts were a flat list per world→hex surface operations (`surface.js`, `surface-view.js`): 14-day marches with supply, alert, roaming forces, sites, events and shifting borders; the hex feeds `generateMission` `site`. Surface tab holds Map and List. Rsn: user asked for a strategic hex layer; tab tests follow the renamed tab, programmatic `showStarMap` keeps the list so bots and older tests still run. Gate: test/surface.test.js, SURFACE_OK (red: surfLand is not defined)

2026-12-30 Feat: generated maps looked alike→10 whole-map `LANDFORM` templates, analysed sites, mission shapes, A* roads, built places, per-biome look and rule (`fieldcraft.js`), no repeats on a board. Rsn: user found layouts samey; winding routes 5%→39%, one or two approaches 24%→53%. Director test reads `map.landform` in place of carve strokes; prose golden refreshed. Gate: test/landform.test.js, LANDFORM_PIXELS_OK (red: too few winding routes)
