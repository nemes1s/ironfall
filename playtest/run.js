// Autoplay playtest: runs a matrix of jobs (see play.js) in parallel, checks bugs and
// balance, writes playtest/out/report.{json,md}, prints PLAYTEST_OK or PLAYTEST_FAIL.
//   node playtest/run.js                 full matrix
//   node playtest/run.js --quick         one seed, normal difficulty, bugs only (~1 min)
//   node playtest/run.js --job <id> [--trace]   replay one job
//   --strict  balance/ux findings fail too    --seeds N   --workers N   --only <text>
const fs = require('fs'), path = require('path');
const { playJob, jobId } = require('./play');
const { runPool, defaultWorkers } = require('./pool');
const { balance, median, mean, pct, MISSION_COUNT } = require('./balance');
const { severityOf } = require('./invariants');
const { root } = require('../test/harness');

const args = process.argv.slice(2);
const flag = name => args.includes('--' + name);
const value = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const OUT = path.join(__dirname, 'out');

function matrix({ quick, seeds }) {
  const jobs = [], range = n => Array.from({ length: n }, (_, i) => i);
  const difficulties = quick ? ['normal'] : ['easy', 'normal', 'hard'];
  for (const difficulty of difficulties) for (const persona of ['tactician', 'rusher'])
    for (const mission of range(MISSION_COUNT)) for (const seed of range(seeds)) jobs.push({ mode: 'mission', persona, difficulty, mission, seed: seed + 1 });
  for (const difficulty of difficulties) for (const persona of ['tactician', 'refitter'])
    for (const seed of range(quick ? 1 : 2)) jobs.push({ mode: 'campaign', persona, difficulty, mission: 0, seed: seed + 1 });
  for (const mission of range(MISSION_COUNT)) for (const seed of range(quick ? 1 : 3)) jobs.push({ mode: 'fuzz', persona: 'monkey', difficulty: 'normal', mission, seed: seed + 1 });
  for (const seed of range(quick ? 1 : 2)) jobs.push({ mode: 'run', persona: 'tactician', difficulty: 'normal', mission: 0, seed: seed + 1 });
  return jobs.map(j => ({ ...j, id: jobId(j) }));
}

// ---- Report ----------------------------------------------------------------------

