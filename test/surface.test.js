// Surface operations: the hex map, its rules, and how its fights reach the battle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { loadGame, root } = require('./harness');
const { Driver, parseButtons } = require('../playtest/driver');
const { PERSONAS } = require('../playtest/bots');

const HELPERS = `
  globalThis.T = {
    click: (action, data = {}) => dialog.listeners.click.forEach(fn => fn({ target: { closest: () => ({ dataset: { action, ...data }, disabled: false }) } })),
    land: (seed = 5, i = 0) => { mode = 'run'; campaign = newRun(seed); refreshBoard(); surfLand(surfMap().landings[i]); return surfOp(); },
    quiet: () => { const op = surfOp(); op.forces = []; op.calm = true; return op; },
    win: () => { showBriefing(); phase = 'play'; for (const o of objectives) if (o.primary) o.status = 'done'; endMission(true); },
    lose: () => { showBriefing(); phase = 'play'; endMission(false); },
    put: at => { const op = surfOp(); op.prev = surfNear(at).find(n => surfCost(n) < Infinity); op.at = at; },
    // A straight-ish walkable stretch of n steps from the lance.
    far: (n = 4) => { const op = surfOp(), m = surfMap(); return m.cells.map((_, i) => i).find(i => surfDist(i, op.at) === n && surfCost(i) < Infinity && !surfSiteAt(i)); },
    foe: (at, extra = {}) => { const f = surfSpawn('patrol', surfWorld().factions[1], at); Object.assign(f, extra); return f; },
    html: () => dialog.innerHTML,
  };`;
let shared;
const fresh = opts => { const g = loadGame(opts); g.run(HELPERS); return g; };
const game = opts => opts ? fresh(opts) : (shared ??= fresh());
const run = (g, body) => JSON.parse(g.run(`JSON.stringify((() => { ${body} })())`));

test('the same seed and world build the same map; other seeds differ', () => {
  const g = game();
  const got = run(g, `
    const snap = seed => { T.land(seed); return JSON.stringify([surfMap().cells, surfWorld(), surfOp()]); };
    const a = snap(7); surfForget(); const b = snap(7); const c = snap(8);
    return { same: a === b, differ: a !== c };`);
  assert.ok(got.same);
  assert.ok(got.differ);
});

test('every world gets 150-250 hexes, its biome, 2-3 factions and connected land', () => {
  const g = game();
  const got = run(g, `
    startRun(3);
    return WORLDS.map(w => {
      campaign.world = w.id;
      const m = surfMap(), s = surfWorld();
      const reach = surfFlood(m.landings[0]);
      const land = m.cells.map((_, i) => i).filter(i => surfCost(i) < Infinity);
      return { id: w.id, n: m.cells.length, biome: m.biome === WORLD_BIOMES[w.id], f: s.factions.length,
        holder: s.factions[0] === w.holder, landings: m.landings.length,
        cut: land.filter(i => reach[i] === Infinity).length + m.sites.filter(x => reach[x.at] === Infinity).length,
        kinds: [...new Set(m.cells.map(c => c.t))], sites: [...new Set(m.sites.map(x => x.kind))].sort(),
        owned: s.factions.every(f => s.own.includes(f)),
        local: s.factions.every(f => localPowers().includes(f)),
        roads: m.cells.filter(c => c.t === 'road').length };
    });`);
  for (const w of got) {
    assert.ok(w.n >= 150 && w.n <= 250, w.id);
    assert.ok(w.biome && w.holder && w.owned && w.local, JSON.stringify(w));
    assert.ok(w.f >= 2 && w.f <= 3, w.id);
    assert.equal(w.landings, 3);
    assert.equal(w.cut, 0, w.id + ' has cut-off land');
    assert.ok(w.roads > 5, w.id);
    assert.deepEqual(w.sites, ['depot', 'ruins', 'town', 'wreck']);
    for (const k of ['water', 'ford', 'road']) assert.ok(w.kinds.includes(k), `${w.id} lacks ${k}`);
  }
  const t = run(g, `return Object.fromEntries(Object.entries(SURF_TERRAIN).map(([k, v]) => [k, v.cost ?? null]));`);
  assert.ok(t.road < t.plains);
  for (const k of ['forest', 'marsh', 'mountain']) assert.ok(t[k] > t.plains, k);
  assert.equal(t.water, null);
  assert.ok(t.ford > 0);
});

