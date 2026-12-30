// Morphology kits: 128 extra mechs on biped / quadruped / hexapod templates.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('the catalog adds 128 mechs beyond the original six, including quads and hexes', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const mechs = Object.entries(UNIT_TYPES).filter(([, u]) => u.kind === 'mech').map(([id]) => id);
    const extra = mechs.filter(id => !['hare', 'bulwark', 'lancer', 'mortar', 'raider', 'brute'].includes(id));
    const morph = id => BODIES[id]?.morph || 'biped';
    return {
      extra: extra.length,
      quads: extra.filter(id => morph(id) === 'quad').length,
      hexes: extra.filter(id => morph(id) === 'hex').length,
      roster: ROSTER.slice(),
      campaign: (enterCampaign(), lanceTypes()),
    };
  })()`);
  assert.equal(got.extra, 128);
  assert.ok(got.quads >= 1, 'need at least one quadruped');
  assert.ok(got.hexes >= 1, 'need at least one hexapod');
  assert.deepEqual(got.roster, ['hare', 'bulwark', 'lancer', 'mortar']);
  assert.deepEqual(got.campaign, ['hare', 'bulwark', 'lancer', 'mortar']);
});

test('kit mechs are mostly bipeds, split chicken and humanoid', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const extra = Object.keys(UNIT_TYPES).filter(id => UNIT_TYPES[id].kind === 'mech' && id.startsWith('kit'));
    const morph = id => BODIES[id]?.morph || 'biped';
    const bipeds = extra.filter(id => morph(id) === 'biped');
    return {
      extra: extra.length,
      bipeds: bipeds.length,
      quads: extra.filter(id => morph(id) === 'quad').length,
      hexes: extra.filter(id => morph(id) === 'hex').length,
      chicken: bipeds.filter(id => RIGS[id].reverseKnee).length,
      humanoid: bipeds.filter(id => !RIGS[id].reverseKnee).length,
    };
  })()`);
  assert.equal(got.extra, 128);
  assert.ok(got.bipeds >= 96, 'kit bipeds ' + got.bipeds);
  assert.ok(got.quads + got.hexes <= 32, 'extra-leg kits ' + (got.quads + got.hexes));
  assert.ok(got.quads >= 1 && got.hexes >= 1, 'need a few quads and hexes');
  assert.ok(got.chicken >= 40, 'chicken bipeds ' + got.chicken);
  assert.ok(got.humanoid >= 40, 'humanoid bipeds ' + got.humanoid);
});

