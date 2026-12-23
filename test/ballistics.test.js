// Ballistics: rounds scatter with range, lead moving targets, and fly on after a miss
// into whatever is on their line, friend or foe. Mechs hold fire through a squadmate.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// An open field with only the units the test places.
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    terrain.fill(TERRAIN.GROUND); units = []; shots = []; beams = [];
    globalThis.put = (type, team, x, y, heading = 0) => { const u = spawnUnit(type, team, [x, y], { heading, stats: UNIT_TYPES[type] }); u.torso = heading; return u; };
    globalThis.hits = new Map(); on('damage', ({ target }) => hits.set(target, (hits.get(target) || 0) + 1));
    globalThis.cool = u => { if (u.body) for (const m of Object.values(u.body.modules)) m.heat = 0; };
    globalThis.fly = (move = () => {}) => { for (let i = 0; i < 400 && shots.length; i++) { move(1 / 60); updateShots(1 / 60); } };`);
  return g;
};

test('hit rate falls with range', () => {
  const rates = JSON.parse(setup().run(`{
    const rates = [];
    for (const d of [100, 200, 300]) {
      units = []; hits.clear();
      const gun = put('hare', PLAYER, 400, 600), target = put('tank', ENEMY, 400 + d, 600, PI);
      for (let i = 0; i < 400; i++) { target.hp = 1e9; cool(gun); fire(gun, target, statsOf(gun)); fly(); }
      rates.push((hits.get(target) || 0) / 400);
    }
    JSON.stringify(rates);
  }`));
  assert.ok(rates[0] >= rates[1] && rates[1] >= rates[2] && rates[2] < rates[0] - 0.1, 'hit rates at 100/200/300px: ' + rates);
});

test('a moving target is led', () => {
  const got = JSON.parse(setup().run(`{
    const rate = lead => {
      WEAPONS.cannon.lead = lead; units = []; hits.clear();
      const gun = put('bulwark', PLAYER, 400, 600), target = put('tank', ENEMY, 520, 600, PI / 2);
      for (let i = 0; i < 100; i++) {
        target.hp = 1e9; target.y = 600; target.vx = 0; target.vy = 80; cool(gun);
        fire(gun, target, statsOf(gun)); fly(dt => { target.y += target.vy * dt; });
      }
      return (hits.get(target) || 0) / 100;
    };
    JSON.stringify({ led: rate(1), unled: rate(0) });
  }`));
  assert.ok(got.led > 0.7 && got.led > got.unled + 0.3, JSON.stringify(got));
});

test('a miss flies on into a barrel or a squadmate behind the target', () => {
  const got = JSON.parse(setup().run(`{
    const hitBehind = type => {
      units = []; hits.clear(); WEAPONS.cannon.spread = 0;
      const gun = put('bulwark', PLAYER, 440, 600), target = put('tank', ENEMY, 560, 600, PI);
      const behind = put(type, type === 'barrel' ? NEUTRAL : PLAYER, 620, 600);
      behind.hp = behind.stats.maxHp; fire(gun, target, statsOf(gun));
      target.y = 700; // steps out of the line
      fly();
      return { behind: hits.get(behind) || 0, target: hits.get(target) || 0 };
    };
    JSON.stringify({ barrel: hitBehind('barrel'), friend: hitBehind('hare') });
  }`));
  assert.deepEqual(got.barrel, { behind: 1, target: 0 }, JSON.stringify(got));
  assert.deepEqual(got.friend, { behind: 1, target: 0 }, JSON.stringify(got));
});

test('a mortar shell hurts the lance too', () => {
  const hurt = setup().run(`{
    WEAPONS.mortar.spread = 0;
    const gun = put('mortar', PLAYER, 300, 600), target = put('raider', ENEMY, 600, 600), friend = put('hare', PLAYER, 630, 600);
    target.vx = target.vy = 0; fire(gun, target, statsOf(gun)); fly();
    hits.get(friend) || 0;
  }`);
  assert.equal(hurt, 1);
});

test('auto-fire holds while a squadmate is in the line of fire, then fires once clear', () => {
  const got = JSON.parse(setup().run(`{
    let fired = 0; on('fire', () => fired++);
    const gun = put('hare', PLAYER, 400, 600), target = put('raider', ENEMY, 560, 600, PI), friend = put('bulwark', PLAYER, 480, 600);
    gun.cooldown = 0; aimAndFire(gun, target, statsOf(gun), 1 / 60);
    const blocked = fired;
    friend.y = 700; gun.cooldown = 0; aimAndFire(gun, target, statsOf(gun), 1 / 60);
    JSON.stringify({ blocked, clear: fired });
  }`));
  assert.deepEqual(got, { blocked: 0, clear: 1 });
});

test('a mech ordered to attack through a squadmate steps aside instead of firing', () => {
  const got = JSON.parse(setup().run(`{
    const gun = put('hare', PLAYER, 400, 600), target = put('relay', ENEMY, 560, 600, PI);
    let fired = 0; on('fire', ({ unit }) => unit === gun && fired++);
    put('bulwark', PLAYER, 480, 600);
    gun.order = 'attack'; gun.targetId = target.id; gun.cooldown = 0;
    for (let i = 0; i < 90; i++) { target.hp = 1e9; update(1 / 60); }
    JSON.stringify({ fired, off: Math.abs(gun.y - 600) });
  }`));
  assert.ok(got.fired > 0 && got.off > 10, JSON.stringify(got));
});

test('a mech behind two squadmates steps out far enough to shoot, not back and forth', () => {
  const got = JSON.parse(setup().run(`{
    updateObjectives = () => {};
    const gun = put('lancer', PLAYER, 1021, 412), target = put('relay', ENEMY, 1040, 176, PI);
    put('hare', PLAYER, 1050, 339); put('bulwark', PLAYER, 1021.6, 344);
    let fired = 0; on('fire', ({ unit }) => unit === gun && fired++);
    gun.order = 'attack'; gun.targetId = target.id; gun.cooldown = 0;
    for (let i = 0; i < 300; i++) { target.hp = 1e9; update(1 / 60); }
    JSON.stringify({ fired, x: Math.round(gun.x) });
  }`));
  assert.ok(got.fired > 0, JSON.stringify(got));
});

test('every round fired resolves exactly once', () => {
  const got = JSON.parse(setup().run(`{
    let fired = 0, resolved = 0; on('fire', () => fired++); on('impact', () => resolved++);
    const a = put('hare', PLAYER, 400, 600), b = put('lancer', PLAYER, 400, 680), c = put('mortar', PLAYER, 400, 520);
    const target = put('tank', ENEMY, 640, 600, PI);
    for (let i = 0; i < 30; i++) { target.hp = 1e9; for (const u of [a, b, c]) { cool(u); fire(u, target, statsOf(u)); } fly(); }
    JSON.stringify({ fired, resolved, flying: shots.length });
  }`));
  assert.deepEqual(got, { fired: 90, resolved: 90, flying: 0 });
});

// A wall of rock on tile column 13, rows 18–22, with open ground round both ends.
const walled = () => {
  const g = setup();
  g.run(`for (let ty = 18; ty <= 22; ty++) terrain[tileIndex(13, ty)] = TERRAIN.ROCK;
    updateObjectives = () => {};
    globalThis.at = tx => (tx + 0.5) * TILE;
    globalThis.run = seconds => { for (let i = 0; i < seconds * 60; i++) update(1 / 60); };`);
  return g;
};

test('a mech ordered to attack through rock walks until it has a shot', () => {
  const got = JSON.parse(walled().run(`{
    const gun = put('lancer', PLAYER, at(10), at(20)), target = put('depot', ENEMY, at(16), at(20));
    let wasted = 0; on('impact', ({ unit }) => { if (!unit) wasted++; });
    gun.order = 'attack'; gun.targetId = target.id;
    run(20);
    JSON.stringify({ hits: hits.get(target) || 0, wasted });
  }`));
  assert.ok(got.hits > 0 && got.wasted <= got.hits, JSON.stringify(got));
});

test('auto-fire passes over a nearer target behind rock for one it can hit', () => {
  const got = JSON.parse(walled().run(`{
    const gun = put('lancer', PLAYER, at(10), at(20)), covered = put('depot', ENEMY, at(15), at(20)), open = put('depot', ENEMY, at(10), at(27));
    run(8);
    JSON.stringify({ covered: hits.get(covered) || 0, open: hits.get(open) || 0 });
  }`));
  assert.ok(got.open > 0 && got.covered === 0, JSON.stringify(got));
});

test('an enemy walks round rock to get its shot', () => {
  const hits = walled().run(`{
    const prey = put('bulwark', PLAYER, at(10), at(20)), hunter = put('tank', ENEMY, at(15), at(20), PI);
    prey.stats = { ...prey.stats, range: 1 };
    run(20);
    hits.get(prey) || 0;
  }`);
  assert.ok(hits > 0, 'the tank never landed a shot');
});

test('a gun barrel poking into a rock corner still fires at a target beside it', () => {
  const got = JSON.parse(walled().run(`{
    // Just under the wall's lower-left corner, with only the gun whose barrel is inside the rock.
    const gun = put('hare', PLAYER, 13 * TILE - 3, 23 * TILE + 2), target = put('depot', ENEMY, 13 * TILE + 40, 23 * TILE + 2);
    let inRock = false;
    for (const id of modulesWith(gun, 'weapon')) {
      const m = muzzlePosition(gun, BODIES.hare.modules[id].muzzle);
      if (solidAt(m[0], m[1])) inRock = true; else gun.body.modules[id].hp = 0;
    }
    let fired = 0; on('fire', ({ unit }) => unit === gun && fired++);
    gun.order = 'attack'; gun.targetId = target.id;
    run(2);
    JSON.stringify({ inRock, fired, hits: hits.get(target) || 0 });
  }`));
  assert.ok(got.inRock && got.fired > 0 && got.hits > 0, JSON.stringify(got));
});

test('a turret holds fire at a target behind rock; a mortar still shells over it', () => {
  const got = JSON.parse(walled().run(`{
    const fired = {}; on('fire', ({ unit }) => fired[unit.type] = (fired[unit.type] || 0) + 1);
    const gun = put('mortar', PLAYER, at(7), at(20)), turret = put('turret', ENEMY, at(15), at(20), PI);
    gun.order = 'attack'; gun.targetId = turret.id;
    const from = gun.x; run(6);
    JSON.stringify({ turret: fired.turret || 0, mortar: fired.mortar || 0, walked: Math.abs(gun.x - from) > 4 });
  }`));
  assert.equal(got.turret, 0, JSON.stringify(got));
  assert.ok(got.mortar > 0 && !got.walked, JSON.stringify(got));
});
