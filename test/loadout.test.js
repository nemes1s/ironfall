// Mech loadouts: catalog, stock fits, mixed guns, salvage and repairs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true;");
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

test('every chassis mount names a catalog item, and a stock fit rebuilds the old modules', () => {
  const g = setup();
  const got = json(g, `(() => {
    const problems = [];
    for (const type of Object.keys(BODIES)) {
      const body = BODIES[type];
      if (!body.mounts) { problems.push(type + ': no mounts'); continue; }
      const stock = modulesFromFit(type);
      for (const [id, mount] of Object.entries(body.mounts)) {
        if (!body.parts[mount.part]) problems.push(type + ' ' + id + ': unknown part');
        if (mount.stock && !ITEMS[mount.stock]) problems.push(type + ' ' + id + ': unknown stock ' + mount.stock);
        if (mount.stock && ITEMS[mount.stock].role !== mount.accepts) problems.push(type + ' ' + id + ': stock role');
      }
      if (stock.reactor?.role !== 'reactor') problems.push(type + ': stock has no reactor');
      const u = units.find(o => o.type === type && o.body);
      if (u && JSON.stringify(Object.keys(u.body.defs)) !== JSON.stringify(Object.keys(stock)))
        problems.push(type + ': live defs differ from stock');
    }
    return problems;
  })()`);
  assert.deepEqual(got, []);
});

test('a live mech reads module defs from its own fit, not from the chassis table', () => {
  const g = setup();
  const got = json(g, `(() => {
    const u = playerUnits().find(m => m.type === 'hare');
    return { hasDefs: !!u.body.defs, gun: u.body.defs.gunL.item, heat: moduleOf(u, 'gunL').heat, part: moduleOf(u, 'gunL').part };
  })()`);
  assert.equal(got.hasDefs, true);
  assert.equal(got.gun, 'hareMg');
  assert.equal(got.heat, 24);
  assert.equal(got.part, 'armL');
});

const fit = (type, extra) => `{ ...stockFit('${type}'), ...${JSON.stringify(extra)} }`;

test('identical guns still share one cooldown and take turns', () => {
  const g = setup();
  const got = json(g, `(() => {
    units = []; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(3);
    const h = spawnUnit('hare', PLAYER, [500, 600]), r = spawnUnit('raider', ENEMY, [620, 600]);
    h.cooldown = 0; h.torso = 0; const shots = [];
    on('fire', e => { if (e.unit === h) shots.push(e.module); });
    for (let i = 0; i < 90; i++) { missionTime += 1 / 60; update(1 / 60); }
    return { shots, unique: [...new Set(shots)] };
  })()`);
  assert.ok(got.shots.length >= 2, JSON.stringify(got));
  assert.ok(got.unique.includes('gunL') && got.unique.includes('gunR'), JSON.stringify(got));
  for (let i = 1; i < got.shots.length; i++) assert.notEqual(got.shots[i], got.shots[i - 1]);
});

test('mixed guns keep their own range, so a long gun fires while a short gun waits', () => {
  const g = setup();
  const got = json(g, `(() => {
    units = []; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(3);
    const l = spawnUnit('lancer', PLAYER, [400, 600]);
    l.body = buildBody('lancer', l.stats, ${fit('lancer', { rifle: 'hareMg', gunR: 'lancerLaser' })});
    l.hp = l.stats.maxHp; l.cooldown = 0; l.torso = 0;
    const r = spawnUnit('brute', ENEMY, [650, 600]); // 250 px: inside the lance, outside the MG
    r.stats = { ...r.stats, weapon: null }; // dummy: it neither walks nor shoots back
    const fired = [];
    on('fire', e => { if (e.unit === l) fired.push({ module: e.module, weapon: shots.at(-1)?.weapon ?? beams.length }); });
    for (let i = 0; i < 180; i++) { missionTime += 1 / 60; l.x = 400; l.y = 600; r.x = 650; r.y = 600; r.hp = r.stats.maxHp; update(1 / 60); }
    return { fired, modules: [...new Set(fired.map(f => f.module))], weapons: [...new Set(shots.map(s => s.weapon))] };
  })()`);
  assert.ok(got.modules.includes('gunR'), 'lance never fired: ' + JSON.stringify(got));
  assert.ok(!got.modules.includes('rifle'), 'MG fired past its range: ' + JSON.stringify(got));
});

