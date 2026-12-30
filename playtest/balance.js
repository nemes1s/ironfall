// Balance analysis over playtest results, against the bands in targets.js.
// Returns { findings, cells, damage }; findings have severity 'balance'.
const TARGETS = require('./targets');

const MISSION_COUNT = 3;
const rate = list => list.length ? list.filter(Boolean).length / list.length : NaN;
const median = list => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN;
const pct = x => Number.isFinite(x) ? Math.round(x * 100) + '%' : '-';
const outside = (x, [lo, hi]) => Number.isFinite(x) && (x < lo || x > hi);

function balance(results) {
  const missionRuns = results.filter(r => r.job.mode === 'mission' && ['won', 'lost', 'timeout'].includes(r.outcome));
  const findings = [], cells = {};
  const flag = (kind, detail, jobs) => findings.push({ kind, severity: 'balance', detail, jobs });
  const pick = (persona, difficulty, mission) => missionRuns.filter(r => r.job.persona === persona && r.job.difficulty === difficulty && (mission === undefined || r.job.mission === mission));

  for (const r of missionRuns) {
    const key = `${r.job.persona}|${r.job.difficulty}|${r.job.mission + 1}`, m = r.missions.at(-1);
    (cells[key] ??= []).push({ won: r.outcome === 'won', time: m?.time ?? 0, lost: m ? m.losses.length : 4 });
  }
  const winRate = (p, d) => rate(pick(p, d).map(r => r.outcome === 'won'));
  for (const [persona, bands] of Object.entries(TARGETS.winRate)) for (const [difficulty, band] of Object.entries(bands)) {
    const runs = pick(persona, difficulty), w = winRate(persona, difficulty);
    if (runs.length >= 3 && outside(w, band)) flag('win-rate', `${persona} ${difficulty}: wins ${pct(w)}, target ${pct(band[0])}–${pct(band[1])}`, runs.map(r => r.id));
  }
  const runRuns = results.filter(r => r.job.mode === 'run' && r.job.persona === 'tactician');
  for (const [difficulty, band] of Object.entries(TARGETS.runWin?.tactician ?? {})) {
    const runs = runRuns.filter(r => r.job.difficulty === difficulty);
    const w = rate(runs.map(r => r.outcome === 'survived' || r.outcome === 'won'));
    if (runs.length >= 2 && outside(w, band)) flag('run-win', `tactician ${difficulty} run: still going after 8 ${pct(w)}, target ${pct(band[0])}–${pct(band[1])}`, runs.map(r => r.id));
  }
  if (runRuns.length >= 2) {
    const wins = mean(runRuns.map(r => r.missions.filter(m => m.won).length));
    if (outside(wins, TARGETS.runWins)) flag('run-wins', `tactician run: mean ${wins.toFixed(1)} contracts, target ${TARGETS.runWins.join('–')}`, runRuns.map(r => r.id));
    const band = (kind, what, list, min, range) => {
      const x = rate(list);
      if (list.length >= min && outside(x, range)) flag(kind, `tactician run: ${what} ${pct(x)} of ${list.length}, target ${pct(range[0])}–${pct(range[1])}`, runRuns.map(r => r.id));
    };
    const fought = runRuns.flatMap(r => r.missions);
    band('run-early', 'wiped before 4 wins', runRuns.map(r => r.outcome === 'lost' && r.missions.filter(m => m.won).length < 4), 3, TARGETS.runEarlyWipes);
    band('run-time-bonus', 'time bonus earned', fought.filter(m => m.won).flatMap(m => Object.entries(m.objectives || {})
      .filter(([text]) => text.startsWith('Win within')).map(([, s]) => s === 'done')), 5, TARGETS.runTimeBonus);
    band('run-hare', 'Hare share of losses', fought.flatMap(m => m.losses || []).map(t => t === 'hare'), 8, TARGETS.runHareLosses);
  }
  const campaignRuns = results.filter(r => r.job.mode === 'campaign' && r.job.persona === 'tactician');
  for (const [difficulty, band] of Object.entries(TARGETS.campaignWin.tactician)) {
    const runs = campaignRuns.filter(r => r.job.difficulty === difficulty);
    const w = rate(runs.map(r => r.outcome === 'won'));
    if (runs.length >= 2 && outside(w, band)) flag('campaign-win', `tactician ${difficulty} campaign: wins ${pct(w)}, target ${pct(band[0])}–${pct(band[1])}`, runs.map(r => r.id));
  }
  const tn = winRate('tactician', 'normal'), rn = winRate('rusher', 'normal');
  if (Number.isFinite(tn) && Number.isFinite(rn) && tn - rn < TARGETS.skillGap) flag('skill-gap', `tactician ${pct(tn)} vs rusher ${pct(rn)} on normal: skill matters too little`, []);
  const [te, th] = [winRate('tactician', 'easy'), winRate('tactician', 'hard')];
  if ([te, tn, th].every(Number.isFinite) && !(te >= tn + TARGETS.difficultyStep && tn >= th + TARGETS.difficultyStep))
    flag('difficulty-order', `tactician wins easy ${pct(te)}, normal ${pct(tn)}, hard ${pct(th)}: levels too close or out of order`, []);

  for (let mission = 0; mission < MISSION_COUNT; mission++) {
    const runs = pick('tactician', 'normal', mission), wins = runs.filter(r => r.outcome === 'won');
    if (wins.length < 2) continue;
    const name = wins[0].missions.at(-1).mission;
    const t = median(wins.map(r => r.missions.at(-1).time)), lost = mean(wins.map(r => r.missions.at(-1).losses.length));
    if (outside(t, TARGETS.winSeconds)) flag('win-time', `${name}: median win ${Math.round(t)}s, target ${TARGETS.winSeconds.join('–')}s`, wins.map(r => r.id));
    if (outside(lost, TARGETS.losses)) flag('losses', `${name}: tactician loses ${lost.toFixed(1)} mechs per win on normal, target ${TARGETS.losses.join('–')}`, wins.map(r => r.id));
  }
  const dealt = {};
  for (const r of results.filter(r => r.job.persona === 'tactician')) for (const m of r.missions) for (const [type, n] of Object.entries(m.dealt)) dealt[type] = (dealt[type] || 0) + n;
  const total = Object.values(dealt).reduce((a, b) => a + b, 0);
  for (const [type, n] of Object.entries(dealt))
    if (total && outside(n / total, TARGETS.damageShare)) flag('damage-share', `${type} dealt ${pct(n / total)} of the lance's damage, target ${pct(TARGETS.damageShare[0])}–${pct(TARGETS.damageShare[1])}`, []);
  // Tactician, all runs: player hit rate per weapon near and far; damage the lance did to itself.
  const hits = {};
  let friendly = 0;
  for (const r of results.filter(r => r.job.persona === 'tactician')) for (const m of r.missions) {
    for (const [w, buckets] of Object.entries(m.hits ?? {})) for (const [k, [h, n]] of Object.entries(buckets)) {
      const c = ((hits[w] ??= {})[k] ??= [0, 0]); c[0] += h; c[1] += n;
    }
    friendly += m.friendly ?? 0;
  }
  for (const [w, bands] of Object.entries(TARGETS.hitRate)) for (const [k, band] of Object.entries(bands)) {
    const [h, n] = hits[w]?.[k] ?? [0, 0];
    if (n >= 30 && outside(h / n, band)) flag('hit-rate', `${w} ${k}: ${pct(h / n)} of ${n} rounds hit their target, target ${pct(band[0])}–${pct(band[1])}`, []);
  }
  if (total + friendly > 0 && friendly / (total + friendly) > TARGETS.friendlyFire)
    flag('friendly-fire', `lance hit itself for ${pct(friendly / (total + friendly))} of its damage, target ≤ ${pct(TARGETS.friendlyFire)}`, []);
  // Tactician and monkey alike: enemy seekers against mechs with and without an answer.
  const seekers = {};
  for (const r of results) for (const m of r.missions) for (const [k, [h, n]] of Object.entries(m.missiles ?? {})) {
    const t = (seekers[k] ??= [0, 0]); t[0] += h; t[1] += n;
  }
  for (const [key, [h, n]] of Object.entries(seekers)) {
    const [guidance, kind] = key.split(' '), band = TARGETS.missileHit[kind]; // e.g. 'ir countered'
    if (band && n >= 10 && outside(h / n, band)) flag('missile-hit', `${key}: ${pct(h / n)} of ${n} enemy ${guidance} seekers hit, target ${pct(band[0])}–${pct(band[1])}`, []);
  }
  const side = {};
  for (const r of results.filter(r => r.job.persona === 'tactician')) for (const m of r.missions.filter(m => m.won))
    for (const [text, status] of Object.entries(m.objectives)) (side[m.mission + ': ' + text] ??= []).push(status === 'done');
  for (const [text, list] of Object.entries(side))
    if (list.length >= 3 && rate(list) < TARGETS.sideObjectiveRate && !text.includes('command bunker') && !text.includes('relay towers'))
      flag('side-objective', `"${text}" done in ${pct(rate(list))} of tactician wins: too hard to be worth trying`, []);
  return { findings, cells, damage: dealt, hits, seekers, friendly: total + friendly ? friendly / (total + friendly) : 0 };
}

module.exports = { balance, median, mean, pct, MISSION_COUNT };
