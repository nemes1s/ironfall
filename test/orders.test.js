// Orders (js/orders.js) are the only way a player changes a battle, and the same orders give the
// same battle in every browser, whatever its screen, settings or maths library (co-op's lockstep).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const FUNCS = ['sin', 'cos', 'atan2', 'acos', 'hypot'];

test('portable maths is exact enough, and solo keeps the browser\'s own', () => {
  const g = loadGame();
  assert.equal(g.run('[Math.sin, Math.hypot].every(f => String(f).includes("native code"))'), true);
  const worst = JSON.parse(g.run(`JSON.stringify((() => {
    const next = seededRandom(5), r = k => (next() * 2 - 1) * k, worst = {};
    const cases = { sin: () => [r(40)], cos: () => [r(40)], atan2: () => [r(900), r(900)], acos: () => [r(1)], hypot: () => [r(900), r(900), r(9)] };
    for (const [k, args] of Object.entries(cases)) for (let i = 0; i < 20000; i++) {
      const a = args(); worst[k] = Math.max(worst[k] ?? 0, Math.abs(PORTABLE_MATH[k](...a) - Math[k](...a)));
    }
    return worst;
  })())`));
  for (const k of FUNCS) assert.ok(worst[k] < 1e-12, `${k} off by ${worst[k]}`);
  // The corners of atan2 and the ends of acos.
  assert.equal(g.run(`[[0, 1], [0, -1], [-0, -1], [-0, 1], [1, 0], [-1, 0], [0, 0], [0, -0]].every(a => Object.is(PORTABLE_MATH.atan2(...a), Math.atan2(...a)))
    && PORTABLE_MATH.acos(1) === 0 && PORTABLE_MATH.acos(-1) === Math.PI && PORTABLE_MATH.hypot(3, 4) === 5`), true);
});

test('portable maths gives known bits', () => {
  // Fixed results: a change here breaks co-op between an old and a new copy of the game.
  const g = loadGame();
  const got = g.run(`(() => { const next = seededRandom(9); let h = 2166136261;
    for (let i = 0; i < 5000; i++) for (const k of Object.keys(PORTABLE_MATH)) {
      const s = String(PORTABLE_MATH[k](next() * 2 - 1, next() * 2 - 1)); for (let j = 0; j < s.length; j++) h = Math.imul(h ^ s.charCodeAt(j), 16777619); }
    return (h >>> 0).toString(16); })()`);
  assert.equal(got, '81fb2287');
});

const start = (opts, seed = 11) => {
  const g = loadGame(opts);
  g.run(`usePortableMath(true); campaign = newCampaign(); showBriefing(); seedRandom(${seed}); phase = 'play'; overlay.hidden = true;`);
  return g;
};
const stateOf = g => g.run('JSON.stringify([rngSeed, units, shots, missiles, clouds, drones, crates, debris, kills, bounty])');

test('two different screens given the same orders play the same battle', () => {
  const a = start(), b = start({ width: 390, height: 664 });
  b.run(`setOption('graphics', 'low'); setOption('sound', false); Object.assign(NATIVE_MATH, { sin: () => 0 })`);
  const ids = a.run('playerUnits().map(u => u.id)');
  for (let t = 0; t < 2400; t++) {
    if (t % 240 === 0) {
      const order = t % 480 ? { kind: 'move', ids: ids.slice(t % 3), x: 600 + t / 3, y: 1100 - t / 5 } : { kind: 'mode', ids: [ids[t % 4]], flag: 'silent', on: t % 960 === 0 };
      for (const g of [a, b]) g.run(`applyOrder(${JSON.stringify(order)})`);
    }
    a.run('update(1 / 60)');
    b.run('update(1 / 60)');
    if (t % 20 === 0) b.run('render(); updateHud(); moveCamera(30, -20); selected = new Set()');
    if (t % 120 === 0) assert.equal(stateOf(a), stateOf(b), 'split at tick ' + t);
  }
  assert.ok(a.run('missionTime') > 39);
});

