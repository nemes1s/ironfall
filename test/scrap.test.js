// Scrap, salvage picks, store value and the stacked stores screen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { parseButtons } = require('../playtest/driver');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const RARE = ['reactorHeavy', 'sensorSuite', 'sinkDeep', 'actuatorFast', 'spotterBay', 'relayBay', 'loiterBay', 'strikeBay'];

// A battle with no wrecks yet, and a helper that leaves one.
const WRECK = `globalThis.wreck = (type, fit, hurt = {}) => {
  const u = spawnUnit(type, ENEMY, [500, 500], fit ? { fit: { ...stockFit(type), ...fit } } : {});
  for (const [id, share] of Object.entries(hurt)) u.body.modules[id].hp = u.body.modules[id].max * share;
  u.hp = 0; emit('destroy', { unit: u }); return u;
};`;
const battle = () => {
  const g = loadGame();
  g.run(`campaign = newCampaign(); showBriefing(); phase = 'play'; overlay.hidden = true; ${WRECK}`);
  return g;
};
const runBattle = (g, risk = 'low') => g.run(`startRun(5); takeContract(campaign.board.find(c => c.mission.risk === '${risk}').id);
  showBriefing(); phase = 'play'; overlay.hidden = true; ${WRECK}`);
const html = g => g.elements.dialog.innerHTML;
const buttons = (g, action) => parseButtons(html(g)).filter(b => b.action === action);
const press = (g, b) => g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { ...b }, disabled: b.disabled }) } });