test('biomes shape the ground', () => {
  const g = game();
  const got = run(g, `
    startRun(3);
    const share = (biome, kinds) => { let n = 0, all = 0;
      for (const w of WORLDS) if (WORLD_BIOMES[w.id] === biome) for (const c of surfMap(w.id).cells) { all++; if (kinds.includes(c.t)) n++; }
      return n / all; };
    return [share('woods', ['forest']), share('dust', ['forest']), share('marsh', ['marsh', 'water']), share('dust', ['marsh', 'water']),
      share('crags', ['mountain', 'hills']), share('woods', ['mountain', 'hills'])];`);
  assert.ok(got[0] > got[1] && got[2] > got[3] && got[4] > got[5], got.join());
});

test('landing starts a 14-day operation only on a landing hex', () => {
  const g = game();
  const got = run(g, `
    startRun(5);
    const m = surfMap(), bad = m.cells.findIndex((_, i) => !m.landings.includes(i));
    const refused = surfLand(bad), ok = surfLand(m.landings[1]), op = surfOp();
    return { refused, ok, at: op.at === m.landings[1] && op.drop === op.at, day: op.day, moves: op.moves, supply: op.supply, days: SURF.days, again: surfLand(m.landings[0]) };`);
  assert.deepEqual(got, { refused: false, ok: true, at: true, day: 1, moves: 6, supply: 5, days: 14, again: false });
});

test('marching spends moves by terrain and stops when they run out', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet();
    const to = T.far(2), route = surfRoute(op.at, to);
    surfMarch(to);
    const spent = SURF.moves - op.moves, arrived = op.at === to;
    op.moves = SURF.moves;
    const m = surfMap(), flood = surfFlood(op.at);
    const far = m.cells.map((_, i) => i).filter(i => flood[i] < Infinity).sort((a, b) => flood[b] - flood[a])[0];
    const reach = surfReach();
    surfMarch(far);
    return { spent, cost: route.cost, arrived, stopped: op.at !== far, inReach: reach.has(op.at), left: op.moves, goal: op.goal === far };`);
  assert.equal(got.spent, got.cost);
  assert.ok(got.arrived && got.stopped && got.inReach && got.goal);
  assert.ok(got.left >= 0);
});

test('stepping next to an enemy force stops the march and opens contact', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(); op.moves = 40;
    const to = T.far(6), route = surfRoute(op.at, to);
    const f = T.foe(route.path[3]);
    surfMarch(f.at);
    return { d: surfDist(op.at, f.at), contact: op.contact === f.id, moved: surfMarch(op.drop) };`);
  assert.equal(got.d, 1);
  assert.ok(got.contact);
  assert.equal(got.moved, false);
});

test('withdraw costs two moves and breaks contact; a toll buys passage', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(); op.moves = 40;
    const to = T.far(6), route = surfRoute(op.at, to);
    const f = T.foe(route.path[3]);
    surfMarch(f.at);
    const before = op.moves;
    surfWithdraw();
    const out = { spent: before - op.moves, d: surfDist(op.at, f.at), contact: op.contact };
    surfMarch(f.at);
    campaign.credits = 0;
    out.broke = surfToll();
    campaign.credits = 2000;
    const toll = surfTollCost(f);
    out.paid = surfToll(); out.cost = 2000 - campaign.credits === toll; out.after = op.contact;
    surfMarch(to);
    out.through = op.at === to;
    return out;`);
  assert.equal(got.spent, 2);
  assert.ok(got.d > 1);
  assert.equal(got.contact, null);
  assert.equal(got.broke, false);
  assert.ok(got.paid && got.cost && got.through);
  assert.equal(got.after, null);
});

test('ending the day refills moves, burns supply and moves enemies; camp patches the lance', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet();
    T.put(T.far(5)); op.moves = 1;
    const h = surfSpawn('hunter', surfWorld().factions[1], surfMap().cells.map((_, i) => i).find(i => surfDist(i, op.at) === 6 && surfCost(i) < Infinity));
    const d0 = surfDist(h.at, op.at);
    surfEndDay();
    const out = { day: op.day, moves: op.moves, supply: op.supply, closer: surfDist(h.at, op.at) < d0 };
    op.forces = []; op.moves = 1; out.tired = surfCamp();
    op.moves = 6; op.alert = 2;
    const id = lanceIds()[0], was = campaign.damage[id].parts.torso.share;
    out.camped = surfCamp();
    out.healed = campaign.damage[id].parts.torso.share > was; out.alert = op.alert; out.day3 = op.day;
    return out;`);
  assert.deepEqual(got, { day: 2, moves: 6, supply: 4, closer: true, tired: false, camped: true, healed: true, alert: 1, day3: 3 });
});

