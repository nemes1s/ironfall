// Jetpacks: jump order, limited fuel, range from pack kind/count and mech weight.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

const fitJets = (g, jets) => g.run(`(() => {
  enterCampaign();
  showBriefing();
  phase = 'play';
  overlay.hidden = true;
  const u = playerUnits()[0];
  const fit = { ...stockFit(u.type), ...${JSON.stringify(jets)} };
  u.body = buildBody(u.type, u.stats, fit);
  refillJets(u);
  return u.id;
})()`);

test('a jump spends fuel and a heavier mech jumps a shorter hop', () => {
  const g = loadGame();
  fitJets(g, { jetL: 'jetLight' });
  const got = json(g, `(() => {
    const hare = playerUnits().find(u => u.type === 'hare');
    const bulwark = playerUnits().find(u => u.type === 'bulwark');
    bulwark.body = buildBody('bulwark', bulwark.stats, { ...stockFit('bulwark'), jetL: 'jetLight' });
    refillJets(bulwark);
    return { hare: jumpRange(hare), bulwark: jumpRange(bulwark), fuel: hare.body.modules.jetL.fuel };
  })()`);
  assert.ok(got.hare > got.bulwark, `hare ${got.hare} should outrange bulwark ${got.bulwark}`);
  const hopped = json(g, `(() => {
    const u = playerUnits().find(u => u.type === 'hare');
    const fuel = u.body.modules.jetL.fuel;
    const dest = { x: u.x + 40, y: u.y };
    const ok = orderJump(u, dest.x, dest.y);
    for (let i = 0; i < 40; i++) update(0.05);
    return { ok, spent: fuel - u.body.modules.jetL.fuel, moved: Math.hypot(u.x - dest.x, u.y - dest.y) < 80 };
  })()`);
  assert.equal(hopped.ok, true);
  assert.ok(hopped.spent > 0, 'jump spent no fuel');
});

test('two packs jump farther than one, and a heavy pack outranges a light pack', () => {
  const g = loadGame();
  fitJets(g, { jetL: 'jetLight' });
  const got = json(g, `(() => {
    const u = playerUnits()[0];
    const one = jumpRange(u);
    u.body = buildBody(u.type, u.stats, { ...stockFit(u.type), jetL: 'jetLight', jetR: 'jetLight' });
    refillJets(u);
    const two = jumpRange(u);
    u.body = buildBody(u.type, u.stats, { ...stockFit(u.type), jetL: 'jetHeavy' });
    refillJets(u);
    const heavy = jumpRange(u);
    return { one, two, heavy };
  })()`);
  assert.ok(got.two > got.one, `two packs ${got.two} vs one ${got.one}`);
  assert.ok(got.heavy > got.one, `heavy ${got.heavy} vs light ${got.one}`);
});

test('empty fuel cannot jump, and a hop may cross rock onto walkable ground', () => {
  const g = loadGame();
  fitJets(g, { jetL: 'jetLight' });
  const got = json(g, `(() => {
    const u = playerUnits()[0];
    u.body.modules.jetL.fuel = 0;
    const dry = orderJump(u, u.x + 30, u.y);
    refillJets(u);
    // Park a rock tile between the mech and a walkable landing.
    const tx = Math.floor(u.x / TILE), ty = Math.floor(u.y / TILE);
    terrain[tileIndex(tx + 1, ty)] = TERRAIN.ROCK;
    const landX = (tx + 2 + 0.5) * TILE, landY = (ty + 0.5) * TILE;
    terrain[tileIndex(tx + 2, ty)] = TERRAIN.OPEN;
    const wet = orderJump(u, landX, landY);
    for (let i = 0; i < 50; i++) update(0.05);
    return { dry, wet, onLand: Math.hypot(u.x - landX, u.y - landY) < TILE, walkable: isWalkableAt(u.x, u.y) };
  })()`);
  assert.equal(got.dry, false);
  assert.equal(got.wet, true);
  assert.equal(got.walkable, true);
  assert.equal(got.onLand, true);
});