test('kit bipeds are not one chicken hull and one humanoid hull', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const sig = type => {
      const stats = UNIT_TYPES[type], size = stats.size;
      const u = { type, team: 0, stats, body: buildBody(type, stats, stockFit(type)),
        x: 0, y: 0, z: 0, heading: 0, torso: 0, gaitPhase: 0, moveBlend: 0, recoil: [0, 0] };
      boxLog = [];
      drawMech(u, size, RIGS[type], TEAM_COLORS[0]);
      const boxes = boxLog; boxLog = null; pendingBoxes = [];
      const mag = v => Math.hypot(v[0], v[1], v[2]);
      return boxes.filter(b => b.part === 'torso')
        .map(b => [b.part, ...b.center.map(n => (n / size).toFixed(2)),
          (mag(b.ax) / size).toFixed(2), (mag(b.ay) / size).toFixed(2), (mag(b.az) / size).toFixed(2)].join(':'))
        .sort().join('|');
    };
    const extra = Object.keys(UNIT_TYPES).filter(id => id.startsWith('kit') && (BODIES[id].morph || 'biped') === 'biped');
    const chicken = extra.filter(id => RIGS[id].reverseKnee);
    const humanoid = extra.filter(id => !RIGS[id].reverseKnee);
    return {
      chicken: new Set(chicken.map(sig)).size,
      humanoid: new Set(humanoid.map(sig)).size,
      chickenN: chicken.length, humanoidN: humanoid.length,
    };
  })()`);
  assert.ok(got.chicken >= 4, 'chicken hulls ' + got.chicken + ' of ' + got.chickenN);
  assert.ok(got.humanoid >= 4, 'humanoid hulls ' + got.humanoid + ' of ' + got.humanoidN);
});

test('kit drone bays follow role, morph and look, and kinds stay filtered', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const kinds = id => BODIES[id].mounts.bay?.kinds ?? null;
    startRun(1);
    campaign.credits = 9000;
    buyItem('reconBay'); buyItem('picketBay'); buyItem('spotterBay');
    const scout = addHangarMech('kit048');
    const hex = addHangarMech('kit088');
    const reconUid = campaign.stores.find(s => s.item === 'reconBay').uid;
    const picketUid = campaign.stores.find(s => s.item === 'picketBay').uid;
    return {
      dart: kinds('kit000'), gunbird: kinds('kit024'), bruiser: kinds('kit012'),
      quad: kinds('kit048'), hex: kinds('kit088'),
      assault: kinds('kit001'), chickenSniper: kinds('kit002'), marksman: kinds('kit022'),
      artyEven: kinds('kit003'), artyOdd: kinds('kit011'), hexArty: kinds('kit091'),
      stocked: Object.keys(BODIES).filter(id => id.startsWith('kit') && stockFit(id).bay),
      hare: BODIES.hare.mounts.bay.kinds, lancer: BODIES.lancer.mounts.bay?.kinds,
      mortar: BODIES.mortar.mounts.bay?.kinds, raider: BODIES.raider.mounts.bay?.kinds,
      bulwark: !!BODIES.bulwark.mounts.bay,
      fitQuadRecon: fitStore(scout.id, 'bay', reconUid),
      fitHexRecon: fitStore(hex.id, 'bay', reconUid),
      fitHexPicket: fitStore(hex.id, 'bay', picketUid),
      fitAssault: !!BODIES.kit001.mounts.bay,
    };
  })()`);
  assert.deepEqual(got.dart, ['recon', 'relay']);
  assert.deepEqual(got.gunbird, ['recon', 'decoy', 'relay']);
  assert.deepEqual(got.bruiser, ['picket', 'relay']);
  assert.deepEqual(got.quad, ['recon', 'picket', 'relay']);
  assert.deepEqual(got.hex, ['picket', 'relay']);
  assert.equal(got.assault, null);
  assert.equal(got.chickenSniper, null);
  assert.deepEqual(got.marksman, ['spotter', 'strike']);
  assert.deepEqual(got.artyEven, ['spotter', 'loiter', 'strike']);
  assert.equal(got.artyOdd, null);
  assert.deepEqual(got.hexArty, ['loiter', 'spotter', 'strike']);
  assert.deepEqual(got.stocked, []);
  assert.deepEqual(got.hare, ['recon', 'decoy', 'relay']);
  assert.deepEqual(got.lancer, ['spotter']);
  assert.deepEqual(got.mortar, ['spotter', 'loiter', 'strike']);
  assert.deepEqual(got.raider, ['picket']);
  assert.equal(got.bulwark, false);
  assert.equal(got.fitQuadRecon, true);
  assert.equal(got.fitHexRecon, false);
  assert.equal(got.fitHexPicket, true);
  assert.equal(got.fitAssault, false);
});

