# Agents: start here

Read, in order: `docs/DESIGN.md` (what is true) → `CHANGELOG.md` top 10 (why) → `.cursor/rules/*.mdc`.

## Commands
```sh
npm test                    # unit tests + co-op + smoke (~14 min)
npm run playtest:quick      # autoplay, bugs only (~2 min) → PLAYTEST_OK
npm run playtest            # full matrix + balance → playtest/out/report.{md,json}
npm run playtest -- --job <id> --trace   # replay one finding
npm run mutants             # every oracle still catches its planted defect → MUTANTS_OK
npm run check               # all of the above
npm run phone               # serve to phones on Wi-Fi/Tailscale, reload on code change; phone:down stops it
npm run coop                # co-op server (Go) on port 8090, no accounts; prints addresses, Ctrl-C stops, restart after edits
npm run test:server         # its tests, race detector on
npm ci --prefix server/world   # once: accounts, for battles.test.js and the three browser gates below
npm run test:coop-browser   # two real Chromes sign in and play one battle, a third takes it over → COOP_OK
npm run test:duel-browser   # two real Chromes fight a duel → DUEL_OK (run it alone: it measures stutter)
node test/browser/account.js   # accounts: a real Chrome, a virtual passkey → ACCOUNT_OK
npm run autoloop -- --agent claude       # unattended fix loop (in a git worktree and branch of its own)
IRONFALL_PATCH=/tmp/revert.js node --test test/regressions.test.js   # prove a test red with its fix reverted
```

## Try it on a phone
- `npm run phone` starts a background server (safe to repeat) and prints the addresses: give the user the Tailscale or local network one. `PORT=8081 npm run phone` if the port is taken; use the same `PORT` to stop it.
- Edits to `index.html`, `style.css` or `js/` reload open pages by themselves and keep the battle; don't restart the server for them. Only a change to `tools/serve.js` needs `phone:down`, then `phone`.
- It keeps running after your session. Leave it up if the user is playing; `npm run phone:down` stops it.
- Changed `tools/serve.js` or the snapshot in `js/main.js`? Run `node test/browser/reload.js` → `RELOAD_OK`.

## Deploy
A push to `main` tests, then deploys the co-op server and the page, two Workers, together (`.github/workflows/test.yml`). Setup and limits: docs/MULTIPLAYER.md, Hosting.

## Rules of the road
- Red → green → refactor. A fix without a test that failed first is not done.
- Proof must fail on the reported failure; quote the OK token.
- Content is data (`config.js`, `missions.js`, `objectives.js`); seams are `on/emit` and registries.
- Sim randomness via `random()` only. Bots act only through `playtest/driver.js`.
- Every change: CHANGELOG line; DESIGN.md when a fact changed.
- Never go silent. If a tool aborts or a long check finishes, report in that same turn.
