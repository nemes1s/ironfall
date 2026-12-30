// Enemy tactics (js/tactics.js): tiers, unit roles, squads, the commander, personality,
// callouts and the safety rules that keep a battle finishable.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));
const far = { primary: true, type: 'reach', at: [60, 44], text: 'Far' };

// An empty flat field. Enemies think and walk; player mechs stand still and never shoot.
// `quiet` keeps shots from hurting anyone. `each` runs every tick.
let shared;
function arena({ risk = 'mid', objectives = [far], ...extra } = {}) {
  if (!shared) {
    shared = loadGame();
    shared.run(`updateObjectives = () => {}; thinkPlayer = () => {};
      var realSenses = updateSenses, realFire = fire;
      fire = (u, t, s, ...r) => { realFire(u, t, s, ...r); shots = []; };
      var fired = [], calls = [], each = () => {}, hooks = {};
      for (const k of ['fire', 'tactics', 'countermeasure']) on(k, e => {
        if (k === 'fire') fired.push({ id: e.unit.id, target: e.target.id, x: e.unit.x, y: e.unit.y });
        if (k === 'tactics') calls.push(e.kind);
        hooks[k]?.(e);
      });`);
  }
  const g = shared;
  g.run(`
    var M = { ...MISSIONS[0], name: 'Arena', map: { seed: 5, roads: [], clearings: [[32, 24, 60]] },
      start: [[4, 24], [4, 26], [6, 24], [6, 26]], spawns: [], objectives: ${JSON.stringify(objectives)},
      risk: ${JSON.stringify(risk)}, ...${JSON.stringify(extra)} };
    startMission(M, upgradedStats); phase = 'play'; overlay.hidden = true;
    units = []; shots = []; tracks = [new Map(), new Map()]; terrain.fill(TERRAIN.GROUND); seedRandom(7);
    updateSenses = realSenses; fired = []; calls = []; each = () => {}; hooks = {};
    var put = (type, team, x, y, o = {}) => {
      const u = spawnUnit(type, team, [x, y], { heading: team === PLAYER ? 0 : Math.PI, ...o });
      if (!u.stats.aggro) u.stats = { ...u.stats, aggro: 280 };
      u.wanderTimer = 99;
      return u;
    };
    var foe = (type, x, y, o) => put(type, ENEMY, x, y, o);
    var me = (type, x, y) => put(type, PLAYER, x, y);
    var run = s => { for (let i = 0; i < Math.round(s * 20); i++) { update(0.05); each(); } };
    var paint = (kind, x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) terrain[tileIndex(x, y)] = TERRAIN[kind]; };
    var hurt = (u, share) => { if (u.body) { u.body.parts.torso.hp = u.body.parts.torso.max * share; syncHp(u); } else u.hp = u.stats.maxHp * share; };
    var squad = u => tacticsSquad(u);
    var order = (u, task, goal) => { tacticsEnlist(); tacticsAssign(squad(u), task, goal); tactics().next = 1e9; };
    var faint = (u, x, y, by) => tracks[ENEMY].set(u.id, { q: 0.5, level: 1, x, y, err: 40, age: 0, by: [by.x, by.y], at: [x, y], seers: [] });
    var known = (u, by) => tracks[ENEMY].set(u.id, { q: 3, level: 3, x: u.x, y: u.y, err: 0, age: 0, by: [by.x, by.y], at: [u.x, u.y], seers: [by.id] });
  `);
  return g;
}
const high = o => arena({ risk: 'high', ...o });

// ---- Tiers -----------------------------------------------------------------------

test('tier follows risk, campaign mission, difficulty and tour', () => {
  const g = loadGame();
  const got = json(g, `
    const of = m => { startMission(m, upgradedStats); return tacticsTier(); };
    const camp = MISSIONS.map(of);
    const risk = ['low', 'mid', 'high'].map(risk => of({ ...MISSIONS[0], risk }));
    setOption('difficulty', 'easy'); const easy = of({ ...MISSIONS[0], risk: 'high' });
    battleDifficulty = 'hard'; const coop = tacticsTier(); battleDifficulty = null;
    setOption('difficulty', 'normal');
    startTour();
    return { camp, risk, easy, coop, tour: tacticsTier() };`);
  assert.equal(got.camp[0], 1);
  assert.equal(got.camp[2], 2);
  assert.ok([1, 2].includes(got.camp[1]));
  assert.deepEqual(got.risk, [0, 1, 2]);
  assert.deepEqual([got.easy, got.coop, got.tour], [0, 2, 0]);
});

