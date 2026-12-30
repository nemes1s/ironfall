// Deeper contracts: staged and timed objectives, battle events, patrols, shaped terrain,
// budgeted forces, modifiers, and a board with risk tiers and follow-ups.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');
const { Driver } = require('../playtest/driver');
const { PERSONAS } = require('../playtest/bots');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

// An empty flat field with the campaign lance at the west edge.
function arena(spawns, objectives, extra = {}) {
  const g = loadGame();
  g.run(`
    Object.assign(MISSIONS[0], ${JSON.stringify({
      map: { seed: 5, roads: [], clearings: [[32, 24, 60]] },
      start: [[6, 24], [6, 26], [8, 24], [8, 26]], spawns, objectives, ...extra,
    })});
    showBriefing(); phase = 'play';
    var put = (u, tx, ty) => { u.x = (tx + 0.5) * TILE; u.y = (ty + 0.5) * TILE; u.path = []; };
    var tick = s => { for (let i = 0; i < Math.round(s * 20); i++) update(0.05); };
    var kill = tag => { for (const u of units) if (u.tag === tag) damage(u, 1e6, null); };
    var foes = () => units.filter(u => u.team === ENEMY && u.hp > 0);
  `);
  return g;
}
const far = { primary: true, type: 'reach', at: [60, 44], text: 'Far' };

test('a staged objective waits for the stage before it and stays off the map', () => {
  const g = arena([['relay', 50, 10, 'a']], [
    { id: 'one', primary: true, type: 'destroy', tag: 'a', text: 'One' },
    { id: 'two', after: ['one'], primary: true, type: 'reach', at: [30, 24], text: 'Two' },
  ]);
  const got = json(g, `(() => {
    put(playerUnits()[0], 30, 24); updateObjectives(); updateHud();
    const before = { status: objectives[1].status, spots: reachSpots().length, hud: objectivePanel.innerHTML };
    kill('a'); updateObjectives(); updateObjectives();
    return { before, after: objectives[1].status };
  })()`);
  assert.equal(got.before.status, 'open', 'second stage finished before the first');
  assert.equal(got.before.spots, 0, 'locked stage was marked');
  assert.match(got.before.hud, /class="locked"/);
  assert.equal(got.after, 'done');
});

test('secure counts only while held and uncontested', () => {
  const g = arena([['tank', 55, 40, 't']], [{ primary: true, type: 'secure', at: [30, 24], seconds: 4, text: 'Hold' }]);
  const got = json(g, `(() => {
    const o = objectives[0], t = foes()[0], me = playerUnits()[0];
    tick(1); const idle = o.held || 0;
    put(me, 30, 24); tick(2); const held = o.held;
    put(t, 31, 24); updateObjectives(0.5); const contested = o.held;
    updateHud(); const hud = objectivePanel.innerHTML;
    kill('t'); tick(3);
    return { idle, held, contested, hud, status: o.status };
  })()`);
  assert.equal(got.idle, 0);
  assert.ok(got.held > 1.5 && got.held < 2.5, JSON.stringify(got));
  assert.equal(got.contested, got.held, 'counted while contested');
  assert.match(got.hud, /contested|%/);
  assert.equal(got.status, 'done');
});

test('survey needs every point; cull needs its count; a deadline fails a side objective', () => {
  const g = arena([['relay', 50, 10, 'r'], ['raider', 55, 40, 'x'], ['raider', 55, 42, 'y'], ['raider', 55, 44, 'z']], [
    { primary: true, type: 'survey', points: [[20, 10], [30, 30]], text: 'Survey' },
    { primary: true, type: 'cull', need: 2, text: 'Cull' },
    { type: 'reach', at: [40, 5], deadline: 30, reward: 100, text: 'Hurry' },
  ]);
  const got = json(g, `(() => {
    const me = playerUnits()[0], [s, c, d] = objectives;
    put(me, 20, 10); updateObjectives();
    const half = [s.status, objectiveSpots(s).length];
    put(me, 30, 30); updateObjectives();
    kill('r'); kill('x'); updateObjectives();
    const one = c.status;
    kill('y'); updateObjectives();
    missionTime = 31; updateObjectives();
    return { half, s: s.status, one, c: c.status, d: d.status };
  })()`);
  assert.deepEqual(got.half, ['open', 1]);
  assert.equal(got.s, 'done');
  assert.equal(got.one, 'open', 'an unarmed relay counted toward the cull');
  assert.equal(got.c, 'done');
  assert.equal(got.d, 'failed');
});