test('a quadruped has four legs and a hexapod has six, each with its own actuator', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const pick = morph => Object.keys(BODIES).find(id => BODIES[id].morph === morph);
    const legs = id => Object.keys(BODIES[id].parts).filter(p => p.startsWith('leg'));
    const acts = id => Object.values(BODIES[id].mounts).filter(m => m.accepts === 'actuator').map(m => m.part);
    const quad = pick('quad'), hex = pick('hex');
    return {
      quad, hex,
      quadLegs: legs(quad), hexLegs: legs(hex),
      quadActs: acts(quad).sort(), hexActs: acts(hex).sort(),
    };
  })()`);
  assert.ok(got.quad, 'no quadruped body');
  assert.ok(got.hex, 'no hexapod body');
  assert.equal(got.quadLegs.length, 4);
  assert.equal(got.hexLegs.length, 6);
  assert.deepEqual(got.quadActs, got.quadLegs.slice().sort());
  assert.deepEqual(got.hexActs, got.hexLegs.slice().sort());
});

test('Contract Run market and salvage can field a kit mech; campaign lance stays four bipeds', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    const kit = Object.keys(UNIT_TYPES).find(id => UNIT_TYPES[id].kind === 'mech' && BODIES[id].morph === 'quad');
    const added = addHangarMech(kit);
    campaign.deployed = [added.id];
    takeContract(campaign.board[0].id);
    showBriefing();
    const run = { type: playerUnits()[0].type, morph: BODIES[playerUnits()[0].type].morph, legs: Object.keys(playerUnits()[0].body.parts).filter(p => p.startsWith('leg')).length };
    enterCampaign();
    showBriefing();
    return { run, campaign: playerUnits().map(u => u.type), market: MARKET_MECHS.includes(kit) };
  })()`);
  assert.equal(got.run.morph, 'quad');
  assert.equal(got.run.legs, 4);
  assert.equal(got.market, true);
  assert.deepEqual(got.campaign, ['hare', 'bulwark', 'lancer', 'mortar']);
});

test('a two-mech contract keeps the old light kit; a four-mech Brannoc job can field the hex', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    const two = generateMission({ seed: 1, world: 'ashfall', employer: 'unsworn', enemy: 'brannoc', template: 'cache' });
    addHangarMech('lancer');
    addHangarMech('mortar');
    campaign.deployed = campaign.hangar.map(m => m.id);
    const fourKits = [];
    for (let seed = 1; seed <= 12; seed++) {
      const m = generateMission({ seed, world: 'ashfall', employer: 'unsworn', enemy: 'brannoc', template: 'cache' });
      fourKits.push(...m.spawns.map(s => s[0]).filter(t => String(t).startsWith('kit')));
    }
    return {
      two: two.spawns.map(s => s[0]),
      four: fourKits,
      lance: lanceSize(),
    };
  })()`);
  assert.equal(got.lance, 4);
  assert.ok(got.two.every(t => !String(t).startsWith('kit')), 'two-mech cache spawned a kit: ' + got.two.join(','));
  assert.ok(got.four.length > 0, 'four-mech Brannoc jobs never spawned a kit hex');
});

test('idle quads and hexes keep neighbouring feet apart on screen', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const feet = type => {
      const stats = UNIT_TYPES[type], rig = RIGS[type];
      const u = { type, team: 0, stats, body: buildBody(type, stats, stockFit(type)),
        x: 0, y: 0, z: 0, heading: 0.6, torso: 0.6, gaitPhase: 0, moveBlend: 0, recoil: [0, 0] };
      boxLog = [];
      drawMech(u, stats.size, rig, TEAM_COLORS[0]);
      const boxes = boxLog; boxLog = null; pendingBoxes = [];
      const at = {};
      for (const b of boxes) if (String(b.part).startsWith('leg') && b.center[2] < 2) at[b.part] = toScreen(...b.center);
      const ids = Object.keys(at);
      let min = Infinity;
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++)
        min = Math.min(min, Math.hypot(at[ids[i]][0] - at[ids[j]][0], at[ids[i]][1] - at[ids[j]][1]));
      return { n: ids.length, min };
    };
    return { hare: feet('hare'), quad: feet('kit048'), hex: feet('kit088') };
  })()`);
  assert.equal(got.quad.n, 4);
  assert.equal(got.hex.n, 6);
  assert.ok(got.hare.min >= 6, 'biped feet already readable: ' + got.hare.min);
  assert.ok(got.quad.min >= 6, 'quad feet stacked: min ' + got.quad.min.toFixed(2));
  assert.ok(got.hex.min >= 6, 'hex feet stacked: min ' + got.hex.min.toFixed(2));
});