test('tier 0 keeps the legacy chase and carries no tactics state', () => {
  const got = json(arena({ risk: 'low' }), `const p = me('bulwark', 800, 700), s = foe('lancer', 900, 700);
    run(4); return { d: distance(p, s), state: !!objectives[0].tactics || !!s.tac };`);
  assert.ok(Math.abs(got.d - 100) < 2, JSON.stringify(got));
  assert.equal(got.state, false);
});

test('tier 1 has roles but no squads', () => {
  const got = json(arena(), `me('bulwark', 600, 700); const a = foe('tank', 900, 700); foe('tank', 900, 760);
    run(2); return { role: a.tac.role, squads: tactics().squads.length };`);
  assert.deepEqual(got, { role: 'brawler', squads: 0 });
});

// ---- Roles -----------------------------------------------------------------------

test('every armed mover, kit mechs included, gets a role from its stats', () => {
  const got = json(arena(), `
    const want = { Scout: 'skirmisher', Assault: 'brawler', Sniper: 'sniper', Artillery: 'artillery' };
    const bad = Object.keys(UNIT_TYPES).filter(t => t.startsWith('kit') && tacticsRole(foe(t, 500, 500)) !== want[UNIT_TYPES[t].role]);
    const roles = ['raider', 'brute', 'tank', 'viper', 'hawk', 'jammer'].map(t => tacticsRole(foe(t, 500, 500)));
    return { bad, roles };`);
  assert.deepEqual(got.bad, []);
  assert.deepEqual(got.roles, ['skirmisher', 'brawler', 'brawler', 'missile', 'missile', 'jammer']);
});

test('a skirmisher circles to the side or rear armor, then pulls back', () => {
  const got = json(arena(), `const p = me('bulwark', 800, 700), r = foe('raider', 1050, 700);
    let side = null, near = 1e9, back = 0;
    each = () => { if (!side && distance(p, r) < 180 && sideOf(p, r) !== 'front') side = sideOf(p, r);
      if (side) { near = Math.min(near, distance(p, r)); back = Math.max(back, distance(p, r) - near); } };
    run(25); return { side, back };`);
  assert.ok(['left', 'right', 'rear'].includes(got.side), JSON.stringify(got));
  assert.ok(got.back > 60, JSON.stringify(got));
});

test('a brawler pops smoke to cross open ground and keeps coming', () => {
  const got = json(arena(), `const p = me('lancer', 700, 700), b = foe('brute', 960, 700);
    let smoked = 0; hooks.countermeasure = e => { if (e.kind === 'smoke') smoked++; };
    run(10); return { smoked, d: distance(p, b) };`);
  assert.equal(got.smoked, 1, JSON.stringify(got));
  assert.ok(got.d < 170, JSON.stringify(got));
});

test('a brawler screens a fragile ally', () => {
  const got = json(arena(), `const p = me('bulwark', 700, 700), v = foe('viper', 960, 700), b = foe('brute', 960, 830);
    run(8); return { off: Math.abs(b.y - 700), ahead: v.x - b.x };`);
  assert.ok(got.off < 80 && got.ahead > 40, JSON.stringify(got));
});

test('a sniper backs away from a close mech', () => {
  const got = json(arena(), `const p = me('bulwark', 800, 700), s = foe(kitId(2), 900, 700);
    run(5); return distance(p, s);`);
  assert.ok(got > 180, String(got));
});

test('a sniper holds long range and repositions after a few shots', () => {
  const got = json(arena(), `const p = me('bulwark', 700, 700), s = foe(kitId(2), 1020, 700);
    run(6); const held = distance(p, s), x = s.x, y = s.y;
    let moved = 0; each = () => { moved = Math.max(moved, Math.hypot(s.x - x, s.y - y)); };
    run(16); return { held, moved, shots: fired.length };`);
  assert.ok(got.held > 200 && got.held < 330, JSON.stringify(got));
  assert.ok(got.shots >= 3 && got.moved > 50, JSON.stringify(got));
});

