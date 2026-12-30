// The parts side of the refit hangar: tabs, what fits where, and specs against the fitted part.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { parseButtons } = require('../playtest/driver');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const html = g => g.elements.dialog.innerHTML;
const buttons = (g, action) => parseButtons(html(g)).filter(b => b.action === action);
const press = (g, b) => g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { ...b }, disabled: b.disabled }) } });
const tab = (g, item) => press(g, buttons(g, 'rack').find(b => b.item === item));
const refit = (g, setup, key = 'hare') => g.run(`campaign = newCampaign(); ${setup}; showLab(); showRefit('${key}')`);
// The spec table of a part as { label: [this, fitted, verdict] }.
const spec = (g, code) => Object.fromEntries([...g.run(code).matchAll(/<tr class="(\w*)"><th>(.*?)<\/th>(.*?)<\/tr>/g)]
  .map(([, verdict, label, cells]) => [label, [...[...cells.matchAll(/<td>(.*?)<\/td>/g)].map(m => m[1].replace(/<i.*?<\/i>/, '')), verdict]]));

test('refit parts sit on Inventory, Shop and Build tabs, one open at a time', () => {
  const g = loadGame();
  refit(g, `campaign.credits = 9000; addStore('lightLaser', 1)`);
  assert.deepEqual(buttons(g, 'rack').map(b => b.item), ['inventory', 'shop', 'build']);
  assert.match(buttons(g, 'rack')[0].label, /^Inventory\s*1$/);
  assert.doesNotMatch(html(g), /Stores/);
  assert.ok(buttons(g, 'fit').length && !buttons(g, 'shop').length && !buttons(g, 'scrap-build').length, 'spares lead when there are any');
  tab(g, 'shop');
  assert.ok(buttons(g, 'shop').length && !buttons(g, 'fit').length);
  press(g, buttons(g, 'shop').find(b => b.item === 'hareMg' ));
  assert.ok(buttons(g, 'shop').length, 'buying stays in the shop');
  assert.match(buttons(g, 'rack')[0].label, /2$/);
  assert.match(buttons(g, 'shop').find(b => b.item === 'hareMg').label, /1 owned/);
  press(g, buttons(g, 'pick-mount').find(b => b.mount === 'bay'));
  assert.ok(buttons(g, 'shop').length, 'picking a mount keeps the tab');
  tab(g, 'build');
  assert.equal(buttons(g, 'scrap-build').length, g.run('Object.keys(SCRAP_BUILDS).length'));
  refit(g, '');
  assert.ok(buttons(g, 'shop').length, 'nothing spare: the shop opens');
});

test('every spare says where it goes, and a click takes it there', () => {
  const g = loadGame();
  refit(g, `addStore('lightLaser', 1); addStore('reconBay', 1); addStore('bulwarkCannon', 1); addStore('strikeBay', 1); addStore('bunkerCannon', 1)`);
  assert.deepEqual(buttons(g, 'fit').map(b => b.mount), ['gunL']);
  const go = buttons(g, 'pick-mount').filter(b => /^Recon bay/.test(b.label));
  assert.equal(go.length, 1);
  assert.match(go[0].label, /Drone bay/);
  assert.match(html(g), /Fits Bulwark/);
  assert.match(html(g), /Fits Mortar/);
  press(g, go[0]);
  assert.deepEqual(buttons(g, 'fit').map(b => b.mount), ['bay']);
  assert.equal(buttons(g, 'sell-store').length, 5, 'every spare can be sold');
  g.run(`startRun(5); campaign.hangar = campaign.hangar.filter(m => m.type === 'hare'); campaign.deployed = [campaign.hangar[0].id]; applyHangarMaps();
    addStore('strikeBay', 1); showLab(); showRefit(lanceIds()[0])`);
  assert.match(html(g), /None of your mechs/);
});

test('specs compare a part with the fitted one, better and worse', () => {
  const g = loadGame();
  refit(g, '');
  // Light laser 8 dmg / 0.7 s / 220 range against the Hare's machine gun 7 / 0.35 s / 170.
  let s = spec(g, `specHtml('hare', 'lightLaser')`);
  assert.deepEqual(s.Damage, ['8', '7', 'better']);
  assert.deepEqual(s.Reload, ['0.7 s', '0.35 s', 'worse']);
  assert.deepEqual(s['Damage per s'], ['11', '20', 'worse']);
  assert.deepEqual(s.Range, ['220', '170', 'better']);
  assert.equal(s.Splash, undefined, 'a row that is nothing on both sides is noise');
  assert.match(g.run(`specHtml('hare', 'lightLaser')`), /Light machine gun/);
  s = spec(g, `specHtml('hare', 'hareMg', 0.5)`);
  assert.deepEqual([s.Damage[2], s.Health[2]], ['', 'worse'], 'the same gun differs by its wear only');
  // Upgrades of this mech count, as they do in battle.
  g.run(`campaign.credits = 1e5; buyUpgrade('hare', 'weapons')`);
  const up = json(g, `(() => { startMission(MISSIONS[0], upgradedStats); return gunSpec(playerUnits().find(u => u.type === 'hare'), 'gunL').damage; })()`);
  assert.ok(Math.abs(spec(g, `specHtml('hare', 'hareMg')`).Damage[0] - up) < 0.01);
  // A part for another mount is weighed against that mount; one that fits nowhere here stands alone.
  assert.match(g.run(`specHtml('hare', 'decoyBay')`), /Recon bay/);
  assert.equal(spec(g, `specHtml('hare', 'strikeBay')`).Drones.length, 2);
  assert.match(g.run(`specHtml('hare', 'jetLight')`), /empty/i);
  // The stats under the diagram agree with the spec once the part is on.
  const speed = spec(g, `specHtml('hare', 'actuatorFast')`).Speed[0];
  g.run(`fitStore('hare', 'actL', addStore('actuatorFast', 1).uid); showRefit('hare')`);
  assert.match(html(g), new RegExp(`Speed</dt><dd>${speed}</dd>`));
});

