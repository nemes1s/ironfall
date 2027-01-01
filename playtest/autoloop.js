// Unattended find → fix → verify loop. Each round: playtest, take the top bug finding,
// hand it to a coding agent, then accept the change only if every gate holds:
//   1. unit tests + smoke green          2. the finding is gone from its repro job
//   3. a test file changed               4. those tests FAIL on the code before the fix
//   5. playtest (quick, or full with --full) and mutants green
// Accepted fixes are committed one per finding on branch autoloop/<date>; rejected ones
// are reset away. All of it in a git worktree of its own, from the last commit: whoever works
// in this folder meanwhile is left alone, and what they did not commit is not in it.
//   node playtest/autoloop.js --agent claude [--max 5] [--full] [--balance] [--branch name]
//   node playtest/autoloop.js --agent "<shell cmd>"   prompt on stdin, AUTOLOOP_TASK=path
//   node playtest/autoloop.js                         no agent: write the task, stop
// Prints AUTOLOOP_DONE fixed=N rejected=M left=K.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const { root } = require('../test/harness');

const PRESETS = {
  claude: `claude -p --permission-mode acceptEdits --allowedTools "Read" "Edit" "Write" "Grep" "Glob" "Bash(node:*)" "Bash(npm:*)" "Bash(git diff:*)" "Bash(git status:*)"`,
};
const args = process.argv.slice(2);
const flag = n => args.includes('--' + n);
const value = (n, fallback) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : fallback; };
const agentCmd = PRESETS[value('agent', process.env.AUTOLOOP_AGENT)] ?? value('agent', process.env.AUTOLOOP_AGENT);
const MAX = +value('max', 5), OUT = path.join(root, 'playtest', 'out');

const sh = (cmd, opts = {}) => {
  const r = spawnSync('sh', ['-c', cmd], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, ...opts });
  return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
};
const git = cmd => sh('git ' + cmd);
const node = process.execPath;
const log = msg => { const line = `[autoloop] ${msg}`; console.log(line); fs.appendFileSync(path.join(OUT, 'autoloop.log'), line + '\n'); };
const unitTestCmd = 'node tools/unit.js';