test('artillery shells from behind rock what an ally spots', () => {
  const got = json(arena(), `const p = me('bulwark', 700, 700); paint('ROCK', 27, 20, 27, 23);
    const a = foe(kitId(3), 1000, 860), spot = foe('turret', 760, 900);
    let hidden = 0;
    hooks.fire = e => { if (e.unit === a && !lineOfSight([a.x, a.y], [p.x, p.y])) hidden++; };
    run(20); return { hidden, d: distance(a, spot) };`);
  assert.ok(got.hidden > 0, JSON.stringify(got));
});

test('a missile carrier backs out of its minimum range', () => {
  const got = json(arena(), `const p = me('bulwark', 800, 700), v = foe('viper', 860, 700);
    run(6); return distance(p, v);`);
  assert.ok(got > 140, String(got));
});

test('a jammer stays behind its group', () => {
  const got = json(arena(), `const p = me('bulwark', 700, 700), j = foe('jammer', 900, 700), t = foe('tank', 980, 760);
    run(8); return { behind: distance(p, j) - distance(p, t), gap: distance(j, t) };`);
  assert.ok(got.behind > 30 && got.gap < 220, JSON.stringify(got));
});

test('a move is kept for a couple of seconds', () => {
  const got = json(arena(), `const p = me('bulwark', 800, 700), s = foe(kitId(2), 900, 700);
    run(1.5); const goal = JSON.stringify(s.tac.goal); p.y += 40; run(0.5);
    return { goal, same: goal === JSON.stringify(s.tac.goal) };`);
  assert.ok(got.goal && got.goal !== 'null' && got.same, JSON.stringify(got));
});

test('pathfinding is budgeted', () => {
  const got = json(high(), `paint('ROCK', 30, 10, 30, 30); me('bulwark', 900, 640);
    for (let i = 0; i < 16; i++) { const f = foe('tank', 1060 + (i % 4) * 40, 560 + Math.floor(i / 4) * 40); f.targetId = units[0].id; }
    reveal(ENEMY, units[0]);
    const real = findPath; let n = 0, worst = 0; findPath = (...a) => { n++; return real(...a); };
    let last = 0; each = () => { worst = Math.max(worst, n - last); last = n; };
    run(6); findPath = real; return { n, worst };`);
  assert.ok(got.n > 0 && got.n <= 60 && got.worst <= 4, JSON.stringify(got));
});

// ---- Squads ----------------------------------------------------------------------

const trio = `const p = me('bulwark', 700, 700);
  const a = foe('tank', 1060, 700), b = foe('tank', 1060, 760), c = foe('tank', 1060, 640);`;

test('squads form by spawn proximity', () => {
  const got = json(high(), `${trio} const z = foe('tank', 1800, 1300); tacticsEnlist();
    return { same: squad(a) === squad(b) && squad(a) === squad(c), apart: squad(z) !== squad(a) };`);
  assert.deepEqual(got, { same: true, apart: true });
});

test('a squad shares one target', () => {
  const got = json(high(), `${trio} const q = me('bulwark', 700, 560); order(a, 'assault');
    run(3); return { ids: [a, b, c].map(u => u.targetId), shared: squad(a).target };`);
  assert.ok(got.shared > 0 && got.ids.every(id => id === got.shared), JSON.stringify(got));
});

test('a squad spreads its firing positions and sends one flanker', () => {
  const got = json(high(), `${trio} order(a, 'assault'); run(3);
    const s = squad(a), flanker = liveUnit(s.flanker);
    const line = [a, b, c].filter(u => u !== flanker);
    const slots = line.map(u => u.tac.slot);
    run(12);
    const ang = u => Math.atan2(u.y - p.y, u.x - p.x);
    const mid = Math.atan2(line.reduce((n, u) => n + u.y, 0) / 2 - p.y, line.reduce((n, u) => n + u.x, 0) / 2 - p.x);
    return { slots, gap: distance(line[0], line[1]), off: flanker ? Math.abs(turnToward(0, ang(flanker) - mid, 9)) : 0, calls };`);
  assert.ok(got.slots[0] !== got.slots[1] && got.gap > 50, JSON.stringify(got));
  assert.ok(got.off > 0.8, JSON.stringify(got));
  assert.ok(got.calls.includes('tacFlank'), JSON.stringify(got));
});

