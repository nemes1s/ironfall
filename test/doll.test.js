// The wireframe damage diagram on each unit cell: one outline per part, one pip per module,
// colours by state. Override and silent flags are on the cell (hud.test.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadGame } = require('./harness');

// A 2D context that records fills and strokes, with their style and clip, in doll units.
const RECORDER = `globalThis.recorder = () => {
  const ops = [], stack = []; let path = [], clip = null, dash = [];
  return {
    ops, fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
    save() { stack.push(clip); }, restore() { clip = stack.pop() ?? null; }, clip() { clip = path.slice(); },
    setTransform() {}, clearRect() {}, setLineDash(d) { dash = d; },
    beginPath() { path = []; }, moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); }, closePath() {},
    fillRect(x, y, w, h) { ops.push({ op: 'fill', style: this.fillStyle, x, y, w, h, clip }); },
    stroke() { ops.push({ op: 'line', style: this.strokeStyle, lw: this.lineWidth, dashed: dash.length > 0, points: path.slice(), clip }); },
  };
};
globalThis.dollOf = u => { const ctx = recorder(); drawPaperdoll(ctx, u); return ctx.ops; };
globalThis.hullOf = (type, id) => dollShapes(type)[id][0];
globalThis.boundsOf = pts => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};
// Ops clipped to the hull of a part, or outlining it.
globalThis.onPart = (u, id, ops = dollOf(u)) => { const hull = JSON.stringify(hullOf(u.type, id)); return ops.filter(o => JSON.stringify(o.clip) === hull || (o.op === 'line' && JSON.stringify(o.points) === hull)); };
globalThis.mech = type => playerUnits().find(u => u.type === type);`;

const setup = () => {
  const g = loadGame();
  g.run(`showBriefing(); phase = 'play'; overlay.hidden = true; ${RECORDER}`);
  return g;
};
const json = (g, code) => JSON.parse(g.run(`{ ${code} }`));

test('a healthy mech: every part outlined and filled in the ok colour, every module pip lit', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare'), ops = dollOf(u);
    JSON.stringify({
      parts: Object.keys(BODIES.hare.parts).map(id => {
        const b = boundsOf(hullOf('hare', id)), mine = onPart(u, id, ops);
        return [id, mine.some(o => o.op === 'fill' && o.style === DOLL.ok && o.y === b.y && o.h === b.h), mine.some(o => o.op === 'line' && !o.clip && o.style === DOLL.ok)];
      }),
      pips: ops.filter(o => o.op === 'fill' && o.style === DOLL.pip).length,
      modules: Object.keys(BODIES.hare.modules).length,
    });`);
  for (const [id, filled, outlined] of got.parts) assert.ok(filled && outlined, `${id} filled ${filled} outlined ${outlined}`);
  assert.equal(got.pips, got.modules);
});

test('a worn part fills from the bottom in proportion to its hp, in the worn colour', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('bulwark'), p = u.body.parts.armR; p.hp = p.max * 0.4;
    const b = boundsOf(hullOf('bulwark', 'armR'));
    const bar = onPart(u, 'armR').find(o => o.op === 'fill' && o.style === DOLL.worn);
    JSON.stringify({ share: bar.h / b.h, bottom: bar.y + bar.h - (b.y + b.h) });`);
  assert.ok(Math.abs(got.share - 0.4) < 1e-9, 'fill share ' + got.share);
  assert.ok(Math.abs(got.bottom) < 1e-9);
});

test('a destroyed part is dark and crossed out; its modules go dark too', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare'); u.body.parts.armL.hp = 0; u.body.parts.armL.state = 'destroyed';
    const ops = dollOf(u), b = boundsOf(hullOf('hare', 'armL'));
    const within = o => o.x >= b.x && o.y >= b.y && o.x + o.w <= b.x + b.w && o.y + o.h <= b.y + b.h;
    JSON.stringify({
      dead: onPart(u, 'armL', ops).some(o => o.op === 'fill' && o.style === DOLL.dead),
      cross: ops.filter(o => o.op === 'line' && o.style === DOLL.mark && o.points.length === 2).length,
      lit: ops.filter(o => o.op === 'fill' && !o.clip && o.style === DOLL.pip && within(o)).length,
      off: ops.filter(o => o.op === 'fill' && !o.clip && o.style === DOLL.lost && within(o)).length,
    });`);
  assert.deepEqual(got, { dead: true, cross: 2, lit: 0, off: 1 });
});

test('a severed part is only a dashed outline', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare'); u.body.parts.armR.hp = 0; u.body.parts.armR.state = 'severed';
    JSON.stringify(onPart(u, 'armR').map(o => [o.op, o.style === DOLL.gone, o.dashed]));`);
  assert.deepEqual(got, [['line', true, true]]);
});