test('supply refills at the dropship, friendly towns and captured depots', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), m = surfMap();
    const fill = at => { op.at = at; op.supply = 2; surfArrive(); return op.supply; };
    const town = m.sites.find(s => s.kind === 'town'), depot = m.sites.find(s => s.kind === 'depot');
    const owner = surfOwner(town.at);
    campaign.standing[owner] = 0;
    const out = [fill(op.drop), fill(town.at), fill(depot.at)];
    campaign.standing[owner] = -20; out.push(fill(town.at));
    surfClear(depot); out.push(fill(depot.at));
    return out;`);
  assert.deepEqual(got, [5, 5, 2, 2, 5]);
});

test('empty supply cuts moves and blocks field repair after battle', () => {
  const g = game();
  const got = run(g, `
    const after = supply => {
      T.land(); const op = T.quiet();
      const c = op.jobs[0]; T.put(c.at); op.supply = supply;
      surfEngage(c.id); showBriefing(); phase = 'play';
      const id = lanceIds()[0], u = playerUnits().find(u => unitKey(u) === id);
      u.body.parts.torso.hp = u.body.parts.torso.max * 0.3;
      for (const o of objectives) if (o.primary) o.status = 'done';
      endMission(true);
      return campaign.damage[id].parts.torso.share;
    };
    const fed = after(5), dry = after(0);
    T.land(); const op = T.quiet(); T.put(T.far(5)); op.supply = 1; surfEndDay();
    return { fed, dry, moves: op.moves, camp: surfCamp() };`);
  assert.ok(got.fed >= 0.5, JSON.stringify(got));
  assert.ok(got.dry < 0.4 && got.dry > 0, JSON.stringify(got));
  assert.ok(got.moves < 6);
  assert.equal(got.camp, false);
});

test('sight follows sensors and drone bays; the drone scouts once a day', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet();
    const [hare, bulwark] = lanceIds(), full = surfSight();
    for (const k of Object.keys(campaign.loadouts[hare])) if (ITEMS[campaign.loadouts[hare][k]].role === 'droneBay') delete campaign.loadouts[hare][k];
    const noDrone = surfSight();
    campaign.deployed = [bulwark]; const heavy = surfSight();
    campaign.loadouts[bulwark].sensor = 'sensorSuite'; const suite = surfSight();
    campaign.deployed = [hare, bulwark];
    const m = surfMap(), hidden = m.cells.map((_, i) => i).filter(i => !surfSeen(i)).sort((a, b) => surfDist(b, op.at) - surfDist(a, op.at))[0];
    const f = T.foe(hidden), unseen = !surfKnown(f);
    const ok = surfScout(hidden);
    return { full, noDrone, heavy, suite, unseen, ok, seen: surfSeen(hidden), known: surfKnown(f), again: surfScout(hidden) };`);
  assert.ok(got.full > got.noDrone, JSON.stringify(got));
  assert.ok(got.noDrone > got.heavy, JSON.stringify(got));
  assert.ok(got.suite > got.heavy, JSON.stringify(got));
  assert.ok(got.unseen && got.ok && got.seen && got.known);
  assert.equal(got.again, false);
});

test('contracts come from the board, vary, expire and are replenished', () => {
  const g = game();
  const got = run(g, `
    const risks = new Set(), jobs = new Set();
    for (let s = 1; s <= 6; s++) for (const c of T.land(s).jobs) { risks.add(c.risk); jobs.add(c.template); }
    T.land(); const op = T.quiet();
    const first = op.jobs.map(c => c.id), n = first.length;
    const s = surfWorld();
    const sane = op.jobs.every(c => s.factions.includes(c.employer) && c.enemy === surfOwner(c.at) && c.enemy !== c.employer && c.pay >= 200);
    const hop = campaign.hop;
    for (let i = 0; i < 9; i++) surfEndDay();
    return { risks: risks.size, jobs: jobs.size, n, sane, gone: op.jobs.every(c => !first.includes(c.id)), now: op.jobs.length, hop: campaign.hop === hop };`);
  assert.equal(got.risks, 3);
  assert.ok(got.jobs >= 5, JSON.stringify(got));
  assert.ok(got.n >= 3 && got.sane && got.gone && got.now >= 1 && got.hop, JSON.stringify(got));
});

test('every contract can be reached before it expires', () => {
  const g = game();
  const got = run(g, `
    const bad = []; let n = 0; mode = 'run';
    const check = op => { for (const c of op.jobs) { if (c.posted !== op.day) continue; n++;
      const days = surfDaysTo(c.at);
      if (!(days < Infinity) || op.day + days > c.until || c.until > SURF.days) bad.push([campaign.seed, campaign.world, op.day, days, c.until]); } };
    WORLDS.forEach((w, i) => {
      campaign = newRun(i + 1); campaign.world = w.id;
      surfLand(surfMap().landings[i % 3]); const op = T.quiet();
      check(op);
      for (let d = 0; d < 13; d++) {
        if (d % 3 === 2) { const c = op.jobs[0]; if (c) T.put(c.at); op.moves = 0; }
        if (d === 8) op.supply = 0;
        surfEndDay(); check(op);
      }
    });
    return { bad, n };`);
  assert.deepEqual(got.bad, []);
  assert.ok(got.n > 60, String(got.n));
});