test('scrap is a counter on campaigns and runs', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const start = campaign.scrap;
    addScrap(7); addScrap(3);
    const now = campaign.scrap;
    startRun(2); const run = campaign.scrap; addScrap(5);
    return { start, now, run, after: campaign.scrap };
  })()`);
  assert.deepEqual(got, { start: 0, now: 10, run: 0, after: 5 });
});

test('stock cores and modules below 25% become scrap at battle end', () => {
  const g = battle();
  const got = json(g, `(() => {
    wreck('raider', null, { gun: 0.2 });
    wreck('brute', null, { cannonL: 0.6, cannonR: 0, smoke: 0, pd: 0.3 });
    endMission(true);
    return { stores: campaign.stores.map(s => s.item).sort(), scrap: campaign.scrap, shown: lastSalvage.scrap };
  })()`);
  assert.deepEqual(got.stores, ['bruteCannon', 'pd']);
  assert.ok(got.scrap > 0, JSON.stringify(got));
  assert.equal(got.shown, got.scrap);
});

test('old campaign and run saves turn junk stores into scrap on load', () => {
  const stores = [
    { uid: 1, item: 'reactor', condition: 1 }, { uid: 2, item: 'actuator', condition: 0.8 },
    { uid: 3, item: 'hareMg', condition: 0.1 }, { uid: 4, item: 'tankCannon', condition: 0.5 },
  ];
  const g = loadGame({ storage: { 'ironfall-campaign': JSON.stringify({ mission: 0, credits: 100, upgrades: {}, stores }) } });
  const got = json(g, `(() => {
    const loaded = { items: campaign.stores.map(s => s.item), scrap: campaign.scrap };
    const again = migrateCampaign({ mission: 0, credits: 1, upgrades: {}, stores: ${JSON.stringify(stores)} });
    const twice = migrateCampaign(JSON.parse(JSON.stringify(again)));
    const run = migrateRun({ ...newRun(3), scrap: undefined, stores: ${JSON.stringify(stores)} });
    return { loaded, again: again.stores.length, twice: twice.scrap === again.scrap, run: { items: run.stores.map(s => s.item), scrap: run.scrap } };
  })()`);
  assert.deepEqual(got.loaded.items, ['tankCannon']);
  assert.ok(got.loaded.scrap > 0);
  assert.equal(got.again, 1);
  assert.equal(got.twice, true);
  assert.deepEqual(got.run, got.loaded);
});

test('a module too worn to keep comes off a mech as scrap, and free cores cannot be bought', () => {
  const g = battle();
  const got = json(g, `(() => {
    fitStore('hare', 'gunL', addStore('lightLaser', 0.1).uid);
    stripMount('hare', 'gunL');
    return { stores: campaign.stores.length, scrap: campaign.scrap, bought: buyItem('reactor') };
  })()`);
  assert.equal(got.stores, 0);
  assert.ok(got.scrap > 0);
  assert.equal(got.bought, false);
});

test('scrap pays for mech, module and ship repairs first, 15 cr each', () => {
  const g = battle();
  const got = json(g, `(() => {
    const out = {};
    const measure = (name, cost, act) => {
      campaign.credits = 10000; campaign.scrap = 2;
      const ok = act();
      out[name] = { ok, cost, spent: 10000 - campaign.credits, left: campaign.scrap };
    };
    campaign.damage.hare = floorDamage('hare');
    measure('mech', repairCost('hare'), () => repairMech('hare'));
    const row = addStore('hareMg', 0.5);
    measure('store', 300, () => repairStore(row.uid));
    campaign.ship.hp = 100;
    measure('hull', shipRepairCost(), () => repairShip());
    campaign.ship.condition.drive = 0.25;
    measure('module', 60, () => repairShipModule('drive'));
    // Enough scrap covers it all, with no credits.
    campaign.credits = 0; campaign.scrap = 100; campaign.ship.hp = 150;
    out.free = { ok: repairShip(), left: campaign.scrap, credits: campaign.credits };
    // No scrap: credits alone.
    campaign.credits = 1000; campaign.scrap = 0; campaign.ship.hp = 150;
    out.plain = { ok: repairShip(), credits: campaign.credits, scrap: campaign.scrap };
    campaign.credits = 10; campaign.scrap = 1; campaign.ship.hp = 100;
    out.short = { ok: repairShip(), credits: campaign.credits, scrap: campaign.scrap };
    return out;
  })()`);
  for (const k of ['mech', 'store', 'hull', 'module']) {
    assert.ok(got[k].ok && got[k].cost > 30, k + JSON.stringify(got[k]));
    assert.equal(got[k].spent, got[k].cost - 30, k);
    assert.equal(got[k].left, 0, k);
  }
  assert.deepEqual(got.free, { ok: true, left: 98, credits: 0 });
  assert.deepEqual(got.plain, { ok: true, credits: 970, scrap: 0 });
  assert.deepEqual(got.short, { ok: false, credits: 10, scrap: 1 });
});

test('repair buttons show what scrap covers', () => {
  const g = loadGame();
  g.run(`campaign.damage.hare = floorDamage('hare'); campaign.ship.hp = 100; campaign.ship.condition.drive = 0.25;
    addStore('hareMg', 0.5); campaign.credits = 0; showLab()`);
  const cost = g.run("repairCost('hare')"), fmt = n => g.run(`formatCredits(${n})`);
  assert.equal(buttons(g, 'repair')[0].label, 'Repair ' + fmt(cost));
  g.run('addScrap(4); showLab()');
  assert.match(buttons(g, 'repair')[0].label, /4 scrap/);
  assert.ok(buttons(g, 'repair')[0].label.includes(fmt(cost - 60)));
  g.run("showRefit('hare')");
  assert.match(buttons(g, 'repair')[0].label, /4 scrap/);
  g.run("refit.view = 'storage'; showRefit('hare')");
  assert.match(buttons(g, 'fix-store')[0].label, /4 scrap.*240 cr/);
  g.run('campaign.credits = 120; showShipYard()');
  const hull = buttons(g, 'ship-repair')[0];
  assert.match(hull.label, /4 scrap.*120 cr/);
  assert.equal(hull.disabled, false);
  assert.match(buttons(g, 'ship-fix')[0].label, /4 scrap/);
});

test('rare modules are built from scrap and credits', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const cost = SCRAP_BUILDS.reactorHeavy;
    campaign.credits = cost.credits; campaign.scrap = cost.scrap - 1;
    const short = buildFromScrap('reactorHeavy');
    campaign.scrap = cost.scrap;
    const ok = buildFromScrap('reactorHeavy');
    const rows = Object.entries(SCRAP_BUILDS).map(([id, b]) => ({ id, rare: ITEMS[id]?.rare, ok: b.scrap > 0 && b.credits >= sellPrice({ item: id, condition: 1 }) }));
    return { short, ok, scrap: campaign.scrap, credits: campaign.credits, stores: campaign.stores.map(s => [s.item, s.condition]), rows, bad: buildFromScrap('hareMg') };
  })()`);
  assert.equal(got.short, false);
  assert.equal(got.ok, true);
  assert.equal(got.bad, false);
  assert.deepEqual([got.scrap, got.credits, got.stores], [0, 0, [['reactorHeavy', 1]]]);
  assert.deepEqual(got.rows.map(r => r.id).sort(), [...RARE].sort());
  assert.ok(got.rows.every(r => r.rare && r.ok), JSON.stringify(got.rows));
});

