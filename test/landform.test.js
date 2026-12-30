// Generated contract ground: varied whole-map templates, analysed sites, mission shapes,
// biome rules, distinct boards, and the `site` options other features pass in.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

const HELPERS = `
var gen = (template, seed = 1, more = {}) => generateMission({ seed, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template, depth: 2, mods: [], ...more });
var all = m => [...m.spawns, ...(m.events || []).flatMap(e => e.spawns || [])];
var threat = m => all(m).reduce((n, s) => n + threatOf(s[0]) * (s[5]?.hull || 1), 0);
var goalOf = m => { const o = m.objectives.find(o => o.primary); return o.at || (o.points && o.points[0]) || (o.intel && o.intel[0]); };
var gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
var spotsOf = m => [
  ...m.start,
  ...all(m).flatMap(s => [[s[1], s[2]], ...(s[5]?.route || [])]),
  ...m.objectives.flatMap(o => [...(o.at ? [o.at] : []), ...(o.points || []), ...(o.intel || [])]),
  ...(m.events || []).flatMap(e => [...(e.march ? [e.march] : []), ...(e.crates || [])]),
];
var flood = from => {
  const seen = new Uint8Array(MAP_W * MAP_H), q = [tileIndex(...from)];
  if (!isWalkable(...from)) return seen;
  seen[q[0]] = 1;
  while (q.length) { const i = q.pop(), x = i % MAP_W, y = (i / MAP_W) | 0;
    for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
      if (isWalkable(a, b) && !seen[tileIndex(a, b)]) { seen[tileIndex(a, b)] = 1; q.push(tileIndex(a, b)); } }
  return seen;
};
var fight = m => { MISSIONS[0] = m; startMission(m, t => UNIT_TYPES[t]); phase = 'play'; };
`;

// Shape numbers of one generated map, read from the terrain alone.
const MEASURE = `
function measureMap(m) {
  generateMap(m.map);
  const W = MAP_W, H = MAP_H, N = W * H, t = terrain;
  const open = i => t[i] !== 1 && t[i] !== 2;
  const s = m.start[0], o = m.objectives.find(o => o.primary);
  const goal = o.at || (o.points && o.points[0]) || (o.intel && o.intel[0]);
  const a = s[1] * W + s[0], b = goal[1] * W + goal[0];
  const direct = Math.hypot(s[0] - goal[0], s[1] - goal[1]);
  // octile walk length, two-pass relaxation via buckets
  const walk = blocked => {
    const d = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), q = [a];
    d[a] = 0;
    for (let k = 0; k < q.length; k++) {
      const i = q[k], x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy, j = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !open(j) || blocked[j]) continue;
        if (dx && dy && (!open(i + dx) || !open(i + dy * W))) continue;
        const c = d[i] + (dx && dy ? 1.414 : 1);
        if (c < d[j] - 1e-3) { d[j] = c; from[j] = i; q.push(j); }
      }
    }
    const path = [];
    if (d[b] < 1e9) for (let i = b; i !== a && i >= 0; i = from[i]) path.push(i);
    return { len: d[b], path };
  };
  // Approaches: further routes once each found route is closed off.
  const blocked = new Uint8Array(N);
  const first = walk(blocked);
  let ways = 1, r = first;
  while (ways < 6) {
    for (const i of r.path) {
      const x = i % W, y = (i / W) | 0;
      if (Math.hypot(x - s[0], y - s[1]) < 7 || Math.hypot(x - goal[0], y - goal[1]) < 7) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        if (inBounds(x + dx, y + dy)) blocked[(y + dy) * W + x + dx] = 1;
    }
    r = walk(blocked);
    if (r.len > first.len * 1.5 + 4) break;
    ways++;
  }
  let sight = 0, rays = 0;
  for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) {
    if (!open(y * W + x)) continue;
    for (let k = 0; k < 8; k++) {
      const cx = Math.cos(k * 0.785), cy = Math.sin(k * 0.785);
      let n = 0;
      for (; n < 20; n++) { const px = Math.round(x + cx * n), py = Math.round(y + cy * n); if (!inBounds(px, py) || t[py * W + px] === 1) break; }
      sight += n; rays++;
    }
  }
  const mix = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) mix[t[i]]++;
  return { detour: first.len / direct, ways, sight: sight / rays, mix: mix.map(v => v / N), roads: m.map.roads.length, direct };
}
`;

