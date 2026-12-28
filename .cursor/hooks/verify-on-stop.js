#!/usr/bin/env node
// Stop hook: when an agent finishes, re-run the gates if code changed since the last
// green run; on red, send the agent back with the failing lines (loop_limit in hooks.json).
// Gates: npm test, then the quick playtest. Green state: .cursor/hooks/state/green.json.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '../..');
const stateFile = path.join(__dirname, 'state', 'green.json');
const WATCHED = ['index.html', 'style.css', 'package.json', 'js', 'test', 'playtest'];
const SKIP = new Set(['out', 'node_modules']);

function filesUnder(rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).filter(n => !SKIP.has(n) && !n.startsWith('.')).sort().flatMap(n => filesUnder(path.join(rel, n)));
}
const hashOfTree = () => {
  const h = crypto.createHash('sha1');
  for (const f of WATCHED.flatMap(filesUnder)) h.update(f + '\0').update(fs.readFileSync(path.join(root, f)));
  return h.digest('hex');
};
// Unit tests alone take ~9–13 min (389 tests; loaded runs 655–761s). A 10 min
// cap killed a passing suite and reported timeout as a red gate.
const GATE_MS = 1200000;
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: GATE_MS, env: { ...process.env, FORCE_COLOR: '0' } });
  const out = (r.stdout || '') + (r.stderr || '');
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
  return { ok: r.status === 0 && !timedOut, out, timedOut };
};
// The lines that say what failed, not the whole log.
const decisive = out => out.split('\n').filter(l => /✖|not ok|FAIL|Error|AssertionError|bug\/|expected|actual/.test(l)).slice(0, 25).join('\n');

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
const reply = obj => { process.stdout.write(JSON.stringify(obj)); process.exit(0); };
if (input.status && input.status !== 'completed') reply({});

const hash = hashOfTree();
let green = null;
try { green = JSON.parse(fs.readFileSync(stateFile, 'utf8')).hash; } catch {}
if (hash === green) reply({});

const unitTests = fs.readdirSync(path.join(root, 'test')).filter(f => f.endsWith('.test.js') && f !== 'coop.test.js').map(f => path.join('test', f));
const gates = [['unit tests', ['--test', ...unitTests]], ['coop tests', ['--test', 'test/coop.test.js']], ['smoke', ['test/smoke.js']], ['playtest:quick', ['playtest/run.js', '--quick']]];
for (const [name, args] of gates) {
  const r = run(process.execPath, args);
  if (!r.ok) reply({
    followup_message: `Gate red after your changes: ${name}${r.timedOut ? ` (timed out after ${GATE_MS / 1000}s)` : ''}. Follow .cursor/rules/red-green-refactor.mdc: ` +
      `fix the cause (or the test, if the behaviour change was intended and DESIGN.md says so), re-run \`npm run check\`, then stop.\n\n${r.timedOut ? `timed out after ${GATE_MS / 1000}s` : (decisive(r.out) || r.out.slice(-2000))}`,
  });
}
fs.mkdirSync(path.dirname(stateFile), { recursive: true });
fs.writeFileSync(stateFile, JSON.stringify({ hash, at: new Date().toISOString() }));
reply({});