test('a healthy hired tech adds 25% scrap', () => {
  const g = loadGame();
  const haul = crew => {
    runBattle(g);
    return g.run(`(() => { campaign.crew = ${crew}; for (let i = 0; i < 6; i++) wreck('brute'); recoverSalvage(); return campaign.scrap; })()`);
  };
  const base = haul('[]');
  assert.ok(base > 8);
  assert.equal(haul("[{ id: 'c1', role: 'tech', wound: 0 }]"), Math.round(base * 1.25));
  assert.equal(haul("[{ id: 'c1', role: 'tech', wound: 1 }]"), base);
  assert.equal(haul("[{ id: 'c1', role: 'pilot', wound: 0 }]"), base);
});

test('a win keeps no more modules than the pick limit for its risk', () => {
  const g = battle();
  const many = `for (let i = 0; i < 4; i++) wreck('brute'); addStore('flare', 1); endMission(true);`;
  g.run(many);
  assert.equal(g.run('campaign.stores.length'), 5);
  for (const [risk, limit] of [['low', 2], ['mid', 3], ['high', 4]]) {
    runBattle(g, risk);
    g.run(many);
    assert.equal(g.run('campaign.stores.length'), 1 + limit, risk);
    assert.equal(g.run('lastSalvage.recovered.length'), limit, risk);
  }
});

test('picks rank rare first, then value and fit', () => {
  const g = loadGame();
  runBattle(g, 'low');
  const got = json(g, `(() => {
    wreck('bunker'); wreck('turret'); wreck('jammer'); wreck('tank');
    recoverSalvage();
    const order = lastSalvage.picks.map(p => p.item);
    // Only a Hare aboard: a medium cannon fits nothing.
    campaign.hangar = campaign.hangar.filter(m => m.type === 'hare'); campaign.deployed = [campaign.hangar[0].id]; applyHangarMaps();
    wreck('tank'); wreck('turret'); recoverSalvage();
    return { order, hare: lastSalvage.picks.map(p => p.item) };
  })()`);
  assert.deepEqual(got.order, ['relayBay', 'bunkerCannon', 'tankCannon', 'turretMg']);
  assert.deepEqual(got.hare, ['turretMg', 'tankCannon']);
});

test('swapping picks on the debrief keeps stores and scrap consistent', () => {
  const g = battle();
  g.run(`addStore('tankCannon', 0.5); wreck('brute'); wreck('brute'); wreck('jammer'); endMission(true)`);
  const state = () => json(g, `({ stores: campaign.stores.map(s => s.item).sort(), scrap: campaign.scrap, kept: lastSalvage.picks.filter(p => p.kept).map(p => p.id) })`);
  const before = state();
  const picks = buttons(g, 'scrap-pick');
  assert.equal(picks.length, g.run('lastSalvage.picks.length'));
  const spare = picks.find(b => !before.kept.includes(+b.uid));
  press(g, spare);
  const swapped = state();
  assert.ok(swapped.kept.includes(+spare.uid));
  assert.equal(swapped.kept.length, 4);
  assert.equal(swapped.stores.length, 5);
  assert.ok(swapped.stores.includes('tankCannon'), 'an older store was touched');
  assert.match(html(g), /Mission complete/);
  assert.equal(html(g).match(/data-action="scrap-pick"/g).length, picks.length);
  assert.equal(g.run('JSON.parse(localStorage.getItem(SAVE_KEY)).scrap'), swapped.scrap);

  // Drop one: it becomes scrap.
  press(g, buttons(g, 'scrap-pick').find(b => +b.uid === +spare.uid));
  const dropped = state();
  assert.equal(dropped.stores.length, 4);
  assert.ok(dropped.scrap > swapped.scrap);
  // Put the original set back.
  const back = before.kept.find(id => !dropped.kept.includes(id));
  press(g, buttons(g, 'scrap-pick').find(b => +b.uid === back));
  assert.deepEqual(state(), before);
});