const game = () => { const g = loadGame(); g.run(HELPERS + MEASURE); return g; };
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
const sd = v => { const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); };
const share = (v, f) => v.filter(f).length / v.length;

test('generated maps differ in detour, approaches, sight lines and terrain mix', () => {
  const g = game();
  const rows = json(g, `Array.from({ length: 96 }, (_, i) => measureMap(gen(CONTRACT_TEMPLATES[i % 12], i + 1, { world: WORLDS[(i * 7 + (i >> 2)) % 18].id, depth: i % 6 })))`);
  const detour = rows.map(r => r.detour), ways = rows.map(r => r.ways), sight = rows.map(r => r.sight);
  const mix = k => rows.map(r => r.mix[k]);
  const got = {
    winding: share(detour, d => d > 1.15), straight: share(detour, d => d < 1.12),
    oneWay: share(ways, w => w === 1), fewWays: share(ways, w => w <= 2), manyWays: share(ways, w => w >= 4),
    sightSd: sd(sight), mixSd: sd(mix(1)) + sd(mix(2)) + sd(mix(3)),
    road: mean(mix(4)), roads: mean(rows.map(r => r.roads)),
  };
  const say = JSON.stringify(got);
  assert.ok(got.winding >= 0.2, 'too few winding routes: ' + say);
  assert.ok(got.straight >= 0.2, 'too few direct routes: ' + say);
  // The old generator gave nearly every map three or more ways in.
  assert.ok(got.oneWay >= 0.1 && got.fewWays >= 0.4 && got.manyWays >= 0.15, 'approach counts too alike: ' + say);
  assert.ok(got.sightSd > 2, 'sight lines too alike: ' + say);
  assert.ok(got.mixSd > 0.28, 'terrain mix too alike: ' + say);
  assert.ok(got.roads <= 3.5 && got.road < 0.08, 'too much road: ' + say);
});

test('about ten whole-map templates, each varied and playable', () => {
  const g = game();
  const got = json(g, `(() => {
    const out = {}, frames = new Set();
    for (const layout of Object.keys(LAYOUTS)) {
      const seen = new Set(); let rock = 0, least = 1e9, wrong = 0;
      for (let s = 1; s <= 10; s++) {
        const m = gen(CONTRACT_TEMPLATES[s], s, { world: WORLDS[s].id, site: { layouts: [layout] } });
        if (m.layout !== layout) wrong++;
        generateMap(m.map);
        seen.add(Array.from(terrain).join(''));
        rock = Math.max(rock, terrain.filter(t => t === TERRAIN.ROCK).length);
        least = Math.min(least, flood(m.start[0]).reduce((a, b) => a + b, 0));
        frames.add(m.map.landform?.frame);
      }
      out[layout] = { seen: seen.size, rock, least, wrong };
    }
    return { out, frames: [...frames] };
  })()`);
  const ids = Object.keys(got.out);
  assert.ok(ids.length >= 10, 'only ' + ids.length + ' layouts');
  for (const old of ['pass', 'crossing', 'canyon', 'pincer', 'basin', 'flats', 'isles', 'thicket']) assert.ok(!ids.includes(old), 'old layout ' + old);
  for (const [id, r] of Object.entries(got.out)) {
    assert.equal(r.wrong, 0, id);
    assert.equal(r.seen, 10, id + ' repeats itself');
    assert.ok(r.rock < 1100, id + ' rock ' + r.rock);
    assert.ok(r.least >= 1000, id + ' walkable ' + r.least);
  }
  for (const f of ['full', 'long', 'elbow', 'diagonal']) assert.ok(got.frames.includes(f), 'no ' + f + ' field: ' + got.frames);
});

