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

// A won contract, settled by the game itself. `field` goes out and `reserve` stays in the hangar; everyone has a pilot.
// `seed` decides what becomes of a lost mech's pilot: 1e5 lives (the next random() is 0.78), 1 dies (0.00001).
function wonBattle(field, reserve, code, seed = 1e5) {
  const g = loadGame();
  return json(g, `(() => {
    startRun(4);
    campaign.ship.hull = 'hauler'; // six bays
    campaign.hangar = []; campaign.deployed = [];
    for (const type of ${JSON.stringify([...field, ...reserve])}) addHangarMech(type);
    campaign.deployed = campaign.hangar.slice(0, ${field.length}).map(m => m.id);
    applyHangarMaps();
    campaign.crew = campaign.hangar.map((m, i) => ({ ...makeCrew({ seed: 9, i }), canPilot: true, wound: 0, upkeep: 0 }));
    campaign.hangar.forEach((m, i) => { m.pilotId = campaign.crew[i].id; });
    const before = campaign.hangar.map(m => ({ id: m.id, pilot: m.pilotId }));
    takeContract(campaign.board[0].id); showBriefing(); phase = 'play';
    const unit = i => units.find(u => unitKey(u) === before[i]?.id);
    const lose = (u, torso) => { const p = torso ? u.body.parts.torso : u.body.modules.reactor; p.hp = 0; if (torso) p.state = 'destroyed'; syncHp(u); destroy(u); };
    const foe = type => { const u = spawnUnit(type, ENEMY, [500, 500]); lose(u); };
    ${code}
    rngSeed = ${seed};
    endMission(true);
    return { before, phase, deployed: campaign.deployed, crew: campaign.crew.map(c => ({ id: c.id, wound: c.wound })),
      hangar: campaign.hangar.map(m => ({ id: m.id, type: m.type, pilot: m.pilotId, torso: m.damage?.parts.torso.share ?? 1, wrecked: !!m.damage?.wrecked })) };
  })()`);
}

test('a mech recovered after a win with a short lance is still in the hangar', () => {
  const got = wonBattle(['hare', 'bulwark'], [], `foe('raider');`);
  const raider = got.hangar.find(m => m.type === 'raider');
  assert.ok(raider, JSON.stringify(got.hangar));
  assert.ok(raider.torso <= 0.5 && !raider.wrecked);
  assert.ok(got.deployed.includes(raider.id), 'there was room in the lance');
});

test('a mech lost in the battle makes room for one recovered there', () => {
  const got = wonBattle(['hare', 'bulwark', 'lancer'], ['raider', 'raider', 'raider'], `foe('brute'); lose(unit(0), true);`);
  assert.deepEqual(got.hangar.map(m => m.type).sort(), ['brute', 'bulwark', 'lancer', 'raider', 'raider', 'raider']);
});

test('a mech that stayed home keeps its damage, and its pilot is not hurt', () => {
  const got = wonBattle(['hare', 'bulwark'], ['raider'], `
    const home = floorDamage('raider'); home.parts.torso.share = 0.52;
    hangarMech(before[2].id).damage = home; campaign.damage[before[2].id] = home;`);
  assert.equal(got.hangar.find(m => m.type === 'raider').torso, 0.52);
  assert.equal(got.crew.find(c => c.id === got.before[2].pilot).wound, 0);
});

test('the pilot of a mech lost in a won battle is a casualty', () => {
  const lives = wonBattle(['hare', 'bulwark'], [], `lose(unit(0), true);`);
  assert.deepEqual(lives.hangar.map(m => m.type), ['bulwark']);
  assert.equal(lives.crew.find(c => c.id === lives.before[0].pilot).wound, 2);
  const dies = wonBattle(['hare', 'bulwark'], [], `lose(unit(0), true);`, 1);
  assert.deepEqual(dies.crew.map(c => c.id), [dies.before[1].pilot]);
});

test('an own mech whose torso is left comes home as the same mech, with its pilot', () => {
  const got = wonBattle(['hare', 'bulwark'], [], `lose(unit(0));`);
  const hare = got.hangar.find(m => m.type === 'hare');
  assert.equal(hare?.id, got.before[0].id);
  assert.equal(hare.pilot, got.before[0].pilot);
  assert.equal(hare.wrecked, false);
  assert.ok(got.deployed.includes(hare.id));
});
