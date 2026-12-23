// Severed parts: torn off a mech, they fly, bounce, and settle for good after a grace period.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;`);
  return g;
};

test('a destroyed limb with heavy overkill is severed: it leaves the model and becomes debris', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = playerUnits().find(m => m.type === 'bulwark'), events = [];
    on('partLost', p => events.push(p.part + ':' + p.severed));
    const boxes = () => { drawMech(u, statsOf(u).size, RIGS[u.type], TEAM_COLORS[u.team]); const n = pendingBoxes.length; pendingBoxes = []; return n; };
    const before = boxes();
    seedRandom(3);
    applyHit(u, 'armL', null, u.body.parts.armL.max * 50, { kinetic: 1 });
    const after = boxes();
    JSON.stringify({ state: u.body.parts.armL.state, events, debris: debris.map(d => [d.type, d.part, d.settled]), before, after, gun: isWorking(u, 'cannonL') });
  }`));
  assert.equal(got.state, 'severed');
  assert.deepEqual(got.events.slice(0, 1), ['armL:true']);
  assert.deepEqual(got.debris, [['bulwark', 'armL', false]]);
  assert.ok(got.after < got.before, `model still draws the arm: ${got.before} → ${got.after} boxes`);
  assert.equal(got.gun, false);
});

test('a limb destroyed with no overkill is sometimes kept, sometimes severed', () => {
  const g = setup();
  const kept = JSON.parse(g.run(`{
    const states = [];
    for (let i = 0; i < 40; i++) {
      showBriefing(); seedRandom(1 + (i + 1) * 123456789 % 2147483646); // small seeds start with a tiny draw
      const u = playerUnits()[0], arm = u.body.parts.armR;
      applyHit(u, 'armR', null, arm.hp / (1 - BODIES[u.type].parts.armR.resist.kinetic), { kinetic: 1 });
      states.push(arm.state);
    }
    JSON.stringify(states);
  }`));
  assert.ok(kept.includes('destroyed') && kept.includes('severed'), kept.join(' '));
});

// Runs debris for `seconds` at 60 Hz, recording every position.
const FLY = `globalThis.fly = seconds => {
  const track = debris.map(() => []);
  for (let i = 0; i < seconds * 60; i++) { updateDebris(1 / 60); debris.forEach((d, j) => track[j].push([d.x, d.y, d.z, d.settled, d.age])); }
  return track;
};`;

test('debris flies, then settles at the grace period and never moves again', () => {
  const g = setup(); g.run(FLY);
  const got = JSON.parse(g.run(`{
    seedRandom(5);
    const u = playerUnits()[1];
    severPart(u, 'armR');
    const track = fly(DEBRIS.grace + 3)[0], start = track[0];
    const settledAt = track.findIndex(p => p[3]);
    const flown = Math.hypot(track[settledAt][0] - start[0], track[settledAt][1] - start[1]);
    const after = track.slice(settledAt);
    const still = after.every(p => p[0] === after[0][0] && p[1] === after[0][1] && p[2] === 0);
    JSON.stringify({ settledAge: track[settledAt][4], flown, still, peak: Math.max(...track.map(p => p[2])) });
  }`));
  assert.ok(got.flown > 10, 'debris barely moved: ' + got.flown);
  assert.ok(got.peak > 5, 'debris never left the ground');
  assert.ok(got.settledAge >= g.run('DEBRIS.grace') - 1e-9 && got.settledAge < g.run('DEBRIS.grace') + 1 / 30, 'settled at ' + got.settledAge);
  assert.ok(got.still, 'settled debris moved');
});

test('debris never enters rock or leaves the map', () => {
  const g = setup(); g.run(FLY);
  const bad = JSON.parse(g.run(`{
    seedRandom(11);
    const u = playerUnits()[0], spots = [];
    for (let ty = 1; ty < MAP_H - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++)
      if (isWalkable(tx, ty) && (isRock(tx + 1, ty) || isRock(tx - 1, ty) || isRock(tx, ty + 1) || isRock(tx, ty - 1))) spots.push([tx, ty]);
    spots.push([0, 0], [MAP_W - 1, MAP_H - 1]);
    debris = [];
    for (let i = 0; i < 70; i++) {
      const [tx, ty] = spots[Math.floor(random() * spots.length)];
      u.x = (tx + 0.5) * TILE; u.y = (ty + 0.5) * TILE; u.heading = u.torso = random() * 7;
      spawnDebris(u, ['armL', 'armR', 'legL', 'legR'][i % 4]);
      const d = debris.at(-1); d.vx *= 4; d.vy *= 4; // fling hard at the walls
    }
    const bad = [];
    fly(DEBRIS.grace + 0.5).forEach((t, j) => t.forEach(([x, y]) => {
      if (!(x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H)) bad.push(j + ' off map ' + x + ',' + y);
      else if (isRock(Math.floor(x / TILE), Math.floor(y / TILE))) bad.push(j + ' in rock ' + x + ',' + y);
    }));
    JSON.stringify(bad.slice(0, 5));
  }`));
  assert.deepEqual(bad, []);
});

test('every mech part draws as debris, flying and settled', () => {
  const g = setup(); g.run(FLY);
  const drawn = g.run(`{
    debris = [];
    for (const type of Object.keys(BODIES)) {
      const u = spawnUnit(type, ENEMY, [600, 600]);
      for (const part of Object.keys(BODIES[type].parts)) if (part !== 'torso') spawnDebris(u, part);
    }
    fly(0.3); for (const d of debris) drawDebris(d);
    fly(DEBRIS.grace); for (const d of debris) drawDebris(d);
    debris.length;
  }`);
  assert.ok(drawn >= 20, 'drew ' + drawn);
});

test('debris is deterministic', () => {
  const run = () => { const g = setup(); g.run(FLY); return g.run(`seedRandom(8); severPart(playerUnits()[2], 'legL'); fly(3); JSON.stringify(debris)`); };
  assert.equal(run(), run());
});

test('a crate does not reattach a severed part', () => {
  const g = setup();
  const got = JSON.parse(g.run(`{
    const u = playerUnits()[0];
    severPart(u, 'armL'); syncHp(u);
    units = [u]; crates = [{ x: u.x, y: u.y }]; pickUpCrates();
    JSON.stringify([u.body.parts.armL.state, u.body.parts.armL.hp, isWorking(u, 'gunL')]);
  }`));
  assert.deepEqual(got, ['severed', 0, false]);
});

test('settled debris stays until the mission ends, up to a cap', () => {
  const g = setup(); g.run(FLY);
  const got = JSON.parse(g.run(`{
    const u = playerUnits()[0];
    for (let i = 0; i < DEBRIS.max + 15; i++) { spawnDebris(u, 'armL'); fly(0.05); }
    fly(DEBRIS.grace + 1);
    const n = debris.length;
    showBriefing();
    JSON.stringify([n, DEBRIS.max, debris.length]);
  }`));
  assert.equal(got[0], got[1], 'cap');
  assert.equal(got[2], 0, 'a new battle starts clean');
});
