// Dropship: hulls, fitting, wear, yard repairs, buying a new ship.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('a new campaign and a new run both start with a fitted skiff', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    campaign = newCampaign();
    const campaignShip = { hull: campaign.ship?.hull, hp: campaign.ship?.hp, fit: campaign.ship?.fit };
    startRun(3);
    return {
      campaignShip,
      runShip: { hull: campaign.ship?.hull, hp: campaign.ship?.hp, fit: campaign.ship?.fit },
      mounts: Object.keys(SHIPS.skiff.mounts),
    };
  })()`);
  assert.equal(got.campaignShip.hull, 'skiff');
  assert.equal(got.runShip.hull, 'skiff');
  assert.ok(got.campaignShip.hp > 0);
  for (const mount of got.mounts) assert.ok(got.campaignShip.fit[mount], mount);
});

test('a jump wears the hull and one fitted module, and a dead hull cannot jump', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(9);
    const hop = WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id));
    const before = { hp: campaign.ship.hp, mods: { ...campaign.ship.condition } };
    const moved = travelTo(hop);
    const worn = Object.keys(before.mods).some(id => campaign.ship.condition[id] < before.mods[id]);
    campaign.ship.hp = 0;
    campaign.credits += JUMP_FEE;
    const blocked = travelTo(WORLDS.map(w => w.id).find(id => adjacent(campaign.world, id)));
    return { moved, hpDrop: before.hp - campaign.ship.hp, worn, blocked, fee: JUMP_FEE, spentHint: jumpFee() };
  })()`);
  assert.equal(got.moved, true);
  assert.ok(got.hpDrop > 0, JSON.stringify(got));
  assert.equal(got.worn, true);
  assert.equal(got.blocked, false);
});

test('yard repair restores hull and modules for credits', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(4);
    campaign.credits = 5000;
    campaign.ship.hp = 40;
    campaign.ship.condition.drive = 0.4;
    const credits = campaign.credits;
    const hull = repairShip();
    const mod = repairShipModule('drive');
    return {
      hull, mod,
      hp: campaign.ship.hp, max: shipHullMax(),
      drive: campaign.ship.condition.drive,
      spent: credits - campaign.credits,
    };
  })()`);
  assert.equal(got.hull, true);
  assert.equal(got.mod, true);
  assert.equal(got.hp, got.max);
  assert.equal(got.drive, 1);
  assert.ok(got.spent > 0);
});

test('fitting a drive changes the jump fee, and a shop module can be bought onto the ship', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(5);
    campaign.credits = 5000;
    const stock = jumpFee();
    const bought = buyShipItem('driveTuned');
    const fitted = fitShipStore(campaign.shipStores[0].uid, 'drive');
    return { stock, bought, fitted, after: jumpFee(), fit: campaign.ship.fit.drive, stores: campaign.shipStores.length };
  })()`);
  assert.equal(got.stock, 150);
  assert.equal(got.bought, true);
  assert.equal(got.fitted, true);
  assert.equal(got.fit, 'driveTuned');
  assert.ok(got.after < got.stock);
});

test('buying a new hull replaces the ship and returns the old modules', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(6);
    campaign.credits = 8000;
    buyShipItem('driveTuned');
    fitShipStore(campaign.shipStores[0].uid, 'drive');
    const bought = buyShip('cutter');
    return {
      bought,
      hull: campaign.ship.hull,
      hp: campaign.ship.hp,
      max: shipHullMax(),
      drive: campaign.ship.fit.drive,
      returned: campaign.shipStores.map(s => s.item),
      credits: campaign.credits,
    };
  })()`);
  assert.equal(got.bought, true);
  assert.equal(got.hull, 'cutter');
  assert.equal(got.hp, got.max);
  assert.equal(got.drive, json(g, 'shipStockFit("cutter").drive'));
  assert.ok(got.returned.includes('driveTuned'));
});

test('the yard and star map show the ship as a hull diagram, not only text', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(2);
    showStarMap();
    const map = dialog.innerHTML;
    showShipYard();
    const yard = dialog.innerHTML;
    showBriefing();
    const brief = dialog.innerHTML;
    return { map, yard, brief };
  })()`);
  assert.match(got.map, /ship-strip|class="ship-hull"/);
  assert.match(got.map, /Ashfall Skiff|skiff/i);
  assert.match(got.yard, /class="ship-hull"/);
  assert.match(got.yard, /data-action="ship-mount"/);
  assert.match(got.yard, /data-action="buy-ship"/);
  assert.match(got.brief, /ship-strip|class="ship-hull"/);
});

