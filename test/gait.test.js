// Mech gaits: chassis style plus automatic context. Cosmetic; sim speed and footsteps stay as they are.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

const json = (g, code) => JSON.parse(g.run(`JSON.stringify(${code})`));

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true;`);
  return g;
};

// Walk a full cycle and report size-normalised pose: lift, crouch, bob, stride, hip sway.
const METRICS = `globalThis.gaitMetrics = (type, extra = {}) => {
  const stats = UNIT_TYPES[type], size = stats.size, rig = RIGS[type];
  const body = extra.body === undefined ? buildBody(type, stats, stockFit(type)) : extra.body;
  const u = {
    type, team: 0, stats, body, x: extra.x ?? 400, y: extra.y ?? 400, z: extra.z ?? 0,
    heading: 0, torso: 0, gaitPhase: 0, moveBlend: extra.moveBlend ?? 1, recoil: [0, 0],
    targetId: extra.targetId ?? -1, aimId: extra.aimId ?? -1, silent: !!extra.silent,
    jump: extra.jump ?? null, id: extra.id ?? 1,
  };
  const rest = (() => {
    boxLog = [];
    drawMech({ ...u, moveBlend: 0, gaitPhase: 0, z: 0, jump: null, silent: false, targetId: -1 }, size, rig, TEAM_COLORS[0]);
    const boxes = boxLog; boxLog = null; pendingBoxes = [];
    const hip = boxes.find(b => b.part === 'torso');
    const feet = boxes.filter(b => String(b.part).startsWith('leg'));
    return { hipZ: hip.center[2], footZ: Math.max(...feet.map(b => b.center[2])), soleZ: Math.min(...feet.map(b => b.center[2])) };
  })();
  let lift = 0, clear = 0, hipMin = Infinity, hipMax = -Infinity, stride = 0, sway = 0;
  const ground = extra.z ?? 0;
  for (let i = 0; i < 16; i++) {
    u.gaitPhase = i / 16 * 2 * PI;
    boxLog = [];
    drawMech(u, size, rig, TEAM_COLORS[0]);
    const boxes = boxLog; boxLog = null; pendingBoxes = [];
    const hip = boxes.find(b => b.part === 'torso');
    const feet = boxes.filter(b => String(b.part).startsWith('leg'));
    lift = Math.max(lift, Math.max(...feet.map(b => b.center[2] - ground)) - rest.footZ);
    clear = Math.max(clear, Math.min(...feet.map(b => b.center[2] - ground)) - rest.soleZ);
    hipMin = Math.min(hipMin, hip.center[2] - ground);
    hipMax = Math.max(hipMax, hip.center[2] - ground);
    stride = Math.max(stride, Math.max(...feet.map(b => b.center[0])) - Math.min(...feet.map(b => b.center[0])));
    sway = Math.max(sway, Math.abs(hip.center[1] - u.y));
  }
  return {
    lift: lift / size, clear: clear / size, crouch: (rest.hipZ - hipMin) / size, bob: (hipMax - hipMin) / size,
    stride: stride / size, sway: sway / size, hip: hipMin / size,
    gait: typeof gaitOf === 'function' ? gaitOf(u, rig) : null,
  };
};`;

test('campaign chassis walk with distinct gaits, not one shared sine', () => {
  const g = setup();
  g.run(METRICS);
  const got = json(g, `(() => {
    const types = ['hare','bulwark','lancer','mortar'];
    return { metrics: Object.fromEntries(types.map(t => [t, gaitMetrics(t)])),
      styles: Object.fromEntries(types.map(t => [t, gaitOf({ type: t, moveBlend: 1 }).style])) };
  })()`);
  assert.deepEqual(got.styles, { hare: 'bound', bulwark: 'plod', lancer: 'stalk', mortar: 'waddle' });
  const m = got.metrics;
  assert.ok(m.hare.lift > m.bulwark.lift + 0.08, `hare should bound higher than bulwark: ${m.hare.lift} vs ${m.bulwark.lift}`);
  assert.ok(m.bulwark.sway > m.lancer.sway + 0.02, `bulwark should sway more than lancer: ${m.bulwark.sway} vs ${m.lancer.sway}`);
  assert.ok(m.lancer.crouch < m.mortar.crouch - 0.02, `lancer should stay taller than mortar: ${m.lancer.crouch} vs ${m.mortar.crouch}`);
  assert.ok(m.hare.stride > m.bulwark.stride + 0.08, `hare should reach farther than bulwark: ${m.hare.stride} vs ${m.bulwark.stride}`);
});

test('quads trot and hexes crawl on a tripod; kit bipeds take their role gait', () => {
  const g = setup();
  g.run(METRICS);
  const got = json(g, `(() => {
    const pick = (morph, role) => Object.keys(UNIT_TYPES).find(id => UNIT_TYPES[id].kind === 'mech' && (BODIES[id].morph || 'biped') === morph && (!role || UNIT_TYPES[id].role === role) && id.startsWith('kit'));
    const quad = pick('quad'), hex = pick('hex');
    const scout = pick('biped', 'Scout'), assault = pick('biped', 'Assault');
    return { quad: gaitMetrics(quad), hex: gaitMetrics(hex), scout: gaitMetrics(scout), assault: gaitMetrics(assault),
      styles: { quad: gaitOf({ type: quad, moveBlend: 1, body: buildBody(quad, UNIT_TYPES[quad], stockFit(quad)) }).style,
                hex: gaitOf({ type: hex, moveBlend: 1, body: buildBody(hex, UNIT_TYPES[hex], stockFit(hex)) }).style,
                scout: gaitOf({ type: scout, moveBlend: 1 }).style, assault: gaitOf({ type: assault, moveBlend: 1 }).style } };
  })()`);
  assert.equal(got.styles.quad, 'trot');
  assert.equal(got.styles.hex, 'tripod');
  assert.equal(got.styles.scout, 'bound');
  assert.equal(got.styles.assault, 'plod');
  assert.ok(got.quad.lift !== got.hex.lift || got.quad.stride !== got.hex.stride, 'quad and hex still share a gait');
  assert.ok(got.scout.lift > got.assault.lift + 0.06, 'kit scout should bound higher than kit assault');
});

test('gait context is automatic: combat, silent, scrub, limp and jump each change the walk', () => {
  const g = setup();
  g.run(METRICS);
  const got = json(g, `(() => {
    showBriefing();
    const hare = playerUnits().find(u => u.type === 'hare');
    terrain.fill(TERRAIN.GROUND);
    const march = gaitMetrics('hare', { x: hare.x, y: hare.y });
    const combat = gaitMetrics('hare', { x: hare.x, y: hare.y, targetId: 9 });
    const sneak = gaitMetrics('hare', { x: hare.x, y: hare.y, silent: true });
    terrain.fill(TERRAIN.SCRUB);
    const scrub = gaitMetrics('hare', { x: hare.x, y: hare.y });
    terrain.fill(TERRAIN.GROUND);
    const limpBody = buildBody('hare', UNIT_TYPES.hare, stockFit('hare'));
    limpBody.modules.actL.hp = 0;
    const limp = gaitMetrics('hare', { body: limpBody });
    const jump = gaitMetrics('hare', { z: 18, jump: { t: 0.2, dur: 0.4 }, moveBlend: 0 });
    const names = extra => gaitOf({ type: 'hare', moveBlend: extra.moveBlend ?? 1, targetId: extra.targetId ?? -1,
      silent: !!extra.silent, body: extra.body, x: hare.x, y: hare.y, z: extra.z ?? 0, jump: extra.jump ?? null }).contexts;
    return { march, combat, sneak, scrub, limp, jump,
      ctx: { combat: names({ targetId: 9 }), sneak: names({ silent: true }), scrub: (terrain.fill(TERRAIN.SCRUB), names({})),
             limp: names({ body: limpBody }), jump: names({ z: 18, jump: { t: 0.2, dur: 0.4 }, moveBlend: 0 }) } };
  })()`);
  assert.ok(got.ctx.combat.includes('combat'), 'combat context missing');
  assert.ok(got.ctx.sneak.includes('sneak'), 'silent context missing');
  assert.ok(got.ctx.scrub.includes('scrub'), 'scrub context missing');
  assert.ok(got.ctx.limp.includes('limp'), 'limp context missing');
  assert.ok(got.ctx.jump.includes('jump'), 'jump context missing');
  assert.ok(got.combat.stride < got.march.stride - 0.05, `combat stride ${got.combat.stride} vs march ${got.march.stride}`);
  assert.ok(got.sneak.crouch > got.march.crouch + 0.03, `silent crouch ${got.sneak.crouch} vs march ${got.march.crouch}`);
  assert.ok(got.scrub.lift > got.march.lift + 0.05, `scrub lift ${got.scrub.lift} vs march ${got.march.lift}`);
  assert.ok(got.limp.stride < got.march.stride - 0.04, `limp stride ${got.limp.stride} vs march ${got.march.stride}`);
  assert.ok(got.jump.clear > 0.2, `jump should tuck the feet, clear ${got.jump.clear}`);
});

test('a walking gait stays finite and a rest-pose doll stays still', () => {
  const g = setup();
  g.run(METRICS);
  const got = json(g, `(() => {
    const m = gaitMetrics('bulwark');
    const doll = dollPose(playerUnits().find(u => u.type === 'lancer'));
    const a = gaitMetrics('lancer', { moveBlend: 0 });
    missionTime = 4;
    const b = gaitMetrics('lancer', { moveBlend: 0 });
    return { m, dollBlend: doll.moveBlend, still: a.sway === b.sway && a.bob === b.bob };
  })()`);
  for (const k of ['lift', 'crouch', 'bob', 'stride', 'sway', 'hip']) assert.ok(Number.isFinite(got.m[k]), k + ' not finite');
  assert.equal(got.dollBlend, 0);
  assert.equal(got.still, true, 'idle rest pose drifted with time; dolls would twitch');
});
