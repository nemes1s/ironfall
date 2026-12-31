// Contract Run balance: the curve, force sizing, economy and surface pressure.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const g = loadGame();
g.run(`
  globalThis.B = {
    // A run fielding these chassis, whole unless hurt.
    lance(types, { hurt = false, up = 0, depth = 0 } = {}) {
      mode = 'run'; campaign = newRun(3);
      campaign.hangar = types.map(t => makeHangarMech(t, { damaged: hurt, upgrades: up ? { armor: up, weapons: up } : {} }));
      campaign.deployed = campaign.hangar.map(m => m.id);
      applyHangarMaps();
      campaign.contractsWon = depth;
      return campaign;
    },
    gen: (i, more = {}) => {
      const f = Object.keys(FACTIONS);
      return generateMission({ seed: 100 + i, world: 'ashfall', employer: 'unsworn', enemy: f[(i * 5 + 3) % f.length],
        template: CONTRACT_TEMPLATES[i % CONTRACT_TEMPLATES.length], mods: [], ...more });
    },
    rows: m => [...m.spawns, ...(m.events || []).flatMap(e => e.spawns || [])],
    // Threat of a force, counting tougher hulls and harder hits.
    threat: m => B.rows(m).reduce((n, r) => n + threatOf(r[0]) * (r[5]?.hull || 1), 0) * (m.field?.might || 1),
    mean(f, n = 24) { let s = 0; for (let i = 0; i < n; i++) s += f(i); return s / n; },
    force: (more = {}, n = 24) => B.mean(i => B.threat(B.gen(i, more)), n),
    wreck(type, fit) {
      const u = spawnUnit(type, ENEMY, [500, 500], fit ? { fit: { ...stockFit(type), ...fit } } : {});
      u.hp = 0; emit('destroy', { unit: u }); return u;
    },
    battle(depth = 0, risk = 'mid') {
      startRun(5); campaign.contractsWon = depth; refreshBoard();
      takeContract(campaign.board.find(c => c.mission.risk === risk).id);
      showBriefing(); phase = 'play'; overlay.hidden = true;
    },
    land(seed = 5) {
      mode = 'run'; campaign = newRun(seed); refreshBoard(); surfLand(surfMap().landings[0]);
      const op = surfOp(); op.forces = []; op.calm = true; return op;
    },
    win() { showBriefing(); phase = 'play'; for (const o of objectives) if (o.primary) o.status = 'done'; endMission(true); },
  };`);
const run = body => JSON.parse(g.run(`JSON.stringify((() => { ${body} })())`));
const FOUR = "['hare', 'bulwark', 'lancer', 'mortar']";

test('enemy forces follow the strength, condition and upgrades of the lance', () => {
  const got = run(`
    const of = (types, o) => { B.lance(types, { depth: 6, ...o }); return B.force(); };
    return {
      weak: of(['hare', 'bulwark', 'raider']), strong: of(['hare', 'bulwark', 'bulwark']),
      hurt: of(${FOUR}, { hurt: true }), whole: of(${FOUR}), up: of(${FOUR}, { up: 2 }),
    };`);
  assert.ok(got.weak < got.strong * 0.92, JSON.stringify(got));
  assert.ok(got.hurt < got.whole * 0.92, JSON.stringify(got));
  assert.ok(got.up > got.whole * 1.1, JSON.stringify(got));
});

test('the jump from two mechs to three or four is gentler early in a run', () => {
  const got = run(`
    const of = (types, depth) => { B.lance(types, { depth }); return B.force(); };
    return { two: of(['hare', 'bulwark'], 1), three: of(['hare', 'bulwark', 'lancer'], 1),
      four: of(${FOUR}, 1), fourLater: of(${FOUR}, 8) };`);
  assert.ok(got.three < got.two * 1.9, JSON.stringify(got));
  assert.ok(got.four < got.two * 2.8, JSON.stringify(got));
  assert.ok(got.fourLater > got.four * 1.5, JSON.stringify(got));
});

test('a board contract is resized for the lance that takes it and keeps its pay', () => {
  const got = run(`
    const out = { before: 0, after: 0, same: true };
    for (let seed = 1; seed <= 6; seed++) {
      mode = 'run'; campaign = newRun(seed); refreshBoard();
      const job = campaign.board[seed % 3], terms = m => [m.reward, m.name, m.layout, m.mods.join()].join();
      const was = terms(job.mission);
      out.before += B.threat(job.mission);
      addHangarMech('lancer'); addHangarMech('bulwark');
      takeContract(job.id);
      const m = campaign.contract.mission;
      out.after += B.threat(m); out.same &&= terms(m) === was;
    }
    return out;`);
  assert.ok(got.after > got.before * 1.3, JSON.stringify(got));
  assert.equal(got.same, true);
});

