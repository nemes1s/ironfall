// Mech bodies: parts and modules with their own hp and resistances, hit by side.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// A fresh briefing; `mech(type)` is that player or enemy mech, alone on the field, facing east.
const setup = (mission = 0) => {
  const g = loadGame();
  g.run(`campaign.mission = ${mission}; showBriefing(); phase = 'play'; overlay.hidden = true; seedRandom(987654321); // not the spawns' stream
    globalThis.mech = type => { const u = units.find(o => o.type === type); u.torso = u.heading = 0; return u; };`);
  return g;
};

test('mechs get a body of parts and modules; other units keep one hp pool', () => {
  const g = setup(1);
  const got = JSON.parse(g.run(`JSON.stringify(units.map(u => [u.type, statsOf(u).kind, !!u.body]))`));
  for (const [type, kind, hasBody] of got) assert.equal(hasBody, kind === 'mech', type);
  const full = g.run(`playerUnits().every(u => u.hp === statsOf(u).maxHp)`);
  assert.ok(full, 'a fresh mech is at full health');
});

test('the side hit follows the attacker bearing relative to the torso', () => {
  const g = setup();
  const sides = g.run(`{
    const u = mech('bulwark'), at = (dx, dy) => sideOf(u, { x: u.x + dx, y: u.y + dy });
    const out = [at(100, 0), at(0, 100), at(-100, 0), at(0, -100)];
    u.torso = PI / 2; out.push(at(0, 100), at(-100, 0));
    out.join(' ');
  }`);
  // Torso frame: x forward, y to the left.
  assert.equal(sides, 'front left rear right front left');
});

test('a shot from the left never lands on the right arm or leg', () => {
  const g = setup();
  const hits = JSON.parse(g.run(`{
    seedRandom(7);
    const u = mech('bulwark'), counts = {};
    for (let i = 0; i < 400; i++) { const p = pickPart(u, 'left'); counts[p] = (counts[p] || 0) + 1; }
    JSON.stringify(counts);
  }`));
  assert.equal(hits.armR, undefined);
  assert.equal(hits.legR, undefined);
  assert.ok(hits.torso && hits.armL && hits.legL, JSON.stringify(hits));
});

test('the same seed lands the same hits', () => {
  const run = () => {
    const g = setup();
    return g.run(`{
      seedRandom(99);
      const u = mech('hare'), log = [];
      on('damage', p => log.push(p.part + '/' + (p.module || '-')));
      for (let i = 0; i < 30; i++) damage(u, 1, null, { types: WEAPON_DAMAGE.laser, from: { x: u.x + 50, y: u.y + 20 } });
      log.join(' ');
    }`);
  };
  assert.equal(run(), run());
});

test('resistances cut damage per type; negative resistance is a weakness', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('bulwark'), torso = u.body.parts.torso, r = BODIES.bulwark.parts.torso.resist;
    const before = torso.hp;
    applyHit(u, 'torso', null, 100, { kinetic: 0.5, thermal: 0.5 });
    const reactor = u.body.modules.reactor, rBefore = reactor.hp;
    applyHit(u, 'torso', 'reactor', 10, { em: 1 });
    JSON.stringify({ part: before - torso.hp, want: 50 * (1 - r.kinetic) + 50 * (1 - r.thermal),
      module: rBefore - reactor.hp, moduleWant: 10 * (1 - MODULE_RESIST.em) });
  }`));
  assert.ok(Math.abs(got.part - got.want) < 1e-9, JSON.stringify(got));
  assert.ok(Math.abs(got.module - got.moduleWant) < 1e-9, JSON.stringify(got));
  assert.ok(got.moduleWant > 10, 'modules are weak to EM');
});

test('hp mirrors the weaker of torso and reactor', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('lancer'), max = statsOf(u).maxHp, b = u.body;
    b.parts.torso.hp = b.parts.torso.max * 0.5; b.modules.reactor.hp = b.modules.reactor.max * 0.8; syncHp(u);
    const a = u.hp / max;
    b.parts.armL.hp = 0; syncHp(u);
    JSON.stringify([a, u.hp / max]);
  }`));
  assert.deepEqual(got, [0.5, 0.5]);
});