test('the lead of a squad waits briefly for the rest', () => {
  const got = json(high(), `const p = me('bulwark', 700, 700), a = foe('raider', 1000, 700), b = foe('brute', 1100, 700);
    order(a, 'assault'); b.x = 1250;
    let waited = false; each = () => { if (a.tac.mode === 'wait') waited = true; };
    run(2.5); const early = distance(a, p); run(12);
    return { waited, early, late: distance(a, p) };`);
  assert.ok(got.waited && got.early > 220 && got.late < 300, JSON.stringify(got));
});

test('a squad that lost half falls back and regroups', () => {
  const got = json(high(), `${trio} const d = foe('tank', 1100, 700); order(a, 'assault');
    run(10); const gap = () => (distance(a, p) + distance(b, p)) / 2, before = gap();
    damage(c, 1e6, null); damage(d, 1e6, null); run(5);
    const after = gap(), mode = squad(a).state; run(20);
    return { before, after, mode, later: squad(a).state, calls };`);
  assert.equal(got.mode, 'regroup', JSON.stringify(got));
  assert.ok(got.after > got.before + 60, JSON.stringify(got));
  assert.notEqual(got.later, 'regroup');
  assert.ok(got.calls.includes('tacFallBack'));
});

test('an overheated or badly hurt mech steps behind rock', () => {
  for (const how of [`for (const id of modulesWith(r, 'weapon')) { r.body.modules[id].heat = 130; r.body.modules[id].hot = true; }`, `hurt(r, 0.25);`]) {
    const got = json(high(), `const p = me('bulwark', 700, 700), r = foe('brute', 850, 700); paint('ROCK', 28, 23, 28, 25);
      order(r, 'assault'); run(1); ${how} run(6);
      return { seen: lineOfSight([r.x, r.y], [p.x, p.y]), mode: r.tac.mode };`);
    assert.equal(got.seen, false, how + JSON.stringify(got));
  }
});

test('an ace overrides heat to finish a kill; a regular does not', () => {
  const got = json(high(), `const p = me('bulwark', 700, 700), r = foe('brute', 830, 700), n = foe('brute', 830, 780);
    r.mark = 'Ace'; n.mark = 'Picket'; order(r, 'assault'); run(1.5); const calm = !!r.heatOverride;
    hurt(p, 0.2); run(1.5); return { calm, ace: !!r.heatOverride, regular: !!n.heatOverride };`);
  assert.deepEqual(got, { calm: false, ace: true, regular: false });
});

// ---- Commander -------------------------------------------------------------------

test('the commander knows six tasks and hands them out', () => {
  const got = json(high({ objectives: [{ primary: true, type: 'destroy', tag: 'bunker', text: 'B' }] }), `me('bulwark', 200, 700); foe('bunker', 1500, 700, { tag: 'bunker' });
    const g1 = foe('tank', 1450, 760); foe('tank', 1450, 640);
    const g2 = foe('raider', 900, 300); foe('raider', 900, 350); paint('SCRUB', 26, 8, 32, 14);
    const g3 = foe('raider', 900, 1200); foe('raider', 900, 1250);
    run(2); return { tasks: Object.keys(TACTICS_TASKS).sort(), guard: squad(g1).task, all: [g1, g2, g3].map(u => squad(u).task) };`);
  assert.deepEqual(got.tasks, ['ambush', 'assault', 'guard', 'investigate', 'patrol', 'reinforce']);
  assert.equal(got.guard, 'guard');
  assert.ok(got.all.every(t => got.tasks.includes(t)), JSON.stringify(got));
});

test('guards leash to their post', () => {
  const got = json(high(), `const p = me('bulwark', 1000, 700), g1 = foe('raider', 1200, 700); order(g1, 'guard');
    let out = 0; each = () => { p.x -= 2; out = Math.max(out, Math.hypot(g1.x - 1200, g1.y - 700)); };
    run(15); return { out, home: Math.hypot(g1.x - 1200, g1.y - 700), target: g1.targetId };`);
  assert.ok(got.out < 520 && got.home < 200 && got.target === -1, JSON.stringify(got));
});