test('either of two grouped primaries wins', () => {
  const g = arena([['relay', 50, 10, 'a']], [
    { group: 'g', primary: true, type: 'destroy', tag: 'a', text: 'A' },
    { group: 'g', primary: true, type: 'reach', at: [30, 24], text: 'B' },
  ]);
  const got = json(g, `(() => { kill('a'); updateObjectives(); return { win: winCountdown > 0, all: objectives.every(o => o.status === 'done') }; })()`);
  assert.deepEqual(got, { win: true, all: true });
});

test('events bring reinforcements that march, drop crates, and can be cut off', () => {
  const events = [
    { when: { after: 'one', delay: 2 }, spawns: [['tank', 55, 10, 'wave']], march: [40, 10], note: 'Reinforcements inbound' },
    { when: { time: 5 }, unless: 'mast', spawns: [['tank', 55, 40, 'cut']], note: 'Reserve' },
    { when: { time: 1 }, crates: [[20, 20]], note: 'Supply drop' },
  ];
  const g = arena([['relay', 50, 30, 'a'], ['relay', 50, 34, 'mast']],
    [{ id: 'one', primary: true, type: 'destroy', tag: 'a', text: 'One' }, far], { events });
  const got = json(g, `(() => {
    tick(1.5);
    const dropped = crates.length;
    kill('a'); kill('mast'); tick(1);
    const early = foes().length;
    tick(1.5); updateNote();
    const w = foes().find(u => u.tag === 'wave');
    const note = notePanel.textContent;
    tick(4);
    return { dropped, early, tags: foes().map(u => u.tag), note, moved: w ? 55.5 * TILE - w.x : 0 };
  })()`);
  assert.equal(got.dropped, 1);
  assert.equal(got.early, 0, 'wave came before its delay');
  assert.deepEqual(got.tags, ['wave']);
  assert.match(got.note, /Reinforcements inbound/);
  assert.ok(got.moved > 60, 'wave never marched: ' + got.moved);
});

test('spawn orders give patrol routes, tougher hulls and marks', () => {
  const g = arena([['raider', 50, 10, 'p', null, { route: [[50, 10], [50, 30]], hull: 2, mark: 'Commander' }]], [far]);
  const got = json(g, `(() => { const u = foes()[0]; tick(12); return { hp: u.stats.maxHp / UNIT_TYPES.raider.maxHp, torso: u.body.parts.torso.max, y: u.y / TILE, mark: u.mark }; })()`);
  assert.equal(got.hp, 2);
  assert.ok(got.y > 14, 'patrol stayed home: ' + got.y);
  assert.equal(got.mark, 'Commander');
});

const gen = `var gen = (template, seed = 1, more = {}) => generateMission({ seed, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template, depth: 2, ...more });
  var all = m => [...m.spawns, ...(m.events || []).flatMap(e => e.spawns || [])];
  var threat = m => all(m).reduce((n, s) => n + threatOf(s[0]) * (s[5]?.hull || 1), 0);`;

