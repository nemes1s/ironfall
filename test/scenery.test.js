// Mountains and trees are generated in code. Their shape must stay honest to the sim:
// rock still stops rounds at ROCK_HEIGHT on the rock tiles, and scrub still marks slow ground.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const onMission = code => JSON.parse(loadGame().run(`{ showBriefing(); ${code} }`));

// Every vertex of the massif mesh: half a tile apart, shared by the tiles around it.
const VERTICES = `
  const all = [];
  for (let j = 0; j <= MAP_H * 2; j++) for (let i = 0; i <= MAP_W * 2; i++) {
    const v = massifVertex(i, j);
    if (!v) continue;
    const tiles = [[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([a, b]) => [Math.floor((i + a) / 2), Math.floor((j + b) / 2)]);
    all.push({ i, j, x: v[0], y: v[1], z: v[2], rim: tiles.some(([tx, ty]) => !isRock(tx, ty)) });
  }`;

test('massif: rim stays at the height that stops rounds, the inside rises to capped peaks', () => {
  const got = onMission(`${VERTICES}
    JSON.stringify({ h: ROCK_HEIGHT, peak: PEAK_HEIGHT,
      rim: all.filter(v => v.rim).map(v => v.z), inner: all.filter(v => !v.rim).map(v => v.z) });`);
  assert.ok(got.rim.length > 100 && got.inner.length > 100, `rim ${got.rim.length}, inner ${got.inner.length}`);
  assert.ok(got.rim.every(z => z === got.h), 'rim heights: ' + [...new Set(got.rim)]);
  assert.ok(got.inner.every(z => z >= got.h - 4 && z <= got.peak), 'inner out of range');
  assert.ok(Math.max(...got.inner) >= got.h + 18, 'no peaks: max ' + Math.max(...got.inner));
  assert.ok(new Set(got.inner.map(z => Math.round(z))).size > 10, 'inside is a flat plateau');
  assert.ok(got.peak < 80, 'peaks above the mortar arc');
});

// A step of (-1, -1) mesh points is straight up the screen, (TILE / 2) * ISO pixels.
test('massif: peaks never hide more behind them than a block of ROCK_HEIGHT would', () => {
  const got = onMission(`${VERTICES}
    const at = new Map(all.map(v => [v.i + ',' + v.j, v]));
    let tooTall = 0, worst = 0;
    for (const v of all.filter(v => !v.rim)) {
      let k = 1;
      while (at.get((v.i - k) + ',' + (v.j - k))?.rim === false) k++;
      const over = v.z - ROCK_HEIGHT - k * TILE / 2 * ISO;
      if (over > 0) tooTall++;
      worst = Math.max(worst, over);
    }
    JSON.stringify({ tooTall, worst });`);
  assert.equal(got.tooTall, 0, `${got.tooTall} points stick up past the back edge, worst by ${got.worst.toFixed(0)}px`);
});

test('massif: the outline is broken, and never reaches outside the rock tiles', () => {
  const got = onMission(`${VERTICES}
    const rim = all.filter(v => v.rim);
    JSON.stringify({
      moved: rim.filter(v => v.x !== v.i * TILE / 2 || v.y !== v.j * TILE / 2).length / rim.length,
      far: all.filter(v => Math.hypot(v.x - v.i * TILE / 2, v.y - v.j * TILE / 2) > 12).length,
      outside: all.filter(v => ![-0.01, 0.01].some(dx => [-0.01, 0.01].some(dy =>
        isRock(Math.floor((v.x + dx) / TILE), Math.floor((v.y + dy) / TILE))))).length,
    });`);
  assert.ok(got.moved > 0.7, `only ${(got.moved * 100).toFixed(0)}% of rim vertices leave the grid`);
  assert.equal(got.far, 0);
  assert.equal(got.outside, 0);
});

test('plants: every scrub tile has some, nowhere else, in uneven clumps of several kinds', () => {
  const got = onMission(`
    const per = new Map();
    for (const t of trees) per.set(tileIndexOf(t), (per.get(tileIndexOf(t)) ?? 0) + 1);
    let scrub = 0, bare = 0, stray = 0;
    for (let i = 0; i < terrain.length; i++) {
      if (terrain[i] === TERRAIN.SCRUB) { scrub++; if (!per.has(i)) bare++; }
      else if (per.has(i)) stray++;
    }
    JSON.stringify({ scrub, bare, stray, perTile: [...new Set(per.values())], total: trees.length,
      kinds: [...new Set(trees.map(t => TREE_SPRITES[t.sprite].kind))] });`);
  assert.ok(got.scrub > 0);
  assert.equal(got.bare, 0, 'scrub tiles with nothing on them');
  assert.equal(got.stray, 0);
  assert.ok(got.perTile.length >= 3, 'plants per tile: ' + got.perTile);
  assert.ok(got.total <= got.scrub * 4, `${got.total} plants on ${got.scrub} tiles`);
  for (const kind of ['snag', 'dead', 'pine', 'brush']) assert.ok(got.kinds.includes(kind), 'missing ' + kind);
});