test('a patrol walks a beat', () => {
  const got = json(high(), `me('bulwark', 100, 100); const r = foe('raider', 1200, 800); order(r, 'patrol');
    let out = 0; each = () => { out = Math.max(out, Math.hypot(r.x - 1200, r.y - 800)); }; run(15); return out;`);
  assert.ok(got > 120, String(got));
});

test('a faint contact is investigated', () => {
  const got = json(high(), `const p = me('bulwark', 100, 100), r = foe('tank', 1300, 800), s = foe('tank', 1300, 850);
    updateSenses = () => {}; faint(p, 900, 800, r);
    run(1); const task = squad(r).task; run(6);
    return { task, d: Math.hypot(r.x - 900, r.y - 800) };`);
  assert.equal(got.task, 'investigate');
  assert.ok(got.d < 250, JSON.stringify(got));
});

test('ambushers wait silent in scrub and spring when close', () => {
  const got = json(high(), `paint('SCRUB', 38, 20, 42, 24); const p = me('bulwark', 300, 700);
    const r = foe('raider', 1180, 700), s = foe('raider', 1180, 750); order(r, 'ambush'); run(8);
    const hid = { scrub: terrain[tileIndexOf(r)] === TERRAIN.SCRUB, silent: !!r.silent };
    p.x = r.x - 300; run(2); const held = r.targetId === -1 && fired.length === 0;
    p.x = r.x - 130; run(2);
    return { ...hid, held, sprung: r.targetId === p.id && !r.silent, calls };`);
  assert.deepEqual({ ...got, calls: undefined }, { scrub: true, silent: true, held: true, sprung: true, calls: undefined });
  assert.ok(got.calls.includes('tacAmbush'));
});

test('a nearby squad reinforces one in a fight', () => {
  const got = json(high(), `const p = me('bulwark', 600, 700), a = foe('tank', 800, 700); foe('tank', 800, 750);
    const b = foe('tank', 1250, 700); foe('tank', 1250, 750);
    tactics().temper.reinforce = 5; run(7);
    return { task: squad(b).task, moved: 1250 - b.x };`);
  assert.equal(got.task, 'reinforce', JSON.stringify(got));
  assert.ok(got.moved > 60, JSON.stringify(got));
});

test('director waves assault', () => {
  const g = high({ events: [{ when: { time: 1 }, spawns: [['tank', 50, 20], ['raider', 50, 22]], march: [30, 20] }] });
  const got = json(g, `me('bulwark', 100, 1400); run(3); const w = units.find(u => u.type === 'tank');
    run(8); return { task: squad(w).task, x: w.x / TILE };`);
  assert.equal(got.task, 'assault');
  assert.ok(got.x < 42, JSON.stringify(got));
});

test('tactics never read where an untracked mech is', () => {
  const play = (x, y) => json(high({ objectives: [{ primary: true, type: 'cull', need: 5, text: 'Cull' }] }), `
    const p = me('bulwark', ${x}, ${y}); updateSenses = () => {};
    const a = foe('raider', 1200, 700), b = foe('tank', 1200, 760); foe(kitId(3), 1500, 300); foe('viper', 1500, 360);
    run(5); faint(p, 900, 700, a); run(5); tracks[ENEMY].clear(); run(10);
    return units.filter(u => u.team === ENEMY).map(u => [Math.round(u.x), Math.round(u.y), u.targetId]);`);
  assert.deepEqual(play(200, 200), play(300, 1300));
});

// ---- Personality -----------------------------------------------------------------

test('doctrines and factions weigh tactics', () => {
  const got = json(high(), `
    const missing = [...Object.keys(DOCTRINES).filter(k => !TACTICS_DOCTRINES[k]), ...Object.keys(FACTIONS).filter(k => !TACTICS_FACTIONS[k])];
    const t = (doctrine, foe) => tacticsTemper({ doctrine, foe });
    return { missing, base: t('line'), kade: t('line', 'kade'), vesper: t('line', 'vesper'), brannoc: t('line', 'brannoc'), swarm: t('swarm') };`);
  assert.deepEqual(got.missing, []);
  assert.ok(got.kade.pace < got.base.pace && got.kade.flank < got.base.flank);
  assert.ok(got.vesper.ambush > got.base.ambush * 2);
  assert.ok(got.brannoc.retreat < got.base.retreat / 2);
  assert.ok(got.swarm.flank > got.base.flank);
});