test('enemy strength and pay keep growing past ten wins', () => {
  const got = run(`
    const at = depth => { B.lance(${FOUR}, { depth }); return { force: B.force(), pay: B.mean(i => B.gen(i).reward) }; };
    const a = at(10), b = at(20), c = at(40);
    B.battle(20);
    const foe = units.find(u => u.team === ENEMY && statsOf(u).weapon && statsOf(u).kind !== 'structure');
    return { a, b, c, hit: statsOf(foe).damage / UNIT_TYPES[foe.type].damage };`);
  assert.ok(got.b.force > got.a.force * 1.15, JSON.stringify(got));
  assert.ok(got.c.force > got.b.force * 1.15, JSON.stringify(got));
  assert.ok(got.b.pay > got.a.pay * 1.15 && got.c.pay > got.b.pay * 1.15, JSON.stringify(got));
  assert.ok(got.hit > 1.1, JSON.stringify(got));
});

test('repairing a mech from half costs well under replacing it', () => {
  const got = run(`
    return Object.keys(MECH_PRICE).map(t => {
      B.lance([t], { hurt: true });
      return { t, cost: repairCost(lanceIds()[0]), price: mechPrice(t) };
    });`);
  for (const r of got) assert.ok(r.cost > r.price * 0.2 && r.cost < r.price * 0.65, JSON.stringify(r));
});

test('risk tiers separate for a two-mech lance', () => {
  const got = run(`
    B.lance(['hare', 'bulwark'], { hurt: true });
    return Object.fromEntries(['low', 'mid', 'high'].map(risk => [risk, B.force({ risk }, 36)]));`);
  assert.ok(got.mid > got.low * 1.2, JSON.stringify(got));
  assert.ok(got.high > got.mid * 1.3, JSON.stringify(got));
  assert.ok(got.high > got.low * 1.8, JSON.stringify(got));
});

test('fire support fields a smaller force than skirmishers', () => {
  const got = run(`
    B.lance(${FOUR}, { depth: 6 });
    const of = doctrine => B.force({ site: { doctrine } });
    return { standoff: of('standoff'), swarm: of('swarm') };`);
  assert.ok(got.standoff < got.swarm * 0.9, JSON.stringify(got));
});

test('early wins pay enough scrap to build, and a late win offers one rare module at most', () => {
  const got = run(`
    B.battle(0);
    B.wreck('raider'); B.wreck('raider'); recoverSalvage();
    const early = lastSalvage.scrap, cheapest = Math.min(...Object.values(SCRAP_BUILDS).map(b => b.scrap));
    B.battle(10, 'high');
    B.wreck('hawk'); B.wreck('jammer'); B.wreck('nest'); B.wreck('brute', { sink: 'sinkDeep' });
    recoverSalvage();
    return { early, cheapest, rare: lastSalvage.picks.filter(p => ITEMS[p.item].rare).length,
      kept: lastSalvage.recovered.filter(s => ITEMS[s.item].rare).length };`);
  assert.ok(got.early >= 12 && got.cheapest <= got.early * 3, JSON.stringify(got));
  assert.equal(got.rare, 1, JSON.stringify(got));
  assert.equal(got.kept, 1, JSON.stringify(got));
});

test('the salvage oracle accepts the rare cap', () => {
  const { Watcher } = require('../playtest/invariants');
  const h = loadGame();
  h.run(`startRun(5); takeContract(campaign.board[1].id); showBriefing(); phase = 'play'; overlay.hidden = true;`);
  const w = new Watcher(h);
  h.run(`for (const t of ['hawk', 'jammer', 'nest', 'raider']) { const u = spawnUnit(t, ENEMY, [500, 500]); u.hp = 0; emit('destroy', { unit: u }); }
    endMission(true);`);
  assert.equal(h.run('lastSalvage.picks.filter(p => ITEMS[p.item].rare).length'), 1);
  assert.ok(h.run('lastSalvage.recovered.some(s => !ITEMS[s.item].rare)'), 'a common module fills the spare slot');
  assert.deepEqual(w.check().filter(f => f.kind === 'salvage'), []);
});

test('a faction that loses its depot district moves supply within days', () => {
  const got = run(`
    const op = B.land(), w = surfWorld(), m = surfMap();
    const f = w.factions[0], other = w.factions[1], home = m.cells[surfDepotOf(f).at].d;
    const rest = w.own.findIndex((o, d) => o === f && d !== home);
    surfFlip(home, other, true);
    const now = surfCutOff(f, m.seats[rest]);
    for (let i = 0; i < 5; i++) surfEndDay(true);
    const later = w.own.some((o, d) => o === f && !surfCutOff(f, m.seats[d]));
    return { now, later };`);
  assert.deepEqual(got, { now: true, later: true });
});