test('a contract fight carries the ground into generateMission and flips the district', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), c = op.jobs[0];
    const early = surfEngage(c.id);
    T.put(c.at);
    let site; const real = generateMission;
    generateMission = o => { site = o.site; return real(o); };
    const ok = surfEngage(c.id); generateMission = real;
    const job = campaign.contract, d = surfMap().cells[c.at].d;
    const out = { early, ok, biome: !!BIOMES[site.biome], layouts: site.layouts.some(k => LAYOUTS[k]), approach: Number.isFinite(site.approach),
      doctrine: !!DOCTRINES[site.doctrine], force: site.force >= 0.7 && site.force <= 1.3, notes: site.notes.length > 0,
      pay: job.mission.reward === c.pay, tagged: !!job.surface };
    T.win();
    out.won = campaign.contractsWon; out.flipped = surfWorld().own[d] === c.employer;
    out.gone = !op.jobs.some(j => j.id === c.id); out.alert = op.alert; out.rested = op.day > 1;
    out.back = /data-action="surface" data-focus/.test(T.html());
    return out;`);
  assert.deepEqual(got, { early: false, ok: true, biome: true, layouts: true, approach: true, doctrine: true, force: true, notes: true,
    pay: true, tagged: true, won: 1, flipped: true, gone: true, alert: 1, rested: true, back: true });
});

test('every terrain names known biomes and layouts, and together they use every layout', () => {
  const got = run(game(), `
    const rows = Object.values(SURF_TERRAIN).filter(t => t.cost), guards = Object.values(SURF_SITES).filter(s => s.guard).map(s => s.guard);
    const named = [...rows, ...guards].flatMap(r => r.layouts);
    return { biomes: rows.every(t => !t.biome || !!BIOMES[t.biome]), some: rows.every(t => t.layouts.length),
      unknown: named.filter(l => !LAYOUTS[l]), unused: Object.keys(LAYOUTS).filter(l => !named.includes(l)) };`);
  assert.deepEqual(got, { biomes: true, some: true, unknown: [], unused: [] });
});

test('a surface fight is built on the hex terrain, avoids the last layout and carries the foe', () => {
  const got = run(game(), `
    T.land(6); const op = T.quiet(), job = op.jobs.find(c => surfField(c).layouts.filter(l => LAYOUTS[l]).length > 1);
    job.risk = 'high'; T.put(job.at);
    const first = surfField(job), was = surfBattle(job).mission.layout;
    campaign.lastJob = { layout: was };
    const avoid = surfBattle(job).mission.layout !== was;
    surfEngage(job.id); showBriefing();
    const m = campaign.contract.mission;
    return { avoid, layout: first.layouts.includes(m.layout), biome: m.biome === first.biome, ground: !!m.map.landform,
      foe: m.foe === job.enemy, tier: tacticsTier() };`);
  assert.deepEqual(got, { avoid: true, layout: true, biome: true, ground: true, foe: true, tier: 2 });
});

test('town fitters take scrap before credits', () => {
  const got = run(game(), `
    T.land(); T.quiet(); const town = surfMap().sites.find(s => s.kind === 'town');
    T.put(town.at); surfArrive();
    campaign.credits = 0; campaign.scrap = 5000;
    const ok = surfAct('repair');
    return { ok, spent: campaign.scrap < 5000, credits: campaign.credits };`);
  assert.deepEqual(got, { ok: true, spent: true, credits: 0 });
});

test('approach, cut supply, nearby reserve and high ground shape the fight', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), m = surfMap();
    const at = m.cells.findIndex((c, i) => c.c > 4 && c.c < 10 && c.r > 3 && c.r < 8 && surfNear(i).every(n => surfCost(n) < Infinity));
    const west = at - 1;
    op.at = west; op.prev = west - 1;
    const f = T.foe(at);
    const keep = m.cells[west].t; m.cells[west].t = 'plains';
    const plain = surfField(f);
    m.cells[west].t = 'hills';
    const high = surfField(f); m.cells[west].t = keep;
    const other = T.foe(at + 2);
    const backed = surfField(f);
    op.forces = [f];
    // Cut off: the faction's depot is taken.
    const s = surfWorld(), depot = surfDepotOf(f.f);
    s.own[m.cells[at].d] = f.f;
    for (let d = 0; d < s.own.length; d++) s.own[d] = f.f;
    const fed = surfField(f);
    surfClear(depot);
    const starved = surfField(f);
    return { west: Math.abs(Math.abs(plain.approach) - Math.PI) < 0.01, plain: [!!plain.intel, !!plain.reserve], high: high.intel, backed: backed.reserve,
      fed: fed.wear ?? 1, starved: starved.wear };`);
  assert.deepEqual(got, { west: true, plain: [false, false], high: true, backed: true, fed: 1, starved: 0.8 });
});

