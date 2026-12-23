// The simulation announces what happens through events, so features and
// telemetry can subscribe without editing game.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

test('on/emit delivers payloads and off unsubscribes', () => {
  const g = loadGame();
  const got = g.run(`{
    const seen = [], fn = p => seen.push(p.n);
    on('ping', fn); emit('ping', { n: 1 }); off('ping', fn); emit('ping', { n: 2 });
    seen;
  }`);
  assert.deepEqual([...got], [1]);
});

test('a failing listener does not break the battle or other listeners', () => {
  const g = loadGame();
  const got = g.run(`{
    const seen = [];
    on('ping', () => { throw new Error('bad listener'); });
    on('ping', () => seen.push('second'));
    const original = console.error; console.error = () => {};
    emit('ping', {});
    console.error = original;
    seen;
  }`);
  assert.deepEqual([...got], ['second']);
});

test('battle emits missionStart, fire, damage, destroy, objective and missionEnd', () => {
  const g = loadGame();
  const log = g.run(`{
    const log = {};
    for (const type of ['missionStart', 'fire', 'damage', 'destroy', 'objective', 'missionEnd'])
      on(type, p => (log[type] ??= []).push(p));
    showBriefing();
    phase = 'play';
    const mech = playerUnits()[0], bunker = units.find(u => u.tag === 'bunker');
    damage(bunker, 5, mech);
    fire(mech, bunker, statsOf(mech));
    for (const o of objectives) if (o.primary) for (const u of units) if (u.tag === o.tag) damage(u, 1e6, mech);
    for (let i = 0; i < 120; i++) update(1 / 60);
    log;
  }`);
  assert.equal(log.missionStart?.length, 1, 'missionStart');
  assert.ok(log.fire?.some(p => p.unit.team === 0), 'fire from a player mech');
  const hit = log.damage?.[0];
  assert.ok(hit && hit.amount === 5 && hit.target.type === 'bunker' && hit.source.team === 0, 'damage payload');
  assert.ok(log.destroy?.some(p => p.unit.type === 'bunker'), 'destroy');
  assert.ok(log.objective?.some(p => p.objective.primary && p.objective.status === 'done'), 'objective done');
  assert.deepEqual(Array.from(log.missionEnd ?? [], p => p.won), [true], 'missionEnd won');
});

test('damage events report damage after difficulty', () => {
  const g = loadGame();
  const amount = g.run(`{
    let amount; on('damage', p => amount = p.amount);
    showBriefing(); setOption('difficulty', 'easy');
    damage(playerUnits()[0], 10, null);
    amount;
  }`);
  assert.equal(amount, 10 * 0.25);
});
