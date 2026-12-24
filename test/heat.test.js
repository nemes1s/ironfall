// Heat: made by guns, legs, the reactor and thermal hits; flows between linked parts and
// modules; leaks away. Overheated modules stop working; staying overheated burns.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    globalThis.mech = type => playerUnits().find(u => u.type === type);
    globalThis.nodes = u => [...Object.entries(u.body.parts).map(([id, n]) => ['part', id, n]), ...Object.entries(u.body.modules).map(([id, n]) => ['module', id, n])];
    globalThis.energy = u => nodes(u).reduce((sum, [kind, id, n]) => sum + n.heat * heatCapacity(u, kind, id), 0);
    globalThis.quiet = () => { for (const k in HEAT.leak) HEAT.leak[k] = 0; MODULE_ROLES.sink.leak = 0; MODULE_ROLES.reactor.heat = 0; };`);
  return g;
};

test('heat flows between linked nodes without being made or lost', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    quiet();
    const u = mech('bulwark'); u.body.parts.torso.heat = 100; u.body.modules.cannonL.heat = 300;
    const before = energy(u);
    for (let i = 0; i < 600; i++) heatStep(u, 0.05);
    const temps = nodes(u).map(([, , n]) => n.heat);
    JSON.stringify({ before, after: energy(u), spread: Math.max(...temps) - Math.min(...temps) });
  }`));
  assert.ok(Math.abs(got.after - got.before) < 1e-9 * got.before, JSON.stringify(got));
  assert.ok(got.spread < 1, 'linked nodes should even out: spread ' + got.spread);
});

test('heat moves downhill without overshooting at the largest frame step', () => {
  const g = setup();
  const bad = g.run(`{
    quiet();
    const u = mech('hare'), gun = u.body.modules.gunL, arm = u.body.parts.armL;
    gun.heat = 100;
    let bad = 0, last = gun.heat;
    for (let i = 0; i < 200; i++) { heatStep(u, MAX_FRAME_TIME); if (gun.heat < arm.heat - 1e-9 || gun.heat > last + 1e-9) bad++; last = gun.heat; }
    bad;
  }`);
  assert.equal(bad, 0);
});

test('heat leaks away toward ambient', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    MODULE_ROLES.reactor.heat = 0;
    const u = mech('lancer'); for (const [, , n] of nodes(u)) n.heat = 80;
    const start = energy(u);
    for (let i = 0; i < 60 * 20; i++) heatStep(u, 0.05);
    JSON.stringify([start, energy(u)]);
  }`));
  assert.ok(got[1] < got[0] * 0.05, JSON.stringify(got));
});

test('an idle mech settles well below the limit', () => {
  const g = setup();
  const hottest = g.run(`{
    const u = mech('mortar');
    for (let i = 0; i < 20 * 120; i++) heatStep(u, 0.05);
    Math.max(...nodes(u).map(([, , n]) => n.heat)) / HEAT.limit;
  }`);
  assert.ok(hottest > 0 && hottest < 0.5, 'idle heat ' + hottest);
});

test('an overheated module stops working until it cools below the restart point', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    quiet();
    const u = mech('hare'), gun = u.body.modules.gunL, events = [];
    on('overheat', p => events.push(p.node));
    const check = heat => { gun.heat = heat; heatStep(u, 0.001); return [gun.hot, isWorking(u, 'gunL')]; };
    JSON.stringify({ steps: [check(HEAT.limit + 1), check((HEAT.limit + HEAT.restart) / 2), check(HEAT.restart - 1)], events });
  }`));
  assert.deepEqual(got.steps, [[true, false], [true, false], [false, true]]);
  assert.deepEqual(got.events, ['gunL']);
});

test('staying overheated burns the module with thermal damage', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    quiet();
    const u = mech('hare'), gun = u.body.modules.gunL, hits = [];
    on('damage', p => p.target === u && hits.push(p.module + ':' + Object.keys(p.types)));
    const hp = gun.hp;
    for (let i = 0; i < 30; i++) { gun.heat = HEAT.limit * 1.5; heatStep(u, 1 / 30); }
    JSON.stringify({ lost: hp - gun.hp, hits: [...new Set(hits)], heat: gun.heat });
  }`));
  assert.ok(got.lost > 0, 'no burn damage');
  assert.deepEqual(got.hits, ['gunL:thermal']);
});

test('reactor overheat shuts the mech down: no walking, no firing', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('hare'); u.body.modules.reactor.heat = HEAT.limit + 5; heatStep(u, 0.001);
    JSON.stringify([mobility(u), readyWeapons(u).length, u.hp > 0]);
  }`));
  assert.deepEqual(got, [0, 0, true]);
});

