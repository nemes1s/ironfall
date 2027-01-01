// Regressions found by the playtest (playtest/). Each names the job that found it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { Driver } = require('../playtest/driver');

// mission-tactician-normal-m2-s3: a lancer next to a rock edge dropped every waypoint of
// every move order in a few frames and stood in the landing zone for the whole mission.
test('a move order from beside a wall reaches its destination', () => {
  const g = loadGame();
  const left = g.run(`{
    campaign.mission = 1; showBriefing();
    const m = units.find(u => u.type === 'lancer');
    units = [m]; m.x = 253.34280830100244; m.y = 383.9324726558798;
    m.order = 'move'; m.path = findPath(m.x, m.y, 1020, 868);
    for (let i = 0; i < 30 * 30 && m.path.length; i++) update(1 / 30);
    Math.round(Math.hypot(m.x - 1020, m.y - 868));
  }`);
  assert.ok(left < 48, `stopped ${left}px short`);
});

// Same class, everywhere: from spots hugging rock or water, a mech sent anywhere reachable
// gets there, also while a crowd jostles it (mission-tactician-hard-m2-s5).
const arrivals = jostle => () => {
  const g = loadGame();
  g.run(`globalThis.JOSTLE = ${jostle};`);
  const failures = g.run(`{
    const bad = [];
    for (let mission = 0; mission < MISSIONS.length; mission++) {
      campaign.mission = mission; showBriefing();
      seedRandom(4242 + mission);
      const mech = units.find(u => u.type === 'bulwark');
      const edgeTiles = [];
      for (let ty = 1; ty < MAP_H - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++)
        if (isWalkable(tx, ty) && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => !isWalkable(tx + dx, ty + dy)))
          edgeTiles.push([tx, ty]);
      for (let trial = 0; trial < 60; trial++) {
        const [sx, sy] = edgeTiles[Math.floor(random() * edgeTiles.length)];
        const [gx, gy] = edgeTiles[Math.floor(random() * edgeTiles.length)];
        const x = (sx + 0.05 + random() * 0.9) * TILE, y = (sy + 0.05 + random() * 0.9) * TILE;
        const dest = [(gx + 0.5) * TILE, (gy + 0.5) * TILE];
        units = [mech]; mech.x = x; mech.y = y; mech.order = 'move';
        mech.path = findPath(x, y, dest[0], dest[1]);
        if (!mech.path.length) continue; // unreachable: nothing to walk
        const end = mech.path.at(-1);
        for (let i = 0; i < 30 * 120 && mech.path.length; i++) {
          update(1 / 30);
          const px = mech.x + (random() - 0.5) * JOSTLE, py = mech.y + (random() - 0.5) * JOSTLE;
          if (JOSTLE && isWalkableAt(px, py)) { mech.x = px; mech.y = py; } // as separateUnits does
        }
        const short = Math.hypot(mech.x - end[0], mech.y - end[1]);
        if (short > 48) bad.push('M' + (mission + 1) + ' from ' + x.toFixed(1) + ',' + y.toFixed(1) + ' to ' + end.map(Math.round) + ': ' + Math.round(short) + 'px short');
      }
    }
    bad;
  }`);
  assert.deepEqual(Array.from(failures), [], `${failures.length} orders stopped short`);
};
test('move orders arrive from wall-hugging spots on every map', arrivals(0));
test('move orders arrive while a crowd jostles the mech', arrivals(4));

