// Playtest bots must be able to fly a Contract Run from the star map, not only fight
// a briefing the harness opened for them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { Driver } = require('../playtest/driver');
const { PERSONAS } = require('../playtest/bots');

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

// Playtest run-tactician-normal-s1: after four carried wins the hop-4 Ashfall cache
// stalled. The lance stood ~84–144px off the cache, idle, until the 1200s cap.
// A fresh lance on the same board can still finish; the worn tour lance is the repro.
test('tactician recovers the seed-1 hop-4 Ashfall cache after the tour lance is worn', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  g.run(`on('missionStart', () => seedRandom(1 * 7919 + campaign.mission * 31 + 1));`);
  g.run('startRun(1)');
  const d = new Driver(g, { rng: () => 0.5, log() {} });
  const bot = PERSONAS.tactician();
  d.setOption('difficulty', 'normal');
  let cacheTime = 0;
  for (let i = 0; i < 1200 * 30; i++) {
    g.step(1000 / 30);
    if (i % 15) continue;
    const v = d.view();
    if (g.run('campaign.contractsWon') >= 4 && g.run(`currentMission().name`) === 'Ashfall cache' && v.phase === 'play') {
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
    dist: playerUnits().length ? Math.min(...playerUnits().map(u => {
      const at = objectives.find(o => o.type === 'reach')?.at;
      return at ? Math.hypot(u.x - (at[0] + 0.5) * TILE, u.y - (at[1] + 0.5) * TILE) : null;
    })) : null,
  })`);
  assert.ok(got.wins >= 5 || got.reach === 'done',
    `tour lance left the cache ${got.reach} at ${got.dist?.toFixed(0)}px after ${cacheTime.toFixed(0)}s, wins ${got.wins}, ${got.name}, phase ${got.phase}`);
});