test('every keepable item has value and sells by condition', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const worthless = Object.keys(ITEMS).filter(id => !['reactor', 'sensor', 'sink', 'actuator'].includes(id) && !(ITEMS[id].price > 0));
    const rare = Object.keys(ITEMS).filter(id => ITEMS[id].rare);
    const shop = ['bruteCannon', 'pd', ...rare].filter(id => ITEMS[id].shop);
    const c = campaign.credits;
    sellStore(addStore('lancerLaser', 0.5).uid);
    const paid = campaign.credits - c;
    ITEMS.crumb = { name: 'Crumb', role: 'cm', size: 'M', hp: 0.1, price: 1 };
    const crumb = sellStore(addStore('crumb', 0.5).uid);
    return { worthless, rare, shop, paid, crumb };
  })()`);
  assert.deepEqual(got.worthless, []);
  assert.deepEqual(got.rare.sort(), [...RARE].sort());
  assert.deepEqual(got.shop, []);
  assert.equal(got.paid, 187);
  assert.equal(got.crumb, 1);
});

test('no stored item is worth 0 after a full battle', () => {
  const g = battle();
  const got = json(g, `(() => {
    for (const u of units.filter(u => u.team === ENEMY)) { u.hp = 0; emit('destroy', { unit: u }); }
    endMission(true);
    return { n: campaign.stores.length, zero: campaign.stores.filter(s => !(ITEMS[s.item].price > 0)).map(s => s.item) };
  })()`);
  assert.deepEqual(got.zero, []);
  assert.ok(got.n > 0 && got.n <= 4, JSON.stringify(got));
});

test('spare ship modules sell in the yard', () => {
  const g = loadGame();
  g.run("campaign.credits = 0; addShipStore('driveTuned', 0.5); showShipYard()");
  const [b] = buttons(g, 'scrap-ship-sell');
  assert.ok(b, 'no sell button in the yard');
  assert.match(b.label, /157 cr/);
  press(g, b);
  assert.deepEqual(json(g, '[campaign.credits, campaign.shipStores.length]'), [157, 0]);
  assert.match(html(g), /<h2>Inventory<\/h2>/);
});

test('one actuator item covers every leg', () => {
  const g = battle();
  const got = json(g, `(() => {
    const ok = fitStore('hare', 'actR', addStore('actuatorFast', 0.8).uid);
    const fit = [campaign.loadouts.hare.actL, campaign.loadouts.hare.actR];
    showBriefing(); phase = 'play';
    const h = playerUnits().find(u => u.type === 'hare');
    const legs = [h.body.modules.actL.hp / h.body.modules.actL.max, h.body.modules.actR.hp / h.body.modules.actR.max].map(n => +n.toFixed(2));
    h.body.modules.actL.hp = 0;
    snapshotLance();
    const legal = legalFit('hare', campaign.loadouts.hare);
    fitStock('hare', 'actL');
    const back = campaign.stores.map(s => s.item), left = Object.keys(campaign.fitted.hare).length;
    // An old save with a record per leg.
    campaign.stores = [];
    campaign.loadouts.hare = { ...stockFit('hare'), actL: 'actuatorFast', actR: 'actuatorFast' };
    campaign.fitted.hare = { actL: { item: 'actuatorFast', condition: 0.9 }, actR: { item: 'actuatorFast', condition: 0.7 } };
    campaign = migrateCampaign(JSON.parse(JSON.stringify(campaign)));
    fitStock('hare', 'actR');
    const old = campaign.stores.length;
    campaign.stores = [];
    const hex = 'kit088', set = Object.fromEntries(actuatorMounts(hex).map(id => [id, 'actuatorFast']));
    wreck(hex, set); recoverSalvage();
    return { ok, fit, legs, legal, back, left, old, fromWreck: lastSalvage.picks.filter(p => p.item === 'actuatorFast').length };
  })()`);
  assert.deepEqual(got, { ok: true, fit: ['actuatorFast', 'actuatorFast'], legs: [0.8, 0.8], legal: true, back: ['actuatorFast'], left: 0, old: 1, fromWreck: 1 });
});

test('more kit chassis accept strike, relay and loiter bays', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const bays = Object.keys(BODIES).filter(t => t.startsWith('kit')).map(t => BODIES[t].mounts.bay?.kinds).filter(Boolean);
    return Object.fromEntries(['strike', 'relay', 'loiter', 'recon', 'picket'].map(k => [k, bays.filter(b => b.includes(k)).length]));
  })()`);
  for (const k of ['strike', 'relay', 'loiter']) assert.ok(got[k] >= 8, JSON.stringify(got));
  assert.ok(got.recon > 0 && got.picket > 0);
});