test('destroying an arm leaves the mech alive; the torso or the reactor kills it', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const lost = [], dead = [];
    on('partLost', p => lost.push(p.unit.type + ':' + p.part));
    on('destroy', p => dead.push(p.unit.type));
    const a = mech('hare'), b = mech('bulwark'), c = mech('lancer');
    const arm = a.body.parts.armL, exact = arm.hp / (1 - BODIES.hare.parts.armL.resist.kinetic);
    applyHit(a, 'armL', null, exact, { kinetic: 1 }); damage(a, 0, null);
    const armOnly = [a.hp > 0, arm.state, arm.hp];
    applyHit(b, 'torso', null, 1e5, { kinetic: 1 }); damage(b, 0, null);
    applyHit(c, 'torso', 'reactor', c.body.modules.reactor.hp / (1 - MODULE_RESIST.em), { em: 1 }); damage(c, 0, null);
    JSON.stringify({ armOnly, lost, dead, b: b.hp, c: c.hp, ctorso: c.body.parts.torso.state });
  }`));
  assert.deepEqual(got.armOnly, [true, 'destroyed', 0]);
  assert.ok(got.lost.includes('hare:armL'));
  assert.deepEqual(got.dead.sort(), ['bulwark', 'lancer']);
  assert.equal(got.b, 0);
  assert.equal(got.c, 0, 'reactor loss kills');
  assert.equal(got.ctorso, 'ok', 'the torso itself was still standing');
});

test('damage to a destroyed part carries on to its parent', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = mech('bulwark'), b = u.body;
    applyHit(u, 'armR', null, b.parts.armR.hp / (1 - BODIES.bulwark.parts.armR.resist.kinetic), { kinetic: 1 });
    const before = b.parts.torso.hp;
    applyHit(u, 'armR', null, 10, { kinetic: 1 });
    JSON.stringify([b.parts.armR.state, before - b.parts.torso.hp]);
  }`));
  assert.equal(got[0], 'destroyed');
  assert.ok(got[1] > 0, 'torso took the hit');
});

// ---- Modules --------------------------------------------------------------------

// Kills one node with exactly enough damage, so nothing spills over.
const KILL = `globalThis.kill = (u, part, module) => {
  const n = module ? u.body.modules[module] : u.body.parts[part];
  const r = module ? (BODIES[u.type].modules[module].resist ?? MODULE_RESIST) : BODIES[u.type].parts[part].resist;
  applyHit(u, part, module || null, n.hp / (1 - r.kinetic), { kinetic: 1 }); syncHp(u);
};`;

test('a module can be lost while its part stands', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const lost = []; on('moduleLost', p => lost.push(p.module));
    const u = mech('hare'); kill(u, 'armL', 'gunL');
    JSON.stringify([u.body.modules.gunL.hp, u.body.parts.armL.state, isWorking(u, 'gunL'), lost]);
  }`));
  assert.deepEqual(got, [0, 'ok', false, ['gunL']]);
});

test('losing a part loses its weapon: the other gun fires, half as often', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const u = mech('hare'), foe = units.find(o => o.team === ENEMY), fired = [];
    on('fire', p => p.unit === u && fired.push(p.module));
    const shoot = () => { for (const m of Object.values(u.body.modules)) m.heat = 0; u.cooldown = 0; fire(u, foe, statsOf(u)); return u.cooldown; };
    const full = [];
    for (let i = 0; i < 4; i++) full.push(shoot());
    kill(u, 'armL');
    const cut = [];
    for (let i = 0; i < 4; i++) cut.push(shoot());
    JSON.stringify({ fired, working: isWorking(u, 'gunL'), full, cut, reload: statsOf(u).reload, alive: u.hp > 0 });
  }`));
  assert.deepEqual(got.fired, ['gunR', 'gunL', 'gunR', 'gunL', 'gunR', 'gunR', 'gunR', 'gunR']);
  assert.equal(got.working, false);
  assert.ok(got.alive);
  assert.ok(got.full.every(c => c <= got.reload * 1.1 + 1e-9), 'full rate: ' + got.full);
  assert.ok(got.cut.every(c => c >= got.reload * 2 * 0.9 - 1e-9), 'one gun left: ' + got.cut);
});

test('a mech with no working weapon holds fire', () => {
  const g = setup(); g.run(KILL);
  const fired = g.run(`{
    const u = mech('hare'), foe = units.find(o => o.team === ENEMY);
    let fired = 0; on('fire', p => p.unit === u && fired++);
    kill(u, 'armL'); kill(u, 'armR', 'gunR');
    for (let i = 0; i < 60; i++) { u.cooldown = 0; aimAndFire(u, foe, statsOf(u), 1 / 30); }
    fired;
  }`);
  assert.equal(fired, 0);
});

