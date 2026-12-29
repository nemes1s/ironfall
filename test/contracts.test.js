// Generated contract missions keep the same shape as authored MISSIONS rows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

const checkMission = `m => {
  const bad = [];
  if (!m.name || !m.briefing) bad.push('name/briefing');
  if (!(m.reward >= 0)) bad.push('reward');
  if (!m.map?.seed || !Array.isArray(m.map.roads) || !Array.isArray(m.map.clearings)) bad.push('map');
  if (m.start.length !== ROSTER.length) bad.push('start');
  const tileOk = ([x, y]) => Number.isInteger(x) && Number.isInteger(y) && inBounds(x, y);
  m.start.forEach(t => { if (!tileOk(t)) bad.push('start ' + t); });
  for (const [type, x, y, tag] of m.spawns) {
    if (!UNIT_TYPES[type]) bad.push('spawn ' + type);
    if (!tileOk([x, y])) bad.push('off map ' + type);
  }
  if (!m.objectives.some(o => o.primary)) bad.push('no primary');
  for (const o of m.objectives) {
    if (!OBJECTIVE_TYPES[o.type]) bad.push('objective ' + o.type);
    if (!o.text) bad.push('no text');
    if (!o.primary && !(o.reward > 0)) bad.push('side reward');
    if (o.type === 'destroy' && !m.spawns.some(s => s[3] === o.tag)) bad.push('tag ' + o.tag);
    if (o.type === 'reach' && !tileOk(o.at)) bad.push('reach off map');
  }
  if (!HOURS[m.conditions?.hour] || !AIRS[m.conditions?.air]) bad.push('conditions');
  return bad;
}`;

test('same-template contracts do not share one drop, road net, or cache tile', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const starts = new Set(), roads = new Set(), caches = new Set(), quadrants = new Set();
    for (let seed = 1; seed <= 24; seed++) {
      const m = generateMission({ seed, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template: 'cache' });
      starts.add(JSON.stringify(m.start));
      roads.add(JSON.stringify(m.map.roads));
      const at = m.objectives.find(o => o.type === 'reach').at;
      caches.add(at.join(','));
      quadrants.add((m.start[0][0] < MAP_W / 2 ? 'W' : 'E') + (m.start[0][1] < MAP_H / 2 ? 'N' : 'S'));
    }
    return { starts: starts.size, roads: roads.size, caches: caches.size, quadrants: [...quadrants].sort() };
  })()`);
  assert.ok(got.starts > 1, 'cache drops stayed on one tile set: ' + JSON.stringify(got));
  assert.ok(got.roads > 1, 'cache roads stayed on one layout: ' + JSON.stringify(got));
  assert.ok(got.caches > 1, 'cache tiles stayed fixed: ' + JSON.stringify(got));
  assert.ok(got.quadrants.length > 1, 'every cache drop landed in one quadrant: ' + JSON.stringify(got));
});

test('the same seed builds the same mission, and different seeds diverge', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const spec = { seed: 42, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template: 'assault' };
    const a = generateMission(spec), b = generateMission(spec), c = generateMission({ ...spec, seed: 99 });
    return { same: JSON.stringify(a) === JSON.stringify(b), diverge: JSON.stringify(a) !== JSON.stringify(c), a };
  })()`);
  assert.equal(got.same, true);
  assert.equal(got.diverge, true);
  const bad = json(g, `(${checkMission})(${JSON.stringify(got.a)})`);
  assert.deepEqual(bad, []);
});

test('each contract template yields a legal mission with its primary', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const out = {};
    for (const template of CONTRACT_TEMPLATES) {
      const m = generateMission({ seed: 7, world: START_WORLD, employer: 'empire', enemy: 'covenant', template });
      out[template] = { bad: (${checkMission})(m), primary: m.objectives.find(o => o.primary).type, name: m.name };
    }
    return out;
  })()`);
  for (const [template, row] of Object.entries(got)) {
    assert.deepEqual(row.bad, [], template + ' ' + JSON.stringify(row));
    assert.ok(row.primary, template);
  }
  assert.equal(got.assault.primary, 'destroy');
  assert.equal(got.relays.primary, 'destroy');
  assert.equal(got.cache.primary, 'reach');
  assert.equal(got.gate.primary, 'destroy');
});

test('spawned enemies come from the enemy faction kit, plus the objective pieces', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const m = generateMission({ seed: 3, world: START_WORLD, employer: 'vesper', enemy: 'kade', template: 'assault' });
    const types = [...new Set(m.spawns.map(s => s[0]))];
    const kit = [...FACTIONS.kade.kit, ...FACTION_ROSTERS.kade];
    return { types, kit, extra: types.filter(t => t !== 'barrel' && t !== 'bunker' && t !== 'depot' && t !== 'relay' && t !== 'turret' && !kit.includes(t)) };
  })()`);
  assert.deepEqual(got.extra, [], JSON.stringify(got));
  assert.ok(got.types.includes('bunker'));
});

