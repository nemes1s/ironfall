// Proves autoloop.js accepts a real fix and rejects bad ones, end to end, in a scratch
// clone with a planted bug (a dead mech stays selected) and scripted fake agents:
//   good    restores the line and adds a test that fails without it  → committed
//   no-test restores the line only                                    → rejected, reset
//   vacuous restores the line and adds a test that always passes      → rejected, reset
// Meanwhile someone else works in that clone: their edit and their new file must come through, and stay out of the commit.
// Prints AUTOLOOP_SELFTEST_OK or AUTOLOOP_SELFTEST_FAIL. Takes a few minutes.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const { root } = require('../test/harness');

const PLANT = ['selected.delete(u.id);', '/*planted*/'];
const sh = (cmd, cwd) => {
  const r = spawnSync('sh', ['-c', cmd], { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
};

const GOOD_TEST = `
// autoloop selftest: a mech destroyed while selected must leave the selection.
test('a destroyed mech leaves the selection', () => {
  const g = loadGame();
  const left = g.run(\`{
    showBriefing(); const m = playerUnits()[0]; selected.add(m.id);
    damage(m, m.hp * 10, null); selected.has(m.id);
  }\`);
  assert.equal(left, false);
});
`;
const agent = (kind, repo) => `
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(path.join(repo, 'js/config.js'))}, '// half done\\n'); // the someone else
fs.writeFileSync(${JSON.stringify(path.join(repo, 'js/mine.js'))}, '// new\\n');
const game = fs.readFileSync('js/game.js', 'utf8');
fs.writeFileSync('js/game.js', game.replace(${JSON.stringify(PLANT[1])}, ${JSON.stringify(PLANT[0])}));
${kind === 'good' ? `fs.appendFileSync('test/regressions.test.js', ${JSON.stringify(GOOD_TEST)});` : ''}
${kind === 'vacuous' ? `fs.appendFileSync('test/regressions.test.js', "\\ntest('vacuous', () => {});\\n");` : ''}
fs.appendFileSync('CHANGELOG.md', '');
`;

function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-autoloop-'));
  const repo = path.join(tmp, 'repo');
  const results = [];
  try {
    if (!sh(`git clone -q "${root}" "${repo}"`, tmp).ok) throw new Error('clone failed');
    sh(`rsync -a --delete --exclude .git --exclude playtest/out --exclude node_modules --exclude .cursor/hooks/state "${root}/" "${repo}/"`, tmp);
    const game = fs.readFileSync(path.join(repo, 'js/game.js'), 'utf8');
    if (!game.includes(PLANT[0])) throw new Error('plant target missing from js/game.js');
    fs.writeFileSync(path.join(repo, 'js/game.js'), game.replace(PLANT[0], PLANT[1]));
    sh('git add -A && git -c user.name=selftest -c user.email=selftest@local commit -qm "selftest: plant bug"', repo);
    const planted = sh('git rev-parse HEAD', repo).out.trim();

    for (const [kind, expect] of [['good', /AUTOLOOP_DONE fixed=1/], ['no-test', /rejected: no test added/], ['vacuous', /rejected: new tests pass on the old code/]]) {
      sh(`git checkout -q --detach ${planted} && git reset -q --hard && git clean -fdq`, repo);
      const branch = `autoloop/selftest-${kind}`;
      const script = path.join(tmp, `agent-${kind}.js`);
      fs.writeFileSync(script, agent(kind, repo));
      const r = sh(`GIT_AUTHOR_NAME=selftest GIT_AUTHOR_EMAIL=selftest@local GIT_COMMITTER_NAME=selftest GIT_COMMITTER_EMAIL=selftest@local ` +
        `"${process.execPath}" playtest/autoloop.js --agent "'${process.execPath}' '${script}'" --max 1 --branch ${branch}`, repo);
      const committed = sh(`git log -1 --format=%s ${branch}`, repo).out.trim();
      const untouched = sh('git rev-parse HEAD; git status --porcelain; git worktree list | wc -l', repo).out.split(/\s+/).join(' ').trim() === `${planted} M js/config.js ?? js/mine.js 1`
        && !/mine|config/.test(sh(`git diff --stat ${planted} ${branch}`, repo).out);
      const stillPlanted = sh(`git show ${branch}:js/game.js`, repo).out.includes(PLANT[1]);
      const ok = expect.test(r.out) && untouched && (kind === 'good' ? committed.startsWith('autoloop: fix') && !stillPlanted : stillPlanted);
      results.push(ok);
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${kind}: ${(r.out.match(/\[autoloop\] (rejected|accepted)[^\n]*/) || [''])[0]} | last commit "${committed}" | untouched=${untouched}`);
      if (!ok) console.log(r.out.split('\n').slice(-15).join('\n'));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const ok = results.length === 3 && results.every(Boolean);
  console.log(ok ? 'AUTOLOOP_SELFTEST_OK 3/3' : `AUTOLOOP_SELFTEST_FAIL ${results.filter(Boolean).length}/3`);
  process.exit(ok ? 0 : 1);
}

main();
