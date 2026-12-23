# Changelog archive
<!-- Older entries moved from CHANGELOG.md, newest first. -->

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
2026-12-22 Doc: rules for design doc + changelog, red-green-refactor, architecture, playtest loop (.cursor/rules). Rsn: agents keep docs/tests current. Gate: none (docs)