test('stores stack identical items, fitting ones first, and act on the best', () => {
  const g = loadGame();
  const best = g.run(`addStore('reconBay', 1); addStore('lightLaser', 0.4); addScrap(9);
    const best = addStore('lightLaser', 0.8).uid; addStore('lightLaser', 0.6); refit.view = 'storage'; showRefit('hare'); best`);
  const sells = buttons(g, 'sell-store');
  assert.equal(sells.length, 2);
  assert.equal(+sells[0].uid, best);
  assert.equal(+buttons(g, 'fit')[0].uid, best);
  assert.match(html(g), /×\s?3/);
  assert.match(buttons(g, 'fix-store')[0].label, /8 scrap/);
  assert.match(html(g), /Scrap<\/small><b>9</);
  assert.equal(buttons(g, 'scrap-store').length, 2);
  press(g, buttons(g, 'scrap-store')[0]);
  assert.equal(g.run(`!!storeByUid(${best})`), false);
  assert.ok(g.run('campaign.scrap') > 9);
  assert.match(html(g), /×\s?2/);

  g.run("campaign.scrap = 500; campaign.credits = 5000; refit.view = 'storage'; showRefit('hare')");
  const build = buttons(g, 'scrap-build').find(b => b.item === 'sinkDeep');
  press(g, build);
  assert.ok(g.run("campaign.stores.some(s => s.item === 'sinkDeep')"));
});

test('bulk surplus clears duplicates and misfits but never rare items', () => {
  const g = loadGame();
  const fill = `campaign.credits = 0; campaign.scrap = 0; campaign.stores = [];
    for (const [id, c] of [['lightLaser', 0.5], ['lightLaser', 1], ['lightLaser', 0.7], ['bunkerCannon', 1], ['flare', 1], ['sinkDeep', 1], ['sinkDeep', 1], ['strikeBay', 1]]) addStore(id, c);
    refit.view = 'storage'; showRefit(lanceIds()[0]);`;
  g.run(`startRun(5); campaign.hangar = campaign.hangar.filter(m => m.type === 'hare'); campaign.deployed = [campaign.hangar[0].id]; applyHangarMaps(); ${fill}`);
  const left = () => json(g, `campaign.stores.map(s => s.item + s.condition).sort()`);
  const keep = ['flare1', 'lightLaser1', 'sinkDeep1', 'sinkDeep1', 'strikeBay1'];
  press(g, buttons(g, 'scrap-sell-surplus')[0]);
  assert.deepEqual(left(), keep);
  assert.equal(g.run('campaign.credits'), 112 + 127 + 250);
  assert.equal(buttons(g, 'scrap-sell-surplus')[0].disabled, true);
  g.run(fill);
  press(g, buttons(g, 'scrap-surplus')[0]);
  assert.deepEqual(left(), keep);
  assert.ok(g.run('campaign.scrap') > 0);
  assert.equal(g.run('campaign.credits'), 0);
});

test('the salvage oracle passes the real rules and catches an over-limit haul', () => {
  const { Watcher } = require('../playtest/invariants');
  const play = cheat => {
    const g = battle();
    const w = new Watcher(g);
    g.run(`for (let i = 0; i < 3; i++) wreck('brute', { sink: 'sinkDeep', actL: 'actuatorFast', actR: 'actuatorFast' }, { cannonL: 0.1 }); ${cheat}; endMission(true)`);
    return w.check().filter(f => f.kind === 'salvage');
  };
  assert.deepEqual(play(''), []);
  assert.ok(play('SCRAP_PICKS.campaign = 9').length > 0);
  assert.ok(play('SCRAP_RULES.floor = 0').length > 0);
});