test('a generated map can be walked from the landing zone to every objective', () => {
  const g = loadGame();
  const unreachable = json(g, `(() => {
    const bad = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 11, 42, 99]) for (const template of CONTRACT_TEMPLATES) for (const depth of [0, 8]) {
      const m = generateMission({ seed, world: START_WORLD, employer: 'unsworn', enemy: 'brannoc', template, depth });
      generateMap(m.map);
      const [sx, sy] = spawnPoint(...m.start[0]);
      const targets = m.spawns.filter(s => s[0] !== 'barrel').map(s => {
        const [x, y] = spawnPoint(s[1], s[2]);
        return [s[0], x, y, UNIT_TYPES[s[0]].kind];
      });
      for (const o of m.objectives) if (o.type === 'reach')
        targets.push(['reach', (o.at[0] + 0.5) * TILE, (o.at[1] + 0.5) * TILE, 'spot']);
      for (const [label, x, y, kind] of targets) {
        const p = findPath(sx, sy, x, y), end = p[p.length - 1];
        const slack = kind === 'structure' ? 4 * TILE : 1.6 * TILE;
        if (!end || Math.hypot(end[0] - x, end[1] - y) > slack)
          bad.push(seed + ' ' + template + ' ' + label);
      }
    }
    return bad;
  })()`);
  assert.deepEqual(unreachable, []);
});

// Playtest run-tactician-normal-s1 timed out on hop 2: the side cache sat on rock
// with no road, so the lance could not finish the reach and never hunted the last relay.
test('the seed-1 hop-2 Ashfall relays cache is reachable from the landing zone', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    campaign.contractsWon = 2;
    campaign.hop = 2;
    refreshBoard();
    // The board has moved on since; rebuild the same hop as the relays job it was.
    const job = campaign.board[0];
    job.template = 'relays';
    job.mission = generateMission({ seed: job.seed, world: job.world, employer: job.employer, enemy: job.enemy, template: 'relays', depth: 2 });
    takeContract('ashfall-2-0');
    showBriefing();
    const from = playerUnits()[0];
    const reach = objectives.find(o => o.type === 'reach');
    const x = (reach.at[0] + 0.5) * TILE, y = (reach.at[1] + 0.5) * TILE;
    const p = findPath(from.x, from.y, x, y), end = p[p.length - 1];
    return {
      name: currentMission().name,
      at: reach.at,
      walkable: isWalkable(reach.at[0], reach.at[1]),
      slack: end ? Math.hypot(end[0] - x, end[1] - y) : null,
      limit: 1.6 * TILE,
    };
  })()`);
  assert.match(got.name, /Ashfall/);
  assert.ok(got.slack !== null && got.slack <= got.limit, JSON.stringify(got));
});

test('a two-mech bunker job fields no turret; a three-mech assault still does', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    startRun(1);
    const jobs = [];
    for (const enemy of ['kade', 'hale', 'riven', 'cinder']) {
      for (const template of ['assault', 'gate']) {
        const m = generateMission({ seed: 3, world: 'ashfall', employer: 'unsworn', enemy, template });
        jobs.push({ enemy, template, types: m.spawns.map(s => s[0]) });
      }
    }
    addHangarMech('lancer');
    campaign.deployed = campaign.hangar.map(m => m.id);
    const three = generateMission({ seed: 3, world: 'ashfall', employer: 'unsworn', enemy: 'kade', template: 'assault' });
    return { jobs, three: three.spawns.map(s => s[0]), two: 2, threeLance: lanceSize() };
  })()`);
  for (const job of got.jobs)
    assert.ok(!job.types.includes('turret'), job.enemy + ' ' + job.template + ' spawned a turret: ' + job.types.join(','));
  assert.equal(got.threeLance, 3);
  assert.ok(got.three.includes('turret'), 'three-mech assault lost its turret line: ' + got.three.join(','));
});