function group(results) {
  const byKey = new Map();
  for (const r of results) for (const f of r.findings) {
    const key = f.kind + ':' + f.detail.replace(/#\d+/g, '#').replace(/\d+(\.\d+)?/g, 'N').slice(0, 120);
    const g = byKey.get(key) ?? { kind: f.kind, severity: f.severity ?? severityOf(f.kind), detail: f.detail, jobs: [], t: f.t, context: f.context, state: f.state };
    g.jobs.push(r.id);
    byKey.set(key, g);
  }
  return [...byKey.values()];
}

function markdown(report) {
  const lines = [`# Playtest ${report.when} ${report.rev}`, '', `${report.jobs} jobs · ${report.quick ? 'quick' : 'full'} · ${report.verdict}`, ''];
  const order = { bug: 0, ux: 1, balance: 2 };
  const findings = [...report.findings].sort((a, b) => order[a.severity] - order[b.severity] || b.jobs.length - a.jobs.length);
  lines.push('## Findings', findings.length ? '' : 'none');
  for (const f of findings)
    lines.push(`- **${f.severity}/${f.kind}** ${f.detail}${f.jobs.length ? ` — ${f.jobs.length} job(s), repro: \`npm run playtest -- --job ${f.jobs[0]} --trace\`` : ''}`);
  lines.push('', '## Win rate (persona · difficulty · mission: wins/runs, median s, mean mechs lost)', '', '| persona | diff | M1 | M2 | M3 |', '|---|---|---|---|---|');
  const rows = {};
  for (const [key, runs] of Object.entries(report.balance.cells)) {
    const [persona, diff, mission] = key.split('|');
    (rows[persona + '|' + diff] ??= {})[mission] = `${runs.filter(r => r.won).length}/${runs.length} ${Math.round(median(runs.filter(r => r.won).map(r => r.time))) || '-'}s ${mean(runs.map(r => r.lost)).toFixed(1)}`;
  }
  for (const [key, m] of Object.entries(rows)) lines.push(`| ${key.replace('|', ' | ')} | ${m[1] ?? ''} | ${m[2] ?? ''} | ${m[3] ?? ''} |`);
  const dmg = report.balance.damage, total = Object.values(dmg).reduce((a, b) => a + b, 0);
  lines.push('', 'Tactician damage share: ' + Object.entries(dmg).map(([t, n]) => `${t} ${pct(n / total)}`).join(' · '));
  lines.push('', 'Tactician hit rate near/far: ' + Object.entries(report.balance.hits ?? {}).map(([w, b]) =>
    `${w} ${['near', 'far'].map(k => b[k] ? `${pct(b[k][0] / b[k][1])} (${b[k][1]})` : '-').join(' / ')}`).join(' · ') +
    ` · friendly fire ${pct(report.balance.friendly ?? 0)}`);
  lines.push('', 'Enemy seeker hits: ' + Object.entries(report.balance.seekers ?? {}).map(([k, [h, n]]) => `${k} ${n ? pct(h / n) : '-'} of ${n}`).join(' · '));
  lines.push('', 'Campaigns: ' + report.campaigns.map(c => `${c.id} ${c.outcome}`).join(' · '));
  if (report.runs?.length) lines.push('Runs: ' + report.runs.map(c => `${c.id} ${c.outcome} ${c.wins}/${c.battles}`).join(' · '));
  return lines.join('\n') + '\n';
}

async function main() {
  if (value('job')) {
    const r = playJob(value('job'), { trace: flag('trace') });
    console.log(JSON.stringify({ id: r.id, outcome: r.outcome, seconds: r.seconds, stats: r.stats, hash: r.hash,
      missions: r.missions.map(m => ({ mission: m.mission, won: m.won, time: Math.round(m.time), losses: m.losses, kills: m.kills, objectives: m.objectives })),
      findings: r.findings }, null, 2));
    process.exit(r.findings.some(f => f.severity === 'bug') ? 1 : 0);
  }
  const quick = flag('quick'), strict = flag('strict');
  const seeds = +value('seeds', quick ? 1 : 5), workers = +value('workers', defaultWorkers());
  let jobs = matrix({ quick, seeds });
  if (value('only')) jobs = jobs.filter(j => j.id.includes(value('only')));
  const started = Date.now();
  const results = await runPool(jobs.map(j => ({ id: j.id })), workers);

  // Determinism: the same job twice must play out identically.
  const twins = [results.find(r => r.job.persona === 'tactician'), results.find(r => r.job.persona === 'monkey')].filter(Boolean);
  const again = await runPool(twins.map(r => ({ id: r.id })), workers);
  twins.forEach((r, i) => {
    if (again[i].hash !== r.hash) r.findings.push({ kind: 'nondeterminism', severity: 'bug', detail: `same job, different result (${r.hash} vs ${again[i].hash})`, t: 0, context: [] });
  });

  const bal = quick ? { findings: [], cells: {}, damage: {} } : balance(results);
  if (quick) Object.assign(bal, (({ cells, damage, hits, seekers, friendly }) => ({ cells, damage, hits, seekers, friendly }))(balance(results)));
  const findings = [...group(results), ...bal.findings];
  const fails = findings.filter(f => f.severity === 'bug' || (strict && f.severity !== 'bug'));
  let rev = '';
  try { rev = require('child_process').execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch {}
  const report = {
    when: new Date().toISOString().slice(0, 16), rev, quick, strict, jobs: results.length, seconds: Math.round((Date.now() - started) / 1000),
    verdict: fails.length ? `PLAYTEST_FAIL bugs=${findings.filter(f => f.severity === 'bug').length}` : 'PLAYTEST_OK',
    findings, balance: { cells: bal.cells, damage: bal.damage, hits: bal.hits, seekers: bal.seekers, friendly: bal.friendly },
    campaigns: results.filter(r => r.job.mode === 'campaign').map(r => ({ id: r.id, outcome: r.outcome, missions: r.missions.map(m => `${m.mission}:${m.won ? 'W' : 'L'}`) })),
    runs: results.filter(r => r.job.mode === 'run').map(r => ({ id: r.id, outcome: r.outcome, wins: r.missions.filter(m => m.won).length, battles: r.missions.length })),
    results: results.map(r => ({ id: r.id, outcome: r.outcome, seconds: r.seconds, hash: r.hash, stats: r.stats,
      missions: r.missions.map(({ mission, won, time, losses, kills, dealt, objectives }) => ({ mission, won, time: Math.round(time), losses, kills, dealt, objectives })) })),
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(OUT, 'report.md'), markdown(report));
  console.log(markdown(report).split('## Win rate')[0].trim());
  console.log(`\n${report.verdict} (${report.jobs} jobs, ${report.seconds}s) → playtest/out/report.md`);
  process.exit(fails.length ? 1 : 0);
}

main();
