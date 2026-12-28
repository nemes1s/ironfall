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
// Ops clipped to any outline of a part, or outlining one.
globalThis.onPart = (u, id, ops = dollOf(u)) => {
  const hulls = new Set(dollShapes(u.type)[id].map(pts => JSON.stringify(pts)));
  return ops.filter(o => hulls.has(JSON.stringify(o.clip)) || (o.op === 'line' && hulls.has(JSON.stringify(o.points))));
};
globalThis.mech = type => playerUnits().find(u => u.type === type);
// Rear-view occupancy of the live box model, rest pose, all parts attached.
globalThis.modelRear = type => {
  const rec = [];
  const orig = addBox;
  addBox = (center, ax, ay, az) => rec.push({ center, ax, ay, az });
  const stats = UNIT_TYPES[type];
  drawMech({ type, team: 0, stats, body: buildBody(type, stats, stockFit(type)), x: 0, y: 0, heading: 0, torso: 0, gaitPhase: 0, moveBlend: 0, recoil: [0, 0] }, stats.size, RIGS[type], TEAM_COLORS[0]);
  addBox = orig; pendingBoxes = [];
  const corners = b => { const out = []; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) out.push([b.center[0] + sx * b.ax[0] + sy * b.ay[0] + sz * b.az[0], b.center[1] + sx * b.ax[1] + sy * b.ay[1] + sz * b.az[1], b.center[2] + sx * b.ax[2] + sy * b.ay[2] + sz * b.az[2]]); return out; };
  const hull = cs => { cs = cs.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lower = [], upper = []; for (const p of cs) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); } for (const p of [...cs].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); } return lower.slice(0, -1).concat(upper.slice(0, -1)); };
  const project = typeof dollProject === 'function' ? dollProject(type) : (([x, y, z]) => [-y, -z]);
  return rec.map(b => hull(corners(b).map(project)));
};
globalThis.occupancy = (quads, n = 64) => {
  const pts = quads.flat(), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const inside = (x, y, poly) => { let hit = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi) hit = !hit; } return hit; };
  const mask = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = minX + (i + 0.5) / n * (maxX - minX), y = minY + (j + 0.5) / n * (maxY - minY);
    mask.push(quads.some(q => q.length >= 3 && inside(x, y, q)) ? 1 : 0);
  }
  return mask;
};
globalThis.iou = (a, b) => { let inter = 0, uni = 0; for (let i = 0; i < a.length; i++) { if (a[i] && b[i]) inter++; if (a[i] || b[i]) uni++; } return uni ? inter / uni : 0; };`;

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
        const [x, y, w, h] = partFrame('hare', id), mine = onPart(u, id, ops);
        return [id, mine.some(o => o.op === 'fill' && o.style === DOLL.ok && o.y === y && o.h === h), mine.some(o => o.op === 'line' && !o.clip && o.style === DOLL.ok)];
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
    const [, y, , h] = partFrame('bulwark', 'armR');
    const bar = onPart(u, 'armR').find(o => o.op === 'fill' && o.style === DOLL.worn);
    JSON.stringify({ share: bar.h / h, bottom: bar.y + bar.h - (y + h) });`);
  assert.ok(Math.abs(got.share - 0.4) < 1e-9, 'fill share ' + got.share);
  assert.ok(Math.abs(got.bottom) < 1e-9);
});