const findingKey = f => f.kind + ':' + f.detail.replace(/#\d+/g, '#').replace(/\d+(\.\d+)?/g, 'N');

function playtest() {
  sh(`"${node}" playtest/run.js ${flag('full') ? '' : '--quick'}`);
  const report = JSON.parse(fs.readFileSync(path.join(OUT, 'report.json'), 'utf8'));
  const wanted = f => f.severity === 'bug' || (flag('balance') && f.severity === 'balance');
  const order = { bug: 0, ux: 1, balance: 2 };
  return { report, findings: report.findings.filter(wanted).sort((a, b) => order[a.severity] - order[b.severity] || b.jobs.length - a.jobs.length) };
}

function task(f) {
  const repro = f.jobs[0] ? `npm run playtest -- --job ${f.jobs[0]} --trace` : 'npm run playtest';
  return `You are fixing one finding from the Iron Hunger autoplay playtest. Work in ${root}.
Read AGENTS.md, then .cursor/rules/red-green-refactor.mdc and .cursor/rules/playtest-loop.mdc, and follow them.

Finding: ${f.severity}/${f.kind}: ${f.detail}
Jobs affected: ${f.jobs.length}. Repro: \`${repro}\`
${f.state ? `Exact state when found (rebuild it in a test):\n${JSON.stringify(f.state)}\n` : ''}${f.context?.length ? `Bot log before it:\n${f.context.join('\n')}\n` : ''}
Required, in order:
1. Red: add a test in test/regressions.test.js that fails for this cause. Name the job in a comment.
2. Green: the smallest fix in game code (js/). Do not change bots, invariants or targets to make it pass.
3. \`npm test\` and \`npm run playtest:quick\` green. Add one CHANGELOG.md line (Fix: symptom→mechanism. Rsn: … Gate: …).
Do not commit. If the finding is not a game bug (the bot or oracle is wrong), fix that instead and say why in CHANGELOG.md.
The loop will verify: your new test must fail on the code before your change.`;
}

// Gate 4: the changed test files, run against the pre-change code in a scratch worktree, must fail.
function testsFailBeforeFix(changedTests) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-red-'));
  try {
    if (!git(`worktree add --detach "${dir}" HEAD`).ok) return { ok: false, why: 'could not create worktree' };
    for (const f of changedTests) fs.copyFileSync(path.join(root, f), path.join(dir, f));
    const files = changedTests.filter(f => f.endsWith('.test.js'));
    if (!files.length) return { ok: false, why: 'no *.test.js file changed' };
    const r = sh(`"${node}" --test ${files.join(' ')}`, { cwd: dir });
    return r.ok ? { ok: false, why: 'new tests pass on the old code too, so they do not catch the bug' } : { ok: true };
  } finally {
    git(`worktree remove --force "${dir}"`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function verify(f) {
  const changed = git('status --porcelain').out.split('\n').filter(Boolean).map(l => l.slice(3).trim());
  if (!changed.length) return 'agent changed nothing';
  if (!sh(unitTestCmd).ok) return 'unit tests red';
  if (!sh(`"${node}" test/smoke.js`).ok) return 'smoke red';
  if (f.jobs[0]) {
    sh(`"${node}" playtest/run.js --job ${f.jobs[0]} > "${path.join(OUT, 'repro.json')}"`);
    const again = JSON.parse(fs.readFileSync(path.join(OUT, 'repro.json'), 'utf8'));
    if (again.findings.some(g => findingKey(g) === findingKey(f))) return `finding still present in ${f.jobs[0]}`;
  }
  const tests = changed.filter(p => p.startsWith('test/'));
  if (!tests.length) return 'no test added (red-green-refactor needs a failing test first)';
  const red = testsFailBeforeFix(tests);
  if (!red.ok) return red.why;
  if (!sh(`"${node}" playtest/run.js ${flag('full') ? '' : '--quick'}`).ok) return 'playtest red';
  if (!sh(`"${node}" playtest/mutants.js`).ok) return 'mutants red: an oracle stopped catching its defect';
  return null;
}

// Runs this same loop in a new worktree, then brings the reports back. The commits stay on the branch.
function inOwnWorktree() {
  const branch = value('branch', `autoloop/${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ironfall-autoloop-tree-')), modules = 'server/world/node_modules';
  if (!git(`worktree add -b ${branch} "${dir}" HEAD`).ok) { console.log('AUTOLOOP_BLOCKED: cannot create branch ' + branch); process.exit(2); }
  log(`on branch ${branch} in ${dir}`);
  if (fs.existsSync(path.join(root, modules))) fs.symlinkSync(path.join(root, modules), path.join(dir, modules)); // or the accounts go untested
  process.on('SIGINT', () => {}); // Ctrl-C ends the loop; this one still tidies up
  const r = spawnSync(node, [path.join(dir, 'playtest/autoloop.js'), ...args, '--here'], { cwd: dir, stdio: 'inherit' });
  const there = path.join(dir, 'playtest/out'), told = path.join(there, 'autoloop.log');
  if (fs.existsSync(told)) fs.appendFileSync(path.join(OUT, 'autoloop.log'), fs.readFileSync(told));
  fs.cpSync(there, OUT, { recursive: true, filter: f => f !== told });
  git(`worktree remove --force "${dir}"`);
  process.exit(r.status ?? 1);
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (agentCmd && !flag('here')) return inOwnWorktree();
  let fixed = 0, rejected = 0;
  const tried = new Set();
  for (let round = 1; round <= MAX; round++) {
    const { findings } = playtest();
    const f = findings.find(f => !tried.has(findingKey(f)));
    if (!f) { log('no open findings'); break; }
    tried.add(findingKey(f));
    const prompt = task(f), taskFile = path.join(OUT, 'task.md');
    fs.writeFileSync(taskFile, prompt);
    if (!agentCmd) { log(`task written to ${path.relative(root, taskFile)} (no --agent)`); console.log(`AUTOLOOP_TASK ${f.kind}: ${f.detail}`); process.exit(0); }
    log(`round ${round}: ${f.severity}/${f.kind}: ${f.detail}`);
    const r = spawnSync('sh', ['-c', agentCmd], { cwd: root, input: prompt, encoding: 'utf8', env: { ...process.env, AUTOLOOP_TASK: taskFile }, maxBuffer: 64 << 20 });
    fs.writeFileSync(path.join(OUT, `agent-round${round}.log`), (r.stdout || '') + (r.stderr || ''));
    const why = verify(f);
    if (why) {
      rejected++;
      log(`rejected: ${why}`);
      git('reset --hard HEAD'); git('clean -fd -- js test playtest docs CHANGELOG.md');
      continue;
    }
    git('add -A');
    git(`commit -q -m "autoloop: fix ${f.kind}: ${f.detail.replace(/"/g, "'").slice(0, 60)}"`);
    fixed++;
    log(`accepted and committed: ${git('log -1 --format=%h').out.trim()}`);
  }
  const left = playtest().findings.length;
  console.log(`AUTOLOOP_DONE fixed=${fixed} rejected=${rejected} left=${left}`);
  process.exit(left ? 1 : 0);
}

main();