test('a seized depot cuts its owner off for a while only', () => {
  const got = run(`
    const op = B.land(), w = surfWorld(), m = surfMap(), depot = m.sites.find(s => s.kind === 'depot');
    const f = w.factions[depot.slot], at = m.seats[m.cells[depot.at].d];
    op.at = depot.at; surfAct('guard'); B.win();
    const now = surfCutOff(f, at);
    for (let i = 0; i < 6; i++) surfEndDay(true);
    return { now, later: surfCutOff(f, at) };`);
  assert.deepEqual(got, { now: true, later: false });
});

test('supply lasts five days and a battle burns one more', () => {
  const got = run(`
    const op = B.land(), full = op.supply, c = op.jobs[0];
    op.at = c.at; op.supply = 4;
    surfEngage(c.id);
    const day = op.day; B.win();
    return { full, burned: 4 - op.supply, days: op.day - day };`);
  assert.equal(got.full, 5);
  assert.equal(got.burned, got.days + 1, JSON.stringify(got));
});

test('reinforcements arrive inside the first minute', () => {
  const got = run(`
    const op = B.land(), c = op.jobs[0];
    op.at = c.at;
    surfSpawn('patrol', c.enemy, surfNear(c.at).find(n => surfCost(n) < Infinity));
    const site = surfField(c);
    const when = m => m.events.find(e => e.spawns && e.when.time !== undefined).when.time;
    const mod = B.gen(0, { mods: ['reserve'] });
    return { field: when(B.gen(0, { site })), mod: when(mod), mast: mod.objectives.find(o => o.tag === 'mast').deadline,
      text: JSON.stringify([site.notes, mod.intel, surfFieldRows(c)]) };`);
  assert.ok(got.field <= 60 && got.mod <= 60, JSON.stringify(got));
  assert.equal(got.mast, got.mod);
  assert.doesNotMatch(got.text, /2:00/);
  assert.equal(got.text.match(/Reserve at 0:45/g)?.length, 2, got.text);
});

test('the time bonus fits how long each job takes', () => {
  const got = run(`
    B.lance(${FOUR}, { depth: 3 });
    return Object.fromEntries(CONTRACT_TEMPLATES.map(job => [job, CONTRACT_SIDES.time({ job, heat: 3, lance: 4, risk: 'mid' })]));`);
  for (const [job, o] of Object.entries(got)) assert.ok(o.limit >= 60 && o.limit <= 300 && o.reward <= 600, job + JSON.stringify(o));
  assert.ok(got.relays.limit > got.hunt.limit * 1.5);
});

test('ship wear and crew upkeep are a real share of a win', () => {
  const got = run(`
    B.lance(${FOUR});
    wearShip('battle');
    const crew = Array.from({ length: 20 }, (_, i) => makeCrew({ seed: 3, i }));
    return { ship: shipRepairCost(), upkeep: Math.min(...crew.map(c => c.upkeep)), hire: Math.min(...crew.map(c => c.hire)) };`);
  assert.ok(got.ship >= 100 && got.ship <= 300, JSON.stringify(got));
  assert.ok(got.upkeep >= 60 && got.hire >= 200, JSON.stringify(got));
});

test('the Hare is tougher in a run', () => {
  const got = run(`B.lance(['hare']); return upgradedStats(lanceIds()[0]).maxHp;`);
  assert.ok(got >= 150, String(got));
});

test('playtest flags runs that die early, a free time bonus and a Hare that always falls', () => {
  const { balance } = require('../playtest/balance');
  const job = (i, wins, extra = {}) => ({ id: 'r' + i, job: { mode: 'run', persona: 'tactician', difficulty: 'normal', mission: 0 },
    outcome: wins >= 8 ? 'survived' : 'lost',
    missions: Array.from({ length: Math.max(1, wins) }, () => ({ mission: 'm' + i, won: wins > 0, time: 90, losses: [], dealt: {}, taken: {}, objectives: {}, ...extra })) });
  const kinds = rs => balance(rs).findings.map(f => f.kind).filter(k => k.startsWith('run-'));
  const good = [0, 1, 2, 3, 4].map(i => job(i, 8, { losses: i % 2 ? ['hare'] : ['bulwark'], objectives: { 'Win within 1:30': i < 3 ? 'done' : 'failed' } }));
  assert.deepEqual(kinds(good), []);
  assert.ok(kinds([0, 1, 2, 3, 4].map(i => job(i, i < 3 ? 1 : 8))).includes('run-early'));
  assert.ok(kinds([0, 1, 2, 3, 4].map(i => job(i, 8, { objectives: { 'Win within 10:00': 'done' } }))).includes('run-time-bonus'));
  assert.ok(kinds([0, 1, 2, 3, 4].map(i => job(i, 8, { losses: ['hare'] }))).includes('run-hare'));
});