test('jobs play differently: stages, holds, surveys, commanders, culls and choices', () => {
  const g = loadGame(); g.run(gen);
  const got = json(g, `(() => {
    const p = t => gen(t).objectives.filter(o => o.primary);
    const ex = gen('extract'), hold = gen('holdout'), bounty = gen('bounty'), hunt = gen('hunt');
    return {
      n: CONTRACT_TEMPLATES.length,
      kinds: new Set(CONTRACT_TEMPLATES.flatMap(t => p(t).map(o => o.type))).size,
      extract: ex.objectives.filter(o => o.primary).map(o => [o.type, !!o.after]),
      extractWave: (ex.events || []).some(e => e.when.after && e.spawns?.length),
      hold: p('holdout')[0].type, waves: (hold.events || []).filter(e => e.when.held).length,
      recon: p('recon')[0].type, sweep: p('sweep')[0].type,
      gate: p('gate').length, choice: p('gambit').filter(o => o.group).length,
      boss: bounty.spawns.filter(s => s[3] === 'boss' && s[5]?.hull > 1 && s[5]?.mark).length,
      roams: hunt.spawns.filter(s => s[3] === 'hunt').every(s => s[5]?.route?.length >= 2),
      prose: CONTRACT_TEMPLATES.filter(t => !PROSE.job[t] || PROSE.job[t].talk.some(l => !l.includes('{enemy}'))),
    };
  })()`);
  assert.ok(got.n >= 12, 'only ' + got.n + ' jobs');
  assert.ok(got.kinds >= 5, 'only ' + got.kinds + ' primary kinds');
  assert.deepEqual(got.extract, [['reach', false], ['reach', true]]);
  assert.equal(got.extractWave, true);
  assert.equal(got.hold, 'secure');
  assert.ok(got.waves >= 2);
  assert.equal(got.recon, 'survey');
  assert.equal(got.sweep, 'cull');
  assert.ok(got.gate >= 2);
  assert.equal(got.choice, 2);
  assert.equal(got.boss, 1);
  assert.equal(got.roams, true);
  assert.deepEqual(got.prose, []);
});

test('every generated contract is consistent and walkable, on every world and lance size', () => {
  const g = loadGame(); g.run(gen);
  const bad = json(g, `(() => {
    const bad = [];
    const check = (m, label) => {
      const say = s => bad.length < 20 && bad.push(label + ': ' + s);
      generateMap(m.map);
      const seen = new Uint8Array(MAP_W * MAP_H), q = [tileIndex(...m.start[0])];
      seen[q[0]] = 1;
      while (q.length) { const i = q.pop(), x = i % MAP_W, y = (i / MAP_W) | 0;
        for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
          if (isWalkable(a, b) && !seen[tileIndex(a, b)]) { seen[tileIndex(a, b)] = 1; q.push(tileIndex(a, b)); } }
      const reach = (t, what) => { if (!Number.isInteger(t[0]) || !inBounds(t[0], t[1]) || !seen[tileIndex(t[0], t[1])]) say(what + ' unreachable ' + t); };
      const ids = new Set();
      for (const s of all(m)) {
        reach([s[1], s[2]], s[0]);
        for (const t of s[5]?.route || []) reach(t, 'route');
        for (const [mount, item] of Object.entries(s[4] || {})) if (BODIES[s[0]]?.mounts[mount]?.accepts !== ITEMS[item]?.role) say('fit ' + s[0] + ' ' + mount);
        if (contractLance() <= 2 && (s[0] === 'turret' || s[0].startsWith('kit') || s[0] === 'tank' || s[0] === 'brute')) say('heavy ' + s[0]);
      }
      for (const o of m.objectives) {
        const k = OBJECTIVE_TYPES[o.type];
        for (const f of k.fields || []) if (o[f] === undefined) say('missing ' + f);
        for (const a of o.after || []) if (!ids.has(a)) say('after ' + a);
        if (o.id) ids.add(o.id);
        if (o.at) reach(o.at, o.type);
        for (const t of o.points || []) reach(t, 'point');
        if (o.tag && !m.spawns.some(s => s[3] === o.tag)) say('tag ' + o.tag);
        if (o.primary && (o.deadline || k.settle)) say('failable primary');
        if (o.type === 'cull' && m.spawns.filter(s => UNIT_TYPES[s[0]].weapon).length < o.need) say('cull short');
        if (o.type === 'time' && !o.text.includes(formatTime(o.limit))) say('time text ' + o.text);
        if (/undefined|NaN|ss\\b.*marked|\\d s\\b/.test(o.text)) say('text ' + o.text);
      }
      for (const e of m.events || []) {
        const ref = e.when.after || e.when.held;
        if (ref && !ids.has(ref)) say('event ref ' + ref);
        for (const tag of [e.unless, e.when.lost]) if (tag && !m.spawns.some(s => s[3] === tag)) say('event tag ' + tag);
        if (e.march) reach(e.march, 'march');
        for (const t of e.crates || []) reach(t, 'crate');
        if (!e.note) say('silent event');
      }
      if (!m.intel?.length) say('no intel');
    };
    const foes = Object.keys(FACTIONS);
    CONTRACT_TEMPLATES.forEach((t, i) => WORLDS.forEach((w, j) => {
      if ((i + j) % 3) return;
      check(gen(t, i * 31 + j, { world: w.id, enemy: foes[(i + j) % foes.length], depth: (j * 3) % 10, risk: ['low', 'mid', 'high'][j % 3] }), t + ' ' + w.id);
    }));
    startRun(3);
    CONTRACT_TEMPLATES.forEach((t, i) => { for (let s = 0; s < 6; s++)
      check(gen(t, s + 1, { world: WORLDS[(s * 3 + i) % 18].id, enemy: foes[(s * 4 + i) % foes.length], depth: s * 2, risk: ['low', 'mid', 'high'][s % 3] }), 'two ' + t + s); });
    return bad;
  })()`);
  assert.deepEqual(bad, []);
});

