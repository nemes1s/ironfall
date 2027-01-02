// Mutation check for the playtest oracles: plants known defects (source patches, files
// untouched) and requires each to be caught by the finding kind meant to catch it, while
// the same jobs unpatched stay clean of that kind. Prints MUTANTS_OK n/n or MUTANTS_FAIL.
//   node playtest/mutants.js [--only <name>] [--workers N]
// New oracle? Add a mutant here that only it catches.
const { runPool, defaultWorkers } = require('./pool');
const { balance } = require('./balance');

const T1 = 'mission-tactician-normal-m1-s1', T2 = 'mission-tactician-easy-m2-s1', T3 = 'mission-tactician-normal-m3-s1';
// Two seeds of every mission: for defects that show in some battles only. Shared, so the clean games are played once.
const NORMAL = [1, 2].flatMap(s => [1, 2, 3].map(m => `mission-tactician-normal-m${m}-s${s}`));
const MUTANTS = [
  { name: 'cooldown goes NaN', expect: 'nan', jobs: [T1],
    patch: { 'js/game.js': [['const wait = stats.reload * slow * (0.9 + random() * 0.2);', 'const wait = stats.reload * slow * (0.9 + random() * 0.2) * NaN;']] } },
  { name: 'player mechs never step', expect: 'stuck', jobs: [T1],
    patch: { 'js/game.js': [['const step = Math.min(', 'const step = u.team === PLAYER ? 0 : Math.min(']] } },
  { name: 'walls do not block movement', expect: 'unwalkable', jobs: ['mission-tactician-easy-m1-s1', 'mission-rusher-easy-m2-s1', 'mission-tactician-hard-m3-s1'],
    patch: { 'js/game.js': [['if (isWalkableAt(nx, ny)) { u.x = nx; u.y = ny; }', 'if (true) { u.x = nx; u.y = ny; }']] } },
  { name: 'crate heal not clamped', expect: 'hp-overflow', jobs: [T2, 'mission-rusher-easy-m1-s1', 'mission-rusher-easy-m2-s1'],
    patch: { 'js/body.js': [['part.hp = Math.min(part.max, part.hp + part.max * share);', 'part.hp = part.hp + part.max * share;'],
      ['m.hp = Math.min(m.max, m.hp + m.max * share);', 'm.hp = m.hp + m.max * share;']] } },
  { name: 'part hp goes below zero', expect: 'body', jobs: [T1, T3],
    patch: { 'js/body.js': [['part.hp = Math.max(0, part.hp - dealt);\n    if (!part.hp)', 'part.hp = part.hp - dealt;\n    if (part.hp <= 0)']] } },
  { name: 'lost arm still fires', expect: 'fired-module', jobs: ['mission-rusher-hard-m1-s1', 'mission-rusher-hard-m1-s2', 'mission-rusher-normal-m2-s2', 'mission-rusher-normal-m2-s3'],
    patch: { 'js/body.js': [[" && u.body.parts[moduleOf(u, moduleId).part].state === 'ok'", '']] } },
  { name: 'overheated module still works', expect: 'fired-module', jobs: ['mission-rusher-easy-m2-s3', 'mission-rusher-easy-m3-s3', 'mission-rusher-easy-m2-s5'],
    patch: { 'js/body.js': [['return m.hp > 0 && !m.hot && ', 'return m.hp > 0 && ']] } },
  { name: 'jammed module fires', expect: 'fired-module', about: 'jammed', jobs: ['mission-rusher-easy-m1-s3', 'mission-rusher-easy-m3-s2', 'mission-rusher-normal-m2-s3'],
    patch: { 'js/body.js': [[' && !(m.jammed > 0)', '']] } },
  { name: 'spread ignores distance', expect: 'hit-rate', about: 'laser far', jobs: NORMAL, // clean, six battles leave mg far at the edge of its band (44%; 49% over 45)
    patch: { 'js/game.js': [['const spread = spreadOf(u, module, offAxis),', 'const spread = spreadOf(u, module, offAxis) * 30 / Math.max(30, distance(u, target)),']] } },
  { name: 'bounce still damages', expect: 'armor', jobs: [T1, T3],
    patch: { 'js/ballistics.js': [["return { outcome: 'bounce', scale: 0 };", "return { outcome: 'bounce', scale: 0.5 };"]] } },
  { name: 'overpenetration duplicates damage', expect: 'damage-conservation', jobs: [T1, T2, T3],
    patch: { 'js/body.js': [['left *= 1 - scale;', '']] } },
  { name: 'fog ignores line of sight', expect: 'perception', jobs: [T1, T3],
    patch: { 'js/sense.js': [['return hasClearPath(a, b, (x, y) => (x === tx && y === ty) || !isRock(x, y));', 'return true;']] } },
  { name: 'ground reading passed off as aerial', expect: 'perception', about: 'from the air', jobs: [T1, T3],
    patch: { 'js/sense.js': [['aerial = drone ? o.id : false;', 'aerial = o.id;']] } },
  { name: 'misses never resolve', expect: 'shot-accounting', jobs: [T1],
    patch: { 'js/game.js': [["emit('impact', { shot: s, unit, at });", "if (unit) emit('impact', { shot: s, unit, at });"]] } },
  { name: 'debris never settles', expect: 'debris', jobs: [T1, T3],
    patch: { 'js/body.js': [['if ((d.age += dt) >= DEBRIS.grace)', 'if ((d.age += dt) >= Infinity)']] } },
  { name: 'missile fuel never burns', expect: 'missile', jobs: [T1, T3],
    patch: { 'js/missiles.js': [['m.fuel -= step;', '']] } },
  { name: 'missile homes without track', expect: 'missile', about: 'contact', jobs: NORMAL,
    patch: { 'js/missiles.js': [["if (guidance === 'laser') return designatorsOf(team)", "if (guidance === 'laser') return true || designatorsOf(team)"]] } },
  { name: 'point defense ignores range', expect: 'point-defense', jobs: [T1, T3],
    patch: { 'js/missiles.js': [['t.team !== u.team && distance(u, t) <= rules.range', 't.team !== u.team']] } },
  { name: 'powers need no recharge', expect: 'power', jobs: [T1, T3],
    patch: { 'js/powers.js': [['u.ultAt = missionTime + ULTIMATE.recharge;', 'u.ultAt = missionTime;']] } },
  { name: 'flares never decoy', expect: 'missile-hit', about: 'ir countered',
    // Few seekers meet flares in any one battle: pinned to six, where flares off hit 19 of 24 (on: 0 of 28).
    jobs: ['mission-tactician-normal-m1-s2', 'mission-tactician-normal-m3-s2', 'mission-tactician-hard-m1-s5', 'mission-tactician-hard-m3-s2', 'mission-rusher-easy-m3-s3', 'mission-rusher-hard-m3-s3'],
    patch: { 'js/missiles.js': [['for (const c of clouds) if (COUNTERMEASURES[c.kind].channel)', "for (const c of clouds) if (c.kind !== 'flare' && COUNTERMEASURES[c.kind].channel)"]] } },
  { name: 'upgrades sold on credit', expect: 'economy', jobs: [T1],
    patch: { 'js/campaign.js': [["if (campaign.credits < upgrade.cost[level]) return 'Not enough credits';", '']] } },
  { name: 'win screen never comes', expect: 'softlock', jobs: [T2],
    patch: { 'js/objectives.js': [['winCountdown = 1.2', 'winCountdown = -1']] } },
  { name: 'deploy leaves the dialog up', expect: 'overlay', jobs: [T1],
    patch: { 'js/campaign.js': [["if (action === 'deploy') { phase = 'play'; overlay.hidden = true;", "if (action === 'deploy') { phase = 'play';"]] } },
  { name: 'battle runs while paused', expect: 'pause', jobs: ['fuzz-monkey-normal-m1-s1', 'fuzz-monkey-normal-m2-s1'],
    patch: { 'js/game.js': [["if (phase !== 'play') return;", "if (phase !== 'play' && phase !== 'paused') return;"]],
      'js/main.js': [["if (phase === 'play') {", "if (phase === 'play' || phase === 'paused') {"]] } },
  { name: 'dead mech stays selected', expect: 'selection', jobs: [T1, T3],
    patch: { 'js/game.js': [['selected.delete(u.id);', '']] } },
  { name: 'click hit-test aims too high', expect: 'misclick', jobs: [T1, T2],
    patch: { 'js/input.js': [['toScreen(u.x, u.y, unitTop(u) * 0.5)', 'toScreen(u.x, u.y, unitTop(u) * 3)']] } },
  { name: 'blocked mech drops its route', expect: 'order-dropped', jobs: ['mission-tactician-easy-m1-s1', 'mission-tactician-normal-m2-s1', 'mission-tactician-hard-m3-s1', 'mission-tactician-normal-m3-s2'],
    patch: { 'js/game.js': [['else if (!plannedHere) { u.plannedAt = [u.x, u.y]; u.path = findPath(u.x, u.y, ...u.path.at(-1)); }', 'else if (!plannedHere) u.path = [];']] } },
  { name: 'loot crate is null', expect: 'crash', jobs: [T1],
    patch: { 'js/game.js': [['crates.push({ x: u.x, y: u.y })', 'crates.push(null)']] } },
  { name: 'damage event loses its target', expect: 'listener-error', jobs: [T1],
    patch: { 'js/game.js': [["emit('damage', { target,", "emit('damage', {"]] } },
  { name: 'patrols use unseeded random', expect: 'nondeterminism', jobs: [T1],
    patch: { 'js/game.js': [['u.wanderTimer = 3 + random() * 4;', 'u.wanderTimer = 3 + Math.random() * 4;']] } },
  { name: 'lancer hits ten times harder', expect: 'damage-share', about: 'lancer', jobs: [T1, 'mission-tactician-normal-m2-s1', T3],
    patch: { 'js/config.js': [['damage: 34,', 'damage: 340,']] } },
  { name: 'hare deploys a medium cannon', expect: 'illegal-fit', jobs: [T1],
    patch: { 'js/salvage.js': [["return sameFit(fit, stockFit(type)) ? undefined : fit;", "return type === 'hare' ? { ...stockFit('hare'), gunL: 'bulwarkCannon' } : (sameFit(fit, stockFit(type)) ? undefined : fit);"]] } },
  { name: 'shot-out modules still salvage', expect: 'salvage', jobs: ['mission-tactician-easy-m1-s1'],
    patch: { 'js/salvage.js': [['if (m.hp <= 0) { lost.push(item); continue; }', 'if (false && m.hp <= 0) { lost.push(item); continue; }']] } },
  { name: 'salvage ignores the pick limit', expect: 'salvage', about: 'limit', jobs: ['mission-tactician-easy-m1-s1'],
    patch: { 'js/scrap.js': [['if (i < haul.limit) {', 'if (true) {']] } },
  { name: 'free cores offered as salvage', expect: 'salvage', about: 'offered', jobs: ['mission-tactician-easy-m1-s1'],
    patch: { 'js/scrap.js': [['if (isScrap(item, condition)) { haul.junk += scrap; continue; }', '']] } },
  { name: 'hangar ignores ship cap', expect: 'hangar-overflow', jobs: ['run-tactician-normal-s1'],
    patch: { 'js/lance.js': [['const hangarCap = () => SHIPS[campaign.ship?.hull]?.hangar ?? LANCE_CAP;', 'const hangarCap = () => 99;']] } },
  { name: 'upkeep never charged', expect: 'unpaid-upkeep', jobs: ['run-tactician-normal-s1'],
    patch: { 'js/crew.js': [['function settleCrewUpkeep() {\n  if (mode !== \'run\' || !campaign.crew) return;', 'function settleCrewUpkeep() {\n  return;\n  if (mode !== \'run\' || !campaign.crew) return;']] } },
  { name: 'talk overlay has no portrait', expect: 'portrait', jobs: ['run-tactician-normal-s1'],
    patch: { 'js/talk.js': [['return `<img class="talk-portrait" src="${portraitSrc(id)}" alt="${FACTIONS[id]?.name ?? id}" width="280" height="380">`;', 'return `<div class="talk-empty"></div>`;']] } },
  { name: 'heraldry spends credits', expect: 'heraldry-credits', jobs: ['run-tactician-normal-s1'],
    patch: { 'js/heraldry.js': [['  heraldry.marks -= row.price;\n  owned.push(id);', '  heraldry.marks -= row.price;\n  if (typeof campaign !== \'undefined\' && campaign) campaign.credits -= row.price;\n  owned.push(id);']] } },
];