test('Kade advances slower than a plain line; Brannoc holds where others fall back', () => {
  const adv = foeId => json(high({ foe: foeId }), `${trio} order(a, 'assault'); run(5); return 1060 - (a.x + b.x + c.x) / 3;`);
  const kade = adv('kade'), plain = adv('nobody');
  assert.ok(kade < plain - 15, `${kade} vs ${plain}`);
  const state = foeId => json(high({ foe: foeId }), `${trio} const d = foe('tank', 1100, 700); order(a, 'assault');
    run(3); damage(c, 1e6, null); damage(d, 1e6, null); run(2); return squad(a).state;`);
  assert.equal(state('nobody'), 'regroup');
  assert.notEqual(state('brannoc'), 'regroup');
});

// ---- Readability, safety, state ----------------------------------------------------

test('callouts show over visible enemies only', () => {
  const got = json(high(), `const r = foe('raider', 900, 700); me('bulwark', 800, 700);
    const texts = []; const real = ctx.fillText; ctx.fillText = t => texts.push(t);
    tacticsCall(r, 'tacFlank');
    drawUnitMarks([]); const hidden = texts.splice(0);
    drawUnitMarks([r]); const shown = texts.splice(0);
    ctx.fillText = real; return { hidden, shown };`);
  assert.ok(!got.hidden.includes('FLANK') && got.shown.includes('FLANK'), JSON.stringify(got));
});

test('a primary target falls back once, then holds', () => {
  const got = json(high({ objectives: [{ primary: true, type: 'destroy', tag: 'boss', text: 'Boss' }] }), `
    const p = me('bulwark', 700, 700), r = foe('brute', 900, 700, { tag: 'boss' }); order(r, 'assault');
    let falls = 0, was = ''; each = () => { const m = r.tac?.mode; if (m !== was && (m === 'cover' || m === 'fallback')) falls++; was = m; };
    run(1); hurt(r, 0.2); run(70); return { falls, d: distance(r, p) };`);
  assert.equal(got.falls, 1, JSON.stringify(got));
  assert.ok(got.d < 200, JSON.stringify(got));
});

test('the last enemies of a cull come out of hiding', () => {
  for (const risk of ['mid', 'high']) {
    const got = json(arena({ risk, objectives: [{ primary: true, type: 'cull', need: 3, text: 'Cull' }] }), `
      paint('SCRUB', 36, 18, 44, 26); const p = me('bulwark', 200, 700);
      const r = foe('raider', 1300, 700), s = foe('raider', 1300, 760);
      hurt(r, 0.2); if (tacticsTier() > 1) order(r, 'ambush');
      run(40); return { d: distance(r, p), silent: !!r.silent };`);
    assert.ok(got.d < 400 && !got.silent, risk + JSON.stringify(got));
  }
});

test('tactics state is plain data and survives a co-op snapshot', () => {
  const g = loadGame();
  const got = json(g, `campaign.mission = 2; showBriefing(); phase = 'play'; seedRandom(3);
    const ids = playerUnits().map(u => u.id); applyOrder({ kind: 'move', ids, x: 900, y: 1000 });
    for (let i = 0; i < 400; i++) update(0.05);
    const state = battleState(), saved = JSON.stringify(objectives[0].tactics ?? null);
    for (let i = 0; i < 200; i++) update(0.05);
    const after = battleHash();
    const ok = loadBattleState(state), back = JSON.stringify(objectives[0].tactics ?? null);
    for (let i = 0; i < 200; i++) update(0.05);
    return { has: saved.length > 10, ok, same: saved === back, replay: after === battleHash() };`);
  assert.deepEqual(got, { has: true, ok: true, same: true, replay: true });
});

test('a primary target does not kite forever', () => {
  const got = json(arena({ objectives: [{ primary: true, type: 'destroy', tag: 'boss', text: 'Boss' }] }), `
    const p = me('bulwark', 600, 700), r = foe(kitId(2), 700, 700, { tag: 'boss' });
    each = () => { if (r.x - p.x > 110) p.x += 2.5; };
    run(20); const x = r.x; run(20); return { drift: r.x - x, kites: r.tac.kites };`);
  assert.ok(got.kites === 2 && got.drift < 120, JSON.stringify(got));
});