test('a skirmish pays less and is no contract win', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(); op.moves = 40;
    const to = T.far(6), route = surfRoute(op.at, to), f = T.foe(route.path[3]);
    surfMarch(f.at);
    const own = surfWorld().own.join();
    surfEngage(f.id);
    const job = campaign.contract, pay = job.mission.reward;
    T.win();
    return { pay, won: campaign.contractsWon, house: campaign.houseJobs, stand: campaign.standing[job.employer], same: own === surfWorld().own.join(),
      gone: !op.forces.includes(f), contact: op.contact, held: campaign.contract, battles: op.battles };`);
  assert.ok(got.pay > 0 && got.pay < 1000, JSON.stringify(got));
  assert.equal(got.won, 0); assert.equal(got.house, 0);
  assert.ok(got.stand < 12 && got.same && got.gone && got.contact === null && got.held === null);
  assert.equal(got.battles, 1);
});

test('a lost fight sends the reserve back to the dropship and the map', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet();
    const spare = addHangarMech('lancer'); toggleDeploy(spare.id);
    const c = op.jobs[0]; T.put(c.at); surfEngage(c.id);
    T.lose();
    return { home: op.at === op.drop, gone: !op.jobs.some(j => j.id === c.id), map: /surf-map/.test(T.html()), held: campaign.contract };`);
  assert.deepEqual(got, { home: true, gone: true, map: true, held: null });
});

test('alert rises with time and wins, caps at 5 and calls hunters', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = surfOp();
    const hunters = () => op.forces.filter(f => f.kind === 'hunter').length;
    const start = hunters();
    for (let i = 0; i < 5; i++) { op.contact = null; op.event = null; surfEndDay(); }
    const timed = op.alert;
    for (let i = 0; i < 8; i++) surfRaise(1);
    op.contact = null; op.event = null; surfEndDay();
    return { start, timed, cap: op.alert, hunters: hunters() };`);
  assert.equal(got.start, 0);
  assert.ok(got.timed >= 1);
  assert.equal(got.cap, 5);
  assert.ok(got.hunters >= 1);
});

test('towns repair, trade and recruit', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), town = surfMap().sites.find(s => s.kind === 'town');
    campaign.credits = 50000;
    const away = surfAct('repair');
    T.put(town.at); surfArrive();
    const cost = surfRepairCost(), before = campaign.credits;
    const repaired = surfAct('repair');
    const out = { away, repaired, paid: before - campaign.credits === cost, whole: lanceIds().every(id => !campaign.damage[id]) };
    const offer = surfOffers(town);
    out.bought = surfAct('buy', offer.item); out.stored = campaign.stores.some(s => s.item === offer.item);
    out.again = surfAct('buy', offer.item);
    out.hired = surfAct('hire', offer.crew.id); out.crew = campaign.crew.length;
    return out;`);
  assert.deepEqual(got, { away: false, repaired: true, paid: true, whole: true, bought: true, stored: true, again: false, hired: true, crew: 1 });
});

test('wrecks give scrap or a module once; ruins give rare tech', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), m = surfMap(), wrecks = m.sites.filter(s => s.kind === 'wreck');
    T.put(wrecks[0].at);
    const worth = () => (campaign.scrap || 0) + campaign.credits, w0 = worth();
    const out = { scrap: surfAct('scrap') && worth() > w0, twice: surfAct('scrap') };
    T.put(wrecks[1].at);
    out.part = surfAct('salvage') && campaign.stores.length === 1;
    const ruins = m.sites.find(s => s.kind === 'ruins');
    T.put(ruins.at);
    out.guard = surfAct('guard');
    T.win();
    out.rare = campaign.stores.some(s => surfRare().includes(s.item));
    out.cleared = surfCleared(ruins);
    // The risky way: over many seeds it both pays and hurts.
    let good = 0, bad = 0;
    for (let s = 1; s <= 12; s++) {
      T.land(s); const o = T.quiet(); T.put(surfMap().sites.find(x => x.kind === 'ruins').at);
      surfAct('dig');
      if (campaign.stores.length) good++; else if (o.alert > 0) bad++;
    }
    out.risky = good > 0 && bad > 0;
    ITEMS.zzRare = { ...ITEMS.sinkDeep, rare: true };
    out.flag = surfRare().includes('zzRare') && surfRare().every(id => ITEMS[id].rare); delete ITEMS.zzRare;
    return out;`);
  assert.deepEqual(got, { scrap: true, twice: false, part: true, guard: true, rare: true, cleared: true, risky: true, flag: true });
});

test('a depot is taken in a fight and then supplies the lance', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), depot = surfMap().sites.find(s => s.kind === 'depot');
    T.put(depot.at); op.supply = 3;
    const ok = surfAct('guard'); T.win();
    return [ok, surfCleared(depot), op.supply];`);
  assert.deepEqual(got, [true, true, 5]);
});