test('later contracts field more enemies than the opening board', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const spec = { seed: 7, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template: 'assault' };
    const early = generateMission({ ...spec, depth: 0 });
    const late = generateMission({ ...spec, depth: 8 });
    startRun(1);
    const openJob = { ...campaign.board[0] };
    const open = generateMission({
      seed: openJob.seed, world: openJob.world, employer: openJob.employer,
      enemy: openJob.enemy, template: openJob.template, depth: 0,
    }).spawns.length;
    const deep = generateMission({
      seed: openJob.seed, world: openJob.world, employer: openJob.employer,
      enemy: openJob.enemy, template: openJob.template, depth: 8,
    }).spawns.length;
    campaign.contractsWon = 8;
    refreshBoard();
    const liveJob = campaign.board[0];
    const live = liveJob.mission.spawns.length;
    const liveAtZero = generateMission({
      seed: liveJob.seed, world: liveJob.world, employer: liveJob.employer,
      enemy: liveJob.enemy, template: liveJob.template, depth: 0,
    }).spawns.length;
    return { early: early.spawns.length, late: late.spawns.length, open, deep, live, liveAtZero };
  })()`);
  assert.ok(got.late > got.early, 'depth 8 spawned no more than depth 0: ' + JSON.stringify(got));
  assert.ok(got.deep > got.open, 'same opening job at depth 8 did not add enemies: ' + JSON.stringify(got));
  assert.ok(got.live > got.liveAtZero, 'live board at 8 wins ignored depth: ' + JSON.stringify(got));
});

test('the board offers more than the four campaign-clone jobs', () => {
  const g = loadGame();
  const got = json(g, `(() => ({
    templates: CONTRACT_TEMPLATES.slice(),
    jobs: Object.keys(typeof CONTRACT_JOBS === 'object' ? CONTRACT_JOBS : {}),
  }))()`);
  assert.ok(got.templates.length >= 7, 'contract jobs stayed a four-template loop: ' + JSON.stringify(got));
  for (const need of ['raid', 'hunt', 'extract'])
    assert.ok(got.templates.includes(need), 'missing job ' + need + ': ' + got.templates.join(','));
});

test('same-template layouts are not four mirrored copies of one graph', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const out = {};
    for (const template of ['assault', 'cache', 'gate']) {
      const roads = new Set(), shapes = new Set(), families = new Set(), starts = new Set();
      for (let seed = 1; seed <= 32; seed++) {
        const m = generateMission({ seed, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template });
        roads.add(JSON.stringify(m.map.roads));
        shapes.add(m.map.roads.length);
        if (m.layout) families.add(m.layout);
        starts.add(JSON.stringify(m.start));
      }
      out[template] = { roads: roads.size, shapes: shapes.size, families: families.size, starts: starts.size };
    }
    return out;
  })()`);
  for (const [template, row] of Object.entries(got)) {
    assert.ok(row.roads > 4, template + ' roads stayed four mirrors: ' + JSON.stringify(row));
    assert.ok(row.shapes > 1, template + ' road nets kept one shape: ' + JSON.stringify(row));
    assert.ok(row.families > 1, template + ' never named a second layout family: ' + JSON.stringify(row));
    assert.ok(row.starts > 4, template + ' drops stayed four corners: ' + JSON.stringify(row));
  }
});

test('side objectives vary inside one template', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const sides = {};
    for (const template of CONTRACT_TEMPLATES) {
      const set = new Set();
      for (let seed = 1; seed <= 24; seed++) {
        const m = generateMission({ seed, world: START_WORLD, employer: 'unsworn', enemy: 'kade', template });
        set.add(m.objectives.filter(o => !o.primary).map(o => o.type + ':' + (o.tag || o.unitType || o.limit || '')).sort().join('|'));
      }
      sides[template] = set.size;
    }
    return sides;
  })()`);
  for (const [template, n] of Object.entries(got))
    assert.ok(n > 1, template + ' always hung the same side objective: ' + JSON.stringify(got));
});

test('raid, hunt and extract are legal jobs with their own primary', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const out = {};
    for (const template of ['raid', 'hunt', 'extract']) {
      const m = generateMission({ seed: 11, world: START_WORLD, employer: 'ilex', enemy: 'kade', template, depth: 0 });
      const primary = m.objectives.find(o => o.primary);
      out[template] = {
        bad: (${checkMission})(m),
        type: primary?.type, tag: primary?.tag, at: primary?.at,
        depot: m.spawns.some(s => s[0] === 'depot' && s[3] === 'depot'),
        hunt: m.spawns.filter(s => s[3] === 'hunt').length,
        prose: m.briefing,
      };
    }
    return out;
  })()`);
  assert.deepEqual(got.raid.bad, [], JSON.stringify(got.raid));
  assert.equal(got.raid.type, 'destroy');
  assert.equal(got.raid.tag, 'depot');
  assert.ok(got.raid.depot, 'raid never tagged a depot');
  assert.deepEqual(got.hunt.bad, [], JSON.stringify(got.hunt));
  assert.equal(got.hunt.type, 'destroy');
  assert.equal(got.hunt.tag, 'hunt');
  assert.ok(got.hunt.hunt >= 2, 'hunt spawned fewer than two tagged targets: ' + JSON.stringify(got.hunt));
  assert.deepEqual(got.extract.bad, [], JSON.stringify(got.extract));
  assert.equal(got.extract.type, 'reach');
  assert.ok(got.extract.at, 'extract has no reach tile');
});

test('late jobs change the fight, not only the escort count', () => {
  const g = loadGame();
  const got = json(g, `(() => {
    const spec = { seed: 7, world: START_WORLD, employer: 'hale', enemy: 'brannoc', template: 'assault' };
    const structures = m => m.spawns.filter(s => ['turret', 'nest', 'bunker', 'relay', 'depot'].includes(s[0])).length;
    const heavies = m => m.spawns.filter(s => s[0] === 'tank' || s[0] === 'brute' || s[0] === 'hawk' || s[0] === 'viper').length;
    const early = generateMission({ ...spec, depth: 0 });
    const late = generateMission({ ...spec, depth: 8 });
    return {
      earlyS: structures(early), lateS: structures(late),
      earlyH: heavies(early), lateH: heavies(late),
      earlyFit: early.spawns.some(s => s[4]), lateFit: late.spawns.some(s => s[4]),
    };
  })()`);
  assert.ok(got.lateFit && !got.earlyFit,
    'depth 8 never fitted a late heavy: ' + JSON.stringify(got));
});
