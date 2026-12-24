// Targeting and movement lines: who aims at whom, where each mech is going, and never more
// than the fog lets the player know.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// The lance, and one raider in plain sight east of the Hare.
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    var me = playerUnits()[0], foe = units.find(u => u.type === 'raider');
    units = [...playerUnits(), foe];
    foe.x = me.x + 120; foe.y = me.y; updateSenses(PLAYER, true); updateSenses(ENEMY, true);
    for (const u of units) { u.path = []; u.order = null; u.targetId = -1; u.aimedAt = undefined; }`);
  return g;
};
const lines = g => JSON.parse(g.run('JSON.stringify(telegraphs())'));
const of = (g, kind) => lines(g).filter(l => l.kind === kind);

test('an attack order draws a line from the mech to its target', () => {
  const g = setup();
  assert.deepEqual(lines(g), []);
  g.run("me.order = 'attack'; me.targetId = foe.id");
  const [line] = of(g, 'attack');
  assert.equal(line.unit, g.run('me.id'));
  assert.equal(line.target, g.run('foe.id'));
  assert.deepEqual(line.to.slice(0, 2), JSON.parse(g.run('JSON.stringify([foe.x, foe.y])')));
});

test('fire at will draws its own line to whoever the mech is aiming at', () => {
  const g = setup();
  g.run('aimAndFire(me, foe, statsOf(me), 1 / 60)');
  assert.equal(of(g, 'fire')[0].target, g.run('foe.id'));
  g.run('missionTime += 1');
  assert.deepEqual(of(g, 'fire'), [], 'the line outlived the aim');
});

test('a move order draws the route to its destination', () => {
  const g = setup();
  g.run("me.order = 'move'; me.path = [[me.x + 40, me.y], [me.x + 40, me.y - 90]]");
  const [route] = of(g, 'route');
  assert.equal(route.points.length, 3);
  assert.deepEqual(route.points.at(-1), JSON.parse(g.run('JSON.stringify(me.path.at(-1))')));
});

test('an inbound enemy missile draws a threat line to the mech it is after', () => {
  const g = setup();
  g.run(`missiles.push({ ...makeMissile(foe, me, 'irMissile', [foe.x, foe.y, 24], [-1, 0, 0]), guidance: 'ir', wait: 0, team: ENEMY });`);
  const [line] = of(g, 'threat');
  assert.equal(line.target, g.run('me.id'));
  assert.deepEqual(line.from.slice(0, 2), JSON.parse(g.run('JSON.stringify([foe.x, foe.y])')));
});

test('an enemy going for a mech is telegraphed only while the player can see it', () => {
  const g = setup();
  g.run('foe.targetId = me.id');
  assert.equal(of(g, 'threat')[0].target, g.run('me.id'));
  g.run('tracks[PLAYER] = new Map()');
  assert.deepEqual(of(g, 'threat'), []);
});

test('a target that slips out of sight is drawn to its last known spot, not where it is', () => {
  const g = setup();
  g.run("me.order = 'attack'; me.targetId = foe.id");
  const spot = g.run('JSON.stringify([foe.x, foe.y])');
  g.run("tracks[PLAYER].set(foe.id, { q: 0, level: 1, x: foe.x, y: foe.y, err: 40, age: 1 }); foe.x += 300");
  assert.deepEqual(of(g, 'attack')[0].to.slice(0, 2), JSON.parse(spot));
  g.run('tracks[PLAYER] = new Map()');
  assert.deepEqual(of(g, 'attack'), []);
});

test('enemy routes stay hidden unless asked for, and each kind can be switched off', () => {
  const g = setup();
  g.run("foe.path = [[foe.x, foe.y + 80]]; me.order = 'attack'; me.targetId = foe.id");
  assert.deepEqual(of(g, 'enemyRoute'), []);
  g.run("setTune('telegraph.enemyRoute', true)");
  assert.equal(of(g, 'enemyRoute').length, 1);
  g.run("setTune('telegraph.attack', false)");
  assert.deepEqual(of(g, 'attack'), []);
  g.run("setTune('telegraph.enabled', false)");
  assert.deepEqual(lines(g), []);
});

test('the dashes flow from shooter to target as the battle runs, and hold still when it does not', () => {
  const g = setup();
  g.run("me.order = 'attack'; me.targetId = foe.id");
  const offset = () => g.run(`{
    const seen = [], real = ctx.stroke, dash = ctx.setLineDash;
    let dashed = false;
    ctx.setLineDash = d => { dashed = d.length > 0; };
    ctx.stroke = () => { if (dashed) seen.push(ctx.lineDashOffset); };
    drawTelegraphs();
    ctx.stroke = real; ctx.setLineDash = dash;
    seen[0];
  }`);
  const before = offset();
  assert.equal(offset(), before);
  g.run('missionTime += 0.5');
  const moved = offset() - before;
  assert.ok(Math.abs(moved + 0.5 * g.run("tune('telegraph.flow')") / g.run('camera.zoom')) < 1e-6, 'moved ' + moved);
});

test('an enemy route, when switched on, stops where the player stops seeing', () => {
  const g = setup();
  g.run("setTune('telegraph.enemyRoute', true); updateFog(); foe.path = [[foe.x + 1500, foe.y - 300]]");
  const [route] = of(g, 'enemyRoute');
  assert.ok(route.points.length >= 2, 'the visible start of the route is drawn');
  for (const [x, y] of route.points)
    assert.ok(g.run(`visible[tileIndex(Math.floor(${x} / TILE), Math.floor(${y} / TILE))]`), `point ${x},${y} is in the fog`);
  g.run('foe.path = [[foe.x + 20, foe.y]]');
  assert.deepEqual(of(g, 'enemyRoute')[0].points.at(-1), JSON.parse(g.run('JSON.stringify(foe.path[0])')), 'a seen destination is shown');
});

test('arrowheads, markers, per-kind strength and aim memory follow the debug menu', () => {
  const g = setup();
  g.run("selected = new Set(); me.order = 'attack'; me.targetId = foe.id; me.path = [[me.x + 40, me.y - 60]]");
  const drawn = () => g.run(`{ const seen = { alpha: [], points: [] }, { stroke, lineTo, fill } = ctx;
    ctx.stroke = () => seen.alpha.push([+ctx.globalAlpha.toFixed(3), +ctx.lineWidth.toFixed(2)]); ctx.lineTo = (x, y) => seen.points.push([+x.toFixed(1), +y.toFixed(1)]);
    drawTelegraphs(); Object.assign(ctx, { stroke, lineTo, fill }); JSON.stringify(seen) }`);
  const before = drawn();
  for (const [key, value] of [['headSize', 20], ['markerSize', 30], ['attackStrength', 0.3], ['routeWidth', 3], ['unselected', 0.2]]) {
    g.run(`setTune('telegraph.${key}', ${value})`);
    assert.notEqual(drawn(), before, key + ' changed nothing');
    g.run("resetTune('telegraph.')");
  }
  g.run("me.order = null; me.targetId = -1; aimAndFire(me, foe, statsOf(me), 1 / 60); missionTime += 1");
  assert.deepEqual(of(g, 'fire'), []);
  g.run("setTune('telegraph.memory', 2)");
  assert.equal(of(g, 'fire').length, 1);
});