test('every spawn, route, wave and objective is reachable on every template and shape', () => {
  const g = game();
  const bad = json(g, `(() => {
    const bad = [], shapes = ['push', 'centre', 'long', 'loop', 'ambush'], layouts = Object.keys(LAYOUTS), biomes = Object.keys(BIOMES);
    const check = (m, label) => {
      generateMap(m.map);
      const seen = flood(m.start[0]);
      for (const t of spotsOf(m)) if (!Number.isInteger(t[0]) || !Number.isInteger(t[1]) || !inBounds(t[0], t[1]) || !seen[tileIndex(t[0], t[1])]) bad.push(label + ' unreachable ' + t);
      if (new Set(m.start.map(String)).size !== 4) bad.push(label + ' stacked start');
      let loose = 0;
      for (let i = 0; i < terrain.length; i++) if (WALKABLE.includes(terrain[i]) && !seen[i]) loose++;
      if (loose) bad.push(label + ' ' + loose + ' cut-off tiles');
      if (terrain.filter(t => t === TERRAIN.ROCK).length >= 1100) bad.push(label + ' too much rock');
      if (JSON.stringify(m.map).length > 3000) bad.push(label + ' map too big ' + JSON.stringify(m.map).length);
    };
    let n = 0;
    for (const layout of layouts) for (const shape of shapes) for (let k = 0; k < 3; k++, n++) {
      const t = CONTRACT_TEMPLATES[n % 12];
      check(gen(t, n + 1, { depth: n % 10, mods: [['patrols', 'fuel'], ['reserve', 'resupply'], ['counter']][k], site: { layouts: [layout], shape, biome: biomes[n % 6], reserve: k === 0 } }), [layout, shape, t].join(' '));
    }
    startRun(4);
    for (let i = 0; i < 40; i++, n++) check(gen(CONTRACT_TEMPLATES[i % 12], 500 + i, { world: WORLDS[i % 18].id, depth: i % 8, mods: undefined, risk: 'high' }), 'two ' + i);
    return bad.slice(0, 15);
  })()`);
  assert.deepEqual(bad, []);
});

test('objectives sit on analysed ground and built places stand at them', () => {
  const g = game();
  const got = json(g, `(() => {
    const count = {}, built = new Set(); let gates = 0, caches = 0;
    for (let s = 1; s <= 30; s++) {
      const gate = gen('gate', s, { world: WORLDS[s % 18].id }), cache = gen('cache', s, { world: WORLDS[(s + 5) % 18].id });
      for (const m of [gate, cache]) {
        for (const [k] of m.map.landform?.sites || []) count[k] = (count[k] || 0) + 1;
        for (const [k] of m.map.landform?.built || []) built.add(k);
      }
      const on = (m, at, kinds) => (m.map.landform?.sites || []).some(([k, x, y]) => kinds.includes(k) && gap([x, y], at) <= 3);
      if (on(gate, gate.objectives[0].intel[0], ['choke', 'ford'])) gates++;
      if (on(cache, cache.objectives[0].at, ['deadend'])) caches++;
    }
    return { count, built: [...built].sort(), gates, caches };
  })()`);
  for (const k of ['choke', 'ford', 'clearing', 'deadend']) assert.ok(got.count[k] > 0, 'no ' + k + ': ' + JSON.stringify(got));
  assert.ok(got.gates >= 18, 'gates on a pass: ' + got.gates);
  assert.ok(got.caches >= 12, 'caches in a dead end: ' + got.caches);
  assert.deepEqual(got.built, ['bridge', 'compound', 'ruins', 'trenches']);
});