test('every module in the catalog has specs that say something', () => {
  const g = loadGame();
  refit(g, '');
  const bad = json(g, `Object.keys(ITEMS).filter(id => ROSTER.some(key => {
    const html = specHtml(key, id);
    return !/<tr class/.test(html) || /undefined|NaN|null|Infinity/.test(html);
  }))`);
  assert.deepEqual(bad, []);
  for (const t of ['inventory', 'shop', 'build']) {
    g.run(`addStore('flare', 1)`);
    tab(g, t);
    const cards = html(g).match(/<div class="part/g).length, specs = html(g).match(/<div class="spec/g).length;
    assert.equal(cards, specs, t);
  }
  assert.deepEqual(json(g, `[...new Set(Object.values(BODIES).flatMap(b => Object.keys(b.mounts || {})))].filter(id => !MOUNT_LABEL[id])`), []);
});

test('the stock part is a card of its own once something else is fitted', () => {
  const g = loadGame();
  refit(g, `addStore('lightLaser', 1)`);
  assert.equal(buttons(g, 'stock').length, 0);
  press(g, buttons(g, 'fit')[0]);
  const [stock] = buttons(g, 'stock');
  assert.match(stock.label, /Light machine gun.*Free/s);
  press(g, stock);
  assert.equal(g.run('campaign.loadouts.hare.gunL'), 'hareMg');
});

test('a part the reactor cannot feed is refused with the reason, stock reactor included', () => {
  const g = loadGame();
  refit(g, `campaign.credits = 1e6; addStore('reactorHeavy', 1); fitStore('hare', 'reactor', campaign.stores[0].uid);
    for (let i = 0; i < 3; i++) for (const up of Object.keys(UPGRADES)) buyUpgrade('hare', up); refitMount = 'reactor'`);
  g.run(`refitMount = 'reactor'; showRefit('hare')`);
  const [stock] = buttons(g, 'stock');
  assert.equal(stock.disabled, true);
  assert.match(stock.label, /Needs 1 more power/);
  assert.equal(g.run(`fitStock('hare', 'reactor')`), false);
  assert.ok(g.run(`powerUsed('hare') <= powerSupply('hare')`));
});

// Wear used to sit on the mount: repairs took money for a fitted part and left it worn, and
// whatever replaced it fought as worn as the part before.
test('wear belongs to the part: repairs mend a fitted one, and a swap leaves it behind', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const out = {}, gun = () => { startMission(MISSIONS[0], upgradedStats); const m = playerUnits().find(u => u.type === 'hare').body.modules.gunL; return +(m.hp / m.max).toFixed(2); };
    const worn = () => { campaign = newCampaign(); campaign.credits = 5000; fitStore('hare', 'gunL', addStore('lightLaser', 0.6).uid); };
    worn();
    out.price = repairCost('hare') === storeRepairCost({ condition: 0.6 }); // on the mech or off it, the same bill
    out.before = [gun(), repairMech('hare'), gun(), repairCost('hare')];
    worn(); gun(); snapshotLance();
    out.after = [gun(), repairMech('hare'), gun(), mountCondition('hare', 'gunL', 'lightLaser')];
    worn(); gun(); snapshotLance();
    fitStock('hare', 'gunL'); out.stock = gun();
    fitStore('hare', 'gunL', addStore('lightLaser', 1).uid); out.fresh = gun();
    worn(); fitStore('hare', 'actL', addStore('actuatorFast', 0.5).uid);
    out.set = repairCost('hare') === storeRepairCost({ condition: 0.6 }) + storeRepairCost({ condition: 0.5 }); // a set of legs is one part
    mendMech('hare'); out.mended = [repairCost('hare'), gun()];
    return out;
  })()`);
  assert.deepEqual(got, { price: true, before: [0.6, true, 1, 0], after: [0.6, true, 1, 1], stock: 1, fresh: 1, set: true, mended: [0, 1] });
});