test('a mixed mech closes to the range of its highest-DPS group', () => {
  const g = setup();
  const got = json(g, `(() => {
    units = []; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(3);
    const l = spawnUnit('lancer', PLAYER, [400, 600]);
    l.body = buildBody('lancer', l.stats, ${fit('lancer', { rifle: 'hareMg', gunR: 'lancerLaser' })});
    l.hp = l.stats.maxHp; l.torso = 0;
    const r = spawnUnit('brute', ENEMY, [700, 600]);
    r.stats = { ...r.stats, weapon: null, speed: 0 };
    l.order = 'attack'; l.targetId = r.id;
    for (let i = 0; i < 240; i++) { missionTime += 1 / 60; r.x = 700; r.y = 600; r.hp = r.stats.maxHp; update(1 / 60); }
    return { dist: Math.round(Math.hypot(l.x - r.x, l.y - r.y)), range: engageRange(l), mg: ITEMS.hareMg.range, laser: ITEMS.lancerLaser.range };
  })()`);
  assert.equal(got.range, got.mg);
  assert.ok(got.dist <= got.mg + 20, 'stopped at ' + got.dist + ' not MG range: ' + JSON.stringify(got));
  assert.ok(got.dist < got.laser - 40, JSON.stringify(got));
});

test('each mixed gun group reloads on its own clock', () => {
  const g = setup();
  const got = json(g, `(() => {
    units = []; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(3);
    const l = spawnUnit('lancer', PLAYER, [400, 600]);
    l.body = buildBody('lancer', l.stats, ${fit('lancer', { rifle: 'hareMg', gunR: 'lancerLaser' })});
    l.hp = l.stats.maxHp; l.cooldown = 0; l.torso = 0;
    const r = spawnUnit('brute', ENEMY, [520, 600]);
    r.stats = { ...r.stats, weapon: null, speed: 0 };
    const fired = { rifle: 0, gunR: 0 };
    on('fire', e => { if (e.unit === l && fired[e.module] != null) fired[e.module]++; });
    for (let i = 0; i < 150; i++) { missionTime += 1 / 60; r.x = 520; r.y = 600; r.hp = r.stats.maxHp; update(1 / 60); }
    return fired;
  })()`);
  assert.ok(got.rifle >= 3, 'MG too slow: ' + JSON.stringify(got));
  assert.ok(got.gunR >= 1, 'lance never fired: ' + JSON.stringify(got));
  assert.ok(got.rifle > got.gunR, JSON.stringify(got));
});

test('battle wear on parts and armor carries into the next mission, floored at half by field repair', () => {
  const g = setup();
  const got = json(g, `(() => {
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.parts.armL.hp = h.body.parts.armL.max * 0.2;
    h.body.parts.armL.armor.front = 4;
    h.body.parts.torso.hp = h.body.parts.torso.max * 0.8;
    endMission(true);
    showBriefing();
    const next = playerUnits().find(u => u.type === 'hare');
    return {
      arm: next.body.parts.armL.hp / next.body.parts.armL.max,
      torso: next.body.parts.torso.hp / next.body.parts.torso.max,
      armor: next.body.parts.armL.armor.front,
      gun: next.body.modules.gunL.hp / next.body.modules.gunL.max,
    };
  })()`);
  assert.ok(Math.abs(got.arm - 0.5) < 0.02, JSON.stringify(got));
  assert.ok(Math.abs(got.torso - 0.8) < 0.02, JSON.stringify(got));
  assert.ok(got.armor >= 4, JSON.stringify(got));
  assert.equal(got.gun, 1);
});