test('mission shapes place drop and targets differently', () => {
  const g = game();
  const got = json(g, `(() => {
    const out = {};
    for (const shape of ['push', 'centre', 'long', 'loop', 'ambush']) {
      const rows = [];
      for (let s = 1; s <= 12; s++) {
        const m = gen('sweep', s, { world: WORLDS[s].id, site: { shape } });
        const d = m.start[0], sites = m.objectives[0].intel;
        const bearings = sites.map(p => Math.atan2(p[1] - d[1], p[0] - d[0])).sort((a, b) => a - b);
        const hole = Math.max(...bearings.map((b, i) => (i ? b - bearings[i - 1] : b + 2 * PI - bearings[bearings.length - 1])));
        const foes = m.spawns.filter(r => UNIT_TYPES[r[0]].weapon).map(r => gap(d, [r[1], r[2]]));
        rows.push({ ok: m.shape === shape, off: gap(d, [32, 24]), far: gap(d, sites[0]), near: Math.min(...foes), around: 2 * PI - hole, roads: m.map.roads.length });
      }
      out[shape] = rows;
    }
    const back = [];
    for (let s = 1; s <= 10; s++) { const m = gen('extract', s, { site: { shape: 'loop' } }); back.push(gap(m.start[0], m.objectives[1].at) < gap(m.start[0], m.objectives[0].at)); }
    const rolled = new Set(Array.from({ length: 60 }, (_, i) => gen(CONTRACT_TEMPLATES[i % 12], i + 1).shape));
    return { out, back: back.filter(Boolean).length, rolled: [...rolled].sort() };
  })()`);
  assert.deepEqual(got.rolled, ['ambush', 'centre', 'long', 'loop', 'push']);
  const avg = (s, k) => mean(got.out[s].map(r => r[k]));
  for (const [s, rows] of Object.entries(got.out)) assert.ok(rows.every(r => r.ok), s + ' ignored');
  const say = JSON.stringify(Object.fromEntries(Object.keys(got.out).map(s => [s, ['off', 'far', 'near', 'around', 'roads'].map(k => +avg(s, k).toFixed(1))])));
  assert.ok(avg('centre', 'off') < 10 && avg('push', 'off') > 15, say);
  assert.ok(avg('centre', 'around') > avg('push', 'around') + 0.8, say);
  assert.ok(avg('long', 'far') > avg('push', 'far') + 5, say);
  assert.ok(avg('ambush', 'far') < avg('push', 'far') - 5, say);
  assert.ok(Math.min(...got.out.ambush.map(r => r.near)) >= 12, 'ambush starts in a fight: ' + say);
  assert.ok(got.back >= 8, 'loop extract returns: ' + got.back);
  assert.ok(avg('loop', 'roads') >= 3, say);
});

test('a board never repeats a layout and avoids the last one played', () => {
  const g = game();
  const got = json(g, `(() => {
    let repeats = 0, again = 0, kept = 0;
    startRun(1);
    for (let seed = 1; seed <= 40; seed++) {
      campaign = newRun(seed); campaign.world = WORLDS[seed % 18].id; refreshBoard();
      const layouts = campaign.board.map(c => c.mission.layout);
      if (new Set(layouts).size < 3) repeats++;
      const job = campaign.board[seed % 3];
      takeContract(job.id); finishContractWin();
      if (campaign.lastJob.layout === job.mission.layout) kept++;
      const next = campaign.board.map(c => c.mission.layout);
      if (next.includes(job.mission.layout)) again++;
      if (new Set(next).size < 3) repeats++;
    }
    return { repeats, again, kept };
  })()`);
  assert.deepEqual(got, { repeats: 0, again: 0, kept: 40 });
});

