// Detection: sensors and signatures, line of sight over rock, tracks that build and decay.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// An open field; the player looks with whatever the test places. \`see(n)\` runs n sensor ticks.
const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;
    terrain.fill(TERRAIN.GROUND); units = []; shots = []; tracks = [new Map(), new Map()]; explored.fill(0); visible.fill(0);
    globalThis.put = (type, team, x, y) => spawnUnit(type, team, [x, y], { heading: 0, stats: UNIT_TYPES[type] });
    globalThis.see = (n = 3) => { for (let i = 0; i < n; i++) { updateFog(); updateSenses(); } };
    globalThis.wall = tx => { for (let ty = 0; ty < MAP_H; ty++) terrain[tileIndex(tx, ty)] = TERRAIN.ROCK; };
    globalThis.level = u => trackOf(PLAYER, u)?.level ?? 0;`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));

test('a raider inside sight is identified; rock between hides it, and the ground behind stays dark', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 600, 600), raider = put('raider', ENEMY, 800, 600);
    see(); const open = canSee(PLAYER, raider);
    wall(22); see(20);
    return { open, hidden: canSee(PLAYER, raider), dark: visible[tileIndexOf(raider)], near: visible[tileIndexOf({ x: 650, y: 600 })] };`);
  assert.deepEqual(got, { open: true, hidden: false, dark: 0, near: 1 });
});

test('a hot mech is picked up on thermal beyond optics range', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 200, 600), far = put('brute', ENEMY, 200 + UNIT_TYPES.hare.sight * 1.35, 600);
    see(); const cold = level(far);
    for (const n of Object.values(far.body.modules)) n.heat = 90; for (const n of Object.values(far.body.parts)) n.heat = 60;
    see(); return { cold, hot: level(far), seen: canSee(PLAYER, far) };`);
  assert.ok(got.cold < 2 && got.hot >= 2 && got.seen, JSON.stringify(got));
});

test('firing gives a unit away for a moment', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 200, 600), raider = put('raider', ENEMY, 200 + UNIT_TYPES.hare.sight * 1.3, 600);
    see(); const quiet = level(raider);
    raider.firedAt = missionTime; see(); const flash = level(raider);
    missionTime += SIGNATURE.flash.time + 0.1; see(20);
    return { quiet, flash, after: canSee(PLAYER, raider) };`);
  assert.ok(got.quiet < 2 && got.flash >= 2 && !got.after, JSON.stringify(got));
});

test('a lost track lingers as a blip where it was last seen, then drops', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 600, 600), raider = put('raider', ENEMY, 800, 600);
    see(); wall(22); raider.x = 900; see(1);
    const t = trackOf(PLAYER, raider), first = t && { x: t.x, err: t.err }, seen = canSee(PLAYER, raider);
    see(10); const later = trackOf(PLAYER, raider)?.err;
    see(200); return { seen, first, later, gone: !trackOf(PLAYER, raider) };`);
  assert.equal(got.seen, false, JSON.stringify(got));
  assert.equal(got.first.x, 800, JSON.stringify(got));
  assert.ok(got.later > got.first.err && got.gone, JSON.stringify(got));
});

test('scrub cover lowers the visual signature', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 200, 600), raider = put('raider', ENEMY, 200 + UNIT_TYPES.hare.sight * 0.9, 600);
    see(); const open = level(raider);
    tracks = [new Map(), new Map()]; terrain[tileIndexOf(raider)] = TERRAIN.SCRUB; see();
    return { open, scrub: level(raider) };`);
  assert.ok(got.open >= 2 && got.scrub < 2, JSON.stringify(got));
});

test('a passive receiver picks up a radar far beyond sight, as a contact only', () => {
  const got = json(setup(), `const hare = put('hare', PLAYER, 200, 600), turret = put('turret', ENEMY, 200 + UNIT_TYPES.hare.sight * 2.2, 600); // too far for optics
    see(); const emitting = level(turret), seen = canSee(PLAYER, turret);
    turret.stats = { ...turret.stats, sensors: [] }; tracks = [new Map(), new Map()]; see();
    return { emitting, seen, silent: level(turret) };`);
  assert.deepEqual(got, { emitting: 1, seen: false, silent: 0 });
});