test('each hull draws its own silhouette in the yard and on the strip', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(8);
    campaign.credits = 8000;
    const drawings = Object.fromEntries(Object.keys(SHIPS).map(id => [id, shipHullSvg(id)]));
    showShipYard();
    const yard = dialog.innerHTML;
    buyShip('hauler');
    showShipYard();
    const after = dialog.innerHTML;
    showStarMap();
    return { drawings, yard, after, map: dialog.innerHTML, ids: Object.keys(SHIPS) };
  })()`);
  const marks = got.ids.map(id => {
    assert.match(got.drawings[id], new RegExp(`data-hull="${id}"`), id);
    assert.match(got.yard, new RegExp(`data-hull="${id}"`), 'yard ' + id);
    return got.drawings[id].replace(/aria-label="[^"]*"/, '').replace(/data-hull="[^"]*"/, '');
  });
  assert.equal(new Set(marks).size, got.ids.length, 'hull silhouettes must differ');
  assert.match(got.after, /data-hull="hauler"/);
  assert.match(got.map, /data-hull="hauler"/);
  assert.doesNotMatch(got.after, /data-hull="skiff"/);
});

test('each hull silhouette is a drawn ship, not a handful of boxes', () => {
  const g = loadGame();
  const got = json(g, `(() => Object.fromEntries(Object.entries(SHIPS).map(([id, ship]) => {
    const html = ship.silhouette || '';
    const parts = (html.match(/<(path|polygon|polyline|rect|circle|ellipse|line)\\b/g) || []).length;
    const curves = (html.match(/[CcQqAa]/g) || []).length;
    return [id, { parts, curves, html }];
  })))()`);
  for (const [id, row] of Object.entries(got)) {
    assert.ok(row.parts >= 10, `${id} has ${row.parts} parts`);
    assert.ok(row.curves >= 2, `${id} has ${row.curves} curves`);
  }
});

test('a hull too small for the mechs or the crew aboard is not sold, and the yard says why', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(3);
    campaign.ship = blankShip('hauler'); campaign.credits = 1e5;
    const buy = (mechs, hands) => {
      campaign.ship = blankShip('hauler'); campaign.hangar = []; campaign.crew = [];
      for (let i = 0; i < mechs; i++) addHangarMech('raider');
      campaign.crew = Array.from({ length: hands }, (_, i) => makeCrew({ seed: 3, i }));
      const credits = campaign.credits; showShipYard();
      const card = dialog.innerHTML.split('<article class="hull-card').find(c => c.includes('data-ship="cutter"'));
      const sold = buyShip('cutter');
      return { sold, paid: credits !== campaign.credits, off: /data-ship="cutter" disabled/.test(card), why: /Room for[^<]*/.exec(card)?.[0] ?? '' };
    };
    return { mechs: buy(6, 0), hands: buy(1, 4), fits: buy(5, 3) };
  })()`);
  assert.deepEqual(got.mechs, { sold: false, paid: false, off: true, why: 'Room for 5 mechs, you have 6' });
  assert.deepEqual(got.hands, { sold: false, paid: false, off: true, why: 'Room for 3 crew, you have 4' });
  assert.deepEqual(got.fits, { sold: true, paid: true, off: false, why: '' });
});