test('worlds have their own ground and layouts carve it', () => {
  const g = loadGame(); g.run(gen);
  const got = json(g, `(() => {
    const share = (map, kind) => { generateMap(map); return terrain.filter(t => t === kind).length / terrain.length; };
    const avg = (world, kind) => { let n = 0; for (let s = 1; s <= 8; s++) n += share(gen('assault', s, { world }).map, kind); return n / 8; };
    const m = gen('gate', 4);
    return {
      biomes: new Set(WORLDS.map(w => gen('cache', 1, { world: w.id }).biome)).size,
      wet: avg('tidemark', TERRAIN.WATER), dry: avg('ironvale', TERRAIN.WATER),
      carved: (m.map.landform?.tiles || '').length, // layouts now ship whole terrain in place of carve strokes
      differs: share(m.map, TERRAIN.ROCK) !== share({ ...m.map, landform: undefined }, TERRAIN.ROCK),
    };
  })()`);
  assert.ok(got.biomes >= 5, 'biomes: ' + got.biomes);
  assert.ok(got.wet > got.dry * 1.5, JSON.stringify(got));
  assert.ok(got.carved > 0 && got.differs, 'layout carved nothing');
});

test('forces follow a threat budget, a doctrine and a faction roster', () => {
  const g = loadGame(); g.run(gen);
  const got = json(g, `(() => {
    const mean = (f) => { let n = 0; for (let s = 1; s <= 10; s++) n += f(s); return n / 10; };
    const kits = new Set(), doctrines = new Set();
    for (const enemy of Object.keys(FACTIONS)) for (let s = 1; s <= 4; s++) {
      const m = gen('assault', s, { enemy });
      doctrines.add(m.doctrine);
      for (const r of all(m)) if (r[0].startsWith('kit')) kits.add(r[0]);
    }
    const per = ['kade', 'brannoc', 'ash', 'vesper'].map(enemy => mean(s => threat(gen('assault', s, { enemy, mods: [] }))));
    return {
      kits: kits.size, doctrines: doctrines.size, spread: Math.max(...per) / Math.min(...per),
      low: mean(s => threat(gen('assault', s, { risk: 'low' }))), high: mean(s => threat(gen('assault', s, { risk: 'high' }))),
      payLow: mean(s => gen('assault', s, { risk: 'low' }).reward), payHigh: mean(s => gen('assault', s, { risk: 'high' }).reward),
    };
  })()`);
  assert.ok(got.kits >= 15, 'only ' + got.kits + ' kit mechs ever fielded');
  assert.ok(got.doctrines >= 3);
  assert.ok(got.spread < 1.6, 'threat swings with faction: ' + got.spread);
  assert.ok(got.high > got.low * 1.25, JSON.stringify(got));
  assert.ok(got.payHigh > got.payLow * 1.3, JSON.stringify(got));
});

