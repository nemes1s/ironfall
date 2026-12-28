// Contract Run hangar, mech salvage, and the world mech market.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('a shot-out torso is never recovered as a hangar mech', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    const live = spawnUnit('raider', ENEMY, [500, 500]);
    live.body.parts.torso.hp = 0;
    live.body.parts.torso.state = 'destroyed';
    live.hp = 0;
    emit('destroy', { unit: live });
    recoverSalvage();
    return { hangar: campaign.hangar.map(m => m.type), recovered: lastSalvage.mechs || [] };
  })()`);
  assert.deepEqual(got.hangar, ['hare', 'bulwark']);
  assert.deepEqual(got.recovered, []);
});

test('a recoverable enemy mech wreck can enter the hangar damaged', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    takeContract(campaign.board[0].id);
    showBriefing();
    phase = 'play';
    const wreck = spawnUnit('raider', ENEMY, [500, 500]);
    wreck.hp = 0;
    emit('destroy', { unit: wreck });
    recoverSalvage();
    return {
      types: campaign.hangar.map(m => m.type),
      raider: campaign.hangar.find(m => m.type === 'raider'),
      cap: hangarCap(),
    };
  })()`);
  assert.ok(got.types.includes('raider'), JSON.stringify(got));
  assert.ok(got.raider.damage, 'salvaged mech should be damaged');
  assert.ok(got.types.length <= got.cap);
});

test('world mech stock is seed-stable, local, and at most two hulls', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(11);
    const a = (campaign.mechStock || []).map(s => s.type + ':' + s.price);
    startRun(11);
    const b = (campaign.mechStock || []).map(s => s.type + ':' + s.price);
    const kits = new Set(localPowers().flatMap(id => FACTIONS[id].kit).filter(t => UNIT_TYPES[t].kind === 'mech'));
    for (const t of ['hare', 'bulwark', 'lancer', 'mortar']) kits.add(t);
    return {
      a, b,
      n: (campaign.mechStock || []).length,
      local: (campaign.mechStock || []).every(s => kits.has(s.type)),
      html: (showStarMap(), dialog.innerHTML),
    };
  })()`);
  assert.deepEqual(got.a, got.b);
  assert.ok(got.n <= 2);
  assert.equal(got.local, true, JSON.stringify(got));
  assert.match(got.html, /Hangar|Mech market|Mechs for sale/i);
});

test('the hangar never exceeds the hull cap', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(2);
    const cap = hangarCap();
    for (let i = 0; i < 8; i++) addHangarMech('raider', { damaged: true });
    return { n: campaign.hangar.length, cap, deployed: campaign.deployed.length };
  })()`);
  assert.equal(got.n, got.cap);
  assert.ok(got.deployed <= 4);
});