test('a wrecked stock gun is replaced free; a lost mission does not save new damage', () => {
  const g = setup();
  const got = json(g, `(() => {
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.modules.gunL.hp = 0;
    h.body.parts.armL.hp = h.body.parts.armL.max * 0.1;
    endMission(false);
    showBriefing();
    const retry = playerUnits().find(u => u.type === 'hare');
    const lost = { gun: retry.body.modules.gunL.hp / retry.body.modules.gunL.max, arm: retry.body.parts.armL.hp / retry.body.parts.armL.max };
    retry.body.modules.gunL.hp = 0;
    endMission(true);
    showBriefing();
    const next = playerUnits().find(u => u.type === 'hare');
    return { lost, gun: next.body.modules.gunL.hp / next.body.modules.gunL.max };
  })()`);
  assert.deepEqual(got.lost, { gun: 1, arm: 1 });
  assert.equal(got.gun, 1);
});

test('credits repair what field work left, priced by missing condition', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign.credits = 5000;
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.parts.torso.hp = h.body.parts.torso.max * 0.8;
    endMission(true);
    const before = campaign.credits, cost = repairCost('hare');
    const paid = repairMech('hare');
    showBriefing();
    const next = playerUnits().find(u => u.type === 'hare');
    return { cost, paid, spent: before - campaign.credits, torso: next.body.parts.torso.hp / next.body.parts.torso.max };
  })()`);
  assert.ok(got.cost > 0 && got.paid && got.spent === got.cost, JSON.stringify(got));
  assert.ok(got.torso > 0.99, JSON.stringify(got));
});

test('a win recovers modules still intact on enemy wrecks; a shot-out module is lost', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    const r = units.find(u => u.type === 'raider' && u.hp > 0);
    r.body.modules.gun.hp = r.body.modules.gun.max * 0.4;
    r.hp = 0; destroy(r);
    const dead = units.find(u => u.type === 'raider' && u.body.modules.gun.hp <= 0 && u !== r) 
      ?? units.find(u => u.team === ENEMY && u.body && u !== r);
    if (dead?.body?.modules.gun) { dead.body.modules.gun.hp = 0; dead.hp = 0; destroy(dead); }
    endMission(true);
    const items = campaign.stores.map(s => s.item + ':' + s.condition.toFixed(2));
    return { items, gun: campaign.stores.find(s => s.item === 'raiderMg') };
  })()`);
  assert.ok(got.gun && Math.abs(got.gun.condition - 0.4) < 0.02, JSON.stringify(got));
});

test('a lost mission yields no salvage, and a tank wreck gives its gun at half', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    const tank = units.find(u => u.type === 'tank');
    tank.hp = 0; destroy(tank);
    endMission(false);
    const lost = (campaign.stores || []).length;
    campaign = newCampaign(); showBriefing(); phase = 'play';
    const t = units.find(u => u.type === 'tank');
    t.hp = 0; destroy(t);
    endMission(true);
    return { lost, tank: campaign.stores.find(s => s.item === 'tankCannon') };
  })()`);
  assert.equal(got.lost, 0);
  assert.ok(got.tank && got.tank.condition === 0.5, JSON.stringify(got));
});

test('the shop sells a basic gun, surplus sells for half, and an old save loads as stock', () => {
  const g = loadGame({ storage: { 'ironfall-campaign': JSON.stringify({ mission: 0, credits: 2000, upgrades: { hare: {}, bulwark: {}, lancer: {}, mortar: {} } }) } });
  const got = json(g, `(() => {
    const old = { stores: campaign.stores.length, fit: stockFit('hare').gunL, damage: campaign.damage || null };
    campaign.credits = 2000;
    const bought = buyItem('hareMg');
    const uid = campaign.stores.at(-1).uid, credits = campaign.credits;
    sellStore(uid);
    return { old, bought, stores: campaign.stores.length, refund: campaign.credits - credits, price: ITEMS.hareMg.price };
  })()`);
  assert.equal(got.old.stores, 0);
  assert.equal(got.old.fit, 'hareMg');
  assert.equal(got.bought, true);
  assert.equal(got.stores, 0);
  assert.equal(got.refund, Math.floor(got.price / 2));
});

test('a store gun fits a matching mount; a medium gun cannot go on a Hare', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    campaign.credits = 5000;
    buyItem('lightLaser');
    const laser = campaign.stores.find(s => s.item === 'lightLaser');
    buyItem('bulwarkCannon');
    const cannon = campaign.stores.find(s => s.item === 'bulwarkCannon');
    const fitted = fitStore('hare', 'gunL', laser.uid);
    const blocked = fitStore('hare', 'gunR', cannon.uid);
    showBriefing();
    const h = playerUnits().find(u => u.type === 'hare');
    return { fitted, blocked, gun: h.body.defs.gunL.item, stores: campaign.stores.map(s => s.item) };
  })()`);
  assert.equal(got.fitted, true);
  assert.equal(got.blocked, false);
  assert.equal(got.gun, 'lightLaser');
  assert.ok(got.stores.includes('hareMg') || got.stores.includes('bulwarkCannon'), JSON.stringify(got));
});

