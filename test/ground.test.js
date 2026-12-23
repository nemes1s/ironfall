// Procedural ground: generated tiles, layered at angles and scales that never line up,
// weighted per terrain type. Painting is cosmetic, so it must not touch the sim's random().
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// Per tiled layer: how its wrap edges compare with its interior, and how much it covers.
const TILE_STATS = `JSON.stringify(GROUND_LAYERS.filter(l => l.tile).map(l => {
  const t = groundTile(l.tile), N = t.size, d = t.data;
  const px = (x, y) => (y * N + x) * 4;
  const step = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]) + Math.abs(d[a + 3] - d[b + 3]);
  let inner = 0, edge = 0, alpha = 0;
  for (let i = 0; i < N; i++) {
    edge += step(px(N - 1, i), px(0, i)) + step(px(i, N - 1), px(i, 0));
    inner += step(px(N / 2 - 1, i), px(N / 2, i)) + step(px(i, N / 2 - 1), px(i, N / 2));
  }
  for (let i = 3; i < d.length; i += 4) alpha += d[i];
  return { id: l.id, tile: l.tile, size: N, length: d.length, edge: edge / (2 * N), inner: inner / (2 * N), alpha: alpha / 255 / (N * N), opaque: !!l.opaque };
}))`;

test('every ground tile wraps without a seam', () => {
  const stats = JSON.parse(loadGame().run(TILE_STATS));
  assert.ok(stats.length >= 10, `only ${stats.length} tiled layers`);
  for (const s of stats) {
    assert.equal(s.length, s.size * s.size * 4, s.id);
    assert.ok(s.edge <= s.inner * 1.5 + 4, `${s.id}: wrap edge step ${s.edge.toFixed(1)} vs interior ${s.inner.toFixed(1)}`);
  }
});

test('base tiles are opaque; overlays cover part of their tile, not none or all of it', () => {
  for (const s of JSON.parse(loadGame().run(TILE_STATS))) {
    if (s.opaque) assert.equal(s.alpha, 1, s.id);
    else assert.ok(s.alpha > 0.03 && s.alpha < 0.7, `${s.id}: mean alpha ${s.alpha.toFixed(3)}`);
  }
});

test('tiles are the same on every load', () => {
  const bytes = () => loadGame().run(`GROUND_LAYERS.filter(l => l.tile).map(l => { let h = 0; for (const v of groundTile(l.tile).data) h = (h * 31 + v) | 0; return h; }).join()`);
  assert.equal(bytes(), bytes());
});

// Square tiles repeat every period and look the same turned 90°: two layers line up when
// their angles match mod 90° and their periods are a small-integer ratio apart.
test('no two tiled layers line up', () => {
  const layers = JSON.parse(loadGame().run(`JSON.stringify(GROUND_LAYERS.filter(l => l.tile).map(l => ({ id: l.id, angle: l.angle, period: GROUND_TILE * l.scale })))`));
  const ratios = [];
  for (let p = 1; p <= 4; p++) for (let q = 1; q <= 4; q++) ratios.push(p / q);
  for (let i = 0; i < layers.length; i++) for (let j = i + 1; j < layers.length; j++) {
    const a = layers[i], b = layers[j];
    const turn = Math.abs(((a.angle - b.angle) % 90 + 90) % 90);
    const aligned = Math.min(turn, 90 - turn) < 6;
    const commensurate = ratios.some(r => Math.abs(a.period / b.period / r - 1) < 0.03);
    assert.ok(!(aligned && commensurate), `${a.id} and ${b.id} line up: ${turn}° apart, periods ${a.period} / ${b.period}`);
  }
});

test('layers only paint where their terrain is', () => {
  const got = JSON.parse(loadGame().run(`{
    showBriefing();
    const where = { road: null, water: null, rock: null, ground: null };
    for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
      const t = terrain[tileIndex(tx, ty)];
      if (t === TERRAIN.ROAD) where.road ??= [tx, ty];
      if (t === TERRAIN.WATER) where.water ??= [tx, ty];
      if (t === TERRAIN.ROCK) where.rock ??= [tx, ty];
      if (t === TERRAIN.GROUND) where.ground ??= [tx, ty];
    }
    const w = (id, at) => layerWeight(GROUND_LAYERS.find(l => l.id === id), ...where[at]);
    JSON.stringify({
      packedRoad: w('packed', 'road'), packedGround: w('packed', 'ground'),
      bankGrain: w('grain', 'water'), bankPacked: w('packed', 'water'),
      rubbleRock: w('rubble', 'rock'),
    });
  }`));
  assert.equal(got.packedRoad, 1);
  assert.equal(got.packedGround, 0);
  assert.equal(got.bankGrain, 1, 'the bank beside the water needs ground texture');
  assert.equal(got.bankPacked, 0);
  assert.equal(got.rubbleRock, 1, 'bare corners beside the massif need rubble');
});

test('painting the ground leaves the battle random stream alone', () => {
  const g = loadGame();
  const got = JSON.parse(g.run(`{
    generateMap(MISSIONS[0].map);
    seedRandom(4242);
    paintGround(MISSIONS[0].map.seed);
    const after = rngSeed, a = JSON.stringify(trees);
    paintGround(MISSIONS[0].map.seed);
    const same = JSON.stringify(trees) === a;
    paintGround(MISSIONS[0].map.seed + 1);
    JSON.stringify({ after, same, differs: JSON.stringify(trees) !== a, trees: trees.length });
  }`));
  assert.equal(got.after, 4242, 'paintGround drew from random()');
  assert.ok(got.same, 'same seed gave different trees');
  assert.ok(got.differs, 'another seed gave the same trees');
  assert.ok(got.trees > 0);
});
