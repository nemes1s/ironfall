// Criticals: weak spots, ammo cook-off, reactor breach, and jams above the heat hold.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; terrain.fill(TERRAIN.GROUND); units = []; shots = []; beams = [];
    globalThis.put = (type, team, x, y) => { const u = spawnUnit(type, team, [x, y], { heading: 0, stats: UNIT_TYPES[type] }); u.torso = 0; return u; };
    // A round from 100 px in front of u, at its torso centre height, \`side\` px off to its left.
    globalThis.front = (u, side = 0) => {
      const s = statsOf(u).size, z = BODIES[u.type].parts.torso.at[2] * s;
      return { origin: [u.x + 100, u.y + side, z], dir: [-1, 0, 0] };
    };
    globalThis.crits = []; on('crit', e => crits.push(e.kind + ':' + e.part));`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));

test('a ray through the middle of a face is a core hit; one near the edge is not', () => {
  const got = json(setup(), `const u = put('bulwark', ENEMY, 600, 600), half = BODIES.bulwark.parts.torso.box[1] * statsOf(u).size;
    const core = side => raycastBody(u, front(u, side).origin, front(u).dir)[0].core;
    return [core(0), core(half * 0.3), core(half * 0.5), core(half * 0.9)];`);
  assert.deepEqual(got, [true, true, false, false]);
});

test('a penetrating core hit goes straight to a module; a bounce never crits', () => {
  const got = json(setup(), `const out = [];
    for (let i = 0; i < 20; i++) {
      const u = put('hare', ENEMY, 600, 600);
      on('damage', e => e.target === u && out.push(!!e.module));
      damage(u, 2, null, { types: { kinetic: 1 }, pen: 100, ray: front(u) });
    }
    const tough = put('bulwark', ENEMY, 800, 600), before = crits.length;
    damage(tough, 2, null, { types: { kinetic: 1 }, pen: 5, ray: front(tough) });
    return { modules: out, hits: crits.slice(0, before), bounced: crits.length - before };`);
  assert.ok(got.modules.length === 20 && got.modules.every(Boolean), JSON.stringify(got));
  assert.equal(got.hits.filter(k => k.startsWith('weakspot:')).length, 20, JSON.stringify(got));
  assert.equal(got.bounced, 0, JSON.stringify(got));
});

test('destroying an ammo-fed gun cooks it off inside its part; a laser does not', () => {
  const got = json(setup(), `const out = {};
    for (const [type, gun] of [['hare', 'gunL'], ['lancer', 'rifle']]) {
      const u = put(type, ENEMY, 600, 600), part = BODIES[type].modules[gun].part, before = u.body.parts[part].hp;
      crits.length = 0;
      damage(u, u.body.modules[gun].max * 2, null, { types: { kinetic: 1 }, at: { part, module: gun } });
      out[type] = { gun: u.body.modules[gun].hp, lost: before - u.body.parts[part].hp, spill: u.body.modules[gun].max, crits: [...crits] };
    }
    return out;`);
  const { hare, lancer } = got;
  assert.equal(hare.gun, 0, JSON.stringify(got));
  assert.deepEqual(hare.crits, ['cookoff:armL'], JSON.stringify(got));
  assert.ok(hare.lost > hare.spill, 'more than the overflow reaches the arm: ' + JSON.stringify(got));
  assert.deepEqual(lancer.crits, [], JSON.stringify(got));
});

test('a reactor hit while running hot breaches into the torso', () => {
  const got = json(setup(), `const out = {};
    for (const [name, heat] of [['cool', 10], ['hot', 90]]) {
      const u = put('bulwark', ENEMY, 600, 600), r = u.body.modules.reactor, t = u.body.parts.torso;
      r.heat = heat; crits.length = 0;
      damage(u, 2, null, { types: { kinetic: 1 }, at: { part: 'torso', module: 'reactor' } });
      out[name] = { lost: t.max - t.hp, heat: t.heat, crits: [...crits] };
    }
    return out;`);
  assert.equal(got.cool.lost, 0, JSON.stringify(got));
  assert.ok(got.hot.lost > 0 && got.hot.heat > got.cool.heat, JSON.stringify(got));
  assert.deepEqual([got.cool.crits, got.hot.crits], [[], ['breach:torso']], JSON.stringify(got));
});

test('firing past the hold line can jam a gun for a while; under it, never', () => {
  const got = json(setup(), `const u = put('bulwark', PLAYER, 600, 600), target = put('tank', ENEMY, 750, 600), m = u.body.modules;
    u.heatOverride = true;
    const shoot = heat => { for (const id of ['cannonL', 'cannonR']) { m[id].heat = heat; m[id].jammed = 0; } fire(u, target, statsOf(u)); shots.length = 0; return ['cannonL', 'cannonR'].find(id => m[id].jammed > 0); };
    let cold = 0; for (let i = 0; i < 100; i++) if (shoot(0)) cold++;
    let jam; for (let i = 0; i < 200 && !jam; i++) jam = shoot(HEAT.limit - 1);
    const working = jam && isWorking(u, jam), ready = jam && readyWeapons(u).includes(jam);
    if (jam) for (let i = 0; i < (CRIT.jam.time + 1) * 20; i++) { m[jam].heat = 0; heatStep(u, 0.05); }
    return { cold, jam: !!jam, working, ready, after: !!jam && isWorking(u, jam), events: crits.filter(k => k.startsWith('jam:')).length };`);
  assert.equal(got.cold, 0, JSON.stringify(got));
  assert.ok(got.jam && got.events >= 1, JSON.stringify(got));
  assert.deepEqual([got.working, got.ready, got.after], [false, false, true], JSON.stringify(got));
});