test('site options steer ground, approach and force', () => {
  const g = game();
  const got = json(g, `(() => {
    const ids = Object.keys(LAYOUTS), many = (site, f, n = 10, t = 'assault') => Array.from({ length: n }, (_, i) => f(gen(t, i + 1, { site })));
    const sum = v => v.reduce((a, b) => a + b, 0);
    const plain = gen('assault', 3), none = gen('assault', 3, { site: {} });
    const side = a => sum(many({ approach: a, shape: 'push' }, m => { const d = m.start[0], x = d[0] - 32, y = d[1] - 24; return (x * Math.cos(a) + y * Math.sin(a)) / (Math.hypot(x, y) || 1); })) / 10;
    const worn = gen('bounty', 3, { site: { wear: 0.8 } });
    const reserve = gen('assault', 3, { site: { reserve: true } });
    const noted = gen('assault', 3, { site: { notes: [['Ridge', 'Held by scouts']] } });
    return {
      same: JSON.stringify(plain) === JSON.stringify(none), foe: plain.foe,
      biome: gen('assault', 3, { site: { biome: 'marsh' } }).biome, badBiome: gen('assault', 3, { site: { biome: 'moon' } }).biome,
      layouts: many({ layouts: ['nope', ids[4], ids[6]] }, m => [ids[4], ids[6]].includes(m.layout)).every(Boolean),
      unknown: gen('assault', 3, { site: { layouts: ['nope'] } }).layout === plain.layout,
      avoid: many({ avoid: ids.slice(0, 8) }, m => ids.slice(8).includes(m.layout)).every(Boolean),
      avoidAll: ids.includes(gen('assault', 3, { site: { avoid: ids } }).layout),
      sides: [0, PI / 2, PI, -PI / 2, 2.4].map(side),
      doctrine: many({ doctrine: 'standoff' }, m => m.doctrine, 4).every(d => d === 'standoff'),
      weak: sum(many({ force: 0.6 }, threat)), strong: sum(many({ force: 1.5 }, threat)),
      wear: worn.spawns.filter(s => UNIT_TYPES[s[0]].kind !== 'structure').every(s => Math.abs(s[5].hull - (s[3] === 'boss' ? 1.2 : 0.8)) < 1e-6)
        && worn.spawns.filter(s => UNIT_TYPES[s[0]].kind === 'structure').every(s => !s[5]?.hull),
      reserve: reserve.events.filter(e => e.when.time === 45 && e.spawns?.length && !e.unless).length,
      mast: reserve.spawns.some(s => s[3] === 'mast'),
      notes: noted.intel.at(-1),
    };
  })()`);
  assert.equal(got.same, true);
  assert.equal(got.foe, 'kade');
  assert.equal(got.biome, 'marsh');
  assert.equal(got.badBiome, 'dust');
  for (const k of ['layouts', 'unknown', 'avoid', 'avoidAll', 'doctrine', 'wear']) assert.equal(got[k], true, k);
  for (const s of got.sides) assert.ok(s > 0.6, 'approach off: ' + got.sides);
  assert.ok(got.strong > got.weak * 1.5, JSON.stringify([got.weak, got.strong]));
  assert.equal(got.reserve, 1);
  assert.equal(got.mast, false);
  assert.deepEqual(got.notes, ['Ridge', 'Held by scouts']);
  assert.equal(g.run(`startRun(2); gen('assault', 3, { site: { doctrine: 'hammer' } }).doctrine`), 'line');
});

test('intel charts the map at the start', () => {
  const g = game();
  const got = json(g, `(() => {
    fight(gen('assault', 5));
    const dark = explored.reduce((a, b) => a + b, 0);
    fight(gen('assault', 5, { site: { intel: true } }));
    return { dark, lit: explored.every(v => v === 1), blind: visible.some(v => !v), marks: intelSpots().length };
  })()`);
  assert.ok(got.dark < 1500);
  assert.equal(got.lit, true);
  assert.equal(got.blind, true, 'charting must not lift the fog');
  assert.ok(got.marks > 0, 'charting hid the intel marks');
});

