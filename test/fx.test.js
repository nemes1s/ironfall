// Effects over time: they move like the thing they imitate, the same at any frame rate, and
// never touch the battle's random stream.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run("showBriefing(); phase = 'play'; overlay.hidden = true; particles = []; fxRandom = seededRandom(7)");
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));
// Advances the effects by `seconds` at `hz`, then returns the live ones.
const after = (g, seconds, hz = 60) => {
  g.run(`for (let i = 0; i < ${Math.round(seconds * hz)}; i++) updateParticles(1 / ${hz})`);
  return json(g, 'particles');
};
const EVERY = `explosion(400, 400, 16); for (const w of ['mg', 'cannon', 'mortar', 'laser']) muzzleEffects(playerUnits()[0], { weapon: w }, [400, 400, 20]);
  sparks(400, 400, 2, 8); footDust(playerUnits()[0], statsOf(playerUnits()[0])); healBurst(400, 400); exhaust(400, 400, 30)`;

test('no effect draws from the battle stream, however dense', () => {
  const g = setup();
  for (const density of [0, 1, 2]) {
    g.run(`setTune('fx.density', ${density}); seedRandom(123); ${EVERY}; for (let i = 0; i < 90; i++) updateParticles(1 / 60); drawParticles()`);
    assert.equal(g.run('random()'), g.run('seedRandom(123), random()'), 'density ' + density);
  }
});

test('flashes and ground light are over almost at once; smoke lingers', () => {
  const g = setup();
  g.run("setTune('fx.wreckSmoke', 0); explosion(400, 400, 16)");
  const kinds = live => [...new Set(live.map(p => p.kind))];
  for (const kind of ['flash', 'light', 'ring', 'fire', 'spark', 'smoke']) assert.ok(kinds(json(g, 'particles')).includes(kind), 'no ' + kind);
  assert.ok(!kinds(after(g, 0.2)).includes('flash'), 'flash still lit');
  assert.ok(!kinds(after(g, 0.3)).includes('light'), 'ground still lit');
  const late = kinds(after(g, 0.9));
  assert.ok(late.includes('smoke') && !late.includes('fire'), late.join());
});

test('a wreck keeps smoking for a while, then stops', () => {
  const g = setup();
  g.run("setTune('fx.wreckSmoke', 4); explosion(400, 400, 16)");
  const puffs = list => list.filter(p => p.kind === 'smoke').length;
  assert.ok(puffs(after(g, 3.8)) > 3, 'no smoke from the wreck');
  assert.deepEqual(after(g, 6).map(p => p.kind), ['scorch']);
});

test('burnt ground outlasts the fire and then fades; a burst in the air leaves none', () => {
  const g = setup();
  g.run("setTune('fx.scorch', 10); explosion(400, 400, 16, 60)");
  assert.ok(!json(g, 'particles').some(p => p.kind === 'scorch'), 'air burst scorched the ground');
  g.run('particles = []; explosion(400, 400, 16)');
  assert.ok(after(g, 9).some(p => p.kind === 'scorch'), 'scorch gone early');
  assert.equal(after(g, 2).filter(p => p.kind === 'scorch').length, 0);
});

test('fire cools from white through orange to soot', () => {
  const g = setup();
  const brightness = t => g.run(`{ const [a, b, k] = fireRamp(${t});
    const lum = h => [1, 3, 5].reduce((n, i, c) => n + parseInt(h.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][c], 0);
    lum(a) * (1 - k) + lum(b) * k; }`);
  const samples = [0, 0.2, 0.4, 0.6, 0.8, 1].map(brightness);
  assert.ok(samples[0] > 230 && samples.at(-1) < 70, samples.join());
  samples.forEach((v, i) => i && assert.ok(v < samples[i - 1], samples.join()));
});

