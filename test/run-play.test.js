// Playtest bots must be able to fly a Contract Run from the star map, not only fight
// a briefing the harness opened for them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { Driver } = require('../playtest/driver');
const { PERSONAS } = require('../playtest/bots');

const startJob = (g, template, prefer) => {
  for (const seed of [prefer, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 42]) {
    g.run(`on('missionStart', () => seedRandom(${seed} * 7919 + campaign.mission * 31 + 1));`);
    g.run(`startRun(${seed})`);
    const idx = g.run(`campaign.board.findIndex(c => c.template === '${template}')`);
    if (idx >= 0) return { seed, idx };
  }
  return { seed: prefer, idx: -1 };
};

const pressUntil = (persona, pred, steps = 30) => {
  const g = loadGame();
  g.run('startRun(1)');
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS[persona]();
  for (let i = 0; i < steps; i++) {
    if (pred(g, d.view())) return { g, steps: i };
    try { bot.screen(d, d.view()); }
    catch (e) { return { g, steps: i, crash: e.message }; }
  }
  return { g, steps };
};

test('the starting two-mech lance can win the seed-6 Ashfall assault', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  const job = startJob(g, 'assault', 6);
  assert.ok(job.idx >= 0, 'no nearby board offered an assault');
  g.run(`takeContract(campaign.board[${job.idx}].id); showBriefing();`);
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  for (let i = 0; i < 900 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (v.phase === 'play') bot.think(d, v);
    else if (v.phase === 'paused') d.pause();
    else bot.screen(d, v);
    if (g.run(`campaign.contractsWon >= 1 || (phase === 'over' && dialog.innerHTML.includes('Run over'))`)) break;
  }
  assert.ok(g.run('campaign.contractsWon') >= 1,
    `two-mech start lost the assault: phase ${g.run('phase')} bunker ${g.run(`(typeof units !== 'undefined' ? units.filter(u => u.type === 'bunker').map(u => Math.round(u.hp)) : [])`)} hangar ${g.run('(campaign.hangar||[]).map(m => m.type)')}`);
});

test('the starting two-mech lance can win the seed-8 Ashfall assault', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  const job = startJob(g, 'assault', 8);
  assert.ok(job.idx >= 0, 'no nearby board offered an assault');
  g.run(`takeContract(campaign.board[${job.idx}].id); showBriefing();`);
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  for (let i = 0; i < 900 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (v.phase === 'play') bot.think(d, v);
    else if (v.phase === 'paused') d.pause();
    else bot.screen(d, v);
    if (g.run(`campaign.contractsWon >= 1 || (phase === 'over' && dialog.innerHTML.includes('Run over'))`)) break;
  }
  assert.ok(g.run('campaign.contractsWon') >= 1,
    `two-mech start lost the assault: phase ${g.run('phase')} bunker ${g.run(`(typeof units !== 'undefined' ? units.filter(u => u.type === 'bunker').map(u => Math.round(u.hp)) : [])`)} hangar ${g.run('(campaign.hangar||[]).map(m => m.type)')}`);
});

test('the starting two-mech lance can win the seed-1 Ashfall cache', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  const job = startJob(g, 'cache', 1);
  assert.ok(job.idx >= 0, 'no nearby board offered a cache');
  g.run(`takeContract(campaign.board[${job.idx}].id); showBriefing();`);
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  for (let i = 0; i < 900 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (v.phase === 'play') bot.think(d, v);
    else if (v.phase === 'paused') d.pause();
    else bot.screen(d, v);
    if (g.run(`campaign.contractsWon >= 1 || (phase === 'over' && dialog.innerHTML.includes('Run over'))`)) break;
  }
  assert.ok(g.run('campaign.contractsWon') >= 1,
    `two-mech start lost the cache: phase ${g.run('phase')} hangar ${g.run('(campaign.hangar||[]).map(m => m.type)')}`);
});

test('tactician takes a contract from the star map', () => {
  const { g, crash } = pressUntil('tactician', game => game.run('!!campaign.contract'));
  assert.ok(g.run('!!campaign.contract'), crash ? `tactician crashed on the star map: ${crash}` : 'tactician never took a contract from the star map');
});

test('rusher takes a contract from the star map', () => {
  const { g, crash } = pressUntil('rusher', game => game.run('!!campaign.contract'));
  assert.ok(g.run('!!campaign.contract'), crash ? `rusher crashed on the star map: ${crash}` : 'rusher never took a contract from the star map');
});

test('after a contract win the tactician returns to the star map and takes the next job', () => {
  const g = loadGame();
  g.run(`{
    startRun(1);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    for (const o of objectives) if (o.primary) o.status = 'done';
    endMission(true);
  }`);
  assert.equal(g.run('campaign.contractsWon'), 1);
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  let crash = null;
  for (let i = 0; i < 30; i++) {
    if (g.run('!!campaign.contract')) break;
    try { bot.screen(d, d.view()); }
    catch (e) { crash = e.message; break; }
  }
  assert.ok(g.run('!!campaign.contract'), crash ? `tactician crashed after the debrief: ${crash}` : 'tactician never took a second contract after the debrief');
  assert.equal(g.run('campaign.contractsWon'), 1);
});