test('each biome has its own look and one terrain rule', () => {
  const g = game();
  const got = json(g, `(() => {
    const looks = new Set(), layers = new Set(), plants = new Set(), rules = {};
    for (const biome of Object.keys(BIOMES)) {
      const m = gen('assault', 8, { site: { biome, layouts: ['spine'] } });
      m.spawns = []; m.events = [];
      fight(m);
      const look = FIELDCRAFT[biome];
      looks.add(JSON.stringify(look.tint)); layers.add(JSON.stringify(fieldLayers()));
      plants.add(JSON.stringify(look.plants));
      const tiles = [...Array(MAP_W * MAP_H).keys()];
      const on = tiles.find(i => fieldZone[i] && isWalkable(i % MAP_W, (i / MAP_W) | 0));
      const off = tiles.find(i => !fieldZone[i] && terrain[i] === terrain[on]) ?? tiles.find(i => !fieldZone[i] && terrain[i] === TERRAIN.GROUND);
      const u = playerUnits()[1];
      const read = i => {
        const put = () => { u.x = (i % MAP_W + 0.5) * TILE; u.y = (((i / MAP_W) | 0) + 0.5) * TILE; };
        put();
        const sig = ['visual', 'thermal', 'radar'].map(c => signature(u, c));
        const speed = fieldSpeed(u, terrain[i] === TERRAIN.SCRUB ? SCRUB_SLOWDOWN : 1);
        for (const n of [...Object.values(u.body.parts), ...Object.values(u.body.modules)]) n.heat = 20;
        for (let k = 0; k < 20; k++) updateFieldcraft(0.05);
        return JSON.stringify([speed, sig.map(v => v.toFixed(3)), heatUnits(u).toFixed(2)]);
      };
      rules[biome] = { named: !!look.rule?.name && m.intel.some(([t]) => t === look.rule.name), count: tiles.filter(i => fieldZone[i]).length, acts: on !== undefined && read(on) !== read(off) };
    }
    return { looks: looks.size, layers: layers.size, plants: plants.size, rules };
  })()`);
  assert.deepEqual([got.looks, got.layers, got.plants], [6, 6, 6]);
  for (const [b, r] of Object.entries(got.rules)) assert.ok(r.named && r.count > 20 && r.acts, b + ' ' + JSON.stringify(r));
});

test('biome rules reach movement and sensors in a real tick', () => {
  const g = game();
  const got = json(g, `(() => {
    const stride = (biome, kind) => {
      const m = gen('assault', 8, { site: { biome, layouts: ['steppe'] } }); m.spawns = []; m.events = [];
      fight(m);
      const u = playerUnits()[1];
      terrain.fill(TERRAIN[kind]); fieldZone.fill(1);
      u.x = 600; u.y = 600; u.path = [[900, 600]];
      followPath(u, statsOf(u), 0.05);
      return u.x - 600;
    };
    const road = stride('dust', 'ROAD'), plain = stride('crags', 'ROAD');
    const m = gen('assault', 8, { site: { biome: 'foundry', layouts: ['steppe'] } }); m.spawns = []; m.events = [];
    fight(m); const u = playerUnits()[1]; fieldZone.fill(1);
    for (let k = 0; k < 100; k++) update(0.05);
    const hot = heatUnits(u);
    fight(m); fieldZone.fill(0);
    for (let k = 0; k < 100; k++) update(0.05);
    return { road, plain, hot, cool: heatUnits(playerUnits()[1]) };
  })()`);
  assert.ok(got.road > got.plain * 1.1, JSON.stringify(got));
  assert.ok(got.hot > got.cool * 1.1, JSON.stringify(got));
});

test('campaign and tour maps are unchanged, and old carved saves still load', () => {
  const g = game();
  const bytes = g.run(`[...MISSIONS, TOUR].map(m => { generateMap(m.map); return Array.from(terrain).join('') + ':' + rngSeed; }).join('|')`);
  assert.equal(crypto.createHash('sha1').update(bytes).digest('hex'), 'a78c4cd0b85a14d1f54e210254a74dfaa156ebeb');
  const got = json(g, `(() => {
    const m = gen('assault', 2);
    fight(m);
    const saved = JSON.parse(JSON.stringify(m)), before = Array.from(terrain).join('');
    generateMap(saved.map);
    const kept = Array.from(terrain).join('') === before;
    const old = { ...m, layout: 'pass', map: { seed: 9, roads: [[6, 40, 50, 10]], clearings: [[6, 40, 5], [50, 10, 6]], carve: [['ROCK', 20, 0, 40, 48, 3]], biome: { rock: 0.7, water: 0.22, scrub: 0.72 } },
      start: [[5, 40], [7, 41], [4, 38], [8, 39]], spawns: [['bunker', 50, 10, 'bunker']], objectives: [{ primary: true, type: 'destroy', tag: 'bunker', text: 'x' }], events: [] };
    delete old.shape; delete old.foe;
    fight(old); update(0.05);
    return { kept, legacy: !fieldZone && fieldLayers() === GROUND_LAYERS, road: terrain.includes(TERRAIN.ROAD) };
  })()`);
  assert.deepEqual(got, { kept: true, legacy: true, road: true });
});