test('smoke rises and swells ever more slowly; sparks fly and fall', () => {
  const g = setup();
  g.run("setTune('fx.wind', 0); addSmoke(400, 400, 10, { radius: 4, swell: 12, life: 3 }); addSpark(400, 400, 20, { vx: 60, vz: 120 })");
  const seen = [0, 0.3, 0.3, 0.3].map(t => after(g, t));
  const smoke = seen.map(list => list.find(p => p.kind === 'smoke'));
  const sizes = smoke.map(p => g.run(`radiusOf(${JSON.stringify(p)})`));
  assert.ok(smoke.every((p, i) => !i || p.z > smoke[i - 1].z), 'smoke sank');
  assert.ok(sizes[1] - sizes[0] > sizes[2] - sizes[1] && sizes[2] - sizes[1] > sizes[3] - sizes[2] && sizes[3] > sizes[2], sizes.join());
  const spark = seen.map(list => list.find(p => p.kind === 'spark')).filter(Boolean);
  assert.ok(spark[1].vz < spark[0].vz, 'spark does not fall');
});

test('the same second looks the same at 30 and at 144 frames', () => {
  const run = hz => {
    const g = setup();
    g.run('explosion(400, 400, 16)');
    return after(g, 1, hz).filter(p => p.kind === 'smoke');
  };
  const slow = run(30), fast = run(144);
  assert.ok(slow.length >= 3, 'no smoke to compare');
  assert.equal(slow.length, fast.length);
  slow.forEach((p, i) => assert.ok(Math.hypot(p.x - fast[i].x, p.y - fast[i].y, p.z - fast[i].z) < 3, `puff ${i} apart`));
});

test('smoke drifts with the mission wind', () => {
  const drift = mission => {
    const g = loadGame();
    g.run(`campaign.mission = ${mission}; showBriefing(); particles = []; fxRandom = seededRandom(7); addSmoke(400, 400, 10, { life: 3 })`);
    const [p] = after(g, 2);
    return [p.x - 400, p.y - 400];
  };
  const calm = drift(0), windy = drift(1);
  assert.ok(windy[0] > calm[0] + 10, `${calm} vs ${windy}`);
});

test('the particle count stays under its cap', () => {
  const g = setup();
  g.run("setTune('fx.max', 150); for (let i = 0; i < 40; i++) explosion(400, 400, 20)");
  assert.ok(g.run('particles.length') <= 150);
});

test('every effect draws', () => {
  const g = setup();
  g.run(`${EVERY}; for (let i = 0; i < 40; i++) { updateParticles(1 / 60); drawParticles(); }`);
});

// From the independent reviews: the three blasts looked alike and hits left no trace.
const burning = live => live.filter(p => p.kind === 'fire' && !(p.delay > 0)).length;

test('a shell throws earth that falls back and starts no fire', () => {
  const g = setup();
  g.run("explosion(400, 400, 12, 6, 'shell')");
  const high = after(g, 0.25).filter(p => p.kind === 'smoke' && p.z > 25);
  assert.ok(high.length >= 6, 'no dirt column');
  const later = after(g, 0.75);
  assert.equal(burning(later), 0, 'bare ground on fire');
  assert.ok(later.filter(p => p.kind === 'smoke' && p.z > 25).length < high.length / 3, 'the earth stays up');
  assert.ok(later.some(p => p.kind === 'scorch' && p.rim), 'no crater');
});

test('burning fuel outlasts a wrecked vehicle and smokes longer', () => {
  const left = (kind, seconds) => {
    const g = setup();
    g.run(`setTune('fx.wreckSmoke', 0); explosion(400, 400, 20, 16, '${kind}')`);
    return after(g, seconds);
  };
  const fuel = burning(left('fuel', 1.2)), wreck = burning(left('wreck', 1.2));
  assert.ok(fuel >= 10 && fuel >= 3 * wreck, `no bigger fire: ${fuel} vs ${wreck}`);
  assert.ok(left('fuel', 6).filter(p => p.kind === 'smoke').length > 10, 'column gone at 6 s');
});

