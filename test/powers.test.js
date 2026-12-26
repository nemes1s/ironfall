// Ultimates (js/powers.js): what each does, when it may be used, and the button and key for them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// An open field with the lance, all ready, and only the enemies a test puts there.
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; seedRandom(5);
    terrain.fill(TERRAIN.GROUND); units = playerUnits(); missionTime = 100; objectives = [{ type: 'time', limit: 9999, status: 'open', primary: false, text: '' }];
    [hare, bulwark, lancer, mortar] = units; units.forEach((u, i) => { u.x = 400; u.y = 400 + i * 60; u.cmHold = true; });
    foe = (type, x, y) => { const u = spawnUnit(type, ENEMY, [x, y]); u.stats = { ...u.stats, speed: 0 }; return u; };
    power = (u, x = 0, y = 0) => applyOrder({ kind: 'power', ids: [u.id], x, y });
    runFor = s => { for (let i = 0; i < s * 30; i++) update(1 / 30); };`);
  return g;
};

test('every lance mech has one ultimate, complete', () => {
  const g = setup();
  assert.deepEqual(JSON.parse(g.run('JSON.stringify([Object.keys(ULTIMATES).sort(), Object.keys(POWERS).sort()])')), [['bulwark', 'hare', 'lancer', 'mortar'], ['bulwark', 'hare', 'lancer', 'mortar']]);
  assert.ok(g.run('Object.values(ULTIMATES).every(p => p.name && p.effect && typeof p.aim === "boolean")'));
});

test('a power is not ready at the start, recharges after use, and needs a working reactor', () => {
  const g = setup();
  g.run('missionTime = ULTIMATE.first - 1; power(bulwark)');
  assert.equal(g.run('planted(bulwark)'), false, 'ready too early');
  g.run('missionTime = ULTIMATE.first; bulwark.body.modules.reactor.hot = true; power(bulwark)');
  assert.equal(g.run('planted(bulwark)'), false, 'worked with the reactor down');
  g.run('bulwark.body.modules.reactor.hot = false; power(bulwark)');
  assert.equal(g.run('planted(bulwark)'), true);
  assert.equal(g.run('canUlt(bulwark)'), false);
  g.run('missionTime += ULTIMATE.recharge - 0.1');
  assert.equal(g.run('canUlt(bulwark)'), false);
  g.run('missionTime += 0.2');
  assert.equal(g.run('canUlt(bulwark)'), true);
});

test('Overwatch: a drone sees over rock and lases what it sees', () => {
  const g = setup();
  g.run(`for (let y = 0; y < MAP_H; y++) terrain[tileIndex(20, y)] = TERRAIN.ROCK;
    prey = foe('tank', 800, 400); updateSenses(PLAYER, true)`);
  assert.equal(g.run('canSee(PLAYER, prey) || hasContact("laser", PLAYER, mortar, prey)'), false);
  g.run('power(hare, 800, 400); runFor(4)');
  assert.equal(g.run('canSee(PLAYER, prey)'), true, 'not seen');
  assert.equal(g.run('hasContact("laser", PLAYER, mortar, prey)'), true, 'not lased');
  g.run('runFor(DRONES.overwatch.life)');
  assert.equal(g.run('drones.some(d => d.kind === "overwatch")'), false, 'never came down');
  assert.equal(g.run('hasContact("laser", PLAYER, mortar, prey)'), false);
});

test('Bastion: it cannot walk, and it and mechs near it take half', () => {
  const g = setup();
  g.run(`on('damage', e => { dealt = e.amount; }); dealt = 0; hitFor = u => { damage(u, 4, null); return dealt; };
    lancer.x = 900; full = hitFor(bulwark);
    applyOrder({ kind: 'move', ids: [bulwark.id], x: 900, y: 900 }); power(bulwark); at = [bulwark.x, bulwark.y]; runFor(2)`);
  assert.ok(g.run('Math.hypot(bulwark.x - at[0], bulwark.y - at[1]) < 1'), 'walked while planted');
  assert.equal(g.run('hitFor(bulwark) / full'), 0.5);
  assert.equal(g.run('hitFor(hare) / full'), 0.5, 'a mech beside it');
  assert.equal(g.run('hitFor(lancer) / full'), 1, 'a mech far away');
  assert.equal(g.run('hitFor(foe("tank", 420, 420)) / full'), 1, 'an enemy beside it');
  g.run('runFor(ULTIMATES.bulwark.time)');
  assert.equal(g.run('hitFor(bulwark) / full'), 1);
  assert.ok(g.run('Math.hypot(bulwark.x - at[0], bulwark.y - at[1]) > 20'), 'did not walk on afterwards');
});

test('Overcharge: hits everything on its line until rock, and leaves the rifle hot', () => {
  const g = setup();
  g.run(`lancer.y = 1000; near = foe('tank', 560, 1000); far = foe('turret', 700, 1000); aside = foe('tank', 640, 1080); behind = foe('tank', 860, 1000);
    terrain[tileIndex(25, 31)] = TERRAIN.ROCK; hp = [near, far, aside, behind].map(u => u.hp);
    power(lancer, 650, 1000)`);
  const lost = JSON.parse(g.run('JSON.stringify([near, far, aside, behind].map((u, i) => hp[i] - u.hp))'));
  assert.ok(lost[0] > 60 && lost[1] > 60, `on the line: ${lost}`);
  assert.deepEqual(lost.slice(2), [0, 0], 'off the line, and behind rock');
  g.run('update(1 / 30)');
  assert.equal(g.run('lancer.body.modules.rifle.hot'), true);
});

test('Barrage: every shell lands inside the ring, after a warning', () => {
  const g = setup();
  g.run(`landed = []; first = null; on('impact', ({ shot }) => { if (shot.weapon === 'mortar') { landed.push([shot.targetX, shot.targetY]); first ??= missionTime; } });
    from = missionTime; power(mortar, 800, 600); runFor(1.4)`);
  assert.equal(g.run('landed.length'), 0, 'no warning');
  g.run('runFor(6)');
  assert.equal(g.run('landed.length'), g.run('ULTIMATES.mortar.shells'));
  assert.ok(g.run('landed.every(([x, y]) => Math.hypot(x - 800, y - 600) <= ULTIMATES.mortar.radius + 1e-6)'));
  assert.equal(g.run('mortar.barrage'), null);
  g.run('missionTime += 200; power(mortar, 2000, 580); r = Math.hypot(mortar.barrage.x - mortar.x, mortar.barrage.y - mortar.y)');
  assert.ok(Math.abs(g.run('r') - g.run('ULTIMATES.mortar.range')) < 1e-6, 'reaches past its range');
});

const key = (g, key) => g.dispatchWindow('keydown', { key, target: {}, preventDefault() {} });
const click = (g, x, y) => { for (const type of ['pointerdown', 'pointerup']) g.dispatch('view', type, { clientX: x, clientY: y, button: 0, pointerId: 1, preventDefault() {} }); };

test('F arms the power, the next click aims it, Esc puts it away without pausing', () => {
  const g = setup();
  g.run('selected = new Set([mortar.id])');
  key(g, 'f');
  assert.equal(g.run('aiming'), g.run('mortar.id'));
  key(g, 'Escape');
  assert.equal(g.run('aiming'), -1);
  assert.equal(g.run('phase'), 'play');
  key(g, 'f');
  click(g, 700, 300);
  assert.ok(g.run('!!mortar.barrage'));
  assert.equal(g.run('mortar.order'), null, 'the aiming click also gave an order');
  assert.equal(g.run('aiming'), -1);
});

test('F with the whole lance picked goes from one ready mech to the next; Bastion needs no aim', () => {
  const g = setup();
  g.run('selected = new Set(units.map(u => u.id))');
  const slots = [];
  for (let i = 0; i < 5; i++) { key(g, 'f'); slots.push(g.run('aiming === -1 ? -1 : liveUnit(aiming).slot')); }
  assert.deepEqual(slots, [0, 2, 3, -1, 0], 'Bulwark is not aimed, so it is skipped here');
  assert.equal(g.run('planted(bulwark)'), false);
  g.run('aiming = -1; selected = new Set([bulwark.id])');
  key(g, 'f');
  assert.equal(g.run('planted(bulwark)'), true);
});

test('each cell shows its power ready or how long it still takes', () => {
  const g = setup();
  assert.match(g.run('cardReadout(hare)'), /class="ult">PWR</);
  g.run('power(hare, 500, 500)');
  assert.match(g.run('cardReadout(hare)'), />PWR 100</);
});