test('the tactician hires crew on a later hop after visiting the empty pool at the start', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  g.run(`on('missionStart', () => seedRandom(1 * 7919 + campaign.mission * 31 + 1));`);
  g.run('startRun(1)');
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  for (let i = 0; i < 900 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (g.run('campaign.contractsWon') >= 2) break;
    if (g.run(`phase === 'over' && dialog.innerHTML.includes('Run over')`)) break;
    if (v.phase === 'play') bot.think(d, v);
    else if (v.phase === 'paused') d.pause();
    else bot.screen(d, v);
  }
  assert.ok(g.run('campaign.contractsWon') >= 1, 'seed-1 tactician never won the first contract');
  assert.ok(g.run('campaign.crew.length') >= 1,
    `crew stayed empty after ${g.run('campaign.contractsWon')} wins, pool ${g.run('campaign.hirePool.length')}`);
});

test('the tactician buys a heraldry skin with marks once the purse can pay', () => {
  const g = loadGame();
  g.run('startRun(1)');
  g.run('heraldry.marks = 40; showLab();');
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  bot.shopped = true;
  for (let i = 0; i < 12; i++) bot.screen(d, d.view());
  assert.ok(g.run(`heraldry.skins.includes('dusk') || heraldry.holos.length > 1`),
    `heraldry stayed stock, marks ${g.run('heraldry.marks')}, skins ${g.run(`heraldry.skins.join()`)}`);
});

test('after a win the tactician buys a market hull and hires crew through the star map', () => {
  const g = loadGame();
  g.run(`{
    startRun(1);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    bounty = 2000; // enough for a hull whatever this contract pays
    for (const o of objectives) if (o.primary) o.status = 'done';
    endMission(true);
  }`);
  assert.equal(g.run('campaign.contractsWon'), 1);
  const before = g.run(`({ hangar: campaign.hangar.length, crew: campaign.crew.length, stock: campaign.mechStock.length, pool: campaign.hirePool.length })`);
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  let crash = null;
  for (let i = 0; i < 40; i++) {
    if (g.run('!!campaign.contract')) break;
    try { bot.screen(d, d.view()); }
    catch (e) { crash = e.message; break; }
  }
  const after = g.run(`({ hangar: campaign.hangar.length, crew: campaign.crew.length })`);
  assert.ok(g.run('!!campaign.contract'), crash ? `tactician crashed: ${crash}` : 'tactician never took the second contract');
  if (before.stock && before.hangar < g.run('hangarCap()'))
    assert.ok(after.hangar > before.hangar, `hangar stayed ${after.hangar} with ${before.stock} hulls for sale`);
  if (before.pool)
    assert.ok(after.crew > before.crew, `crew stayed ${after.crew} with ${before.pool} hires in the pool`);
});

test('tactician does not stall on a side depot while a primary is still open', () => {
  const { playJob } = require('../playtest/play');
  const r = playJob('run-tactician-normal-s5');
  assert.notEqual(r.outcome, 'timeout',
    `seed-5 tour timed out after ${r.missions.filter(m => m.won).length} wins: ${r.findings.map(f => f.detail).join('; ')}`);
});

// Playtest run-tactician-normal-s1: after four carried wins the hop-4 Ashfall cache
// stalled. The lance stood ~84–144px off the cache, idle, until the 1200s cap.
// A fresh lance on the same board can still finish; the worn tour lance is the repro.
// The board has moved on since, so the tour now ends in a cache fought by the worn lance.
test('tactician recovers the seed-1 hop-4 Ashfall cache after the tour lance is worn', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  g.run(`on('missionStart', () => seedRandom(1 * 7919 + campaign.mission * 31 + 1));`);
  g.run('startRun(1)');
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  let cacheTime = 0, cache = false;
  for (let i = 0; i < 1200 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (!cache && g.run('campaign.contractsWon') >= 4) {
      cache = true;
      g.run(`for (const c of campaign.board) {
        c.template = 'cache';
        c.mission = generateMission({ seed: c.seed, world: c.world, employer: c.employer, enemy: c.enemy, template: 'cache', depth: 4, risk: 'low' });
      }`);
    }
    if (cache && v.phase === 'play') {
      cacheTime = v.time;
      if (cacheTime > 180) break;
    }
    if (g.run('campaign.contractsWon') >= 5) break;
    if (v.phase === 'play') bot.think(d, v);
    else if (v.phase === 'paused') d.pause();
    else bot.screen(d, v);
  }
  const got = g.run(`({
    wins: campaign.contractsWon, name: currentMission()?.name, phase,
    reach: objectives.find(o => o.type === 'reach')?.status,
  })`);
  assert.ok(got.wins >= 5 || (cache && got.reach === 'done'),
    `tour lance left the cache ${got.reach} after ${cacheTime.toFixed(0)}s, wins ${got.wins}, ${got.name}, phase ${got.phase}`);
});