test('a hit leaves something behind where it lands: heat on plate, dust, a mark on the ground', () => {
  for (const weapon of ['mg', 'cannon', 'laser']) {
    const plate = setup();
    plate.run(`impactEffects([400, 400, 20], '${weapon}')`);
    assert.ok(after(plate, 0.4).some(p => p.kind === 'smoke'), weapon + ': no puff');
    if (weapon !== 'mg') assert.ok(json(plate, 'particles').some(p => p.kind === 'heat'), weapon + ': no hot spot');
    const soil = setup();
    soil.run(`impactEffects([400, 400, 0], '${weapon}')`);
    if (weapon !== 'mg') assert.ok(json(soil, 'particles').some(p => p.kind === 'scorch'), weapon + ': no mark');
  }
});

test('a machine gun burst flashes several times, not once', () => {
  const g = setup();
  g.run("muzzleEffects(playerUnits()[0], { weapon: 'mg' }, [400, 400, 20])");
  assert.ok(json(g, 'particles').filter(p => p.kind === 'flash').length >= 3);
});

test('a hit on a building is drawn on the building, not on the edge of its hit volume, and marks it', () => {
  const g = setup();
  g.run(`units.push(spawnUnit('bunker', ENEMY, [600, 400])); const b = units.at(-1);
    impactEffects([b.x - statsOf(b).size, b.y, 20], 'cannon', '#ffd27a', b)`);
  const size = g.run("UNIT_TYPES.bunker.size"), live = json(g, 'particles');
  const hot = live.find(p => p.kind === 'heat');
  assert.ok(600 - hot.x < size * 0.7, `burst ${600 - hot.x} px from the centre of a ${size} px bunker`);
  assert.ok(after(g, 3).some(p => p.kind === 'soot'), 'no mark left on it');
  g.run("particles = []; impactEffects([400, 400, 20], 'cannon', '#ffd27a', playerUnits()[0])");
  assert.ok(!json(g, 'particles').some(p => p.kind === 'soot'), 'a walking mech keeps a mark floating where it was');
});

test('the rockets of a salvo fly in separate lanes that close on the target', () => {
  const g = setup();
  const lanes = json(g, `[0, 1, 2, 3].map(i => laneOf({ delay: i * SALVO_GAP, born: 0, vx: 300, vy: 0 }, 1)[1])`);
  assert.equal(new Set(lanes).size, 4, lanes.join());
  assert.deepEqual(json(g, 'laneOf({ delay: 0, born: 1, vx: 300, vy: 0 }, 1).map(Math.abs)'), [0, 0], 'not at the launcher');
});

test('a laser beam ends exactly where its hot spot is drawn', () => {
  const g = setup();
  const lancer = `playerUnits().find(u => statsOf(u).weapon === 'laser')`;
  g.run(`const a = ${lancer}; units = [a, spawnUnit('bunker', ENEMY, [a.x + 150, a.y])]; a.torso = 0; beams = []; particles = [];
    terrain.fill(TERRAIN.GROUND); fire(a, units[1], statsOf(a))`);
  const [beam] = json(g, 'beams'), hot = json(g, 'particles').find(p => p.kind === 'heat');
  assert.ok(hot, 'nothing was hit');
  assert.ok(Math.hypot(beam.to[0] - hot.x, beam.to[1] - hot.y, beam.to[2] - hot.z) < 0.5, `beam ${beam.to} spot ${[hot.x, hot.y, hot.z]}`);
});

test('a barrage at the particle cap sheds sparks before wreck fires and scorch marks', () => {
  const g = setup();
  g.run("setTune('fx.max', 120); explosion(400, 400, 20); for (let i = 0; i < 60; i++) sparks(400, 400, 10, 8)");
  const kinds = new Set(json(g, 'particles').map(p => p.kind));
  assert.ok(g.run('particles.length') <= 120);
  assert.ok(kinds.has('scorch') && kinds.has('emitter'), 'lost: ' + [...kinds]);
});