// Enemy AI acts on enemy tracks. Player mechs hold still; only the enemies think.
const skirmish = () => {
  const g = setup();
  g.run(`updateObjectives = () => {}; fire = () => {};
    globalThis.run = s => { for (let i = 0; i < s * 60; i++) update(1 / 60); };`);
  return g;
};

test('an enemy does not go after a mech it cannot sense, though inside its aggro radius', () => {
  const got = json(skirmish(), `const hare = put('hare', PLAYER, 600, 600), raider = put('raider', ENEMY, 800, 600);
    wall(22); run(3); return { target: raider.targetId };`);
  assert.deepEqual(got, { target: -1 });
});

test('a spotter shares its contact over the datalink; a live relay carries it anywhere', () => {
  const got = json(skirmish(), `const hare = put('hare', PLAYER, 600, 600), spotter = put('raider', ENEMY, 800, 600);
    const near = put('raider', ENEMY, 800, 800), far = put('raider', ENEMY, 800, 1200);
    for (let ty = 21; ty < 40; ty++) terrain[tileIndex(21, ty)] = TERRAIN.ROCK; // hides the hare from near and far
    run(1); const out = { near: near.targetId === hare.id, far: far.targetId === hare.id };
    put('relay', ENEMY, 1600, 1200); for (const u of [near, far]) { u.targetId = -1; u.path = []; }
    spotter.targetId = -1; run(1);
    return { ...out, relayed: far.targetId === hare.id || far.path.length > 0 };`);
  assert.deepEqual(got, { near: true, far: false, relayed: true });
});

test('a lost mech is chased to where it was last seen, not where it is', () => {
  const got = json(skirmish(), `const hare = put('hare', PLAYER, 600, 600), raider = put('raider', ENEMY, 850, 600);
    run(1); for (let ty = 15; ty < 25; ty++) terrain[tileIndex(21, ty)] = TERRAIN.ROCK; hare.x = 300; hare.y = 900; run(1.5);
    const end = raider.path.at(-1) ?? [raider.x, raider.y];
    return { to: Math.round(Math.hypot(end[0] - 600, end[1] - 600)), truth: Math.round(Math.hypot(end[0] - hare.x, end[1] - hare.y)) };`);
  assert.ok(got.to < 120 && got.truth > 200, JSON.stringify(got));
});

test('being shot gives the shooter away as a contact', () => {
  const got = json(skirmish(), `const hare = put('hare', PLAYER, 200, 600), raider = put('raider', ENEMY, 700, 600);
    run(0.5); const before = !!trackOf(ENEMY, hare);
    damage(raider, 1, hare); return { before, after: trackOf(ENEMY, hare)?.level ?? 0, target: raider.targetId === hare.id };`);
  assert.deepEqual(got, { before: false, after: 1, target: true });
});

test('E runs the selection silent: radar off, slower and smaller to see', () => {
  const g = setup();
  g.run(`globalThis.m = put('bulwark', PLAYER, 600, 600); selected = new Set([m.id]);`);
  const loud = json(g, `return { emits: emits(m), visual: signature(m, 'visual') };`);
  g.dispatchWindow('keydown', { key: 'e', repeat: false, preventDefault() {}, target: {} });
  const quiet = json(g, `const x = m.x; m.path = [[900, 600]]; followPath(m, statsOf(m), 0.5);
    return { silent: m.silent, emits: emits(m), visual: signature(m, 'visual'), step: m.x - x };`);
  const speed = g.run('UNIT_TYPES.bulwark.speed');
  assert.deepEqual([loud.emits, quiet.silent, quiet.emits], [true, true, false]);
  assert.ok(Math.abs(quiet.step - speed * 0.5 * 0.7) < 0.5, JSON.stringify(quiet));
  assert.ok(quiet.visual < loud.visual * 0.8, JSON.stringify({ loud, quiet }));
});
