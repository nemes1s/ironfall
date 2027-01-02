// The refit bay (js/refit.js): true numbers, previews, fitting, charts and the test range.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { parseButtons } = require('../playtest/driver');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
const html = g => g.elements.dialog.innerHTML;
const buttons = (g, action) => parseButtons(html(g)).filter(b => b.action === action);
const press = (g, b) => {
  assert.ok(b, 'no such button');
  g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { ...b }, disabled: b.disabled }) } });
};
const setup = (code = '') => { const g = loadGame(); g.run(`campaign = newCampaign(); campaign.credits = 5000; ${code}`); return g; };
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} != ${b}`);
const offer = (g, item, source) => buttons(g, 'refit-offer').find(b => b.item === item && (!source || b.choice.startsWith(source)));

test('a mech with one kind of swapped gun fights with that gun', () => {
  const g = setup(`campaign.upgrades.bulwark.weapons = 1; campaign.upgrades.bulwark.targeting = 1;
    Object.assign(campaign.loadouts.bulwark, { cannonL: 'lancerLaser', cannonR: 'lancerLaser' });
    Object.assign(campaign.loadouts.mortar, { tubesL: 'bulwarkCannon', tubesR: 'bulwarkCannon' });
    showBriefing(); phase = 'play'; overlay.hidden = true;`);
  const got = json(g, `(() => {
    const b = playerUnits().find(u => u.type === 'bulwark'), m = playerUnits().find(u => u.type === 'mortar');
    units = [b]; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(3);
    Object.assign(b, { x: 400, y: 600, cooldown: 0, torso: 0, heading: 0 });
    const r = spawnUnit('brute', ENEMY, [650, 600]); // 250 px: past the cannon, inside the lance
    r.stats = { ...r.stats, weapon: null };
    b.order = 'attack'; b.targetId = r.id;
    let fired = 0; on('fire', e => { if (e.unit === b) fired++; });
    for (let i = 0; i < 30; i++) update(1 / 60);
    return { b: b.stats, m: m.stats, fired, beam: beams.length, moved: Math.hypot(b.x - 400, b.y - 600), spec: gunSpec(b, 'cannonL') };
  })()`);
  assert.equal(got.b.weapon, 'laser');
  near(got.b.damage, 34 * 1.15, 'damage');
  near(got.b.range, 330 * 1.1, 'range');
  assert.equal(got.b.reload, 2.2);
  near(got.spec.damage, got.b.damage, 'upgrade counted once');
  assert.ok(got.fired > 0, 'never fired at lance range');
  assert.ok(got.moved < 1, 'walked in to cannon range');
  assert.equal(got.m.weapon, 'cannon');
  assert.ok(!got.m.splash, 'cannon kept mortar splash');
});

test('stock guns keep the chassis numbers, generated chassis too', () => {
  const g = setup();
  const bad = json(g, `Object.keys(BODIES).filter(t => {
    const u = { type: t, stats: UNIT_TYPES[t], body: buildBody(t, UNIT_TYPES[t]) };
    applyFitStats(u);
    return ['weapon', 'damage', 'range', 'reload'].some(k => u.stats[k] !== UNIT_TYPES[t][k]);
  })`);
  assert.deepEqual(bad, []);
});

test('refit numbers include tuned actuators and the sensor suite', () => {
  const g = setup(`Object.assign(campaign.loadouts.hare, { actL: 'actuatorFast', actR: 'actuatorFast', sensor: 'sensorSuite' })`);
  const got = json(g, `fitStats('hare')`);
  near(got.speed, 95 * 1.1, 'speed');
  near(got.sight, 330 * 1.1, 'sight');
  g.run(`showRefit('hare')`);
  assert.match(html(g), /data-stat="speed"[\s\S]*?<b>105</);
});

test('mounts sit around the diagram and legs share one slot', () => {
  const g = setup(`showRefit('hare')`);
  const side = name => html(g).match(new RegExp(`class="rf-side ${name}"[^>]*>([\\s\\S]*?)</div>`))?.[1] ?? '';
  assert.match(side('left'), /data-mount="gunL"/);
  assert.match(side('right'), /data-mount="gunR"/);
  assert.match(side('core'), /data-mount="reactor"/);
  const picks = buttons(g, 'pick-mount').map(b => b.mount);
  assert.ok(picks.includes('actL') && !picks.includes('actR'));
  assert.match(html(g), />Legs</);
  assert.doesNotMatch(html(g).replace(/<[^>]+>/g, ' '), /jetL|jetR/);
  assert.match(html(g), /class="rf-slot[^"]*vacant[^"]*"[^>]*data-mount="jetL"/);
  assert.doesNotMatch(html(g), /rf-wear/);
  assert.equal((html(g).match(/Power \d/g) || []).length, 1, 'power shown twice');
  g.run(`fitStore('hare', 'gunR', addStore('lightLaser', 0.6).uid); showRefit('hare')`);
  assert.equal((html(g).match(/class="rf-wear/g) || []).length, 1);
});

test('tapping a part of the diagram selects its mounts in turn', () => {
  const g = setup(`showRefit('hare')`);
  assert.match(html(g), /data-lit="armL"/);
  const tap = part => g.run(`(() => { const [x, y, w, h] = partFrame('hare', '${part}'); return refitTap(x + w / 2, y + h / 2); })()`);
  tap('armR'); assert.equal(g.run('refitMount'), 'gunR');
  assert.match(html(g), /data-lit="armR"/);
  tap('legR'); assert.equal(g.run('refitMount'), 'actL');
  tap('torso'); const first = g.run('refitMount');
  tap('torso'); const second = g.run('refitMount');
  assert.equal(g.run(`BODIES.hare.mounts['${first}'].part`), 'torso');
  assert.notEqual(first, second);
});

test('the first click previews and the second fits', () => {
  const g = setup(`addStore('lightLaser', 0.7); showRefit('hare')`);
  const card = offer(g, 'lightLaser', 'store');
  assert.match(card.label, /\+\d+ dps/);
  assert.equal(buttons(g, 'fix-store').length, 0);
  press(g, card);
  assert.equal(g.run('campaign.loadouts.hare.gunL'), 'hareMg');
  assert.match(html(g), /data-stat="dps"[\s\S]*?class="rf-gain"/);
  assert.match(html(g), /rf-chart-next/);
  assert.match(html(g), /rf-cell[^"]*next/);
  for (const a of ['fix-store', 'sell-store', 'scrap-store']) assert.equal(buttons(g, a).length, 1, a);
  press(g, buttons(g, 'fix-store')[0]);
  assert.equal(buttons(g, 'fit').length, 1, 'preview lost after repair');
  press(g, offer(g, 'lightLaser', 'store'));
  assert.equal(g.run('campaign.loadouts.hare.gunL'), 'lightLaser');
  assert.equal(buttons(g, 'fit').length, 0);
  press(g, offer(g, 'hareMg', 'stock'));
  assert.match(html(g), /data-stat="dps"[\s\S]*?class="rf-loss"/);
  press(g, buttons(g, 'stock')[0]);
  assert.equal(g.run('campaign.loadouts.hare.gunL'), 'hareMg');
});

test('one list holds what fits from stores, shop and scrap', () => {
  const g = setup(`addStore('turretMg', 1); addStore('bulwarkCannon', 1); addStore('flare', 1); showRefit('hare')`);
  const items = buttons(g, 'refit-offer').map(b => b.item);
  assert.ok(items.includes('turretMg') && items.includes('lightLaser'));
  assert.ok(!items.includes('bulwarkCannon') && !items.includes('flare'));
  press(g, offer(g, 'lightLaser', 'shop'));
  const buy = buttons(g, 'refit-buy')[0];
  assert.match(buy.label, /Buy and fit/);
  press(g, buy);
  assert.equal(g.run('campaign.loadouts.hare.gunL'), 'lightLaser');
  assert.equal(g.run('campaign.credits'), 4700);

  g.run(`campaign.scrap = 60`);
  press(g, buttons(g, 'pick-mount').find(b => b.mount === 'sink'));
  press(g, offer(g, 'sinkDeep', 'scrap'));
  press(g, buttons(g, 'refit-buy')[0]);
  assert.equal(g.run('campaign.loadouts.hare.sink'), 'sinkDeep');
  assert.equal(g.run('campaign.scrap'), 10);
});

test('blocked modules say why and cannot be bought', () => {
  const g = setup(`campaign.upgrades.hare = { armor: 3, actuators: 1 }; addStore('jetLight', 1); showRefit('hare'); refitMount = 'jetL'; showRefit('hare')`);
  const card = offer(g, 'jetHeavy', 'shop');
  assert.match(card.label, /Needs 2 power/);
  press(g, card);
  assert.equal(buttons(g, 'refit-buy')[0].disabled, true);
  press(g, { action: 'refit-buy', mech: 'hare', mount: 'jetL', item: 'jetHeavy', choice: card.choice });
  assert.equal(g.run('campaign.credits'), 5000);
  assert.equal(g.run('campaign.stores.length'), 1);
  g.run(`campaign.upgrades.hare = {}; campaign.credits = 100; showRefit('hare')`);
  assert.match(offer(g, 'jetLight', 'shop').label, /Needs 180 cr more/);
});

test('modules carry a family silhouette, size, rare frame and charge pips', () => {
  const g = setup(`addStore('sinkDeep', 1); showRefit('bulwark')`);
  for (const f of ['ballistic', 'energy', 'artillery']) assert.match(html(g), new RegExp(`data-family="${f}"`));
  assert.match(html(g), /class="rf-art[^"]*size-m/);
  assert.match(html(g), /class="rf-art[^"]*size-s/);
  assert.match(html(g), /class="rf-pips"/);
  press(g, buttons(g, 'pick-mount').find(b => b.mount === 'sink'));
  assert.match(html(g), /class="rf-offer[^"]*rare/);
});

test('damage over distance sums every gun group in reach', () => {
  const g = setup(`campaign.loadouts.lancer.gunR = 'bulwarkCannon'; showRefit('lancer')`);
  const got = json(g, `(() => { const r = refitReadout('lancer'); return [0, 100, 200, 400].map(d => refitDpsAt(r, d)); })()`);
  near(got[1], 20 + 34 / 2.2, 'near');
  near(got[2], 34 / 2.2, 'mid');
  assert.equal(got[3], 0);
  assert.match(html(g), /rf-chart-now/);
  assert.match(html(g), /rf-sight/);
});

test('the heat curve follows the real heat rules', () => {
  const g = setup(`showRefit('hare')`);
  const got = json(g, `(() => {
    const cool = refitHeat(refitReadout('hare'));
    const hot = refitHeat(refitReadout('hare', { ...stockFit('hare'), sink: 'sinkDeep' }));
    return { cool, hot };
  })()`);
  assert.ok(got.cool.curve.length > 10);
  assert.ok(got.cool.holdAt > 0 && got.cool.holdAt < 20, 'hare never holds fire: ' + got.cool.holdAt);
  assert.ok(got.cool.parts.armL > 0);
  assert.ok(got.hot.sustained >= got.cool.sustained);
  assert.match(html(g), /Holds fire after \d+ s/);
});

test('the model view turns and uses heraldry colours', () => {
  const g = setup(`heraldry.skins = ['stock', 'dusk']; equipHeraldry('hare', 'skin', 'dusk'); showRefit('hare')`);
  press(g, buttons(g, 'refit-look').find(b => b.choice === 'model'));
  assert.match(html(g), /<canvas class="rf-model"/);
  const yaw = g.run('refit.yaw');
  press(g, buttons(g, 'refit-turn')[0]);
  assert.notEqual(g.run('refit.yaw'), yaw);
  const colors = json(g, `refitModelFaces(refitReadout('hare').u).faces.map(f => f.color)`);
  assert.ok(colors.includes(g.run(`heraldryLookOf('dusk').armor`)));
});

test('the lance view stacks range bands and names gaps', () => {
  const g = setup(`showRefit('hare')`);
  press(g, buttons(g, 'refit-view').find(b => b.choice === 'lance'));
  assert.equal((html(g).match(/class="rf-band/g) || []).length >= 4, true);
  assert.deepEqual(json(g, `refitGaps(['hare', 'bulwark', 'lancer', 'mortar'])`), []);
  g.run(`delete campaign.loadouts.hare.flares; delete campaign.loadouts.bulwark.smoke; delete campaign.loadouts.bulwark.pd;`);
  const gaps = json(g, `refitGaps(['hare', 'bulwark'])`).join(' | ');
  assert.match(gaps, /long range/i);
  assert.match(gaps, /countermeasures/i);
});

test('the test range counts damage on dummies and leaves the save alone', () => {
  for (const start of [`enterCampaign()`, `startRun(5)`]) {
    const g = loadGame();
    g.run(`${start}; campaign.credits = 5000; fitStore(lanceIds()[0], firstGunMount(lanceIds()[0]), addStore('lightLaser', 0.8).uid); saveCampaign(); showRefit(lanceIds()[0])`);
    const before = g.run('JSON.stringify(campaign)'), saved = JSON.stringify(g.storage);
    press(g, buttons(g, 'refit-range')[0]);
    assert.equal(g.run('phase'), 'play');
    assert.equal(g.run('playerUnits().length'), 1);
    assert.equal(g.run('currentMission().name'), 'Test range');
    assert.equal(g.elements.tour.hidden, false);
    g.run(`for (let i = 0; i < 60 * 12; i++) update(1 / 60)`);
    assert.ok(g.run('testRange.dealt') > 0, 'no damage counted');
    assert.equal(g.run('phase'), 'play');
    assert.ok(g.run('units.filter(u => u.team === ENEMY).length') >= 3);
    g.run(`togglePause()`);
    press(g, buttons(g, 'range-leave')[0]);
    assert.match(html(g), /<h1>Refit /);
    assert.equal(g.run('JSON.stringify(campaign)'), before);
    assert.equal(JSON.stringify(g.storage), saved);
    assert.equal(g.elements.tour.hidden, true);
    g.step();
  }
});

test('every chassis draws a refit bay', () => {
  const g = setup();
  const bad = json(g, `Object.keys(BODIES).filter((t, i) => i % 9 === 0 || t === 'kit090').filter(t => {
    campaign.loadouts[t] = stockFit(t); campaign.fitted[t] = {}; campaign.upgrades[t] = {};
    showRefit(t);
    return /undefined|NaN/.test(dialog.innerHTML);
  })`);
  assert.deepEqual(bad, []);
});

test('sustained damage follows a weapons upgrade bought after the first look', () => {
  const g = setup();
  const got = json(g, `(() => {
    const before = refitHeat(refitReadout('bulwark')).sustained;
    campaign.upgrades.bulwark.weapons = 1;
    return { before, after: refitHeat(refitReadout('bulwark')).sustained };
  })()`);
  near(got.after, got.before * 1.15, 'sustained dps');
});

test('a module card shows the same damage and range as its preview', () => {
  const g = setup(`campaign.upgrades.bulwark.weapons = 1; campaign.upgrades.bulwark.targeting = 1; showRefit('bulwark'); pickRefitMount('bulwark', 'cannonL');`);
  assert.match(html(g), /39 dmg · 363 range/);
});

test('storage lets you pick the mount, so the refitting bot reaches every slot', () => {
  const g = setup(`openRefit('hare'); refit.view = 'storage'; showRefit('hare')`);
  const mounts = buttons(g, 'pick-mount');
  assert.deepEqual(mounts.map(b => b.mount).sort(), json(g, `refitSlots('hare')`).sort());
  press(g, mounts.find(b => b.mount === 'sink'));
  assert.equal(g.run('refitMount'), 'sink');
  assert.equal(g.run('refit.view'), 'storage');
});

test('the test range survives a hot reload as what it is: nothing of it reaches the run', () => {
  let snapshot;
  const g = loadGame({ globals: { claude: { hot: { snapshot: fn => { snapshot = fn; } } } } });
  g.run(`startRun(4); takeContract(campaign.board[0].id); startTestRange(campaign.hangar[1].id); units.find(u => u.tag === 'dummy').hp -= 50; testRange.dealt = 50; testRange.first = missionTime`);
  for (const phase of ['play', 'paused']) {
    g.run(`phase = '${phase}'`);
    const data = JSON.parse(JSON.stringify(snapshot())), again = loadGame({ globals: { claude: { hot: { data } } } });
    const seen = JSON.parse(again.run(`JSON.stringify({ phase, name: currentMission().name, key: testRange?.key, dealt: testRange?.dealt, mine: playerUnits().map(unitKey), dummies: units.filter(u => u.tag === 'dummy').length, hurt: units.some(u => u.hp === TEST_RANGE.hp - 50), panel: tourPanel.innerHTML.includes('data-range') })`));
    const key = g.run('testRange.key');
    assert.deepEqual(seen, { phase, name: 'Test range', key, dealt: 50, mine: [key], dummies: 3, hurt: true, panel: true });
    const before = again.run('JSON.stringify(campaign)');
    again.run(`phase = 'play'; endMission(false)`);
    assert.equal(again.run('testRange'), null);
    assert.equal(again.run('JSON.stringify(campaign)'), before, 'the practice battle was settled');
  }
});