test('a lost module goes dark while its part stays; a hot one glows', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('lancer'); u.body.modules.sensor.hp = 0; u.body.modules.rifle.hot = true;
    const pips = dollOf(u).filter(o => o.op === 'fill' && !o.clip && o.w === DOLL.pipSize);
    JSON.stringify(pips.map(o => o.style).sort());`);
  const D = json(g, 'JSON.stringify(DOLL)');
  assert.deepEqual(got, [D.hot, D.lost, D.pip, D.pip, D.pip, D.pip, D.pip].sort() /* + chaff dispenser */);
});

test('a hot part glows over its fill, stronger the hotter it gets', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare');
    const glow = heat => { u.body.parts.torso.heat = heat; return onPart(u, 'torso').filter(o => o.op === 'fill' && String(o.style).startsWith(DOLL.glow)).map(o => o.style); };
    JSON.stringify([glow(10), glow(70), glow(120)]);`);
  assert.equal(got[0].length, 0, 'cool torso should not glow');
  const alpha = s => +s.match(/([\d.]+)\)$/)[1];
  assert.ok(got[1].length === 1 && got[2].length === 1, JSON.stringify(got));
  assert.ok(alpha(got[2][0]) > alpha(got[1][0]), JSON.stringify(got));
});

test('each intact part is rimmed by its front armor: thicker for more, gone once worn off', () => {
  const g = setup();
  const got = json(g, `
    const rim = (u, id) => onPart(u, id).find(o => o.op === 'line' && o.clip && o.style === DOLL.plate)?.lw ?? 0;
    const hare = mech('hare'), bulwark = mech('bulwark');
    const out = { light: rim(hare, 'torso'), heavy: rim(bulwark, 'torso'), limb: rim(bulwark, 'armL') };
    bulwark.body.parts.torso.armor.front = 0; out.worn = rim(bulwark, 'torso');
    JSON.stringify(out);`);
  assert.ok(got.light > 0 && got.heavy > got.limb && got.limb > got.light, JSON.stringify(got));
  assert.equal(got.worn, 0, JSON.stringify(got));
});

test('a fresh crit flashes its part; a jammed gun shows its own pip', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare');
    const flashes = () => onPart(u, 'armL').filter(o => o.op === 'fill' && o.style === DOLL.crit).length;
    const before = flashes();
    u.body.parts.armL.critAt = missionTime; u.body.modules.gunR.jammed = 2;
    const now = flashes(), jammed = dollOf(u).filter(o => o.op === 'fill' && o.style === DOLL.jammed).length;
    missionTime += DOLL.critTime + 0.1;
    JSON.stringify([before, now, flashes(), jammed]);`);
  assert.deepEqual(got, [0, 1, 0, 1]);
});

test('every mech diagram stays on its 32×44 canvas', () => {
  const g = setup();
  const bad = g.run(`{
    const bad = [];
    for (const type of Object.keys(BODIES))
      for (const [id, shapes] of Object.entries(dollShapes(type)))
        if (shapes.some(pts => pts.some(([x, y]) => !(x >= 0 && y >= 0 && x <= DOLL.w && y <= DOLL.h)))) bad.push(type + ' ' + id);
    bad.join();
  }`);
  assert.equal(bad, '');
});

test('each mech has its own silhouette', () => {
  const g = setup();
  const got = json(g, `
    const width = type => { const all = Object.values(dollShapes(type)).flat(2); return Math.max(...all.map(p => p[0])) - Math.min(...all.map(p => p[0])); };
    const low = (type, id) => Math.max(...dollShapes(type)[id].flat().map(p => p[1]));
    JSON.stringify({ hare: width('hare'), bulwark: width('bulwark'), gun: low('lancer', 'armR') - low('lancer', 'armL'), tubes: dollShapes('mortar').torso.length - dollShapes('hare').torso.length });`);
  assert.ok(got.bulwark > got.hare + 4, JSON.stringify(got));
  assert.ok(got.gun > 3 && got.tubes === 2, JSON.stringify(got));
});
