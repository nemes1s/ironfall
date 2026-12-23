// The missile-era enemies (UNIT_TYPES `gear`): missile tanks, jammer truck, drone nest.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; units = []; tracks = [new Map(), new Map()];
    terrain.fill(TERRAIN.GROUND); seedRandom(7); missionTime = 5;
    globalThis.put = (type, team, x, y) => {
      const u = spawnUnit(type, team, [x, y]);
      u.path = []; u.heading = u.torso = team === PLAYER ? 0 : Math.PI;
      return u;
    };
    globalThis.log = []; on('launch', e => log.push([e.unit.type, missiles.at(-1).weapon]));
    on('droneLaunch', e => log.push([e.unit.type, e.drone.kind]));
    globalThis.run = s => { for (let i = 0; i < s * 30; i++) {
      missionTime += 1 / 30;
      if (i % 6 === 0) { updateFog(); updateSenses(PLAYER); updateSenses(ENEMY); }
      for (const u of units) if (u.team === ENEMY && u.hp > 0) thinkEnemy(u, statsOf(u), 1 / 30);
      updateDrones(1 / 30); updateDefenses(1 / 30); updateMissiles(1 / 30); } };
    globalThis.hpLost = u => Object.values(u.body.parts).concat(Object.values(u.body.modules)).reduce((s, n) => s + n.max - n.hp, 0);
    delete BODIES.hare.modules.bay; delete BODIES.hare.modules.flares;`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));

test('missile tanks lock a mech they track and fire heat and radar seekers', () => {
  const got = json(setup(), `const h = put('hare', PLAYER, 500, 600); put('viper', ENEMY, 750, 560); put('hawk', ENEMY, 750, 660);
    run(6); return { log, lost: hpLost(h) };`);
  const fired = new Set(got.log.map(([u, w]) => u + ':' + w));
  assert.ok(fired.has('viper:irMissile') && fired.has('hawk:radarMissile'), JSON.stringify(got));
  assert.ok(got.lost > 0, JSON.stringify(got));
});

test('a jammer truck hides its side from radar and fires EMP rockets', () => {
  const got = json(setup(), `const h = put('hare', PLAYER, 500, 600), r = put('raider', ENEMY, 900, 200);
    const j = put('jammer', ENEMY, 700, 600);
    const near = jamming(ENEMY, { x: j.x + 60, y: j.y }), far = jamming(ENEMY, r); run(5); return { near, far, log };`);
  assert.deepEqual([got.near, got.far], [true, false]);
  assert.ok(got.log.some(([u, w]) => u === 'jammer' && w === 'empRocket'), JSON.stringify(got));
});

test('a drone nest sends loitering munitions after a mech the enemy tracks', () => {
  const got = json(setup(), `const h = put('hare', PLAYER, 500, 600), r = put('raider', ENEMY, 560, 500); r.hp = 0;
    put('nest', ENEMY, 820, 600); put('raider', ENEMY, 700, 640); run(12); return { log, lost: hpLost(h) };`);
  assert.ok(got.log.some(([u, k]) => u === 'nest' && k === 'loiter'), JSON.stringify(got));
  assert.ok(got.lost > 0, JSON.stringify(got));
});

test('every new enemy takes the field in some mission', () => {
  const spawned = json(setup(), `return MISSIONS.flatMap(m => m.spawns.map(s => s[0]));`);
  for (const type of ['viper', 'hawk', 'jammer', 'nest']) assert.ok(spawned.includes(type), type);
});
