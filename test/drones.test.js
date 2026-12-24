// Drones, jammers and point defense (js/missiles.js): all automatic, from mech modules.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; units = []; tracks = [new Map(), new Map()];
    terrain.fill(TERRAIN.GROUND); seedRandom(7); missionTime = 5;
    globalThis.put = (type, team, x, y) => {
      const u = spawnUnit(type, team, [x, y]);
      u.path = []; u.heading = u.torso = team === PLAYER ? 0 : Math.PI;
      return u;
    };
    globalThis.run = (s, each) => { for (let i = 0; i < s * 30; i++) {
      missionTime += 1 / 30;
      if (i % 6 === 0) { updateFog(); updateSenses(PLAYER); updateSenses(ENEMY); } // every DETECT.step
      updateDrones(1 / 30); updateDefenses(1 / 30); updateMissiles(1 / 30); each?.(); } };
    globalThis.wall = tx => { for (let ty = 0; ty < MAP_H; ty++) terrain[tileIndex(tx, ty)] = TERRAIN.ROCK; };
    globalThis.hpLost = u => Object.values(u.body.parts).concat(Object.values(u.body.modules)).reduce((s, n) => s + n.max - n.hp, 0);
    delete BODIES.hare.modules.bay; delete BODIES.bulwark.modules.pd; delete BODIES.brute.modules.pd;`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`JSON.stringify((() => { ${code} })())`));
const bay = (kind, ammo = 2) => `BODIES.hare.modules.bay = { part: 'torso', role: 'droneBay', kind: '${kind}', ammo: ${ammo}, hp: 0.06 };`;

test('a recon drone looks over rock its carrier cannot see past', () => {
  const see = fit => json(setup(), `${fit} const h = put('hare', PLAYER, 500, 600), r = put('raider', ENEMY, 700, 600);
    wall(18); let seen = false, lit = false;
    run(6, () => { seen ||= canSee(PLAYER, r); lit ||= !!visible[tileIndexOf(r)]; }); return { seen, lit, drones: drones.length };`);
  const without = see(''), withDrone = see(bay('recon'));
  assert.deepEqual([without.seen, without.drones], [false, 0]);
  assert.deepEqual([withDrone.seen, withDrone.lit, withDrone.drones], [true, true, 1], JSON.stringify(withDrone));
});

test('a drone is not launched by a mech running silent', () => {
  assert.equal(json(setup(), `${bay('recon')} const h = put('hare', PLAYER, 600, 600); h.silent = true; run(3); return drones.length;`), 0);
});

test('a loitering munition flies to where an enemy was last seen, finds it and dives', () => {
  const got = json(setup(), `${bay('loiter', 1)} const h = put('hare', PLAYER, 400, 600), r = put('raider', ENEMY, 750, 600);
    wall(18); tracks[PLAYER].set(r.id, { q: DETECT.contact, level: 1, x: 740, y: 610, err: 40, age: 1, by: [400, 600], at: [740, 610], seers: [] });
    const booms = []; on('detonate', e => booms.push(e.unit?.id ?? null)); run(10);
    return { booms: booms.length, lost: hpLost(r), left: h.body.modules.bay.ammo, flying: drones.length };`);
  assert.ok(got.booms === 1 && got.lost > 0, JSON.stringify(got));
  assert.deepEqual([got.left, got.flying], [0, 0]);
});

test('a remote-piloted drone strikes while linked; a jammer cuts the link and it flies home', () => {
  const strike = jam => json(setup(), `${bay('strike', 1)} const h = put('hare', PLAYER, 500, 600), r = put('brute', ENEMY, 700, 600);
    ${jam ? "BODIES.brute = { ...BODIES.brute, modules: { ...BODIES.brute.modules, jam: { part: 'torso', role: 'jammer', hp: 0.1 } } }; r.body = buildBody(r.type, r.stats);" : ''}
    r.hp = statsOf(r).maxHp; updateSenses(PLAYER, true); const lost0 = hpLost(r); run(12);
    return { lost: hpLost(r) - lost0, ammo: h.body.modules.bay.ammo, flying: drones.length };`);
  const clear = strike(false), jammed = strike(true);
  assert.ok(clear.lost > 0 && clear.ammo === 0, JSON.stringify(clear));
  assert.equal(jammed.lost, 0, JSON.stringify(jammed));
});

test('a jammer weakens radar returns around it and is itself a loud emitter', () => {
  const got = json(setup(), `const b = put('bulwark', ENEMY, 600, 600), r = put('raider', ENEMY, 650, 600);
    const before = [signature(r, 'radar'), emits(r), emits(b)];
    BODIES.bulwark.modules.jam = { part: 'torso', role: 'jammer', hp: 0.1 }; b.body = buildBody(b.type, b.stats);
    BODIES.raider = { ...BODIES.raider, modules: { ...BODIES.raider.modules } };
    const near = signature(r, 'radar'), loud = emits(b); b.silent = true;
    return { before: before[0], near, quietBrute: emits(b), loud };`);
  assert.ok(got.near < got.before * 0.5, JSON.stringify(got));
  assert.deepEqual([got.loud, got.quietBrute], [true, false]);
});

test('point defense shoots down incoming missiles in range, never friendly ones, and can be swamped', () => {
  const got = json(setup(), `BODIES.bulwark.modules.pd = { part: 'torso', role: 'pd', ammo: 30, hp: 0.08 };
    const b = put('bulwark', PLAYER, 600, 600), m = put('mortar', PLAYER, 300, 600), e = put('mortar', ENEMY, 860, 600);
    const shot = []; on('intercept', x => shot.push([x.target.team, Math.round(distance(x.unit, x.target))]));
    for (const id of ['pod']) BODIES.mortar.modules[id].salvo = 12;
    missiles.push(makeMissile(m, e, 'rocket', [480, 540, 30], [1, 0, 0])); run(2); // passes the bulwark by
    const friendly = shot.length, hp = hpLost(b);
    for (let i = 0; i < 12; i++) missiles.push({ ...makeMissile(e, b, 'heatRocket', [860, 600, 20], [-1, 0, 0]), wait: i * 0.15 });
    run(4);
    return { friendly, shot, hurt: hpLost(b) - hp, range: MODULE_ROLES.pd.range };`);
  assert.equal(got.friendly, 0, 'shot at a friendly missile');
  assert.ok(got.shot.length >= 2 && got.shot.every(([team, d]) => team === 1 && d <= got.range + 2), JSON.stringify(got));
  assert.ok(got.hurt > 0, 'a dozen rockets all stopped');
});

test('a drone orbiting at the edge of the map never leaves it', () => {
  const got = json(setup(), `${bay('recon')} const h = put('hare', PLAYER, 40, 40); let out = 0;
    run(12, () => { out += drones.filter(d => d.x < 0 || d.y < 0 || d.x > WORLD_W || d.y > WORLD_H).length; });
    return { out, flying: drones.length };`);
  assert.deepEqual(got, { out: 0, flying: 1 });
});
