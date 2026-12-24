// Armor: where a round lands decides what it hits (part boxes), and whether it gets through
// (face armor against penetration), and what lies behind if it does.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// An open field with only the units the test places. A unit at (600, 600) facing +x has its
// left side toward +y (map y grows down, but body frames call +y "left").
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    terrain.fill(TERRAIN.GROUND); units = []; shots = []; beams = [];
    globalThis.put = (type, team, x, y, heading = 0) => { const u = spawnUnit(type, team, [x, y], { heading, stats: UNIT_TYPES[type] }); u.torso = heading; return u; };
    // A ray toward u's centre from \`bearing\` (radians from its torso's forward), at height z × size.
    globalThis.rayAt = (u, bearing, z, drop = 0) => {
      const a = u.torso + bearing, s = statsOf(u).size, origin = [u.x + Math.cos(a) * 100, u.y + Math.sin(a) * 100, z * s + drop * 100];
      return raycastBody(u, origin, vNormalize([u.x - origin[0], u.y - origin[1], z * s - origin[2]]));
    };
    globalThis.summary = hits => hits.map(h => h.part + ':' + h.face);`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));
const DIFF_ENEMY = Number(loadGame().run('DIFFICULTY[option("difficulty")].enemyTakes'));

test('a ray meets parts in the order it passes through them', () => {
  const g = setup();
  const got = json(g, `const u = put('bulwark', PLAYER, 600, 600);
    return { left: summary(rayAt(u, PI / 2, 1.6)), front: summary(rayAt(u, 0, 1.6)), rear: summary(rayAt(u, PI, 1.6)) };`);
  assert.deepEqual(got.left, ['armL:left', 'torso:left', 'armR:left'], JSON.stringify(got));
  assert.equal(got.front[0], 'torso:front', JSON.stringify(got));
  assert.equal(got.rear[0], 'torso:rear', JSON.stringify(got));
});

test('a steep ray from above strikes the top face', () => {
  const got = json(setup(), `const u = put('bulwark', PLAYER, 600, 600); return summary(rayAt(u, 0, 1.6, 3));`);
  assert.equal(got[0], 'torso:top', JSON.stringify(got));
});

test('legs face where the hull walks, the torso where it aims', () => {
  const got = json(setup(), `const u = put('bulwark', PLAYER, 600, 600); u.heading = PI / 2;
    return { legs: summary(rayAt(u, PI / 2, 0.6)), torso: summary(rayAt(u, PI / 2, 1.6)) };`);
  assert.equal(got.legs[0].split(':')[1], 'front', 'the hull faces +y: ' + JSON.stringify(got));
  assert.equal(got.torso[0], 'armL:left', JSON.stringify(got));
});

test('a severed part is no longer in the way', () => {
  const got = json(setup(), `const u = put('bulwark', PLAYER, 600, 600); severPart(u, 'armL'); return summary(rayAt(u, PI / 2, 1.6));`);
  assert.equal(got[0], 'torso:left', JSON.stringify(got));
});

test('a round that clips no box grazes the nearest part', () => {
  const got = json(setup(), `const u = put('raider', ENEMY, 600, 600), hits = rayAt(u, 0, 0.3);
    return hits.map(h => [h.part, +h.cosine.toFixed(2)]);`); // between the legs
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(got[0][0], /^leg/);
  assert.ok(got[0][1] < 0.5, 'a graze is oblique: ' + JSON.stringify(got));
});

test('penetration against effective armor: bounce, partial, through; angle thickens armor', () => {
  const got = json(setup(), `const out = (pen, armor, cos) => { const r = resolvePen(pen, armor, cos); return [r.outcome, +r.scale.toFixed(3)]; };
    return { under: out(24.9, 50, 1), half: out(25, 50, 1), even: out(50, 50, 1), angled: out(50, 50, 0.5), graze: out(50, 50, 0.01), bare: out(1, 0, 1) };`);
  assert.deepEqual(got, { under: ['bounce', 0], half: ['partial', 0.5], even: ['pen', 1], angled: ['partial', 0.5], graze: ['bounce', 0], bare: ['pen', 1] });
});

// Fires \`pen\` damage-\`amount\` rounds at u's front torso and reports what the plate did.
const volley = `const volley = (u, pen, n, amount = 10, types = { kinetic: 1 }) => {
  const seen = [], stop = e => e.target === u && seen.push(e.pen);
  on('damage', stop);
  const s = statsOf(u).size, z = (BODIES[u.type] ? BODIES[u.type].parts.torso.at[2] : 0.5) * s, a = u.torso;
  const origin = [u.x + Math.cos(a) * 100, u.y + Math.sin(a) * 100, z];
  for (let i = 0; i < n; i++) damage(u, amount, null, { types, pen, ray: { origin, dir: [-Math.cos(a), -Math.sin(a), 0] } });
  off('damage', stop);
  return seen;
};`;

test('a bounce leaves the structure whole and wears the plate until rounds get through', () => {
  const got = json(setup(), `${volley} const u = put('bulwark', PLAYER, 600, 600), torso = u.body.parts.torso, fresh = torso.armor.front;
    const first = volley(u, 20, 1), whole = torso.hp === torso.max, worn = torso.armor.front < fresh;
    const many = volley(u, 20, 60);
    return { first, whole, worn, later: many.at(-1), hurt: torso.hp < torso.max, floor: torso.armor.front >= 0, rear: torso.armor.rear };`);
  assert.deepEqual(got.first, ['bounce'], JSON.stringify(got));
  assert.ok(got.whole && got.worn && got.hurt && got.floor, JSON.stringify(got));
  assert.notEqual(got.later, 'bounce', JSON.stringify(got));
});

test('EM slips past armor at a fraction of its bite', () => {
  const got = json(setup(), `${volley} const u = put('bulwark', PLAYER, 600, 600), torso = u.body.parts.torso;
    torso.armor.front = 1000; u.body.modules.reactor.hp = u.body.modules.sensor.hp = u.body.modules.sink.hp = 0;
    volley(u, 45, 1, 100, { em: 1 });
    return { lost: torso.max - torso.hp };`);
  assert.ok(got.lost > 0 && got.lost <= 100 * 0.3 + 1e-9, JSON.stringify(got));
});

test('vehicles and structures wear armor too', () => {
  const got = json(setup(), `${volley} const tank = put('tank', ENEMY, 600, 600), relay = put('relay', ENEMY, 800, 600);
    return { mg: volley(tank, 20, 1), cannon: volley(tank, 60, 1), tankHp: tank.hp, max: tank.stats.maxHp, relay: volley(relay, 20, 1), plate: tank.stats.armor.front };`);
  assert.deepEqual(got.mg, ['bounce'], JSON.stringify(got));
  assert.deepEqual(got.cannon, ['pen'], JSON.stringify(got));
  assert.equal(got.max - got.tankHp, 10, JSON.stringify(got));
  assert.deepEqual(got.relay, ['pen']);
  assert.ok(got.plate >= 40, 'the shared stats row is not worn down: ' + got.plate);
});

test('a mortar shell strikes the thin top armor', () => {
  const got = json(setup(), `const u = put('bulwark', ENEMY, 600, 600), faces = [];
    on('damage', e => e.target === u && faces.push(e.face));
    WEAPONS.mortar.spread = 0;
    const gun = put('mortar', PLAYER, 300, 600); u.vx = u.vy = 0; fire(gun, u, statsOf(gun));
    for (let i = 0; i < 300 && shots.length; i++) updateShots(1 / 60);
    return faces;`);
  assert.deepEqual(got, ['top']);
});

test('direct fire from the left never lands on the right side', () => {
  const got = json(setup(), `const hit = {};
    on('damage', ({ part }) => hit[part] = (hit[part] || 0) + 1);
    const gun = put('hare', ENEMY, 600, 700), mech = put('bulwark', PLAYER, 600, 600);
    for (let i = 0; i < 300; i++) {
      mech.body = buildBody('bulwark', mech.stats); mech.hp = mech.stats.maxHp; gun.body.modules.gunL.heat = gun.body.modules.gunR.heat = 0;
      fire(gun, mech, statsOf(gun)); for (let k = 0; k < 100 && shots.length; k++) updateShots(1 / 60);
    }
    return hit;`);
  assert.ok(got.armL > 0 && got.torso > 0, JSON.stringify(got));
  assert.ok(!got.armR, 'the torso shields the right arm: ' + JSON.stringify(got));
});

test('pen beyond the plate and the part behind it goes through, leaving 45%', () => {
  const got = json(setup(), `return [resolvePen(60, 20, 1, 40), resolvePen(59, 20, 1, 40), resolvePen(70, 20, 1, 40)];`);
  assert.deepEqual(got, [{ outcome: 'overpen', scale: 0.45, rest: 0 }, { outcome: 'pen', scale: 1 }, { outcome: 'overpen', scale: 0.45, rest: 10 }]);
});

test('an overpenetrating round runs through the parts on its line, sharing its damage out', () => {
  const got = json(setup(), `const u = put('hare', ENEMY, 600, 600), events = [];
    on('damage', e => events.push({ pen: e.pen, amount: e.amount }));
    const pools = () => Object.fromEntries(Object.keys(u.body.parts).map(id => [id,
      u.body.parts[id].hp + Object.entries(u.body.modules).filter(([m]) => BODIES.hare.modules[m].part === id).reduce((s, [, m]) => s + m.hp, 0)]));
    const before = pools();
    const ray = { origin: [600, 700, 1.5 * statsOf(u).size], dir: [0, -1, 0] };
    damage(u, 10, null, { types: { kinetic: 1 }, pen: 100, ray });
    const after = pools(), lost = Object.fromEntries(Object.keys(before).map(id => [id, before[id] - after[id]]));
    return { lost, events };`);
  const { armL, torso, armR, legL, legR } = got.lost;
  assert.ok(armL > 0 && torso > 0 && armR > 0 && !legL && !legR, JSON.stringify(got));
  assert.ok(armL + torso + armR <= 10 * DIFF_ENEMY + 1e-9, JSON.stringify(got));
  assert.equal(got.events[0].pen, 'overpen', JSON.stringify(got));
});

// Two units in a line, a gun with plenty of pen and no spread.
const inLine = weapon => json(setup(), `WEAPONS.${weapon}.pen = 200; WEAPONS.${weapon}.spread = 0; updateObjectives = () => {};
  const gun = put('${weapon === 'laser' ? 'lancer' : 'bulwark'}', PLAYER, 400, 600), near = put('bulwark', ENEMY, 520, 600, PI), far = put('bulwark', ENEMY, 600, 600, PI);
  const got = []; on('damage', e => got.push({ who: e.target === near ? 'near' : e.target === far ? 'far' : 'other', amount: e.amount }));
  let impacts = 0; on('impact', () => impacts++);
  gun.torso = 0; fire(gun, near, statsOf(gun)); for (let i = 0; i < 60 && shots.length; i++) updateShots(1 / 60);
  return { got, impacts, damage: statsOf(gun).damage, flying: shots.length };`);

for (const weapon of ['cannon', 'laser']) test(`a ${weapon} round that goes through one mech hits the one behind with what is left`, () => {
  const { got, impacts, damage, flying } = inLine(weapon);
  const sum = who => got.filter(e => e.who === who).reduce((s, e) => s + e.amount, 0);
  assert.ok(sum('near') > 0 && sum('far') > 0, JSON.stringify(got));
  assert.ok(sum('near') + sum('far') <= damage * DIFF_ENEMY + 1e-9, JSON.stringify(got));
  assert.deepEqual([impacts, flying], [1, 0]);
});

test("the lancer's beam punches a tank's front plate and goes through a raider", () => {
  const got = json(setup(), `const t = put('tank', ENEMY, 700, 600, PI), lancer = put('lancer', PLAYER, 400, 600), events = [];
    on('damage', e => events.push(e.pen)); damage(t, 10, lancer, { pen: WEAPONS.laser.pen, face: 'front' });
    const r = put('raider', ENEMY, 900, 600, PI);
    damage(r, 10, lancer, { types: WEAPON_DAMAGE.laser, pen: WEAPONS.laser.pen, ray: { origin: [800, 600, chestHeight(r)], dir: [1, 0, 0] } });
    return events;`);
  assert.deepEqual(got, ['pen', 'overpen']);
});