test('modifiers change the battle and the pay', () => {
  const g = loadGame(); g.run(gen);
  const got = json(g, `(() => {
    const base = gen('assault', 5, { mods: [], depth: 4 });
    const shape = m => JSON.stringify([m.spawns, m.events, m.field]);
    const ids = Object.keys(CONTRACT_MODS);
    const inert = ids.filter(id => { const m = gen('assault', 5, { mods: [id], depth: 4 }); return shape(m) === shape(base) || m.reward === base.reward; });
    const seen = new Set(); for (let s = 1; s <= 60; s++) for (const id of gen('raid', s, { depth: 5, risk: 'high' }).mods) seen.add(id);
    const murk = gen('assault', 5, { mods: ['murk'] });
    MISSIONS[0] = murk; showBriefing();
    return { n: ids.length, inert, seen: seen.size, sight: playerUnits()[0].stats.sight / UNIT_TYPES.hare.sight };
  })()`);
  assert.ok(got.n >= 6);
  assert.deepEqual(got.inert, []);
  assert.ok(got.seen >= 6);
  assert.ok(got.sight < 0.9);
});

test('a board offers three different jobs at three risks, and a win opens a follow-up', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    let repeats = 0, flat = 0, chains = 0, card = '', brief = '';
    startRun(1);
    for (let seed = 1; seed <= 20; seed++) {
      campaign = newRun(seed); refreshBoard();
      if (new Set(campaign.board.map(c => c.template)).size < 3) repeats++;
      if (new Set(campaign.board.map(c => c.mission.risk)).size < 3) flat++;
      const job = campaign.board[0];
      takeContract(job.id);
      if (seed === 1) { showBriefing(); brief = dialog.innerHTML; }
      finishContractWin();
      const next = campaign.board.find(c => c.chain);
      if (next && next.enemy === job.enemy && next.employer === job.employer && next.template !== job.template) chains++;
      if (next && !card) { showStarMap(); card = dialog.innerHTML; }
    }
    return { repeats, flat, chains, card, brief };
  })()`);
  assert.equal(got.repeats, 0, 'boards repeat a job');
  assert.equal(got.flat, 0, 'boards lack risk tiers');
  assert.ok(got.chains >= 5, 'follow-ups: ' + got.chains);
  assert.match(got.card, /class="risk/);
  assert.match(got.brief, /<h2>Intel<\/h2>/);
});

test('the tactician can finish the new jobs', () => {
  const g = loadGame();
  g.run(`{ const draw = render; let n = 0; render = () => { if (++n % 10 === 0) draw(); }; }`);
  const lost = [];
  assert.ok(g.run(`CONTRACT_TEMPLATES.includes('gambit')`), 'new jobs missing');
  for (const template of ['extract', 'holdout', 'recon', 'bounty', 'sweep', 'gambit']) {
    g.run(`startRun(2);
      for (const h of campaign.hangar) h.damage = null;
      campaign.damage = {};
      addHangarMech('lancer'); campaign.deployed = campaign.hangar.map(m => m.id);
      var c = campaign.board[0];
      c.template = '${template}';
      c.mission = generateMission({ seed: 12, world: c.world, employer: c.employer, enemy: 'vesper', template: '${template}', depth: 0, risk: 'low', mods: [] });
      takeContract(c.id); showBriefing(); phase = 'play'; overlay.hidden = true;`);
    const d = new Driver(g, { rng: () => 0.5, log() {} });
    const bot = PERSONAS.tactician();
    for (let i = 0; i < 600 * 30; i++) {
      g.step(1000 / 30);
      if (i % 15) continue;
      const v = d.view();
      if (v.phase !== 'play') break;
      bot.think(d, v);
    }
    if (g.run('campaign.contractsWon') < 1) lost.push(template + ' ' + g.run(`phase + ' ' + Math.round(missionTime) + ' ' + objectives.map(o => o.text + ':' + o.status).join(',')`));
  }
  assert.deepEqual(lost, []);
});