// mission-tactician-hard-m2-s5: a mech killed by a shot this frame stays in `units` until the
// next tick; pressing its number key, Q or clicking it selected the wreck, which stayed selected.
test('a mech destroyed this frame cannot be selected', () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; damage(playerUnits()[0], 1e6, null);`); // dies mid-frame, as in updateShots
  const picked = [];
  for (const key of ['1', 'q']) {
    g.run('selected = new Set()');
    g.dispatchWindow('keydown', { key, target: {}, preventDefault() {} });
    g.dispatchWindow('keyup', { key, target: {}, preventDefault() {} });
    picked.push(g.run(`[...selected].some(id => units.find(u => u.id === id).hp <= 0)`));
  }
  assert.deepEqual(picked, [false, false], 'key 1 / Q selected the wreck');
});

// mission-rusher-easy-m2-s5, mission-tactician-easy-m1-s4: formation slots near the map edge
// collapse together; a squadmate pinned at the edge kept the mortar 5 px off its spot, and it
// walked in place forever.
test('a mech whose spot a squadmate blocks stops next to it', () => {
  const g = loadGame();
  const moving = g.run(`{
    campaign.mission = 1; showBriefing();
    const [hare, bulwark, lancer, mortar] = playerUnits();
    const place = (u, x, y) => { u.x = x; u.y = y; u.path = []; u.order = null; };
    place(hare, 2047.33, 867.12); place(bulwark, 2031.74, 819.89); place(lancer, 2028.25, 912.31); place(mortar, 2028.06, 883.31);
    mortar.order = 'move'; mortar.path = [[2032, 880]];
    units = [hare, bulwark, lancer, mortar];
    for (let i = 0; i < 30 * 10; i++) update(1 / 30);
    units.filter(u => u.path.length).map(u => u.type);
  }`);
  assert.deepEqual(Array.from(moving), [], 'still walking in place');
});

// campaign-tactician-easy-s1: two squadmates crowded the mortar's last waypoint and held it
// 15px off, just past its own 14px "stop beside them" reach; it walked in place for good.
test('a mech held just short of a crowded spot settles beside it', () => {
  const g = loadGame();
  const moving = g.run(`{
    campaign.mission = 1; showBriefing();
    const [hare, bulwark, lancer, mortar] = playerUnits();
    const place = (u, x, y) => { u.x = x; u.y = y; u.path = []; u.order = null; };
    place(hare, 802.27, 447.94); place(bulwark, 832, 436.67); place(lancer, 755.21, 430); place(mortar, 805.34, 421.05);
    mortar.order = 'move'; mortar.path = [[816, 432]];
    units = [hare, bulwark, lancer, mortar];
    for (let i = 0; i < 30 * 8; i++) update(1 / 30);
    units.filter(u => u.path.length).map(u => u.type);
  }`);
  assert.deepEqual(Array.from(moving), [], 'still walking in place');
});

// mission-tactician-easy-m2-s3: a route ran between two fuel barrels too close for a bulwark
// to pass; structures never move, so it pushed against them forever.
test('routes go around structures a mech cannot squeeze past', () => {
  const g = loadGame();
  const left = g.run(`{
    campaign.mission = 1; showBriefing();
    const m = units.find(u => u.type === 'bulwark'), barrels = units.filter(u => u.type === 'barrel' && distance(u, { x: 1790, y: 1120 }) < 60);
    units = [m, ...barrels]; m.x = 1783; m.y = 1160; m.order = 'move'; m.path = findPath(m.x, m.y, 2032, 624);
    for (let i = 0; i < 30 * 30 && m.path.length; i++) update(1 / 30);
    barrels.length + ':' + Math.round(Math.hypot(m.x - 2032, m.y - 624));
  }`);
  assert.match(left, /^2:/, 'scenario needs the two barrels');
  assert.ok(+left.split(':')[1] < 48, `stopped ${left.split(':')[1]}px short`);
});

// mission-rusher-easy-m2-s5: the squad's routes shared a corner waypoint; they crowded
// round it, none could get within reach of it, and all four stood there.
test('a squad sharing a route waypoint gets past it', () => {
  const g = loadGame();
  const left = g.run(`{
    campaign.mission = 1; showBriefing();
    const at = { hare: [1679.42, 1402.52, [2012, 860]], bulwark: [1707.65, 1395.44, [2032, 816]],
      lancer: [1656.95, 1387.85, [2012, 900]], mortar: [1683.08, 1375.28, [2032, 880]] };
    units = units.filter(u => at[u.type] && u.team === PLAYER);
    for (const u of units) { const [x, y, dest] = at[u.type]; u.x = x; u.y = y; u.order = 'move'; u.path = [[1680, 1392], dest]; }
    for (let i = 0; i < 30 * 30 && units.some(u => u.path.length); i++) update(1 / 30);
    JSON.stringify(units.map(u => u.type + ' ' + Math.round(Math.hypot(u.x - at[u.type][2][0], u.y - at[u.type][2][1]))));
  }`);
  const far = JSON.parse(left).filter(s => +s.split(' ')[1] >= 48);
  assert.equal(JSON.parse(left).length, 4, 'scenario needs the four mechs');
  assert.deepEqual(far, [], `stopped short: ${left}`);
});

// mission-tactician-hard-m2-s5: a lancer planned a fresh route beside a rock corner, a
// crowd then pushed it 0.26 px so the new route clipped the corner, and it dropped the order.
test('a mech pushed right after planning a route still arrives', () => {
  const g = loadGame();
  const left = g.run(`{
    campaign.mission = 1; showBriefing();
    const m = units.find(u => u.type === 'lancer');
    units = [m]; m.x = 1118.63; m.y = 1054.78; m.order = 'move'; m.path = [[1392, 1072], [1476, 1052]];
    update(1 / 30);
    m.y -= 0.26; // the crowd push separateUnits gave it that frame
    for (let i = 0; i < 30 * 30 && m.path.length; i++) update(1 / 30);
    Math.round(Math.hypot(m.x - 1476, m.y - 1052));
  }`);
  assert.ok(left < 48, `stopped ${left}px short`);
});

// mission-tactician-easy-m1-s4 (hud-blocked): the camera stopped 20px past the map's south
// corner, so ground along the south edges stayed under the unit cards and minimap.
// Narrow windows stack the cards above the minimap (style.css @media), covering more.
// The panels keep their size while the world zooms, so check both zoom limits too.
test('every walkable tile can be scrolled to a spot the HUD does not cover', () => {
  const sizes = [[1280, 800], [1024, 640], [800, 600], [591, 684], [390, 844], [844, 390], [667, 375]];
  for (const [width, height] of sizes) for (let mission = 0; mission < 3; mission++) for (const zoom of ['ZOOM_MIN', 'ZOOM_MAX']) {
    const g = loadGame({ width, height });
    g.run(`campaign.mission = ${mission}; showBriefing(); camera.zoom = ${zoom}`);
    const tiles = JSON.parse(g.run(`{
      const out = [];
      for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) if (isWalkable(tx, ty)) out.push([(tx + 0.5) * TILE, (ty + 0.5) * TILE]);
      JSON.stringify(out);
    }`));
    const d = new Driver(g, { rng: Math.random });
    const covered = tiles.filter(([x, y]) => !d.aimAt(x, y));
    assert.deepEqual(covered.slice(0, 5), [], `${width}x${height} M${mission + 1} ${zoom}: ${covered.length} of ${tiles.length} walkable tiles stay under the HUD`);
  }
});

// mission-rusher-hard-m3-s5 (timeout): the last Lancer lost a leg and its other actuator, so
// it stood alive for good while the only enemies left were turrets, a bunker and a parked
// tank. The battle could never end.
test('a lance that can no longer walk does not stall the mission', () => {
  const { playJob } = require('../playtest/play');
  const r = playJob('mission-rusher-hard-m3-s5');
  assert.deepEqual(r.findings.filter(f => f.kind === 'timeout').map(f => f.detail), []);
});

// mission-tactician-hard-m1-s4 (timeout): a lone Hare lost both guns and stood for good. A
// crate could repair one, but the bot only went for crates it could see, and only when hurt.
test('the tactician sends a disarmed mech to a crate it saw, however far', () => {
  const { PERSONAS } = require('../playtest/bots');
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    const h = units.find(u => u.type === 'hare');
    units = [h]; crates = [{ x: h.x + 900, y: h.y - 100 }]; visible.fill(1);`);
  const d = new Driver(g, { rng: Math.random }), bot = PERSONAS.tactician();
  bot.think(d, d.view()); // armed: sees the crate, has no use for it
  g.run(`units[0].body.modules.gunL.hp = 0; units[0].body.modules.gunR.hp = 0; visible.fill(0);`);
  bot.think(d, d.view());
  const [dest, crate] = JSON.parse(g.run('JSON.stringify([units[0].path.at(-1) ?? null, crates[0]])'));
  assert.ok(dest && Math.hypot(dest[0] - crate.x, dest[1] - crate.y) < 40, 'walking to ' + JSON.stringify(dest) + ', crate ' + JSON.stringify(crate));
});

