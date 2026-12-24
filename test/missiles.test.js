// Launchers and missiles (js/missiles.js): salvoes, flight, fuel, and warheads through armor.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; units = []; tracks = [new Map(), new Map()];
    terrain.fill(TERRAIN.GROUND); seedRandom(7);
    globalThis.put = (type, team, x, y) => {
      const u = spawnUnit(type, team, [x, y]);
      u.path = []; u.heading = u.torso = team === PLAYER ? 0 : Math.PI;
      return u; // spawnUnit has already added it
    };
    globalThis.fly = (s = 6) => { for (let i = 0; i < s * 60 && missiles.length; i++) { missionTime += 1 / 60; updateMissiles(1 / 60); } };
    globalThis.hpLost = u => u.body
      ? Object.values(u.body.parts).concat(Object.values(u.body.modules)).reduce((s, n) => s + n.max - n.hp, 0)
      : statsOf(u).maxHp - u.hp;`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));

test('the mortar fires a salvo of rockets from its pod, using up ammo', () => {
  const got = json(setup(), `const m = put('mortar', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    const before = m.body.modules.pod.ammo, launched = tryLaunch(m, r), again = tryLaunch(m, r);
    return { launched, again, used: before - m.body.modules.pod.ammo, flying: missiles.length,
      salvo: BODIES.mortar.modules.pod.salvo, fuel: missiles.every(x => x.fuel > 0 && x.fuel <= x.maxFuel),
      revealed: m.firedAt === missionTime, hot: m.body.modules.pod.heat > 0 };`);
  assert.equal(got.launched, true);
  assert.equal(got.again, false, 'no second salvo before the pod reloads');
  assert.equal(got.flying, got.salvo);
  assert.equal(got.used, got.salvo);
  assert.deepEqual([got.fuel, got.revealed, got.hot], [true, true, true]);
});

test('rockets fly to the target, burst and are gone', () => {
  const g = setup();
  const got = json(g, `const m = put('mortar', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    const booms = []; on('detonate', e => booms.push(e.missile.weapon));
    tryLaunch(m, r); fly();
    return { left: missiles.length, booms, lost: hpLost(r) };`);
  assert.equal(got.left, 0);
  assert.ok(got.booms.length === 4 && got.booms.every(w => w === g.run('BODIES.mortar.modules.pod.munition')), JSON.stringify(got.booms));
  assert.ok(got.lost > 0, 'the raider took no damage');
});

test('a rocket burns its fuel and self-destructs when it runs out', () => {
  const got = json(setup(), `const m = put('mortar', PLAYER, 600, 600), far = put('raider', ENEMY, 920, 600);
    tryLaunch(m, far); units = [m];
    const r = missiles[0]; r.drop = 0; r.vz = 0; missiles = [r];
    for (let i = 0; i < 60; i++) { missionTime += 1 / 60; updateMissiles(1 / 60); }
    const burnt = r.maxFuel - r.fuel; let t = 1;
    while (missiles.length && t < 10) { missionTime += 1 / 60; updateMissiles(1 / 60); t += 1 / 60; }
    return { burnt, t, max: r.maxFuel };`);
  assert.ok(Math.abs(got.burnt - 1) < 0.05, 'burnt ' + got.burnt);
  assert.ok(Math.abs(got.t - got.max) < 0.1, `gone after ${got.t}s of ${got.max}s fuel`);
});

test('an empty or destroyed pod does not launch', () => {
  const got = json(setup(), `const m = put('mortar', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    m.body.modules.pod.ammo = 0; const empty = tryLaunch(m, r);
    m.body.modules.pod.ammo = 12; m.body.modules.pod.hp = 0; const broken = tryLaunch(m, r);
    return { empty, broken, flying: missiles.length };`);
  assert.deepEqual(got, { empty: false, broken: false, flying: 0 });
});

test('a pod hit while loaded cooks off', () => {
  const got = json(setup(), `const m = put('mortar', PLAYER, 600, 600); const crits = [];
    on('crit', e => crits.push(e.kind + ':' + e.module));
    applyHit(m, 'torso', 'pod', 1e3, { kinetic: 1 });
    return crits;`);
  assert.ok(got.includes('cookoff:pod'), JSON.stringify(got));
});

// Fire one missile of a munition straight into the front of a Bulwark.
const strikeWith = warhead => `const b = put('bulwark', ENEMY, 800, 600);
  const m = makeMissile(put('mortar', PLAYER, 500, 600), b, '${warhead}', [760, 600, 26], [1, 0, 0]);
  m.drop = 0; m.vz = 0; missiles = [m]; units = [b]; fly();
  return { torso: b.body.parts.torso.max - b.body.parts.torso.hp, plate: b.body.parts.torso.armor.front,
    modules: Object.values(b.body.modules).reduce((s, n) => s + n.max - n.hp, 0), all: hpLost(b) };`;

test('a shaped charge defeats armor an HE rocket only scratches', () => {
  const he = json(setup(), strikeWith('rocket')), heat = json(setup(), strikeWith('heatRocket'));
  assert.ok(heat.all > 20 && he.all < heat.all / 2, JSON.stringify({ he, heat }));
});

test('an EMP warhead reaches the electronics through armor', () => {
  const got = json(setup(), strikeWith('empRocket'));
  assert.ok(got.modules > got.torso * 0.5, JSON.stringify(got));
  assert.equal(got.plate, 55, 'EM does not wear plates');
});

test('rockets hold fire with a squadmate near the target', () => {
  const got = json(setup(), `const m = put('mortar', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    put('bulwark', PLAYER, 850, 630);
    return { launched: tryLaunch(m, r), ammo: m.body.modules.pod.ammo };`);
  assert.deepEqual(got, { launched: false, ammo: 12 });
});

test('rockets in flight survive a page update', () => {
  const g = setup();
  const got = json(g, `const m = put('mortar', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    tryLaunch(m, r); const saved = JSON.parse(JSON.stringify({ version: SAVE_VERSION, phase: 'play', campaign, units, missiles, clouds, drones,
      crates, debris, nextId, kills, bounty, missionTime, camera, objectives, explored: Array.from(explored), selected: [...selected] }));
    missiles = []; start(saved);
    return { flying: missiles.length, ammo: units.find(u => u.type === 'mortar').body.modules.pod.ammo };`);
  assert.deepEqual(got, { flying: 4, ammo: 8 });
});

// ---- Locks and guidance ------------------------------------------------------------------

// The mortar's laser-guided pod, its Hare spotter, and a raider inside the Hare's reach.
const lockRig = () => {
  const g = setup();
  g.run(`globalThis.m = put('mortar', PLAYER, 600, 600); globalThis.h = put('hare', PLAYER, 700, 700);
    globalThis.r = put('raider', ENEMY, 850, 600); updateSenses(PLAYER, true);
    globalThis.log = []; on('lock', e => log.push('lock')); on('missileLost', e => log.push('lost:' + e.reason));
    globalThis.aim = seconds => { for (let i = 0; i < seconds * 20; i++) { missionTime += 0.05; if (tryLaunch(m, r, 0.05)) return (i + 1) * 0.05; } return null; };`);
  return g;
};

test('a laser-guided salvo waits until the target has been lased for the lock time', () => {
  const got = json(lockRig(), `const half = aim(0.4), part = lockProgress(r, PLAYER), at = aim(2);
    return { half, part, at: at + 0.4, lockTime: MUNITIONS[BODIES.mortar.modules.pod.munition].lockTime, log,
      guided: missiles.every(x => x.guidance === 'laser'), ring: lockProgress(r, PLAYER) };`);
  assert.equal(got.half, null);
  assert.ok(got.part > 0.3 && got.part < 0.7, 'progress ' + got.part);
  assert.ok(Math.abs(got.at - got.lockTime) <= 0.1, `launched at ${got.at}s, lock time ${got.lockTime}s`);
  assert.deepEqual([got.log, got.guided, got.ring], [['lock'], true, 1]);
});

test('no designation, no launch; with no designator left anywhere the pod fires unguided', () => {
  const got = json(lockRig(), `h.silent = true; const silent = aim(3);
    h.silent = false; h.x = 100; h.y = 100; const far = aim(3);
    h.hp = 0; units = [m, r]; const boresight = aim(3);
    return { silent, far, boresight: boresight !== null, guidance: missiles.map(x => x.guidance) };`);
  assert.deepEqual([got.silent, got.far, got.boresight, got.guidance], [null, null, true, [null, null, null, null]]);
});

test('a lased rocket follows a target that moves; an unguided one does not', () => {
  const run = spot => json(lockRig(), `if (!${spot}) units = [m, r];
    aim(3); const before = hpLost(r);
    for (let i = 0; i < 180 && missiles.length; i++) { missionTime += 1 / 60; r.y += 70 / 60; updateMissiles(1 / 60); }
    return hpLost(r) - before;`);
  const lased = run(true), dumb = run(false);
  assert.ok(lased > 10 && lased > dumb * 2, JSON.stringify({ lased, dumb }));
});

test('losing the designation mid-flight drops the guidance once, and the rocket flies on', () => {
  const got = json(lockRig(), `aim(3); h.silent = true;
    for (let i = 0; i < 30; i++) { missionTime += 1 / 60; updateMissiles(1 / 60); }
    return { log, guidance: missiles.map(x => x.guidance), flying: missiles.length };`);
  assert.deepEqual(got.log, ['lock', 'lost:laser', 'lost:laser', 'lost:laser', 'lost:laser']);
  assert.ok(got.flying > 0 && got.guidance.every(x => x === null), JSON.stringify(got));
});

test('a wire-guided shot needs its shooter to track the target and keep sight of it', () => {
  const got = json(lockRig(), `    m.body.defs.pod.munition = 'wireMissile';
    h.hp = 0; units = [m, r]; r.x = 940; tracks[PLAYER].get(r.id).level = 2; const identified = aim(3);
    r.x = 750; updateSenses(PLAYER, true); const at = aim(3);
    for (let ty = 0; ty < MAP_H; ty++) terrain[tileIndex(21, ty)] = TERRAIN.ROCK;
    for (let i = 0; i < 30; i++) updateMissiles(1 / 60); // long enough for the whole salvo to leave
    return { identified, launched: at !== null, log, guided: missiles.some(x => x.guidance) };`);
  assert.equal(got.identified, null);
  assert.ok(got.launched, 'never locked a tracked target');
  assert.ok(got.log.includes('lost:wire') && !got.guided, JSON.stringify(got));
});

test('a mech with a passive receiver is warned of a lock on it; one without is not', () => {
  const got = json(setup(), `BODIES.mortar.modules.pod.munition = 'wireMissile';
    const e = put('mortar', ENEMY, 750, 600), hare = put('hare', PLAYER, 600, 600), bulwark = put('bulwark', PLAYER, 750, 750);
    updateSenses(ENEMY, true);
    const frame = u => { const ops = []; const ctx = new Proxy({}, { get: (s, k) => k in s ? s[k] : (...a) => k === 'strokeRect' && ops.push(s.strokeStyle), set: (s, k, v) => (s[k] = v, true) }); drawPaperdoll(ctx, u); return ops.includes(DOLL.lock); };
    const before = [frame(hare), frame(bulwark)];
    for (const target of [hare, bulwark]) { e.lock = null; missionTime += 0.05; tryLaunch(e, target, 0.05); target.lockedProbe = frame(target); }
    return { before, hare: hare.lockedProbe, bulwark: bulwark.lockedProbe };`);
  assert.deepEqual(got, { before: [false, false], hare: true, bulwark: false });
});

// ---- Seekers and countermeasures ---------------------------------------------------------

// An enemy mortar 250px east of `type`, firing `munition` once it has the mech tracked.
const under = (munition, type, prepare = '') => {
  const g = setup();
  g.run(`BODIES.mortar.modules.pod.munition = '${munition}';
    globalThis.e = put('mortar', ENEMY, 850, 600); globalThis.p = put('${type}', PLAYER, 600, 600);
    globalThis.log = []; on('countermeasure', x => log.push(x.kind)); on('missileLost', x => log.push('lost:' + x.reason));
    ${prepare};
    updateSenses(ENEMY, true); const t = tracks[ENEMY].get(p.id); t.level = 3; t.q = DETECT.tracked;
    for (let i = 0; i < 40 && !missiles.length; i++) { missionTime += 0.05; tryLaunch(e, p, 0.05); }
    globalThis.launched = missiles.length;
    for (let i = 0; i < 6 * 60 && missiles.length; i++) { missionTime += 1 / 60; updateCountermeasures(1 / 60); updateMissiles(1 / 60); }`);
  return g;
};
const outcome = g => json(g, `return { launched, lost: hpLost(p), log };`);

test('flares draw a heat seeker off the mech; held countermeasures let it hit', () => {
  const free = outcome(under('irMissile', 'hare')), held = outcome(under('irMissile', 'hare', 'p.cmHold = true'));
  assert.ok(free.launched && held.launched, 'never launched');
  assert.ok(free.log.includes('flare'), JSON.stringify(free));
  assert.ok(held.lost > 0 && free.lost < held.lost / 2, JSON.stringify({ free, held }));
  assert.deepEqual(held.log, []);
});

test('smoke breaks a wire: the guidance is lost and the mech is spared', () => {
  const free = outcome(under('wireMissile', 'bulwark')), held = outcome(under('wireMissile', 'bulwark', 'p.cmHold = true'));
  assert.ok(free.log.includes('smoke') && free.log.includes('lost:wire'), JSON.stringify(free));
  assert.ok(held.lost > 0 && free.lost < held.lost / 2, JSON.stringify({ free, held }));
});

test('chaff breaks a radar seeker', () => {
  const free = outcome(under('radarMissile', 'lancer')), held = outcome(under('radarMissile', 'lancer', 'p.cmHold = true'));
  assert.ok(free.log.includes('chaff'), JSON.stringify(free));
  assert.ok(held.lost > 0 && free.lost < held.lost / 2, JSON.stringify({ free, held }));
});

test('a dual-mode seeker ignores a single kind of decoy', () => {
  const got = outcome(under('dualMissile', 'hare'));
  assert.ok(got.launched && got.log.includes('flare') && got.lost > 0, JSON.stringify(got));
});

test('an anti-radiation missile needs something radiating: a silent mech is never locked', () => {
  const quiet = outcome(under('armMissile', 'bulwark', 'p.silent = true; p.cmHold = true'));
  const loud = outcome(under('armMissile', 'bulwark', 'p.cmHold = true'));
  assert.equal(quiet.launched, 0);
  assert.ok(loud.launched && loud.lost > 0, JSON.stringify(loud));
});

test('smoke hides what is inside it from optics, designators and lasers', () => {
  const got = json(setup(), `const l = put('lancer', PLAYER, 600, 600), r = put('raider', ENEMY, 850, 600);
    updateSenses(PLAYER, true); const before = canSee(PLAYER, r);
    clouds.push(makeCloud('smoke', [r.x, r.y, 0]));
    updateSenses(PLAYER, true); const after = canSee(PLAYER, r), hp = hpLost(r);
    l.torso = 0; fire(l, r, statsOf(l));
    return { before, after, spared: hpLost(r) === hp, beamEnds: beams.at(-1).to[0] };`);
  assert.deepEqual([got.before, got.after, got.spared], [true, false, true]);
  assert.ok(got.beamEnds < 850 - 30, JSON.stringify(got));
});

test('C holds or frees the countermeasures of the selected mechs', () => {
  const g = setup();
  g.run(`const h = put('hare', PLAYER, 600, 600); selected = new Set([h.id]); globalThis.h = h;`);
  g.dispatchWindow('keydown', { key: 'c', target: {} });
  const held = g.run('h.cmHold'), flag = g.run('cardReadout(h)');
  g.dispatchWindow('keydown', { key: 'c', target: {} });
  assert.deepEqual([held, g.run('h.cmHold')], [true, false]);
  assert.match(flag, /HOLD/);
});

test('a saved battle keeps its clouds', () => {
  const g = setup();
  g.run(`const h = put('hare', PLAYER, 600, 600); clouds.push(makeCloud('smoke', [h.x, h.y, 0]));`);
  assert.equal(g.run(`const saved = JSON.parse(JSON.stringify({ version: SAVE_VERSION, phase: 'play', campaign, units, missiles, clouds, drones,
    crates, debris, nextId, kills, bounty, missionTime, camera, objectives, explored: Array.from(explored), selected: [] }));
    clouds = []; start(saved); clouds.length`), 1);
});

test('every kind of cloud draws', () => {
  const g = setup();
  g.run(`const h = put('hare', PLAYER, 600, 600); clouds = ['flare', 'chaff', 'smoke'].map(k => makeCloud(k, [h.x, h.y, 20])); render();`);
});

test('a cell counts remaining countermeasures, the same way it counts rockets', () => {
  const g = setup();
  const got = json(g, `const h = put('hare', PLAYER, 600, 600), b = put('bulwark', PLAYER, 640, 600), l = put('lancer', PLAYER, 680, 600);
    const before = [cardReadout(h), cardReadout(b), cardReadout(l)];
    h.body.modules.flares.ammo = 2; b.body.modules.smoke.ammo = 0;
    return { before, after: [cardReadout(h), cardReadout(b), cardReadout(put('mortar', PLAYER, 720, 600))] };`);
  assert.match(got.before[0], /FLR 6/);
  assert.match(got.before[1], /SMK 2/);
  assert.match(got.before[2], /CHF 4/);
  assert.match(got.after[0], /FLR 2/);
  assert.match(got.after[1], /SMK 0/);
  assert.doesNotMatch(got.after[2], /FLR|SMK|CHF/);
});

test('an inbound missile warns the mech it is after, even without a passive receiver', () => {
  const g = setup();
  const got = json(g, `const b = put('bulwark', PLAYER, 600, 600), e = put('viper', ENEMY, 860, 600);
    const frame = u => { const ops = []; const ctx = new Proxy({}, { get: (s, k) => k in s ? s[k] : (...a) => k === 'strokeRect' && ops.push(s.strokeStyle), set: (s, k, v) => (s[k] = v, true) }); drawPaperdoll(ctx, u); return ops.includes(DOLL.lock); };
    const rings = () => { let n = 0; const real = ctx.ellipse; ctx.ellipse = () => { n++; }; drawLocks([b]); ctx.ellipse = real; return n; };
    const quiet = { flag: /LOCK/.test(cardReadout(b)), frame: frame(b), rings: rings() };
    missiles.push({ ...makeMissile(e, b, 'irMissile', [e.x, e.y, 20], [-1, 0, 0]), guidance: 'ir', wait: 0 });
    return { quiet, inbound: { flag: /LOCK/.test(cardReadout(b)), frame: frame(b), rings: rings(), warned: warnedOf(b) } };`);
  assert.deepEqual(got.quiet, { flag: false, frame: false, rings: 0 });
  assert.equal(got.inbound.warned, false, 'the Bulwark still has no receiver');
  assert.deepEqual({ flag: got.inbound.flag, frame: got.inbound.frame, rings: got.inbound.rings }, { flag: true, frame: true, rings: 1 });
});

test('a thrown countermeasure is named over the mech that threw it', () => {
  const g = setup();
  const said = json(g, `const h = put('hare', PLAYER, 600, 600), foe = put('raider', ENEMY, 820, 600);
    const texts = []; const real = ctx.fillText; ctx.fillText = t => texts.push(t);
    drawUnitMarks([h]); const before = texts.splice(0);
    deploy(h, 'flare', foe);
    drawUnitMarks([h]); const named = texts.splice(0);
    missionTime += 2; drawUnitMarks([h]); const later = texts.splice(0);
    ctx.fillText = real;
    return { before, named, later };`);
  assert.ok(!said.before.includes('FLARE'), said.before.join());
  assert.ok(said.named.includes('FLARE'), said.named.join());
  assert.ok(!said.later.includes('FLARE'), 'the callout lingered');
});