// A lance mech with every other unit gone, and a tree of `kind` to walk through.
const alone = kind => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    var me = playerUnits()[0]; units = [me]; me.path = [];
    var tree = trees.find(t => TREE_SPRITES[t.sprite].kind === '${kind}');
    var far = trees.filter(t => Math.hypot(t.x - tree.x, t.y - tree.y) > 80)[0];`);
  return g;
};
const ticks = (g, n) => g.run(`for (let i = 0; i < ${n}; i++) update(1 / 60)`);
const fallOf = (g, name = 'tree') => g.run(`${name}.fall ?? 0`);

test('a mech knocks down a tree it walks into; the tree falls over, stays down, and others stand', () => {
  const g = alone('pine');
  g.run('seedRandom(77); var streamBefore = random(); seedRandom(77); me.x = tree.x; me.y = tree.y + 2');
  ticks(g, 1);
  const justHit = fallOf(g);
  ticks(g, 9);
  const midFall = fallOf(g);
  ticks(g, 60);
  assert.equal(g.run('random()'), g.run('streamBefore'), 'knocking a tree drew from the battle stream');
  assert.ok(justHit < 0.5, `tree was flat at once: ${justHit}`);
  assert.ok(midFall > justHit && midFall < 1, `no fall in progress: ${midFall}`);
  assert.equal(fallOf(g), 1, 'tree never reached the ground');
  g.run('me.x = tree.x + 300; me.y = tree.y + 300');
  ticks(g, 30);
  assert.equal(fallOf(g), 1, 'tree stood back up');
  assert.equal(fallOf(g, 'far'), 0, 'a tree nobody touched fell');
});

test('brush is trampled flat, and a vehicle crushes plants too', () => {
  const g = alone('brush');
  g.run('me.x = tree.x; me.y = tree.y');
  ticks(g, 60);
  assert.equal(fallOf(g), 1, 'brush under the mech still stands');
  const h = alone('dead');
  h.run("units = [spawnUnit('tank', ENEMY, [tree.x, tree.y])]");
  ticks(h, 60);
  assert.equal(fallOf(h), 1, 'a tank drove over the tree and it stands');
});

test('a mech walking past a tree, clear of it, leaves it standing', () => {
  const g = alone('pine');
  g.run('me.x = tree.x + statsOf(me).size + 14; me.y = tree.y');
  ticks(g, 30);
  assert.equal(fallOf(g), 0);
});

test('plant sprites: distinct, rooted, dull, and the same on every load', () => {
  const read = () => JSON.parse(loadGame().run(`JSON.stringify(TREE_SPRITES.map((s, n) => {
    const { w, h, data } = treePixels(n);
    let solid = 0, green = 0, rooted = 0, mask = '';
    for (let p = 0; p < w * h; p++) {
      const [r, g, b, a] = data.slice(p * 4, p * 4 + 4);
      mask += a > 128 ? '1' : '0';
      if (a <= 128) continue;
      solid++;
      if (g > r * 1.18 && g > b) green++;
      if (p >= w * (h - 3)) rooted++;
    }
    return { kind: s.kind, w, h, solid, green, rooted, mask, sum: data.reduce((acc, v) => (acc * 31 + v) | 0, 0) };
  }))`));
  const sprites = read();
  assert.ok(sprites.length >= 12, `${sprites.length} variants`);
  assert.equal(new Set(sprites.map(s => s.mask)).size, sprites.length, 'two variants share a silhouette');
  for (const s of sprites) {
    assert.ok(s.solid > 20, `${s.kind}: nearly empty`);
    assert.ok(s.rooted > 0, `${s.kind}: floats above the ground`);
    assert.ok(s.green / s.solid < 0.1, `${s.kind}: bright green ${(s.green / s.solid).toFixed(2)}`);
    assert.ok(s.h <= 34, `${s.kind}: ${s.h}px tall hides units`);
  }
  assert.deepEqual(read().map(s => s.sum), sprites.map(s => s.sum));
});