test('a destroyed part is dark and crossed out; its modules go dark too', () => {
  const g = setup();
  const got = json(g, `
    const u = mech('hare'); u.body.parts.armL.hp = 0; u.body.parts.armL.state = 'destroyed';
    const ops = dollOf(u), [x, y, w, h] = partFrame('hare', 'armL');
    const within = o => o.x >= x && o.y >= y && o.x + o.w <= x + w && o.y + o.h <= y + h;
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
    const outlines = dollShapes('hare').armR.length;
    JSON.stringify({ outlines, ops: onPart(u, 'armR').map(o => [o.op, o.style === DOLL.gone, o.dashed]) });`);
  assert.ok(got.outlines >= 1);
  assert.equal(got.ops.length, got.outlines);
  assert.ok(got.ops.every(o => o[0] === 'line' && o[1] && o[2]));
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
  assert.ok(got[1].length >= 1 && got[2].length === got[1].length, JSON.stringify(got));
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
  assert.equal(got[0], 0);
  assert.ok(got[1] >= 1, 'crit should flash every box of the part');
  assert.equal(got[2], 0);
  assert.equal(got[3], 1);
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

test('each mech diagram matches that mech’s projected model, not a shared humanoid', () => {
  const g = setup();
  const got = json(g, `
    const dollQuads = type => Object.values(dollShapes(type)).flat();
    const thin = type => Object.values(dollShapes(type)).flat().some(pts => { const b = boundsOf(pts); return b.w < 1.2 && b.h > 2.5; });
    JSON.stringify({
      iou: Object.fromEntries(Object.keys(BODIES).map(type => [type, iou(occupancy(dollQuads(type)), occupancy(modelRear(type)))])),
      hareBulwark: iou(occupancy(dollQuads('hare')), occupancy(dollQuads('bulwark'))),
      lancerLeftBoxes: dollShapes('lancer').armL.length, lancerRightBoxes: dollShapes('lancer').armR.length,
      mortarArmTop: Math.min(...dollShapes('mortar').armL.flat().map(p => p[1])),
      hareAntenna: thin('hare'),
      pending: pendingBoxes.length,
    });`);
  for (const [type, score] of Object.entries(got.iou)) assert.ok(score >= 0.82, type + ' doll vs model IoU ' + score.toFixed(3));
  assert.ok(got.hareBulwark < 0.72, 'hare and bulwark still share a silhouette: ' + got.hareBulwark.toFixed(3));
  assert.ok(got.lancerLeftBoxes > got.lancerRightBoxes + 2, JSON.stringify(got));
  assert.ok(got.mortarArmTop < 6, 'mortar shoulder racks should sit high: ' + got.mortarArmTop);
  assert.ok(got.hareAntenna, 'hare diagram needs the antenna spike');
  assert.equal(got.pending, 0, 'drawing a doll must not leave model boxes in the battle queue');
});

test('quad and hex diagrams read as top-down walkers: front above back, left on the left, outlines upright', () => {
  const g = setup();
  const got = json(g, `
    const cx = (type, id) => { const [x, , w] = partFrame(type, id); return x + w / 2; };
    const cy = (type, id) => { const [, y, , h] = partFrame(type, id); return y + h / 2; };
    const upright = type => Object.values(dollShapes(type)).flat().every(pts => pts.every(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % pts.length];
      return Math.abs(nx - x) < 0.35 || Math.abs(ny - y) < 0.35;
    }));
    JSON.stringify({
      quad: { FL: [cx('kit048', 'legFL'), cy('kit048', 'legFL')], FR: [cx('kit048', 'legFR'), cy('kit048', 'legFR')],
        BL: [cx('kit048', 'legBL'), cy('kit048', 'legBL')], BR: [cx('kit048', 'legBR'), cy('kit048', 'legBR')],
        torso: [cx('kit048', 'torso'), cy('kit048', 'torso')], upright: upright('kit048') },
      hex: { FL: [cx('kit088', 'legFL'), cy('kit088', 'legFL')], FR: [cx('kit088', 'legFR'), cy('kit088', 'legFR')],
        ML: [cx('kit088', 'legML'), cy('kit088', 'legML')], MR: [cx('kit088', 'legMR'), cy('kit088', 'legMR')],
        BL: [cx('kit088', 'legBL'), cy('kit088', 'legBL')], BR: [cx('kit088', 'legBR'), cy('kit088', 'legBR')],
        torso: [cx('kit088', 'torso'), cy('kit088', 'torso')], upright: upright('kit088') },
    });`);
  const { quad, hex } = got;
  assert.ok(quad.FL[1] + 3 < quad.BL[1] && quad.FR[1] + 3 < quad.BR[1], 'quad legs sit in one row: ' + JSON.stringify(quad));
  assert.ok(quad.FL[0] + 2 < quad.FR[0] && quad.BL[0] + 2 < quad.BR[0], 'quad left/right swapped: ' + JSON.stringify(quad));
  assert.ok(quad.torso[1] > quad.FL[1] && quad.torso[1] < quad.BL[1], 'quad torso not between front and back: ' + JSON.stringify(quad));
  assert.ok(quad.upright, 'quad outlines are sheared diamonds');
  assert.ok(hex.FL[1] + 3 < hex.ML[1] && hex.ML[1] + 3 < hex.BL[1], 'hex legs sit in one row: ' + JSON.stringify(hex));
  assert.ok(hex.FL[0] + 2 < hex.FR[0] && hex.ML[0] + 2 < hex.MR[0] && hex.BL[0] + 2 < hex.BR[0], 'hex left/right swapped: ' + JSON.stringify(hex));
  assert.ok(hex.torso[1] > hex.FL[1] && hex.torso[1] < hex.BL[1], 'hex torso not between front and back: ' + JSON.stringify(hex));
  assert.ok(hex.upright, 'hex outlines are sheared diamonds');
});

test('a run refit diagram uses the hangar chassis, not the instance id', () => {
  const g = loadGame();
  const html = g.run(`startRun(1); showRefit(campaign.deployed[0]); dialog.innerHTML`);
  assert.match(html, /<canvas class="doll"[^>]*data-bay="1"[^>]*data-type="hare"|<canvas class="doll"[^>]*data-type="hare"[^>]*data-bay="1"/);
  assert.doesNotMatch(html, /data-bay="1"[^>]*data-type="m1"|data-type="m1"[^>]*data-bay="1"/);
});