test('thermal hits heat what they hit; kinetic hits do not', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('bulwark'), torso = u.body.parts.torso;
    applyHit(u, 'torso', null, 20, { kinetic: 1 }); const kinetic = torso.heat;
    applyHit(u, 'torso', null, 20, WEAPON_DAMAGE.laser);
    JSON.stringify([kinetic, torso.heat]);
  }`));
  assert.equal(got[0], 0);
  assert.ok(got[1] > 0);
});

const SUSTAIN = `globalThis.sustain = (u, seconds) => {
  const foe = units.find(o => o.team !== u.team && o.team !== NEUTRAL);
  units = [u, foe]; foe.hp = 1e9; foe.body = null;
  let peak = 0, shots = 0;
  on('fire', p => p.unit === u && shots++);
  for (let t = 0; t < seconds; t += 1 / 60) {
    u.cooldown -= 1 / 60;
    if (u.cooldown <= 0) fire(u, foe, statsOf(u));
    heatStep(u, 1 / 60);
    peak = Math.max(peak, ...modulesWith(u, 'weapon').map(id => u.body.modules[id].heat));
  }
  return { peak, shots, hp: u.hp, max: statsOf(u).maxHp };
};`;

test('sustained fire holds below the limit: no overheat, no burn, still firing', () => {
  const g = setup();
  const got = JSON.parse(g.run(`${SUSTAIN} JSON.stringify(['hare', 'bulwark', 'lancer', 'raider'].map(t => sustain(mech(t) ?? spawnUnit(t, PLAYER, [600, 600]), 40)));`));
  for (const r of got) {
    assert.ok(r.peak < g.run('HEAT.limit'), 'went hot: ' + JSON.stringify(r));
    assert.equal(r.hp, r.max, 'burned: ' + JSON.stringify(r));
    assert.ok(r.shots > 5, 'stopped firing: ' + JSON.stringify(r));
  }
});

test('heat override fires through the threshold and overheats', () => {
  const g = setup();
  const got = JSON.parse(g.run(`${SUSTAIN} { const u = mech('hare'); u.heatOverride = true; JSON.stringify(sustain(u, 40)); }`));
  assert.ok(got.peak >= g.run('HEAT.limit'), JSON.stringify(got));
});

test('H toggles heat override on the selected player mechs only', () => {
  const g = setup();
  const press = () => g.dispatchWindow('keydown', { key: 'h', target: {}, preventDefault() {} });
  g.run(`selected = new Set([mech('hare').id, mech('bulwark').id, units.find(u => u.team === ENEMY).id]);`);
  press();
  const on = g.run(`JSON.stringify(units.filter(u => u.heatOverride).map(u => u.type))`);
  press();
  const off = g.run(`units.filter(u => u.heatOverride).length`);
  assert.deepEqual(JSON.parse(on).sort(), ['bulwark', 'hare']);
  assert.equal(off, 0);
});

test('cooling upgrade speeds heat loss and leaves reload alone', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const base = upgradedStats('hare');
    campaign.upgrades.hare.cooling = 3;
    const up = upgradedStats('hare');
    const cool = () => { const u = spawnUnit('hare', PLAYER, [600, 600], { stats: upgradedStats('hare') }); u.body.modules.gunL.heat = 90; for (let i = 0; i < 60; i++) heatStep(u, 1 / 30); return u.body.modules.gunL.heat; };
    const fast = cool(); campaign.upgrades.hare.cooling = 0; const slow = cool();
    JSON.stringify({ reload: [base.reload, up.reload], dissipation: [base.dissipation, up.dissipation], heat: [slow, fast] });
  }`));
  assert.equal(got.reload[0], got.reload[1]);
  assert.ok(got.dissipation[1] > got.dissipation[0], JSON.stringify(got));
  assert.ok(got.heat[1] < got.heat[0], JSON.stringify(got));
});

test('firing heats the gun; walking heats the legs', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('hare'), foe = units.find(o => o.team === ENEMY);
    units = [u, foe];
    u.cooldown = 0; fire(u, foe, statsOf(u));
    const gun = Math.max(u.body.modules.gunL.heat, u.body.modules.gunR.heat);
    u.path = [[u.x + 300, u.y]]; for (let i = 0; i < 30; i++) followPath(u, statsOf(u), 1 / 30);
    JSON.stringify([gun, u.body.modules.actL.heat, u.body.modules.actR.heat]);
  }`));
  assert.ok(got.every(h => h > 0), JSON.stringify(got));
});
