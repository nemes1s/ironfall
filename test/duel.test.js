// Duel: two lances, one battle that only the referee holds. These run its rules and what it tells
// each side, headless. The main one: whatever a hidden enemy does, the other side is told the same,
// to the byte. The leaks planted at the end prove that it would notice.
const test = require('node:test'), assert = require('node:assert');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`)); // out of the game's own world
const referee = patch => { const g = loadGame({ patch }); g.run('beReferee()'); return g; };
const g = referee(), run = g.run;

// A duel to script. The dice of each tick are fixed, as the referee throws new ones every tick.
function duel(g, { seed = 7, flat = false } = {}) {
  g.run(`startDuel(${seed}); duel.here = [true, true]; ${flat ? 'terrain.fill(TERRAIN.GROUND); duelSenses(true);' : ''}`);
  let n = 0;
  return {
    run: g.run, mine: json(g, 'lanceOf(0).map(u => u.id)'), foes: json(g, 'lanceOf(1).map(u => u.id)'),
    order: (side, order) => g.run(`applyOrder(${JSON.stringify(order)}, ${side})`),
    put: (id, x, y) => g.run(`Object.assign(liveUnit(${id}), { x: ${x}, y: ${y}, path: [], order: null })`),
    tick(seconds, each = () => {}) {
      for (let i = 0; i < Math.round(seconds * 60); i++) { g.run(`rngSeed = ${1 + ++n * 7919 % 2147483645}; duelTick(1 / 60)`); if (n % 6 === 0) each(); }
    },
    report: (side, whole) => { const text = g.run(`duelReport(${side}, ${!!whole})`); return text; },
    view: side => json(g, `tidyView(duelView(${side}))`),
  };
}
// Everything side 0 is sent while `script(duel, second)` runs, ten times a second.
// Stops at the first one that is not as in `same`.
function sentToSide0(g, seconds, script, same) {
  const d = duel(g, { flat: true }), sent = [d.report(0, true)];
  for (let s = 0; s < seconds && !(same && sent.some((text, i) => text !== same[i])); s++) {
    script(d, s);
    d.tick(1, () => { sent.push(d.report(0)); d.report(1); g.run('reportsDone()'); });
  }
  return sent;
}

test('the ground is the same for both, and the corners are joined', () => {
  for (let seed = 1; seed <= 60; seed++) {
    run(`generateMap(duelMission(${seed}).map)`);
    assert.ok(run(`terrain.every((t, i) => t === terrain[terrain.length - 1 - i])`), 'not mirrored: seed ' + seed);
    assert.ok(run(`DUEL.start.every(t => isWalkable(...t))`), 'a mech starts on rock: seed ' + seed);
    assert.ok(run(`findPath(...spawnPoint(...DUEL.start[0]), ...spawnPoint(...turned(DUEL.start[0]))).length > 0`), 'no way across: seed ' + seed);
  }
});

test('two equal lances in opposite corners, barrels in mirrored pairs, nobody else', () => {
  for (let seed = 1; seed <= 20; seed++) {
    duel(g, { seed });
    assert.deepEqual(json(g, `[0, 1].map(t => lanceOf(t).map(u => [u.type, u.slot]))`), Array(2).fill([['hare', 0], ['bulwark', 1], ['lancer', 2], ['mortar', 3]]));
    assert.ok(run(`lanceOf(0).every((u, i) => { const o = lanceOf(1)[i]; return Math.abs(u.x + o.x - WORLD_W) < 1 && Math.abs(u.y + o.y - WORLD_H) < 1
      && ['stats', 'body', 'cooldown'].every(k => JSON.stringify(u[k]) === JSON.stringify(o[k])); })`), 'the lances differ');
    assert.ok(run(`distance(lanceOf(0)[0], lanceOf(1)[0]) > 1500`));
    assert.equal(run(`units.length`), 8 + run('DUEL.barrels'));
    assert.ok(run(`units.filter(u => u.team === NEUTRAL).every(b => b.type === 'barrel' && isWalkableAt(b.x, b.y) && lanceOf(0).concat(lanceOf(1)).every(u => distance(u, b) > 250)
      && units.some(o => o !== b && o.type === 'barrel' && Math.abs(o.x + b.x - WORLD_W) < 1 && Math.abs(o.y + b.y - WORLD_H) < 1))`), 'barrels: seed ' + seed);
  }
});

test('both sides fight by the same rules', () => {
  // The same meeting twice, once from each side: whoever stands still and sees the other first does as well.
  const fight = shooter => {
    const d = duel(g, { flat: true }), other = 1 - shooter, [a, b] = [d.mine, d.foes];
    for (const id of [...a, ...b].filter(id => id !== [a, b][shooter][2] && id !== [a, b][other][1])) d.run(`liveUnit(${id}).hp = 0`);
    d.put([a, b][shooter][2], 900, 700); d.put([a, b][other][1], 1100, 700); // a Lancer; a Bulwark that can't reach it
    d.tick(8);
    return d.run(`JSON.stringify([statsOf(liveUnit(${[a, b][other][1]})).maxHp - liveUnit(${[a, b][other][1]}).hp > 0, !!liveUnit(${[a, b][shooter][2]})])`);
  };
  assert.equal(fight(0), '[true,true]');
  assert.equal(fight(1), fight(0));
});

// Two duels, the same but for what the enemy does where side 0 can't see it: `quiet` it stands still,
// else it walks, changes modes, fires every power and blows up a barrel that side 0 knows of.
const hidden = busy => (d, s) => {
  const [hare, bulwark, lancer, mortar] = d.foes, barrel = d.barrel ??= json(d, `units.find(u => u.type === 'barrel').id`);
  if (s === 0) { // everything explored once, every power ready, and that barrel out of sight of both
    d.run(`explored.fill(1); for (const u of units) u.ultAt = 0;
      for (const b of [liveUnit(${barrel}), ...duel.barrels.map(m => m.get(${barrel}))]) Object.assign(b, { x: 1232, y: 1296 })`);
    d.order(0, { kind: 'attack', ids: [d.mine[0]], target: barrel });
  }
  if (s === 2) d.order(0, { kind: 'move', ids: [d.mine[1]], x: 1450, y: 1296 }); // past where it stood
  if (s % 3 === 2) for (const target of d.foes) d.order(0, { kind: 'attack', ids: [d.mine[2]], target }); // a page can guess ids
  if (s === 4) d.order(0, { kind: 'power', ids: [d.mine[3]], x: 300, y: 1000 }); // its own shells: their names must not count the enemy's
  if (!busy) return;
  if (s === 0) d.order(1, { kind: 'move', ids: [bulwark, lancer], x: 1500, y: 300 });
  if (s === 1) {
    d.order(1, { kind: 'mode', ids: d.foes, flag: 'heatOverride', on: true });
    d.run(`damage(liveUnit(${barrel}), 999, null)`);
    for (const [id, x, y] of [[hare, 1500, 200], [bulwark, 0, 0], [lancer, 1900, 300], [mortar, 1400, 300]]) d.order(1, { kind: 'power', ids: [id], x, y });
  }
};
// It was seen and is being hunted, then slips away: to one place or to another.
const chase = to => (d, s) => {
  if (s === 0) {
    d.put(d.mine[1], 600, 700); d.put(d.mine[0], 560, 760); d.put(d.foes[0], 760, 700);
    d.run(`for (const u of lanceOf(1)) for (const id of modulesWith(u, 'droneBay')) u.body.modules[id].ammo = 0; duelSenses(true)`); // a drone flying home would be seen, and rightly
    d.order(0, { kind: 'attack', ids: [d.mine[1]], target: d.foes[0] });
  }
  if (s === 1) d.put(d.foes[0], ...to);
};
function difference(g) {
  for (const [name, seconds, one, other] of [['hidden', 7, hidden(false), hidden(true)], ['chase', 12, chase([1900, 200]), chase([1900, 1400])]]) {
    const a = sentToSide0(g, seconds, one), b = sentToSide0(g, seconds, other, a), at = b.findIndex((text, i) => text !== a[i]);
    if (at >= 0) return `${name}, after ${at / 10} s: ` + g.run(`JSON.stringify(diffTree(${a[at]}, ${b[at]}))`).slice(0, 600);
    if (name === 'hidden') assert.ok(g.run(`units.length < 8 + DUEL.barrels && lanceOf(1).every(u => u.ultAt > 0)`), 'nothing happened in the fog');
  }
  return null;
}

test('a side is sent the same bytes whatever a hidden enemy does', () => {
  assert.equal(difference(g), null);
});

test('and that would notice a leak', () => {
  const leaks = {
    'hidden mechs are sent': ['js/duel.js', 'lanceOf(foe).filter(u => canSee(team, u))', 'lanceOf(foe)'],
    'hidden rounds are sent': ['js/duel.js', 'const shown = m => m.team === team || inView(team, m)', 'const shown = m => true'],
    'explosions in the fog are sent': ['js/duel.js', "if (duel && inView(team, { x, y })) tell(team, name, ...args)", 'if (duel) tell(team, name, ...args)'],
    'shots and powers in the fog are heard': ['js/duel.js', 'if (duel && canSee(team, u)) tell(team, name, ...args(team))', 'if (duel) tell(team, name, ...args(team))'],
    'beams are drawn through the fog': ['js/duel.js', 'of o.team === team ? [[o.from, o.to]] : beamInView(team, o)', 'of [[o.from, o.to]]'],
    'names count what happens in the fog': ['js/duel.js', 'id: ++duel.count[team]', 'id: -nextId++'],
    'a barrel is remembered as it is now': ['js/duel.js', 'if (inView(team, b)) { // seen', 'if (true) { // seen'],
    'routes know which barrels are gone': ['js/duel.js', 'const duelObstacles = () => [...duel.barrels[duel.side].values()];', "const duelObstacles = () => units.filter(u => u.hp > 0 && u.type === 'barrel');"],
    'a hunt follows its prey through the fog': ['js/duel.js', 'return canSee(u.team, foe) ? foe : t ?', 'return t ? foe : t ?'],
    'any id can be hunted': ['js/duel.js', "return foe && foe.team !== NEUTRAL && trackOf(team, foe)?.level >= 2 ? foe : null;", 'return foe;', 'return canSee(u.team, foe) ? foe : t ?', 'return foe ? foe : t ?'],
  };
  for (const [name, [file, ...swaps]] of Object.entries(leaks)) {
    const patched = referee({ [file]: src => { for (let i = 0; i < swaps.length; i += 2) { assert.ok(src.includes(swaps[i]), name + ': no such code'); src = src.replace(swaps[i], () => swaps[i + 1]); } return src; } });
    assert.ok(difference(patched), 'not noticed: ' + name);
  }
});

test('an enemy in the open is sent as it looks, not what it is up to', () => {
  const d = duel(g, { flat: true });
  d.tick(1);
  d.order(1, { kind: 'move', ids: [d.foes[0]], x: 1000, y: 1000 });
  d.tick(6);
  const [x, y] = json(g, `[lanceOf(0)[0].x, lanceOf(0)[0].y]`);
  d.run(`Object.assign(liveUnit(${d.foes[0]}), { x: ${x + 120}, y: ${y - 60} })`);
  d.tick(0.5);
  const foe = d.view(0).units[d.foes[0]], own = d.view(1).units[d.foes[0]];
  const looks = ['id', 'type', 'x', 'y', 'z', 'hp', 'heading', 'torso', 'moveBlend', 'hitFlash', 'recoil', 'silent', 'aimId', 'aimedAt', 'team', 'gaitPhase', 'body'];
  assert.deepEqual(Object.keys(foe).filter(k => !looks.includes(k)), []);
  assert.deepEqual(Object.keys(foe.body), ['parts']);
  assert.deepEqual([...new Set(Object.values(foe.body.parts).flatMap(Object.keys))].sort(), ['heat', 'state']);
  assert.ok(foe.gaitPhase <= 6.3 && run(`liveUnit(${d.foes[0]}).gaitPhase`) > 6.3, 'its gait says how far it has walked');
  assert.equal(foe.team, 1);
  assert.equal(own.team, 0, 'everyone is side 0 to their own page');
  assert.ok(own.path.length && own.order === 'move' && own.body.modules);
  assert.equal(d.view(0).foes, 4);
});

test('no sensor gives the place of an enemy in the fog, not even of one that shoots', () => {
  const d = duel(g, { flat: true }), told = side => { const v = d.view(side); return Object.values(v.units).filter(u => u.team === 1).length + v.contacts.length; };
  for (const [side, us, them] of [[0, d.mine, d.foes], [1, d.foes, d.mine]]) for (const eye of us) for (const foe of them) {
    let seen = 0;
    for (let far = 900; far >= 60; far -= 40) {
      d.run(`for (const u of units) if (u.body) Object.assign(u, { x: 100, y: 100, path: [] }); for (const t of tracks) t.clear()`);
      d.run(`{ const keep = lanceOf(${side}).map(u => u.hp); for (const u of lanceOf(${side})) if (u.id !== ${eye}) u.hp = 0;
        Object.assign(liveUnit(${eye}), { x: 500, y: 800 }); for (const u of lanceOf(${1 - side})) Object.assign(u, { x: ${500} + ${far}, y: 800, firedAt: missionTime });
        duelSenses(true); units.filter(u => u.team === ${side} && u.body).forEach(u => { u.hp = statsOf(u).maxHp; }); }`);
      const inSight = d.run(`inView(${side}, liveUnit(${foe}))`);
      if (told(side)) { seen++; assert.ok(inSight, `side ${side} is told of an enemy ${far} px off, in the fog`); }
    }
    assert.ok(seen > 1, 'never saw any');
  }
  // Hit from the fog: the damage is news, the shooter's place is not.
  for (const [side, us, them] of [[0, d.mine, d.foes], [1, d.foes, d.mine]]) {
    d.run(`for (const t of tracks) t.clear(); for (const [i, u] of lanceOf(${side}).entries()) Object.assign(u, { x: 300, y: 300 + i * 40 }); for (const u of lanceOf(${1 - side})) Object.assign(u, { x: 1500, y: 1000 }); duelSenses(true)`);
    d.run(`damage(liveUnit(${us[1]}), 5, liveUnit(${them[0]}))`);
    assert.equal(told(side), 0, `side ${side} is told who hit it`);
  }
});

// Radar does reach into the fog, but all it gives is a square of the map, which then stands for DUEL.sweep seconds.
// My Bulwark stands at 500,800 and sees 240 px; what the script does goes on 270 to 430 px away.
const nearby = (...steps) => (d, s) => {
  if (s === 0) {
    d.run(`for (const u of units) if (u.body) { u.x = u.team ? 1900 : 200; u.y = u.team ? 200 : 800; u.path = []; u.silent = u.team === 1; for (const id of modulesWith(u, 'droneBay')) u.body.modules[id].ammo = 0; }`);
    d.put(d.mine[1], 500, 800);
  }
  for (const [i, x, y] of steps[s] ?? []) d.put(d.foes[i], x, y);
  if (s === 0) d.run('duel.hints = [NO_HINTS, NO_HINTS]; duelSenses(true)');
};
const LANCER = 2, HARE = 0, MORTAR = 3;
function nearLeak(g) {
  const sent = script => sentToSide0(g, 5, script), one = sent(nearby([[LANCER, 800, 800]]));
  assert.notDeepEqual(sent(nearby([[LANCER, 800, 700]])), one, 'another square goes unnoticed');
  for (const [what, script] of Object.entries({
    'where in the square': nearby([[LANCER, 880, 860]]),
    'how many': nearby([[LANCER, 800, 800], [HARE, 900, 790], [MORTAR, 850, 850]]),
    'which': nearby([[MORTAR, 800, 800]]),
    'that it left and came back between two sweeps': nearby([[LANCER, 800, 800]], [[LANCER, 800, 700]], [[LANCER, 800, 800]]),
  })) if (JSON.stringify(sent(script)) !== JSON.stringify(one)) return what;
  return null;
}
test('radar says which square of the map holds something, and nothing more', () => {
  assert.equal(nearLeak(g), null);
  for (const [leak, now, then] of [
    ['where in the square', 'const squareOf = u => ', 'const squareOf = u => u.x + '],
    ['how many', '[...new Set(found.map(squareOf))]', 'found.map(squareOf)'],
    ['which', 'const squareOf = u => ', 'const squareOf = u => u.id * 100 + '],
    ['that it left and came back between two sweeps', 'missionTime - last.at < DUEL.sweep', 'false'],
  ]) assert.ok(nearLeak(referee({ 'js/duel.js': src => { assert.ok(src.includes(now), 'no such code: ' + now); return src.replace(now, () => then); } })), 'not noticed: ' + leak);
});

test('two lances that run at each other are warned before they meet', () => {
  const d = duel(g);
  for (const [side, ids] of [[0, d.mine], [1, d.foes]]) d.order(side, { kind: 'move', ids, x: 1024, y: 768 });
  let hint = null, met = null;
  for (let i = 0; i < 300 && met === null; i++) {
    d.tick(0.1);
    if (d.run('duel.hints[0].squares.length')) hint ??= d.run('missionTime');
    if (d.run('lanceOf(1).some(u => canSee(0, u))')) met = d.run('missionTime');
  }
  assert.ok(hint !== null && met - hint > 2, `hint at ${hint} s, met at ${met} s`);
});

test('radar is heard by the other Hare, and running silent stops both', () => {
  const d = duel(g, { flat: true }), at = (x, y) => Math.floor(y / 256) * 8 + Math.floor(x / 256), sweep = () => { d.tick(3.2); return [0, 1].map(side => d.view(side).hints.squares); };
  nearby([[LANCER, 800, 800]])(d, 0);
  assert.deepEqual([0, 1].map(side => d.view(side).hints.squares), [[at(800, 800)], []], 'my radar finds the Lancer; their Hare is too far off');
  assert.equal(d.view(0).contacts.length + Object.values(d.view(0).units).filter(u => u.team === 1).length, 0);
  d.order(0, { kind: 'attack', ids: [d.mine[1]], target: d.foes[LANCER] });
  assert.equal(d.run(`liveUnit(${d.mine[1]}).order`), null, 'a square is not a target');
  d.put(d.foes[HARE], 1300, 800);
  assert.deepEqual(sweep(), [[at(800, 800)], [at(500, 800)]], 'their Hare hears my Bulwark from 800 px');
  d.order(0, { kind: 'mode', ids: d.mine, flag: 'silent', on: true });
  assert.deepEqual(sweep(), [[], []], 'silent: I find nothing, and am not heard');
});

test('a round out of the fog does not say where it was fired from', () => {
  const d = duel(g, { flat: true }), [x, y] = [700, 700];
  for (const id of [...d.mine.slice(1), ...d.foes.slice(1)]) d.run(`liveUnit(${id}).hp = 0`);
  d.put(d.mine[0], x, y);
  d.tick(0.3);
  // Seen by nobody, 600 px off: a round that will cross what side 0 sees.
  d.run(`{ const u = liveUnit(${d.foes[0]}); u.x = ${x + 600}; u.y = ${y + 100}; fire(u, { ...lanceOf(0)[0], x: ${x}, y: ${y + 100} }, { ...statsOf(u), range: 900, projectileSpeed: 600 }); }`);
  const fired = d.run('missionTime');
  let seen = null, early = 0;
  d.tick(1, () => { const [s] = Object.values(d.view(0).shots); if (s) seen ??= s; else if (!seen) early++; });
  assert.ok(early >= 2, 'it was sent before it came into view');
  assert.deepEqual(Object.keys(seen).filter(k => !['id', 'team', 'weapon', 'x', 'y', 'z', 'dx', 'dy', 'v', 'since', 'flown'].includes(k)), []);
  assert.ok(seen.since > fired + 0.15, 'the time it was fired gives the place away');
  assert.equal(seen.flown, 100);
});

test('what is fired by an order shows, to its own side in full and to the other where it can see', () => {
  const d = duel(g, { flat: true });
  d.put(d.mine[2], 700, 700); d.put(d.foes[0], 1000, 700); // the beam runs on past what the Hare sees
  d.run(`for (const u of units) u.ultAt = 0; duelSenses(true)`);
  d.order(0, { kind: 'power', ids: [d.mine[2]], x: 700, y: 1200 });
  d.tick(0.1);
  const beams = side => (JSON.parse(d.report(side)).fx ?? []).filter(([, name]) => name === 'beam').map(([, , a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  const [own, seen] = [beams(0), beams(1)];
  assert.equal(own.length, 3);
  assert.ok(own.every(n => n > 480), `its own beam: ${own}`);
  assert.ok(seen.length && Math.max(...seen) < Math.min(...own) - 50, `the enemy sees ${seen}`);
});

test('only orders from the right side count, and none can break the referee', () => {
  const d = duel(g);
  d.order(1, { kind: 'move', ids: d.mine, x: 900, y: 900 });
  assert.ok(d.run(`lanceOf(0).every(u => !u.path.length)`), 'moved by the enemy');
  d.order(0, { kind: 'attack', ids: d.mine, target: d.mine[1] });
  assert.ok(d.run(`lanceOf(0).every(u => !u.order)`), 'attacks its own');
  for (const bad of [null, 5, {}, { kind: 'constructor', ids: d.mine }, { kind: 'move', ids: 'x' }, { kind: 'move', ids: d.mine, x: 'a', y: {} }, { kind: 'move', ids: [null, {}, 1e9] },
    { kind: 'attack', ids: d.mine }, { kind: 'attack', ids: d.mine, target: '__proto__' }, { kind: 'power', ids: d.mine }, { kind: 'jump', ids: d.mine, x: 1e99, y: -1 }, { kind: 'mode', ids: d.mine, flag: 'hp', on: 9 }]) d.order(0, bad);
  d.tick(1);
  assert.ok(d.run(`lanceOf(0).length === 4 && lanceOf(0).every(u => u.hp === statsOf(u).maxHp)`));
});

test('reports add up to the whole view, and a page that comes back gets all of it', () => {
  const d = duel(g);
  const merged = {};
  const take = (side, text) => { merged[side] = json(g, `mergeTree(${JSON.stringify(merged[side] ?? {})}, ${JSON.stringify(JSON.parse(text).v)})`); };
  take(0, d.report(0, true)); take(1, d.report(1, true));
  d.order(0, { kind: 'move', ids: d.mine, x: 1100, y: 800 });
  d.order(1, { kind: 'move', ids: d.foes, x: 1000, y: 760 });
  let most = 0;
  d.tick(40, () => { for (const side of [0, 1]) { const text = d.report(side); most += text.length; take(side, text); } run('reportsDone()'); });
  assert.ok(run('units.some(u => u.body && u.hp < statsOf(u).maxHp)'), 'they never met');
  for (const side of [0, 1]) {
    assert.deepEqual(merged[side], d.view(side));
    assert.deepEqual(JSON.parse(d.report(side, true)).v, d.view(side));
  }
  assert.ok(most / 80 < 40000, `${Math.round(most / 80)} bytes a second to each side`);
});

test('how a duel ends', () => {
  const end = (act, seconds = 3) => { const d = duel(g); d.tick(0.2); act(d); d.tick(seconds); return run('duelDone()') ? [0, 1].map(s => { const { result, reason } = JSON.parse(run(`duelResult(${s})`)); return result + ' ' + reason; }) : null; };
  const kill = (d, ids) => d.run(`for (const id of ${JSON.stringify(ids)}) { const u = liveUnit(id); applyHit(u, 'torso', null, 1e4, { kinetic: 1 }); syncHp(u); if (u.hp <= 0) destroy(u); }`);
  assert.equal(end(() => {}), null);
  assert.equal(end(d => kill(d, d.foes.slice(1))), null, 'one still stands');
  assert.deepEqual(end(d => kill(d, d.foes)), ['won destroyed', 'lost destroyed']);
  assert.deepEqual(end(d => kill(d, d.mine)), ['lost destroyed', 'won destroyed']);
  assert.deepEqual(end(d => kill(d, [...d.mine, ...d.foes])), ['draw destroyed', 'draw destroyed']);
  assert.deepEqual(end(() => run('duel.quit[1] = true')), ['won left', 'lost left']);
  assert.equal(end(() => run('duel.here[0] = false'), 50), null, 'a minute to come back');
  assert.deepEqual(end(() => run('duel.here[0] = false'), 64), ['lost away', 'won away']);
  assert.deepEqual(end(() => run(`for (const u of lanceOf(1)) for (const id of modulesWith(u, 'actuator')) u.body.modules[id].hp = 0`), 10), ['won crippled', 'lost crippled']);
  assert.deepEqual(end(() => run('missionTime = DUEL.limit')), ['draw time', 'draw time']);
  assert.deepEqual(end(d => { kill(d, [d.mine[0]]); run('missionTime = DUEL.limit'); }), ['lost time', 'won time']);
});

test('late in a duel nobody can hide', () => {
  const d = duel(g);
  d.tick(1);
  assert.equal(d.view(0).contacts.length, 0);
  run('missionTime = DUEL.reveal');
  d.tick(0.5);
  for (const side of [0, 1]) assert.equal(d.view(side).contacts.length, 4);
  assert.deepEqual(Object.keys(d.view(0).contacts[0]), ['x', 'y', 'err', 'age']);
});

// ---- What a browser makes of it (duel-client.js) ----------------------------------------------

// A page in seat `side` of a duel, without the network: `hear` hands it one of the referee's messages.
function seat(side) {
  const c = loadGame();
  c.run(`coop = { token: 'x', socket: null, room: { duel: true, phase: 'battle', leader: 0, players: [{ seat: 0, here: true }, { seat: 1, here: true }] }, turns: [], turn: 0, tick: 0, time: 0, begun: null, away: {}, names: {}, heard: 0, tries: 0 }; localPlayer = ${side}; mode = 'coop'; phase = 'brief'`);
  return { run: c.run, step: c.step, hear: text => c.run(`{ const m = ${text}; COOP_MESSAGES[m.t](m); }`) };
}
const close = (a, b, by) => a === undefined || b === undefined ? false : Math.hypot(a[0] - b[0], a[1] - b[1]) <= by;

test('both pages draw the battle as it was a moment ago, and only what their side saw', () => {
  const d = duel(g, { flat: true }), pages = [seat(0), seat(1)], was = {}, seenBy = [{}, {}], names = new Set();
  for (const [i, id] of d.mine.entries()) d.put(id, 700 + i * 60, 560);
  for (const [i, id] of d.foes.entries()) d.put(id, 760 + i * 60, 1000);
  d.run('for (const u of units) u.ultAt = 0; duelSenses(true)');
  pages.forEach((p, side) => { p.hear(`{ t: 'begin', duel: true, seed: 7 }`); p.hear(d.report(side, true)); });
  let compared = 0, enemies = 0;
  for (let s = 0; s < 25; s++) {
    if (s === 2) for (const [side, all] of [[0, d.mine], [1, d.foes]]) for (const [i, id] of all.entries()) d.order(side, { kind: 'power', ids: [id], x: 760 + i * 40, y: side ? 600 : 960 });
    if (s === 4) d.order(0, { kind: 'move', ids: d.mine.slice(0, 2), x: 900, y: 860 });
    if (s === 5) d.order(1, { kind: 'move', ids: d.foes.slice(0, 2), x: 620, y: 760 });
    d.tick(1, () => {
      const now = d.run('missionTime').toFixed(1);
      was[now] = json(g, 'Object.fromEntries(units.map(u => [u.id, [u.x, u.y]]))');
      pages.forEach((p, side) => {
        const text = d.report(side);
        for (const [, name] of JSON.parse(text).fx ?? []) names.add(name);
        seenBy[side][now] = json(g, `Object.values(duelView(${side}).units).filter(u => u.team === 1).map(u => u.id).sort()`);
        p.hear(text); p.step(50); p.step(50);
        const clock = p.run('missionTime'), a = (Math.floor(clock * 10 + 1e-6) / 10).toFixed(1), b = (Math.floor(clock * 10 + 1e-6) / 10 + 0.1).toFixed(1);
        if (!was[a] || !was[b]) return;
        for (const [id, team, x, y] of json(p, 'units.filter(u => u.body).map(u => [u.id, u.team, u.x, u.y])')) {
          compared++;
          const next = team === 1 && !seenBy[side][b].includes(id) ? was[a][id] : was[b][id] ?? was[a][id]; // gone into the fog: it stays where it was last seen
          const mix = [0, 1].map(i => was[a][id][i] + (next[i] - was[a][id][i]) * (clock - a) * 10);
          assert.ok(close([x, y], mix, 1.5), `${clock}: mech ${id} is drawn at ${x},${y}, and was at ${mix}`);
          if (team === 1) { enemies++; assert.ok(seenBy[side][a].includes(id), `side ${side} is shown ${id}, which it did not see`); }
        }
      });
      g.run('reportsDone()');
    });
  }
  assert.ok(compared > 1000 && enemies > 200, `${compared} compared, ${enemies} of them enemies`);
  assert.deepEqual([...names].sort(), ['backblast', 'beam', 'call', 'debris', 'explosion', 'impact', 'launchPuff', 'markWreck', 'muzzle', 'sound', 'sparks'], 'not every effect was tried');
  assert.ok(pages[0].run('particles.length') > 0);
});