test('random events offer choices on the talk plate and every choice resolves', () => {
  const g = game();
  const got = run(g, `
    let met = 0;
    for (let s = 1; s <= 3; s++) { const op = T.land(s); T.put(T.far(4)); for (let d = 0; d < 8 && !op.event; d++) { op.forces = []; op.contact = null; surfEndDay(); } if (op.event) met++; }
    const bad = [];
    for (const [id, e] of Object.entries(SURF_EVENTS)) e.choices.forEach((ch, i) => {
      const op = T.land(4); campaign.credits = 3000; T.put(T.far(4)); op.event = id;
      showSurface();
      if (!/talk-portrait/.test(T.html()) || !/data-action="surf-choose"/.test(T.html())) bad.push(id + ' plate');
      T.click('surf-choose', { choice: String(i) });
      if (op.event || campaign.credits < 0 || op.supply < 0 || op.supply > SURF.supply || op.alert < 0) bad.push(id + i);
      if (!/surf-map/.test(T.html())) bad.push(id + ' return');
    });
    const free = Object.values(SURF_EVENTS).every(e => e.choices.length >= 2 && e.choices.some(c => !(c.fx?.credits < 0)));
    return { met, bad, free };`);
  assert.ok(got.met >= 2);
  assert.deepEqual(got.bad, []);
  assert.ok(got.free);
});

test('lift off only at the dropship; the day limit extracts with a penalty; jumps wait', () => {
  const g = game();
  const got = run(g, `
    T.land(); let op = T.quiet(); campaign.credits = 3000;
    const hop = WORLDS.find(w => adjacent(campaign.world, w.id)).id;
    const out = { jump: travelTo(hop), take: takeContract(campaign.board[0].id) };
    T.put(T.far(3)); out.away = surfLift();
    T.put(op.drop); out.home = surfLift(); out.over = surfOp(); out.kept = campaign.credits;
    out.jump2 = travelTo(hop);
    surfLand(surfMap().landings[0]); op = T.quiet();
    T.put(T.far(4)); const c0 = campaign.credits, hp = campaign.ship.hp;
    for (let i = 0; i < 14; i++) surfEndDay();
    out.forced = surfOp() === null && campaign.surface.last.forced;
    out.fined = campaign.credits < c0 && campaign.ship.hp < hp;
    return out;`);
  assert.deepEqual(got, { jump: false, take: false, away: false, home: true, over: null, kept: 3000, jump2: true, forced: true, fined: true });
});