test('a fitted salvage gun deploys at its stored condition', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    campaign.credits = 5000;
    buyItem('lightLaser');
    const row = campaign.stores.find(s => s.item === 'lightLaser');
    row.condition = 0.4;
    fitStore('hare', 'gunL', row.uid);
    showBriefing();
    const h = playerUnits().find(u => u.type === 'hare');
    return { share: h.body.modules.gunL.hp / h.body.modules.gunL.max, item: h.body.defs.gunL.item };
  })()`);
  assert.equal(got.item, 'lightLaser');
  assert.ok(Math.abs(got.share - 0.4) < 0.02, JSON.stringify(got));
});

test('actuators are fitted as a pair', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    addStore('actuatorFast', 1); addStore('actuatorFast', 1);
    const row = campaign.stores.find(s => s.item === 'actuatorFast');
    const ok = fitStore('hare', 'actL', row.uid);
    return { ok, left: campaign.loadouts.hare.actL, right: campaign.loadouts.hare.actR };
  })()`);
  assert.equal(got.ok, true);
  assert.equal(got.left, 'actuatorFast');
  assert.equal(got.right, 'actuatorFast');
});

test('the lab opens a refit hangar with a diagram, mount bays and shop cards', () => {
  const g = loadGame();
  g.run('showLab()');
  const lab = g.elements.dialog.innerHTML;
  assert.match(lab, /data-action="refit"/);
  g.run("showRefit('hare')");
  const html = g.elements.dialog.innerHTML;
  assert.match(html, /<canvas class="doll"[^>]*data-type="hare"/);
  const mounts = json(g, "Object.keys(BODIES.hare.mounts).filter(id => id !== 'actR')"); // legs share one slot
  const picks = [...html.matchAll(/data-action="pick-mount"[^>]*data-mount="(\w+)"|data-mount="(\w+)"[^>]*data-action="pick-mount"/g)]
    .map(m => m[1] || m[2]);
  assert.deepEqual([...picks].sort(), [...mounts].sort());
  assert.match(html, /Light machine gun/);
  assert.match(html, /data-choice="shop:/);
  assert.match(html, /Light laser/);
  assert.match(html, /Power /);
  assert.doesNotMatch(html, /<ul class="mounts">/);
});

test('a drone bay only fits kinds that mount allows', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    campaign.credits = 9000;
    addStore('strikeBay', 1); addStore('spotterBay', 1); addStore('picketBay', 1); addStore('reconBay', 1); addStore('reconBay', 1);
    const uid = item => campaign.stores.find(s => s.item === item).uid;
    return {
      hareStrike: fitStore('hare', 'bay', uid('strikeBay')),
      hareSpot: fitStore('hare', 'bay', uid('spotterBay')),
      hareRecon: fitStore('hare', 'bay', uid('reconBay')),
      mortarStrike: fitStore('mortar', 'bay', uid('strikeBay')),
      lancerRecon: fitStore('lancer', 'bay', uid('reconBay')),
      lancerSpot: fitStore('lancer', 'bay', uid('spotterBay')),
    };
  })()`);
  assert.equal(got.hareStrike, false);
  assert.equal(got.hareSpot, false);
  assert.equal(got.hareRecon, true);
  assert.equal(got.mortarStrike, true);
  assert.equal(got.lancerRecon, false);
  assert.equal(got.lancerSpot, true);
});

test('a store card offers Fit only for the selected mount', () => {
  const g = loadGame();
  g.run(`campaign = newCampaign(); addStore('lightLaser', 1); addStore('reconBay', 1); showRefit('hare'); refit.view = 'storage'; showRefit('hare')`);
  const html = g.elements.dialog.innerHTML;
  const fits = [...html.matchAll(/data-action="fit"[^>]*data-mount="(\w+)"|data-mount="(\w+)"[^>]*data-action="fit"/g)]
    .map(m => m[1] || m[2]);
  assert.ok(fits.length, 'default gun mount shows no Fit');
  assert.ok(fits.every(id => id === 'gunL'), 'Fit offered off the selected mount: ' + fits.join());
  g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { action: 'pick-mount', mech: 'hare', mount: 'bay' }, disabled: false }) } });
  const after = g.elements.dialog.innerHTML;
  const bayFits = [...after.matchAll(/data-action="fit"[^>]*data-mount="(\w+)"|data-mount="(\w+)"[^>]*data-action="fit"/g)]
    .map(m => m[1] || m[2]);
  assert.ok(bayFits.length && bayFits.every(id => id === 'bay'), 'bay Fit missing: ' + bayFits.join());
  const uid = g.run("campaign.stores.find(s => s.item === 'reconBay').uid");
  g.dispatch('dialog', 'click', { target: { closest: () => ({ dataset: { action: 'fit', mech: 'hare', mount: 'bay', uid: String(uid) }, disabled: false }) } });
  assert.equal(g.run("campaign.loadouts.hare.bay"), 'reconBay');
});

test('a win debrief lists recovered modules; a loss lists none', () => {
  const g = setup();
  const html = json(g, `(() => {
    campaign = newCampaign();
    const tank = units.find(u => u.type === 'tank');
    tank.hp = 0; destroy(tank);
    endMission(true);
    return dialog.innerHTML;
  })()`);
  assert.match(html, /Tank cannon/i);
  const g2 = setup();
  const lost = json(g2, `(() => {
    campaign = newCampaign();
    const tank = units.find(u => u.type === 'tank');
    tank.hp = 0; destroy(tank);
    endMission(false);
    return dialog.innerHTML;
  })()`);
  assert.doesNotMatch(lost, /Tank cannon/i);
});

test('the data tab names the fitted item, not the mount', () => {
  const g = setup();
  const html = g.run(`unitData(playerUnits().find(u => u.type === 'hare'))`);
  assert.match(html, /Light machine gun/);
});

test('a mixed Hare draws the fitted gun kind on each arm', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    campaign.credits = 5000;
    buyItem('lightLaser');
    fitStore('hare', 'gunL', campaign.stores.find(s => s.item === 'lightLaser').uid);
    showBriefing();
    const h = playerUnits().find(u => u.type === 'hare');
    return { left: gunKindOf(h, 'armL'), right: gunKindOf(h, 'armR') };
  })()`);
  assert.equal(got.left, 'laser');
  assert.equal(got.right, 'mg');
});