// Silent running is a key a player has: the tactician scouts with it and drops it to fight.
test('the tactician scouts silently and goes loud when fighting', () => {
  const { PERSONAS } = require('../playtest/bots');
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;`);
  const d = new Driver(g, { rng: Math.random }), bot = PERSONAS.tactician();
  const quiet = () => g.run('playerUnits().map(u => !!u.silent).join()');
  bot.think(d, d.view()); // nothing in sight at the start
  assert.equal(quiet(), 'true,true,true,true');
  g.run(`const h = playerUnits()[0], e = units.find(u => u.type === 'raider');
    e.x = h.x + 120; e.y = h.y; updateSenses(PLAYER, true);`);
  bot.think(d, d.view());
  assert.equal(quiet(), 'false,false,false,false');
});

// mission-rusher-normal-m3-s2 (timeout): a lone mortar lost both tubes and the rusher ordered
// it to attack the bunker for the rest of the mission instead of looking for a repair.
test('the rusher stops attacking and goes for a crate when it has no gun left', () => {
  const { PERSONAS } = require('../playtest/bots');
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    const h = units.find(u => u.type === 'hare'), e = units.find(u => u.type === 'raider');
    units = [h, e]; e.x = h.x + 150; e.y = h.y; crates = [{ x: h.x + 300, y: h.y - 100 }]; visible.fill(1);
    h.body.modules.gunL.hp = 0; h.body.modules.gunR.hp = 0; updateSenses(PLAYER, true);`);
  const d = new Driver(g, { rng: Math.random }), bot = PERSONAS.rusher();
  bot.think(d, d.view());
  const [order, dest, crate] = JSON.parse(g.run('JSON.stringify([units[0].order, units[0].path.at(-1) ?? null, crates[0]])'));
  assert.equal(order, 'move');
  assert.ok(dest && Math.hypot(dest[0] - crate.x, dest[1] - crate.y) < 40, 'walking to ' + JSON.stringify(dest));
});