test('borders, holder and cleared sites persist; a majority takes the world', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), s = surfWorld(), rival = s.factions[1], w = campaign.world;
    const wreck = surfMap().sites.find(x => x.kind === 'wreck'); surfClear(wreck);
    const before = worldHolder(w);
    for (let d = 0; d <= s.own.length / 2; d++) surfFlip(d, rival, true);
    const now = worldHolder(w);
    surfLift();
    const own = s.own.join();
    continueRun();
    return { before: before === worldById(w).holder, now: now === rival, kept: worldHolder(w) === rival && surfWorld().own.join() === own,
      cleared: surfCleared(surfMap().sites.find(x => x.kind === 'wreck')), rivals: localRivals()[0] === rival, local: localPowers()[0] === rival,
      shown: T.html().includes(FACTIONS[rival].name + ' ·'), other: worldHolder('tidemark') === 'orun' };`);
  assert.deepEqual(got, { before: true, now: true, kept: true, cleared: true, rivals: true, local: true, shown: true, other: true });
});

test('factions push borders on their own', () => {
  const g = game();
  const moved = run(g, `
    let moved = 0;
    for (let s = 1; s <= 4; s++) { T.land(s); const op = T.quiet(), own = surfWorld().own.join();
      for (let d = 0; d < 12; d++) surfEndDay();
      if (surfWorld().own.join() !== own) moved++;
      if (surfWorld().factions.some(f => !surfWorld().own.includes(f))) return -1; }
    return moved;`);
  assert.ok(moved >= 2, String(moved));
});

test('districts you helped take pay income at high standing', () => {
  const g = game();
  const got = run(g, `
    T.land(); const op = T.quiet(), f = surfWorld().factions[1];
    surfFlip(surfWorld().own.findIndex(o => o !== f), f, true);
    const c0 = campaign.credits; surfEndDay(); const low = campaign.credits - c0;
    campaign.standing[f] = 40; surfEndDay();
    return [low, campaign.credits - c0];`);
  assert.equal(got[0], 0);
  assert.ok(got[1] > 0 && got[1] <= 200);
});

test('saves stay compact, resume mid-operation, and old saves migrate', () => {
  const storage = {};
  const g = game({ storage });
  const got = run(g, `
    T.land(); surfEndDay(); surfOp().event = null; saveRun();
    return { size: JSON.stringify(campaign.surface).length, op: JSON.stringify(surfOp()) };`);
  assert.ok(got.size < 6000, String(got.size));
  const h = game({ storage });
  assert.equal(run(h, `continueRun(); return JSON.stringify(surfOp());`), got.op);
  const old = JSON.parse(storage['ironfall-run']);
  delete old.surface;
  const o = game({ storage: { 'ironfall-run': JSON.stringify(old) } });
  assert.deepEqual(run(o, `continueRun(); return [surfOp(), worldHolder(campaign.world) === worldById(campaign.world).holder, surfLand(surfMap().landings[0])];`), [null, true, true]);
  const broken = { ...old, surface: { worlds: { ashfall: { own: 3 } }, op: { world: 'nowhere' } } };
  const b = game({ storage: { 'ironfall-run': JSON.stringify(broken) } });
  assert.deepEqual(run(b, `continueRun(); showSurface(); return [surfOp(), surfLand(surfMap().landings[0])];`), [null, true]);
});

test('resting after a late win never strands a lance that could still walk home', () => {
  const g = game();
  const got = run(g, `
    const bad = [];
    for (const left of [0, 1, 2, 3]) {
      T.land(); const op = T.quiet(), c = op.jobs[0];
      T.put(c.at); op.moves = SURF.moves;
      const home = surfDaysTo(op.drop);
      op.day = SURF.days - home - left; c.until = SURF.days;
      surfEngage(c.id); T.win();
      if (op.day + surfDaysTo(op.drop) > SURF.days) bad.push([left, op.day, surfDaysTo(op.drop)]);
    }
    return bad;`);
  assert.deepEqual(got, []);
});

test('an automated player finishes operations in about 3-5 battles', () => {
  const g = game();
  const got = run(g, `
    const out = [];
    for (let seed = 1; seed <= 8; seed++) {
      const op = T.land(seed, seed % 3);
      let guard = 0, leaving = false;
      const back = surfFlood(op.drop);
      while (surfOp() && guard++ < 400) {
        if (op.event) { surfChoose(SURF_EVENTS[op.event].choices.length - 1); continue; }
        if (op.contact) {
          const f = op.forces.find(f => f.id === op.contact);
          if (op.battles < 2 && f) { surfEngage(f.id); T.win(); } else if (!surfToll()) surfWithdraw();
          continue;
        }
        const home = surfDaysTo(op.drop);
        // Only work the lance can still walk home from.
        const jobs = op.jobs.filter(c => { const at = op.day + surfDaysTo(c.at); return at <= c.until && at + Math.ceil(back[c.at] / SURF.moves) < SURF.days; })
          .sort((a, b) => surfDaysTo(a.at) - surfDaysTo(b.at));
        const late = leaving ||= op.day + home >= SURF.days - 1 || op.battles >= 5 || (!jobs.length && op.day > SURF.days - 4);
        let goal = late ? op.drop : op.supply <= 2 ? surfNearestSupply() : jobs[0]?.at ?? op.at;
        if (goal === op.at) {
          if (late) { surfLift(); continue; }
          const c = jobs.find(c => c.at === op.at);
          if (c && surfEngage(c.id)) { T.win(); continue; }
          surfEndDay(); continue;
        }
        if (!surfMarch(goal)) surfEndDay();
      }
      out.push({ done: !surfOp(), battles: op.battles, forced: campaign.surface.last?.forced, guard });
    }
    return out;`);
  for (const r of got) assert.ok(r.done && !r.forced, JSON.stringify(r));
  const mean = got.reduce((s, r) => s + r.battles, 0) / got.length;
  assert.ok(mean >= 3 && mean <= 5.5, `mean battles ${mean}: ${JSON.stringify(got)}`);
});

test('people enter on the map; programmatic callers keep the list', () => {
  const g = game();
  const got = run(g, `
    const onMap = () => /class="surf-map"/.test(T.html());
    startRun(3); const out = { prog: !onMap() && /data-action="take"/.test(T.html()) };
    T.click('continue-run'); out.cont = onMap();
    T.click('new-run-now'); out.fresh = onMap();
    campaign.credits = 1000;
    T.click('travel', { world: WORLDS.find(w => adjacent(campaign.world, w.id)).id }); out.travel = onMap();
    T.click('starmap'); out.list = !onMap();
    T.click('surface'); out.tab = onMap();
    out.tabs = RUN_TABS[0].name + ':' + RUN_TABS[0].screens.map(s => s[1]).join();
    T.click('surf-land', { choice: String(surfMap().landings[0]) });
    const op = T.quiet(); out.landed = !!op;
    T.click('starmap'); out.listLive = !/data-action="take"/.test(T.html()) && /data-action="surf-show"/.test(T.html());
    T.click('surf-show', { contract: op.jobs[0].id }); out.shown = onMap() && /surf-march/.test(T.html());
    T.click('surf-layer', { choice: 'threat' });
    T.click('surf-end'); out.day = op.day;
    showJump(); out.jumpNote = /surf-jump/.test(T.html());
    return out;`);
  assert.deepEqual(got, { prog: true, cont: true, fresh: true, travel: true, list: true, tab: true, tabs: 'Surface:Map,List',
    landed: true, listLive: true, shown: true, day: 2, jumpNote: true });
});

test('the contact card offers fight, withdraw and toll; fight opens the briefing', () => {
  const g = game();
  g.run(`T.land(); const op = T.quiet(); op.moves = 40; campaign.credits = 1000;
    const to = T.far(6); surfMarch(T.foe(surfRoute(op.at, to).path[3]).at); showSurface();`);
  const acts = parseButtons(g.elements.dialog.innerHTML).map(b => b.action);
  for (const a of ['surf-fight', 'surf-withdraw', 'surf-toll']) assert.ok(acts.includes(a), a);
  assert.ok(parseButtons(g.elements.dialog.innerHTML).find(b => b.action === 'surf-end').disabled);
  g.run(`T.click('surf-fight')`);
  assert.match(g.elements.dialog.innerHTML, /data-action="deploy"/);
  assert.match(g.elements.dialog.innerHTML, /data-action="surface"/);
});

test('every layer and panel draws, with no wall of text and no teal', () => {
  const g = game();
  const pages = run(g, `
    const pages = []; startRun(2); showSurface(); pages.push(T.html());
    surfLand(surfMap().landings[0]); const op = surfOp();
    for (const l of Object.keys(SURF_LAYERS)) { T.click('surf-layer', { choice: l }); pages.push(T.html()); }
    for (const s of surfMap().sites) { T.put(s.at); op.seen = surfMap().cells.map(() => '1').join(''); showSurface(); pages.push(T.html()); surfSelect(s.at); pages.push(T.html()); }
    for (const c of op.jobs) { surfSelect(c.at); pages.push(T.html()); }
    for (const f of op.forces) { op.scout = f.at; surfSelect(f.at); pages.push(T.html()); }
    return pages;`);
  for (const html of pages) {
    for (const m of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) assert.ok(m[1].replace(/<[^>]+>/g, '').trim().length <= 80, m[1]);
    assert.equal(html.match(/.{60}(undefined|NaN).{20}/)?.[0], undefined);
  }
  const src = fs.readFileSync(path.join(root, 'js/surface-view.js'), 'utf8') + fs.readFileSync(path.join(root, 'js/surface.js'), 'utf8');
  for (const hex of src.match(/#[0-9a-f]{6}\b/gi) ?? []) {
    const [r, gg, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, gg, b), min = Math.min(r, gg, b), d = max - min;
    if (!d) continue;
    const h = 60 * (max === r ? ((gg - b) / d + 6) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4);
    const s = d / (1 - Math.abs(max + min - 1));
    assert.ok(!(s > 0.25 && h >= 140 && h <= 200), `teal ${hex}`);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'js/surface.js'), 'utf8'), /document\.|Math\.random|[^.\w]random\(\)/);
});

test('a bot that lands on the map finds its way to a contract', () => {
  const g = game();
  g.run('startRun(1); showSurface()');
  const d = new Driver(g, { rng: () => 0.5, log() {} }), bot = PERSONAS.tactician();
  for (let i = 0; i < 40 && !g.run('!!campaign.contract'); i++) bot.screen(d, d.view());
  assert.ok(g.run('!!campaign.contract'));
});