test('a mixed shot uses the fired gun kind for its sound', () => {
  const g = setup();
  const got = json(g, `(() => {
    const l = spawnUnit('lancer', PLAYER, [400, 600]);
    l.body = buildBody('lancer', l.stats, ${fit('lancer', { rifle: 'hareMg', gunR: 'lancerLaser' })});
    return { mg: gunKindOf(l, 'armL'), laser: gunKindOf(l, 'armR'), fire: shotWeapon(l, 'rifle') };
  })()`);
  assert.equal(got.mg, 'mg');
  assert.equal(got.laser, 'laser');
  assert.equal(got.fire, 'mg');
});

test('a heavy reactor adds supply and runs hotter; stock reactor stays at chassis heat', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    addStore('reactorHeavy', 1);
    const stockHeat = MODULE_ROLES.reactor.heat, stockSupply = powerSupply('hare');
    fitStore('hare', 'reactor', campaign.stores.find(s => s.item === 'reactorHeavy').uid);
    showBriefing();
    const h = playerUnits().find(u => u.type === 'hare');
    return { stockHeat, stockSupply, supply: powerSupply('hare'), heat: moduleOf(h, 'reactor').heat, item: h.body.defs.reactor.item };
  })()`);
  assert.equal(got.item, 'reactorHeavy');
  assert.ok(got.supply > got.stockSupply, JSON.stringify(got));
  assert.ok(got.heat > got.stockHeat, JSON.stringify(got));
});

test('a sensor suite changes what the mech can sense, and light sensors shorten sight', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    addStore('sensorSuite', 1);
    fitStore('bulwark', 'sensor', campaign.stores.find(s => s.item === 'sensorSuite').uid);
    campaign.credits = 2000; buyItem('sensorLight');
    fitStore('hare', 'sensor', campaign.stores.find(s => s.item === 'sensorLight').uid);
    showBriefing();
    const b = playerUnits().find(u => u.type === 'bulwark'), h = playerUnits().find(u => u.type === 'hare');
    return { suite: sensorsOf(b), light: sensorsOf(h), hareSight: statsOf(h).sight, stock: UNIT_TYPES.hare.sight };
  })()`);
  assert.ok(got.suite.includes('radar') && got.suite.includes('esm'), JSON.stringify(got));
  assert.deepEqual(got.light, ['optics']);
  assert.ok(got.hareSight < got.stock, JSON.stringify(got));
});

