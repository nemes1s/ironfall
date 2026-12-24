# Agents: start here

Read, in order: `docs/DESIGN.md` (what is true) → `CHANGELOG.md` top 10 (why) → `.cursor/rules/*.mdc`.

## Commands
```sh
npm test                    # unit tests + smoke (~7 min)
npm run playtest:quick      # autoplay, bugs only (~2 min) → PLAYTEST_OK
npm run playtest            # full matrix + balance → playtest/out/report.{md,json}
npm run playtest -- --job <id> --trace   # replay one finding
npm run mutants             # every oracle still catches its planted defect → MUTANTS_OK
npm run check               # all of the above
npm run autoloop -- --agent claude       # unattended fix loop (clean git tree, own branch)
IRONFALL_PATCH=/tmp/revert.js node --test test/regressions.test.js   # prove a test red with its fix reverted
```

## Rules of the road
- Red → green → refactor. A fix without a test that failed first is not done.
- Proof must fail on the reported failure; quote the OK token.
- Content is data (`config.js`, `missions.js`, `objectives.js`); seams are `on/emit` and registries.
- Sim randomness via `random()` only. Bots act only through `playtest/driver.js`.
- Every change: CHANGELOG line; DESIGN.md when a fact changed.