test('an order is only obeyed by its sender\'s own mechs, and only if it makes sense', () => {
  const g = start();
  const ids = g.run('playerUnits().map(u => u.id)'), foe = g.run('units.find(u => u.team === ENEMY).id');
  g.run('owners = [0, 1, 0, 1]');
  const orders = () => JSON.parse(g.run('JSON.stringify(playerUnits().map(u => u.order))'));
  g.run(`applyOrder({ kind: 'move', ids: ${JSON.stringify([...ids, foe])}, x: 500, y: 900 }, 1)`);
  assert.deepEqual(orders(), [null, 'move', null, 'move']);
  assert.equal(g.run(`liveUnit(${foe}).order`), null, 'an enemy took a player\'s order');
  const before = stateOf(g);
  for (const bad of [null, 'x', {}, { kind: 'constructor', ids }, { kind: 'move', ids: 'abc' }, { kind: 'move', ids, x: 'a', y: 1 }, { kind: 'move', ids, x: null, y: 1 },
    { kind: 'attack', ids, target: ids[0] }, { kind: 'attack', ids, target: 9999 }, { kind: 'mode', ids, flag: 'hp', on: true }, { kind: 'stop', ids: [foe] }, { kind: 'stop', ids: [{}] }])
    g.run(`applyOrder(${JSON.stringify(bad)}, 1)`);
  assert.equal(stateOf(g), before, 'a bad order changed the battle');
  g.run(`applyOrder({ kind: 'move', ids: ${JSON.stringify(ids)}, x: 1e9, y: -1e9 }, 1)`);
  assert.equal(g.run('playerUnits().every(u => u.path.every(([x, y]) => x >= 0 && x <= WORLD_W && y >= 0 && y <= WORLD_H))'), true);
});

test('in co-op you select and command only your own mechs, and orders wait for their turn', () => {
  const g = start();
  g.run(`owners = [0, 1, 0, 1]; localPlayer = 1; sent = []; sendOrder = o => sent.push(o); selected = new Set();`);
  g.dispatchWindow('keydown', { key: 'q', target: {}, preventDefault() {} });
  assert.deepEqual(JSON.parse(g.run('JSON.stringify([...selected].map(id => liveUnit(id).slot))')), [1, 3]);
  g.dispatchWindow('keydown', { key: '1', target: {}, preventDefault() {} });
  assert.deepEqual(JSON.parse(g.run('JSON.stringify([...selected].map(id => liveUnit(id).slot))')), [1, 3], 'picked a teammate\'s mech');
  g.run('selectInBox({ startX: -5000, startY: -5000, x: 5000, y: 5000 }, false)');
  assert.equal(g.run('selected.size'), 2);
  g.dispatchWindow('keydown', { key: 'e', target: {}, preventDefault() {} });
  assert.deepEqual(JSON.parse(g.run('JSON.stringify(sent.map(o => [o.kind, o.flag, o.on, o.ids.length]))')), [['mode', 'silent', true, 2]]);
  assert.equal(g.run('playerUnits().some(u => u.silent)'), false, 'applied before its turn');
});

test('co-op fixes the difficulty for everyone', () => {
  const g = start();
  const hit = () => g.run(`(() => { let dealt; const f = e => { dealt = e.amount; }; on('damage', f); damage(units.find(u => u.type === 'bunker'), 10, null); off('damage', f); return dealt; })()`);
  g.run(`setOption('difficulty', 'easy')`);
  const easy = hit();
  g.run(`battleDifficulty = 'hard'`);
  assert.notEqual(hit(), easy);
  g.run('battleDifficulty = null');
  assert.equal(hit(), easy);
});

test('the battle before does not shift the next one', () => {
  const after = ticks => {
    const g = start();
    g.run(`for (let i = 0; i < ${ticks}; i++) update(1 / 60); showBriefing(); seedRandom(3); phase = 'play'; for (let i = 0; i < 60; i++) update(1 / 60)`);
    return stateOf(g) + g.run('JSON.stringify([fogTimer, tracks.map(t => [...t])])');
  };
  assert.equal(after(0), after(7));
});