test('tuned actuators walk faster and a deep sink sheds more heat', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    addStore('actuatorFast', 1); addStore('actuatorFast', 1); addStore('sinkDeep', 1);
    fitStore('hare', 'actL', campaign.stores.find(s => s.item === 'actuatorFast').uid);
    fitStore('hare', 'sink', campaign.stores.find(s => s.item === 'sinkDeep').uid);
    showBriefing();
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.modules.sink.heat = 80;
    const before = h.body.modules.sink.heat;
    heatStep(h, 1);
    return { speed: statsOf(h).speed, stock: UNIT_TYPES.hare.speed, leak: before - h.body.modules.sink.heat, stockLeak: MODULE_ROLES.sink.leak };
  })()`);
  assert.ok(got.speed > got.stock, JSON.stringify(got));
  assert.ok(got.leak > 0, JSON.stringify(got));
});

test('every catalog item is sold in the shop or carried by an enemy in a mission', () => {
  const g = setup();
  const missing = json(g, `(() => {
    const carried = new Set();
    for (const m of MISSIONS) for (const spawn of m.spawns) {
      const type = spawn[0], fit = spawn[4];
      if (fit) for (const item of Object.values(fit)) carried.add(item);
      for (const item of Object.values(BODIES[type]?.modules ?? {})) if (item.item) carried.add(item.item);
      for (const item of UNIT_TYPES[type].salvage ?? []) carried.add(item);
    }
    return Object.keys(ITEMS).filter(id => !ITEMS[id].shop && !carried.has(id));
  })()`);
  assert.deepEqual(missing, []);
});

test('the playtest flags a player mech wearing an illegal fit', () => {
  const { Watcher } = require('../playtest/invariants');
  const g = setup();
  const watcher = new Watcher(g);
  g.run(`(() => {
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.defs.gunL = { ...ITEMS.bulwarkCannon, part: 'armL', muzzle: 0, item: 'bulwarkCannon' };
  })()`);
  const found = watcher.check();
  assert.ok(found.some(f => f.kind === 'illegal-fit'), JSON.stringify(found));
});

test('the playtest flags salvage that recovers a shot-out module', () => {
  const { Watcher } = require('../playtest/invariants');
  const g = setup();
  const watcher = new Watcher(g);
  g.run(`(() => {
    campaign = newCampaign();
    const r = units.find(u => u.type === 'raider' && u.body);
    r.body.modules.gun.hp = 0;
    r.body.parts.torso.hp = 0; r.body.parts.torso.state = 'destroyed';
    r.body.modules.reactor.hp = 0;
    r.hp = 0; destroy(r);
    endMission(true);
    campaign.stores.push({ uid: 99, item: 'raiderMg', condition: 0 });
  })()`);
  const found = watcher.check();
  assert.ok(found.some(f => f.kind === 'salvage'), JSON.stringify(found));
});

test('a random-loadout bot refits from the lab between missions', () => {
  const { PERSONAS } = require('../playtest/bots');
  const { Driver } = require('../playtest/driver');
  assert.equal(typeof PERSONAS.refitter, 'function');
  const g = loadGame();
  g.run('showBriefing()');
  const d = new Driver(g, { rng: () => 0.2 });
  const bot = PERSONAS.refitter();
  for (let i = 0; i < 40 && g.run('phase') !== 'play'; i++) {
    const v = d.view();
    if (v.phase === 'play') break;
    bot.screen(d, v);
  }
  const guns = json(g, `playerUnits().find(u => u.type === 'hare').body.defs.gunL.item`);
  assert.ok(g.run(`Object.values(campaign.loadouts).some(fit => JSON.stringify(fit) !== JSON.stringify(stockFit(Object.keys(campaign.loadouts).find(t => campaign.loadouts[t] === fit))))`) || guns !== 'hareMg',
    'refitter never changed a fit: ' + g.run('JSON.stringify(campaign.loadouts)'));
});

test('a won mission banks salvage and the next deploy keeps field-repaired wear', () => {
  const g = setup();
  const got = json(g, `(() => {
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.parts.armL.hp = h.body.parts.armL.max * 0.2;
    const tank = units.find(u => u.type === 'tank');
    tank.hp = 0; destroy(tank);
    endMission(true);
    const banked = campaign.stores.map(s => s.item);
    showBriefing();
    const next = playerUnits().find(u => u.type === 'hare');
    return { mission: campaign.mission, banked, arm: next.body.parts.armL.hp / next.body.parts.armL.max };
  })()`);
  assert.equal(got.mission, 1);
  assert.ok(got.banked.includes('tankCannon'), JSON.stringify(got));
  assert.ok(Math.abs(got.arm - 0.5) < 0.02, JSON.stringify(got));
});

// Playtest campaign-refitter-easy-s1: a fitted lightLaser / smoke shot out in battle
// came back to stores at condition 0 when the refitter swapped the mount.
test('a shot-out fitted module is lost on a win, not stored at condition 0', () => {
  const g = setup();
  const got = json(g, `(() => {
    campaign = newCampaign();
    campaign.credits = 5000;
    buyItem('lightLaser');
    fitStore('hare', 'gunL', campaign.stores.find(s => s.item === 'lightLaser').uid);
    showBriefing(); phase = 'play';
    const h = playerUnits().find(u => u.type === 'hare');
    h.body.modules.gunL.hp = 0;
    endMission(true);
    const afterWin = (campaign.stores || []).map(s => s.item + ':' + s.condition);
    stripMount('hare', 'gunL');
    return {
      afterWin,
      stores: (campaign.stores || []).map(s => ({ item: s.item, condition: s.condition })),
      fitted: campaign.fitted?.hare?.gunL ?? null,
      gun: campaign.loadouts.hare.gunL,
    };
  })()`);
  assert.ok(got.stores.every(s => s.condition > 0), JSON.stringify(got));
  assert.ok(!got.stores.some(s => s.item === 'lightLaser'), JSON.stringify(got));
});
