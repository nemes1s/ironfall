// Unit skins: generated maps, cosmetic wear (soot, dirt, heat), hit stamps.
// Wear reads the battle; it never writes it, and never draws the sim's random().
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;`);
  return g;
};

const TILE_STATS = `(() => {
  const t = skinTile('grain'), N = t.size, d = t.data;
  const px = (x, y) => (y * N + x) * 4;
  const step = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]);
  let inner = 0, edge = 0, sum = 0, sum2 = 0;
  for (let i = 0; i < N; i++) {
    edge += step(px(N - 1, i), px(0, i)) + step(px(i, N - 1), px(i, 0));
    inner += step(px(N / 2 - 1, i), px(N / 2, i)) + step(px(i, N / 2 - 1), px(i, N / 2));
  }
  for (let i = 0; i < d.length; i += 4) { const v = d[i]; sum += v; sum2 += v * v; }
  const n = N * N, mean = sum / n;
  return { size: N, edge: edge / (2 * N), inner: inner / (2 * N), std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), mean };
})()`;

test('skin grain wraps without a seam and is not a flat fill', () => {
  const s = json(setup(), TILE_STATS);
  assert.equal(s.size, 64);
  assert.ok(s.std > 10, `grain std ${s.std}`);
  assert.ok(s.edge <= s.inner * 1.5 + 4, `wrap edge ${s.edge} vs interior ${s.inner}`);
});

test('skin maps are the same on every load', () => {
  const hash = () => setup().run(`let h = 0; for (const v of skinTile('grain').data) h = (h * 31 + v) | 0; h`);
  assert.equal(hash(), hash());
});

test('wear never draws from the battle stream', () => {
  const g = setup();
  g.run(`seedRandom(123); const u = playerUnits()[0];
    damage(u, 20, null, { types: { kinetic: 0.2, thermal: 0.8, em: 0 }, at: { part: 'torso' } });
    tickWear(u, 0.5); wearPalette(u, 'torso', TEAM_COLORS[0]);`);
  assert.equal(g.run('random()'), g.run('seedRandom(123), random()'));
});

test('a thermal hit chars the struck part', () => {
  const g = setup();
  const soot = json(g, `(() => {
    const u = playerUnits()[0];
    damage(u, 24, null, { types: { kinetic: 0, thermal: 1, em: 0 }, at: { part: 'torso' } });
    return wearOf(u).soot.torso || 0;
  })()`);
  assert.ok(soot > 0.15, `torso soot ${soot}`);
});

test('walking scrub dirties a mech faster than standing on open ground', () => {
  const g = setup();
  const dirt = json(g, `(() => {
    const u = playerUnits()[0];
    const stand = () => { u.moveBlend = 0; for (let i = 0; i < 30; i++) tickWear(u, 0.1); return wearOf(u).dirt; };
    const walk = tile => {
      wearClear(u);
      // Park on a tile of that terrain.
      outer: for (let ty = 1; ty < MAP_H - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++)
        if (terrain[tileIndex(tx, ty)] === tile) { u.x = (tx + 0.5) * TILE; u.y = (ty + 0.5) * TILE; break outer; }
      u.moveBlend = 1;
      for (let i = 0; i < 30; i++) tickWear(u, 0.1);
      return wearOf(u).dirt;
    };
    wearClear(u);
    for (let ty = 1; ty < MAP_H - 1; ty++) for (let tx = 1; tx < MAP_W - 1; tx++)
      if (terrain[tileIndex(tx, ty)] === TERRAIN.GROUND) { u.x = (tx + 0.5) * TILE; u.y = (ty + 0.5) * TILE; ty = MAP_H; break; }
    const idle = stand();
    return { idle, scrub: walk(TERRAIN.SCRUB) };
  })()`);
  assert.ok(dirt.scrub > dirt.idle + 0.08, `scrub ${dirt.scrub} vs idle ${dirt.idle}`);
});

test('soot darkens a part palette; heat warms it', () => {
  const g = setup();
  const lum = hex => {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  };
  const colours = json(g, `(() => {
    const u = playerUnits()[0], base = TEAM_COLORS[0];
    wearClear(u);
    const clean = wearPalette(u, 'torso', base).armor;
    wearOf(u).soot.torso = 0.85;
    const charred = wearPalette(u, 'torso', base).armor;
    wearClear(u);
    u.body.parts.torso.heat = HEAT.limit;
    const hot = wearPalette(u, 'torso', base).armor;
    return { clean, charred, hot };
  })()`);
  assert.ok(lum(colours.charred) < lum(colours.clean) - 12, `${colours.charred} vs ${colours.clean}`);
  const hot = parseInt(colours.hot.slice(1), 16), clean = parseInt(colours.clean.slice(1), 16);
  assert.ok((hot >> 16) > (clean >> 16) + 8, `hot ${colours.hot} vs clean ${colours.clean}`);
});

test('hits leave a stamp on the struck part, capped', () => {
  const g = setup();
  const stamps = json(g, `(() => {
    const u = playerUnits()[0];
    wearClear(u);
    for (let i = 0; i < 12; i++)
      damage(u, 4, null, { types: WEAPON_DAMAGE.mg, at: { part: i % 2 ? 'armL' : 'torso' } });
    return wearOf(u).stamps;
  })()`);
  assert.ok(stamps.length >= 1 && stamps.length <= 8, `stamps ${stamps.length}`);
  assert.ok(stamps.every(s => s.part && s.kind), JSON.stringify(stamps[0]));
});

test('low graphics keeps colour wear and skips face grain', () => {
  const g = setup();
  g.run(`option;`);
  const flags = json(g, `(() => {
    setOption('graphics', 'low');
    const u = playerUnits()[0];
    wearOf(u).soot.torso = 0.7;
    return { grain: skinGrainOn(), soot: wearPalette(u, 'torso', TEAM_COLORS[0]).armor !== TEAM_COLORS[0].armor };
  })()`);
  assert.equal(flags.grain, false);
  assert.equal(flags.soot, true);
});

test('wear does not change a seeded battle', () => {
  const battle = patch => loadGame({ patch }).run(`showBriefing(); phase = 'play'; overlay.hidden = true;
      seedRandom(7); for (let i = 0; i < 40; i++) update(1 / 30);
      playerUnits().map(u => [u.x, u.y, u.hp]).join()`);
  const live = battle();
  const stub = battle({ 'js/skins.js': src => src
    .replace("on('damage', onDamageWear);", '')
    .replace("on('partLost', ({ unit, part }) => { wearOf(unit).soot[part] = 1; });", '')
    + '\nnoteSkinUnit=()=>{};tickWear=()=>{};wearPalette=(u,p,c)=>c;' });
  assert.equal(live, stub);
});