// Findings a set of jobs produces, balance included; nondeterminism by playing each twice.
async function findingsOf(jobs, patch, workers) {
  const twice = jobs.flatMap(id => [{ id, opts: { patch } }, { id, opts: { patch } }]);
  const results = await runPool(twice, workers, { progress: false });
  const first = results.filter((_, i) => i % 2 === 0);
  const found = first.flatMap(r => r.findings);
  results.forEach((r, i) => { if (i % 2 && r.hash !== results[i - 1].hash) found.push({ kind: 'nondeterminism', detail: r.id }); });
  found.push(...balance(first.filter(r => r.job)).findings);
  return { found, crash: first.find(r => !r.job)?.findings[0]?.detail };
}
const shows = (run, m) => run.found.some(f => f.kind === m.expect && (!m.about || f.detail.includes(m.about)));

async function main() {
  const args = process.argv.slice(2), arg = n => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : null; };
  const workers = +(arg('workers') ?? defaultWorkers());
  const mutants = MUTANTS.filter(m => !arg('only') || m.name.includes(arg('only')));
  const baseline = new Map();
  let caught = 0;
  for (const m of mutants) {
    const key = m.jobs.join(',');
    if (!baseline.has(key)) baseline.set(key, await findingsOf(m.jobs, undefined, workers));
    const clean = baseline.get(key), mutated = await findingsOf(m.jobs, m.patch, workers);
    const ok = shows(mutated, m) && !shows(clean, m);
    if (ok) caught++;
    const why = ok ? '' : mutated.crash ? ` (mutant failed to load: ${mutated.crash.split('\n')[0]})`
      : shows(clean, m) ? ` (baseline already shows ${m.expect})` : ` (saw: ${[...new Set(mutated.found.map(f => f.kind))].join(', ') || 'nothing'})`;
    console.log(`${ok ? 'caught' : 'MISSED'}  ${m.name} → ${m.expect}${why}`);
  }
  const verdict = caught === mutants.length ? 'MUTANTS_OK' : 'MUTANTS_FAIL';
  console.log(`${verdict} ${caught}/${mutants.length}`);
  process.exit(caught === mutants.length ? 0 : 1);
}

main();