// A lone enemy behind a wall of rock, with one lance mech far away and one drone of `kind` near it.
function droneWatch(kind) {
  const { Watcher } = require('../playtest/invariants');
  const g = loadGame();
  g.run("campaign = newCampaign(); showBriefing(); phase = 'play'; overlay.hidden = true;");
  const watcher = new Watcher(g);
  g.run(`globalThis.m = playerUnits().find(u => u.type === 'mortar');
    globalThis.foe = spawnUnit('jammer', ENEMY, [600, 600]);
    units = [m, foe]; tracks = [new Map(), new Map()]; clouds = []; drones = [];
    terrain.fill(TERRAIN.GROUND);
    for (let y = 0; y < MAP_H; y++) terrain[y * MAP_W + Math.floor(500 / TILE)] = TERRAIN.ROCK;
    Object.assign(m, { x: 100, y: 1400 }); Object.assign(foe, { x: 600, y: 600 });
    globalThis.d = { id: -99, drone: true, kind: '${kind}', team: PLAYER, sourceId: m.id, x: 400, y: 600, z: 80, life: 20, hp: 16, angle: 0, targetId: foe.id, spot: { x: 400, y: 600 } };
    drones.push(d); emit('droneLaunch', { unit: m, drone: d });`);
  return { g, found: kind => watcher.check().filter(f => f.kind === kind).map(f => f.detail ?? JSON.stringify(f)) };
}

// campaign-refitter-easy-s1: a relay drone's passive reading over rock counted as a ground reading.
test('a relay drone hearing an emitter over rock is an aerial reading', () => {
  const { g, found } = droneWatch('relay');
  g.run('updateSenses(PLAYER, true)');
  assert.equal(g.run('tracks[PLAYER].get(foe.id)?.age'), 0, 'relay heard nothing');
  assert.deepEqual(found('perception'), []);
});

// campaign-refitter-normal-s1: the oracle did not know spotter drones paint for laser rockets.
test('a laser rocket may steer onto a target a spotter drone paints', () => {
  const { g, found } = droneWatch('spotter');
  const steer = `emit('steer', { missile: { weapon: 'laserRocket', team: PLAYER, sourceId: m.id, targetId: foe.id }, at: [600, 600, 10] })`;
  assert.ok(g.run(`hasContact('laser', PLAYER, m, foe)`));
  g.run(steer);
  assert.deepEqual(found('missile'), []);
  g.run(`d.targetId = null; ${steer}`);
  assert.equal(found('missile').length, 1, 'steering with nothing painted went unflagged');
});

test('drawing the scorch mark of a wreck leaves the battle\'s random numbers alone', () => {
  const g = loadGame();
  assert.equal(g.run(`showBriefing(); { const was = rngSeed; markWreck(500, 500, 20); rngSeed === was; }`), true);
});
