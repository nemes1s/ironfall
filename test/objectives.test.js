// Objectives are a registry (OBJECTIVE_TYPES): a new kind is one entry, no engine edits.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const play = (g, seconds) => g.run(`for (let i = 0; i < ${seconds * 60}; i++) update(1 / 60);`);

test('a new objective kind added to OBJECTIVE_TYPES drives a mission', () => {
  const g = loadGame();
  g.run(`
    OBJECTIVE_TYPES.hold = { fields: ['seconds'], check: o => missionTime >= o.seconds ? 'done' : null };
    MISSIONS[0].objectives = [{ primary: true, type: 'hold', seconds: 2, text: 'Hold the landing zone' }];
    showBriefing(); phase = 'play'; units = units.filter(u => u.team === PLAYER);
  `);
  play(g, 1);
  assert.equal(g.run('phase'), 'play');
  play(g, 3);
  assert.equal(g.run('phase'), 'over');
  assert.equal(g.run('campaign.mission'), 1, 'won and advanced');
});

test('reach completes when a mech gets there', () => {
  const g = loadGame();
  const status = g.run(`{
    campaign.mission = 1; showBriefing(); phase = 'play';
    const o = objectives.find(o => o.type === 'reach'), m = playerUnits()[0];
    m.x = (o.at[0] + 0.5) * TILE; m.y = (o.at[1] + 0.5) * TILE;
    updateObjectives(); o.status;
  }`);
  assert.equal(status, 'done');
});

test('noLosses fails on a loss; time fails past its limit; both settle done on a win', () => {
  const g = loadGame();
  assert.equal(g.run(`{
    showBriefing(); phase = 'play';
    damage(playerUnits()[1], 1e6, null); update(1 / 60);
    objectives.find(o => o.type === 'noLosses').status;
  }`), 'failed');
  assert.equal(g.run(`{
    campaign.mission = 2; showBriefing(); phase = 'play';
    missionTime = 601; updateObjectives();
    objectives.find(o => o.type === 'time').status;
  }`), 'failed');
  assert.equal(g.run(`{
    campaign.mission = 2; showBriefing(); phase = 'play';
    for (const o of objectives) if (o.primary) o.status = 'done';
    endMission(true);
    objectives.find(o => o.type === 'time').status;
  }`), 'done');
});

test('destroy objectives count what is left for the HUD', () => {
  const g = loadGame();
  const [total, left] = g.run(`{
    campaign.mission = 1; showBriefing();
    const o = objectives.find(o => o.tag === 'relay');
    damage(units.find(u => u.tag === 'relay'), 1e6, null);
    [o.total, countLeft(o)];
  }`);
  assert.equal(total, 3);
  assert.equal(left, 2);
});