test('a lance left unable to walk loses the mission after a grace; a hot reactor does not count', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const ends = []; on('missionEnd', p => ends.push(p.won));
    const run = (seconds, each = () => {}) => { for (let t = 0; t < seconds; t += 1 / 30) { each(); update(1 / 30); } return phase; };
    const hot = run(STRANDED_GRACE + 5, () => { for (const u of playerUnits()) { u.body.modules.reactor.hot = true; u.body.modules.reactor.heat = HEAT.limit; } });
    for (const u of playerUnits()) { u.body.modules.reactor.hot = false; u.body.modules.reactor.heat = 0; }
    const lance = playerUnits();
    for (const u of lance.slice(1)) { kill(u, 'legL'); kill(u, 'legR', 'actR'); }
    const oneWalks = run(STRANDED_GRACE + 1);
    kill(lance[0], 'legL', 'actL'); kill(lance[0], 'legR', 'actR');
    const early = run(STRANDED_GRACE - 0.5), late = run(1);
    JSON.stringify({ hot, oneWalks, early, late, ends, alive: playerUnits().length });
  }`));
  assert.deepEqual(got, { hot: 'play', oneWalks: 'play', early: 'play', late: 'over', ends: [false], alive: 4 });
});

test('a lance with no gun left loses, unless a crate on the field could bring one back', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const ends = []; on('missionEnd', p => ends.push(p.won));
    const run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) update(1 / 30); return phase; };
    for (const u of playerUnits()) for (const id of modulesWith(u, 'weapon')) u.body.modules[id].hp = 0;
    crates = [{ x: 5, y: 5 }];
    const withCrate = run(STRANDED_GRACE + 2);
    crates = [];
    const rockets = run(STRANDED_GRACE + 1); // the mortar's pod is still loaded
    for (const u of playerUnits()) for (const id of launchersOf(u)) u.body.modules[id].ammo = 0;
    const early = run(STRANDED_GRACE - 0.5), late = run(1);
    JSON.stringify({ withCrate, rockets, early, late, ends, alive: playerUnits().length });
  }`));
  assert.deepEqual(got, { withCrate: 'play', rockets: 'play', early: 'play', late: 'over', ends: [false], alive: 4 });
});

test('a stranded lance still wins if its primaries are done', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const ends = []; on('missionEnd', p => ends.push(p.won));
    for (const u of playerUnits()) { kill(u, 'legL', 'actL'); kill(u, 'legR', 'actR'); }
    winCountdown = STRANDED_GRACE + 1;
    for (let t = 0; t < STRANDED_GRACE + 2; t += 1 / 30) update(1 / 30);
    JSON.stringify(ends);
  }`));
  assert.deepEqual(got, [true]);
});

test('legs: one lost limps, both lost leaves the mech alive where it stands', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const u = mech('bulwark');
    units = [u];
    const walk = () => {
      const x0 = u.x; u.path = [[u.x + 400, u.y]];
      for (let i = 0; i < 30; i++) followPath(u, statsOf(u), 1 / 30);
      return u.x - x0;
    };
    const full = walk(); kill(u, 'legL');
    const limp = walk(); kill(u, 'legR', 'actR');
    const none = walk();
    JSON.stringify({ full, limp, none, mob: mobility(u), alive: u.hp > 0, legR: u.body.parts.legR.state, want: MODULE_ROLES.actuator.limp });
  }`));
  assert.ok(got.want < 1 && Math.abs(got.limp / got.full - got.want) < 0.02, JSON.stringify(got));
  assert.equal(got.none, 0);
  assert.equal(got.mob, 0);
  assert.ok(got.alive);
  assert.equal(got.legR, 'ok', 'the leg stands, its actuator is gone');
});
test('without a working sensor, sight shrinks', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{ const u = mech('hare'), a = sightScale(u); kill(u, 'torso', 'sensor'); JSON.stringify([a, sightScale(u)]); }`));
  assert.deepEqual(got, [1, 0.6]);
});

test('a crate repairs every attached part and module, clamped, and brings broken ones back', () => {
  const g = setup(); g.run(KILL);
  const got = JSON.parse(g.run(`{
    const u = mech('hare'), b = u.body;
    units = [u]; crates = [{ x: u.x, y: u.y }];
    kill(u, 'armL'); b.parts.torso.hp = b.parts.torso.max * 0.9; b.modules.gunR.hp = 0; syncHp(u);
    pickUpCrates();
    JSON.stringify({ arm: [b.parts.armL.state, b.parts.armL.hp / b.parts.armL.max], torso: b.parts.torso.hp / b.parts.torso.max,
      gunR: b.modules.gunR.hp / b.modules.gunR.max, hp: u.hp / statsOf(u).maxHp, crates: crates.length });
  }`));
  assert.deepEqual(got.arm, ['ok', 0.4]);
  assert.equal(got.torso, 1);
  assert.equal(got.gunR, 0.4);
  assert.equal(got.hp, 1);
  assert.equal(got.crates, 0);
});
